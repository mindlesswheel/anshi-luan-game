/* Edge headless CDP：测试移动 / 劝说 / 征兵 / 清君侧 / 强袭 / 命运卡 等交互流程 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const gameDir = path.resolve(__dirname, '..');
const url = 'file:///' + gameDir.replace(/\\/g, '/') + '/index.html';
const PORT = 9335;
const profile = path.join(os.tmpdir(), 'anshi_cdp_flows_' + Date.now());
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
    if (res.result && res.result.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 1500));
    return res.result && res.result.result ? res.result.result.value : undefined;
  }
  await send('Runtime.enable', {}); await send('Page.enable', {});
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') console.log('[page exception]', JSON.stringify(m.params.exceptionDetails).slice(0, 500));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.log('[page error]', m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 500));
  });
  await sleep(900);

  async function modalInfo() {
    return await ev("(function(){var m=document.querySelector('#modalRoot .modal'); if(!m) return null; var t=m.querySelector('.modal-title'); return {title:t?t.textContent.trim():'', buttons:[].slice.call(m.querySelectorAll('[data-mbtn]')).map(function(b){return {i:b.getAttribute('data-mbtn'),t:b.textContent.trim().replace(/\\s+/g,' ').slice(0,90),cls:b.className};})};})()");
  }
  async function clickModalByText(sub) {
    const ok = await ev("(function(){var bs=[].slice.call(document.querySelectorAll('#modalRoot [data-mbtn]'));for(var i=0;i<bs.length;i++){if(bs[i].textContent.indexOf(" + JSON.stringify(sub) + ")>=0){bs[i].click();return true;}}return false;})()");
    if (!ok) console.log('   !! modal button not found:', sub);
    await sleep(220);
    return ok;
  }
  async function reset() {
    // mutate the in-closure state object to a fresh newGame
    await ev("(function(){var a=window.__anshi;var s=a.getState();var ns=a.engine.newGame();for(var k in s) delete s[k];Object.assign(s,ns);a.render();return 1;})()");
    await sleep(120);
  }
  async function setAction(side, cards, otherCards) {
    await ev("(function(){var a=window.__anshi,s=a.getState();s.phase='action';s.active=" + JSON.stringify(side) + ";s.hands." + side + "=" + JSON.stringify(cards) + ";s.hands." + (side === 'rebel' ? 'tang' : 'rebel') + "=" + JSON.stringify(otherCards || ['shoujian']) + ";a.render();return 1;})()");
    await sleep(120);
    await ev("document.querySelector('[data-act=viewHand][data-side=" + side + "').click(); 'x'");
    await sleep(100);
  }

  /* ================= 移动（单单位） ================= */
  console.log('\n== TEST A: 单个单位移动 ==');
  await reset();
  await setAction('rebel', ['yexin'], ['shoujian']);
  await ev("document.querySelector('[data-card=yexin]').click(); 'x'"); await sleep(220);
  await clickModalByText('使用行动点');
  await clickModalByText('移动');
  await clickModalByText('单个单位移动');
  // 直接在地图上点击安禄山（不再弹列表）
  check(await ev("!!document.querySelector('.piece.pickable[data-unit=anlushan]')"), '可移动的安禄山在地图上高亮');
  await ev("document.querySelector('.piece.pickable[data-unit=anlushan]').click(); 'x'"); await sleep(250);
  const tc = await ev("document.querySelectorAll('.node.targetable').length");
  check(tc > 0, '移动目的地高亮出现 (' + tc + ' 个)');
  const hasDing = await ev("!!document.querySelector('.node.targetable[data-node=dingzhou]')");
  check(hasDing, '定州在可达范围内');
  await ev("document.querySelector('.node.targetable[data-node=dingzhou]').click(); 'x'"); await sleep(300);
  let st = await ev("(function(){var s=window.__anshi.getState();return {an:s.units.find(function(u){return u.id==='anlushan';}).node, active:s.active, hand:s.hands.rebel.length, owner:s.regions.dingzhou.owner};})()");
  console.log('   ', JSON.stringify(st));
  check(st.an === 'dingzhou', '安禄山移动一步到定州');
  const tcA2 = await ev("document.querySelectorAll('.node.targetable').length");
  const stopA = await ev("!!document.querySelector('[data-act=stopPick]')");
  check(tcA2 > 0 && stopA, '仍在逐步移动：出现下一格高亮与「结束移动」按钮');
  await ev("document.querySelector('[data-act=stopPick]').click(); 'x'"); await sleep(300);
  st = await ev("(function(){var s=window.__anshi.getState();return {an:s.units.find(function(u){return u.id==='anlushan';}).node, active:s.active, hand:s.hands.rebel.length, owner:s.regions.dingzhou.owner};})()");
  console.log('   ', JSON.stringify(st));
  check(st.active === 'tang', '结束移动后轮换到唐朝');
  check(st.hand === 0, '行动点使用后手牌减少');

  /* ================= 劝说 ================= */
  console.log('\n== TEST B: 劝说 ==');
  await reset();
  await setAction('rebel', ['yexin'], ['shoujian']);
  await ev("document.querySelector('[data-card=yexin]').click(); 'x'"); await sleep(220);
  await clickModalByText('使用行动点');
  await clickModalByText('劝说');
  await sleep(250);
  const ph = await ev("(function(){var h=document.querySelector('#hintBar');return {hint:h.textContent,pickable:document.querySelectorAll('.piece.pickable').length,has:!!document.querySelector('.piece.pickable[data-unit=fz_weibo]')};})()");
  console.log('   persuade hint:', ph.hint.slice(0,90), '| pickable', ph.pickable);
  check(ph.pickable > 0 && ph.hint.indexOf('劝说') >= 0, '劝说目标改为地图高亮');
  check(ph.has, '魏博在地图上高亮可选');
  await ev("document.querySelector('.piece.pickable[data-unit=fz_weibo]').click(); 'x'"); await sleep(250);
  const rmod = await modalInfo();
  console.log('   result modal:', rmod && rmod.title, '|', rmod && rmod.buttons.map(b => b.t).join(','));
  await clickModalByText('确定'); await sleep(250);
  const afterPersuade = await ev("(function(){var s=window.__anshi.getState();var w=s.units.find(function(u){return u.id==='fz_weibo';});return {align:w.align,active:s.active,hand:s.hands.rebel.length};})()");
  console.log('   ', JSON.stringify(afterPersuade));
  check(afterPersuade.active === 'tang', '劝说后轮换到唐朝');
  check(afterPersuade.align === -1 || afterPersuade.align === 0, '魏博状态发生变化（成功则加入叛军，否则保持）');

  /* ================= 征兵 ================= */
  console.log('\n== TEST C: 征兵 ==');
  await reset();
  // 初始叛军单位全满，先让安禄山损失两点兵力，才能显示可增援选项
  await ev("(function(){var s=window.__anshi.getState();s.units.find(function(u){return u.id==='anlushan';}).troops=2;return 1;})()");
  await setAction('rebel', ['yexin'], ['shoujian']);
  await ev("document.querySelector('[data-card=yexin]').click(); 'x'"); await sleep(220);
  await clickModalByText('使用行动点');
  await clickModalByText('征兵');
  await sleep(250);
  let rci = await ev("(function(){var h=document.querySelector('#hintBar');return {hint:h.textContent,pickable:document.querySelectorAll('.piece.pickable').length,modal:!!document.querySelector('#modalRoot .modal')};})()");
  console.log('   recruit hint:', rci.hint.slice(0,90), '| pickable', rci.pickable);
  check(rci.pickable > 0 && rci.hint.indexOf('征兵') >= 0, '征兵改为地图直接选择单位');
  check(!rci.modal, '不再弹出征兵列表');
  await ev("document.querySelector('.piece.pickable[data-unit=anlushan]').click(); 'x'");
  await sleep(250);
  // 数字输入框
  const numExists = await ev("!!document.querySelector('#numInput')");
  check(numExists, '出现输入兵力数量的弹窗');
  await ev("document.querySelector('#numInput').value='1'; document.querySelector('#numOk').click(); 'x'");
  await sleep(250);
  // 再次回到地图选择，点击提示条上的「完成征兵」
  const stopText = await ev("(function(){var b=document.querySelector('#hintBar [data-act=stopPick]');return b?b.textContent:'';})()");
  check(stopText.indexOf('完成征兵') >= 0, '提示条出现「完成征兵」');
  await ev("document.querySelector('#hintBar [data-act=stopPick]').click(); 'x'");
  await sleep(300);
  const rec = await ev("(function(){var s=window.__anshi.getState();return {an:s.units.find(function(u){return u.id==='anlushan';}).troops, active:s.active, hand:s.hands.rebel.length};})()");
  console.log('   ', JSON.stringify(rec));
  check(rec.an === 3, '安禄山 2 → 3 兵力 (' + rec.an + ')');
  check(rec.active === 'tang', '征兵后轮换到唐朝');

  /* ================= 清君侧 ================= */
  console.log('\n== TEST D: 清君侧 ==');
  await reset();
  await setAction('rebel', ['qingjunce'], ['shoujian']);
  await ev("document.querySelector('[data-card=qingjunce]').click(); 'x'"); await sleep(220);
  await clickModalByText('作为事件打出');
  const tcQ = await ev("document.querySelectorAll('.node.targetable').length");
  check(tcQ > 0, '清君侧第一步高亮 (' + tcQ + ')');
  await ev("document.querySelector('.node.targetable[data-node=dingzhou]').click(); 'x'"); await sleep(300);
  await ev("document.querySelector('.node.targetable[data-node=zhaozhou]').click(); 'x'"); await sleep(300);
  await ev("document.querySelector('[data-act=stopPick]').click(); 'x'"); await sleep(300);
  const q = await ev("(function(){var s=window.__anshi.getState();var g=function(id){return s.units.find(function(u){return u.id===id;});};return {an:g('anlushan').node,yiwu:g('fz_yiwu').align,chengde:g('fz_chengde').align,active:s.active,anTroops:g('anlushan').troops};})()");
  console.log('   ', JSON.stringify(q));
  check(q.an === 'zhaozhou', '安禄山移动到赵州');
  check(q.yiwu === -1, '途经定州的义武节度使加入叛军');
  check(q.chengde === -1, '途经赵州的成德节度使加入叛军');

  /* ================= 强袭（群体移动） ================= */
  console.log('\n== TEST E: 强袭 / 群体飞行 ==');
  await reset();
  await setAction('rebel', ['qiangxi'], ['shoujian']);
  await ev("document.querySelector('[data-card=qiangxi]').click(); 'x'"); await sleep(220);
  await clickModalByText('作为事件打出');
  await clickModalByText('同一地块的全部己方单位一起移动');
  await sleep(220);
  check(await ev("!!document.querySelector('.piece.pickable[data-unit=anlushan]')"), '出发单位直接在地图上高亮可选');
  await ev("document.querySelector('.piece.pickable[data-unit=anlushan]').click(); 'x'");
  await sleep(260);
  const tcE = await ev("document.querySelectorAll('.node.targetable').length");
  check(tcE > 0, '群体第一步高亮 (' + tcE + ')');
  await ev("document.querySelector('.node.targetable[data-node=dingzhou]').click(); 'x'"); await sleep(300);
  await ev("document.querySelector('[data-act=stopPick]').click(); 'x'"); await sleep(300);
  const e = await ev("(function(){var s=window.__anshi.getState();var ans=s.units.filter(function(u){return u.alive && (u.id==='anlushan'||u.id==='lulong');}).map(function(u){return {n:u.id,node:u.node};});return {units:ans,owner:s.regions.dingzhou.owner,active:s.active};})()");
  console.log('   ', JSON.stringify(e));
  check(e.units.every(u => u.node === 'dingzhou'), '范阳的叛军单位一起移动到定州');
  check(e.owner === 'rebel', '定州归叛军控制');

  /* ================= 命运卡 玄宗入蜀 ================= */
  console.log('\n== TEST F: 命运卡「玄宗入蜀」 ==');
  await reset();
  await ev("(function(){var a=window.__anshi,s=a.getState();s.fate.draw=['xuanzongru'].concat(s.fate.draw.filter(function(x){return x!=='xuanzongru';}));a.render();document.querySelector('[data-act=startYear]').click();return 1;})()");
  await sleep(400);
  for (let i = 0; i < 20; i++) {
    const mi = await modalInfo(); if (!mi) break;
    console.log('   modal:', mi.title);
    let pick = mi.buttons.findIndex(b => b.cls.includes('primary'));
    if (pick < 0) pick = mi.buttons.findIndex(b => !b.cls.includes('ghost'));
    if (pick < 0) pick = 0;
    await ev("document.querySelector('#modalRoot [data-mbtn=\"" + mi.buttons[pick].i + "\"]').click(); 'x'");
    await sleep(280);
  }
  const fs2 = await ev("(function(){var s=window.__anshi.getState();var g=function(id){return s.units.find(function(u){return u.id===id;});};return {phase:s.phase,li:g('lilongji').alive,lh:g('liheng').alive,lhnode:g('liheng').node,lhtroops:g('liheng').troops,vp:s.vp.tang,flag:s.flags.liheng};})()");
  console.log('   ', JSON.stringify(fs2));
  check(fs2.li === false, '李隆基离场');
  check(fs2.lh === true && fs2.lhnode === 'lingwu' && fs2.lhtroops === 1, '李亨 1 兵力置于灵武');
  check(fs2.vp === 1, '唐朝 +1 VP');
  check(fs2.phase === 'action', '命运卡结算后进入行动阶段');

  /* ================= 步数用尽 / 虚线自动停止 ================= */
  console.log('\n== TEST G: 步数用尽与虚线自动停止 ==');
  await reset();
  await setAction('rebel', ['yexin'], ['shoujian']);
  await ev("document.querySelector('[data-card=yexin]').click(); 'x'"); await sleep(220);
  await clickModalByText('使用行动点');
  await clickModalByText('移动');
  await clickModalByText('单个单位移动');
  await ev("document.querySelector('.piece.pickable[data-unit=anlushan]').click(); 'x'"); await sleep(250);
  for (const stepNode of ['dingzhou', 'zhaozhou', 'xingzhou']) {
    const has = await ev("!!document.querySelector('.node.targetable[data-node=" + stepNode + "]')");
    check(has, '高亮可点击：' + stepNode);
    await ev("document.querySelector('.node.targetable[data-node=" + stepNode + "]').click(); 'x'");
    await sleep(280);
  }
  let gstate = await ev("(function(){var s=window.__anshi.getState();return {node:s.units.find(function(u){return u.id==='anlushan';}).node,active:s.active,hand:s.hands.rebel.length,targetable:document.querySelectorAll('.node.targetable').length};})()");
  console.log('   ', JSON.stringify(gstate));
  check(gstate.node === 'xingzhou', '3 步走满到邢州');
  check(gstate.targetable === 0, '步数用尽自动结束，不再高亮');
  check(gstate.active === 'tang', '步数用尽后正常轮换');

  console.log('\n== TEST H: 虚线进入立刻停止 ==');
  await reset();
  await setAction('tang', ['yuzhi'], ['shoujian']);
  await ev("document.querySelector('[data-card=yuzhi]').click(); 'x'"); await sleep(220);
  await clickModalByText('使用行动点');
  await clickModalByText('移动');
  await clickModalByText('单个单位移动');
  await ev("document.querySelector('.piece.pickable[data-unit=liguangbi]').click(); 'x'"); await sleep(250);
  await ev("document.querySelector('.node.targetable[data-node=zhaozhou]').click(); 'x'");
  await sleep(320);
  gstate = await ev("(function(){var s=window.__anshi.getState();return {node:s.units.find(function(u){return u.id==='liguangbi';}).node,active:s.active,hand:s.hands.tang.length,targetable:document.querySelectorAll('.node.targetable').length};})()");
  console.log('   ', JSON.stringify(gstate));
  check(gstate.node === 'zhaozhou', '李光弼经虚线走到赵州');
  check(gstate.targetable === 0, '虚线进入后立刻停止（无继续高亮）');
  check(gstate.active === 'rebel', '虚线停止后正常轮换');

  console.log('\nPASS ' + pass + '  FAIL ' + fail);
  ws.close(); child.kill();
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
}
main().catch(e => { console.error(e); process.exit(1); });
