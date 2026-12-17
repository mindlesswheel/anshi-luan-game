/* 安史之乱 · 电子桌游 —— 界面与交互流程 */
(function () {
  'use strict';
  const D = window.GameData;
  const E = window.GameEngine;

  const $ = function (sel, root) { return (root || document).querySelector(sel); };
  const $$ = function (sel, root) { return Array.from((root || document).querySelectorAll(sel)); };
  const esc = function (s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  };

  const SAVE_KEY = 'anshi_luan_history_save_v1';
  let S = null;
  let selectedNode = null;
  let picker = null;   // { allowed:Set, resolve }
  let hint = '';
  let busy = false;
  let viewHand = 'rebel';

  // 人机模式：URL ?ai=tang → AI 执唐（玩家执叛军）；?ai=rebel → AI 执叛军（玩家执唐）
  const AI_SIDE = (function () {
    const m = /[?&]ai=(tang|rebel)\b/i.exec(location.search || '');
    return m ? m[1].toLowerCase() : null;
  })();
  let aiTimer = null;

  // 远程联机：URL ?remote=tang|rebel&room=XXXX&token=...
  const REMOTE_SIDE = (function () {
    const q = location.search || '';
    if (!/[?&]room=/.test(q) || !/[?&]token=/.test(q)) return null;
    const m = /[?&]remote=(tang|rebel)\b/i.exec(q);
    return m ? m[1].toLowerCase() : null;
  })();

  /* =========================================================
   *  基础小工具
   * ========================================================= */
  function sideName(side) { return side === 'tang' ? '唐朝' : side === 'rebel' ? '叛军' : '中立'; }
  function nodeName(id) { return D.NODE_BY_ID[id] ? D.NODE_BY_ID[id].name : id; }
  function unitOwner(u) { return E.unitOwner(u); }
  function alignName(a) { return a === 1 ? '唐' : a === -1 ? '叛' : '中立'; }
  function fmtMod(m) { return (m >= 0 ? '+' : '') + m; }

  function titlePageHref() {
    const p = decodeURIComponent(location.pathname || '');
    if (p.indexOf('/original/') >= 0 || p.indexOf('/history/') >= 0) return '../index.html';
    if (p.indexOf('/anshi-game/') >= 0 || p.indexOf('/anshi-history/') >= 0) return '../anshi-hub/index.html';
    if (p.indexOf('/安史之乱电子桌游/') >= 0 || p.indexOf('/安史之乱电子桌游-历史版/') >= 0) return '../安史之乱电子桌游-合集/index.html';
    return '../index.html';
  }


  function save() {
    if (REMOTE_SIDE) return; // 远程联机由服务器同步状态，不写本地存档
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 1, S: S })); } catch (e) { /* ignore */ }
  }
  function load() {
    if (REMOTE_SIDE) return null;
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (obj && obj.S && obj.S.units && obj.S.year) return obj.S;
    } catch (e) { /* ignore */ }
    return null;
  }

  /* =========================================================
   *  手动存档：3 个本地存档槽（与自动保存的当前进度分开）
   * ========================================================= */
  const SLOT_COUNT = 3;
  const SLOT_KEY = SAVE_KEY + '_slots_v1';
  function slotGameName() { return D.YEAR_INFO.length === 9 ? '历史版' : '原版'; }
  function readSlots() {
    try {
      const raw = localStorage.getItem(SLOT_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr;
    } catch (e) { return []; }
  }
  function writeSlots(arr) {
    try { localStorage.setItem(SLOT_KEY, JSON.stringify(arr)); return true; }
    catch (e) { return false; }
  }
  function slotMeta(st) {
    if (!st || !st.year) return '';
    const yi = D.YEAR_INFO[st.year - 1] || {};
    return '第 ' + st.year + ' 年' + (yi.era ? ' · ' + yi.era : '') +
      ' · 唐 ' + st.vp.tang + ' VP ／ 叛 ' + st.vp.rebel + ' VP' + (st.winner ? ' · 已终局' : '');
  }
  function saveManualSlot(i) {
    if (!S) return false;
    const slots = readSlots();
    while (slots.length < SLOT_COUNT) slots.push(null);
    slots[i] = {
      savedAt: Date.now(),
      game: slotGameName(),
      state: JSON.parse(JSON.stringify(S))
    };
    return writeSlots(slots.slice(0, SLOT_COUNT));
  }
  function loadManualSlot(i) {
    const slots = readSlots();
    const slot = slots[i];
    if (!slot || !slot.state || !slot.state.units) return false;
    const ns = JSON.parse(JSON.stringify(slot.state));
    Object.keys(S).forEach(function (k) { delete S[k]; });
    Object.assign(S, ns);
    selectedNode = null; picker = null; hint = '';
    E.log(S, '读取了手动存档「存档 ' + (i + 1) + '」。', 'year');
    render(); save();
    return true;
  }
  function openSlotsDialog(message) {
    const root = document.getElementById('modalRoot');
    function paint(msg) {
      const slots = readSlots();
      let rows = '';
      for (let i = 0; i < SLOT_COUNT; i++) {
        const s = slots[i];
        const has = !!(s && s.state && s.state.units);
        const meta = has
          ? '<div class="slot-meta">' + esc(slotMeta(s.state)) + '</div><div class="slot-sub">' + esc(s.game || '') + ' · ' + esc(new Date(s.savedAt || 0).toLocaleString('zh-CN', { hour12: false })) + '</div>'
          : '<div class="slot-empty">（空存档位）</div>';
        rows += '<div class="save-slot' + (has ? ' has' : '') + '">' +
          '<div class="slot-head">存档 ' + (i + 1) + '</div>' + meta +
          '<div class="slot-btns">' +
            '<button class="btn small primary" data-slot-save="' + i + '">' + (has ? '覆盖保存' : '保存到此') + '</button>' +
            (has ? '<button class="btn small" data-slot-load="' + i + '">读取</button><button class="btn small" data-slot-del="' + i + '">删除</button>' : '') +
          '</div></div>';
      }
      root.innerHTML = '<div class="overlay"><div class="modal save-modal" role="dialog">' +
        '<div class="modal-title">存储对局</div>' +
        '<div class="modal-body">' +
          '<p class="muted">当前进度：' + esc(slotMeta(S)) + '</p>' +
          '<p class="muted">每次操作还会自动保存到当前进度；下面 3 个是独立存档位，可保留不同时间点（存在本机浏览器里）。</p>' +
          '<p class="slot-msg">' + esc(msg || '') + '</p>' +
          '<div class="save-slots">' + rows + '</div>' +
        '</div>' +
        '<div class="modal-actions"><button class="btn primary" id="saveClose">关闭</button></div></div></div>';
      root.querySelector('#saveClose').addEventListener('click', function () { root.innerHTML = ''; });
      root.querySelectorAll('[data-slot-save]').forEach(function (b) {
        b.addEventListener('click', function () {
          const i = +b.getAttribute('data-slot-save');
          const ok = saveManualSlot(i);
          paint(ok ? '已保存到存档 ' + (i + 1) + '。' : '保存失败：浏览器本地存储不可用或已满。');
        });
      });
      root.querySelectorAll('[data-slot-load]').forEach(function (b) {
        b.addEventListener('click', function () {
          const i = +b.getAttribute('data-slot-load');
          if (loadManualSlot(i)) { root.innerHTML = ''; alertDialog('读取存档', '已读取「存档 ' + (i + 1) + '」。'); }
        });
      });
      root.querySelectorAll('[data-slot-del]').forEach(function (b) {
        b.addEventListener('click', function () {
          const i = +b.getAttribute('data-slot-del');
          const arr = readSlots();
          arr[i] = null;
          writeSlots(arr);
          paint('已删除存档 ' + (i + 1) + '。');
        });
      });
    }
    paint(message || '');
  }

  /* =========================================================
   *  渲染：地图节点
   * ========================================================= */
  function nodeTitle(n) {
    const reg = S.regions[n.id];
    let t = n.name + ' · ' + (reg.contested ? '对峙' : (reg.owner === 'tang' ? '唐朝占领' : '叛军占领'));
    const us = E.unitsAt(S, n.id);
    if (us.length) {
      t += '\n' + us.map(function (u) {
        const o = E.unitOwner(u);
        return '· ' + u.name + ' [' + sideName(o || null) + '] 兵' + u.troops + '/' + u.max + (u.type === 'fanzhen' ? ' 忠诚' + fmtMod(u.loyalty) : '') + (u.vp ? ' VP' + u.vp : '');
      }).join('\n');
    }
    return t;
  }

  function shortUnitName(u) {
    return u.name.replace(/节度使$/, '');
  }

  function pieceTitle(u) {
    const kind = u.type === 'fanzhen' ? ('藩镇 · 状态：' + alignName(u.align) + ' · 忠诚 ' + fmtMod(u.loyalty)) : (u.type === 'tang' ? '唐朝单位' : '叛军单位');
    return u.name + '（' + kind + '）· 兵 ' + u.troops + '/' + u.max + ' · 战斗修正 ' + fmtMod(u.mod) + (u.vp ? ' · 将领 ' + u.vp + 'VP' : '');
  }

  // 紧凑独立棋子：唐 = 圆；叛军 = 方；藩镇 = 六边形。棋面只显示单位名首字，详情见悬停提示/地区面板。
  function pieceHtml(u) {
    let cls = 'piece ' + (u.type === 'fanzhen' ? 'fanzhen' : u.type);
    if (u.type === 'fanzhen') cls += ' align-' + (u.align === 1 ? 'tang' : u.align === -1 ? 'rebel' : 'neutral');
    if (u.vp) cls += ' has-vp';
    if (picker && picker.allowedUnits && picker.allowedUnits.has(u.id)) cls += ' pickable';
    if (picker && picker.picked && picker.picked.has(u.id)) cls += ' picked';
    const ch = shortUnitName(u).charAt(0);
    return '<button class="' + cls + '" data-node="' + u.node + '" data-unit="' + u.id + '" title="' + esc(pieceTitle(u)) + '">' + esc(ch) + '</button>';
  }

  function renderNodes() {
    let html = '';
    D.NODES.forEach(function (n) {
      const reg = S.regions[n.id];
      const us = E.unitsAt(S, n.id);
      let total = 0;
      us.forEach(function (u) { total += u.troops; });
      let cls = 'node';
      if (reg.contested) cls += ' contested';
      else cls += ' owner-' + reg.owner;
      if (us.length) cls += ' occupied';
      if (selectedNode === n.id) cls += ' selected';
      if (picker && picker.allowed.has(n.id)) cls += ' targetable';
      const left = (n.x / 1728 * 100).toFixed(3);
      const top = (n.y / 1012 * 100).toFixed(3);
      html += '<button class="' + cls + '" style="left:' + left + '%;top:' + top + '%" ' +
        'data-node="' + n.id + '" title="' + esc(nodeTitle(n)) + '">' +
        (us.length ? '' : '<span class="nn"></span>') +
        '</button>';
      if (us.length) {
        let ccls = 'unit-cluster';
        if (picker && picker.allowed.has(n.id)) ccls += ' targetable';
        if (picker && picker.allowedUnits && us.some(function (u) { return picker.allowedUnits.has(u.id); })) ccls += ' has-pickable';
        if (selectedNode === n.id) ccls += ' selected';
        if (reg.contested) ccls += ' contested';
        else ccls += ' owner-' + reg.owner;
        html += '<div class="' + ccls + '" data-cluster="' + n.id + '" style="left:' + left + '%;top:' + top + '%">' +
          us.map(pieceHtml).join('') + '</div>';
      }
    });
    $('#nodeLayer').innerHTML = html;
  }

  /* =========================================================
   *  渲染：顶栏、阶段面板、地区卡、手牌、日志、提示
   * ========================================================= */
  const PHASE_NAME = { pre: '准备', fate: '命运卡', action: '策略牌', battle: '战斗', supply: '补给', end: '年终结算', over: '终局' };

  function renderHeader() {
    $('#yearLabel').textContent = '第 ' + S.year + ' 年';
    const yi = D.YEAR_INFO[S.year - 1] || { era: '', year: '' };
    $('#eraLabel').textContent = yi.era + ' · ' + yi.year;
    $('#vpTang').textContent = S.vp.tang;
    $('#vpRebel').textContent = S.vp.rebel;
  }

  function phaseStepsHtml() {
    const order = [
      ['fate', '① 命运卡'],
      ['action', '② 抽牌 · 策略牌'],
      ['battle', '③ 战斗'],
      ['supply', '④ 补给'],
      ['end', '⑤ 洗牌 · 年终']
    ];
    return '<div class="stepdots">' + order.map(function (p) {
      const active = (p[0] === S.phase) || (S.phase === 'pre' && p[0] === 'fate') || (S.phase === 'pre' && p[0] === 'action');
      return '<span class="step' + (active ? ' on' : '') + '">' + p[1] + '</span>';
    }).join('') + '</div>';
  }

  function renderPhasePanel() {
    let html = '';
    html += '<div class="panel-title">回合 <span class="phase-pill">' + PHASE_NAME[S.phase] + '</span></div>';
    if (AI_SIDE) html += '<div class="aiinfo">人机对战：AI 执 ' + sideName(AI_SIDE) + ' · 你执 ' + sideName(AI_SIDE === 'tang' ? 'rebel' : 'tang') + '</div>';
    if (REMOTE_SIDE) html += '<div class="remoteinfo">远程联机 · 你执 ' + sideName(REMOTE_SIDE) + ' · 当前行动：' + sideName(S.active) + '</div>';
    html += phaseStepsHtml();
    const yiNow = D.YEAR_INFO[S.year - 1];
    if (yiNow && yiNow.note) html += '<div class="histnote"><b>史实</b> ' + esc(yiNow.note) + '</div>';

    if (S.phase === 'pre') {
      if (REMOTE_SIDE) {
        html += '<p class="muted">远程联机：你执' + sideName(REMOTE_SIDE) + '。' + (window.__REMOTE_IS_HOST ? '你是房主，点击下方按钮开始。' : '等待房主开始第 ' + S.year + ' 年…') + '</p>';
        if (window.__REMOTE_IS_HOST) html += '<button class="btn primary big" data-act="startYear">开始第 ' + S.year + ' 年 · 抽命运卡</button>';
      } else {
        html += '<p class="muted">二人同屏对战：叛军执先手。准备好后点击下方按钮，抽取第一张命运卡。</p>';
        html += '<button class="btn primary big" data-act="startYear">开始第 ' + S.year + ' 年 · 抽命运卡</button>';
      }
    } else if (S.phase === 'fate') {
      html += '<p class="muted">正在结算命运卡…</p>';
    } else if (S.phase === 'action') {
      const side = S.active;
      html += '<div class="turn-banner ' + side + '">' + sideName(side) + '回合 · 请打出一张策略牌</div>';
      html += '<p class="muted">点击下方手牌，选择「使用行动点」或「作为事件打出」。</p>';
      html += '<div class="handcounts"><span class="tg">唐 ' + S.hands.tang.length + ' 张</span> · <span class="rb">叛 ' + S.hands.rebel.length + ' 张</span></div>';
      if (S.active === 'tang' && (!AI_SIDE || AI_SIDE !== 'tang') && (!REMOTE_SIDE || REMOTE_SIDE === 'tang') && E.xuanzongruEarlyAvailable(S)) {
        const xrzPays = E.xuanzongruEarlyPayments(S);
        html += '<div class="fate-trigger" id="xrzTriggerBox">' +
          '<div class="panel-title">玄宗入蜀 · 特殊行动</div>' +
          '<p class="muted">洛阳不是唐朝占领，且李隆基在凤翔。可弃置行动点合计恰好为 4 的手牌（可多张），提前触发「玄宗入蜀」：李隆基离场，李亨按原效果入场；唐朝改为失去 3 VP，并移除该命运卡。</p>' +
          '<button class="btn primary big" data-act="xuanzongruEarly" id="btnXuanzongruEarly"' + (xrzPays.length && !busy && !picker ? '' : ' disabled') + '>弃 4 AP 手牌 · 提前触发「玄宗入蜀」</button>' +
          (xrzPays.length ? '' : '<p class="muted">手牌行动点不足以合计为 4，暂时无法发动。</p>') +
          '</div>';
      }
    } else if (S.phase === 'battle') {
      html += '<p class="muted">战斗阶段：结算所有对峙地块的战斗。</p>';
    } else if (S.phase === 'supply') {
      html += '<p class="muted">补给阶段：藩镇归位并补兵，处理超编兵力。</p>';
    } else if (S.phase === 'end') {
      html += '<p class="muted">年终结算中…</p>';
    } else if (S.phase === 'over') {
      const w = S.winner;
      html += '<div class="winner-banner ' + (w || 'draw') + '">' +
        (w === 'tang' ? '唐朝胜利' : w === 'rebel' ? '叛军胜利' : '平局') + '</div>';
      html += '<p class="muted">' + esc(S.winReason || '') + '</p>';
      html += '<button class="btn primary big" data-act="newGame">再来一局</button>';
    }

    // 牌堆信息
    html += '<div class="decksinfo">' +
      '<span class="tg">唐 牌堆 ' + S.decks.tang.draw.length + ' · 弃 ' + S.decks.tang.discard.length + ' · 移 ' + S.decks.tang.removed.length + '</span>' +
      '<span class="rb">叛 牌堆 ' + S.decks.rebel.draw.length + ' · 弃 ' + S.decks.rebel.discard.length + ' · 移 ' + S.decks.rebel.removed.length + '</span>' +
      '<span>命运 ' + S.fate.draw.length + '</span>' +
      '</div>';

    $('#phasePanel').innerHTML = html;
  }

  function unitLine(u) {
    const o = E.unitOwner(u);
    let cls = 'unit ' + (o || 'neutral');
    let tags = '';
    if (u.type === 'fanzhen') tags += ' <span class="tag fz">藩镇·' + alignName(u.align) + '</span>' + (u.hebei ? ' <span class="tag hb">河北</span>' : '');
    if (u.leader) tags += ' <span class="tag ld">首领</span>';
    if (u.vp) tags += ' <span class="tag vp">' + u.vp + 'VP</span>';
    return '<div class="' + cls + '">' +
      '<div class="uname">' + esc(u.name) + tags + '</div>' +
      '<div class="ustat">兵 ' + u.troops + '/' + u.max + ' · 修 ' + fmtMod(u.mod) +
      (u.type === 'fanzhen' ? ' · 忠诚 ' + fmtMod(u.loyalty) : '') +
      '</div></div>';
  }

  function renderRegionCard() {
    const el = $('#regionCard');
    if (!selectedNode || !D.NODE_BY_ID[selectedNode]) {
      el.innerHTML = '<div class="panel-title">地区</div><p class="muted">点击地图上的地点查看详情。</p>';
      return;
    }
    const n = D.NODE_BY_ID[selectedNode];
    const reg = S.regions[selectedNode];
    const state = reg.contested ? '对峙' : (reg.owner === 'tang' ? '唐朝占领' : '叛军占领');
    let html = '<div class="panel-title">' + n.name + ' <span class="state ' + (reg.contested ? 'contested' : reg.owner) + '">' + state + '</span></div>';
    const us = E.unitsAt(S, selectedNode);
    if (!us.length) html += '<p class="muted">此处没有单位。</p>';
    else html += '<div class="unitlist">' + us.map(unitLine).join('') + '</div>';
    // 相邻
    const nb = D.ADJ[selectedNode].map(function (e) { return e.to + (e.dashed ? '(虚)' : '(实)'); });
    html += '<div class="adj">相邻：' + esc(D.ADJ[selectedNode].map(function (e) { return nodeName(e.to) + (e.dashed ? '·虚' : '·实'); }).join('，')) + '</div>';
    el.innerHTML = html;
  }

  function cardHtml(id, side, idx) {
    const c = D.STRATEGY[id];
    const canPlay = S.phase === 'action' && S.active === side && !busy && !picker;
    return '<button class="card ' + side + (canPlay ? '' : ' dim') + '" data-card="' + id + '" data-idx="' + idx + '"' + (canPlay ? '' : ' disabled') + ' title="' + esc(c.name + '｜行动点 ' + c.ap + '｜' + c.text) + '">' +
      '<div class="card-top"><span class="card-name">' + esc(c.name) + '</span><span class="card-ap">' + c.ap + '</span></div>' +
      '<div class="card-text">' + esc(c.text) + '</div>' +
      (c.permanentEvent ? '<div class="perm">事件 · 移出游戏</div>' : '') +
      '</button>';
  }

  function handVisibleSide() {
    // 人机对战：始终显示玩家的手牌；远程联机：始终显示自己的手牌；双人同屏：只显示当前行动方的手牌
    if (AI_SIDE) return E.other(AI_SIDE);
    if (REMOTE_SIDE) return REMOTE_SIDE;
    return S.active || 'rebel';
  }

  function renderHands() {
    const visible = handVisibleSide();
    $('#handTabs').innerHTML = ['rebel', 'tang'].map(function (s) {
      const isVisible = (s === visible);
      return '<button class="handtab ' + s + (isVisible ? ' on' : ' hidden-hand') + '" data-act="viewHand" data-side="' + s + '"' +
        (isVisible ? '' : ' disabled title="对手手牌已隐藏（仅显示张数）"') + '>' +
        sideName(s) + '手牌 <b>' + S.hands[s].length + '</b>' + (isVisible ? '' : ' · 已隐藏') + '</button>';
    }).join('') + '<span class="handhint">' + (S.phase === 'action' ? '当前行动：' + sideName(S.active) : '') + '</span>';

    const side = visible;
    const hand = S.hands[side];
    let html = '';
    if (!hand.length) html = '<div class="emptyhand">(' + sideName(side) + '暂无手牌)</div>';
    else html = hand.map(function (id, i) { return cardHtml(id, side, i); }).join('');
    $('#cards').innerHTML = html;
  }

  function renderLog() {
    const el = $('#logList');
    const lines = S.log.slice(-100).reverse();
    el.innerHTML = lines.map(function (l) {
      return '<div class="log-line ' + (l.cls || '') + '">' + esc(l.text) + '</div>';
    }).join('') || '<div class="muted">（暂无记录）</div>';
  }

  function renderHint() {
    const el = $('#hintBar');
    if (!hint) { el.classList.add('hidden'); el.innerHTML = ''; return; }
    el.classList.remove('hidden');
    let btns = '';
    if (picker && picker.extra) {
      btns += picker.extra.map(function (e, i) {
        return '<button class="btn small ' + (e.cls || '') + '" data-act="pickExtra" data-extra="' + i + '">' + e.label + '</button>';
      }).join('');
    }
    if (picker && picker.multi) {
      if (picker.picked && picker.picked.size >= (picker.minPick || 1)) {
        btns += '<button class="btn small primary" data-act="confirmPick">确认（' + picker.picked.size + '/' + picker.maxPick + '）</button>';
      }
      btns += '<button class="btn small ghost" data-act="cancelPick">取消</button>';
    } else if (picker && picker.canStop) {
      btns += '<button class="btn small primary" data-act="stopPick">' + (picker.stopLabel || '结束移动') + '</button>';
    } else if (picker) {
      btns += '<button class="btn small ghost" data-act="cancelPick">取消</button>';
    }
    let hintText = hint;
    if (picker && picker.multi) {
      hintText += ' · 已选 ' + (picker.picked ? picker.picked.size : 0) + '/' + picker.maxPick;
      if (picker.picked && picker.picked.size) {
        hintText += '：' + Array.from(picker.picked).map(function (id) { const u = E.findUnit(S, id); return u ? u.name : id; }).join('、');
      }
    }
    el.innerHTML = '<div class="hint-text">' + hintText + '</div>' + btns;
  }

  function render() {
    if (!S) return;
    document.body.classList.toggle('busy', !!busy);
    renderHeader();
    renderNodes();
    renderPhasePanel();
    renderRegionCard();
    renderHands();
    renderLog();
    renderHint();
    save();
    maybeScheduleAI();
  }

  /* =========================================================
   *  弹窗
   * ========================================================= */
  function dialog(opts) {
    return new Promise(function (resolve) {
      const root = document.getElementById('modalRoot');
      const buttons = opts.buttons || [{ label: '确定', value: true }];
      const btnHtml = buttons.map(function (b, i) {
        return '<button class="btn ' + (b.cls || '') + '" data-mbtn="' + i + '">' + b.label + '</button>';
      }).join('');
      root.innerHTML = '<div class="overlay"><div class="modal ' + (opts.cls || '') + '" role="dialog">' +
        (opts.title ? '<div class="modal-title">' + opts.title + '</div>' : '') +
        '<div class="modal-body">' + (opts.body || '') + '</div>' +
        '<div class="modal-actions">' + btnHtml + '</div></div></div>';
      $$('[data-mbtn]', root).forEach(function (b) {
        b.addEventListener('click', function () {
          const i = +b.getAttribute('data-mbtn');
          root.innerHTML = '';
          resolve(buttons[i].value);
        });
      });
      const prim = $('.modal-actions .primary', root) || $('.modal-actions .btn', root);
      if (prim) prim.focus();
    });
  }

  function alertDialog(title, bodyHtml) {
    return dialog({ title: title, body: '<p>' + bodyHtml + '</p>', buttons: [{ label: '确定', value: true, cls: 'primary' }] });
  }

  function promptNumber(title, bodyHtml, min, max) {
    return new Promise(function (resolve) {
      const root = document.getElementById('modalRoot');
      root.innerHTML = '<div class="overlay"><div class="modal"><div class="modal-title">' + title + '</div>' +
        '<div class="modal-body">' + bodyHtml +
        '<div class="numrow"><input id="numInput" type="number" min="' + min + '" max="' + max + '" value="' + min + '"></div></div>' +
        '<div class="modal-actions"><button class="btn primary" id="numOk">确定</button><button class="btn ghost" id="numCancel">取消</button></div></div></div>';
      $('#numOk').onclick = function () {
        const v = parseInt($('#numInput').value, 10);
        if (isNaN(v) || v < min || v > max) { return; }
        root.innerHTML = ''; resolve(v);
      };
      $('#numCancel').onclick = function () { root.innerHTML = ''; resolve(null); };
    });
  }

  function checklist(title, bodyHtml, items) {
    // items: [{label, value, checked}]
    return new Promise(function (resolve) {
      const root = document.getElementById('modalRoot');
      const rows = items.map(function (it, i) {
        return '<label class="checkrow"><input type="checkbox" data-ci="' + i + '"' + (it.checked ? ' checked' : '') + '> ' + it.label + '</label>';
      }).join('');
      root.innerHTML = '<div class="overlay"><div class="modal ' + (items.length > 8 ? 'wide' : '') + '"><div class="modal-title">' + title + '</div>' +
        '<div class="modal-body">' + bodyHtml + '<div class="checklist">' + rows + '</div></div>' +
        '<div class="modal-actions"><button class="btn primary" id="ckOk">确定</button><button class="btn ghost" id="ckCancel">取消</button></div></div></div>';
      $('#ckOk').onclick = function () {
        const vals = [];
        $$('[data-ci]', root).forEach(function (cb) {
          if (cb.checked) vals.push(items[+cb.getAttribute('data-ci')].value);
        });
        root.innerHTML = ''; resolve(vals);
      };
      $('#ckCancel').onclick = function () { root.innerHTML = ''; resolve(null); };
    });
  }

  /* =========================================================
   *  选择地块（地图高亮）
   * ========================================================= */
  function pickNode(allowed, hintHtml, opts) {
    return new Promise(function (resolve) {
      picker = { allowed: new Set(allowed), resolve: resolve, canStop: !!(opts && opts.canStop) };
      hint = hintHtml || '请点击地图上的高亮地块';
      render();
    });
  }
  function cancelPicker() {
    if (!picker) return;
    const p = picker; picker = null; hint = '';
    render();
    p.resolve(null);
  }
  function stopPicker() {
    if (!picker) return;
    const p = picker; picker = null; hint = '';
    render();
    p.resolve('__STOP__');
  }

  // 直接在地图上点击棋子选择单位（可单选、多选，或多带 hintBar 动作按钮）
  function pickUnit(unitIds, hintHtml, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      picker = {
        allowed: new Set(),
        allowedUnits: new Set(unitIds),
        resolve: resolve,
        canStop: !!opts.canStop,
        stopLabel: opts.stopLabel || '结束选择',
        extra: opts.extra || [],
        multi: !!opts.multi,
        picked: new Set(),
        maxPick: opts.maxPick || unitIds.length,
        minPick: opts.minPick || 0
      };
      hint = hintHtml || '请点击地图上高亮的己方单位';
      render();
    });
  }
  function confirmPick() {
    if (!picker || !picker.multi || !picker.picked || !picker.picked.size) return;
    if (picker.minPick && picker.picked.size < picker.minPick) return;
    const p = picker; picker = null; hint = '';
    render();
    p.resolve(Array.from(p.picked));
  }
  function choosePickExtra(i) {
    if (!picker || !picker.extra) return;
    const e = picker.extra[i];
    if (!e) return;
    const p = picker; picker = null; hint = '';
    render();
    p.resolve(e.value);
  }

  /* =========================================================
   *  流程工具
   * ========================================================= */
  function withBusy(fn) {
    if (busy) return;
    busy = true;
    render();
    (async function () {
      try { await fn(); }
      catch (err) {
        console.error(err);
        try { await alertDialog('出现了一个问题', '请查看控制台。' + esc(String(err && err.message || err))); } catch (e) { /* ignore */ }
      } finally {
        busy = false;
        picker = null; hint = '';
        render();
      }
    })();
  }


  /* =========================================================
   *  人机对战（AI）支持
   * ========================================================= */
  function maybeScheduleAI() {
    if (!AI_SIDE) return;
    if (aiTimer) return;
    if (busy || picker) return;
    if (S.phase !== 'action' || S.active !== AI_SIDE) return;
    if (document.querySelector('#modalRoot .modal')) return;
    aiTimer = setTimeout(function () {
      aiTimer = null;
      if (busy || picker) return;
      if (S.phase !== 'action' || S.active !== AI_SIDE) return;
      if (document.querySelector('#modalRoot .modal')) return;
      withBusy(async function () { await aiTakeOneAction(); });
    }, 520);
  }

  async function aiTakeOneAction() {
    if (!AI_SIDE || S.phase !== 'action' || S.active !== AI_SIDE) return;
    const AI = window.AnshiAI;
    if (!AI) { await alertDialog('AI 未加载', '页面缺少 js/ai-engine.js。'); return; }
    const side = AI_SIDE;
    const choice = AI.chooseBestPlay(S, side);
    if (!choice) {
      const id = S.hands[side][0];
      if (id === undefined) { S.active = E.other(side); render(); return; }
      E.removeCardFromHand(S, side, id);
      E.discardCard(S, side, id);
      E.log(S, '🤖 ' + sideName(side) + ' 没有可用动作，弃掉「' + (D.STRATEGY[id] ? D.STRATEGY[id].name : id) + '」。', side);
      S.active = E.other(side);
      render(); save();
      return;
    }
    if (choice.mode === 'xuanzongruEarly') {
      let xres = null;
      try { xres = E.applyXuanzongruEarly(S, choice.pay); } catch (err) { console.error(err); }
      if (!xres || !xres.ok) {
        E.log(S, '🤖 ' + sideName(side) + ' AI 的特殊行动未能生效，换手。', side);
        S.active = E.other(side);
        render(); save();
        return;
      }
      E.log(S, '🤖 ' + sideName(side) + ' AI：弃置合计 4 AP 的手牌，提前触发「玄宗入蜀」。', side);
      render(); save();
      if (S.winner) return;
      if (await checkLeaderVictoryFlow()) return;
      await continueAfterCardFlow();
      return;
    }
    let ok = false;
    try {
      if (choice.mode === 'ap') ok = AI.applyApAction(S, side, choice.act);
      else ok = AI.playEventAuto(S, side, choice.cardId);
    } catch (err) { console.error(err); ok = false; }
    const def = D.STRATEGY[choice.cardId];
    if (!ok) {
      E.removeCardFromHand(S, side, choice.cardId);
      E.discardCard(S, side, choice.cardId);
      E.log(S, '🤖 ' + sideName(side) + ' AI 的「' + (def ? def.name : choice.cardId) + '」未能生效，弃牌。', side);
      S.active = E.other(side);
      render(); save();
      return;
    }
    E.removeCardFromHand(S, side, choice.cardId);
    if (choice.mode === 'event' && def.permanentEvent) E.removeCard(S, side, choice.cardId);
    else E.discardCard(S, side, choice.cardId);
    E.log(S, '🤖 ' + sideName(side) + ' AI：' + (choice.mode === 'ap' ? '使用「' + def.name + '」的行动点。' : '打出事件「' + def.name + '」。'), side);
    render(); save();
    if (S.winner) return;
    if (await checkLeaderVictoryFlow()) return;
    await continueAfterCardFlow();
  }

  async function supplyDecision(g, excess) {
    if (AI_SIDE === g.side) {
      const AI = window.AnshiAI;
      const s2 = AI.copyState(S); s2.vp[g.side] -= excess;
      const vPay = AI.evalState(s2, g.side);
      const s3 = AI.copyState(S); E.disband(s3, g.node, g.side, excess);
      const vDis = AI.evalState(s3, g.side);
      return vPay >= vDis ? 'pay' : 'disband';
    }
    return await dialog({
      title: '补给 · ' + nodeName(g.node) + '（' + sideName(g.side) + ' ' + g.total + ' 兵力）',
      body: '<p>同一地块兵力超过 6，超出 <b>' + excess + '</b> 点。</p><p>必须解散超出的兵力，或为每点超出的兵力支付 1 VP。</p>',
      buttons: [
        { label: '支付 ' + excess + ' VP', value: 'pay' },
        { label: '解散 ' + excess + ' 点兵力', value: 'disband' }
      ]
    });
  }

  function resetYearFlags() {
    S.flags.drawMod = { tang: 0, rebel: 0 };
    S.flags.recruitPenalty = 0;
    S.flags.luoyangBonus = false;
    S.battleMods = [];
    S.currentFate = null;
    S.yearEndDone = false;
  }

  function removeTempUnits() {
    let removed = [];
    S.units.forEach(function (u) {
      if (u.alive && u.tempYear != null && u.tempYear <= S.year) {
        u.alive = false; u.node = null; u.troops = 0; u.deathBy = 'temp';
        removed.push(u.name);
      }
    });
    if (removed.length) E.log(S, removed.join('、') + ' 于新年初撤离战场。', 'fate');
    E.recomputeControl(S);
  }

  function placeUnit(defId, node, troops, opts) {
    opts = opts || {};
    const u = E.findUnit(S, defId);
    if (!u) return null;
    u.alive = true; u.node = node; u.troops = (troops != null ? troops : u.max);
    u.deathBy = null; u.disbanded = false;
    if (opts.tempYear != null) u.tempYear = opts.tempYear;
    E.recomputeControl(S);
    return u;
  }

  function removeUnitFromField(u, cause) {
    if (!u) return;
    if (u.node) E.log(S, u.name + ' 从 ' + nodeName(u.node) + ' 离场。');
    u.alive = false; u.troops = 0; u.node = null; u.deathBy = cause || 'fate';
    E.awardKillVP(S, u, cause || 'fate');
    E.recomputeControl(S);
  }

  function bfsNearest(S_, from, predicate) {
    const seen = new Set([from]);
    const q = [{ node: from, d: 0 }];
    while (q.length) {
      const cur = q.shift();
      if (predicate(cur.node)) return cur.node;
      for (const e of D.ADJ[cur.node]) {
        if (!seen.has(e.to)) { seen.add(e.to); q.push({ node: e.to, d: cur.d + 1 }); }
      }
    }
    return null;
  }

  function nearestControlled(from, side) {
    return bfsNearest(S, from, function (n) { return E.controls(S, n) === side; });
  }

  /* =========================================================
   *  战斗展示
   * ========================================================= */
  function rollHtml(r) {
    const dice = r.dice.map(function (d) {
      const hit = d !== 1 && (d + r.mod) >= 5;
      return '<span class="die' + (hit ? ' hit' : '') + '">' + d + '</span>';
    }).join('');
    return '<div class="rollrow"><span class="rname">' + esc(r.name) + '</span>' +
      '<span class="rmod">修 ' + fmtMod(r.mod) + '</span>' +
      '<span class="dice">' + dice + '</span><span class="rhits">' + r.hits + ' 命中</span></div>';
  }

  function battleRollHtml(r) {
    let h = '<div class="battle-report">';
    h += '<div class="bside tang"><h4>唐军 · 命中 ' + r.tangHits + '</h4>' + r.tangRolls.map(rollHtml).join('') +
      '<div class="bsum">基础 ' + r.tangBase + (r.tangMod ? ' + 修正 ' + fmtMod(r.tangMod) : '') + ' = <b>' + r.tangHits + '</b> 命中</div></div>';
    h += '<div class="bside rebel"><h4>叛军 · 命中 ' + r.rebelHits + '</h4>' + r.rebelRolls.map(rollHtml).join('') +
      '<div class="bsum">基础 ' + r.rebelBase + (r.rebelMod ? ' + 修正 ' + fmtMod(r.rebelMod) : '') + ' = <b>' + r.rebelHits + '</b> 命中</div></div>';
    h += '<div class="battle-loss"><div>唐军须损失 <b>' + r.rebelHits + '</b> 兵力；叛军须损失 <b>' + r.tangHits + '</b> 兵力。</div>' +
      '<div class="muted">接下来由双方各自分配损失：兵力最多的单位必须先损失兵力。</div></div></div>';
    return h;
  }

  function battleAfterHtml(node, r) {
    const t = E.sideUnitsAt(S, node, 'tang');
    const rb = E.sideUnitsAt(S, node, 'rebel');
    let h = '<div class="battle-report"><div class="battle-loss">';
    h += '<div>唐军损失 ' + r.rebelHits + ' 兵力 → 余：' + (t.length ? t.map(function (x) { return esc(x.name) + ' ' + x.troops; }).join('、') : '无') + '</div>';
    h += '<div>叛军损失 ' + r.tangHits + ' 兵力 → 余：' + (rb.length ? rb.map(function (x) { return esc(x.name) + ' ' + x.troops; }).join('、') : '无') + '</div>';
    h += '</div></div>';
    return h;
  }

  // 玩家手动分配损失：每次从“兵力最多”的单位中选一个减 1 兵力
  async function allocateLossesFlow(side, pool, total, cause) {
    let remain = total;
    if (remain <= 0) return [];
    if (AI_SIDE === side) {
      const beforeNames = pool.filter(function (u) { return u.alive; }).map(function (u) { return u.name; });
      window.AnshiAI.allocateSmart(S, pool, remain, cause || 'battle', side);
      render();
      const afterNames = {};
      pool.filter(function (u) { return u.alive; }).forEach(function (u) { afterNames[u.name] = 1; });
      return beforeNames.filter(function (n) { return !afterNames[n]; });
    }
    const deaths = [];
    let guard = 0;
    while (remain > 0 && guard++ < 200) {
      const live = pool.filter(function (u) { return u.alive && u.troops > 0; });
      if (!live.length) break;
      let mx = 0;
      live.forEach(function (u) { if (u.troops > mx) mx = u.troops; });
      const top = live.filter(function (u) { return u.troops === mx; });
      let uid;
      if (top.length === 1) {
        uid = top[0].id;
      } else {
        uid = await dialog({
          title: sideName(side) + ' 分配损失 · 还需 ' + remain + ' 点',
          body: '<p class="muted">规则：兵力最多的单位必须先损失兵力。请选择要从哪个单位减少 1 点兵力：</p>',
          buttons: top.map(function (u) {
            return {
              label: esc(u.name) + ' <small>兵 ' + u.troops + '/' + u.max + (u.node ? ' · ' + nodeName(u.node) : '') + '</small>',
              value: u.id
            };
          }),
          cls: 'listmodal'
        });
      }
      const u = E.findUnit(S, uid);
      if (!u || !u.alive) break;
      u.troops -= 1; remain -= 1;
      if (u.troops <= 0) {
        u.troops = 0; u.alive = false; u.node = null;
        u.deathBy = cause || 'battle';
        E.awardKillVP(S, u, u.deathBy);
        deaths.push(u.name);
      }
      E.recomputeControl(S);
      render();
    }
    if (guard >= 200) E.log(S, '损失分配循环次数过多，已停止。', 'battle');
    return deaths;
  }

  async function checkLeaderVictoryFlow() {
    if (S.winner) return true;
    const r = E.checkLeaders(S);
    if (!r) return false;
    await declareWinner(r.winner, r.reason);
    return true;
  }

  async function declareWinner(winner, reason) {
    S.winner = winner;
    S.winReason = reason;
    S.phase = 'over';
    const word = winner === 'tang' ? '唐朝胜利' : winner === 'rebel' ? '叛军胜利' : '平局';
    E.log(S, '游戏结束：' + word + ' —— ' + reason, 'win');
    render(); save();
    await dialog({
      title: '终局 · ' + word,
      body: '<div class="winner-big ' + winner + '">' + word + '</div><p>' + esc(reason) + '</p>' +
        '<p class="muted">唐朝 VP ' + S.vp.tang + ' · 叛军 VP ' + S.vp.rebel + '</p>',
      buttons: [{ label: '查看棋盘', value: true, cls: 'primary' }]
    });
  }

  async function resolveBattleFlow(node) {
    let round = 0;
    while (true) {
      if (S.winner) return;
      round++;
      const r = E.battleRoll(S, node);
      await dialog({
        title: '⚔ 战斗 · ' + nodeName(node) + ' · 第 ' + round + ' 轮',
        body: battleRollHtml(r),
        buttons: [{ label: '分配损失', value: true, cls: 'primary' }],
        cls: 'wide'
      });

      await allocateLossesFlow('tang', E.sideUnitsAt(S, node, 'tang'), r.rebelHits, 'battle');
      await allocateLossesFlow('rebel', E.sideUnitsAt(S, node, 'rebel'), r.tangHits, 'battle');

      await dialog({
        title: '战斗结果 · ' + nodeName(node) + ' · 第 ' + round + ' 轮',
        body: battleAfterHtml(node, r),
        buttons: [{ label: '继续', value: true, cls: 'primary' }],
        cls: 'wide'
      });

      const tu = E.sideUnitsAt(S, node, 'tang');
      const ru = E.sideUnitsAt(S, node, 'rebel');

      if (!tu.length && !ru.length) {
        E.log(S, nodeName(node) + '：双方同归于尽。', 'battle');
        break;
      }
      if (!tu.length) { awardBattleWin('rebel', node); break; }
      if (!ru.length) { awardBattleWin('tang', node); break; }

      if (r.tangHits > r.rebelHits) {
        awardBattleWin('tang', node);
        await retreatFlow(node, 'rebel');
        break;
      } else if (r.rebelHits > r.tangHits) {
        awardBattleWin('rebel', node);
        await retreatFlow(node, 'tang');
        break;
      } else {
        E.log(S, nodeName(node) + '：双方命中相同（' + r.tangHits + '），再战一轮。', 'battle');
        if (round >= 25) { E.log(S, '连续平手次数过多，战斗结束。', 'battle'); break; }
      }
    }
    S.battleMods = S.battleMods.filter(function (m) { return m.node !== node; });
    E.recomputeControl(S);
    render(); save();
    await checkLeaderVictoryFlow();
  }

  function awardBattleWin(winner, node) {
    S.vp[winner] += 1;
    E.log(S, nodeName(node) + '战斗：' + sideName(winner) + '获胜，获得 1 VP。', 'battle');
    render();
  }

  async function retreatFlow(node, side) {
    const us = E.sideUnitsAt(S, node, side);
    if (!us.length) return;
    const targets = E.retreatTargets(S, node, side);
    if (!targets.length) {
      const res = E.retreatUnits(S, node, side, null);
      E.log(S, sideName(side) + '在 ' + nodeName(node) + ' 无路可退，' + (res.destroyed || []).join('、') + ' 被消灭。', 'battle');
      await alertDialog('无路可退', sideName(side) + ' 没有相邻的己方占领地块，剩余单位全部被消灭。');
      render();
      return;
    }
    let dest;
    if (targets.length === 1) dest = targets[0];
    else if (AI_SIDE === side) dest = (window.AnshiAI.chooseRetreat(S, node, side) || targets[0]);
    else {
      dest = await dialog({
        title: sideName(side) + ' 撤退',
        body: '<p>选择相邻的己方占领地块，将剩余单位全部撤往该地：</p>',
        buttons: targets.map(function (t) { return { label: nodeName(t), value: t }; })
      });
      if (!dest) dest = targets[0];
    }
    E.retreatUnits(S, node, side, dest);
    E.log(S, sideName(side) + ' 从 ' + nodeName(node) + ' 撤退至 ' + nodeName(dest) + '。', 'battle');
    render();
  }

  /* =========================================================
   *  战斗阶段
   * ========================================================= */
  async function battlePhaseFlow() {
    S.phase = 'battle';
    render();
    let guard = 0;
    while (!S.winner && guard++ < 80) {
      const nodes = E.contestedNodes(S);
      if (!nodes.length) break;
      let node;
      if (nodes.length === 1) node = nodes[0];
      else if (AI_SIDE === 'rebel') node = nodes[0];
      else {
        node = await dialog({
          title: '战斗阶段 · 由叛军决定结算顺序',
          body: '<p>请选择先结算哪一处对峙：</p>',
          buttons: nodes.map(function (n) { return { label: '⚔ ' + nodeName(n), value: n }; })
        });
        if (!node) node = nodes[0];
      }
      await resolveBattleFlow(node);
      if (S.winner) return;
    }
    if (S.winner) return;
    await supplyPhaseFlow();
  }

  /* =========================================================
   *  补给阶段 & 年终
   * ========================================================= */
  async function supplyPhaseFlow() {
    S.phase = 'supply';
    render();
    const moved = E.supplyReturnFanzhen(S);
    if (moved.length) E.log(S, '补给：' + moved.length + ' 支藩镇返回原驻地。', 'supply');
    E.log(S, '补给：所有在场地藩镇获得 1 兵力。', 'supply');
    render();

    // 只处理进入补给阶段时快照下来的超编组（支付 VP 后该组视为已解决，不再重复触发）
    const groups = E.excessGroups(S);
    for (const g of groups) {
      const excess = g.excess;
      const c = await supplyDecision(g, excess);
      if (c === 'pay') {
        S.vp[g.side] -= excess;
        E.log(S, '补给：' + sideName(g.side) + '为 ' + nodeName(g.node) + ' 超出兵力支付 ' + excess + ' VP。', 'supply');
      } else {
        const res = E.disband(S, g.node, g.side, excess);
        E.log(S, '补给：' + sideName(g.side) + '在 ' + nodeName(g.node) + ' 解散 ' + excess + ' 点兵力。' +
          (res.removed.length ? '（' + res.removed.map(function (x) { return x.name; }).join('、') + ' 离场）' : ''), 'supply');
      }
      render();
    }
    E.log(S, '补给阶段结束。', 'supply');
    await endYearFlow();
  }

  async function endYearFlow() {
    S.phase = 'end';
    // 步骤 5：把所有打出/弃掉的牌洗回各自牌堆
    E.returnDiscards(S);
    E.log(S, '年末：弃牌洗回各自牌堆。', 'year');
    render();
    const lw = E.awardLuoyang(S);
    if (lw) {
      S.vp[lw.side] += lw.amount;
      E.log(S, '年终：' + sideName(lw.side) + '占领洛阳，获得 1 VP。', 'year');
    }
    if (S.flags.luoyangBonus && E.controls(S, 'luoyang') === 'rebel') {
      S.vp.rebel += 3;
      E.log(S, '国号大燕：叛军占领洛阳，获得 3 VP。', 'year');
    }
    render();

    const three = E.checkThreeCities(S);
    if (three) { await declareWinner(three.winner, three.reason); return; }
    const lr = E.checkLeaders(S);
    if (lr) { await declareWinner(lr.winner, lr.reason); return; }
    if (S.year >= D.YEAR_INFO.length) { const r = E.historicalEnding(S); await declareWinner(r.winner, r.reason); return; }

    const yi = D.YEAR_INFO[S.year - 1];
    let summary = '<div class="year-summary">';
    summary += '<p>第 ' + S.year + ' 年（' + yi.era + ' · ' + yi.year + '）结束。</p>';
    if (yi.note) summary += '<p class="muted">史实：' + esc(yi.note) + '</p>';
    summary += '<p>占领洛阳：' + (E.controls(S, 'luoyang') === 'tang' ? '唐朝' : E.controls(S, 'luoyang') === 'rebel' ? '叛军' : '对峙/无主') + '；围城形势：' +
      ['changan', 'luoyang', 'fanyang'].map(function (c) { return nodeName(c) + (E.controls(S, c) === 'tang' ? '(唐)' : E.controls(S, c) === 'rebel' ? '(叛)' : '(争)'); }).join(' · ') + '</p>';
    summary += '<p class="vpline">唐朝 <b>' + S.vp.tang + '</b> VP ｜ 叛军 <b>' + S.vp.rebel + '</b> VP</p>';
    summary += '</div>';
    await dialog({
      title: '第 ' + S.year + ' 年 · 年终结算',
      body: summary,
      buttons: [{ label: '进入第 ' + (S.year + 1) + ' 年', value: true, cls: 'primary' }]
    });
    S.year += 1;
    await beginYearFlow();
  }

  /* =========================================================
   *  新一年：命运卡、抽牌
   * ========================================================= */
  async function beginYearFlow() {
    S.phase = 'fate';
    resetYearFlags();
    removeTempUnits();
    render();
    save();

    // 历史版：按年份结算「编年命运卡」（同一年可有多张，按史实时序）
    let fate = E.drawFate(S);
    let fateCount = 0;
    while (fate) {
      fateCount++;
      E.log(S, '【编年命运】' + fate.name + '：' + fate.text, 'fate');
      S.currentFate = fate.id;
      render(); save();
      await dialog({
        title: '编年命运 · ' + fate.name,
        body: '<div class="fate-text">' + esc(fate.text) + '</div>',
        buttons: [{ label: '执行效果', value: true, cls: 'primary' }]
      });
      await resolveFate(fate);
      if (S.winner) return;
      if (await checkLeaderVictoryFlow()) return;
      fate = E.drawFate(S);
    }
    if (!fateCount) E.log(S, '本年无编年命运卡。', 'fate');

    dealYearCards();
    S.phase = 'action';
    S.active = 'rebel';
    if (!normaliseActive()) { await battlePhaseFlow(); return; }
    render(); save();
  }

  async function resolveFate(fate) {
    switch (fate.id) {
      case 'jingzhong':
        S.flags.drawMod.tang -= 1;
        E.log(S, '本年唐朝少抽一张策略牌。', 'fate');
        break;
      case 'panniunluan':
        S.flags.drawMod.rebel -= 1;
        E.log(S, '本年叛军少抽一张策略牌。', 'fate');
        break;
      case 'xuanzongru': {
        const li = E.findUnit(S, 'lilongji');
        const wasAlive = li.alive;
        if (wasAlive) removeUnitFromField(li, 'fate');
        const lingwuOk = E.controls(S, 'lingwu') === 'tang';
        const liheng = E.findUnit(S, 'liheng');
        if (wasAlive && lingwuOk) {
          S.vp.tang += 1;
          placeUnit('liheng', 'lingwu', 1);
          E.log(S, '玄宗入蜀：李隆基离场，唐朝 +1 VP；李亨（1 兵力）置于灵武。', 'fate');
        } else {
          S.vp.tang -= 3;
          let node = nearestControlled('changan', 'tang');
          if (!node) node = E.controls(S, 'changan') === 'tang' ? 'changan' : 'changan';
          placeUnit('liheng', node, 1);
          E.log(S, '玄宗入蜀：唐廷失去 3 VP；李亨（1 兵力）置于距长安最近的己方地块 ' + nodeName(node) + '。', 'fate');
        }
        S.flags.liheng = true;
        await alertDialog('玄宗入蜀', '李隆基离场，李亨入朝（' + (liheng && liheng.node ? nodeName(liheng.node) : '') + '）。' + (wasAlive && lingwuOk ? '唐朝获得 1 VP。' : '唐朝失去 3 VP。'));
        break;
      }
      case 'shiqin': {
        const a = E.findUnit(S, 'anlushan');
        const wasAlive = a.alive;
        if (wasAlive) removeUnitFromField(a, 'fate');
        const fanyangOk = E.controls(S, 'fanyang') === 'rebel';
        if (wasAlive && fanyangOk) {
          placeUnit('anqingxu', 'fanyang', E.findUnit(S, 'anqingxu').max);
          E.log(S, '弑亲禽兽：安禄山离场，安庆绪（满兵力）置于范阳。', 'fate');
        } else {
          S.vp.rebel -= 3;
          let node = nearestControlled('fanyang', 'rebel') || 'fanyang';
          placeUnit('anqingxu', node, E.findUnit(S, 'anqingxu').max);
          E.log(S, '弑亲禽兽：叛军失去 3 VP；安庆绪（满兵力）置于距范阳最近的己方地块 ' + nodeName(node) + '。', 'fate');
        }
        await alertDialog('弑亲禽兽', '安禄山离场，安庆绪接管叛军。' + (wasAlive && fanyangOk ? '' : '叛军失去 3 VP。'));
        break;
      }
      case 'qiongtu': {
        const a = E.findUnit(S, 'shisiming');
        const wasAlive = a.alive;
        if (wasAlive) removeUnitFromField(a, 'fate');
        const fanyangOk = E.controls(S, 'fanyang') === 'rebel';
        if (wasAlive && fanyangOk) {
          placeUnit('shichaoyi', 'fanyang', E.findUnit(S, 'shichaoyi').max);
          E.log(S, '穷途末路：史思明离场，史朝义（满兵力）置于范阳。', 'fate');
        } else {
          S.vp.rebel -= 2;
          let node = nearestControlled('fanyang', 'rebel') || 'fanyang';
          placeUnit('shichaoyi', node, E.findUnit(S, 'shichaoyi').max);
          E.log(S, '穷途末路：叛军失去 2 VP；史朝义（满兵力）置于距范阳最近的己方地块 ' + nodeName(node) + '。', 'fate');
        }
        await alertDialog('穷途末路', '史思明离场，史朝义接管叛军。' + (wasAlive && fanyangOk ? '' : '叛军失去 2 VP。'));
        break;
      }
      case 'jihuang':
      case 'dizhen':
        S.flags.recruitPenalty += 1;
        E.log(S, '本年双方征兵时行动点减一。', 'fate');
        break;
      case 'maweiyi': {
        const li = E.findUnit(S, 'lilongji');
        if (li.alive && li.node !== 'changan') {
          const id = E.drawCard(S, 'tang');
          if (id) {
            const ap = D.STRATEGY[id].ap;
            E.discardCard(S, 'tang', id);
            S.vp.tang -= ap;
            E.log(S, '马嵬驿：唐朝抽到「' + D.STRATEGY[id].name + '」并弃掉，失去 ' + ap + ' VP。', 'fate');
            await alertDialog('马嵬驿', '唐朝抽到「' + D.STRATEGY[id].name + '」并弃掉，失去 ' + ap + ' VP。');
          }
        }
        break;
      }
      case 'guohaodayan':
        S.flags.luoyangBonus = true;
        E.log(S, '国号大燕：本回合末若叛军占领洛阳，叛军获得 3 VP。', 'fate');
        break;
      case 'yongwangpan': {
        const roll = E.die();
        let msg = '骰子结果：' + roll + '。';
        if (roll >= 4) {
          let node;
          if (AI_SIDE === 'rebel') node = 'dengzhou';
          else node = await dialog({
            title: '永王叛乱 · 叛军选择',
            body: '<p>骰子结果 ' + roll + '（4–6）——叛军可选择永王的落点：</p>',
            buttons: [{ label: '邓州', value: 'dengzhou' }, { label: '徐州', value: 'xuzhou' }]
          });
          placeUnit('yongwang', node, E.findUnit(S, 'yongwang').max);
          msg += ' 永王（满兵力）置于 ' + nodeName(node) + '。';
          E.log(S, '永王叛乱：' + msg, 'fate');
        } else {
          E.log(S, '永王叛乱：骰子结果 ' + roll + '，无事发生。', 'fate');
        }
        await alertDialog('永王叛乱', msg);
        break;
      }
      case 'yangguozhong': {
        const li = E.findUnit(S, 'lilongji');
        if (li.alive) {
          S.flags.drawMod.tang -= 1;
          E.log(S, '杨国忠：李隆基还在场上，本年唐朝少抽一张策略牌。', 'fate');
        } else {
          E.log(S, '杨国忠：李隆基已不在场上，无效果。', 'fate');
        }
        break;
      }
      case 'ersheng': {
        const lj = E.findUnit(S, 'lilongji');
        const lh = E.findUnit(S, 'liheng');
        if (lj.alive) removeUnitFromField(lj, 'fate');
        if (lh.alive) removeUnitFromField(lh, 'fate');
        S.vp.tang -= 1;
        E.log(S, '二圣宾天：玄宗、肃宗先后驾崩，代宗即位；唐朝失去 1VP。', 'fate');
        await alertDialog('二圣宾天', '玄宗、肃宗先后驾崩，代宗（李豫）即位。唐朝失去 1 VP。');
        break;
      }
      case 'tufan': {
        S.vp.tang -= 2;
        E.log(S, '吐蕃入寇：吐蕃攻入长安，唐代宗出奔陕州；唐朝失去 2VP。', 'fate');
        break;
      }
      default:
        break;
    }
    render(); save();
  }

  /* ---------- 特殊行动：提前触发「玄宗入蜀」 ---------- */
  function chooseXuanzongruEarlyPayment() {
    const hand = S.hands.tang;
    return new Promise(function (resolve) {
      const root = document.getElementById('modalRoot');
      const rows = hand.map(function (id, i) {
        const c = D.STRATEGY[id];
        return '<label class="checkrow"><input type="checkbox" data-xrz-card="' + i + '"> ' +
          esc(c.name) + ' <small>行动点 ' + c.ap + '</small></label>';
      }).join('');
      root.innerHTML = '<div class="overlay"><div class="modal xrz-pay-modal" role="dialog">' +
        '<div class="modal-title">弃置手牌 · 提前触发「玄宗入蜀」</div>' +
        '<div class="modal-body"><p class="muted">勾选要弃置的手牌，行动点合计必须恰好为 <b>4</b>；可以同时选择多张。</p>' +
        '<div class="checklist">' + rows + '</div>' +
        '<p class="xrz-total">已选行动点：<b id="xrzPayTotal">0</b> / 4</p>' +
        '<p class="muted">确认后：李隆基离场，李亨（1 兵力）入场；唐朝改为失去 3 VP，然后移除「玄宗入蜀」命运卡，并由对方继续行动。</p></div>' +
        '<div class="modal-actions"><button class="btn primary" id="xrzPayConfirm" disabled>确认弃置（0/4）</button>' +
        '<button class="btn ghost" id="xrzPayCancel">取消</button></div></div></div>';
      const boxes = $$('[data-xrz-card]', root);
      const totalEl = $('#xrzPayTotal', root);
      const okBtn = $('#xrzPayConfirm', root);
      function paymentTotal() {
        let total = 0;
        boxes.forEach(function (cb) {
          if (cb.checked) total += D.STRATEGY[hand[+cb.getAttribute('data-xrz-card')]].ap;
        });
        return total;
      }
      function refresh() {
        const total = paymentTotal();
        totalEl.textContent = String(total);
        okBtn.textContent = '确认弃置（' + total + '/4）';
        okBtn.disabled = total !== 4;
      }
      boxes.forEach(function (cb) { cb.addEventListener('change', refresh); });
      okBtn.addEventListener('click', function () {
        if (paymentTotal() !== 4) return;
        const picked = [];
        boxes.forEach(function (cb) { if (cb.checked) picked.push(+cb.getAttribute('data-xrz-card')); });
        if (!picked.length) return;
        root.innerHTML = '';
        resolve(picked);
      });
      $('#xrzPayCancel', root).addEventListener('click', function () { root.innerHTML = ''; resolve(null); });
    });
  }

  async function xuanzongruEarlyFlow() {
    if (!E.xuanzongruEarlyAvailable(S)) {
      await alertDialog('无法发动', '需要处于唐朝行动阶段、洛阳不是唐朝占领、李隆基在凤翔，且「玄宗入蜀」命运卡尚未结算。');
      return;
    }
    if (!E.xuanzongruEarlyPayments(S).length) {
      await alertDialog('无法发动', '手牌中没有行动点合计恰好为 4 的组合。');
      return;
    }
    const picked = await chooseXuanzongruEarlyPayment();
    if (!picked) return;
    const res = E.applyXuanzongruEarly(S, picked);
    if (!res || !res.ok) {
      await alertDialog('无法发动', esc((res && res.reason) || '结算失败。'));
      return;
    }
    render(); save();
    await alertDialog('玄宗入蜀 · 提前触发',
      '已弃置合计 4 行动点的手牌。李隆基离场，唐朝失去 3 VP；李亨（1 兵力）置于' + esc(nodeName(res.lihengNode)) + '。并移除「玄宗入蜀」命运卡。');
    if (S.winner) return;
    if (await checkLeaderVictoryFlow()) return;
    await continueAfterCardFlow();
  }

  function dealYearCards() {
    const counts = E.yearDrawCounts(S);
    // 第一年叛军必定抽取「清君侧」
    if (S.year === 1 && !S.flags.qingjunce) {
      const idx = S.decks.rebel.draw.indexOf('qingjunce');
      if (idx >= 0) {
        S.decks.rebel.draw.splice(idx, 1);
        S.hands.rebel.push('qingjunce');
        counts.rebel -= 1;
        S.flags.qingjunce = true;
        E.log(S, '叛军第一年必定抽取「清君侧」。', 'year');
      }
    }
    for (let i = 0; i < counts.rebel; i++) {
      const id = E.drawCard(S, 'rebel');
      if (id) S.hands.rebel.push(id);
    }
    for (let i = 0; i < counts.tang; i++) {
      const id = E.drawCard(S, 'tang');
      if (id) S.hands.tang.push(id);
    }
    E.log(S, '抽牌：唐朝 ' + S.hands.tang.length + ' 张，叛军 ' + S.hands.rebel.length + ' 张。', 'year');
    render(); save();
  }

  function normaliseActive() {
    if (S.hands[S.active].length > 0) return true;
    const o = E.other(S.active);
    if (S.hands[o].length > 0) { S.active = o; return true; }
    return false;
  }

  /* =========================================================
   *  出牌
   * ========================================================= */
  function onCardClick(cardId) {
    if (busy || picker || S.phase !== 'action') return;
    const side = S.active;
    if (S.hands[side].indexOf(cardId) < 0) return;
    withBusy(async function () {
      const def = D.STRATEGY[cardId];
      const mode = await dialog({
        title: def.name + ' · ' + sideName(side) + ' · 行动点 ' + def.ap,
        body: '<div class="card-detail ' + side + '">' + esc(def.text) + '</div>',
        buttons: [
          { label: '使用行动点', value: 'ap', cls: 'primary' },
          { label: '作为事件打出', value: 'event' },
          { label: '取消', value: null, cls: 'ghost' }
        ]
      });
      if (!mode) return;
      let ok = false;
      if (mode === 'ap') ok = await doActionPoints(side, def.ap);
      else ok = await playEvent(side, cardId);
      if (!ok) return;
      if (S.winner) return;
      E.removeCardFromHand(S, side, cardId);
      if (mode === 'event' && def.permanentEvent) E.removeCard(S, side, cardId);
      else E.discardCard(S, side, cardId);
      E.log(S, sideName(side) + (mode === 'ap' ? ' 使用「' + def.name + '」的行动点。' : ' 打出事件「' + def.name + '」。'), side);
      render(); save();
      if (!S.winner) { await checkLeaderVictoryFlow(); if (S.winner) return; }
      await continueAfterCardFlow();
    });
  }

  async function continueAfterCardFlow() {
    if (S.winner) return;
    const t = S.hands.tang.length, r = S.hands.rebel.length;
    if (t === 0 && r === 0) { await battlePhaseFlow(); return; }
    S.active = E.other(S.active);
    if (S.hands[S.active].length === 0) S.active = E.other(S.active);
    if (S.hands[S.active].length === 0) { await battlePhaseFlow(); return; }
    render();
  }

  async function doActionPoints(side, ap) {
    const choice = await dialog({
      title: '使用 ' + ap + ' 行动点',
      body: '<p>行动点可用于以下三种行动之一：</p>',
      buttons: [
        { label: '移动', value: 'move', cls: 'primary' },
        { label: '劝说', value: 'persuade' },
        { label: '征兵', value: 'recruit' },
        { label: '取消', value: null, cls: 'ghost' }
      ]
    });
    if (!choice) return false;
    if (choice === 'move') return await doMoveAction(side, ap);
    if (choice === 'persuade') return await doPersuadeFlow(side, ap, {});
    if (choice === 'recruit') {
      const budget = ap - (side === 'rebel' ? 1 : 0) - S.flags.recruitPenalty;
      if (budget <= 0) { await alertDialog('征兵', '本次征兵可用点数不足（叛军行动点 −1，且本年可能受命运卡影响）。'); return false; }
      return await doRecruitFlow(side, budget);
    }
    return false;
  }

  /* ---------- 移动 ---------- */
  async function doMoveAction(side, ap) {
    const mode = await dialog({
      title: '移动（行动点 ' + ap + '）',
      body: '<p class="muted">规则：一个单位移动 ' + ap + ' 个地块，或 ' + ap + ' 个单位各移动 1 个地块到同一地块（可以不使用完行动点）。</p>' +
        '<ul class="rules-small"><li>沿连线移动，实线正常；虚线（不良路况）进入后立刻停止。</li><li>进入有敌方单位的地块立刻停止。</li><li>出发时所在格已有敌方单位的单位不可移动。</li><li>中立藩镇不阻碍移动。</li></ul>',
      buttons: [
        { label: '单个单位移动（最多 ' + ap + ' 格）', value: 'single', cls: 'primary' },
        { label: '最多 ' + ap + ' 个单位各移动 1 格到同一地块', value: 'multi' },
        { label: '取消', value: null, cls: 'ghost' }
      ]
    });
    if (!mode) return false;
    if (mode === 'single') return await moveSingleFlow(side, ap);
    return await moveMultiFlow(side, ap);
  }

  function buildUnitPickButtons(units) {
    return units.map(function (u) {
      return { label: esc(u.name) + ' <small>' + nodeName(u.node) + ' · 兵 ' + u.troops + '/' + u.max + '</small>', value: u.id };
    });
  }

  // —— 一步一步走：点击相邻高亮地块前进 1 格；每步后可「结束移动」提前停下 ——
  async function walkSingleUnitFlow(side, unit, limit) {
    if (!unit || !unit.alive) return false;
    if (E.hasEnemyAt(S, unit.node, side)) return false;
    const start = unit.node;
    const path = [];
    let remaining = limit;
    let stopReason = '';
    while (remaining > 0) {
      const options = D.ADJ[unit.node].map(function (e) { return e.to; });
      if (!options.length) break;
      const moved = path.length > 0;
      const hintHtml = '移动「' + esc(unit.name) + '」：点击相邻高亮地块前进 1 格 · 剩余 ' + remaining + ' 步' +
        (moved ? ' · 可点「结束移动」提前停下' : '');
      const choice = await pickNode(options, hintHtml, { canStop: moved });
      if (choice === null || choice === '__STOP__') break;
      const from = unit.node;
      const edge = D.edgeBetween(from, choice);
      unit.node = choice;
      remaining -= 1;
      path.push(choice);
      E.recomputeControl(S);
      render();
      if (edge && edge.dashed) { stopReason = '（进入虚线后立刻停止）'; break; }
      if (E.hasEnemyAt(S, choice, side)) { stopReason = '（进入有敌方单位的地块，立刻停止）'; break; }
    }
    if (!path.length) return false;
    E.log(S, unit.name + ' 从 ' + nodeName(start) + ' 逐步移动到 ' + nodeName(unit.node) + '（' + path.length + ' 格）' + stopReason + '。', side);
    render();
    return true;
  }

  async function moveSingleFlow(side, limit) {
    const elig = S.units.filter(function (u) {
      if (!u.alive || E.unitOwner(u) !== side) return false;
      if (E.hasEnemyAt(S, u.node, side)) return false;
      return E.reachable(S, u, limit).size > 0;
    });
    if (!elig.length) { await alertDialog('无法移动', '没有可以移动的己方单位。'); return false; }
    let uid;
    if (elig.length === 1) uid = elig[0].id;
    else {
      uid = await pickUnit(elig.map(function (u) { return u.id; }),
        '单个单位移动：点击地图上高亮的己方单位（最多 ' + limit + ' 格）');
      if (!uid) return false;
    }
    const u = E.findUnit(S, uid);
    return await walkSingleUnitFlow(side, u, limit);
  }

  async function moveMultiFlow(side, ap) {
    // 候选目标：至少有一个相邻的、可移动的己方单位
    const targets = new Set();
    S.units.forEach(function (u) {
      if (!u.alive || E.unitOwner(u) !== side) return;
      if (E.hasEnemyAt(S, u.node, side)) return;
      D.ADJ[u.node].forEach(function (e) { targets.add(e.to); });
    });
    // 过滤掉没有任何可移动相邻己方单位的目标（上面其实已保证）
    if (!targets.size) { await alertDialog('无法移动', '没有可以移动的己方单位。'); return false; }
    const dest = await pickNode(targets, '选择多个单位共同移动到的高亮地块（每个单位各走 1 格，最多 ' + ap + ' 个）');
    if (!dest) return false;
    const elig = S.units.filter(function (u) {
      if (!u.alive || E.unitOwner(u) !== side) return false;
      if (u.node === dest) return false;
      if (E.hasEnemyAt(S, u.node, side)) return false;
      return D.ADJ[u.node].some(function (e) { return e.to === dest; });
    });
    if (!elig.length) { await alertDialog('无法移动', '没有可移动到该地块的己方单位。'); return false; }
    let picked;
    if (elig.length <= ap) {
      picked = elig.map(function (u) { return u.id; });
    } else {
      picked = await pickUnit(elig.map(function (u) { return u.id; }),
        '多个单位移动：点击地图上高亮的己方单位，选择要一起移动到 ' + nodeName(dest) + ' 的单位（最多 ' + ap + ' 个）',
        { multi: true, maxPick: ap });
      if (picked === null) return false;
    }
    if (!picked || !picked.length) { await alertDialog('未选择单位', '请至少选择一个单位。'); return false; }
    if (picked.length > ap) { await alertDialog('单位过多', '最多只能选择 ' + ap + ' 个单位。'); return false; }
    const names = [];
    picked.forEach(function (id) {
      const u = E.findUnit(S, id);
      names.push(u.name + '（' + nodeName(u.node) + '）');
      u.node = dest;
    });
    E.recomputeControl(S);
    E.log(S, sideName(side) + ' 的 ' + picked.length + ' 个单位各移动 1 格进入 ' + nodeName(dest) + '：' + names.join('、') + '。', side);
    render();
    return true;
  }

  /* ---------- 劝说 ---------- */
  function persuadeInfo(u, side, n) {
    const th = side === 'tang' ? n + u.loyalty : n - u.loyalty;
    return { threshold: th };
  }

  function persuadeCandidates(side, opts) {
    return S.units.filter(function (u) {
      if (u.type !== 'fanzhen' || !u.alive) return false;
      if (E.unitOwner(u) === side) return false;
      if (opts.filter === 'hebei' && !u.hebei) return false;
      return true;
    });
  }

  async function doPersuadeFlow(side, n, opts) {
    opts = opts || {};
    const cands = persuadeCandidates(side, opts);
    if (!cands.length) { await alertDialog('没有可劝说的藩镇', '没有符合条件、尚未加入己方阵营的藩镇。'); return false; }
    const hintHtml = '<b>劝说</b>：行动点 ' + n + ' · 点击地图上高亮的一个藩镇棋子 · 掷骰 ≤ ' + n +
      (side === 'tang' ? ' + 忠诚' : ' − 忠诚') + ' 成功（1 必成功，6 必失败）' +
      (opts.filter === 'hebei' ? ' · 只能选河北藩镇' : '');
    const uid = await pickUnit(cands.map(function (u) { return u.id; }), hintHtml);
    if (!uid) return false;
    const u = E.findUnit(S, uid);
    const th = side === 'tang' ? n + u.loyalty : n - u.loyalty;
    const res = E.persuade(S, side, n, u);
    render();
    let body = '<div class="persuade-result">' +
      '<div class="die-big ' + (res.success ? 'ok' : 'fail') + '">' + res.roll + '</div>' +
      '<div><p>' + esc(u.name) + ' · 忠诚 ' + fmtMod(u.loyalty) + ' · 行动点 ' + n + '</p>' +
      '<p>成功条件：掷骰 ≤ ' + th + '（1 必成功，6 必失败）</p>' +
      '<p class="' + (res.success ? 'ok-text' : 'fail-text') + '">' + (res.success ? '劝说成功！' : '劝说失败。') + '</p></div></div>';
    E.log(S, sideName(side) + ' 劝说 ' + u.name + '：掷出 ' + res.roll + '，' + (res.success ? '成功，状态变为 ' + alignName(u.align) : '失败') + '。', side);
    await dialog({ title: '劝说结果', body: body, buttons: [{ label: '确定', value: true, cls: 'primary' }] });

    if (res.success && opts.directOffer) {
      const yes = await dialog({
        title: '是否立即将其拉入己方阵营？',
        body: '<p>' + esc(u.name) + ' 当前状态：' + alignName(u.align) + '。是否用特殊效果立刻将其变为「加入' + (side === 'tang' ? '唐朝' : '叛军') + '」？</p>',
        buttons: [{ label: '立刻加入己方阵营', value: true, cls: 'primary' }, { label: '不，保持一步', value: false }]
      });
      if (yes) {
        u.align = side === 'tang' ? 1 : -1;
        E.recomputeControl(S);
        E.log(S, u.name + ' 立刻加入' + sideName(side) + '阵营。', side);
      }
    }
    render();
    return true;
  }

  async function doPersuadeTimes(side, n, times, opts) {
    let any = false;
    for (let i = 0; i < times; i++) {
      const cands = persuadeCandidates(side, opts || {});
      if (!cands.length) break;
      const ok = await doPersuadeFlow(side, n, opts || {});
      if (!ok) break;
      any = true;
    }
    return any;
  }

  /* ---------- 征兵 ---------- */
  function controlledNodes(side) {
    return D.NODES.filter(function (n) { return E.controls(S, n.id) === side; }).map(function (n) { return n.id; });
  }

  function getRebuildOptions(side) {
    const opts = [];
    S.units.forEach(function (u) {
      if (u.alive) return;
      let owner = u.type === 'fanzhen' ? (u.align === 1 ? 'tang' : u.align === -1 ? 'rebel' : null) : u.type;
      if (owner !== side) return;
      let nodes = [];
      if (u.deathBy === 'disband') nodes = controlledNodes(side).slice();
      else if (u.rebuild === 'any') nodes = controlledNodes(side).slice();
      else if (u.rebuild) { if (E.controls(S, u.rebuild) === side) nodes = [u.rebuild]; }
      if (!nodes.length) return;
      nodes.forEach(function (nid) { opts.push({ unit: u, node: nid }); });
    });
    return opts;
  }

  async function rebuildViaMap(side, rebuilds) {
    if (!rebuilds.length) return false;
    const nodes = [];
    rebuilds.forEach(function (rb) { if (nodes.indexOf(rb.node) < 0) nodes.push(rb.node); });
    const nid = await pickNode(nodes, '重建阵亡单位：点击地图上高亮的地块选择重建位置');
    if (!nid) return false;
    const at = rebuilds.filter(function (rb) { return rb.node === nid; });
    if (!at.length) return false;
    let opt = at[0];
    if (at.length > 1) {
      const choices = at.map(function (rb, i) {
        return { label: '重建 ' + esc(rb.unit.name) + ' <small>→ ' + nodeName(nid) + '（兵 1）</small>', value: i };
      }).concat([{ label: '取消', value: null, cls: 'ghost' }]);
      const idx = await dialog({ title: '重建 · 选择单位', body: '<p class="muted">在 ' + nodeName(nid) + ' 要重建哪个阵亡单位？</p>', buttons: choices, cls: 'listmodal' });
      if (idx === null || idx === undefined) return false;
      opt = at[idx];
    }
    const u = opt.unit;
    if (!u || u.alive) return false;
    u.alive = true; u.node = nid; u.troops = 1; u.deathBy = null; u.disbanded = false;
    E.recomputeControl(S);
    E.log(S, sideName(side) + ' 在 ' + nodeName(nid) + ' 重建 ' + u.name + '（1 兵力）。', side);
    render();
    return true;
  }

  async function doRecruitFlow(side, budget) {
    let left = budget;
    let usedAny = false;
    while (left > 0) {
      const adds = S.units.filter(function (u) {
        return u.alive && E.unitOwner(u) === side && u.troops < u.max;
      });
      const rebuilds = getRebuildOptions(side);
      if (!adds.length && !rebuilds.length) {
        if (!usedAny) await alertDialog('无法征兵', '没有可以增援或重建的己方单位。');
        break;
      }
      const hintText = (adds.length
        ? '<b>征兵</b>：剩余 ' + left + ' 点 · 点击地图上高亮的己方单位增援'
        : '<b>征兵</b>：剩余 ' + left + ' 点 · 当前没有可增援的己方单位') +
        (side === 'rebel' ? '（叛军征兵已按规则 −1）' : '') +
        (rebuilds.length ? ' · 也可重建阵亡单位' : '');
      const c = await pickUnit(adds.map(function (u) { return u.id; }), hintText,
        { canStop: true, stopLabel: '完成征兵',
          extra: rebuilds.length ? [{ label: '重建阵亡单位（' + rebuilds.length + '）', value: '__REBUILD__' }] : [] });
      if (c === null || c === '__STOP__') break;
      if (c === '__REBUILD__') {
        const ok = await rebuildViaMap(side, rebuilds);
        if (ok) { left -= 1; usedAny = true; }
        continue;
      }
      const u = E.findUnit(S, c);
      if (!u || !u.alive || u.troops >= u.max) continue;
      const maxAdd = Math.min(left, u.max - u.troops);
      const amt = await promptNumber('增援 ' + u.name, '<p>可增加 1 – ' + maxAdd + ' 点兵力（剩余 ' + left + ' 点）。</p>', 1, maxAdd);
      if (amt == null) continue;
      u.troops += amt; left -= amt; usedAny = true;
      E.log(S, sideName(side) + ' 为 ' + u.name + ' 补充 ' + amt + ' 点兵力。', side);
      render();
    }
    return usedAny;
  }

  /* ---------- 强力移动（强行军 / 强袭 / 清君侧） ---------- */
  async function chooseModifiableGroupOrigin(side) {
    const nodes = Array.from(new Set(S.units.filter(function (u) {
      return u.alive && E.unitOwner(u) === side && !E.hasEnemyAt(S, u.node, side);
    }).map(function (u) { return u.node; }))).filter(function (nid) {
      return E.reachable(S, E.sideUnitsAt(S, nid, side)[0], 3).size > 0;
    });
    return nodes;
  }

  // 同一地块的己方单位一起一步一步走（强行军 / 强袭）
  async function walkGroupStepwise(side, group, limit) {
    if (!group.length) return false;
    const start = group[0].node;
    if (E.hasEnemyAt(S, start, side)) return false;
    const path = [];
    let remaining = limit;
    let stopReason = '';
    const groupNames = group.map(function (u) { return u.name; }).join('、');
    while (remaining > 0) {
      const cur = group[0].node;
      const options = D.ADJ[cur].map(function (e) { return e.to; });
      if (!options.length) break;
      const moved = path.length > 0;
      const hintHtml = '移动「' + esc(groupNames) + '」：点击相邻高亮地块整体前进 1 格 · 剩余 ' + remaining + ' 步' +
        (moved ? ' · 可点「结束移动」提前停下' : '');
      const choice = await pickNode(options, hintHtml, { canStop: moved });
      if (choice === null || choice === '__STOP__') break;
      const edge = D.edgeBetween(cur, choice);
      E.moveGroup(S, group, choice);
      remaining -= 1;
      path.push(choice);
      render();
      if (edge && edge.dashed) { stopReason = '（进入虚线后立刻停止）'; break; }
      if (E.hasEnemyAt(S, choice, side)) { stopReason = '（进入有敌方单位的地块，立刻停止）'; break; }
    }
    if (!path.length) return false;
    E.log(S, sideName(side) + ' 的 ' + groupNames + ' 从 ' + nodeName(start) + ' 一起逐步移动到 ' + nodeName(group[0].node) + '（' + path.length + ' 格）' + stopReason + '。', side);
    render();
    return true;
  }

  async function doSpecialMoveFlow(side) {
    const choice = await dialog({
      title: '强行军 / 强袭',
      body: '<p class="muted">选择移动方式：</p>',
      buttons: [
        { label: '同一地块的全部己方单位一起移动 3 个地块', value: 'group', cls: 'primary' },
        { label: '一个己方单位移动 5 个地块', value: 'single' },
        { label: '取消', value: null, cls: 'ghost' }
      ]
    });
    if (!choice) return false;
    if (choice === 'group') {
      const origins = await chooseModifiableGroupOrigin(side);
      if (!origins.length) { await alertDialog('无法移动', '没有可整体移动的己方单位。'); return false; }
      const unitIds = [];
      S.units.forEach(function (u) {
        if (u.alive && E.unitOwner(u) === side && origins.indexOf(u.node) >= 0) unitIds.push(u.id);
      });
      const uid = await pickUnit(unitIds, '强行军 / 强袭：点击地图上高亮的己方单位，其所在地块的全部己方单位一起前进 3 格');
      if (!uid) return false;
      const origin = E.findUnit(S, uid).node;
      const group = E.sideUnitsAt(S, origin, side);
      return await walkGroupStepwise(side, group, 3);
    } else {
      return await moveSingleFlow(side, 5);
    }
  }

  async function eventQingjunce() {
    const an = E.findUnit(S, 'anlushan');
    if (!an.alive) { await alertDialog('无法打出「清君侧」', '安禄山已不在场上。'); return false; }
    const origin = an.node;
    if (E.hasEnemyAt(S, origin, 'rebel')) { await alertDialog('无法打出「清君侧」', '安禄山所在格有唐军，无法移动。'); return false; }
    let group = S.units.filter(function (u) { return u.alive && E.unitOwner(u) === 'rebel' && u.node === origin; });
    const groupIds = new Set(group.map(function (u) { return u.id; }));
    const joined = [];
    const path = [];
    let remaining = 4;
    let stopReason = '';
    while (remaining > 0) {
      const options = D.ADJ[an.node].map(function (e) { return e.to; });
      if (!options.length) break;
      const moved = path.length > 0;
      const hintHtml = '清君侧：点击相邻高亮地块，安禄山等叛军前进 1 格 · 剩余 ' + remaining + ' 步' +
        (moved ? ' · 可点「结束移动」提前停下' : '');
      const choice = await pickNode(options, hintHtml, { canStop: moved });
      if (choice === null || choice === '__STOP__') break;
      const edge = D.edgeBetween(an.node, choice);
      group.forEach(function (u) { u.node = choice; });
      remaining -= 1;
      path.push(choice);
      E.recomputeControl(S);
      // 所经地块的藩镇加入叛军，随后一起移动
      const fz = S.units.filter(function (u) {
        return u.alive && u.type === 'fanzhen' && u.node === choice && u.align !== -1;
      });
      fz.forEach(function (u) { u.align = -1; joined.push(u.name); });
      const fzHere = S.units.filter(function (u) { return u.alive && u.type === 'fanzhen' && u.node === choice; });
      fzHere.forEach(function (u) { groupIds.add(u.id); });
      if (fz.length) E.recomputeControl(S);
      group = S.units.filter(function (u) { return groupIds.has(u.id) && u.alive; });
      render();
      if (edge && edge.dashed) { stopReason = '（进入虚线后立刻停止）'; break; }
      if (E.hasEnemyAt(S, choice, 'rebel')) { stopReason = '（进入有敌方单位的地块，立刻停止）'; break; }
    }
    if (!path.length) return false;
    E.log(S, '清君侧：安禄山等叛军从 ' + nodeName(origin) + ' 逐步移动 ' + path.length + ' 格至 ' + nodeName(an.node) + stopReason + '。' +
      (joined.length ? '沿途藩镇加入叛军：' + joined.join('、') + '。' : ''), 'rebel');
    render();
    return true;
  }

  /* =========================================================
   *  事件牌
   * ========================================================= */
  async function eventBattleMod(side, affectSide, value, label) {
    const nodes = E.contestedNodes(S);
    if (!nodes.length) { await alertDialog('无法指定战斗', '当前没有对峙中的地块可供「' + label + '」指定。'); return false; }
    const node = await pickNode(nodes, '「' + label + '」：选择要指定的战斗地块（当前对峙中的地块）');
    if (!node) return false;
    S.battleMods.push({ node: node, side: affectSide, value: value, label: label });
    E.log(S, sideName(side) + ' 对 ' + nodeName(node) + ' 的战斗使用「' + label + '」：' + sideName(affectSide) + ' 命中 ' + fmtMod(value) + '。', side);
    render();
    return true;
  }

  async function eventImmediateBattle(side, label) {
    const nodes = E.contestedNodes(S);
    if (!nodes.length) { await alertDialog('无法结算战斗', '当前没有对峙中的地块。'); return false; }
    let node;
    if (nodes.length === 1) node = nodes[0];
    else {
      node = await dialog({
        title: label + ' · 选择战斗地块',
        body: '<p>立刻结算一处对峙地块的战斗：</p>',
        buttons: nodes.map(function (n) { return { label: '⚔ ' + nodeName(n), value: n }; })
      });
      if (!node) return false;
    }
    await resolveBattleFlow(node);
    return true;
  }

  // 集结：选择两个己方藩镇，再逐个选择己方占领地块作为目的地
  async function eventJijie(side) {
    const ownFz = S.units.filter(function (u) {
      return u.alive && u.type === 'fanzhen' && E.unitOwner(u) === side;
    });
    if (ownFz.length < 2) {
      await alertDialog('无法打出「集结」', '需要至少两个己方藩镇才能打出「集结」。');
      return false;
    }
    const picked = await pickUnit(ownFz.map(function (u) { return u.id; }),
      '<b>集结</b>：点击地图上高亮的己方藩镇，选择 2 个要移动的藩镇',
      { multi: true, maxPick: 2, minPick: 2 });
    if (!picked) return false;
    const destNodes = controlledNodes(side).slice();
    if (!destNodes.length) {
      await alertDialog('无法打出「集结」', '目前没有己方占领地块可以作为移动目标。');
      return false;
    }
    const moves = [];
    for (let i = 0; i < picked.length; i++) {
      const u = E.findUnit(S, picked[i]);
      const dest = await pickNode(destNodes,
        '<b>集结</b>：为「' + esc(u.name) + '」选择目标地块（任意己方占领地块，可为同一地块）');
      if (!dest) return false;
      moves.push([u, dest]);
    }
    moves.forEach(function (m) { m[0].node = m[1]; });
    E.recomputeControl(S);
    E.log(S, sideName(side) + ' 发动「集结」：' + moves.map(function (m) {
      return m[0].name + ' → ' + nodeName(m[1]);
    }).join('、') + '。', side);
    render();
    return true;
  }

  async function playEvent(side, cardId) {
    const before = JSON.stringify({}, null, 0);
    switch (cardId) {
      case 'shoujian':
        return await eventBattleMod(side, 'rebel', -2, '坚守');
      case 'zhangxun':
        return await eventBattleMod(side, 'rebel', -3, '张巡');
      case 'menggong':
        return await eventBattleMod(side, 'rebel', 2, '猛攻');
      case 'yaoyi':
        return await doRecruitFlow('tang', 3);
      case 'qiangxingjun':
      case 'qiangxi':
        return await doSpecialMoveFlow(side);
      case 'qixi':
        return await eventImmediateBattle(side, '奇袭');
      case 'zhongchen':
        return await doPersuadeFlow('tang', 3, {});
      case 'yuzhi':
        return await doPersuadeTimes('tang', 2, 2, {});
      case 'gaoguan':
        return await doPersuadeFlow('tang', 4, { directOffer: true });
      case 'chetui':
        return await eventChetui();
      case 'jijie':
      case 'jijie_rebel':
        return await eventJijie(side);
      case 'huijun':
        return await eventForeign('tang', 'huijun', 3, ['changan', 'shanyu'], '回纥军');
      case 'guoziyi':
        return await eventGuoziyi();
      case 'yanzhenqing': {
        const a = await doPersuadeTimes('tang', 2, 2, { filter: 'hebei' });
        const nodes = S.units.filter(function (u) { return u.alive && E.unitOwner(u) === 'tang'; });
        // 先进行移动（即使之前劝说取消也尝试）
        const b = await doMoveAction('tang', 2);
        return a || b || true;
      }
      case 'huainan': {
        const id = E.drawCard(S, 'tang');
        if (id) {
          S.hands.tang.push(id);
          E.log(S, '淮南赋税：唐朝抽到「' + D.STRATEGY[id].name + '」，将其作为 2 行动点使用。', 'tang');
          render();
          await doActionPoints('tang', 2);
          E.removeCardFromHand(S, 'tang', id);
          E.discardCard(S, 'tang', id);
        } else {
          await alertDialog('淮南赋税', '牌堆已空，无法抽牌。');
        }
        return true;
      }
      case 'lijian': {
        const hand = S.hands.rebel;
        if (!hand.length) { E.log(S, '离间：叛军没有手牌，无效果。', 'tang'); return true; }
        const i = Math.floor(E.RNG.rnd() * hand.length);
        const id = hand.splice(i, 1)[0];
        E.discardCard(S, 'rebel', id);
        E.log(S, '离间：弃掉叛军一张手牌「' + D.STRATEGY[id].name + '」。', 'tang');
        await alertDialog('离间', '随机弃掉叛军手牌「' + D.STRATEGY[id].name + '」。');
        render();
        return true;
      }
      case 'qingjunce':
        return await eventQingjunce();
      case 'hebeirenshi':
        return await doPersuadeTimes('rebel', 3, 3, { filter: 'hebei' });
      case 'tupo': {
        const a = await eventImmediateBattle(side, '突破');
        if (!a) return false;
        if (S.winner) return true;
        await doMoveAction('rebel', 2);
        return true;
      }
      case 'lueduo': {
        if (E.controls(S, 'luoyang') === 'rebel') {
          S.vp.rebel += 3;
          E.log(S, '掠夺：叛军控制洛阳，获得 3 VP。', 'rebel');
          await alertDialog('掠夺', '叛军控制洛阳，获得 3 VP。');
        } else {
          E.log(S, '掠夺：叛军未控制洛阳，无效果。', 'rebel');
        }
        render();
        return true;
      }
      case 'beizhen':
        return await doRecruitFlow('rebel', 4);
      case 'weixia': {
        const targets = S.units.filter(function (u) { return u.alive && E.unitOwner(u) === 'tang'; });
        if (!targets.length) { E.log(S, '威吓：唐朝没有单位可损失。', 'rebel'); return true; }
        const deaths = await allocateLossesFlow('tang', targets, 3, 'battle');
        let msg = '唐朝立刻失去 3 点兵力（由唐朝玩家分配损失）。';
        if (deaths.length) msg += ' 阵亡：' + deaths.join('、') + '。';
        E.log(S, '威吓：' + msg, 'rebel');
        await alertDialog('威吓', msg);
        render();
        return true;
      }
      case 'weibi':
        return await doPersuadeFlow('rebel', 3, { directOffer: true });
      case 'hunluan':
        E.log(S, '混乱：无效果（打出后移出游戏）。', 'rebel');
        return true;
      case 'tieji': {
        const a = await doMoveAction('rebel', 2);
        if (!a) return false;
        const nodes = E.contestedNodes(S);
        if (nodes.length) await eventImmediateBattle('rebel', '铁骑');
        return true;
      }
      case 'yexin':
        E.log(S, '野心：无效果。', 'rebel');
        return true;
      default:
        await alertDialog('未实现的事件', '事件「' + cardId + '」尚未实现。');
        return false;
    }
  }

  async function eventChetui() {
    const nodes = E.contestedNodes(S).filter(function (nid) {
      return E.sideUnitsAt(S, nid, 'tang').length > 0 && E.retreatTargets(S, nid, 'tang').length > 0;
    });
    if (!nodes.length) { await alertDialog('无法打出「撤退」', '没有满足条件的对峙地块（需要有己方单位及相邻的己方占领地块）。'); return false; }
    const node = await pickNode(nodes, '「撤退」：选择要撤退的对峙地块');
    if (!node) return false;
    const targets = E.retreatTargets(S, node, 'tang');
    let dest;
    if (targets.length === 1) dest = targets[0];
    else dest = await dialog({
      title: '撤退至',
      body: '<p>选择相邻的己方占领地块：</p>',
      buttons: targets.map(function (t) { return { label: nodeName(t), value: t }; })
    });
    if (!dest) return false;
    const us = E.sideUnitsAt(S, node, 'tang');
    us.forEach(function (u) { u.node = dest; });
    E.recomputeControl(S);
    E.log(S, '撤退：唐朝单位从 ' + nodeName(node) + ' 撤至 ' + nodeName(dest) + '。', 'tang');
    render();
    return true;
  }

  async function eventForeign(side, unitId, vpCost, nodes, label) {
    S.vp[side] -= vpCost;
    const u = E.findUnit(S, unitId);
    let node;
    if (nodes.length === 1) node = nodes[0];
    else {
      node = await dialog({
        title: label + ' · 选择放置地点',
        body: '<p>失去 ' + vpCost + ' VP，将' + label + '（满兵力，' + u.max + '）放置在：</p>',
        buttons: nodes.map(function (n) { return { label: nodeName(n), value: n }; })
      });
      if (!node) node = nodes[0];
    }
    placeUnit(unitId, node, u.max, { tempYear: S.year + 1 });
    E.log(S, label + '：唐朝失去 ' + vpCost + ' VP，' + label + '（满兵力）置于 ' + nodeName(node) + '，下一年开始时移除。', 'tang');
    render();
    return true;
  }

  async function eventGuoziyi() {
    const okNodes = ['lingwu', 'jiuyuan'].filter(function (n) { return E.controls(S, n) === 'tang'; });
    if (!okNodes.length) { await alertDialog('无法打出「郭子仪」', '灵武与九原都不是己方（唐朝）占领的地块。'); return false; }
    let node;
    if (okNodes.length === 1) node = okNodes[0];
    else node = await dialog({
      title: '郭子仪 · 选择放置地点',
      body: '<p>将郭子仪（满兵力）放置于己方控制的：</p>',
      buttons: okNodes.map(function (n) { return { label: nodeName(n), value: n }; })
    });
    if (!node) return false;
    const u = E.findUnit(S, 'guoziyi');
    placeUnit('guoziyi', node, u.max);
    E.log(S, '郭子仪：唐朝将郭子仪（满兵力）置于 ' + nodeName(node) + '。', 'tang');
    render();
    return true;
  }

  /* =========================================================
   *  规则 / 新游戏
   * ========================================================= */
  const RULES_HTML = '<div class="rules">' +
    '<h4>安史之乱 · 双人卡驱版图对战</h4>' +
    '<p>【历史版】游戏共 9 回合，每回合对应历史上的一年（755–763，至广德元年安史之乱平息）。双方分别扮演<b>唐朝</b>与<b>叛军</b>（叛军恒为先手）。</p>' +
    '<h4>回合流程</h4><ol>' +
    '<li><b>编年命运</b>：按年份结算历史事件卡（如 756 年「玄宗入蜀」、757 年「弑亲禽兽」、761 年「穷途末路」、763 年「吐蕃入寇」），不再全年随机；同年多张按史实顺序结算。</li>' +
    '<li><b>策略牌</b>：双方各抽策略牌（正常 4 张；占领洛阳的玩家 +1；唐朝在李亨即位后 +1）。双方轮流打出一张策略牌或跳过，直到双方都没有策略牌。</li>' +
    '<li><b>战斗</b>：同一地块上的双方单位进行战斗（多场战斗由叛军决定顺序）。</li>' +
    '<li><b>补给</b>：所有藩镇回到原位置并各得 1 兵力；同一地块某方兵力超过 6 时，必须解散或每点支付 1 VP。</li>' +
    '<li>所有打出的牌洗回各自牌堆（作为事件打出且标注的牌永久移出游戏）。</li>' +
    '<li>检查胜利条件，进入下一年。</li></ol>' +
    '<h4>特殊行动 · 玄宗入蜀</h4><p>当<b>洛阳不是唐朝占领</b>且<b>李隆基在凤翔</b>时，唐朝玩家可在行动阶段弃置行动点合计<b>恰好为 4</b>的手牌（可多张），提前触发「玄宗入蜀」：李隆基离场，李亨按原效果入场；唐朝<b>改为失去 3 VP</b>（不获得 1 VP），然后移除「玄宗入蜀」命运卡。此行动取代本回合出牌。</p>' +
    '<h4>单位</h4><p>单位有<b>兵力上限</b>与<b>战斗修正</b>；藩镇另有<b>忠诚度</b>（唐劝说 +忠诚，叛军劝说 −忠诚），有些是河北藩镇。特别的将领单位还有 VP 值：<b>安禄山 3VP、史思明 2VP</b> —— 他们被消灭（战斗、撤退无路可退、事件或命运卡移除）时，对手获得相应 VP；因「解散」离场不算战斗消灭，不给 VP。地图上每个单位是一枚独立棋子：唐军=圆形，叛军=方形，藩镇=六边形。</p>' +
    '<h4>策略牌</h4><p>打出时可选择：<b>结算事件</b>，或把行动点用于三选一：</p><ul>' +
    '<li><b>移动</b>：一个单位移动 n 个地块，或 n 个单位各移动 1 个地块到同一地块；虚线进入后立刻停止；进入敌方单位所在格立刻停止；出发时格内有敌人的单位不可移动。电子版按<b>一步一步</b>移动：每步点击相邻高亮地块前进 1 格，可点「结束移动」提前停下。</li>' +
    '<li><b>劝说</b>：掷 1d6 ≤ n ± 忠诚度 则成功（1 必成功，6 必失败）；成功使藩镇状态向己方移动一格。</li>' +
    '<li><b>征兵</b>：增加总数为 n 的兵力至己方单位（叛军为 n−1）或重建被消灭的单位。</li></ul>' +
    '<h4>地块状态</h4><p>唐占领 / 叛军占领 / 对峙。有己方单位而无敌方单位，或无单位但最近由己方经过，即为己方占领；双方都有单位则对峙。中立藩镇不影响地块状态、不阻碍移动。</p>' +
    '<h4>战斗</h4><p>每个单位用<b>当前兵力</b>数量的 d6 掷骰：骰值 + 战斗修正 ≥ 5 记一次命中（掷出 1 必定失败）。双方损失 = 对方命中数的兵力，兵力最多的单位必须先损失。损失结算后命中多者胜，败方撤退到相邻己方占领地块，无路可退则全灭；命中相同则再战一轮。胜方得 1 VP。</p>' +
    '<h4>胜利</h4><ul>' +
    '<li>一年结束时，同时占领长安、洛阳、范阳的一方立即获胜（保留原版的假想结局）。</li>' +
    '<li><b>历史版 · 唐朝平定</b>：史朝义败亡（已出场并离场），且唐朝控制长安与洛阳 → 唐朝胜。</li>' +
    '<li><b>历史版 · 广德结局</b>：广德元年（763）结束时，唐朝控制长安、洛阳 → 唐朝胜；叛军仍控制长安或洛阳 → 叛军胜；否则比较 VP。</li>' +
    '<li>每年结束占领洛阳 +1 VP；事件与命运卡也会影响 VP。</li>' +
    '<li>原版的「李隆基、李亨都不在场上→叛军胜；安禄山、史思明、安庆绪、史朝义都不在场上→唐朝胜」不再适用于历史版——玄、肃二宗 762 年去世后唐朝由代宗继位，763 年才平定叛乱。</li></ul>' +
    '<p class="muted">电子版说明：战斗损失由双方玩家手动分配（必须从兵力最多的单位中先扣）；「指定一场战斗」的战斗修正会标记到当前对峙地块并在该地块战斗中生效；「立刻结算战斗」等即按字面立即执行；手牌在当年须打完（无牌自动跳过）；开局时所有藩镇均为中立；选择移动单位、征兵对象或劝说目标时，直接点击地图上金色高亮的棋子/藩镇（不再弹出列表）。</p>' +
    '</div>';

  function showRules() {
    dialog({ title: '规则速览', body: RULES_HTML, buttons: [{ label: '知道了', value: true, cls: 'primary' }], cls: 'wide rulesmodal' });
  }

  function newGameConfirmed() {
    if (REMOTE_SIDE) { alertDialog('远程联机', '远程对局不能在本页重开。请返回联机大厅，创建或加入新房间。'); return; }
    dialog({ title: '新游戏', body: '<p>开始一局全新的对局？当前进度将被覆盖。</p>', buttons: [{ label: '开始新游戏', value: true, cls: 'primary' }, { label: '取消', value: false, cls: 'ghost' }] })
      .then(function (yes) {
        if (!yes) return;
        S = E.newGame();
        selectedNode = null; picker = null; hint = ''; viewHand = 'rebel';
        E.log(S, '新的对局开始。', 'year');
        render();
      });
  }

  /* =========================================================
   *  事件绑定
   * ========================================================= */
  function bindEvents() {
    const nodeLayer = document.getElementById('nodeLayer');
    nodeLayer.addEventListener('click', function (ev) {
      const btn = ev.target.closest('[data-node]');
      if (!btn) return;
      const id = btn.getAttribute('data-node');
      if (picker) {
        if (picker.allowedUnits) {
          const uid = btn.getAttribute('data-unit');
          if (uid && picker.allowedUnits.has(uid)) {
            if (picker.multi) {
              if (picker.picked.has(uid)) picker.picked.delete(uid);
              else if (picker.picked.size < picker.maxPick) picker.picked.add(uid);
              render();
            } else {
              const p = picker; picker = null; hint = '';
              render();
              p.resolve(uid);
            }
          }
          return;
        }
        if (picker.allowed && picker.allowed.has(id)) {
          const p = picker; picker = null; hint = '';
          render();
          p.resolve(id);
        }
        return;
      }
      selectedNode = id;
      render();
    });

    document.addEventListener('click', function (ev) {
      const actEl = ev.target.closest('[data-act]');
      if (!actEl) return;
      const act = actEl.getAttribute('data-act');
      if (act === 'startYear') {
        if (busy || S.phase !== 'pre') return;
        withBusy(async function () { await beginYearFlow(); });
      } else if (act === 'cancelPick') {
        cancelPicker();
      } else if (act === 'stopPick') {
        stopPicker();
      } else if (act === 'confirmPick') {
        confirmPick();
      } else if (act === 'pickExtra') {
        choosePickExtra(+actEl.getAttribute('data-extra'));
      } else if (act === 'viewHand') {
        const want = actEl.getAttribute('data-side');
        if (want === handVisibleSide()) { viewHand = want; render(); }
      } else if (act === 'newGame') {
        if (busy) return;
        newGameConfirmed();
      } else if (act === 'rules') {
        showRules();
      } else if (act === 'xuanzongruEarly') {
        if (busy || picker) return;
        withBusy(async function () { await xuanzongruEarlyFlow(); });
      }
    });

    // 手牌点击（事件委托：卡片会被重绘）
    document.getElementById('cards').addEventListener('click', function (ev) {
      const c = ev.target.closest('[data-card]');
      if (!c) return;
      onCardClick(c.getAttribute('data-card'));
    });

    document.getElementById('btnRules').addEventListener('click', function () { showRules(); });
    document.getElementById('btnNew').addEventListener('click', function () { if (busy) return; newGameConfirmed(); });

    const homeBtn = document.getElementById('btnHome');
    if (homeBtn) {
      homeBtn.setAttribute('href', titlePageHref());
      homeBtn.addEventListener('click', function (ev) {
        ev.preventDefault();
        if (REMOTE_SIDE) {
          dialog({
            title: '返回标题页面',
            body: '<p>这是远程联机对局。返回标题会离开当前对局（服务器仍保留房间，但对手会等你回来）。</p><p>确定返回标题页面吗？</p>',
            buttons: [{ label: '返回标题', value: true, cls: 'primary' }, { label: '继续对局', value: false, cls: 'ghost' }]
          }).then(function (yes) { if (yes) location.href = titlePageHref(); });
        } else {
          save();
          location.href = titlePageHref();
        }
      });
    }

    const saveBtn = document.getElementById('btnSave');
    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        if (busy) return;
        if (REMOTE_SIDE) {
          alertDialog('存储对局', '远程联机对局由服务器实时同步，不能在本机存档或读档。');
          return;
        }
        openSlotsDialog('');
      });
    }

    // 首次渲染手牌视角跟行动方
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && picker) cancelPicker();
    });
  }

  /* =========================================================
   *  初始化
   * ========================================================= */
  function init() {
    S = load();
    if (!S) S = E.newGame();
    else {
      // 兼容旧存档：补齐后来加入的将领 VP 数值
      S.units.forEach(function (u) {
        const def = D.UNITS.find(function (x) { return x.id === u.id; });
        if (def && def.vp != null && u.vp == null) u.vp = def.vp;
        if (def && def.vp != null && u.vp !== def.vp) u.vp = def.vp;
      });
    }
    bindEvents();
    render();
    // 调试 / 自动化测试用的少量钩子（不影响正常游玩）
    window.__anshi = {
      getState: function () { return S; },
      render: render,
      engine: E, data: D,
      runBattlePhase: function () { withBusy(function () { return battlePhaseFlow(); }); },
      runSupplyPhase: function () { withBusy(function () { return supplyPhaseFlow(); }); },
      // 远程联机：用服务器快照替换本地状态（不弹窗，直接重绘）
      applyRemoteState: function (ns) {
        if (!ns) return false;
        Object.keys(S).forEach(function (k) { delete S[k]; });
        Object.assign(S, ns);
        selectedNode = null; picker = null; hint = '';
        render();
        return true;
      }
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
