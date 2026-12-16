/* Edge headless: 验证人机模式开关与 AI 自动行动
 * 用法：node tests/cdp-ai.cjs [path-to-game-index.html]
 */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const gameDir = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..');
const fileUrl = 'file:///' + gameDir.replace(/\\/g, '/') + '/index.html';
const PORT = 9340;
const profile = path.join(os.tmpdir(), 'anshi_cdp_ai_' + Date.now());
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(c, m) { if (c) { pass++; console.log('  OK ' + m); } else { fail++; console.log('  FAIL ' + m); } }

async function main() {
  const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1600,1150', '--hide-scrollbars', fileUrl + '?ai=rebel'], { stdio: 'ignore' });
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
    if (res.result && res.result.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 1500));
    return res.result && res.result.result ? res.result.result.value : undefined;
  }
  await send('Runtime.enable', {}); await send('Page.enable', {});
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') console.log('[page exception]', JSON.stringify(m.params.exceptionDetails).slice(0, 500));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.log('[page error]', m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 500));
  });
  await sleep(1000);

  check(await ev("!!window.AnshiAI"), 'AnshiAI 已加载');
  check(await ev("document.querySelector('#phasePanel').textContent.indexOf('人机对战') >= 0"), '侧栏显示「人机对战」提示');
  // 点击开始第 1 年 → 自动点弹窗 → 到达行动阶段
  await ev("document.querySelector('[data-act=startYear]').click(); 'x'");
  await sleep(400);
  for (let i = 0; i < 30; i++) {
    const hasModal = await ev("!!document.querySelector('#modalRoot .modal')");
    if (!hasModal) break;
    await ev("(function(){var b=document.querySelector('#modalRoot [data-mbtn]'); if(b) b.click();})()");
    await sleep(300);
  }
  await sleep(1200);
  let st = await ev("(function(){var s=window.__anshi.getState(); return {phase:s.phase,active:s.active,rebelHand:s.hands.rebel.length,tangHand:s.hands.tang.length,logTail:s.log.slice(-4).map(function(x){return x.text;})};})()");
  console.log('  after AI start:', JSON.stringify(st));
  check(st.phase === 'action', '进入 action 阶段');
  check(st.active === 'tang', 'AI（叛军）已行动并轮到唐朝（玩家）');
  check(st.rebelHand < 4 || st.logTail.join('').indexOf('AI') >= 0, 'AI 已打出过牌');

  // ---- 切到 ?ai=tang（AI 执唐）：把行动方临时设为 tang，等 AI 自动行动 ----
  const fileUrlTang = fileUrl + '?ai=tang';
  await send('Page.navigate', { url: fileUrlTang });
  await sleep(1500);
  // 同源 localStorage 会恢复上一段进度；确保是 action 阶段并把行动方设为 tang（AI）
  await ev("(function(){var s=window.__anshi.getState(); if (s.phase==='action') { s.active='tang'; window.__anshi.render(); } return 1;})()");
  await sleep(1300);
  let st2 = await ev("(function(){var s=window.__anshi.getState(); return {phase:s.phase,active:s.active,tangHand:s.hands.tang.length,rebelHand:s.hands.rebel.length,logTail:s.log.slice(-3).map(function(x){return x.text;})};})()");
  console.log('  after AI tang:', JSON.stringify(st2));
  check(st2.phase === 'action' && st2.active === 'rebel', 'AI（唐朝）行动后轮到叛军（玩家）');

  console.log('\nPASS ' + pass + '  FAIL ' + fail);
  ws.close(); child.kill();
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
}
main().catch(e => { console.error(e); process.exit(1); });
