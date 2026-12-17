/* 特殊行动测试：洛阳非唐朝占领 + 李隆基在凤翔 → 弃合计恰好 4 AP 的多张手牌 → 提前结算「玄宗入蜀」（-3VP，移除命运卡） */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const gameDir = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..');
const url = 'file:///' + gameDir.replace(/\\/g, '/') + '/index.html';
const PORT = 9381;
const profile = path.join(os.tmpdir(), 'anshi_xrz_' + Date.now());
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(c, m) { if (c) { pass++; console.log('  OK ' + m); } else { fail++; console.log('  FAIL ' + m); } }

function stateExpr(opt) {
  opt = Object.assign({ hand: ['shoujian', 'shoujian', 'qiangxingjun', 'jijie'], liNode: 'fengxiang', luoyangNotTang: true, lingwuNotTang: false, liDead: false, xUsed: false, active: 'tang', vpTang: 10 }, opt || {});
  return `(function(){
    var a=window.__anshi, s=a.getState(), E=a.engine;
    var ns=E.newGame(); Object.keys(s).forEach(function(k){delete s[k];}); Object.assign(s,ns);
    document.getElementById('modalRoot').innerHTML='';
    s.phase='action'; s.active=${JSON.stringify(opt.active)}; s.hands.tang=${JSON.stringify(opt.hand)}; s.hands.rebel=['shoujian'];
    var li=E.findUnit(s,'lilongji');
    if (${opt.liDead}) { li.alive=false; li.node=null; li.troops=0; li.deathBy='test'; } else { li.node=${JSON.stringify(opt.liNode)}; }
    if (${opt.luoyangNotTang}) {
      s.units.forEach(function(u){ if(u.alive && u.node==='luoyang' && E.unitOwner(u)==='tang'){u.alive=false;u.node=null;u.troops=0;u.deathBy='test';} });
      var an=E.findUnit(s,'anlushan'); an.node='luoyang';
    }
    if (${opt.lingwuNotTang}) { var sm=E.findUnit(s,'shisiming'); sm.node='lingwu'; }
    if (${opt.xUsed}) s.fate.used.push('xuanzongru');
    E.recomputeControl(s);
    s.vp.tang=${opt.vpTang}; s.vp.rebel=5;
    a.render();
    return {cLuoyang:E.controls(s,'luoyang'),cLingwu:E.controls(s,'lingwu'),cChangan:E.controls(s,'changan'),li:li.node,hand:s.hands.tang.slice()};
  })()`;
}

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

    async function reset(opt) { const r = await ev(stateExpr(opt)); await sleep(180); return r; }
    async function clickModalByText(sub) {
      const ok = await ev("(function(){var bs=[].slice.call(document.querySelectorAll('#modalRoot [data-mbtn]'));for(var i=0;i<bs.length;i++){if(bs[i].textContent.indexOf(" + JSON.stringify(sub) + ")>=0){bs[i].click();return true;}}return false;})()");
      if (!ok) console.log('   !! modal button not found:', sub);
      await sleep(260);
      return ok;
    }
    async function hasButton() { return await ev("!!document.getElementById('btnXuanzongruEarly')"); }

    // ---- 前提与入口 ----
    let info = await reset({});
    console.log('  base state:', JSON.stringify(info));
    check(info.cLuoyang === 'rebel' && info.li === 'fengxiang', '测试前提：洛阳非唐朝占领、李隆基在凤翔');
    check(await hasButton(), '条件满足且未出牌时可以发动（出现特殊行动按钮）');
    let bi = await ev("(function(){var b=document.getElementById('btnXuanzongruEarly');return {dis:b.disabled,text:b.textContent,box:document.getElementById('xrzTriggerBox').textContent};})()");
    console.log('  button:', JSON.stringify(bi).slice(0, 220));
    check(!bi.dis && bi.text.indexOf('4 AP') >= 0 && bi.box.indexOf('失去 3 VP') >= 0, '按钮可用并说明弃 4 AP / 失去 3 VP');

    // ---- 支付对话框：合计必须恰好 4 ----
    await ev("document.getElementById('btnXuanzongruEarly').click(); 'x'"); await sleep(360);
    let d0 = await ev("(function(){var r=document.getElementById('modalRoot');var c=document.getElementById('xrzPayConfirm');var tot=document.getElementById('xrzPayTotal');return {title:r.textContent.slice(0,120),boxes:r.querySelectorAll('[data-xrz-card]').length,total:tot?tot.textContent:null,dis:c?c.disabled:null,raw:r.textContent.slice(0,700)};})()");
    console.log('  payment modal initial:', JSON.stringify(d0));
    check(d0.boxes === 4 && d0.total === '0' && d0.dis, '弹出多选手牌对话框，初始合计 0 / 确认按钮不可用');
    await ev("document.querySelector('[data-xrz-card=\"0\"]').click(); document.querySelector('[data-xrz-card=\"2\"]').click(); 'x'"); await sleep(120);
    let d1 = await ev("(function(){var r=document.getElementById('modalRoot');var c=document.getElementById('xrzPayConfirm');return {total:document.getElementById('xrzPayTotal').textContent,dis:c.disabled,label:c.textContent};})()");
    console.log('  after 2AP+3AP:', JSON.stringify(d1));
    check(d1.total === '5' && d1.dis && d1.label.indexOf('5/4') >= 0, '选 2AP+3AP 合计 5：实时显示 5/4，确认禁用');
    await ev("document.getElementById('xrzPayConfirm').click(); 'x'"); await sleep(120);
    let s5 = await ev("(function(){var s=window.__anshi.getState();return {vp:s.vp.tang,hand:s.hands.tang.length,li:s.units.find(function(u){return u.id==='lilongji';}).alive,modal:!!document.querySelector('#modalRoot .modal')};})()");
    check(s5.vp === 10 && s5.hand === 4 && s5.li && s5.modal, '合计不为 4 时不会结算，状态不变、对话框保留');
    await ev("document.querySelector('[data-xrz-card=\"2\"]').click(); document.querySelector('[data-xrz-card=\"1\"]').click(); 'x'"); await sleep(120);
    let d2 = await ev("(function(){var c=document.getElementById('xrzPayConfirm');return {total:document.getElementById('xrzPayTotal').textContent,dis:c.disabled,label:c.textContent};})()");
    console.log('  after 2AP+2AP:', JSON.stringify(d2));
    check(d2.total === '4' && !d2.dis && d2.label.indexOf('4/4') >= 0, '改为两张 2AP 手牌后合计 4：确认按钮启用（4/4）');
    await ev("document.getElementById('xrzPayConfirm').click(); 'x'"); await sleep(400);
    let st = await ev("(function(){var a=window.__anshi,s=a.getState(),E=a.engine;var li=E.findUnit(s,'lilongji'),lh=E.findUnit(s,'liheng');var md=document.querySelector('#modalRoot .modal');return {vp:s.vp.tang,vpR:s.vp.rebel,liAlive:li.alive,liNode:li.node,lhAlive:lh.alive,lhNode:lh.node,lhTroops:lh.troops,lihengFlag:s.flags.liheng,hand:s.hands.tang.slice(),disc:s.decks.tang.discard.slice(),used:s.fate.used.slice(),drawHas:s.fate.draw.indexOf('xuanzongru')>=0,active:s.active,modalTitle:md?md.querySelector('.modal-title').textContent:'',modalText:md?md.textContent:''};})()");
    console.log('  after confirm:', JSON.stringify({vp:st.vp,lhNode:st.lhNode,hand:st.hand,used:st.used,drawHas:st.drawHas,active:st.active,modalTitle:st.modalTitle}));
    check(st.vp === 7 && st.vpR === 5, '唐朝由 10 VP 变为 7 VP（失去 3VP，没有获得 1VP）');
    check(!st.liAlive && st.lhAlive && st.lhNode === 'lingwu' && st.lhTroops === 1 && st.lihengFlag === true, '李隆基离场；李亨 1 兵力入场（灵武仍为唐占领时置灵武），李亨即位标记生效');
    check(st.hand.length === 2 && st.hand.indexOf('shoujian') < 0 && st.disc.filter(x => x === 'shoujian').length === 2, '作为费用的两张「坚守」从手牌进入弃牌堆，其余手牌保留');
    check(st.used.indexOf('xuanzongru') >= 0 && !st.drawHas, '「玄宗入蜀」从命运牌堆移除并标记已用');
    check(st.modalTitle.indexOf('玄宗入蜀') >= 0 && st.modalText.indexOf('失去 3 VP') >= 0 && st.modalText.indexOf('灵武') >= 0, '结算提示说明 -3VP、李亨入灵武');
    await clickModalByText('确定'); await sleep(450);
    let st2 = await ev("(function(){var s=window.__anshi.getState();return {active:s.active,hand:s.hands.tang.length,btn:!!document.getElementById('btnXuanzongruEarly'),modal:!!document.querySelector('#modalRoot .modal')};})()");
    console.log('  after dismiss:', JSON.stringify(st2));
    check(st2.active === 'rebel' && !st2.btn && !st2.modal, '提示关闭后轮到叛军行动，特殊行动按钮消失');
    // 命运卡不会再被抽到（原版从 draw 掉；历史版用 used 跳过编年表）
    let fateSeq = await ev("(function(){var a=window.__anshi,s=a.getState(),E=a.engine;var c=JSON.parse(JSON.stringify(s));var out=[];for(var y=1;y<=12;y++){c.year=y;var f=null;while((f=E.drawFate(c)))out.push(f.id);}return out.indexOf('xuanzongru');})()");
    console.log('  xuanzongru later draw index:', fateSeq);
    check(fateSeq < 0, '后续年份的抽命运牌流程不会再抽到「玄宗入蜀」');

    // ---- 不能发动的条件 ----
    await reset({ luoyangNotTang: false }); check(!(await hasButton()), '洛阳仍是唐朝占领：不出现按钮');
    await reset({ liNode: 'changan' }); check(!(await hasButton()), '李隆基不在凤翔（长安）：不出现按钮');
    await reset({ liDead: true }); check(!(await hasButton()), '李隆基已不在场：不出现按钮');
    await reset({ xUsed: true }); check(!(await hasButton()), '「玄宗入蜀」命运卡已用过：不出现按钮');
    await reset({ active: 'rebel' }); check(!(await hasButton()), '当前行动方不是唐朝：不出现按钮');
    await reset({ hand: ['shoujian', 'qiangxingjun'] }); let nd = await ev("(function(){var b=document.getElementById('btnXuanzongruEarly');return {exists:!!b,dis:b&&b.disabled,text:document.getElementById('xrzTriggerBox')?document.getElementById('xrzTriggerBox').textContent:''};})()");
    console.log('  no valid payment:', JSON.stringify(nd).slice(0, 200));
    check(nd.exists && nd.dis && nd.text.indexOf('不足以合计为 4') >= 0, '条件满足但手牌凑不出 4AP：按钮禁用并提示');

    // ---- 灵武不是唐朝占领时的分支 ----
    await reset({ lingwuNotTang: true }); check(await hasButton(), '灵武非唐占领时，只要其他条件满足仍可发动');
    await ev("document.getElementById('btnXuanzongruEarly').click(); 'x'"); await sleep(320);
    await ev("document.querySelector('[data-xrz-card=\"0\"]').click(); document.querySelector('[data-xrz-card=\"1\"]').click(); 'x'"); await sleep(120);
    await ev("document.getElementById('xrzPayConfirm').click(); 'x'"); await sleep(320);
    let alt = await ev("(function(){var s=window.__anshi.getState(),E=window.__anshi.engine;var lh=E.findUnit(s,'liheng');return {lhNode:lh.node,lhTroops:lh.troops,vp:s.vp.tang,cNode:E.controls(s,lh.node),mode:document.querySelector('#modalRoot .modal')?document.querySelector('#modalRoot .modal').textContent:''};})()");
    console.log('  lingwu-not-tang result:', JSON.stringify({lhNode:alt.lhNode,vp:alt.vp,cNode:alt.cNode}));
    check(alt.vp === 7 && alt.lhNode !== 'lingwu' && alt.lhTroops === 1 && alt.cNode === 'tang' && alt.mode.indexOf('失去 3 VP') >= 0, '灵武非唐占领：李亨改置于距长安最近的唐朝占领地块，仍为 -3VP');

    // ---- 用 AI 执唐时，AI 候选可包含该特殊行动（直接检验候选生成） ----
    await reset({});
    let aiInfo = await ev("(function(){var s=window.__anshi.getState(),E=window.GameEngine;var orig=E.applyXuanzongruEarly,n=0;E.applyXuanzongruEarly=function(S,ix){n++;return orig(S,ix);};try{var c=window.AnshiAI.chooseBestPlay(s,'tang');return {choice:c?{mode:c.mode,cardId:c.cardId||null,pay:c.pay||null}:null,calls:n};}finally{E.applyXuanzongruEarly=orig;}})()");
    console.log('  AI candidate probe:', JSON.stringify(aiInfo));
    check(aiInfo.calls > 0 && aiInfo.choice && ['ap','event','xuanzongruEarly'].indexOf(aiInfo.choice.mode) >= 0, '强化 AI 能试算该特殊行动候选并正常返回合法选择');
    console.log('\nPASS ' + pass + '  FAIL ' + fail);
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { child.kill(); } catch (e) {}
  }
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
})().catch(e => { console.error(e); process.exit(1); });


