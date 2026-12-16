/* 安史之乱 · 远程联机客户端
 * URL: index.html?remote=tang|rebel&room=CODE&token=...
 * 服务器：remote-server.cjs（同一目录）
 */
(function () {
  'use strict';
  const q = new URLSearchParams(location.search);
  const room = (q.get('room') || '').trim().toUpperCase();
  const side = (q.get('remote') || '').toLowerCase();
  const token = q.get('token') || '';
  if (!room || (side !== 'tang' && side !== 'rebel') || !token) return;

  const apiBase = (location.protocol === 'http:' || location.protocol === 'https:') ? '' : 'http://127.0.0.1:8787';
  const SIDE_NAME = { tang: '唐朝', rebel: '叛军' };

  let lastVersion = -1;
  let lastSyncedJson = '';
  let polling = false;
  let pushing = false;
  let failures = 0;
  let waitEl = null;
  let badge = null;
  let bootTimer = null;

  function jsonOf(st) {
    try { return JSON.stringify(st); } catch (e) { return ''; }
  }
  function getState() { return window.__anshi.getState(); }

  function ensureBadge() {
    if (badge) return badge;
    badge = document.createElement('div');
    badge.id = 'remoteBadge';
    badge.style.cssText = 'position:fixed;right:12px;bottom:10px;z-index:9999;pointer-events:none;' +
      'background:rgba(25,35,30,.92);color:#ead9a8;border:1px solid rgba(200,162,74,.75);border-radius:999px;' +
      'padding:6px 14px;font:12px/1.5 "Microsoft YaHei",sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.35);';
    document.body.appendChild(badge);
    return badge;
  }
  function setBadge(text, bad) {
    const b = ensureBadge();
    b.textContent = text;
    b.style.background = bad ? 'rgba(100,28,24,.95)' : 'rgba(25,35,30,.92)';
    b.style.borderColor = bad ? 'rgba(255,150,130,.75)' : 'rgba(200,162,74,.75)';
  }
  function setWaiting(show, text) {
    if (!waitEl) {
      waitEl = document.createElement('div');
      waitEl.id = 'remoteWaiting';
      waitEl.style.cssText = 'position:fixed;inset:0;z-index:9997;display:flex;align-items:center;justify-content:center;' +
        'background:rgba(18,14,10,.78);color:#f5e6c4;font:22px/1.8 "KaiTi","STKaiti","Microsoft YaHei",serif;' +
        'letter-spacing:2px;text-align:center;padding:24px;';
      document.body.appendChild(waitEl);
    }
    waitEl.style.display = show ? 'flex' : 'none';
    waitEl.textContent = show ? (text || '等待房主开始对局…') : '';
  }
  function applyRemote(ns) {
    if (!ns) return;
    window.__anshi.applyRemoteState(ns);
    lastSyncedJson = jsonOf(getState());
    setWaiting(false);
  }
  function baseBadge() {
    return '远程联机 · 房间 ' + room + ' · 你执' + SIDE_NAME[side] + (window.__REMOTE_IS_HOST ? '（房主）' : '');
  }

  async function requestRoom() {
    const r = await fetch(apiBase + '/api/room/' + encodeURIComponent(room) + '?token=' + encodeURIComponent(token), { cache: 'no-store' });
    if (!r.ok) throw new Error('房间请求失败 HTTP ' + r.status);
    return await r.json();
  }
  async function pushState() {
    if (pushing) return;
    pushing = true;
    const sentJson = jsonOf(getState());
    try {
      const r = await fetch(apiBase + '/api/room/' + encodeURIComponent(room) + '/state', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token, state: getState() })
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      if (typeof d.version === 'number' && d.version > lastVersion) lastVersion = d.version;
      lastSyncedJson = sentJson;
      failures = 0;
      setBadge(baseBadge());
    } catch (e) {
      failures++;
      setBadge('远程联机：同步失败，正在重试…', true);
    }
    pushing = false;
  }

  async function poll() {
    if (polling) return;
    polling = true;
    try {
      const info = await requestRoom();
      failures = 0;
      if (typeof info.isHost === 'boolean') window.__REMOTE_IS_HOST = info.isHost;
      if (typeof info.version === 'number' && info.version > lastVersion) {
        lastVersion = info.version;
        if (info.state) {
          const incoming = jsonOf(info.state);
          if (incoming !== jsonOf(getState())) applyRemote(info.state);
          else { lastSyncedJson = incoming; setWaiting(false); }
        }
      }
      if (info.state) setWaiting(false);
      setBadge(baseBadge());
    } catch (e) {
      failures++;
      if (failures >= 2) setBadge('远程联机：连接中断，正在重试…', true);
    }
    polling = false;
  }

  async function boot() {
    try {
      const info = await requestRoom();
      window.__REMOTE_IS_HOST = !!info.isHost;
      lastVersion = typeof info.version === 'number' ? info.version : 0;
      if (info.state && info.state.year) {
        applyRemote(info.state);
      } else if (window.__REMOTE_IS_HOST) {
        // 房主进入对局时创建初始状态
        applyRemote(window.__anshi.engine.newGame());
        setBadge(baseBadge() + ' · 正在创建对局…');
        await pushState();
      } else {
        setWaiting(true, '等待房主进入对局…');
      }
      window.__anshi.render();
      setBadge(baseBadge());
      setInterval(poll, 650);
      setInterval(function () {
        if (pushing) return;
        const cur = jsonOf(getState());
        if (cur && cur !== lastSyncedJson) pushState();
      }, 500);
    } catch (e) {
      setWaiting(true, '无法连接联机服务器…\n请确认已启动 启动远程联机服务器.cmd，然后刷新本页。');
      setBadge('远程联机：无法连接服务器', true);
      clearTimeout(bootTimer);
      bootTimer = setTimeout(boot, 2500);
    }
  }

  (function waitForUI() {
    let tries = 0;
    (function loop() {
      if (window.__anshi) { boot(); return; }
      if (++tries > 400) return;
      setTimeout(loop, 50);
    })();
  })();
})();
