/* 一键联机测试：?auto=host&quick=1 自动建房；好友打开邀请链接自动加入；双方自动进入游戏 */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const hubDir = path.resolve(__dirname, '..');
const PORT = 8895;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(c, m) { if (c) { pass++; console.log('  OK ' + m); } else { fail++; console.log('  FAIL ' + m); } }

function launcher(port, tag) {
  const profile = path.join(os.tmpdir(), 'anshi_quick_' + tag + '_' + Date.now());
  const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--window-size=1500,1100', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
  const c = { child: child, port: port, ws: null, id: 0, pending: new Map() };
  c.send = function (method, params) { return new Promise(resolve => { const id = ++c.id; c.pending.set(id, resolve); c.ws.send(JSON.stringify({ id: id, method: method, params: params || {} })); }); };
  c.ev = async function (expr) {
    const res = await c.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (res.result && res.result.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 1200));
    return res.result && res.result.result ? res.result.result.value : undefined;
  };
  c.connect = async function () {
    let wsUrl = null;
    for (let i = 0; i < 80; i++) {
      await sleep(250);
      try {
        const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
        const page = list.find(t => t.type === 'page');
        if (page && page.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
      } catch (e) {}
    }
    if (!wsUrl) throw new Error('no page for ' + tag);
    c.ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => { c.ws.onopen = res; c.ws.onerror = rej; });
    c.ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && c.pending.has(m.id)) { c.pending.get(m.id)(m); c.pending.delete(m.id); } };
    c.ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') console.log('[' + tag + ' exception]', JSON.stringify(m.params.exceptionDetails).slice(0, 500));
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.log('[' + tag + ' error]', m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 400));
    });
    await c.send('Runtime.enable', {}); await c.send('Page.enable', {});
    return c;
  };
  return c;
}
async function waitUntil(c, expr, timeoutMs, label) {
  const until = Date.now() + (timeoutMs || 8000);
  while (Date.now() < until) {
    try { if (await c.ev(expr)) return true; } catch (e) {}
    await sleep(180);
  }
  console.log('  TIMEOUT waiting for: ' + (label || expr));
  return false;
}

(async function main() {
  const server = spawn(process.execPath, [path.join(hubDir, 'remote-server.cjs')], { env: Object.assign({}, process.env, { PORT: String(PORT) }), stdio: 'ignore' });
  let host, guest;
  try {
    let up = false;
    for (let i = 0; i < 60; i++) { await sleep(200); try { if ((await fetch('http://127.0.0.1:' + PORT + '/api/ping')).ok) { up = true; break; } } catch (e) {} }
    if (!up) throw new Error('server did not start');
    host = launcher(9365, 'host'); await host.connect();
    await host.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/remote.html?auto=host&quick=1' });
    check(await waitUntil(host, "!!document.getElementById('roomPanel') && !document.getElementById('roomPanel').classList.contains('hidden')", 10000, 'auto host room panel'),
      '双击式入口打开 ?auto=host：无需点击，自动创建房间并显示房间面板');
    const code = (await host.ev("document.getElementById('roomCode').textContent")).trim();
    console.log('  auto room:', code, '| invite:', await host.ev("document.getElementById('inviteLink').value"));
    check(/^[A-Z0-9]{4}$/.test(code), '自动创建获得 4 位房间号');
    check((await host.ev("document.getElementById('inviteLink').value")).indexOf('&quick=1') >= 0, '邀请链接带 quick=1 一键参数');
    check(await host.ev("!document.getElementById('enterGame').classList.contains('disabled')") === false, '只有房主一人时还不能进入');
    console.log('  host wait for guest before auto enter...');

    // 好友直接打开邀请链接（不点任何按钮）→ 自动加入
    guest = launcher(9366, 'guest'); await guest.connect();
    const inviteForGuest = 'http://127.0.0.1:' + PORT + '/remote.html?room=' + code + '&quick=1';
    await guest.send('Page.navigate', { url: inviteForGuest });
    check(await waitUntil(guest, "!!document.getElementById('roomPanel') && !document.getElementById('roomPanel').classList.contains('hidden')", 10000, 'guest auto joined'),
      '好友打开邀请链接后自动加入房间（无需点击「加入房间」）');
    const gcode = (await guest.ev("document.getElementById('roomCode').textContent")).trim();
    check(gcode === code, '自动加入的是正确房间');

    // 双方应自动进入游戏
    check(await waitUntil(host, "location.href.indexOf('/index.html?remote=') >= 0", 12000, 'host auto enters game'), '双方到齐后房主自动进入对局');
    check(await waitUntil(guest, "location.href.indexOf('/index.html?remote=') >= 0", 12000, 'guest auto enters game'), '双方到齐后好友自动进入对局');
    console.log('  host url:', await host.ev('location.href'));
    console.log('  guest url:', await guest.ev('location.href'));
    check((await host.ev('location.href')).indexOf('quick=1') >= 0, '对局链接保留 quick=1');
    check(await waitUntil(host, "!!window.__anshi && window.__anshi.getState().year===1 && window.__anshi.getState().phase==='pre'", 10000, 'host game state'), '房主自动创建初始对局');
    check(await waitUntil(guest, "!!window.__anshi && window.__anshi.getState().year===1 && window.__anshi.getState().phase==='pre'", 10000, 'guest game state'), '好友同步到初始对局');
    check(await waitUntil(host, "!!document.querySelector('[data-act=startYear]')", 5000, 'host start button'), '房主端出现开始第 1 年按钮');
    check(!(await guest.ev("!!document.querySelector('[data-act=startYear]')")), '好友端没有开始按钮（等待房主）');

    console.log('\nPASS ' + pass + '  FAIL ' + fail);
  } finally {
    try { if (host && host.ws) host.ws.close(); } catch (e) {}
    try { if (guest && guest.ws) guest.ws.close(); } catch (e) {}
    try { if (host) host.child.kill(); } catch (e) {}
    try { if (guest) guest.child.kill(); } catch (e) {}
    try { server.kill(); } catch (e) {}
  }
  setTimeout(() => process.exit(fail ? 1 : 0), 500);
})().catch(e => { console.error(e); process.exit(1); });
