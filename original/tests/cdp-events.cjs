/* Edge headless CDP：测试更多事件牌：徭役、高官厚禄、回鹘军、郭子仪、威吓、离间、掠夺、混乱、颜真卿、河北人士、北镇军团 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const gameDir = path.resolve(__dirname, '..');
const url = 'file:///' + gameDir.replace(/\\/g, '/') + '/index.html';
const PORT = 9336;
const profile = path.join(os.tmpdir(), 'anshi_cdp_events_' + Date.now());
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
    if (m.method === 'Runtime.exceptionThrown') console.log('[page exception]', JSON.stringify(m.params.exceptionDetails).slice(0, 400));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.log('[page error]', m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 400));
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
    await ev("(function(){var a=window.__anshi;var s=a.getState();var ns=a.engine.newGame();for(var k in s) delete s[k];Object.assign(s,ns);a.render();return 1;})()");
    await sleep(100);
    await ev("window.__anshi.engine.RNG.rnd = Math.random; 1");
  }
  async function setAction(side, cards, otherCards) {
    await ev("(function(){var a=window.__anshi,s=a.getState();s.phase='action';s.active=" + JSON.stringify(side) + ";s.hands." + side + "=" + JSON.stringify(cards) + ";s.hands." + (side === 'rebel' ? 'tang' : 'rebel') + "=" + JSON.stringify(otherCards || ['shoujian']) + ";a.render();return 1;})()");
    await sleep(100);
    await ev("document.querySelector('[data-act=viewHand][data-side=" + side + "').click(); 'x'");
    await sleep(80);
  }
  async function startCardEvent(side, card) {
    await ev("document.querySelector('[data-card=\"" + card + "\"]').click(); 'x'");
    await sleep(220);
    await clickModalByText('作为事件打出');
  }

  /* ---------- 徭役 ---------- */
  console.log('\n== 徭役 ==');
  await reset();
  await setAction('tang', ['yaoyi'], ['shoujian']);
  await startCardEvent('tang', 'yaoyi');
  await sleep(250);
  let hi = await ev("(function(){return {hint:document.querySelector('#hintBar').textContent,pickable:document.querySelectorAll('.piece.pickable').length};})()");
  console.log('   recruit hint:', hi.hint.slice(0,80), '| pickable', hi.pickable);
  check(hi.pickable > 0 && hi.hint.indexOf('征兵') >= 0, '徭役进入地图征兵选择');
  check(await ev("!!document.querySelector('.piece.pickable[data-unit=liguangbi]')"), '李光弼在地图上高亮可选');
  await ev("document.querySelector('.piece.pickable[data-unit=liguangbi]').click(); 'x'");
  await sleep(220);
  await ev("document.querySelector('#numInput').value='1'; document.querySelector('#numOk').click(); 'x'"); await sleep(220);
  await ev("document.querySelector('#hintBar [data-act=stopPick]').click(); 'x'");
  await sleep(250);
  let v = await ev("(function(){var s=window.__anshi.getState();return {lg:s.units.find(function(u){return u.id==='liguangbi';}).troops,active:s.active,hand:s.hands.tang.length};})()");
  console.log('   ', JSON.stringify(v));
  check(v.lg === 2, '李光弼获得 1 兵力');
  check(v.active === 'rebel', '徭役后轮到叛军');

  /* ---------- 高官厚禄 ---------- */
  console.log('\n== 高官厚禄 ==');
  await reset();
  await setAction('tang', ['gaoguan'], ['shoujian']);
  await ev("window.__anshi.engine.RNG.rnd = function(){return 0;}; 1"); // 骰子恒为 1 => 必成功
  await startCardEvent('tang', 'gaoguan');
  await sleep(250);
  check(await ev("!!document.querySelector('.piece.pickable[data-unit=fz_weibo]')"), '高官厚禄：魏博在地图上高亮');
  await ev("document.querySelector('.piece.pickable[data-unit=fz_weibo]').click(); 'x'");
  await sleep(250);
  mi = await modalInfo();
  console.log('   result:', mi && mi.title);
  await clickModalByText('确定');
  await sleep(200);
  mi = await modalInfo();
  console.log('   after confirm:', mi && mi.title, '|', mi && mi.buttons.map(b => b.t).join(' / '));
  check(mi && mi.title.indexOf('拉入己方阵营') >= 0, '出现「立刻加入己方阵营」选择');
  await clickModalByText('立刻加入己方阵营');
  await sleep(250);
  v = await ev("(function(){var s=window.__anshi.getState();var w=s.units.find(function(u){return u.id==='fz_weibo';});return {align:w.align,active:s.active};})()");
  console.log('   ', JSON.stringify(v));
  check(v.align === 1, '魏博直接被拉入唐朝阵营');

  /* ---------- 回鹘军 ---------- */
  console.log('\n== 回鹘军 ==');
  await reset();
  await setAction('tang', ['huijun'], ['shoujian']);
  await startCardEvent('tang', 'huijun');
  mi = await modalInfo();
  check(mi && mi.title.indexOf('回鹘军') >= 0, '回鹘军出现放置选择');
  await clickModalByText('长安');
  await sleep(250);
  v = await ev("(function(){var s=window.__anshi.getState();var u=s.units.find(function(u){return u.id==='huijun';});return {alive:u.alive,node:u.node,troops:u.troops,tempYear:u.tempYear,vp:s.vp.tang,active:s.active};})()");
  console.log('   ', JSON.stringify(v));
  check(v.alive && v.node === 'changan' && v.troops === 4, '回鹘军满兵力置于长安');
  check(v.vp === -3, '唐朝失去 3 VP');
  check(v.tempYear === 2, '回鹘军将在下一年开始移除');

  /* ---------- 郭子仪 ---------- */
  console.log('\n== 郭子仪 ==');
  await reset();
  await setAction('tang', ['guoziyi'], ['shoujian']);
  await startCardEvent('tang', 'guoziyi');
  mi = await modalInfo();
  check(mi && mi.title.indexOf('郭子仪') >= 0, '郭子仪出现放置选择');
  await clickModalByText('灵武');
  await sleep(250);
  v = await ev("(function(){var s=window.__anshi.getState();var u=s.units.find(function(u){return u.id==='guoziyi';});return {alive:u.alive,node:u.node,troops:u.troops,active:s.active};})()");
  console.log('   ', JSON.stringify(v));
  check(v.alive && v.node === 'lingwu' && v.troops === 4, '郭子仪满兵力置于灵武');

  /* ---------- 威吓 ---------- */
  console.log('\n== 威吓 ==');
  await reset();
  await setAction('rebel', ['weixia'], ['shoujian']);
  await startCardEvent('rebel', 'weixia');
  for (let i = 0; i < 20; i++) {
    mi = await modalInfo(); if (!mi) break;
    console.log('   ws modal:', mi.title);
    if (mi.title.indexOf('分配损失') >= 0) {
      const clicked = await ev("(function(){var want=['高仙芝','封常清','鱼朝恩','哥舒翰','李光弼'];var bs=[].slice.call(document.querySelectorAll('#modalRoot [data-mbtn]'));for(var w=0;w<want.length;w++){for(var i=0;i<bs.length;i++){if(bs[i].textContent.indexOf(want[w])>=0){bs[i].click();return want[w];}}}return 'none';})()");
      console.log('     picked loss:', clicked);
      await sleep(200);
    } else {
      let pick = mi.buttons.findIndex(b => b.cls.includes('primary'));
      if (pick < 0) pick = 0;
      await ev("document.querySelector('#modalRoot [data-mbtn=\"" + mi.buttons[pick].i + "\"]').click(); 'x'");
      await sleep(250);
    }
  }
  v = await ev("(function(){var s=window.__anshi.getState();var t=s.units.filter(function(u){return u.alive && window.__anshi.engine.unitOwner(u)==='tang';}).reduce(function(a,u){return a+u.troops;},0);var li=s.units.find(function(u){return u.id==='lilongji';});return {tangTotal:t,active:s.active,liAlive:li.alive};})()");
  console.log('   ', JSON.stringify(v));
  check(v.tangTotal === 5, '唐朝总兵力由 8 降为 5');
  check(v.liAlive, '李隆基未被误杀（损失由唐朝分配）');
  check(v.active === 'tang', '威吓后轮换到唐朝');

  /* ---------- 离间 ---------- */
  console.log('\n== 离间 ==');
  await reset();
  await setAction('tang', ['lijian'], ['qingjunce', 'yexin']);
  await startCardEvent('tang', 'lijian');
  mi = await modalInfo();
  console.log('   after lijian:', mi && mi.title);
  await clickModalByText('确定');
  await sleep(250);
  v = await ev("(function(){var s=window.__anshi.getState();return {rebelHand:s.hands.rebel.length,active:s.active};})()");
  console.log('   ', JSON.stringify(v));
  check(v.rebelHand === 1, '叛军手牌被随机弃掉一张');
  check(v.active === 'rebel', '离间后轮到叛军');

  /* ---------- 掠夺 ---------- */
  console.log('\n== 掠夺 ==');
  await reset();
  await ev("(function(){var s=window.__anshi.getState();var g=function(id){return s.units.find(function(u){return u.id===id;});};g('gaoxianzhi').node='changan';g('fengchangqing').node='changan';g('anlushan').node='luoyang';window.__anshi.engine.recomputeControl(s);window.__anshi.render();return 1;})()");
  await setAction('rebel', ['lueduo'], ['shoujian']);
  check(await ev("window.__anshi.engine.controls(window.__anshi.getState(),'luoyang') === 'rebel'"), '洛阳被叛军控制');
  await startCardEvent('rebel', 'lueduo');
  mi = await modalInfo();
  console.log('   after lueduo:', mi && mi.title);
  await clickModalByText('确定');
  await sleep(250);
  v = await ev("window.__anshi.getState().vp.rebel");
  check(v === 3, '掠夺获得 3 VP, got ' + v);

  /* ---------- 混乱 / 野心 ---------- */
  console.log('\n== 混乱 ==');
  await reset();
  await setAction('rebel', ['hunluan'], ['shoujian']);
  await ev("document.querySelector('[data-card=hunluan]').click(); 'x'"); await sleep(220);
  await clickModalByText('作为事件打出'); await sleep(300);
  v = await ev("(function(){var s=window.__anshi.getState();return {active:s.active,rebelHand:s.hands.rebel.length,removed:s.decks.rebel.removed.length};})()");
  console.log('   ', JSON.stringify(v));
  check(v.active === 'tang', '混乱后轮到唐朝');
  check(v.removed === 1, '混乱事件牌被永久移除');

  /* ---------- 颜真卿 ---------- */
  console.log('\n== 颜真卿 ==');
  await reset();
  await setAction('tang', ['yanzhenqing'], ['shoujian']);
  await ev("window.__anshi.engine.RNG.rnd = function(){return 0;}; 1");
  await startCardEvent('tang', 'yanzhenqing');
  await sleep(250);
  check(await ev("!!document.querySelector('.piece.pickable[data-unit=fz_weibo]')"), '颜真卿第 1 次劝说：魏博地图高亮');
  await ev("document.querySelector('.piece.pickable[data-unit=fz_weibo]').click(); 'x'"); await sleep(250);
  mi = await modalInfo();
  check(mi && mi.title.indexOf('劝说结果') >= 0, '颜真卿第 1 次劝说结果');
  await clickModalByText('确定'); await sleep(200);
  check(await ev("!!document.querySelector('.piece.pickable[data-unit=fz_chengde]')"), '颜真卿第 2 次劝说：成德地图高亮');
  await ev("document.querySelector('.piece.pickable[data-unit=fz_chengde]').click(); 'x'"); await sleep(250);
  mi = await modalInfo();
  check(mi && mi.title.indexOf('劝说结果') >= 0, '颜真卿第 2 次劝说结果');
  await clickModalByText('确定'); await sleep(200);
  mi = await modalInfo();
  console.log('   after 2 persuades:', mi && mi.title);
  // 放弃移动（点击取消按钮）
  await clickModalByText('取消'); await sleep(250);
  v = await ev("(function(){var s=window.__anshi.getState();var a=function(id){return s.units.find(function(u){return u.id===id;}).align;};return {weibo:a('fz_weibo'),chengde:a('fz_chengde'),active:s.active,hand:s.hands.tang.length};})()");
  console.log('   ', JSON.stringify(v));
  check(v.weibo === 1 && v.chengde === 1, '两场对河北藩镇的劝说成功');
  check(v.active === 'rebel', '颜真卿事件后轮到叛军');

  /* ---------- 河北人士 ---------- */
  console.log('\n== 河北人士 ==');
  await reset();
  await setAction('rebel', ['hebeirenshi'], ['shoujian']);
  await ev("window.__anshi.engine.RNG.rnd = function(){return 0;}; 1");
  await startCardEvent('rebel', 'hebeirenshi');
  for (let i = 0; i < 3; i++) {
    await sleep(250);
    const puid = await ev("(function(){var e=document.querySelector('.piece.pickable');return e?e.getAttribute('data-unit'):null;})()");
    console.log('   persuade', i + 1, ':', puid);
    if (!puid) break;
    await ev("document.querySelector('.piece.pickable').click(); 'x'");
    await sleep(250);
    mi = await modalInfo();
    await clickModalByText('确定');
    await sleep(200);
  }
  v = await ev("(function(){var s=window.__anshi.getState();return {active:s.active,hand:s.hands.rebel.length,removed:s.decks.rebel.removed.length};})()");
  console.log('   ', JSON.stringify(v));
  check(v.active === 'tang', '河北人士事件后轮到唐朝');
  check(v.removed === 1, '河北人士事件牌被永久移除');

  /* ---------- 北镇军团 ---------- */
  console.log('\n== 北镇军团 ==');
  await reset();
  await ev("(function(){var s=window.__anshi.getState();s.units.find(function(u){return u.id==='anlushan';}).troops=1;return 1;})()");
  await setAction('rebel', ['beizhen'], ['shoujian']);
  await startCardEvent('rebel', 'beizhen');
  await sleep(220);
  const bz = await ev("(function(){return {hint:document.querySelector('#hintBar').textContent,pickable:document.querySelectorAll('.piece.pickable').length,an:!!document.querySelector('.piece.pickable[data-unit=anlushan]')};})()");
  console.log('   recruit hint:', bz.hint.slice(0,80), '| pickable', bz.pickable);
  check(bz.an, '北镇军团：安禄山在地图上高亮可选');
  await ev("document.querySelector('.piece.pickable[data-unit=anlushan]').click(); 'x'");
  await sleep(220);
  await ev("document.querySelector('#numInput').value='2'; document.querySelector('#numOk').click(); 'x'"); await sleep(220);
  await ev("document.querySelector('#hintBar [data-act=stopPick]').click(); 'x'"); await sleep(250);
  v = await ev("(function(){var s=window.__anshi.getState();return {an:s.units.find(function(u){return u.id==='anlushan';}).troops,active:s.active};})()");
  console.log('   ', JSON.stringify(v));
  check(v.an === 3, '北镇军团令安禄山 1 → 3 兵力');
  check(v.active === 'tang', '北镇军团后轮到唐朝');

  console.log('\nPASS ' + pass + '  FAIL ' + fail);
  ws.close(); child.kill();
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
}
main().catch(e => { console.error(e); process.exit(1); });
