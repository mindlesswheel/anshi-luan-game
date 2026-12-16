/* Edge headless CDP：验证「每单位一枚独立棋子」与三类单位的样式区分 */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const gameDir = path.resolve(__dirname, '..');
const url = 'file:///' + gameDir.replace(/\\/g, '/') + '/index.html';
const PORT = 9339;
const profile = path.join(os.tmpdir(), 'anshi_cdp_pieces_' + Date.now());
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(c, m) { if (c) { pass++; console.log('  OK ' + m); } else { fail++; console.log('  FAIL ' + m); } }

async function main() {
  const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1600,1150', '--hide-scrollbars', url], { stdio: 'ignore' });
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
    if (res.result && res.result.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 1200));
    return res.result && res.result.result ? res.result.result.value : undefined;
  }
  await send('Runtime.enable', {}); await send('Page.enable', {});
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') console.log('[page exception]', JSON.stringify(m.params.exceptionDetails).slice(0, 400));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.log('[page error]', m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 400));
  });
  await sleep(900);

  const info = await ev("(function(){var s=window.__anshi.getState();var alive=s.units.filter(function(u){return u.alive;});var ps=[].slice.call(document.querySelectorAll('.piece'));return {alive:alive.length,pieces:ps.length,ids:ps.map(function(p){return p.getAttribute('data-unit');}),tang:document.querySelectorAll('.piece.tang').length,rebel:document.querySelectorAll('.piece.rebel').length,fanzhen:document.querySelectorAll('.piece.fanzhen').length,clusters:document.querySelectorAll('.unit-cluster').length};})()");
  console.log(JSON.stringify(info));
  check(info.alive === info.pieces, '棋子数 = 存活单位数 (' + info.pieces + ')');
  check(new Set(info.ids).size === info.ids.length, '每个单位都是独立棋子（无重复/无遗漏）');
  check(info.tang > 0 && info.rebel > 0 && info.fanzhen > 0, '三种单位类型棋子都存在');
  check(info.clusters > 0, '按地块分组成簇');
  const lens = await ev("[].map.call(document.querySelectorAll('.piece'),function(p){return p.textContent.trim().length;})");
  check(lens.every(function(l){return l === 1;}), '棋面只显示单位名首字（每枚 1 个字）');
  const sz = await ev("(function(){var p=document.querySelector('.piece');var r=p.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height)};})()");
  console.log('   piece size:', JSON.stringify(sz));
  check(sz.w <= 28 && sz.h <= 28, '棋子为紧凑小尺寸（≤28px）');

  // 点击棋子应能选中该地块
  const sel = await ev("(function(){var p=document.querySelector('.piece[data-unit=lilongji]'); if(!p) return 'no piece'; p.click(); return 1;})()");
  await sleep(150);
  const rc = await ev("document.querySelector('#regionCard').textContent");
  check(rc.indexOf('长安') >= 0 && rc.indexOf('李隆基') >= 0, '点击棋子可选中所在地块并显示该单位');

  // 多单位同格：范阳的 安禄山 + 卢龙 是两枚棋子
  const fy = await ev("(function(){var cs=document.querySelectorAll('.unit-cluster[data-cluster=fanyang] .piece');return cs.length;})()");
  check(fy === 2, '范阳显示 2 枚棋子（安禄山 + 卢龙），got ' + fy);

  console.log('\nPASS ' + pass + '  FAIL ' + fail);
  ws.close(); child.kill();
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
}
main().catch(e => { console.error(e); process.exit(1); });
