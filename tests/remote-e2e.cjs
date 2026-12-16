/* 两个独立浏览器的远程联机端到端测试：
 *  - Node 启动 remote-server.cjs
 *  - 宿主（唐）与客机（叛）分别用不同 user-data-dir / 端口打开页面
 *  - 验证初始状态创建、开始第 1 年、手牌可见性、客机行动后状态同步回宿主
 */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const hubDir = path.resolve(__dirname, '..');
const PORT = 8898;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(c, m) { if (c) { pass++; console.log('  OK ' + m); } else { fail++; console.log('  FAIL ' + m); } }

function launch(port, url, tag) {
  const profile = path.join(os.tmpdir(), 'anshi_remote_' + tag + '_' + Date.now());
  const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--window-size=1600,1150', '--hide-scrollbars', url], { stdio: 'ignore' });
  const c = { child: child, port: port, ws: null, id: 0, pending: new Map() };
  c.send = function (method, params) {
    return new Promise(resolve => { const id = ++c.id; c.pending.set(id, resolve); c.ws.send(JSON.stringify({ id: id, method: method, params: params || {} })); });
  };
  c.ev = async function (expr) {
    const res = await c.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (res.result && res.result.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 1200));
    return res.result && res.result.result ? res.result.result.value : undefined;
  };
  c.connect = async function () {
    let wsUrl = null;
    for (let i = 0; i < 80; i++) {
      await sleep(250);
      try {
        const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
        const page = list.find(t => t.type === 'page' && t.url.indexOf('remote=') >= 0);
        if (page && page.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
      } catch (e) {}
    }
    if (!wsUrl) throw new Error('no page for ' + tag);
    c.ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => { c.ws.onopen = res; c.ws.onerror = rej; });
    c.ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && c.pending.has(m.id)) { c.pending.get(m.id)(m); c.pending.delete(m.id); } };
    c.ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') console.log('[' + tag + ' exception]', JSON.stringify(m.params.exceptionDetails).slice(0, 600));
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.log('[' + tag + ' error]', m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 500));
    });
    await c.send('Runtime.enable', {}); await c.send('Page.enable', {});
    return c;
  };
  c.clickModal = async function (sub) {
    const ok = await c.ev("(function(){var bs=[].slice.call(document.querySelectorAll('#modalRoot [data-mbtn]'));for(var i=0;i<bs.length;i++){if(bs[i].textContent.indexOf(" + JSON.stringify(sub) + ")>=0){bs[i].click();return true;}}return false;})()");
    await sleep(220);
    return ok;
  };
  return c;
}
async function waitUntil(c, expr, timeoutMs, label) {
  const until = Date.now() + (timeoutMs || 8000);
  while (Date.now() < until) {
    try { if (await c.ev(expr)) return true; } catch (e) {}
    await sleep(160);
  }
  console.log('  TIMEOUT waiting for: ' + (label || expr));
  return false;
}

