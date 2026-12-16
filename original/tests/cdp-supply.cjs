/* Edge headless CDP：补给阶段（超编解散/支付VP、年终结算、下一年开始） */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const gameDir = path.resolve(__dirname, '..');
const url = 'file:///' + gameDir.replace(/\\/g, '/') + '/index.html';
const PORT = 9337;
const profile = path.join(os.tmpdir(), 'anshi_cdp_supply_' + Date.now());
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

  async function modalInfo() {
    return await ev("(function(){var m=document.querySelector('#modalRoot .modal'); if(!m) return null; var t=m.querySelector('.modal-title'); return {title:t?t.textContent.trim():'', buttons:[].slice.call(m.querySelectorAll('[data-mbtn]')).map(function(b){return {i:b.getAttribute('data-mbtn'),t:b.textContent.trim().replace(/\\s+/g,' ').slice(0,90),cls:b.className};})};})()");
  }

  // 构造：把安禄山与史思明放到洛阳 → 叛军在洛阳 8 兵力，补给时超出 2
  await ev("(function(){var a=window.__anshi,s=a.getState(),E=a.engine;var g=function(id){return s.units.find(function(u){return u.id===id;});};g('anlushan').node='luoyang';g('shisiming').node='luoyang';E.recomputeControl(s);a.render();a.runSupplyPhase();return 1;})()");
  await sleep(500);

  let sawSupply = false, sawYearEnd = false;
  for (let i = 0; i < 40; i++) {
    const mi = await modalInfo();
    if (!mi) { await sleep(250); const mi2 = await modalInfo(); if (!mi2) break; }
    const info = mi || await modalInfo();
    console.log('  modal:', info.title);
    if (info.title.indexOf('补给') >= 0) {
      sawSupply = true;
      const b = info.buttons.find(x => x.t.indexOf('支付') >= 0);
      await ev("document.querySelector('#modalRoot [data-mbtn=\"" + b.i + "\"]').click(); 'x'");
      await sleep(300);
      continue;
    }
    if (info.title.indexOf('年终结算') >= 0) {
      sawYearEnd = true;
      await ev("document.querySelector('#modalRoot [data-mbtn=\"" + info.buttons[0].i + "\"]').click(); 'x'");
      await sleep(400);
      continue;
    }
    let pick = info.buttons.findIndex(b => b.cls.includes('primary'));
    if (pick < 0) pick = info.buttons.findIndex(b => !b.cls.includes('ghost'));
    if (pick < 0) pick = 0;
    await ev("document.querySelector('#modalRoot [data-mbtn=\"" + info.buttons[pick].i + "\"]').click(); 'x'");
    await sleep(320);
  }
  await sleep(300);
  check(sawSupply, '补给阶段出现超编处理对话框');
  check(sawYearEnd, '出现年终结算对话框');
  const st = await ev("(function(){var s=window.__anshi.getState();return {year:s.year,phase:s.phase,vp:s.vp,an:s.units.find(function(u){return u.id==='anlushan';}).node,shi:s.units.find(function(u){return u.id==='shisiming';}).node};})()");
  console.log('  final:', JSON.stringify(st));
  check(st.year === 2, '进入第 2 年');
  check(st.vp.rebel === -2, '支付 2 VP 后叛军 VP 为 -2');
  console.log('PASS ' + pass + '  FAIL ' + fail);
  ws.close(); child.kill();
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
}
main().catch(e => { console.error(e); process.exit(1); });
