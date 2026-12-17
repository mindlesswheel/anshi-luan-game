/* 新策略牌「集结」测试：唐 2 张 / 叛 1 张；事件选择 2 个己方藩镇 → 各自选己方占领地块移动；不足 2 个不能打 */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const gameDir = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..');
const url = 'file:///' + gameDir.replace(/\\/g, '/') + '/index.html';
const PORT = 9373;
const profile = path.join(os.tmpdir(), 'anshi_jijie_' + Date.now());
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
    ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') console.log('[exception]', JSON.stringify(m.params.exceptionDetails).slice(0, 500)); });
    await sleep(900);
    async function clickModalByText(sub) {
      const ok = await ev("(function(){var bs=[].slice.call(document.querySelectorAll('#modalRoot [data-mbtn]'));for(var i=0;i<bs.length;i++){if(bs[i].textContent.indexOf(" + JSON.stringify(sub) + ")>=0){bs[i].click();return true;}}return false;})()");
      if (!ok) console.log('   !! modal button not found:', sub);
      await sleep(230);
      return ok;
    }
    async function resetToJijie(ownCount) {
      await ev("(function(){var a=window.__anshi,s=a.getState();var ns=a.engine.newGame();Object.keys(s).forEach(function(k){delete s[k]});Object.assign(s,ns);s.phase='action';s.active='tang';s.hands.tang=['jijie'];s.hands.rebel=['shoujian'];var fz=s.units.filter(function(u){return u.type==='fanzhen'&&u.alive;});fz.forEach(function(u,i){u.align=(i<"+ownCount+")?1:0;});a.engine.recomputeControl(s);a.render();return 1;})()");
      await sleep(180);
    }

    // 数据：张数 / 名称
    const counts = await ev("(function(){var D=window.GameData;return {t:D.STRATEGY.jijie&&D.STRATEGY.jijie.copies,r:D.STRATEGY.jijie_rebel&&D.STRATEGY.jijie_rebel.copies,sideT:D.STRATEGY.jijie&&D.STRATEGY.jijie.side,sideR:D.STRATEGY.jijie_rebel&&D.STRATEGY.jijie_rebel.side,apT:D.STRATEGY.jijie&&D.STRATEGY.jijie.ap,apR:D.STRATEGY.jijie_rebel&&D.STRATEGY.jijie_rebel.ap,nameT:D.STRATEGY.jijie&&D.STRATEGY.jijie.name,nameR:D.STRATEGY.jijie_rebel&&D.STRATEGY.jijie_rebel.name};})()");
    console.log('  jijie data:', JSON.stringify(counts));
    check(counts.t === 2 && counts.r === 1, '张数：唐朝 2 张、叛军 1 张');
    check(counts.sideT === 'tang' && counts.sideR === 'rebel' && counts.apT === 2 && counts.apR === 2 && counts.nameT === '集结' && counts.nameR === '集结', '名称/阵营/行动点正确');
    const deck = await ev("(function(){var s=window.__anshi.engine.newGame();return {tj:s.decks.tang.draw.filter(function(x){return x==='jijie'||x==='jijie_rebel';}).length,rj:s.decks.rebel.draw.filter(function(x){return x==='jijie'||x==='jijie_rebel';}).length};})()");
    console.log('  deck counts after newGame:', JSON.stringify(deck));
    check(deck.tj === 2 && deck.rj === 1, '洗牌后的新牌堆里：唐含 2 张集结、叛含 1 张');

    // 正式流程：2 个己方藩镇
    await resetToJijie(2);
    await ev("document.querySelector('[data-card=jijie]').click(); 'x'"); await sleep(220);
    await clickModalByText('作为事件打出'); await sleep(300);
    let p = await ev("(function(){var h=document.getElementById('hintBar');return {pick:document.querySelectorAll('.piece.pickable').length,hint:h.textContent,confirm:!!document.querySelector('[data-act=confirmPick]'),modal:!!document.querySelector('#modalRoot .modal')};})()");
    console.log('  picker:', JSON.stringify(p).slice(0, 250));
    check(p.pick === 2 && p.hint.indexOf('集结') >= 0 && p.hint.indexOf('选择 2 个') >= 0 && !p.modal, '事件改为地图选择两个高亮的己方藩镇（无列表）');
    check(p.confirm === false, '只选 0 个时没有确认按钮（必须正好 2 个）');
    await ev("document.querySelector('.piece.pickable[data-unit=fz_weibo]').click(); 'x'"); await sleep(200);
    check(await ev("document.querySelectorAll('.piece.pickable.picked').length") === 1, '点选第一个藩镇（魏博）后选中状态');
    check(!(await ev("!!document.querySelector('[data-act=confirmPick]')")), '只选 1 个时仍无确认按钮');
    await ev("document.querySelector('.piece.pickable[data-unit=fz_chengde]').click(); 'x'"); await sleep(200);
    const cb = await ev("(function(){var b=document.querySelector('[data-act=confirmPick]');return b?b.textContent:'';})()");
    console.log('  confirm label:', cb);
    check(cb.indexOf('2/2') >= 0, '选满 2 个后出现「确认（2/2）」');
    await ev("document.querySelector('[data-act=confirmPick]').click(); 'x'"); await sleep(300);
    let hint1 = await ev("document.getElementById('hintBar').textContent");
    console.log('  dest hint 1:', hint1.slice(0, 80));
    check(hint1.indexOf('集结') >= 0 && hint1.indexOf('目标地块') >= 0, '确认后提示为第一个藩镇选择目标地块');
    const dest1 = await ev("(function(){var a=document.querySelectorAll('.node.targetable');return {n:a.length,hasChang:!!document.querySelector('.node.targetable[data-node=changan]'),hasRebelStart:!!document.querySelector('.node.targetable[data-node=fanyang]')};})()");
    console.log('  dest nodes:', JSON.stringify(dest1));
    check(dest1.n > 0 && dest1.hasChang, '目标地块为地图上高亮的己方占领地块（长安可选）');
    await ev("document.querySelector('.node.targetable[data-node=changan]').click(); 'x'"); await sleep(300);
    let hint2 = await ev("document.getElementById('hintBar').textContent");
    console.log('  dest hint 2:', hint2.slice(0, 80));
    check(hint2.indexOf('集结') >= 0 && hint2 !== hint1, '随后为第二个藩镇选择目标地块');
    await ev("document.querySelector('.node.targetable[data-node=luoyang]').click(); 'x'"); await sleep(500);
    const st = await ev("(function(){var s=window.__anshi.getState();var g=function(id){return s.units.find(function(u){return u.id===id;});};return {w:g('fz_weibo').node,c:g('fz_chengde').node,active:s.active,hand:s.hands.tang.length,logHas:s.log.some(function(l){return l.text.indexOf('发动「集结」')>=0;}),logTail:s.log.slice(-3).map(function(l){return l.text;}),disc:s.decks.tang.discard.filter(function(x){return x==='jijie'}).length};})()");
    console.log('  after event:', JSON.stringify(st));
    check(st.w === 'changan' && st.c === 'luoyang', '两个藩镇分别移动到选定的己方占领地块（魏博→长安，成德→洛阳）');
    check(st.logHas, '战报记录「集结」');
    check(st.active === 'rebel' && st.hand === 0 && st.disc === 1, '结算后轮换，卡牌进弃牌堆（非移出游戏）');

    // 不足 2 个己方藩镇时不能作为事件打出，卡牌保留
    await resetToJijie(1);
    await ev("document.querySelector('[data-card=jijie]').click(); 'x'"); await sleep(220);
    await clickModalByText('作为事件打出'); await sleep(320);
    const mi = await ev("(function(){var m=document.querySelector('#modalRoot .modal');var t=m?m.querySelector('.modal-title'):null;return t?t.textContent:'';})()");
    console.log('  too-few modal:', mi);
    check(mi.indexOf('无法打出') >= 0, '不足两个己方藩镇时给出无法打出提示');
    await clickModalByText('确定'); await sleep(200);
    const afterFail = await ev("(function(){var s=window.__anshi.getState();return {hand:s.hands.tang.length,active:s.active};})()");
    console.log('  after failed event:', JSON.stringify(afterFail));
    check(afterFail.hand === 1, '事件未生效时卡牌不被消耗（手牌仍为 1）');

    // 只有位于己方占领地块的己方藩镇才是「集结」的合法来源
    await resetToJijie(3);
    await ev("(function(){var a=window.__anshi,s=a.getState(),E=a.engine;E.findUnit(s,'fz_henghai').node='fanyang';E.recomputeControl(s);a.render();return 1;})()");
    await sleep(200);
    const preRestrict = await ev("(function(){var s=window.__anshi.getState(),E=window.__anshi.engine,u=E.findUnit(s,'fz_henghai');return {owner:E.unitOwner(u),node:u.node,control:E.controls(s,u.node),eligible:s.units.filter(function(x){return x.type==='fanzhen'&&x.alive&&E.unitOwner(x)==='tang'&&E.controls(s,x.node)==='tang';}).map(function(x){return x.id;})};})()");
    console.log('  restricted setup:', JSON.stringify(preRestrict));
    check(preRestrict.owner === 'tang' && preRestrict.control !== 'tang' && preRestrict.eligible.length === 2 && preRestrict.eligible.indexOf('fz_henghai') < 0, '构造：横海节度使仍属唐，但所在范阳为对峙（非唐占领），合法来源只有其余2个');
    await ev("document.querySelector('[data-card=jijie]').click(); 'x'"); await sleep(220);
    await clickModalByText('作为事件打出'); await sleep(300);
    const pkRestrict = await ev("(function(){return {pick:[].map.call(document.querySelectorAll('.piece.pickable'),function(x){return x.getAttribute('data-unit');}),hint:document.getElementById('hintBar').textContent};})()");
    console.log('  restricted picker:', JSON.stringify(pkRestrict).slice(0, 250));
    check(pkRestrict.pick.length === 2 && pkRestrict.pick.indexOf('fz_henghai') < 0, '不在地块己方占领的横海节度使不可被选中（高亮仅2个合法藩镇）');
    check(pkRestrict.hint.indexOf('位于己方占领地块') >= 0, '集结提示说明必须在己方占领地块的藩镇');
    await ev("document.querySelector('[data-act=cancelPick]').click(); 'x'"); await sleep(200);
    const afterRestrictCancel = await ev("(function(){var s=window.__anshi.getState();return {hand:s.hands.tang.length,active:s.active,modal:!!document.querySelector('#modalRoot .modal')};})()");
    check(afterRestrictCancel.hand === 1 && afterRestrictCancel.active === 'tang' && !afterRestrictCancel.modal, '取消选择不消耗集结牌');

    // 两个己方藩镇但只有一个在己方占领地块：不能作为事件打出
    await resetToJijie(2);
    await ev("(function(){var a=window.__anshi,s=a.getState(),E=a.engine;E.findUnit(s,'fz_chengde').node='fanyang';E.recomputeControl(s);a.render();return 1;})()");
    await sleep(200);
    await ev("document.querySelector('[data-card=jijie]').click(); 'x'"); await sleep(220);
    await clickModalByText('作为事件打出'); await sleep(320);
    const blocked = await ev("(function(){var m=document.querySelector('#modalRoot .modal');var t=m?m.querySelector('.modal-title'):null;return {title:t?t.textContent:'',body:m?m.textContent:''};})()");
    console.log('  restricted insufficient modal:', JSON.stringify(blocked).slice(0,300));
    check(blocked.title.indexOf('无法打出') >= 0 && blocked.body.indexOf('位于己方占领地块') >= 0, '只有1个合法来源藩镇时不能打出并提示需要至少两个位于己方占领地块的己方藩镇');
    await clickModalByText('确定'); await sleep(200);
    const afterRestrictFail = await ev("(function(){var s=window.__anshi.getState();return {hand:s.hands.tang.length,active:s.active};})()");
    check(afterRestrictFail.hand === 1 && afterRestrictFail.active === 'tang', '不满足来源条件时集结牌不消耗、仍为唐朝行动');

    console.log('\nPASS ' + pass + '  FAIL ' + fail);
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { child.kill(); } catch (e) {}
  }
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
})().catch(e => { console.error(e); process.exit(1); });
