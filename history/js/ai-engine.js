'use strict';
(function () {
const D = globalThis.GameData;
const E = globalThis.GameEngine;

/* ---------------- 伪随机（可复现） ---------------- */
let rngState = 0;
function seedRng(seed) { rngState = (seed >>> 0) || 1; }
E.RNG.rnd = function () {
  rngState = (rngState + 0x6D2B79F5) | 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function other(s) { return s === 'tang' ? 'rebel' : 'tang'; }
function sideName(s) { return s === 'tang' ? '唐朝' : s === 'rebel' ? '叛军' : '中立'; }

function copyState(S) {
  return {
    year: S.year, phase: S.phase, active: S.active,
    vp: { tang: S.vp.tang, rebel: S.vp.rebel },
    units: S.units.map(function (u) { return Object.assign({}, u); }),
    regions: (function () {
      const r = {};
      for (const k in S.regions) r[k] = { owner: S.regions[k].owner, contested: S.regions[k].contested };
      return r;
    })(),
    hands: { tang: S.hands.tang.slice(), rebel: S.hands.rebel.slice() },
    decks: {
      tang: { draw: S.decks.tang.draw.slice(), discard: S.decks.tang.discard.slice(), removed: S.decks.tang.removed.slice() },
      rebel: { draw: S.decks.rebel.draw.slice(), discard: S.decks.rebel.discard.slice(), removed: S.decks.rebel.removed.slice() }
    },
    fate: { draw: S.fate.draw.slice(), used: S.fate.used.slice() },
    flags: {
      drawMod: { tang: S.flags.drawMod.tang, rebel: S.flags.drawMod.rebel },
      recruitPenalty: S.flags.recruitPenalty,
      luoyangBonus: S.flags.luoyangBonus,
      liheng: S.flags.liheng,
      qingjunce: S.flags.qingjunce
    },
    battleMods: S.battleMods.map(function (m) { return Object.assign({}, m); }),
    log: [], winner: null, winReason: '', currentFate: null
  };
}

/* ---------------- 局面评估（双方可各自设置一套 profile，形成特化 AI） ---------------- */
const BASE_PROFILE = {
  name: 'baseline',
  vp: 9,
  city: { changan: 5, luoyang: 8, fanyang: 5 },
  troops: 0.55,
  nodes: 0.12,
  draw: 1,
  northPush: 0,
  leaderOwn: 0.4,
  leaderEnemy: 0.4,
  keepLeader: 2,
  keepVp: null,
  ownById: {},
  enemyById: {},
  keepById: {}
};
function makeProfile(over) {
  const p = Object.assign({}, BASE_PROFILE, over || {});
  p.city = Object.assign({}, BASE_PROFILE.city, (over && over.city) || {});
  p.ownById = Object.assign({}, (over && over.ownById) || {});
  p.enemyById = Object.assign({}, (over && over.enemyById) || {});
  p.keepById = Object.assign({}, (over && over.keepById) || {});
  return p;
}
let PROFILES = { tang: makeProfile({ name: 'baseline' }), rebel: makeProfile({ name: 'baseline' }) };
function setProfiles(tangP, rebelP) {
  PROFILES = { tang: makeProfile(tangP), rebel: makeProfile(rebelP) };
  return PROFILES;
}
function getProfiles() { return PROFILES; }

﻿  /* ---------- 多策略 AI：按手牌、位置与兵力动态选择评估权重 ---------- */
  let MULTI_ON = { tang: true, rebel: true };
  let STRATEGY_STATS = {};
  function setMultiStrategy(on, side) {
    if (side) MULTI_ON[side] = !!on; else { MULTI_ON.tang = MULTI_ON.rebel = !!on; }
    return MULTI_ON;
  }
  function getStrategyStats() { return STRATEGY_STATS; }
  function resetStrategyStats() { STRATEGY_STATS = {}; }

  const STRATEGY_DEFS = {
    tang: {
      guard: { name: '保皇守成', delta: null },
      advance: { name: '乘胜追击', delta: {
        vp: 8, city: { changan: 6, luoyang: 10, fanyang: 8 }, troops: 0.68, nodes: 0.16,
        leaderOwn: 3, leaderEnemy: 3, keepLeader: 12, ownById: { lilongji: 5, liheng: 5 },
        enemyById: { anlushan: 8, shisiming: 6, anqingxu: 4, shichaoyi: 4 }, northPushLi: 1.2
      } },
      contest: { name: '争城断粮', delta: {
        city: { changan: 6, luoyang: 10, fanyang: 9, xuzhou: 3 }, troops: 0.58, nodes: 0.18
      } },
      build: { name: '整军固本', delta: { vp: 6, troops: 0.9, nodes: 0.16, leaderEnemy: 1.2 } }
    },
    rebel: {
      expand: { name: '兵力扩张', delta: null },
      decap: { name: '斩首夺帅', delta: {
        vp: 8, troops: 0.62, nodes: 0.15, leaderOwn: 1, leaderEnemy: 4, keepLeader: 10,
        enemyById: { lilongji: 7, liheng: 3 }, city: { changan: 6, luoyang: 9 }
      } },
      guard: { name: '保帅固守', delta: {
        vp: 8, troops: 0.6, nodes: 0.1, leaderOwn: 4, leaderEnemy: 2, keepLeader: 20,
        ownById: { anlushan: 7, shisiming: 5, anqingxu: 4, shichaoyi: 4 }
      } }
    }
  };

  function fieldTroops(S, side) {
    let t = 0;
    for (const u of S.units) if (u.alive && E.unitOwner(u) === side) t += u.troops;
    return t;
  }
  function leaderUnderThreat(S, side) {
    const opp = other(side);
    for (const u of S.units) {
      if (!u.alive || !u.leader || E.unitOwner(u) !== side) continue;
      if (E.hasEnemyAt(S, u.node, side)) return true;
      let ownHere = 0, enemyNear = 0;
      for (const x of S.units) {
        if (!x.alive) continue;
        if (x.node === u.node && E.unitOwner(x) === side) ownHere += x.troops;
      }
      for (const e of (D.ADJ[u.node] || [])) {
        for (const x of S.units) {
          if (x.alive && x.node === e.to && E.unitOwner(x) === opp) enemyNear += x.troops;
        }
      }
      if (enemyNear > 0 && enemyNear >= Math.max(1, ownHere)) return true;
    }
    return false;
  }
  function handRoleCounts(ids) {
    const c = {};
    for (const id of (ids || [])) c[id] = (c[id] || 0) + 1;
    return c;
  }
  function chooseStrategy(S, side) {
    const opp = other(side);
    const me = fieldTroops(S, side), foe = fieldTroops(S, opp);
    const cnt = handRoleCounts(S.hands[side]);
    const threat = leaderUnderThreat(S, side);
    let key = 'guard';
    if (side === 'tang') {
      const atk = (cnt.qixi || 0) + (cnt.qiangxingjun || 0) + (cnt.jijie || 0) + (cnt.huijun || 0) + (cnt.tubo || 0);
      const build = (cnt.yaoyi || 0) + (cnt.huainan || 0) + (cnt.zhongchen || 0) + (cnt.yuzhi || 0) + (cnt.gaoguan || 0) + (cnt.yanzhenqing || 0);
      if (threat) key = 'guard';
      else if (me < foe * 0.8) key = 'build';
      else if (me >= foe * 1.05 && atk > 0) key = 'advance';
      else if (E.controls(S, 'fanyang') !== 'tang' || E.controls(S, 'luoyang') !== 'tang') key = 'contest';
      else if (build > 0 || me <= foe * 1.05) key = 'build';
    } else {
      const off = (cnt.qingjunce || 0) + (cnt.qiangxi || 0) + (cnt.menggong || 0) + (cnt.tupo || 0) + (cnt.tieji || 0) + (cnt.weixia || 0);
      // 叛军：只有首领所在格已被敌军压上才转入保帅；否则有进攻手牌时斩首，平时按地缘扩张。
      let immediateThreat = false;
      for (const u of S.units) {
        if (u.alive && u.leader && E.unitOwner(u) === 'rebel' && E.hasEnemyAt(S, u.node, 'rebel')) immediateThreat = true;
      }
      if (immediateThreat) key = 'guard';
      else if (off > 0 && me >= foe * 0.95) key = 'decap';
      else key = 'expand';
    }
    STRATEGY_STATS[side + ':' + key] = (STRATEGY_STATS[side + ':' + key] || 0) + 1;
    return key;
  }
  function strategyProfile(S, side, chosenKey) {
    const key = chosenKey || chooseStrategy(S, side);
    const base = PROFILES[side] || BASE_PROFILE;
    const def = STRATEGY_DEFS[side][key];
    const d = def && def.delta;
    if (!d) return base;
    const p = Object.assign({}, base);
    for (const k in d) {
      if (k === 'city' || k === 'ownById' || k === 'enemyById' || k === 'keepById') p[k] = Object.assign({}, base[k] || {}, d[k]);
      else p[k] = d[k];
    }
    return p;
  }
  function strategyName(S, side) {
    return STRATEGY_DEFS[side][chooseStrategy(S, side)].name;
  }

let FANYANG_DIST = null;
function fanyangDistances() {
  if (FANYANG_DIST) return FANYANG_DIST;
  const dist = { fanyang: 0 };
  const q = ['fanyang'];
  while (q.length) {
    const cur = q.shift();
    for (const e of D.ADJ[cur]) if (dist[e.to] == null) { dist[e.to] = dist[cur] + 1; q.push(e.to); }
  }
  FANYANG_DIST = dist;
  return dist;
}
function evalState(S, side) {
  const lv = E.checkLeaders(S);
  if (lv) {
    if (lv.winner === side) return 1e9;
    if (lv.winner === other(side)) return -1e9;
    return 0;
  }
  const opp = other(side);
  const wp = PROFILES[side] || BASE_PROFILE;
  let v = (S.vp[side] - S.vp[opp]) * wp.vp;
  const cv = wp.city;
  for (const c in cv) {
    const o = E.controls(S, c);
    if (o === side) v += cv[c]; else if (o === opp) v -= cv[c];
  }
  let mt = 0, et = 0;
  for (const u of S.units) {
    if (!u.alive) continue;
    const o = E.unitOwner(u);
    if (o === side) mt += u.troops; else if (o === opp) et += u.troops;
  }
  v += (mt - et) * wp.troops;
  let nd = 0;
  for (const n of D.NODES) { const o = E.controls(S, n.id); if (o === side) nd++; else if (o === opp) nd--; }
  v += nd * wp.nodes;
  for (const u of S.units) {
    if (u.alive && u.leader) {
      const o = E.unitOwner(u);
      if (o === side) v += (wp.ownById[u.id] != null ? wp.ownById[u.id] : wp.leaderOwn);
      else if (o === opp) v -= (wp.enemyById[u.id] != null ? wp.enemyById[u.id] : wp.leaderEnemy);
    }
  }
  // 牌差评估：把下一年可抽策略牌数的差值（城市控制、洛阳、李亨、命运卡修正）计入局面分
  if (E.yearDrawCounts) { const dc = E.yearDrawCounts(S); v += (dc[side] - dc[opp]) * (wp.draw || 0); }
  // 北伐进取：郭子仪从九原→单于都护→云中→范阳。
  // 李光弼开局兵少，先在「乘胜追击」且有 4 兵时才从太原→朔州/赵州→云中/定州→范阳进取，避免过早送将。
  if (side === 'tang') {
    const fd = fanyangDistances();
    if (wp.northPush) {
      const guo = E.findUnit(S, 'guoziyi');
      if (guo && guo.alive && E.unitOwner(guo) === 'tang') {
        const gd = fd[guo.node];
        if (gd != null) v += (8 - Math.min(8, gd)) * wp.northPush;
      }
    }
    if (wp.northPushLi) {
      const li = E.findUnit(S, 'liguangbi');
      if (li && li.alive && E.unitOwner(li) === 'tang' && li.troops >= 4) {
        const ld = fd[li.node];
        if (ld != null) v += (8 - Math.min(8, ld)) * wp.northPushLi;
      }
    }
  }
  return v;
}

function nearestControlled(S, from, side) {
  const seen = new Set([from]); const q = [from];
  while (q.length) {
    const cur = q.shift();
    if (E.controls(S, cur) === side) return cur;
    for (const e of D.ADJ[cur]) if (!seen.has(e.to)) { seen.add(e.to); q.push(e.to); }
  }
  return null;
}
function controlledNodes(S, side) {
  return D.NODES.filter(function (n) { return E.controls(S, n.id) === side; }).map(function (n) { return n.id; });
}
function removeField(S, u, cause) {
  if (!u) return;
  u.alive = false; u.troops = 0; u.node = null; u.deathBy = cause || 'fate';
  E.awardKillVP(S, u, cause || 'fate');
  E.recomputeControl(S);
}
function placeUnit(S, defId, node, troops, opts) {
  const u = E.findUnit(S, defId);
  u.alive = true; u.node = node; u.troops = troops; u.deathBy = null; u.disbanded = false;
  if (opts && opts.tempYear != null) u.tempYear = opts.tempYear;
  E.recomputeControl(S);
  return u;
}
function pathFromReach(reach, start, dest) {
  const path = []; let cur = dest; let guard = 0;
  while (cur && cur !== start && guard++ < 60) {
    path.unshift(cur);
    const r = reach.get(cur);
    if (!r) return null;
    cur = r.prev;
  }
  return path;
}

/* ---------------- 命运卡 ---------------- */
function resolveFateSim(S, fate) {
  switch (fate.id) {
    case 'jingzhong':
      S.flags.drawMod.tang -= 1; break;
    case 'panniunluan':
      S.flags.drawMod.rebel -= 1; break;
    case 'xuanzongru': {
      const li = E.findUnit(S, 'lilongji');
      const wasAlive = li.alive;
      if (wasAlive) removeField(S, li, 'fate');
      const lingwuOk = E.controls(S, 'lingwu') === 'tang';
      if (wasAlive && lingwuOk) {
        S.vp.tang += 1;
        placeUnit(S, 'liheng', 'lingwu', 1);
      } else {
        S.vp.tang -= 3;
        let node = nearestControlled(S, 'changan', 'tang') || 'changan';
        placeUnit(S, 'liheng', node, 1);
      }
      S.flags.liheng = true;
      break;
    }
    case 'shiqin': {
      const a = E.findUnit(S, 'anlushan');
      const wasAlive = a.alive;
      if (wasAlive) removeField(S, a, 'fate');
      const fanyangOk = E.controls(S, 'fanyang') === 'rebel';
      if (wasAlive && fanyangOk) {
        placeUnit(S, 'anqingxu', 'fanyang', E.findUnit(S, 'anqingxu').max);
      } else {
        S.vp.rebel -= 3;
        const node = nearestControlled(S, 'fanyang', 'rebel') || 'fanyang';
        placeUnit(S, 'anqingxu', node, E.findUnit(S, 'anqingxu').max);
      }
      break;
    }
    case 'qiongtu': {
      const a = E.findUnit(S, 'shisiming');
      const wasAlive = a.alive;
      if (wasAlive) removeField(S, a, 'fate');
      const fanyangOk = E.controls(S, 'fanyang') === 'rebel';
      if (wasAlive && fanyangOk) {
        placeUnit(S, 'shichaoyi', 'fanyang', E.findUnit(S, 'shichaoyi').max);
      } else {
        S.vp.rebel -= 2;
        const node = nearestControlled(S, 'fanyang', 'rebel') || 'fanyang';
        placeUnit(S, 'shichaoyi', node, E.findUnit(S, 'shichaoyi').max);
      }
      break;
    }
    case 'jihuang':
    case 'dizhen':
      S.flags.recruitPenalty += 1; break;
    case 'maweiyi': {
      const li = E.findUnit(S, 'lilongji');
      if (li.alive && li.node !== 'changan') {
        const id = E.drawCard(S, 'tang');
        if (id) { const ap = D.STRATEGY[id].ap; E.discardCard(S, 'tang', id); S.vp.tang -= ap; }
      }
      break;
    }
    case 'guohaodayan':
      S.flags.luoyangBonus = true; break;
    case 'yongwangpan': {
      const roll = E.die();
      if (roll >= 4) {
        const node = E.RNG.rnd() < 0.5 ? 'dengzhou' : 'xuzhou';
        placeUnit(S, 'yongwang', node, E.findUnit(S, 'yongwang').max);
      }
      break;
    }
    case 'yangguozhong': {
      const li = E.findUnit(S, 'lilongji');
      if (li.alive) S.flags.drawMod.tang -= 1;
      break;
    }
    default: break; // 对峙 no effect
  }
}

function removeTempUnitsSim(S) {
  for (const u of S.units) {
    if (u.alive && u.tempYear != null && u.tempYear <= S.year) {
      u.alive = false; u.node = null; u.troops = 0; u.deathBy = 'temp';
    }
  }
  E.recomputeControl(S);
}
function resetYearFlagsSim(S) {
  S.flags.drawMod = { tang: 0, rebel: 0 };
  S.flags.recruitPenalty = 0;
  S.flags.luoyangBonus = false;
  S.battleMods = [];
  S.currentFate = null;
}
function dealYearCardsSim(S) {
  const counts = E.yearDrawCounts(S);
  if (S.year === 1 && !S.flags.qingjunce) {
    const idx = S.decks.rebel.draw.indexOf('qingjunce');
    if (idx >= 0) {
      S.decks.rebel.draw.splice(idx, 1);
      S.hands.rebel.push('qingjunce');
      counts.rebel -= 1;
      S.flags.qingjunce = true;
    }
  }
  for (let i = 0; i < counts.rebel; i++) { const id = E.drawCard(S, 'rebel'); if (id) S.hands.rebel.push(id); }
  for (let i = 0; i < counts.tang; i++) { const id = E.drawCard(S, 'tang'); if (id) S.hands.tang.push(id); }
  E.shuffle; // no-op
}

/* ---------------- 战斗 ---------------- */
function pHit(mod) {
  let c = 0;
  for (let d = 2; d <= 6; d++) if (d + mod >= 5) c++;
  return c / 6;
}
function expHits(S, node, side) {
  let t = 0;
  for (const u of E.sideUnitsAt(S, node, side)) t += u.troops * pHit(u.mod);
  return Math.max(0, t + E.battleModsSum(S, node, side));
}
function keepValue(u, side) {
  const wp = (side && PROFILES[side]) || BASE_PROFILE;
  let v = (u.mod || 0) * 1.2;
  if (u.leader) {
    let w = wp.keepLeader != null ? wp.keepLeader : 2;
    if (wp.keepById && wp.keepById[u.id] != null) w = wp.keepById[u.id];
    v += w;
  }
  if (u.vp) v += (wp.keepVp != null ? wp.keepVp : u.vp);
  if (u.type === 'fanzhen') v -= 0.5;
  return v;
}
// 按规则从兵力最多的单位中扣，同兵力时先牺牲“价值低”的
function allocateSmart(S, pool, total, cause, side) {
  let remain = total;
  let guard = 0;
  while (remain > 0 && guard++ < 300) {
    const live = pool.filter(function (u) { return u.alive && u.troops > 0; });
    if (!live.length) break;
    let mx = 0;
    for (const u of live) if (u.troops > mx) mx = u.troops;
    const top = live.filter(function (u) { return u.troops === mx; });
    top.sort(function (a, b) { return keepValue(a, side) - keepValue(b, side); });
    const u = top[0];
    u.troops -= 1; remain -= 1;
    if (u.troops <= 0) {
      u.troops = 0; u.alive = false; u.node = null; u.deathBy = cause || 'battle';
      E.awardKillVP(S, u, u.deathBy);
    }
  }
  E.recomputeControl(S);
}

function chooseRetreat(S, node, side) {
  const targets = E.retreatTargets(S, node, side);
  if (!targets.length) return null;
  if (targets.length === 1) return targets[0];
  let best = targets[0], bs = -Infinity;
  for (const t of targets) {
    const s2 = copyState(S);
    E.retreatUnits(s2, node, side, t);
    const v = evalState(s2, side);
    if (v > bs) { bs = v; best = t; }
  }
  return best;
}

function resolveBattleSim(S, node) {
  let round = 0;
  while (round < 30) {
    round++;
    const r = E.battleRoll(S, node);
    allocateSmart(S, E.sideUnitsAt(S, node, 'tang'), r.rebelHits, 'battle', 'tang');
    allocateSmart(S, E.sideUnitsAt(S, node, 'rebel'), r.tangHits, 'battle', 'rebel');
    const tu = E.sideUnitsAt(S, node, 'tang');
    const ru = E.sideUnitsAt(S, node, 'rebel');
    if (!tu.length && !ru.length) break;
    if (!tu.length) { S.vp.rebel += 1; break; }
    if (!ru.length) { S.vp.tang += 1; break; }
    if (r.tangHits > r.rebelHits) {
      S.vp.tang += 1;
      E.retreatUnits(S, node, 'rebel', chooseRetreat(S, node, 'rebel'));
      break;
    }
    if (r.rebelHits > r.tangHits) {
      S.vp.rebel += 1;
      E.retreatUnits(S, node, 'tang', chooseRetreat(S, node, 'tang'));
      break;
    }
    // 平手，再战一轮
  }
  S.battleMods = S.battleMods.filter(function (m) { return m.node !== node; });
  E.recomputeControl(S);
}

function bestBattleNode(S, side) {
  const nodes = E.contestedNodes(S);
  if (!nodes.length) return null;
  let best = nodes[0], bs = -Infinity;
  for (const n of nodes) {
    const my = expHits(S, n, side), op = expHits(S, n, other(side));
    const sc = my - op;
    if (sc > bs) { bs = sc; best = n; }
  }
  return best;
}

/* ---------------- 劝说 ---------------- */
function persuadeProb(side, n, u) {
  const th = side === 'tang' ? n + u.loyalty : n - u.loyalty;
  let w = 0;
  for (let d = 1; d <= 6; d++) {
    if (d === 1) w++;
    else if (d === 6) { /* auto fail */ }
    else if (d <= th) w++;
  }
  return w / 6;
}
function applyPersuadeSuccess(S, side, u, direct) {
  if (direct) u.align = side === 'tang' ? 1 : -1;
  else if (side === 'tang') u.align = Math.min(1, u.align + 1);
  else u.align = Math.max(-1, u.align - 1);
  E.recomputeControl(S);
}
function pickPersuadeTarget(S, side, n, filter) {
  let best = null, bs = -Infinity;
  for (const u of S.units) {
    if (u.type !== 'fanzhen' || !u.alive) continue;
    if (E.unitOwner(u) === side) continue;
    if (filter === 'hebei' && !u.hebei) continue;
    const p = persuadeProb(side, n, u);
    const s2 = copyState(S);
    applyPersuadeSuccess(s2, side, s2.units.find(function (x) { return x.id === u.id; }), false);
    const sc = p * evalState(s2, side) + (1 - p) * evalState(S, side);
    if (sc > bs) { bs = sc; best = u; }
  }
  return best;
}
function doPersuadeAuto(S, side, n, filter, direct) {
  const u = pickPersuadeTarget(S, side, n, filter);
  if (!u) return false;
  const r = E.persuade(S, side, n, u);
  if (r && r.success && direct) {
    applyPersuadeSuccess(S, side, u, true);
  }
  return true;
}
function doPersuadeTimesAuto(S, side, n, times, filter, direct) {
  for (let i = 0; i < times; i++) if (!doPersuadeAuto(S, side, n, filter, direct)) break;
  return true;
}

/* ---------------- 征兵 ---------------- */
function getRebuildOptions(S, side) {
  const opts = [];
  for (const u of S.units) {
    if (u.alive) continue;
    const owner = u.type === 'fanzhen' ? (u.align === 1 ? 'tang' : u.align === -1 ? 'rebel' : null) : u.type;
    if (owner !== side) continue;
    let nodes = [];
    if (u.deathBy === 'disband') nodes = controlledNodes(S, side).slice();
    else if (u.rebuild === 'any') nodes = controlledNodes(S, side).slice();
    else if (u.rebuild) { if (E.controls(S, u.rebuild) === side) nodes = [u.rebuild]; }
    if (!nodes.length) continue;
    for (const nid of nodes) opts.push({ unit: u, node: nid });
  }
  return opts;
}
function applyRecruitPlan(S, side, planOps) {
  for (const op of planOps) {
    if (op.reviveId) {
      const u = E.findUnit(S, op.reviveId);
      u.alive = true; u.node = op.node; u.troops = op.troops || 1; u.deathBy = null; u.disbanded = false;
    } else if (op.unitId) {
      const u = E.findUnit(S, op.unitId);
      if (u && u.alive) u.troops = Math.min(u.max, u.troops + op.add);
    }
  }
  E.recomputeControl(S);
}
function fillRecruitPlan(S, side, budget, ops) {
  // 用 copy 试算当前 ops 后，按原顺序补满剩余点数（优先已有单位）
  const c = copyState(S);
  let used = 0;
  for (const op of ops) {
    if (op.reviveId) {
      const u = c.units.find(function (x) { return x.id === op.reviveId; });
      u.alive = true; u.node = op.node; u.troops = op.troops || 1;
      used += 1;
    } else if (op.unitId) {
      const u = c.units.find(function (x) { return x.id === op.unitId; });
      const add = Math.min(op.add, u.max - u.troops);
      u.troops += add; used += add;
    }
  }
  let remaining = budget - used;
  if (remaining <= 0) return ops;
  for (const u of c.units) {
    if (remaining <= 0) break;
    if (!u.alive || E.unitOwner(u) !== side) continue;
    const room = u.max - u.troops;
    if (room <= 0) continue;
    const add = Math.min(room, remaining);
    ops.push({ unitId: u.id, add: add });
    u.troops += add; remaining -= add;
  }
  return ops;
}
function genRecruitPlans(S, side, budget) {
  const plans = [];
  if (budget <= 0) return plans;
  // 增援现有单位：以每个有缺口的单位为首要目标
  for (const u of S.units) {
    if (!u.alive || E.unitOwner(u) !== side || u.troops >= u.max) continue;
    const ops = [{ unitId: u.id, add: Math.min(budget, u.max - u.troops) }];
    plans.push(fillRecruitPlan(S, side, budget, ops));
  }
  // 重建
  const rebuilds = getRebuildOptions(S, side);
  const seenKeys = new Set();
  for (const rb of rebuilds) {
    const key = rb.unit.id + '|' + rb.node;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const ops = [{ reviveId: rb.unit.id, node: rb.node, troops: 1 }];
    plans.push(fillRecruitPlan(S, side, budget, ops));
  }
  return plans;
}
function applyRecruitPlanAuto(S, side, budget) {
  const plans = genRecruitPlans(S, side, budget);
  if (!plans.length) return false;
  let best = null, bs = -Infinity;
  for (const p of plans) {
    const s2 = copyState(S);
    applyRecruitPlan(s2, side, p);
    const v = evalState(s2, side);
    if (v > bs) { bs = v; best = p; }
  }
  applyRecruitPlan(S, side, best);
  return true;
}

/* ---------------- AP 行动候选 ---------------- */
function genApCandidates(S, side, ap) {
  const list = [];
  // 移动：单个单位最多 ap 格（逐步经过的地块会在 apply 中逐格处理）
  for (const u of S.units) {
    if (!u.alive || E.unitOwner(u) !== side) continue;
    if (E.hasEnemyAt(S, u.node, side)) continue;
    const reach = E.reachable(S, u, ap);
    if (!reach.size) continue;
    for (const dest of reach.keys()) {
      const p = pathFromReach(reach, u.node, dest);
      if (p && p.length) list.push({ kind: 'move', unitId: u.id, path: p, dest: dest });
    }
  }
  // 劝说
  for (const u of S.units) {
    if (u.type === 'fanzhen' && u.alive && E.unitOwner(u) !== side) {
      list.push({ kind: 'persuade', targetId: u.id, n: ap });
    }
  }
  // 征兵
  const budget = ap - (side === 'rebel' ? 1 : 0) - S.flags.recruitPenalty;
  if (budget > 0) {
    const plans = genRecruitPlans(S, side, budget);
    for (const p of plans) list.push({ kind: 'recruit', plan: p });
  }
  return list;
}

function applyApAction(S, side, act) {
  if (act.kind === 'move') {
    const u = E.findUnit(S, act.unitId);
    if (!u || !u.alive) return false;
    for (const step of act.path) {
      u.node = step;
      E.recomputeControl(S);
    }
    return true;
  }
  if (act.kind === 'persuade') {
    const u = E.findUnit(S, act.targetId);
    if (!u || !u.alive) return false;
    const r = E.persuade(S, side, act.n, u);
    return !!r;
  }
  if (act.kind === 'recruit') {
    applyRecruitPlan(S, side, act.plan);
    return true;
  }
  return false;
}

/* ---------------- 特殊移动 / 事件 ---------------- */
function applySpecialSpec(S, side, spec) {
  if (spec.kind === 'groupMove') {
    const ids = spec.unitIds.slice();
    for (const step of spec.path) {
      for (const id of ids) {
        const u = E.findUnit(S, id);
        if (u && u.alive) u.node = step;
      }
      E.recomputeControl(S);
    }
    return true;
  }
  if (spec.kind === 'singleMove') {
    const u = E.findUnit(S, spec.unitId);
    if (!u || !u.alive) return false;
    for (const step of spec.path) { u.node = step; E.recomputeControl(S); }
    return true;
  }
  return false;
}

function genSpecialMoveSpecs(S, side) {
  const specs = [];
  // 1) 同一地块全部己方单位一起走 3 格
  const origins = {};
  for (const u of S.units) {
    if (u.alive && E.unitOwner(u) === side && !E.hasEnemyAt(S, u.node, side)) origins[u.node] = true;
  }
  for (const origin in origins) {
    const group = E.sideUnitsAt(S, origin, side);
    if (!group.length) continue;
    const reach = E.reachable(S, group[0], 3);
    if (!reach.size) continue;
    for (const dest of reach.keys()) {
      const p = pathFromReach(reach, origin, dest);
      if (p && p.length) specs.push({ kind: 'groupMove', unitIds: group.map(function (u) { return u.id; }), path: p, dest: dest });
    }
  }
  // 2) 一个单位走 5 格
  for (const u of S.units) {
    if (!u.alive || E.unitOwner(u) !== side) continue;
    if (E.hasEnemyAt(S, u.node, side)) continue;
    const reach = E.reachable(S, u, 5);
    for (const dest of reach.keys()) {
      const p = pathFromReach(reach, u.node, dest);
      if (p && p.length) specs.push({ kind: 'singleMove', unitId: u.id, path: p, dest: dest });
    }
  }
  return specs;
}

function doSpecialMoveAuto(S, side) {
  const specs = genSpecialMoveSpecs(S, side);
  if (!specs.length) return false;
  let best = null, bs = -Infinity;
  for (const sp of specs) {
    const s2 = copyState(S);
    applySpecialSpec(s2, side, sp);
    const v = evalState(s2, side);
    if (v > bs) { bs = v; best = sp; }
  }
  applySpecialSpec(S, side, best);
  return true;
}

function doMoveAuto(S, side, limit) {
  // 仅移动类候选
  let best = null, bs = -Infinity;
  for (const u of S.units) {
    if (!u.alive || E.unitOwner(u) !== side) continue;
    if (E.hasEnemyAt(S, u.node, side)) continue;
    const reach = E.reachable(S, u, limit);
    for (const dest of reach.keys()) {
      const p = pathFromReach(reach, u.node, dest);
      if (!p || !p.length) continue;
      const act = { kind: 'move', unitId: u.id, path: p, dest: dest };
      const s2 = copyState(S);
      applyApAction(s2, side, act);
      const v = evalState(s2, side);
      if (v > bs) { bs = v; best = act; }
    }
  }
  if (!best) return false;
  applyApAction(S, side, best);
  return true;
}

function doApPointsAuto(S, side, ap) {
  const list = genApCandidates(S, side, ap);
  if (!list.length) return false;
  let best = null, bs = -Infinity;
  for (const act of list) {
    const s2 = copyState(S);
    const snap = rngState;
    const ok = applyApAction(s2, side, act);
    rngState = snap;
    if (!ok) continue;
    const v = evalState(s2, side);
    if (v > bs) { bs = v; best = act; }
  }
  if (!best) return false;
  return applyApAction(S, side, best);
}

function eventBattleMod(S, side, addSide, value) {
  const nodes = E.contestedNodes(S);
  if (!nodes.length) return false;
  let best = nodes[0], bs = -Infinity;
  for (const n of nodes) {
    const my = expHits(S, n, side), op = expHits(S, n, other(side));
    const sc = my - op;
    if (sc > bs) { bs = sc; best = n; }
  }
  S.battleMods.push({ node: best, side: addSide, value: value, label: 'ai' });
  return true;
}

function eventImmediateBattleAuto(S, side) {
  const node = bestBattleNode(S, side);
  if (!node) return false;
  resolveBattleSim(S, node);
  return true;
}

function eventForeignAuto(S, side, unitId, cost, nodes) {
  let best = nodes[0], bs = -Infinity;
  for (const n of nodes) {
    const s2 = copyState(S);
    s2.vp[side] -= cost;
    placeUnit(s2, unitId, n, E.findUnit(S, unitId).max, { tempYear: S.year + 1 });
    const v = evalState(s2, side);
    if (v > bs) { bs = v; best = n; }
  }
  S.vp[side] -= cost;
  placeUnit(S, unitId, best, E.findUnit(S, unitId).max, { tempYear: S.year + 1 });
  return true;
}

function eventChetuiAuto(S) {
  const nodes = E.contestedNodes(S).filter(function (nid) {
    return E.sideUnitsAt(S, nid, 'tang').length > 0 && E.retreatTargets(S, nid, 'tang').length > 0;
  });
  if (!nodes.length) return false;
  // 用试算选“收益最高”的撤退
  let best = null, bs = -Infinity;
  for (const nid of nodes) {
    const targets = E.retreatTargets(S, nid, 'tang');
    for (const t of targets) {
      const s2 = copyState(S);
      for (const u of E.sideUnitsAt(s2, nid, 'tang')) u.node = t;
      E.recomputeControl(s2);
      const v = evalState(s2, 'tang');
      if (v > bs) { bs = v; best = { nid: nid, t: t }; }
    }
  }
  for (const u of E.sideUnitsAt(S, best.nid, 'tang')) u.node = best.t;
  E.recomputeControl(S);
  return true;
}

function eventQingjunceAuto(S) {
  const an = E.findUnit(S, 'anlushan');
  if (!an.alive) return false;
  const origin = an.node;
  if (E.hasEnemyAt(S, origin, 'rebel')) return false;
  const reach = E.reachable(S, an, 4);
  if (!reach.size) return false;

  function applyPath(S2, path) {
    let group = S2.units.filter(function (u) { return u.alive && E.unitOwner(u) === 'rebel' && u.node === origin; });
    const ids = new Set(group.map(function (u) { return u.id; }));
    for (const step of path) {
      for (const id of ids) {
        const u = E.findUnit(S2, id);
        if (u && u.alive) u.node = step;
      }
      E.recomputeControl(S2);
      const fz = S2.units.filter(function (u) { return u.alive && u.type === 'fanzhen' && u.node === step; });
      for (const u of fz) { u.align = -1; ids.add(u.id); }
      E.recomputeControl(S2);
    }
  }
  let bestPath = null, bs = -Infinity;
  for (const dest of reach.keys()) {
    const p = pathFromReach(reach, origin, dest);
    if (!p || !p.length) continue;
    const s2 = copyState(S);
    applyPath(s2, p);
    const v = evalState(s2, 'rebel');
    if (v > bs) { bs = v; bestPath = p; }
  }
  if (!bestPath) return false;
  applyPath(S, bestPath);
  return true;
}

function eventJijieAuto(S, side) {
  const owned = S.units.filter(function (u) { return u.alive && u.type === 'fanzhen' && E.unitOwner(u) === side && E.controls(S, u.node) === side; });
  if (owned.length < 2) return false;
  function bestOne(S1, used) {
    const dests = D.NODES.filter(function (n) { return E.controls(S1, n.id) === side; });
    if (!dests.length) return null;
    let best = null, bs = -Infinity;
    for (const u of S1.units) {
      if (!u.alive || u.type !== 'fanzhen' || E.unitOwner(u) !== side || used.has(u.id) || E.controls(S1, u.node) !== side) continue;
      for (const d of dests) {
        if (d.id === u.node) continue;
        const s2 = copyState(S1);
        E.findUnit(s2, u.id).node = d.id;
        E.recomputeControl(s2);
        const v = evalState(s2, side);
        if (v > bs) { bs = v; best = { id: u.id, dest: d.id }; }
      }
    }
    return best;
  }
  const first = bestOne(S, new Set());
  if (!first) return false;
  const s1 = copyState(S);
  E.findUnit(s1, first.id).node = first.dest;
  E.recomputeControl(s1);
  const second = bestOne(s1, new Set([first.id]));
  if (!second) return false;
  E.findUnit(S, first.id).node = first.dest;
  E.findUnit(S, second.id).node = second.dest;
  E.recomputeControl(S);
  return true;
}

function playEventAuto(S, side, cardId) {
  switch (cardId) {
    /* ---- 唐朝 ---- */
    case 'shoujian': return eventBattleMod(S, side, 'rebel', -2);
    case 'zhangxun': return eventBattleMod(S, side, 'rebel', -3);
    case 'menggong': return eventBattleMod(S, side, 'rebel', 2);
    case 'yaoyi': return applyRecruitPlanAuto(S, 'tang', 3);
    case 'qiangxingjun':
    case 'qiangxi': return doSpecialMoveAuto(S, side);
    case 'qixi': return eventImmediateBattleAuto(S, side);
    case 'zhongchen': return doPersuadeAuto(S, 'tang', 3, null, false);
    case 'yuzhi': return doPersuadeTimesAuto(S, 'tang', 2, 2, null, false);
    case 'gaoguan': return doPersuadeAuto(S, 'tang', 4, null, true);
    case 'chetui': return eventChetuiAuto(S);
    case 'jijie':
    case 'jijie_rebel': return eventJijieAuto(S, side);
    case 'huijun': return eventForeignAuto(S, 'tang', 'huijun', 3, ['changan', 'shanyu']);
    case 'tubo': return eventForeignAuto(S, 'tang', 'tubo', 2, ['changan', 'jingzhou']);
    case 'yanzhenqing': {
      doPersuadeTimesAuto(S, 'tang', 2, 2, 'hebei', false);
      doMoveAuto(S, 'tang', 2);
      return true;
    }
    case 'huainan': {
      const id = E.drawCard(S, 'tang');
      if (!id) return false;
      S.hands.tang.push(id);
      doApPointsAuto(S, 'tang', 2);
      E.removeCardFromHand(S, 'tang', id);
      E.discardCard(S, 'tang', id);
      return true;
    }
    case 'lijian': {
      const hand = S.hands.rebel;
      if (!hand.length) return true;
      const i = Math.floor(E.RNG.rnd() * hand.length);
      const id = hand.splice(i, 1)[0];
      E.discardCard(S, 'rebel', id);
      return true;
    }
    /* ---- 叛军 ---- */
    case 'qingjunce': return eventQingjunceAuto(S);
    case 'hebeirenshi': return doPersuadeTimesAuto(S, 'rebel', 3, 3, 'hebei', false);
    case 'tupo': {
      if (!eventImmediateBattleAuto(S, side)) return false;
      doMoveAuto(S, 'rebel', 2);
      return true;
    }
    case 'lueduo': {
      if (E.controls(S, 'luoyang') === 'rebel') S.vp.rebel += 3;
      return true;
    }
    case 'beizhen': return applyRecruitPlanAuto(S, 'rebel', 4);
    case 'weixia': {
      const pool = S.units.filter(function (u) { return u.alive && E.unitOwner(u) === 'tang'; });
      if (pool.length) allocateSmart(S, pool, 3, 'battle', 'tang'); // 威吓：由唐朝玩家分配损失
      return true;
    }
    case 'weibi': return doPersuadeAuto(S, 'rebel', 3, null, true);
    case 'hunluan': return true;
    case 'tieji': {
      if (!doMoveAuto(S, 'rebel', 2)) return false;
      if (E.contestedNodes(S).length) eventImmediateBattleAuto(S, 'rebel');
      return true;
    }
    case 'yexin': return true;
    default:
      return false;
  }
}

/* ---------------- 行动阶段 ---------------- */
function evaluateActionOnClone(S, side, cardId, mode) {
  // 返回评分（已恢复 rng 状态）
  const snap = rngState;
  if (mode === 'ap') {
    const def = D.STRATEGY[cardId];
    let best = -Infinity;
    for (const act of genApCandidates(S, side, def.ap)) {
      const s2 = copyState(S);
      const ok = applyApAction(s2, side, act);
      if (!ok) continue;
      const v = evalState(s2, side);
      if (v > best) best = v;
    }
    rngState = snap;
    return best;
  } else {
    const s2 = copyState(S);
    const ok = playEventAuto(s2, side, cardId);
    rngState = snap;
    if (!ok) return -Infinity;
    return evalState(s2, side);
  }
}

function chooseBestPlayBase(S, side) {

  const hand = S.hands[side];
  const seen = new Set();
  let best = null, bs = -Infinity;
  for (const cardId of hand) {
    if (seen.has(cardId)) continue;
    seen.add(cardId);
    const def = D.STRATEGY[cardId];
    if (!def) continue;
    // AP 方案：逐候选试算
    for (const act of genApCandidates(S, side, def.ap)) {
      const snap = rngState;
      const s2 = copyState(S);
      let ok = false;
      try { ok = applyApAction(s2, side, act); } catch (e) { ok = false; }
      rngState = snap;
      if (!ok) continue;
      const v = evalState(s2, side);
      if (v > bs) { bs = v; best = { cardId: cardId, mode: 'ap', act: act }; }
    }
    // 事件方案
    {
      const snap = rngState;
      const s2 = copyState(S);
      let ok = false;
      try { ok = playEventAuto(s2, side, cardId); } catch (e) { ok = false; }
      rngState = snap;
      if (ok) {
        const v = evalState(s2, side);
        if (v > bs) { bs = v; best = { cardId: cardId, mode: 'event' }; }
      }
    }
  }

  // 特殊行动：弃置合计 4 AP 手牌，提前触发「玄宗入蜀」
  if (side === 'tang' && E.xuanzongruEarlyAvailable && E.xuanzongruEarlyAvailable(S)) {
    const pays = E.xuanzongruEarlyPayments(S);
    for (const pay of pays) {
      const snap = rngState;
      const s2 = copyState(S);
      let res = null;
      try { res = E.applyXuanzongruEarly(s2, pay); } catch (e) { res = null; }
      rngState = snap;
      if (!res || !res.ok) continue;
      const v = evalState(s2, side);
      if (v > bs) { bs = v; best = { mode: 'xuanzongruEarly', pay: pay }; }
    }
  }
  return best;
}

function chooseBestPlayCore(S, side) {
  const startRng = rngState;
  const hand = S.hands[side];
  const seen = new Set();
  const cands = [];
  for (const cardId of hand) {
    if (seen.has(cardId)) continue;
    seen.add(cardId);
    const def = D.STRATEGY[cardId];
    if (!def) continue;
    // AP 方案：逐候选试算
    for (const act of genApCandidates(S, side, def.ap)) {
      const snap = rngState;
      const s2 = copyState(S);
      let ok = false;
      try { ok = applyApAction(s2, side, act); } catch (e) { ok = false; }
      rngState = snap;
      if (!ok) continue;
      cands.push({ cardId: cardId, mode: 'ap', act: act, value: evalState(s2, side) });
    }
    // 事件方案
    {
      const snap = rngState;
      const s2 = copyState(S);
      let ok = false;
      try { ok = playEventAuto(s2, side, cardId); } catch (e) { ok = false; }
      rngState = snap;
      if (ok) cands.push({ cardId: cardId, mode: 'event', value: evalState(s2, side) });
    }
  }

  // 特殊行动：弃置合计 4 AP 手牌，提前触发「玄宗入蜀」
  if (side === 'tang' && E.xuanzongruEarlyAvailable && E.xuanzongruEarlyAvailable(S)) {
    const pays = E.xuanzongruEarlyPayments(S);
    for (const pay of pays) {
      const snap = rngState;
      const s2 = copyState(S);
      let res = null;
      try { res = E.applyXuanzongruEarly(s2, pay); } catch (e) { res = null; }
      rngState = snap;
      if (!res || !res.ok) continue;
      cands.push({ cardId: null, mode: 'xuanzongruEarly', pay: pay, value: evalState(s2, side) });
    }
  }
  if (!cands.length) return null;
  cands.sort(function (a, b) { return b.value - a.value; });

  // 强化：对静态评分前 K 个候选做一层「对手最佳回应」预判，避免走出立刻被反杀的棋
  const LOOKAHEAD_TOP = 8;
  let best = { cardId: cands[0].cardId, mode: cands[0].mode, act: cands[0].act, pay: cands[0].pay };
  let bestScore = -Infinity;
  for (let i = 0; i < cands.length && i < LOOKAHEAD_TOP; i++) {
    const cand = cands[i];
    let score = cand.value;
    if (cand.value < 1e8 && cand.value > -1e8) {
      rngState = startRng;
      const s2 = copyState(S);
      let ok = false;
      try { if (cand.mode === 'xuanzongruEarly') { const xr = E.applyXuanzongruEarly(s2, cand.pay); ok = !!(xr && xr.ok); } else if (cand.mode === 'ap') { ok = applyApAction(s2, side, cand.act); } else { ok = playEventAuto(s2, side, cand.cardId); } } catch (e) { ok = false; }
      if (ok) {
        const opp = other(side);
        if (s2.hands[opp].length) {
          const oc = chooseBestPlayBase(s2, opp);
          if (oc) {
            const s3 = copyState(s2);
            let ok2 = false;
            try { if (oc.mode === 'xuanzongruEarly') { const xr = E.applyXuanzongruEarly(s3, oc.pay); ok2 = !!(xr && xr.ok); } else if (oc.mode === 'ap') { ok2 = applyApAction(s3, opp, oc.act); } else { ok2 = playEventAuto(s3, opp, oc.cardId); } } catch (e) { ok2 = false; }
            if (ok2) {
              const replyValue = evalState(s3, side);
              score = 0.65 * cand.value + 0.35 * replyValue;
            }
          }
        }
      }
      rngState = startRng;
    }
    if (score > bestScore) {
      bestScore = score;
      best = { cardId: cand.cardId, mode: cand.mode, act: cand.act, pay: cand.pay };
    }
  }
  rngState = startRng;
  return best;
}

// 多策略入口：只在一次决策开始时选择策略，整次搜索都使用同一套评估权重，
// 避免不同策略的分值尺度不同而无法比较；对局结束后恢复全局 profile。
function chooseBestPlay(S, side) {
  if (!MULTI_ON[side]) return chooseBestPlayCore(S, side);
  const key = chooseStrategy(S, side);
  const oldProfile = PROFILES[side];
  const chosen = strategyProfile(S, side, key);
  let choice;
  if (chosen === oldProfile) {
    choice = chooseBestPlayCore(S, side);
  } else {
    PROFILES[side] = chosen;
    try { choice = chooseBestPlayCore(S, side); }
    finally { PROFILES[side] = oldProfile; }
  }
  if (choice) choice.strategy = STRATEGY_DEFS[side][key].name;
  return choice;
}

function actionPhaseSim(S) {
  let guard = 0;
  while (guard++ < 400) {
    const total = S.hands.tang.length + S.hands.rebel.length;
    if (!total) return null;
    if (!S.hands[S.active].length) {
      const o = other(S.active);
      if (S.hands[o].length) { S.active = o; continue; }
      return null;
    }
    const side = S.active;
    const choice = chooseBestPlay(S, side);
    if (!choice) {
      // 没有可执行的牌，弃掉一张并换手（避免死循环）
      const id = S.hands[side][0];
      E.removeCardFromHand(S, side, id);
      E.discardCard(S, side, id);
      S.active = other(side);
      continue;
    }
    let ok = false;
    const snap = rngState;
    if (choice.mode === 'ap') ok = applyApAction(S, side, choice.act);
    else ok = playEventAuto(S, side, choice.cardId);
    if (!ok) {
      // 理论与试算不一致时：弃掉该牌并继续
      rngState = snap;
    }
    const def = D.STRATEGY[choice.cardId];
    E.removeCardFromHand(S, side, choice.cardId);
    if (choice.mode === 'event' && def.permanentEvent) E.removeCard(S, side, choice.cardId);
    else E.discardCard(S, side, choice.cardId);
    const lv = E.checkLeaders(S);
    if (lv) return lv;
    S.active = other(side);
  }
  return null;
}

function battlePhaseSim(S) {
  let guard = 0;
  while (guard++ < 80) {
    const nodes = E.contestedNodes(S);
    if (!nodes.length) return null;
    resolveBattleSim(S, nodes[0]);
    const lv = E.checkLeaders(S);
    if (lv) return lv;
  }
  return null;
}

function supplyPhaseSim(S) {
  E.supplyReturnFanzhen(S);
  const groups = E.excessGroups(S);
  for (const g of groups) {
    const s2 = copyState(S); s2.vp[g.side] -= g.excess;
    const vPay = evalState(s2, g.side);
    const s3 = copyState(S); E.disband(s3, g.node, g.side, g.excess);
    const vDis = evalState(s3, g.side);
    if (vPay >= vDis) S.vp[g.side] -= g.excess;
    else E.disband(S, g.node, g.side, g.excess);
  }
}

/* ---------------- 一局 ---------------- */
function simulateGame(seed, wantDetail) {
  seedRng(seed);
  const S = E.newGame();
  S.log = [];
  for (let y = 1; y <= 8; y++) {
    S.year = y;
    resetYearFlagsSim(S);
    removeTempUnitsSim(S);
    const fate = E.drawFate(S);
    if (fate) { S.currentFate = fate.id; resolveFateSim(S, fate); }
    let lv = E.checkLeaders(S);
    if (lv) return finish(S, lv, 'leaders', wantDetail);
    dealYearCardsSim(S);
    S.phase = 'action';
    S.active = 'rebel';
    if (!S.hands.rebel.length && S.hands.tang.length) S.active = 'tang';
    const r1 = actionPhaseSim(S);
    if (r1) return finish(S, r1, 'leaders', wantDetail);
    S.phase = 'battle';
    const r2 = battlePhaseSim(S);
    if (r2) return finish(S, r2, 'leaders', wantDetail);
    S.phase = 'supply';
    supplyPhaseSim(S);
    E.returnDiscards(S);
    const lw = E.awardLuoyang(S);
    if (lw) S.vp[lw.side] += lw.amount;
    if (S.flags.luoyangBonus && E.controls(S, 'luoyang') === 'rebel') S.vp.rebel += 3;

    const three = E.checkThreeCities(S);
    if (three) return finish(S, three, 'threeCities', wantDetail);
    const lv2 = E.checkLeaders(S);
    if (lv2) return finish(S, lv2, 'leaders', wantDetail);
    if (S.year >= 8) return finish(S, E.vpWinner(S), 'vp', wantDetail);
  }
  return finish(S, E.vpWinner(S), 'vp', wantDetail);
}

function finish(S, result, code, wantDetail) {
  return {
    winner: result.winner,
    reason: result.reason,
    code: code,
    year: S.year,
    vp: { tang: S.vp.tang, rebel: S.vp.rebel },
    detail: wantDetail ? { done: true } : undefined
  };
}

/* ---------------- 批量统计 ---------------- */
function runBatch(n, startSeed) {
  const out = {
    games: n, startSeed: startSeed,
    tang: 0, rebel: 0, draw: 0,
    byCode: { leaders: 0, threeCities: 0, vp: 0 },
    byWinnerCode: {},
    earlyEnd: 0, yearCounts: {},
    vpSum: { tang: 0, rebel: 0 }
  };
  for (let i = 0; i < n; i++) {
    const r = simulateGame(startSeed + i, false);
    if (r.winner === 'tang') out.tang++;
    else if (r.winner === 'rebel') out.rebel++;
    else out.draw++;
    out.byCode[r.code] = (out.byCode[r.code] || 0) + 1;
    const k = r.winner + '|' + r.code;
    out.byWinnerCode[k] = (out.byWinnerCode[k] || 0) + 1;
    out.yearCounts[r.year] = (out.yearCounts[r.year] || 0) + 1;
    if (r.year < 8) out.earlyEnd++;
    out.vpSum.tang += r.vp.tang;
    out.vpSum.rebel += r.vp.rebel;
  }
  out.rates = {
    tang: out.tang / n, rebel: out.rebel / n, draw: out.draw / n
  };
  out.avgs = {
    tang: out.tang / n, rebel: out.rebel / n, draw: out.draw / n,
    vpTang: out.vpSum.tang / n, vpRebel: out.vpSum.rebel / n
  };
  return out;
}

globalThis.AnshiAI = {
  chooseBestPlay: chooseBestPlay, applyApAction: applyApAction, playEventAuto: playEventAuto,
  evalState: evalState, allocateSmart: allocateSmart, chooseRetreat: chooseRetreat,
  copyState: copyState, seedRng: seedRng, setProfiles: setProfiles, getProfiles: getProfiles, setMultiStrategy: setMultiStrategy, getStrategyStats: getStrategyStats, resetStrategyStats: resetStrategyStats, strategyName: strategyName, chooseStrategy: chooseStrategy,
  makeProfile: makeProfile, BASE_PROFILE: BASE_PROFILE
};
// 强化人机对战：唐朝使用经过推演的「保皇守成」评估权重；叛军保留通用权重。
setProfiles(makeProfile({ name: 'T5_leader_strong', vp: 7, leaderOwn: 4, leaderEnemy: 1.5, keepLeader: 20, ownById: { lilongji: 8, liheng: 8 }, northPush: 1.2 }), makeProfile({ name: 'baseline' }));
seedRng((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0);
})();
