/* 用 Edge headless + CDP 驱动真实页面，验证开局流程。
 * 运行：node tests/cdp-driver.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const gameDir = path.resolve(__dirname, '..');
const url = 'file:///' + gameDir.replace(/\\/g, '/') + '/index.html';
const PORT = 9333;
const profile = path.join(os.tmpdir(), 'anshi_cdp_profile_' + Date.now());

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function main() {
  const child = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
    '--window-size=1600,1150', '--hide-scrollbars',
    url
  ], { stdio: 'ignore' });

  let wsUrl = null;
  for (let i = 0; i < 60; i++) {
    await sleep(300);
    try {
      const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
      const page = list.find(t => t.type === 'page' && t.url.startsWith('file:'));
      if (page && page.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch (e) { /* retry */ }
  }
  if (!wsUrl) { console.log('NO PAGE'); child.kill(); process.exit(1); }

  const ws = new WebSocket(wsUrl);
  let msgId = 0;
  const pending = new Map();
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  function send(method, params) {
    return new Promise((resolve) => {
      const id = ++msgId;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  async function ev(expr) {
    const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (res.result && res.result.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 2000));
    return res.result && res.result.result ? res.result.result.value : undefined;
  }
  await send('Runtime.enable', {});
  await send('Page.enable', {});

  // 收集页面 console
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      console.log('[page error]', m.params.args.map(a => a.value || a.description || '').join(' '));
    }
    if (m.method === 'Runtime.exceptionThrown') {
      console.log('[page exception]', JSON.stringify(m.params.exceptionDetails).slice(0, 800));
    }
  });

  await sleep(1200);
  const g = await ev('window.__anshi ? "ready" : "not-ready"');
  console.log('page:', g);

  console.log('phase0 =', await ev('window.__anshi.getState().phase'));

  // ---- 点击开始第 1 年 ----
  await ev("document.querySelector('[data-act=startYear]').click(); 'clicked'");
  await sleep(500);

  // ---- 自动点弹窗 ----
  for (let step = 0; step < 30; step++) {
    const modal = await ev("!!document.querySelector('#modalRoot .modal')");
    if (!modal) break;
    const info = await ev("(function(){var m=document.querySelector('#modalRoot .modal');var t=m.querySelector('.modal-title');var bs=[].slice.call(m.querySelectorAll('[data-mbtn]')).map(function(b){return {i:b.getAttribute('data-mbtn'),t:b.textContent.trim().slice(0,50),cls:b.className};});return {title:t?t.textContent.trim():'',buttons:bs,body:(m.querySelector('.modal-body')||{}).textContent.slice(0,160)};})()");
    console.log('MODAL:', JSON.stringify(info));
    // 优先点 primary，否则第一个
    let idx = 0;
    const prim = info.buttons.findIndex(b => b.cls.includes('primary'));
    if (prim >= 0) idx = prim;
    if (!info.buttons.length) { console.log('no buttons!'); break; }
    await ev("document.querySelector('#modalRoot [data-mbtn=\"" + info.buttons[idx].i + "\"]').click(); 'ok'");
    await sleep(350);
  }

  console.log('phase after start =', await ev('window.__anshi.getState().phase'));
  console.log('state summary =', JSON.stringify(await ev("(function(){var s=window.__anshi.getState();return {year:s.year,phase:s.phase,active:s.active,tangHand:s.hands.tang,rebelHand:s.hands.rebel,vp:s.vp,drawMod:s.flags.drawMod,fate:s.currentFate};})()")));

  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  const out = path.join(gameDir, '_shot_after_start.png');
  fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
  console.log('screenshot:', out);

  ws.close();
  child.kill();
  setTimeout(() => process.exit(0), 500);
}

main().catch(e => { console.error(e); process.exit(1); });
