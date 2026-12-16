/* Edge headless: 人机模式下战斗阶段的 AI 自动决策（分配损失/撤退/补给/下一回合）
 * node tests/cdp-ai-battle.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const gameDir = path.resolve(__dirname, '..');
const fileUrl = 'file:///' + gameDir.replace(/\\/g, '/') + '/index.html?ai=rebel';
const PORT = 9341;
const profile = path.join(os.tmpdir(), 'anshi_cdp_ai_battle_' + Date.now());
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(c, m) { if (c) { pass++; console.log('  OK ' + m); } else { fail++; console.log('  FAIL ' + m); } }

async function main() {
  const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1600,1150', '--hide-scrollbars', fileUrl], { stdio: 'ignore' });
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

  async function clickModals(max) {
    for (let i = 0; i < max; i++) {
      const mi = await ev("(function(){var m=document.querySelector('#modalRoot .modal'); if(!m) return null; var t=m.querySelector('.modal-title'); var bs=[].slice.call(m.querySelectorAll('[data-mbtn]')); return {title:t?t.textContent.trim():'', buttons:bs.map(function(b){return {i:b.getAttribute('data-mbtn'),t:b.textContent.trim().replace(/\\s+/g,' ').slice(0,70),cls:b.className};})};})()");
      if (!mi) return;
      console.log('   modal:', mi.title);
      let pick = mi.buttons.findIndex(b => b.cls.includes('primary'));
      if (pick < 0) pick = mi.buttons.findIndex(b => !b.cls.includes('ghost'));
      if (pick < 0) pick = 0;
      if (mi.buttons[pick]) {
        await ev("document.querySelector('#modalRoot [data-mbtn=\"" + mi.buttons[pick].i + "\"]').click(); 'x'");
      }
      await sleep(300);
    }
  }

  // 开始第 1 年，AI 先手自动行动，然后轮到玩家（唐）
  await ev("document.querySelector('[data-act=startYear]').click(); 'x'");
  await sleep(500);
  await clickModals(30);
  await sleep(1200);

  let st = await ev("(function(){var s=window.__anshi.getState();return {phase:s.phase,active:s.active,year:s.year,tang:s.hands.tang.length,rebel:s.hands.rebel.length};})()");
  console.log('  begin:', JSON.stringify(st));
  check(st.phase === 'action', '开局行动阶段');

  // 构造一场洛阳对峙：安禄山到洛阳（4 兵），清空手牌后直接进入战斗阶段
  await ev("(function(){var a=window.__anshi,s=a.getState(),E=a.engine;var an=E.findUnit(s,'anlushan');an.node='luoyang';an.troops=4;E.recomputeControl(s);s.hands.tang=[];s.hands.rebel=[];a.render();a.runBattlePhase();return 1;})()");
  await sleep(700);
  // 自动点过战斗报告、唐的损失分配、结算、年终、下一年等所有弹窗
  for (let k = 0; k < 3; k++) { await clickModals(60); await sleep(400); }
  await sleep(1000);
  st = await ev("(function(){var s=window.__anshi.getState();return {phase:s.phase,active:s.active,year:s.year,tang:s.hands.tang.length,rebel:s.hands.rebel.length,vp:s.vp,winner:s.winner};})()");
  console.log('  after battle+transition:', JSON.stringify(st));
  check(st.year >= 2 || st.phase === 'over', '战斗后流程推进（进入下一年/终局）');
  check(st.phase !== 'battle' && st.phase !== 'supply', '没有卡在战斗/补给阶段');
  console.log('\nPASS ' + pass + '  FAIL ' + fail);
  ws.close(); child.kill();
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
}
main().catch(e => { console.error(e); process.exit(1); });
