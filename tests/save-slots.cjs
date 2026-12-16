/* 手动存档测试：存档按钮 → 弹窗 → 保存到槽位 → 改变局面 → 读取 → 恢复；删除槽位；历史版也有按钮 */
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const hubDir = path.resolve(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(c, m) { if (c) { pass++; console.log('  OK ' + m); } else { fail++; console.log('  FAIL ' + m); } }
function fileUrl(p) { return 'file:///' + p.replace(/\\/g, '/'); }

(async function main() {
  const profile = path.join(os.tmpdir(), 'anshi_slots_' + Date.now());
  const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=9368', '--user-data-dir=' + profile, '--window-size=1600,1150', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
  let ws;
  try {
    let wsUrl = null;
    for (let i = 0; i < 60; i++) {
      await sleep(300);
      try {
        const list = await (await fetch('http://127.0.0.1:9368/json/list')).json();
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
    async function goto(url) { await send('Page.navigate', { url }); await sleep(700); }
    async function waitFor(expr, ms) { const until = Date.now() + (ms || 7000); while (Date.now() < until) { try { if (await ev(expr)) return true; } catch (e) {} await sleep(150); } return false; }
    await send('Runtime.enable', {}); await send('Page.enable', {});

    const original = path.join(hubDir, 'original', 'index.html');
    await goto(fileUrl(original));
    check(await waitFor("!!window.__anshi && !!document.getElementById('btnSave')", 7000), '原版顶栏出现「存档」按钮');
    check((await ev("document.getElementById('btnSave').textContent.trim()")) === '存档', '按钮文字为 存档');
    // 设定一个容易辨认的局面再存档
    await ev("(function(){var s=window.__anshi.getState();s.vp.tang=5;s.vp.rebel=2;window.__anshi.render();return 1;})()");
    await sleep(150);
    await ev("document.getElementById('btnSave').click(); 'x'");
    check(await waitFor("!!document.querySelector('#modalRoot .modal.save-modal')", 3000), '点击存档打开「存储对局」弹窗');
    check((await ev("document.querySelector('#modalRoot .modal-title').textContent")) === '存储对局', '弹窗标题正确');
    check((await ev("document.querySelectorAll('#modalRoot .save-slot').length")) === 3, '显示 3 个独立存档位');
    check((await ev("document.querySelectorAll('#modalRoot [data-slot-save]').length")) === 3, '每个存档位有保存按钮');
    await ev("document.querySelector('#modalRoot [data-slot-save=\"0\"]').click(); 'x'");
    await sleep(300);
    const slotInfo = await ev("(function(){var a=JSON.parse(localStorage.getItem('anshi_luan_save_v1_slots_v1')||'[]');var s=a[0]||{};return {n:a.length,year:s.state&&s.state.year,vp:s.state&&s.state.vp,game:s.game,savedAt:s.savedAt};})()");
    console.log('  slot0:', JSON.stringify({ n: slotInfo.n, year: slotInfo.year, vp: slotInfo.vp, game: slotInfo.game }));
    check(slotInfo.n === 3 && slotInfo.year === 1 && slotInfo.vp && slotInfo.vp.tang === 5 && slotInfo.vp.rebel === 2, '存档 1 写入 localStorage，含当前局面与年份');
    check(await ev("document.querySelector('#modalRoot .slot-msg').textContent.indexOf('已保存到存档 1') >= 0"), '弹窗提示保存成功');
    check(await ev("!!document.querySelector('#modalRoot [data-slot-load=\"0\"]')"), '已存档位出现「读取」按钮');

    // 改变当前局面，后续读取应恢复存档里的 VP 5/2
    await ev("(function(){var s=window.__anshi.getState();s.vp.tang=1;s.vp.rebel=9;window.__anshi.render();return 1;})()");
    await sleep(150);
    check((await ev("window.__anshi.getState().vp.tang")) === 1, '当前局面已改动（VP 唐 1）');
    await ev("document.querySelector('#modalRoot [data-slot-load=\"0\"]').click(); 'x'");
    await sleep(500);
    if (await ev("!!document.querySelector('#modalRoot #saveClose') === false && !!document.querySelector('#modalRoot .modal')")) {
      // alert dialog "读取存档"
    }
    // 读取后会出现提示框，点确定
    if (await ev("!!document.querySelector('#modalRoot .modal')")) {
      await ev("(function(){var b=document.querySelector('#modalRoot [data-mbtn]'); if(b)b.click();})()");
      await sleep(250);
    }
    const afterLoad = await ev("(function(){var s=window.__anshi.getState();return {vp:s.vp,year:s.year,phase:s.phase,logTail:s.log.slice(-1)[0].text};})()");
    console.log('  after load:', JSON.stringify(afterLoad));
    check(afterLoad.vp.tang === 5 && afterLoad.vp.rebel === 2, '读取存档 1 后恢复 VP 5/2');
    check(afterLoad.year === 1, '读取后年份正确');

    // 重新打开弹窗，删除存档 1 并确认变空
    await ev("document.getElementById('btnSave').click(); 'x'");
    await sleep(250);
    await ev("document.querySelector('#modalRoot [data-slot-del=\"0\"]').click(); 'x'");
    await sleep(250);
    const delInfo = await ev("(function(){var a=JSON.parse(localStorage.getItem('anshi_luan_save_v1_slots_v1')||'[]');return {slot0:a[0], hasSaveBtn:!!document.querySelector('#modalRoot [data-slot-save=\"0\"]'), loadBtn:!!document.querySelector('#modalRoot [data-slot-load=\"0\"]')};})()");
    check(delInfo.slot0 === null && delInfo.hasSaveBtn && !delInfo.loadBtn, '删除存档 1 后该槽位变空，不再显示读取');
    await ev("document.getElementById('saveClose').click(); 'x'"); await sleep(150);

    // 历史版：应该有存档按钮，且用自己的独立存档 key
    const hist = path.join(hubDir, 'history', 'index.html');
    await goto(fileUrl(hist));
    check(await waitFor("!!window.__anshi && !!document.getElementById('btnSave')", 5000), '历史版也有「存档」按钮');
    await ev("document.getElementById('btnSave').click(); 'x'");
    await sleep(250);
    check(await ev("!!document.querySelector('#modalRoot .modal.save-modal')"), '历史版可打开存储对局弹窗');
    check((await ev("document.querySelector('#modalRoot .modal-title').textContent")) === '存储对局', '历史版存储弹窗标题正确');
    await ev("document.querySelector('#modalRoot [data-slot-save=\"0\"]').click(); 'x'");
    await sleep(250);
    const histSlot = await ev("(function(){try{var a=JSON.parse(localStorage.getItem('anshi_luan_history_save_v1_slots_v1')||'[]');return {n:a.length,has:!!(a[0]&&a[0].state)};}catch(e){return null;}})()");
    console.log('  history slot:', JSON.stringify(histSlot));
    check(histSlot && histSlot.n === 3 && histSlot.has, '历史版写入自己的独立存档槽 key，不与原版混用');
    await ev("document.getElementById('saveClose').click(); 'x'");

    console.log('\nPASS ' + pass + '  FAIL ' + fail);
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { child.kill(); } catch (e) {}
  }
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
})().catch(e => { console.error(e); process.exit(1); });
