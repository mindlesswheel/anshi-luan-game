/* 远程大厅 UI：通过真实页面点「创建房间」→ 另一个玩家从 API 加入 → 大厅出现就绪并可进入对局 */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const hubDir = path.resolve(__dirname, '..');
const PORT = 8897;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(c, m) { if (c) { pass++; console.log('  OK ' + m); } else { fail++; console.log('  FAIL ' + m); } }

(async function main() {
  const server = spawn(process.execPath, [path.join(hubDir, 'remote-server.cjs')], { env: Object.assign({}, process.env, { PORT: String(PORT) }), stdio: 'ignore' });
  let child, ws;
  try {
    let up = false;
    for (let i = 0; i < 60; i++) { await sleep(200); try { if ((await fetch('http://127.0.0.1:' + PORT + '/api/ping')).ok) { up = true; break; } } catch (e) {} }
    if (!up) throw new Error('server did not start');
    const profile = path.join(os.tmpdir(), 'anshi_lobby_' + Date.now());
    child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--remote-debugging-port=9352', '--user-data-dir=' + profile, '--window-size=1300,1000', '--hide-scrollbars',
      'http://127.0.0.1:' + PORT + '/remote.html'], { stdio: 'ignore' });
    let wsUrl = null;
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      try {
        const list = await (await fetch('http://127.0.0.1:9352/json/list')).json();
        const page = list.find(t => t.type === 'page' && t.url.indexOf('/remote.html') >= 0);
        if (page && page.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
      } catch (e) {}
    }
    if (!wsUrl) throw new Error('no lobby page');
    ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pending = new Map();
    ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    function send(method, params) { return new Promise(resolve => { const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params: params || {} })); }); }
    async function ev(expr) {
      const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (res.result && res.result.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 1200));
      return res.result && res.result.result ? res.result.result.value : undefined;
    }
    await send('Runtime.enable', {}); await send('Page.enable', {});
    ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') console.log('[exception]', JSON.stringify(m.params.exceptionDetails).slice(0, 400)); });
    let ok = false;
    for (let i = 0; i < 60; i++) { await sleep(200); if (await ev("!!document.getElementById('createBtn') && !document.getElementById('entry').classList.contains('hidden')")) { ok = true; break; } }
    check(ok, '大厅页面加载、服务器可达、创建表单可见');
    await ev("document.getElementById('createVersion').value='history';document.getElementById('createSide').value='rebel';document.getElementById('createBtn').click();'x'");
    let shown = false;
    for (let i = 0; i < 60; i++) { await sleep(200); try { if (await ev("!document.getElementById('roomPanel').classList.contains('hidden')")) { shown = true; break; } } catch (e) {} }
    check(shown, '点击创建后显示房间面板');
    const code = (await ev("document.getElementById('roomCode').textContent")).trim();
    console.log('  room code:', code, '| invite:', (await ev("document.getElementById('inviteLink').value")));
    check(/^[A-Z0-9]{4}$/.test(code), '显示 4 位房间号');
    const invite = await ev("document.getElementById('inviteLink').value");
    check(invite.indexOf('remote.html?room=' + code) >= 0, '生成邀请链接');
    check(await ev("document.getElementById('enterGame').classList.contains('disabled')"), '只有房主时「进入对局」不可用');
    // 另一个玩家通过 API 加入（模拟打开邀请链接并点加入）
    const jn = await (await fetch('http://127.0.0.1:' + PORT + '/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code }) })).json();
    check(jn.you === 'tang', '对手加入后自动执唐朝');
    let ready = false;
    for (let i = 0; i < 30; i++) { await sleep(300); if (await ev("!document.getElementById('enterGame').classList.contains('disabled')")) { ready = true; break; } }
    check(ready, '一方加入后大厅检测到双方到齐，进入对局可用');
    const enter = await ev("document.getElementById('enterGame').href");
    console.log('  enter:', enter);
    check(enter.indexOf('history/index.html?remote=rebel&room=' + code + '&token=') >= 0, '进入链接指向历史版 + 执叛军 + 带令牌');
    const enterText = await ev("document.getElementById('enterGame').textContent");
    check(enterText.indexOf('进入对局') >= 0, '按钮文字正确');
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    if (shot.result && shot.result.data) require('fs').writeFileSync(path.join(__dirname, '_lobby_preview.png'), Buffer.from(shot.result.data, 'base64'));
    console.log('\nPASS ' + pass + '  FAIL ' + fail);
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { if (child) child.kill(); } catch (e) {}
    try { server.kill(); } catch (e) {}
  }
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
})().catch(e => { console.error(e); process.exit(1); });
