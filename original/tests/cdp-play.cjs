/* 用 Edge headless + CDP 走一遍：开局 -> 事件牌 -> 战斗阶段 -> 补给 -> 下一年 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const gameDir = path.resolve(__dirname, '..');
const url = 'file:///' + gameDir.replace(/\\/g, '/') + '/index.html';
const PORT = 9334;
const profile = path.join(os.tmpdir(), 'anshi_cdp_play_' + Date.now());
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(cond, msg) { if (cond) { pass++; console.log('  OK ' + msg); } else { fail++; console.log('  FAIL ' + msg); } }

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
  await sleep(1000);

  async function modalInfo() {
    return await ev("(function(){var m=document.querySelector('#modalRoot .modal'); if(!m) return null; var t=m.querySelector('.modal-title'); return {title:t?t.textContent.trim():'', buttons:[].slice.call(m.querySelectorAll('[data-mbtn]')).map(function(b){return {i:b.getAttribute('data-mbtn'),t:b.textContent.trim().replace(/\\s+/g,' ').slice(0,80),cls:b.className};})};})()");
  }
  async function clickModalByText(sub) {
    return await ev("(function(){var bs=[].slice.call(document.querySelectorAll('#modalRoot [data-mbtn]'));for(var i=0;i<bs.length;i++){if(bs[i].textContent.indexOf(" + JSON.stringify(sub) + ")>=0){bs[i].click();return true;}}return false;})()");
  }
  async function autoClick(maxSteps, label) {
    for (let i = 0; i < maxSteps; i++) {
      const info = await modalInfo();
      if (!info) return true;
      console.log('   [' + label + '] modal:', info.title, '|', info.buttons.map(b => b.t).join(' / ').slice(0, 160));
      // 选择 primary，否则选第一个非 ghost 按钮
      let pick = info.buttons.findIndex(b => b.cls.includes('primary'));
      if (pick < 0) pick = info.buttons.findIndex(b => !b.cls.includes('ghost'));
      if (pick < 0) pick = 0;
      if (!info.buttons[pick]) return false;
      await ev("document.querySelector('#modalRoot [data-mbtn=\"" + info.buttons[pick].i + "\"]').click(); 'x'");
      await sleep(280);
    }
    return false;
  }

  await ev("document.querySelector('[data-act=startYear]').click(); 'x'");
  await sleep(400);
  await autoClick(20, 'start');
  await sleep(200);
  check(await ev("window.__anshi.getState().phase") === 'action', '开局后进入 action');

  // ---- 构造：安禄山移动到洛阳形成对峙；手牌设定 ----
  await ev("(function(){var a=window.__anshi,s=a.getState(),E=a.engine;s.hands.rebel=['menggong','qingjunce'];s.hands.tang=['shoujian'];s.active='rebel';s.phase='action';var an=E.findUnit(s,'anlushan');an.node='luoyang';an.troops=4;E.recomputeControl(s);a.render();return 1;})()");
  check(await ev("window.__anshi.engine.isContested(window.__anshi.getState(),'luoyang')"), '洛阳成为对峙');

  // ---- 打出 猛攻（事件） ----
  await ev("document.querySelector('[data-card=menggong]').click(); 'x'");
  await sleep(250);
  let mi = await modalInfo();
  check(mi && mi.title.indexOf('猛攻') >= 0, '点击猛攻出现出牌选择');
  await clickModalByText('作为事件打出');
  await sleep(250);
  const hint1 = await ev("document.querySelector('#hintBar').textContent.trim().slice(0,80)");
  const tc1 = await ev("document.querySelectorAll('.node.targetable').length");
  console.log('   hint:', hint1, '| targetable:', tc1);
  check(tc1 === 1, '目标选地：1 个高亮地块（洛阳）');
  await ev("document.querySelector('[data-node=luoyang]').click(); 'x'");
  await sleep(300);
  check(await ev("window.__anshi.getState().battleMods.length") === 1, '猛攻战斗修正已记录');
  check(await ev("window.__anshi.getState().active") === 'tang', '出牌后轮到唐朝');

  // ---- 唐朝 坚守 事件 ----
  await ev("document.querySelector('[data-act=viewHand][data-side=tang]').click(); 'x'");
  await sleep(150);
  await ev("document.querySelector('[data-card=shoujian]').click(); 'x'");
  await sleep(250);
  mi = await modalInfo();
  check(mi && mi.title.indexOf('坚守') >= 0, '唐朝点击坚守出现选择');
  await clickModalByText('作为事件打出');
  await sleep(250);
  await ev("document.querySelector('[data-node=luoyang]').click(); 'x'");
  await sleep(300);
  check(await ev("window.__anshi.getState().battleMods.length") === 2, '坚守战斗修正已记录');
  check(await ev("window.__anshi.getState().active") === 'rebel', '唐朝出牌后轮到叛军');

  // ---- 清空手牌，直接进入战斗阶段 ----
  await ev("(function(){var a=window.__anshi,s=a.getState();s.hands.rebel=[];s.hands.tang=[];a.render();a.runBattlePhase();return 1;})()");
  await sleep(300);
  await autoClick(60, 'battle');
  await sleep(500);

  const st = await ev("(function(){var s=window.__anshi.getState();return {year:s.year,phase:s.phase,active:s.active,vp:s.vp,tangHand:s.hands.tang.length,rebelHand:s.hands.rebel.length,winner:s.winner,reason:s.winReason};})()");
  console.log('FINAL STATE:', JSON.stringify(st));
  check(st.year >= 1, '流程跑通到后续状态');
  console.log('\nPASS ' + pass + '  FAIL ' + fail);

  ws.close(); child.kill();
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
}
main().catch(e => { console.error(e); process.exit(1); });
