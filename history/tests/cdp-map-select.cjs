/* Edge headless CDP：验证「直接点地图上的单位」——多选移动、地图重建 */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const gameDir = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..');
const url = 'file:///' + gameDir.replace(/\\/g, '/') + '/index.html';
const PORT = 9345;
const profile = path.join(os.tmpdir(), 'anshi_cdp_map_select_' + Date.now());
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

  async function clickModalByText(sub) {
    const ok = await ev("(function(){var bs=[].slice.call(document.querySelectorAll('#modalRoot [data-mbtn]'));for(var i=0;i<bs.length;i++){if(bs[i].textContent.indexOf(" + JSON.stringify(sub) + ")>=0){bs[i].click();return true;}}return false;})()");
    if (!ok) console.log('   !! modal button not found:', sub);
    await sleep(220);
    return ok;
  }
  async function reset() {
    await ev("(function(){var a=window.__anshi;var s=a.getState();var ns=a.engine.newGame();for(var k in s) delete s[k];Object.assign(s,ns);a.render();return 1;})()");
    await sleep(120);
  }
  async function setAction(side, cards, otherCards) {
    await ev("(function(){var a=window.__anshi,s=a.getState();s.phase='action';s.active=" + JSON.stringify(side) + ";s.hands." + side + "=" + JSON.stringify(cards) + ";s.hands." + (side === 'rebel' ? 'tang' : 'rebel') + "=" + JSON.stringify(otherCards || ['shoujian']) + ";a.render();return 1;})()");
    await sleep(120);
  }

  /* ============ 1. 多个单位移动：地图上多选，再确认 ============ */
  console.log('\n== 多个单位移动：地图多选 ==');
  await reset();
  // 把唐朝单位都摆到潼关（与长安相邻），设长安为空目的地；这样有 4 个可走单位 > 3 行动点
  await ev("(function(){var a=window.__anshi,s=a.getState(),E=a.engine; s.units.forEach(function(u){ if(u.alive && E.unitOwner(u)==='tang'){ u.node='tongguan'; } }); E.recomputeControl(s); a.render(); return 1;})()");
  await setAction('tang', ['yexin'], ['shoujian']);
  await ev("document.querySelector('[data-card=yexin]').click(); 'x'"); await sleep(220);
  await clickModalByText('使用行动点');
  await clickModalByText('移动');
  await clickModalByText('个单位各移动 1 格到同一地块');
  await sleep(200);
  check(await ev("!!document.querySelector('.node.targetable[data-node=changan]')"), '可选目的地：长安');
  await ev("document.querySelector('.node.targetable[data-node=changan]').click(); 'x'"); await sleep(300);
  let pk = await ev("({n:document.querySelectorAll('.piece.pickable').length, modal:!!document.querySelector('#modalRoot .modal'), hint:document.querySelector('#hintBar').textContent})");
  console.log('   picker:', JSON.stringify(pk));
  check(pk.n === 7 && !pk.modal, '可移动的 7 个单位（含开局九原的郭子仪）直接在地图上高亮（无列表）');
  for (const id of ['liguangbi', 'gaoxianzhi', 'geshuhan']) {
    await ev("document.querySelector('.piece.pickable[data-unit=" + id + "]').click(); 'x'"); await sleep(160);
  }
  let sel = await ev("({picked:document.querySelectorAll('.piece.pickable.picked').length, btn:document.querySelector('#hintBar [data-act=confirmPick]') ? document.querySelector('#hintBar [data-act=confirmPick]').textContent : ''})");
  console.log('   selected:', JSON.stringify(sel));
  check(sel.picked === 3 && sel.btn.indexOf('3/3') >= 0, '点地图多选 3 个单位并出现确认按钮');
  await ev("document.querySelector('#hintBar [data-act=confirmPick]').click(); 'x'"); await sleep(500);
  const mm = await ev("(function(){var s=window.__anshi.getState();var g=function(id){return s.units.find(function(u){return u.id===id;}).node;};return {lg:g('liguangbi'),gx:g('gaoxianzhi'),gs:g('geshuhan'),lj:g('lilongji'),active:s.active};})()");
  console.log('   ', JSON.stringify(mm));
  check(mm.lg === 'changan' && mm.gx === 'changan' && mm.gs === 'changan', '选中的 3 个单位移动到长安');
  check(mm.lj === 'tongguan', '未选中的单位留在原地');
  check(mm.active === 'rebel', '多单位移动后正常轮换');

  /* ============ 2. 重建阵亡单位：地图选重建地块 ============ */
  console.log('\n== 重建阵亡单位：地图选择 ==');
  await reset();
  await ev("(function(){var s=window.__anshi.getState();var u=s.units.find(function(x){return x.id==='lulong';});u.alive=false;u.node=null;u.deathBy='battle';u.troops=0;window.__anshi.engine.recomputeControl(s);window.__anshi.render();return 1;})()");
  await setAction('rebel', ['yexin'], ['shoujian']);
  await ev("document.querySelector('[data-card=yexin]').click(); 'x'"); await sleep(220);
  await clickModalByText('使用行动点');
  await clickModalByText('征兵');
  await sleep(300);
  let rb = await ev("({extra:!!document.querySelector('#hintBar [data-act=pickExtra]'), text:document.querySelector('#hintBar').textContent})");
  console.log('   rebuild hint:', rb.text.slice(0, 110));
  check(rb.extra && rb.text.indexOf('重建阵亡单位') >= 0 && rb.text.indexOf('当前没有可增援') >= 0, '无可增援时有「重建阵亡单位」按钮');
  await ev("document.querySelector('#hintBar [data-act=pickExtra]').click(); 'x'"); await sleep(300);
  check(await ev("!!document.querySelector('.node.targetable[data-node=fanyang]')"), '重建位置范阳在地图上高亮');
  await ev("document.querySelector('.node.targetable[data-node=fanyang]').click(); 'x'"); await sleep(400);
  let rbu = await ev("(function(){var s=window.__anshi.getState();var u=s.units.find(function(x){return x.id==='lulong';});return {alive:u.alive,node:u.node,troops:u.troops,deathBy:u.deathBy};})()");
  console.log('   rebuilt:', JSON.stringify(rbu));
  check(rbu.alive && rbu.node === 'fanyang' && rbu.troops === 1, '卢龙在范阳重建成功');
  check(await ev("!!document.querySelector('.piece.pickable[data-unit=lulong]')"), '重建后同一回合可继续在地图上点它增援');
  await ev("document.querySelector('#hintBar [data-act=stopPick]').click(); 'x'"); await sleep(400);
  const after = await ev("(function(){var s=window.__anshi.getState();return {active:s.active,hand:s.hands.rebel.length};})()");
  console.log('   ', JSON.stringify(after));
  check(after.active === 'tang', '完成征兵后轮换');

  console.log('\nPASS ' + pass + '  FAIL ' + fail);
  ws.close(); child.kill();
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
}
main().catch(e => { console.error(e); process.exit(1); });