(async function main() {
  const server = spawn(process.execPath, [path.join(hubDir, 'remote-server.cjs')], { env: Object.assign({}, process.env, { PORT: String(PORT) }), stdio: 'ignore' });
  let clients = [];
  try {
    let up = false;
    for (let i = 0; i < 60; i++) { await sleep(200); try { if ((await fetch('http://127.0.0.1:' + PORT + '/api/ping')).ok) { up = true; break; } } catch (e) {} }
    if (!up) throw new Error('server did not start');
    const cr = await (await fetch('http://127.0.0.1:' + PORT + '/api/create', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ side: 'tang', gameVersion: 'original' }) })).json();
    const jn = await (await fetch('http://127.0.0.1:' + PORT + '/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: cr.code }) })).json();
    console.log('  room', cr.code, 'host', cr.you, 'guest', jn.you);
    const base = 'http://127.0.0.1:' + PORT + '/original/index.html?remote=';
    const host = launch(9350, base + 'tang&room=' + cr.code + '&token=' + cr.token, 'host');
    const guest = launch(9351, base + 'rebel&room=' + cr.code + '&token=' + jn.token, 'guest');
    clients = [host, guest];
    await host.connect(); await guest.connect();
    check(await waitUntil(host, "!!window.__anshi && !!window.__anshi.applyRemoteState", 8000, 'host __anshi'),
      '房主页面加载（含远程接口）');
    check(await waitUntil(host, "window.__anshi.getState().year===1 && window.__anshi.getState().phase==='pre'", 8000, 'host new game state'), '房主创建初始对局状态');
    check(await waitUntil(guest, "!!window.__anshi && window.__anshi.getState().year===1 && window.__anshi.getState().phase==='pre'", 10000, 'guest gets initial state'), '客机通过服务器收到初始对局');
    check(await host.ev("!!document.querySelector('[data-act=startYear]')"), '仅房主看到「开始第 1 年」按钮（房主可见）');
    check(!(await guest.ev("!!document.querySelector('[data-act=startYear]')")), '客机没有开始按钮（等待房主）');

    // 房主开始第 1 年，自动点过命运卡弹窗
    await host.ev("document.querySelector('[data-act=startYear]').click(); 'x'");
    for (let i = 0; i < 70; i++) {
      await sleep(260);
      const has = await host.ev("!!document.querySelector('#modalRoot .modal')");
      if (has) {
        await host.ev("(function(){var m=document.querySelector('#modalRoot .modal'); if(!m)return; var bs=[].slice.call(m.querySelectorAll('[data-mbtn]')); var b=bs.find(function(x){return x.className.indexOf('primary')>=0;})||bs[0]; if(b)b.click();})()");
      } else {
        const ph = await host.ev("window.__anshi.getState().phase");
        if (ph === 'action') break;
      }
    }
    check(await host.ev("window.__anshi.getState().phase==='action'"), '房主开始第 1 年后进入行动阶段');
    check(await waitUntil(guest, "window.__anshi.getState().phase==='action' && window.__anshi.getState().active==='rebel'", 8000, 'guest sees action phase'), '客机同步到行动阶段（轮到叛军=客机）');

    const hv = await host.ev("(function(){var s=window.__anshi.getState();return {tg:document.querySelectorAll('#cards .card.tang').length,tgr:document.querySelectorAll('#cards .card.tang:not([disabled])').length,rb:document.querySelectorAll('#cards .card.rebel').length,tangHand:s.hands.tang.length,rebelHand:s.hands.rebel.length,active:s.active};})()");
    console.log('  host DOM:', JSON.stringify(hv));
    check(hv.rb === 0 && hv.tg === hv.tangHand, '房主只看到自己的唐朝手牌，看不到叛军手牌');
    check(hv.tgr === 0, '房主非行动方，手牌不可点击');
    const gv = await guest.ev("(function(){var s=window.__anshi.getState();return {tg:document.querySelectorAll('#cards .card.tang').length,rb:document.querySelectorAll('#cards .card.rebel').length,rbe:document.querySelectorAll('#cards .card.rebel:not([disabled])').length,rebelHand:s.hands.rebel.length};})()");
    console.log('  guest DOM:', JSON.stringify(gv));
    check(gv.tg === 0 && gv.rb === gv.rebelHand, '客机只看到自己的叛军手牌，看不到唐朝手牌');
    check(gv.rbe > 0, '客机轮到自己时手牌可点击');

    // 客机（叛军）用「野望」行动点走一步：验证改变会同步回房主
    await guest.ev("(function(){var s=window.__anshi.getState();s.hands.rebel=['yexin'];s.hands.tang=['shoujian'];window.__anshi.render();return 1;})()");
    await waitUntil(host, "window.__anshi.getState().hands.rebel.length===1 && window.__anshi.getState().hands.tang.length===1", 5000, 'host sees guest hand change');
    await guest.ev("document.querySelector('[data-card=yexin]').click(); 'x'"); await sleep(300);
    await guest.clickModal('使用行动点'); await guest.clickModal('移动'); await guest.clickModal('单个单位移动');
    check(await waitUntil(guest, "!!document.querySelector('.piece.pickable[data-unit=anlushan]')", 4000, 'guest pick piece'), '客机可直接点地图上的安禄山（远程模式仍可操作）');
    await guest.ev("document.querySelector('.piece.pickable[data-unit=anlushan]').click(); 'x'"); await sleep(300);
    await guest.ev("document.querySelector('.node.targetable[data-node=dingzhou]').click(); 'x'"); await sleep(350);
    await guest.ev("document.querySelector('[data-act=stopPick]').click(); 'x'"); await sleep(700);

    check(await waitUntil(host, "window.__anshi.getState().active==='tang'", 7000, 'host becomes active'), '客机行动后状态同步：轮到房主（唐朝）');
    const h2 = await host.ev("(function(){var s=window.__anshi.getState();return {active:s.active,an:s.units.find(function(u){return u.id==='anlushan';}).node,tg:document.querySelectorAll('#cards .card.tang:not([disabled])').length,hand:s.hands.tang.length};})()");
    console.log('  host after guest move:', JSON.stringify(h2));
    check(h2.active === 'tang' && h2.an === 'dingzhou', '房主端看到安禄山移动到定州');
    check(h2.tg > 0, '轮到房主时其手牌变为可点击');
    const g2 = await guest.ev("(function(){var s=window.__anshi.getState();return {active:s.active,enabled:document.querySelectorAll('#cards .card:not([disabled])').length};})()");
    console.log('  guest after move:', JSON.stringify(g2));
    check(g2.active === 'tang' && g2.enabled === 0, '客机行动结束后自己的手牌不可再点击');

    console.log('\nPASS ' + pass + '  FAIL ' + fail);
  } finally {
    for (const c of clients) { try { if (c.ws) c.ws.close(); } catch (e) {} try { c.child.kill(); } catch (e) {} }
    try { server.kill(); } catch (e) {}
  }
  setTimeout(() => process.exit(fail ? 1 : 0), 500);
})().catch(e => { console.error(e); process.exit(1); });
