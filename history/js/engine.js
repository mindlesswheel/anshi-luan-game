/* 安史之乱 · 电子桌游 —— 规则引擎（无 DOM 依赖）
 * 负责：状态创建、控制权、移动可达性、劝说、战斗算术、补给、胜负比较。
 * 交互流程与提示框在 ui.js 中实现。
 */
(function (root) {
  'use strict';
  const D = root.GameData;

  const RNG = { rnd: Math.random };
  function die() { return Math.floor(RNG.rnd() * 6) + 1; }
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(RNG.rnd() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function other(side) { return side === 'tang' ? 'rebel' : 'tang'; }

  const E = {};
  E.RNG = RNG;
  E.die = die;
  E.shuffle = shuffle;
  E.other = other;

  /* ---------- 状态创建 ---------- */
  E.newGame = function () {
    const S = {
      year: 1, phase: 'pre', active: 'rebel',
      vp: { tang: 0, rebel: 0 },
      units: [], regions: {},
      hands: { tang: [], rebel: [] },
      decks: {
        tang: { draw: [], discard: [], removed: [] },
        rebel: { draw: [], discard: [], removed: [] }
      },
      fate: { draw: [], used: [] },
      flags: {
        drawMod: { tang: 0, rebel: 0 },
        recruitPenalty: 0,
        luoyangBonus: false,
        liheng: false,
        qingjunce: false
      },
      battleMods: [],
      log: [],
      winner: null,
      winReason: '',
      currentFate: null,
      yearEndDone: false
    };

    // 初始控制权：范阳、营州、云中、平州为叛军，其余为唐
    const rebelStart = { fanyang: 1, yingzhou: 1, yunzhong: 1, pingzhou: 1 };
    D.NODES.forEach(function (n) {
      S.regions[n.id] = { owner: rebelStart[n.id] ? 'rebel' : 'tang', contested: false };
    });

    // 单位实例
    D.UNITS.forEach(function (def) {
      const u = Object.assign({}, def);
      u.alive = !!def.start;
      u.node = def.start || null;
      u.troops = def.start ? def.troops : 0;
      u.align = def.type === 'fanzhen' ? 0 : null;
      u.tempYear = null;
      u.deathBy = null;
      u.disbanded = false;
      S.units.push(u);
    });

    // 牌堆
    Object.keys(D.STRATEGY).forEach(function (id) {
      const c = D.STRATEGY[id];
      for (let i = 0; i < c.copies; i++) {
        S.decks[c.side].draw.push(id);
      }
    });
    shuffle(S.decks.tang.draw);
    shuffle(S.decks.rebel.draw);
    S.fate.draw = D.FATE.map(function (f) { return f.id; });
    shuffle(S.fate.draw);
    S.currentFate = null;

    E.recomputeControl(S);
    return S;
  };

  E.unitDef = function (id) { return D.UNITS.find(function (u) { return u.id === id; }); };
  E.findUnit = function (S, id) { return S.units.find(function (u) { return u.id === id; }); };
  E.unitOwner = function (u) {
    if (!u) return null;
    if (u.type === 'fanzhen') {
      if (u.align === 1) return 'tang';
      if (u.align === -1) return 'rebel';
      return null;
    }
    return u.type;
  };
  E.unitsAt = function (S, node) {
    return S.units.filter(function (u) { return u.alive && u.node === node; });
  };
  E.sideUnitsAt = function (S, node, side) {
    return S.units.filter(function (u) { return u.alive && u.node === node && E.unitOwner(u) === side; });
  };
  E.hasEnemyAt = function (S, node, side) {
    return S.units.some(function (u) {
      return u.alive && u.node === node && E.unitOwner(u) && E.unitOwner(u) !== side;
    });
  };
  E.sideHasUnitsAt = function (S, node, side) {
    return S.units.some(function (u) {
      return u.alive && u.node === node && E.unitOwner(u) === side;
    });
  };

  /* ---------- 控制权 ---------- */
  E.recomputeControl = function (S) {
    D.NODES.forEach(function (n) {
      const reg = S.regions[n.id];
      let t = false, r = false;
      for (const u of S.units) {
        if (!u.alive || u.node !== n.id) continue;
        const o = E.unitOwner(u);
        if (o === 'tang') t = true;
        else if (o === 'rebel') r = true;
        // 中立藩镇不影响地块状态
      }
      if (t && r) { reg.contested = true; }
      else if (t) { reg.contested = false; reg.owner = 'tang'; }
      else if (r) { reg.contested = false; reg.owner = 'rebel'; }
      else { reg.contested = false; }
    });
  };

  E.controls = function (S, node) {
    const reg = S.regions[node];
    if (!reg || reg.contested) return null;
    return reg.owner || null;
  };

  /* ---------- 牌 ---------- */
  E.log = function (S, msg, cls) {
    S.log.push({ text: msg, cls: cls || '', year: S.year });
    if (S.log.length > 400) S.log.splice(0, S.log.length - 400);
  };

  // 历史版：按 YEAR_FATE 的年份逐年结算编年命运卡（同一年可有多张）
  E.drawFate = function (S) {
    const yi = D.YEAR_INFO[S.year - 1];
    const seq = (D.YEAR_FATE && yi && D.YEAR_FATE[yi.year]) || [];
    for (let i = 0; i < seq.length; i++) {
      const id = seq[i];
      if (S.fate.used.indexOf(id) >= 0) continue;
      S.fate.used.push(id);
      S.currentFate = id;
      const f = D.FATE.find(function (x) { return x.id === id; });
      if (f) return f;
    }
    return null;
  };

  E.drawCard = function (S, side) {
    const d = S.decks[side];
    if (!d.draw.length) {
      if (!d.discard.length) return null;
      d.draw = shuffle(d.discard.splice(0, d.discard.length));
    }
    if (!d.draw.length) return null;
    return d.draw.shift();
  };

  E.discardCard = function (S, side, id) {
    S.decks[side].discard.push(id);
  };
  E.removeCard = function (S, side, id) {
    S.decks[side].removed.push(id);
  };
  E.removeCardFromHand = function (S, side, id) {
    const arr = S.hands[side];
    const i = arr.indexOf(id);
    if (i < 0) return false;
    arr.splice(i, 1);
    return true;
  };

  /* ---------- 移动 ---------- */
  // 单个单位可到达的地块及其“是否能继续前进”的信息
  E.reachable = function (S, unit, limit) {
    const start = unit.node;
    const side = E.unitOwner(unit);
    const out = new Map(); // node -> {steps: minSteps, cont: true if can continue from there}
    if (!unit.alive || !start) return out;
    if (E.hasEnemyAt(S, start, side)) return out; // 起始在有敌人的地块，不能移动

    // BFS 状态：node + 剩余步数；记录能继续的最大剩余步数
    const best = new Map(); // node -> max remaining steps with which node can be *expanded from*
    const queue = [{ node: start, rem: limit }];
    best.set(start, limit);
    while (queue.length) {
      const cur = queue.shift();
      if (cur.rem <= 0) continue;
      const rest = cur.rem - 1;
      for (const e of D.ADJ[cur.node]) {
        const nb = e.to;
        if (nb === start) continue; // 不能“移动”回出发地块
        const prev = out.get(nb);
        if (!prev) out.set(nb, { steps: limit - rest, cont: false, prev: cur.node });
        else if (limit - rest < prev.steps) { prev.steps = limit - rest; prev.prev = cur.node; }
        const enemy = E.hasEnemyAt(S, nb, side);
        const canCont = !e.dashed && !enemy;
        if (canCont) {
          out.get(nb).cont = true;
          const b = best.get(nb);
          if (b === undefined || rest > b) {
            best.set(nb, rest);
            queue.push({ node: nb, rem: rest });
          }
        }
      }
    }
    return out;
  };

  // 从 from 出发、剩余 remaining 步，本步可前往的相邻地块
  E.stepOptions = function (S, side, from, remaining, group) {
    if (remaining <= 0) return [];
    const opts = [];
    for (const e of D.ADJ[from]) {
      if (group) {
        // 群体移动：任何邻格都可以去（进入敌方或虚线后自动停止）
        opts.push({ node: e.to, dashed: e.dashed, stop: e.dashed || E.hasEnemyAt(S, e.to, side) || true });
      } else {
        opts.push({ node: e.to, dashed: e.dashed, stop: e.dashed || E.hasEnemyAt(S, e.to, side) });
      }
    }
    return opts;
  };

  E.moveUnitTo = function (S, unit, dest) {
    unit.node = dest;
    E.recomputeControl(S);
  };

  E.moveGroup = function (S, units, dest) {
    units.forEach(function (u) { u.node = dest; });
    E.recomputeControl(S);
  };

  /* ---------- 劝说 ---------- */
  // 返回 {roll, threshold, success, ...}
  E.persuade = function (S, side, n, unit, opts) {
    opts = opts || {};
    if (!unit || unit.type !== 'fanzhen' || !unit.alive) return null;
    if (E.unitOwner(unit) === side && !opts.forceTarget) {
      // 已经是己方藩镇：不可再劝
      return null;
    }
    const threshold = side === 'tang' ? n + unit.loyalty : n - unit.loyalty;
    const roll = die();
    let success;
    if (roll === 1) success = true;
    else if (roll === 6) success = false;
    else success = roll <= threshold;

    const result = {
      roll: roll, threshold: threshold, success: success,
      side: side, n: n, unitId: unit.id,
      oldAlign: unit.align, newAlign: unit.align,
      directJoin: false
    };
    if (success) {
      if (opts.direct) {
        unit.align = side === 'tang' ? 1 : -1;
        result.directJoin = true;
      } else {
        if (side === 'tang') unit.align = Math.min(1, unit.align + 1);
        else unit.align = Math.max(-1, unit.align - 1);
      }
      result.newAlign = unit.align;
      E.recomputeControl(S);
    }
    return result;
  };

  /* ---------- 战斗 ---------- */
  E.battleModsSum = function (S, node, side) {
    let sum = 0;
    S.battleMods.forEach(function (m) {
      if (m.node === node && m.side === side) sum += m.value;
    });
    return sum;
  };

  E.battleUnits = function (S, node) {
    return {
      tang: E.sideUnitsAt(S, node, 'tang'),
      rebel: E.sideUnitsAt(S, node, 'rebel')
    };
  };

  E.isContested = function (S, node) {
    const us = E.unitsAt(S, node);
    return us.some(function (u) { return E.unitOwner(u) === 'tang'; }) &&
           us.some(function (u) { return E.unitOwner(u) === 'rebel'; });
  };

  E.contestedNodes = function (S) {
    const list = [];
    D.NODES.forEach(function (n) { if (E.isContested(S, n.id)) list.push(n.id); });
    return list;
  };

  // 掷一轮战斗骰，计算命中（不结算损失 —— 损失由界面让双方玩家分配）
  E.battleRoll = function (S, node) {
    const bu = E.battleUnits(S, node);
    const report = {
      node: node,
      tangRolls: [], rebelRolls: [],
      tangBase: 0, rebelBase: 0,
      tangMod: E.battleModsSum(S, node, 'tang'),
      rebelMod: E.battleModsSum(S, node, 'rebel'),
      tangHits: 0, rebelHits: 0
    };

    for (const u of bu.tang) {
      const dice = [];
      let hits = 0;
      for (let i = 0; i < u.troops; i++) {
        const d = die();
        dice.push(d);
        if (d !== 1 && d + u.mod >= 5) hits++;
      }
      report.tangRolls.push({ unitId: u.id, name: u.name, mod: u.mod, dice: dice, hits: hits });
      report.tangBase += hits;
    }
    for (const u of bu.rebel) {
      const dice = [];
      let hits = 0;
      for (let i = 0; i < u.troops; i++) {
        const d = die();
        dice.push(d);
        if (d !== 1 && d + u.mod >= 5) hits++;
      }
      report.rebelRolls.push({ unitId: u.id, name: u.name, mod: u.mod, dice: dice, hits: hits });
      report.rebelBase += hits;
    }
    report.tangHits = Math.max(0, report.tangBase + report.tangMod);
    report.rebelHits = Math.max(0, report.rebelBase + report.rebelMod);
    report.tangBefore = bu.tang.map(function (u) { return { id: u.id, name: u.name, troops: u.troops }; });
    report.rebelBefore = bu.rebel.map(function (u) { return { id: u.id, name: u.name, troops: u.troops }; });
    return report;
  };

  // 自动掷骰并自动分配损失（供单元测试 / 无界面场景使用；界面使用 battleRoll + 玩家手动分配）
  E.battleRound = function (S, node) {
    const report = E.battleRoll(S, node);
    report.tangLosses = report.rebelHits;
    report.rebelLosses = report.tangHits;
    const tangDeaths = E.applyLosses(E.sideUnitsAt(S, node, 'tang'), report.tangLosses, 'battle', S);
    const rebelDeaths = E.applyLosses(E.sideUnitsAt(S, node, 'rebel'), report.rebelLosses, 'battle', S);
    report.deaths = tangDeaths.concat(rebelDeaths);
    report.tangAfter = E.sideUnitsAt(S, node, 'tang').map(function (u) { return { id: u.id, name: u.name, troops: u.troops }; });
    report.rebelAfter = E.sideUnitsAt(S, node, 'rebel').map(function (u) { return { id: u.id, name: u.name, troops: u.troops }; });
    if (report.tangLosses > 0 || report.rebelLosses > 0) E.recomputeControl(S);
    return report;
  };

  // 将领 VP：安禄山 5VP、史思明 4VP、安庆绪 3VP、史朝义 3VP —— 被消灭离场时，对手获得其 VP 值（解散除外）
  E.awardKillVP = function (S, u, cause) {
    if (!S || !u || !u.vp) return 0;
    if (cause === 'disband') return 0;
    const enemy = (u.type === 'tang') ? 'rebel' : 'tang';
    S.vp[enemy] += u.vp;
    E.log(S, '将领 VP：' + u.name + ' 被消灭，' + (enemy === 'tang' ? '唐朝' : '叛军') + '获得 ' + u.vp + ' VP。', enemy === 'tang' ? 'tang' : 'rebel');
    return u.vp;
  };

  // 按“兵力最多的单位必须先损失兵力”自动分配；返回阵亡单位
  E.applyLosses = function (units, total, cause, S) {
    const deaths = [];
    let remain = total;
    const pool = units.filter(function (u) { return u.alive; });
    let guard = 0;
    while (remain > 0 && guard < 500) {
      guard++;
      const live = pool.filter(function (u) { return u.alive && u.troops > 0; });
      if (!live.length) break;
      let mx = 0;
      live.forEach(function (u) { if (u.troops > mx) mx = u.troops; });
      const top = live.find(function (u) { return u.troops === mx; });
      top.troops -= 1;
      remain -= 1;
      if (top.troops <= 0) {
        top.troops = 0;
        top.alive = false;
        const node = top.node;
        top.node = null;
        top.deathBy = cause || 'battle';
        E.awardKillVP(S, top, top.deathBy);
        deaths.push({ id: top.id, name: top.name, node: node });
      }
    }
    return deaths;
  };

  // 撤退可用的相邻己方占领地块
  E.retreatTargets = function (S, node, side) {
    return D.ADJ[node].map(function (e) { return e.to; }).filter(function (nb) {
      const reg = S.regions[nb];
      return reg && !reg.contested && reg.owner === side;
    });
  };

  E.retreatUnits = function (S, node, side, dest) {
    const us = E.sideUnitsAt(S, node, side);
    if (!dest) {
      // 无路可退：消灭
      us.forEach(function (u) {
        u.alive = false; u.troops = 0; u.node = null; u.deathBy = 'retreat';
        E.awardKillVP(S, u, 'retreat');
      });
      E.recomputeControl(S);
      return { destroyed: us.map(function (u) { return u.name; }) };
    }
    us.forEach(function (u) { u.node = dest; });
    E.recomputeControl(S);
    return { moved: us.map(function (u) { return u.name; }), dest: dest };
  };

  /* ---------- 补给 ---------- */
  E.supplyReturnFanzhen = function (S) {
    const moved = [];
    S.units.forEach(function (u) {
      if (u.type === 'fanzhen' && u.alive) {
        const home = u.start || u.node;
        if (u.node !== home) moved.push({ name: u.name, from: u.node, to: home });
        u.node = home;
        if (u.troops < u.max) u.troops += 1; // 所有藩镇获得一兵力
      }
    });
    E.recomputeControl(S);
    return moved;
  };

  // 某地块某方（不含中立藩镇）的兵力总数
  E.sideTroopsAt = function (S, node, side) {
    return E.sideUnitsAt(S, node, side).reduce(function (a, u) { return a + u.troops; }, 0);
  };

  E.excessGroups = function (S) {
    const out = [];
    D.NODES.forEach(function (n) {
      ['tang', 'rebel'].forEach(function (side) {
        const total = E.sideTroopsAt(S, n.id, side);
        if (total > 6) out.push({ node: n.id, side: side, total: total, excess: total - 6 });
      });
    });
    return out;
  };

  // 解散某地块某方超出兵力（跳过李隆基/李亨）
  E.disband = function (S, node, side, count) {
    const removed = [];
    let remain = count;
    let guard = 0;
    while (remain > 0 && guard < 300) {
      guard++;
      const pool = E.sideUnitsAt(S, node, side).filter(function (u) {
        return !(u.id === 'lilongji' || u.id === 'liheng');
      });
      if (!pool.length) break;
      let mx = 0;
      pool.forEach(function (u) { if (u.troops > mx) mx = u.troops; });
      const top = pool.find(function (u) { return u.troops === mx; });
      top.troops -= 1;
      remain -= 1;
      if (top.troops <= 0) {
        top.troops = 0;
        top.alive = false;
        top.node = null;
        top.deathBy = 'disband';
        top.disbanded = true;
        removed.push({ id: top.id, name: top.name });
      }
    }
    E.recomputeControl(S);
    return { removed: removed, remaining: remain };
  };

  /* ---------- 年份结算 ---------- */
  E.awardLuoyang = function (S) {
    const c = E.controls(S, 'luoyang');
    if (c === 'tang') return { side: 'tang', amount: 1 };
    if (c === 'rebel') return { side: 'rebel', amount: 1 };
    return null;
  };

  E.checkThreeCities = function (S) {
    const cities = ['changan', 'luoyang', 'fanyang'];
    const t = cities.every(function (c) { return E.controls(S, c) === 'tang'; });
    const r = cities.every(function (c) { return E.controls(S, c) === 'rebel'; });
    if (t) return { winner: 'tang', reason: '同时占领长安、洛阳、范阳' };
    if (r) return { winner: 'rebel', reason: '同时占领长安、洛阳、范阳' };
    return null;
  };

  // 历史版：不再用「双帝不在→叛军胜 / 四首领全灭→唐胜」的抽象规则。
  // 唯有「史朝义已败亡（曾出场并离场）且唐朝控制长安、洛阳」才视为叛乱平定（唐朝胜）。
  E.checkLeaders = function (S) {
    const sh = E.findUnit(S, 'shichaoyi');
    const shichaoyiDead = !!(sh && !sh.alive && sh.deathBy);
    const tangBoth = E.controls(S, 'changan') === 'tang' && E.controls(S, 'luoyang') === 'tang';
    if (shichaoyiDead && tangBoth) {
      return { winner: 'tang', reason: '史朝义败亡，唐朝控制长安与洛阳，叛乱平定' };
    }
    return null;
  };

  E.vpWinner = function (S) {
    if (S.vp.tang > S.vp.rebel) return { winner: 'tang', reason: '广德元年（763）结束，唐朝 VP 较多' };
    if (S.vp.rebel > S.vp.tang) return { winner: 'rebel', reason: '广德元年（763）结束，叛军 VP 较多' };
    return { winner: 'draw', reason: '广德元年（763）结束，双方 VP 相同' };
  };

  // 763 年（第 9 年）结束时的历史化结局判定
  E.historicalEnding = function (S) {
    const ch = E.controls(S, 'changan');
    const ly = E.controls(S, 'luoyang');
    if (ch === 'tang' && ly === 'tang') {
      return { winner: 'tang', reason: '广德元年（763），唐朝保有长安与洛阳，叛乱平定' };
    }
    if (ch === 'rebel' || ly === 'rebel') {
      return { winner: 'rebel', reason: '广德元年（763），叛军仍控制长安或洛阳，唐朝未能平定' };
    }
    return E.vpWinner(S);
  };

  /* ---------- 每回合抽牌数 ---------- */
  E.yearDrawCounts = function (S) {
    const c = E.controls(S, 'luoyang');
    // 基础抽牌数：双方各 5 张。
    // 洛阳：控制方 +1；李亨即位后唐朝 +1；城市控制修正与命运卡修正继续叠加。
    let tang = 5 + (c === 'tang' ? 1 : 0) + (S.flags.liheng ? 1 : 0) + S.flags.drawMod.tang
      - (E.controls(S, 'changan') === 'rebel' ? 2 : 0)
      - (E.controls(S, 'xuzhou') === 'rebel' ? 1 : 0);
    let rebel = 5 + (c === 'rebel' ? 1 : 0) + S.flags.drawMod.rebel
      - (E.controls(S, 'fanyang') === 'tang' ? 2 : 0);
    if (tang < 0) tang = 0;
    if (rebel < 0) rebel = 0;
    return { tang: tang, rebel: rebel };
  };

  E.grantCard = function (S, side, id) {
    S.hands[side].push(id);
  };

  // 年末：把所有弃牌洗回各自牌堆
  E.returnDiscards = function (S) {
    ['tang', 'rebel'].forEach(function (side) {
      const d = S.decks[side];
      if (d.discard.length) {
        d.draw = shuffle(d.draw.concat(d.discard));
        d.discard = [];
      }
    });
  };

  E.resetYearFlags = function (S) {
    S.flags.drawMod = { tang: 0, rebel: 0 };
    S.flags.recruitPenalty = 0;
    S.flags.luoyangBonus = false;
    S.battleMods = [];
    S.currentFate = null;
  };

  /* ---------- 特殊行动：弃 4AP 手牌提前触发「玄宗入蜀」 ---------- */
  E.xuanzongruEarlyAvailable = function (S) {
    if (!S || S.phase !== 'action' || S.active !== 'tang' || S.winner) return false;
    if (E.controls(S, 'luoyang') === 'tang') return false;
    const li = E.findUnit(S, 'lilongji');
    if (!li || !li.alive || li.node !== 'fengxiang') return false;
    if (!S.fate || !S.fate.used || S.fate.used.indexOf('xuanzongru') >= 0) return false;
    return true;
  };

  // 返回所有“手牌下标组合”，其行动点合计恰好为 4（同名牌按下标区分）
  E.xuanzongruEarlyPayments = function (S) {
    if (!E.xuanzongruEarlyAvailable(S)) return [];
    const hand = S.hands.tang;
    const out = [];
    const chosen = [];
    function rec(start, sum) {
      if (sum === 4) { out.push(chosen.slice()); return; }
      for (let i = start; i < hand.length; i++) {
        const c = D.STRATEGY[hand[i]];
        if (!c) continue;
        if (sum + c.ap > 4) continue;
        chosen.push(i);
        rec(i + 1, sum + c.ap);
        chosen.pop();
      }
    }
    rec(0, 0);
    return out;
  };

  E.applyXuanzongruEarly = function (S, handIndices) {
    if (!E.xuanzongruEarlyAvailable(S)) return { ok: false, reason: '当前不能发动「玄宗入蜀」特殊行动。' };
    if (!Array.isArray(handIndices) || !handIndices.length) return { ok: false, reason: '未选择要弃置的手牌。' };
    const hand = S.hands.tang;
    const seen = {};
    const uniq = [];
    for (const raw of handIndices) {
      const ix = Number(raw);
      if (!Number.isInteger(ix) || ix < 0 || ix >= hand.length) return { ok: false, reason: '弃牌选择无效。' };
      if (!seen[ix]) { seen[ix] = true; uniq.push(ix); }
    }
    uniq.sort(function (a, b) { return a - b; });
    const ids = uniq.map(function (i) { return hand[i]; });
    let total = 0;
    for (const id of ids) {
      const c = D.STRATEGY[id];
      if (!c) return { ok: false, reason: '手牌数据异常。' };
      total += c.ap;
    }
    if (total !== 4) return { ok: false, reason: '所选手牌的行动点合计必须恰好为 4。' };
    // 弃置作为费用的手牌
    for (let i = uniq.length - 1; i >= 0; i--) hand.splice(uniq[i], 1);
    for (const id of ids) E.discardCard(S, 'tang', id);

    // 直接结算「玄宗入蜀」：李隆基离场；唐朝固定改为失去 3VP
    const li = E.findUnit(S, 'lilongji');
    if (li.node) E.log(S, li.name + ' 从 ' + (D.NODE_BY_ID && D.NODE_BY_ID[li.node] ? D.NODE_BY_ID[li.node].name : li.node) + ' 离场。');
    li.alive = false; li.troops = 0; li.node = null; li.deathBy = 'fate';
    E.awardKillVP(S, li, 'fate');
    E.recomputeControl(S);

    const lingwuOk = E.controls(S, 'lingwu') === 'tang';
    let node = 'lingwu';
    if (!lingwuOk) {
      // 与命运卡「玄宗入蜀」的失利分支相同：距离长安最近的己方占领地块
      node = null;
      const seenN = new Set(['changan']);
      const q = ['changan'];
      while (q.length) {
        const cur = q.shift();
        if (E.controls(S, cur) === 'tang') { node = cur; break; }
        for (const e of D.ADJ[cur]) if (!seenN.has(e.to)) { seenN.add(e.to); q.push(e.to); }
      }
      if (!node) node = 'changan';
    }
    const lh = E.findUnit(S, 'liheng');
    lh.alive = true; lh.node = node; lh.troops = 1; lh.deathBy = null; lh.disbanded = false;
    S.vp.tang -= 3;
    S.flags.liheng = true;
    E.recomputeControl(S);

    // 移除「玄宗入蜀」命运卡：原版从抽牌堆拿掉；历史版用 used 跳过编年表中的该卡
    if (S.fate && Array.isArray(S.fate.draw)) {
      const fi = S.fate.draw.indexOf('xuanzongru');
      if (fi >= 0) S.fate.draw.splice(fi, 1);
    }
    if (S.fate && Array.isArray(S.fate.used) && S.fate.used.indexOf('xuanzongru') < 0) S.fate.used.push('xuanzongru');
    if (S.currentFate === 'xuanzongru') S.currentFate = null;

    const cardNames = ids.map(function (id) { const c = D.STRATEGY[id]; return '「' + c.name + '」(' + c.ap + 'AP)'; }).join('');
    E.log(S, '唐朝弃置手牌 ' + (cardNames || '') + '（合计 4 AP），提前触发「玄宗入蜀」：李隆基离场，唐朝失去 3 VP；李亨（1 兵力）置于' + (D.NODE_BY_ID && D.NODE_BY_ID[node] ? D.NODE_BY_ID[node].name : node) + '，并移除「玄宗入蜀」命运卡。', 'fate');
    return { ok: true, cards: ids.slice(), total: 4, lostVp: 3, lihengNode: node, lingwuOk: lingwuOk };
  };


  root.GameEngine = E;
})(typeof window !== 'undefined' ? window : globalThis);
