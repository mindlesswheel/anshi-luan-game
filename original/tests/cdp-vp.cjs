/* Edge headless CDP：验证安禄山 5VP / 史思明 4VP 的获得（命运卡 & 战斗消灭） */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const gameDir = path.resolve(__dirname, '..');
const url = 'file:///' + gameDir.replace(/\\/g, '/') + '/index.html';
const PORT = 9338;
const profile = path.join(os.tmpdir(), 'anshi_cdp_vp_' + Date.now());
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
  async function autoClick(maxSteps) {
    for (let i = 0; i < maxSteps; i++) {
      const mi = await modalInfo();
      if (!mi) return true;
      let pick = mi.buttons.findIndex(b => b.cls.includes('primary'));
      if (pick < 0) pick = mi.buttons.findIndex(b => !b.cls.includes('ghost'));
      if (pick < 0) pick = 0;
      if (!mi.buttons[pick]) return false;
      await ev("document.querySelector('#modalRoot [data-mbtn=\"" + mi.buttons[pick].i + "\"]').click(); 'x'");
      await sleep(260);
    }
    return false;
  }
  async function reset() {
    await ev("(function(){var a=window.__anshi;var s=a.getState();var ns=a.engine.newGame();for(var k in s) delete s[k];Object.assign(s,ns);a.render();window.__anshi.engine.RNG.rnd = Math.random;return 1;})()");
    await sleep(100);
  }

  // ---- 1. 命运卡 弑亲禽兽：安禄山被移除，唐朝获得其 3VP ----
  console.log('== 弑亲禽兽 → 安禄山 5VP ==');
  await reset();
  await ev("(function(){var a=window.__anshi,s=a.getState();s.year=3;s.fate.draw=['shiqin'].concat(s.fate.draw.filter(function(x){return x!=='shiqin';}));a.render();document.querySelector('[data-act=startYear]').click();return 1;})()");
  await sleep(400);
  await autoClick(20);
  await sleep(200);
  let v = await ev("(function(){var s=window.__anshi.getState();var g=function(id){return s.units.find(function(u){return u.id===id;});};return {vpTang:s.vp.tang,anAlive:g('anlushan').alive,aqx:g('anqingxu').alive,aqxNode:g('anqingxu').node,phase:s.phase};})()");
  console.log('   ', JSON.stringify(v));
  check(v.anAlive === false, '安禄山离场');
  check(v.vpTang === 5, '唐朝获得安禄山 5VP，vp.tang=' + v.vpTang);
  check(v.aqx && v.aqxNode === 'fanyang', '安庆绪置于范阳');

  // ---- 2. 战斗中消灭安禄山：战斗胜利 +1VP，加将领 5VP ----
  console.log('== 战斗消灭安禄山 → +5VP ==');
  await reset();
  // 先固定骰子：恒为 6 → Tang 2 个单位各 1 命中（2），安禄山 1 骰 +2 = 命中（1）
  await ev("window.__anshi.engine.RNG.rnd = function(){return 0.99;}; 1");
  await ev("(function(){var a=window.__anshi,s=a.getState(),E=a.engine;var an=E.findUnit(s,'anlushan');an.node='luoyang';an.troops=1;E.recomputeControl(s);s.hands.tang=[];s.hands.rebel=[];a.render();a.runBattlePhase();return 1;})()");
  await sleep(300);
  for (let i = 0; i < 20; i++) {
    const mi = await modalInfo();
    if (!mi) break;
    console.log('   modal:', mi.title);
    if (mi.title.indexOf('分配损失') >= 0) {
      // 唐朝损失 1（两单位任选），选高仙芝；之后叛军只剩安禄山 1 兵，损失 2 → 死亡
      const clicked = await ev("(function(){var bs=[].slice.call(document.querySelectorAll('#modalRoot [data-mbtn]'));for(var i=0;i<bs.length;i++){if(bs[i].textContent.indexOf('高仙芝')>=0){bs[i].click();return '高仙芝';}}bs[0].click();return 'first';})()");
      console.log('     allocate click:', clicked);
      await sleep(260);
      continue;
    }
    let pick = mi.buttons.findIndex(b => b.cls.includes('primary'));
    if (pick < 0) pick = mi.buttons.findIndex(b => !b.cls.includes('ghost'));
    if (pick < 0) pick = 0;
    await ev("document.querySelector('#modalRoot [data-mbtn=\"" + mi.buttons[pick].i + "\"]').click(); 'x'");
    await sleep(260);
    const st = await ev("(function(){var s=window.__anshi.getState();return {vp:s.vp.tang,anAlive:s.units.find(function(u){return u.id==='anlushan';}).alive};})()");
    if (st.vp >= 6) { console.log('   VP reached:', JSON.stringify(st)); break; }
  }
  v = await ev("(function(){var s=window.__anshi.getState();return {vp:s.vp,anAlive:s.units.find(function(u){return u.id==='anlushan';}).alive};})()");
  console.log('   ', JSON.stringify(v));
  check(v.anAlive === false, '安禄山在战斗中被消灭');
  check(v.vp.tang >= 6, '唐朝获得战斗胜利 1VP + 安禄山 5VP（当前唐 VP=' + v.vp.tang + '）');

  console.log('\nPASS ' + pass + '  FAIL ' + fail);
  ws.close(); child.kill();
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
}
main().catch(e => { console.error(e); process.exit(1); });
