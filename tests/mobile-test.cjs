/* 手机端兼容测试（CDP Emulation: 390x844, dpr 2, touch）
 * - 页面不出现整页横向溢出；棋盘在自身容器内横向滚动
 * - 顶栏在窄屏下换行且按钮可点
 * - 触摸点击开始按钮、弹窗、地图棋子可以完成「单单位移动」选择
 * - 选单位时的提示条在小屏固定在视口顶部
 */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const hubDir = path.resolve(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(c, m) { if (c) { pass++; console.log('  OK ' + m); } else { fail++; console.log('  FAIL ' + m); } }

(async function main() {
  const profile = path.join(os.tmpdir(), 'anshi_mobile_test_' + Date.now());
  const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=9372', '--user-data-dir=' + profile, '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
  let ws;
  try {
    let wsUrl = null;
    for (let i = 0; i < 60; i++) {
      await sleep(300);
      try {
        const list = await (await fetch('http://127.0.0.1:9372/json/list')).json();
        const page = list.find(t => t.type === 'page');
        if (page && page.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
      } catch (e) {}
    }
    if (!wsUrl) throw new Error('no browser page');
    ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pending = new Map();
    ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    function send(method, params) { return new Promise(resolve => { const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params: params || {} })); }); }
    async function ev(expr) {
      const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (res.result && res.result.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 1200));
      return res.result && res.result.result ? res.result.result.value : undefined;
    }
    async function waitFor(expr, ms) { const until = Date.now() + (ms || 7000); while (Date.now() < until) { try { if (await ev(expr)) return true; } catch (e) {} await sleep(150); } return false; }
    async function tap(x, y) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x, y: y }] });
      await sleep(60);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(200);
    }
    await send('Runtime.enable', {}); await send('Page.enable', {});
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await send('Page.navigate', { url: 'file:///' + path.join(hubDir, 'original', 'index.html').replace(/\\/g, '/') });
    check(await waitFor("!!window.__anshi", 7000), '手机视口下页面加载成功');

    let m = await ev("(function(){var bs=document.getElementById('boardScroll');return {iw:innerWidth,sw:document.documentElement.scrollWidth,bsClient:bs.clientWidth,bsScroll:bs.scrollWidth,boardW:document.getElementById('board').getBoundingClientRect().width,buttons:[].slice.call(document.querySelectorAll('#topbar .btn')).map(function(b){var r=b.getBoundingClientRect();return {t:b.textContent.trim(),h:Math.round(r.height),w:Math.round(r.width),right:Math.round(r.right)};})};})()");
    console.log('  mobile metrics:', JSON.stringify(m));
    check(m.iw === 390 && m.sw <= 390, '390px 视口下无整页横向溢出');
    check(m.bsScroll > m.bsClient + 200 && m.boardW > 800, '棋盘在自身容器内横向滚动（900px 宽），不再把全页撑开');
    check(m.buttons.length === 4 && m.buttons.every(b => b.h >= 36 && b.right <= 390), '顶栏 4 个按钮在小屏换行且高度≥36px、都在屏内');

    // 触摸「开始第 1 年」
    await ev("document.querySelector('[data-act=startYear]').scrollIntoView({block:'center'}); 1");
    await sleep(250);
    const pt = await ev("(function(){var e=document.querySelector('[data-act=startYear]');var r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2];})()");
    await tap(pt[0], pt[1]);
    check(await waitFor("!!document.querySelector('#modalRoot .modal')", 2500), '真实触摸事件能点开开始第 1 年的弹窗');
    const modalFit = await ev("(function(){var m=document.querySelector('#modalRoot .modal');var r=m.getBoundingClientRect();return {l:r.left,r:r.right,w:r.width,iw:innerWidth};})()");
    console.log('  modal fit:', JSON.stringify(modalFit));
    check(modalFit.l >= 0 && modalFit.r <= 390 && modalFit.w <= 390, '手机上的弹窗宽度适配屏幕');

    // 自动点过命运弹窗直到行动阶段
    for (let i = 0; i < 70; i++) {
      await sleep(230);
      const has = await ev("!!document.querySelector('#modalRoot .modal')");
      if (has) {
        await ev("(function(){var m=document.querySelector('#modalRoot .modal'); var bs=[].slice.call(m.querySelectorAll('[data-mbtn]')); var b=bs.find(function(x){return x.className.indexOf('primary')>=0;})||bs[0]; if(b)b.click();})()");
      } else if (await ev("window.__anshi.getState().phase === 'action'")) break;
    }
    check(await ev("window.__anshi.getState().phase === 'action'"), '移动端流程可以进入行动阶段');

    // 构造一个单单位移动，验证可点地图棋子和提示条
    await ev("(function(){var a=window.__anshi,s=a.getState();s.active='tang';s.hands.tang=['yexin'];s.hands.rebel=['shoujian'];a.render();return 1;})()");
    await ev("document.querySelector('[data-card=yexin]').click(); 'x'"); await sleep(250);
    await ev("(function(){var b=[].slice.call(document.querySelectorAll('#modalRoot [data-mbtn]')).find(function(x){return x.textContent.indexOf('使用行动点')>=0;}); if(b)b.click();})()"); await sleep(250);
    await ev("(function(){var b=[].slice.call(document.querySelectorAll('#modalRoot [data-mbtn]')).find(function(x){return x.textContent.indexOf('移动')>=0;}); if(b)b.click();})()"); await sleep(250);
    await ev("(function(){var b=[].slice.call(document.querySelectorAll('#modalRoot [data-mbtn]')).find(function(x){return x.textContent.indexOf('单个单位移动')>=0;}); if(b)b.click();})()"); await sleep(350);
    let p = await ev("(function(){var h=document.getElementById('hintBar'),c=getComputedStyle(h),r=h.getBoundingClientRect();return {pick:document.querySelectorAll('.piece.pickable').length,hint:h.textContent.slice(0,40),pos:c.position,top:Math.round(r.top),right:Math.round(r.right),w:Math.round(r.width)};})()");
    console.log('  picker:', JSON.stringify(p));
    check(p.pick >= 1, '手机上可移动的己方棋子高亮可选');
    check(p.pos === 'fixed' && p.top <= 16 && p.right <= 390, '小屏选单位时提示条固定在视口内');
    // 把李光弼滚到中间并确认点它（触摸）能命中
    const hit = await ev("(function(){var e=document.querySelector('.piece.pickable[data-unit=liguangbi]');e.scrollIntoView({block:'center',inline:'center'});return 1;})()");
    await sleep(400);
    const pinfo = await ev("(function(){var e=document.querySelector('.piece.pickable[data-unit=liguangbi]');var r=e.getBoundingClientRect();var cx=r.left+r.width/2,cy=r.top+r.height/2;var hit=document.elementFromPoint(cx,cy);return {x:cx,y:cy,w:r.width,h:r.height,hit:hit&&hit.closest('[data-unit]')?hit.closest('[data-unit]').getAttribute('data-unit'):null, scrollLeft:document.getElementById('boardScroll').scrollLeft};})()");
    console.log('  piece hit:', JSON.stringify(pinfo));
    check(pinfo.hit === 'liguangbi' && pinfo.w >= 30, '横向滑动后棋子位于视口内且触摸命中的是正确的棋子');
    await tap(pinfo.x, pinfo.y);
    check(await waitFor("document.querySelectorAll('.node.targetable').length > 0", 3000), '触摸选择棋子后出现相邻可移动地块高亮');
    const h2 = await ev("(function(){var h=document.getElementById('hintBar'),r=h.getBoundingClientRect();return {text:h.textContent.slice(0,45),top:Math.round(r.top),pos:getComputedStyle(h).position};})()");
    console.log('  after pick:', JSON.stringify(h2));
    check(h2.pos === 'fixed' && h2.top <= 16 && h2.text.indexOf('李光弼') >= 0, '选择单位后提示条仍固定可见，显示当前移动单位');
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    if (shot.result && shot.result.data) require('fs').writeFileSync(path.join(__dirname, '_mobile_preview.png'), Buffer.from(shot.result.data, 'base64'));

    console.log('\nPASS ' + pass + '  FAIL ' + fail);
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { child.kill(); } catch (e) {}
  }
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
})().catch(e => { console.error(e); process.exit(1); });
