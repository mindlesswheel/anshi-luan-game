/* 郭子仪不再是策略牌：开局即作为唐朝单位在九原（满兵力4）；旧存档中的该牌会被清理 */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const gameDir = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..');
const url = 'file:///' + gameDir.replace(/\\/g, '/') + '/index.html';
const PORT = 9383;
const profile = path.join(os.tmpdir(), 'anshi_guoziyi_start_' + Date.now());
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(c, m) { if (c) { pass++; console.log('  OK ' + m); } else { fail++; console.log('  FAIL ' + m); } }
(async function main() {
  const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1600,1150', '--hide-scrollbars', url], { stdio: 'ignore' });
  let ws;
  try {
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
    ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pending = new Map();
    ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    function send(method, params) { return new Promise(resolve => { const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params: params || {} })); }); }
    async function ev(expr) {
      const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (res.result && res.result.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 1500));
      return res.result && res.result.result ? res.result.result.value : undefined;
    }
    await send('Runtime.enable', {}); await send('Page.enable', {});
    await sleep(900);

    let data = await ev("(function(){var D=window.GameData;var T=Object.keys(D.STRATEGY).filter(function(k){return D.STRATEGY[k].side==='tang';});var R=Object.keys(D.STRATEGY).filter(function(k){return D.STRATEGY[k].side==='rebel';});var g=D.UNITS.find(function(u){return u.id==='guoziyi';});return {has:!!D.STRATEGY.guoziyi,types:Object.keys(D.STRATEGY).length,tangTypes:T.length,tangCards:T.reduce(function(n,k){return n+D.STRATEGY[k].copies;},0),rebelTypes:R.length,rebelCards:R.reduce(function(n,k){return n+D.STRATEGY[k].copies;},0),start:g.start,troops:g.troops,note:g.note};})()");
    console.log('  data:', JSON.stringify(data));
    check(data.has === false, '郭子仪策略牌已从 STRATEGY 数据中删除');
    check(data.start === 'jiuyuan' && data.troops === 4, '郭子仪单位定义：start=jiuyuan，troops=4');
    let st = await ev("(function(){var a=window.__anshi,s=a.getState(),E=a.engine;var u=E.findUnit(s,'guoziyi');var has=[];['tang','rebel'].forEach(function(side){s.hands[side].forEach(function(id){if(id==='guoziyi')has.push('hand:'+side);});['draw','discard','removed'].forEach(function(k){s.decks[side][k].forEach(function(id){if(id==='guoziyi')has.push('deck:'+side+':'+k);});});});return {alive:u.alive,node:u.node,troops:u.troops,owner:E.unitOwner(u),control:E.controls(s,'jiuyuan'),hasCard:has,flag:Object.prototype.hasOwnProperty.call(s.flags,'guoziyi')};})()");
    console.log('  new game:', JSON.stringify(st));
    check(st.alive && st.node === 'jiuyuan' && st.troops === 4 && st.owner === 'tang' && st.control === 'tang', '开局：郭子仪（4兵力）已在唐朝控制的九原');
    check(st.hasCard.length === 0 && !st.flag, '开局手牌与所有牌堆都不再含郭子仪策略牌，旧标记也未创建');

    // 开始第 1 年，检查不会从牌堆/手牌出现郭子仪策略牌，但场上的郭子仪仍在九原。
    await ev("(function(){var a=window.__anshi,s=a.getState();if(window.GameData.YEAR_INFO.length===9){a.render();return 1;}s.fate.draw=['duizhi1'].concat(s.fate.draw.filter(function(x){return x!=='duizhi1';}));a.render();return 1;})()");
    await ev("document.querySelector('[data-act=startYear]').click(); 'x'"); await sleep(350);
    for (let i = 0; i < 60; i++) {
      const p = await ev("(function(){var s=window.__anshi.getState();return {phase:s.phase,modal:!!document.querySelector('#modalRoot .modal')};})()");
      if (p.phase === 'action') break;
      if (p.modal) { await ev("(function(){var bs=[].slice.call(document.querySelectorAll('#modalRoot [data-mbtn]'));for(var i=0;i<bs.length;i++){if(!bs[i].disabled){bs[i].click();return true;}}return false;})()"); await sleep(280); } else await sleep(160);
    }
    let yr = await ev("(function(){var s=window.__anshi.getState(),E=window.__anshi.engine,u=E.findUnit(s,'guoziyi');var hasCard=[];s.hands.tang.concat(s.hands.rebel).forEach(function(id){if(id==='guoziyi')hasCard.push(id);});return {phase:s.phase,tangCount:s.hands.tang.length,expected:E.yearDrawCounts(s).tang,guoInHand:hasCard.length,guoInDraw:s.decks.tang.draw.indexOf('guoziyi')>=0,guoAlive:u.alive,guoNode:u.node,guoTroops:u.troops,hasFlag:Object.prototype.hasOwnProperty.call(s.flags,'guoziyi'),logs:s.log.map(function(l){return l.text;}).filter(function(t){return t.indexOf('郭子仪')>=0;})};})()");
    console.log('  after startYear:', JSON.stringify(yr));
    check(yr.phase === 'action' && yr.guoInHand === 0 && !yr.guoInDraw && !yr.hasFlag, '第一年：手牌/牌堆均没有郭子仪策略牌，也不再触发第一年必抽');
    check(yr.tangCount === yr.expected, '第一年唐手牌数等于正常抽牌数（无郭子仪保底抽牌）');
    check(yr.guoAlive && yr.guoNode === 'jiuyuan' && yr.guoTroops === 4, '开始第一年后郭子仪仍以4兵力在九原');
    check(yr.logs.length === 0, '战报没有「郭子仪」策略牌抽取/事件记录');

    // 旧存档清理：往当前存档塞入旧版郭子仪手牌与牌堆，刷新后应被自动移除
    await ev("(function(){var s=window.__anshi.getState();s.hands.tang.push('guoziyi');s.decks.tang.draw.push('guoziyi');s.decks.tang.discard.push('guoziyi');localStorage.setItem('anshi_luan_save_v1',JSON.stringify({v:1,S:s}));return 1;})()");
    await ev("location.reload(); 1"); await sleep(1200);
    let migrated = await ev("(function(){var s=window.__anshi.getState(),E=window.__anshi.engine,u=E.findUnit(s,'guoziyi');return {hand:s.hands.tang.indexOf('guoziyi')>=0,draw:s.decks.tang.draw.indexOf('guoziyi')>=0,discard:s.decks.tang.discard.indexOf('guoziyi')>=0,alive:u.alive,node:u.node,troops:u.troops};})()");
    console.log('  after old-save reload:', JSON.stringify(migrated));
    check(!migrated.hand && !migrated.draw && !migrated.discard, '读取旧存档时自动清理手牌/摸牌堆/弃牌堆中的郭子仪策略牌');
    check(migrated.alive && migrated.node === 'jiuyuan' && migrated.troops === 4, '旧存档中的郭子仪单位仍保留在九原且4兵力');

    console.log('\nPASS ' + pass + '  FAIL ' + fail);
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { child.kill(); } catch (e) {}
  }
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
})().catch(e => { console.error(e); process.exit(1); });
