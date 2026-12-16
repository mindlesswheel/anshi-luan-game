/* Edge headless: 验证标题界面链接与「人机对战」选择跳转 */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const hubDir = path.resolve(__dirname, '..');
const fileUrl = 'file:///' + hubDir.replace(/\\/g, '/') + '/index.html';
const PORT = 9342;
const profile = path.join(os.tmpdir(), 'anshi_hub_test_' + Date.now());
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(c, m) { if (c) { pass++; console.log('  OK ' + m); } else { fail++; console.log('  FAIL ' + m); } }

async function main() {
  const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1500,1150', '--hide-scrollbars', fileUrl], { stdio: 'ignore' });
  let wsUrl = null;
  for (let i = 0; i < 60; i++) {
    await sleep(300);
    try {
      const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
      const page = list.find(t => t.type === 'page' && t.url.startsWith('file:'));
      if (page && page.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch (e) {}
  }
  if (!wsUrl) throw new Error('no page');
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let msgId = 0; const pending = new Map();
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  function send(method, params) { return new Promise(resolve => { const id = ++msgId; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params: params || {} })); }); }
  async function ev(expr) {
    const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (res.result && res.result.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 1000));
    return res.result && res.result.result ? res.result.result.value : undefined;
  }
  await send('Runtime.enable', {}); await send('Page.enable', {});
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') console.log('[page exception]', JSON.stringify(m.params.exceptionDetails).slice(0, 300));
  });
  await sleep(800);

  const links = await ev("[].map.call(document.querySelectorAll('a.card'), function(a){return a.getAttribute('href');})");
  console.log('  links:', JSON.stringify(links));
  check(links.indexOf('original/index.html') >= 0, '原版入口链接存在');
  check(links.indexOf('history/index.html') >= 0, '历史版入口链接存在');
  check(await ev("!!document.getElementById('aiVersion') && !!document.getElementById('aiHuman') && !!document.getElementById('aiStart')"), '人机对战表单存在');
  check(await ev("!!document.querySelector('a.hub-tutorial') && document.querySelector('a.hub-tutorial').getAttribute('href')==='tutorial.html'"), '标题页有新手教程入口');
  check(await ev("!!document.querySelector('a.hub-remote-link') && document.querySelector('a.hub-remote-link').getAttribute('href')==='remote.html'"), '标题页有远程联机入口');

  // 选择：历史版 + 玩家执叛军（AI 应执唐 → ?ai=tang）
  await ev("document.getElementById('aiVersion').value='history'; document.getElementById('aiHuman').value='rebel'; document.getElementById('aiStart').click(); 'x'");
  await sleep(1500);
  for (let i = 0; i < 30; i++) { try { if (await ev("!!window.__anshi")) break; } catch (e) {} await sleep(200); }
  const href = await ev('location.href');
  console.log('  after aiStart href:', href);
  check(href.indexOf('history/index.html') >= 0 && href.indexOf('ai=tang') >= 0, '历史版 + 玩家执叛军 → ?ai=tang (AI 执唐)');
  check(await ev("!!window.AnshiAI && !!window.__anshi"), '跳转后 AI 模块与游戏已加载');
  const ttl = await ev('document.title');
  console.log('  title:', ttl);

  // 再回标题页测试原版 + 玩家执唐 → ?ai=rebel
  await send('Page.navigate', { url: fileUrl });
  for (let i = 0; i < 50; i++) { await sleep(200); try { if (await ev("!!document.getElementById('aiStart')")) break; } catch (e) {} }
  await ev("document.getElementById('aiVersion').value='original'; document.getElementById('aiHuman').value='tang'; document.getElementById('aiStart').click(); 'x'");
  await sleep(1400);
  for (let i = 0; i < 30; i++) { try { if (await ev("!!window.__anshi")) break; } catch (e) {} await sleep(200); }
  const href2 = await ev('location.href');
  console.log('  after aiStart href2:', href2);
  check(href2.indexOf('original/index.html') >= 0 && href2.indexOf('ai=rebel') >= 0, '原版 + 玩家执唐 → ?ai=rebel (AI 执叛军)');

  console.log('\nPASS ' + pass + '  FAIL ' + fail);
  ws.close(); child.kill();
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
}
main().catch(e => { console.error(e); process.exit(1); });
