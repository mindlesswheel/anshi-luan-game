/* 验证局内「返回标题」按钮：链接、跳转、保存进度；以及独立副本的标题路径回退 */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const hubDir = path.resolve(__dirname, '..');
const wsDir = path.resolve(hubDir, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(c, m) { if (c) { pass++; console.log('  OK ' + m); } else { fail++; console.log('  FAIL ' + m); } }
function fileUrl(p) { return 'file:///' + p.replace(/\\/g, '/'); }

(async function main() {
  const profile = path.join(os.tmpdir(), 'anshi_backhome_' + Date.now());
  const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=9367', '--user-data-dir=' + profile, '--window-size=1600,1150', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
  let ws;
  try {
    let wsUrl = null;
    for (let i = 0; i < 60; i++) {
      await sleep(300);
      try {
        const list = await (await fetch('http://127.0.0.1:9367/json/list')).json();
        const page = list.find(t => t.type === 'page');
        if (page && page.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
      } catch (e) {}
    }
    if (!wsUrl) throw new Error('no browser page');
    ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pending = new Map();
    ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    function send(method, params) { return new Promise(resolve => { const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params: params || {} })); }); }
    async function ev(expr) {
      const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (res.result && res.result.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 1000));
      return res.result && res.result.result ? res.result.result.value : undefined;
    }
    async function goto(url) { await send('Page.navigate', { url }); await sleep(700); }
    async function waitFor(expr, ms) { const until = Date.now() + (ms || 7000); while (Date.now() < until) { try { if (await ev(expr)) return true; } catch (e) {} await sleep(150); } return false; }
    await send('Runtime.enable', {}); await send('Page.enable', {});

    const original = path.join(hubDir, 'original', 'index.html');
    await goto(fileUrl(original));
    check(await waitFor("!!window.__anshi && !!document.getElementById('btnHome')", 7000), '原版局内出现「返回标题」按钮');
    check((await ev("document.getElementById('btnHome').textContent.trim()")) === '返回标题', '按钮文字：返回标题');
    check((await ev("document.getElementById('btnHome').getAttribute('href')")) === '../index.html', '合集原版按钮指向 ../index.html');
    // 修改一个可保存的状态值，然后返回标题
    await ev("(function(){var s=window.__anshi.getState();s.vp.tang=7;window.__anshi.render();return 1;})()");
    await sleep(150);
    await ev("document.getElementById('btnHome').click(); 'x'");
    check(await waitFor("location.href.indexOf('/anshi-hub/index.html')>=0", 5000), '点击后跳转到合集标题页面');
    check(await waitFor("!!document.querySelector('a.hub-tutorial') && !!document.querySelector('a.hub-remote-link')", 4000), '到达的确实是标题界面（有教程/远程联机入口）');
    const titlePath = await ev('location.pathname');
    console.log('  after back:', titlePath);

    // 重新进入原版：刚才的进度应已保存
    await goto(fileUrl(original));
    check(await waitFor("!!window.__anshi", 5000), '重新进入原版加载成功');
    const savedVp = await ev("window.__anshi.getState().vp.tang");
    check(savedVp === 7, '返回前自动保存了进度（恢复 VP=7）');

    // 历史版也应有按钮并指向 ../index.html
    const hist = path.join(hubDir, 'history', 'index.html');
    await goto(fileUrl(hist));
    check(await waitFor("!!window.__anshi && !!document.getElementById('btnHome')", 5000), '历史版局内出现「返回标题」按钮');
    check((await ev("document.getElementById('btnHome').getAttribute('href')")) === '../index.html', '合集历史版按钮指向 ../index.html');

    // 独立副本：anshi-game 的标题路径回退到 ../anshi-hub/index.html
    const standalone = path.join(wsDir, 'anshi-game', 'index.html');
    await goto(fileUrl(standalone));
    check(await waitFor("!!window.__anshi && !!document.getElementById('btnHome')", 5000), '独立原版副本出现「返回标题」按钮');
    check((await ev("document.getElementById('btnHome').getAttribute('href')")) === '../anshi-hub/index.html', '独立副本的标题路径回退到合集标题');
    await ev("document.getElementById('btnHome').click(); 'x'");
    check(await waitFor("location.href.indexOf('/anshi-hub/index.html')>=0", 5000), '独立副本返回的也是合集标题页');

    console.log('\nPASS ' + pass + '  FAIL ' + fail);
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { child.kill(); } catch (e) {}
  }
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
})().catch(e => { console.error(e); process.exit(1); });
