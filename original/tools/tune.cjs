/* 特化 AI 权重实验：
 *   node tools/tune.cjs tang  200 1
 *   node tools/tune.cjs rebel 200 1
 * 对比各个候选 profile 在同一对手（默认 baseline）下的胜率。
 */
'use strict';
const sim = require('./simulate.cjs');
const fs = require('fs');
const path = require('path');
const { setProfiles, runBatch, makeProfile } = sim;

const tangCands = {
  T0_baseline: { name: 'T0_baseline' },
  T1_defend: {
    name: 'T1_defend',
    city: { changan: 8, luoyang: 9, fanyang: 6 }, troops: 0.6,
    leaderOwn: 2.5, leaderEnemy: 0.8, keepLeader: 14,
    ownById: { lilongji: 5, liheng: 4 }, vp: 9
  },
  T2_decap: {
    name: 'T2_decap', vp: 8, troops: 0.5,
    leaderOwn: 1, leaderEnemy: 3, keepLeader: 12,
    enemyById: { anlushan: 4, shisiming: 4 },
    city: { changan: 6, luoyang: 8, fanyang: 5 }
  },
  T3_combo: {
    name: 'T3_combo', vp: 9,
    city: { changan: 8, luoyang: 9, fanyang: 6 }, troops: 0.55,
    leaderOwn: 2, leaderEnemy: 2.5, keepLeader: 14,
    ownById: { lilongji: 5, liheng: 4 },
    enemyById: { anlushan: 3, shisiming: 3 }
  },
  T4_troops: {
    name: 'T4_troops', vp: 6, troops: 1.0,
    leaderOwn: 1, leaderEnemy: 1, keepLeader: 10
  },
  T5_leader: {
    name: 'T5_leader', vp: 7, leaderOwn: 4, leaderEnemy: 1.5,
    keepLeader: 20, ownById: { lilongji: 8, liheng: 8 }
  }
};

const rebelCands = {
  R0_baseline: { name: 'R0_baseline' },
  R1_decap: {
    name: 'R1_decap', vp: 9, troops: 0.6,
    leaderOwn: 1.0, leaderEnemy: 3.5, keepLeader: 10,
    enemyById: { lilongji: 6, liheng: 2 },
    ownById: { anlushan: 4, shisiming: 4 }
  },
  R2_cities: {
    name: 'R2_cities', vp: 6,
    city: { changan: 9, luoyang: 11, fanyang: 9 }, troops: 0.7,
    leaderOwn: 1, leaderEnemy: 2, keepLeader: 8
  },
  R3_balanced: {
    name: 'R3_balanced', vp: 9,
    city: { changan: 7, luoyang: 10, fanyang: 6 }, troops: 0.6,
    leaderOwn: 1.5, leaderEnemy: 2.5, keepLeader: 10,
    enemyById: { lilongji: 4 }
  },
  R4_troops: {
    name: 'R4_troops', vp: 7, troops: 0.8, nodes: 0.2,
    leaderOwn: 1, leaderEnemy: 1.5, keepLeader: 10
  },
  R5_leader: {
    name: 'R5_leader', vp: 8,
    leaderOwn: 3, leaderEnemy: 2, keepLeader: 16,
    ownById: { anlushan: 5, shisiming: 5 }
  },
  R6_superdecap: {
    name: 'R6_superdecap', vp: 8, troops: 0.7,
    leaderOwn: 1, leaderEnemy: 4, keepLeader: 14,
    enemyById: { lilongji: 8, liheng: 3 },
    ownById: { anlushan: 5, shisiming: 5 },
    city: { changan: 7, luoyang: 9, fanyang: 6 }
  },
  R7_vp: {
    name: 'R7_vp', vp: 14, troops: 0.6,
    leaderOwn: 2, leaderEnemy: 2, keepLeader: 14,
    ownById: { anlushan: 5, shisiming: 5 }
  },
  R8_cities: {
    name: 'R8_cities', vp: 6,
    city: { changan: 8, luoyang: 12, fanyang: 8 }, troops: 0.6,
    leaderOwn: 2, leaderEnemy: 2, keepLeader: 14,
    ownById: { anlushan: 4, shisiming: 4 }
  },
  R9_guard: {
    name: 'R9_guard', vp: 9,
    leaderOwn: 4, leaderEnemy: 4, keepLeader: 20,
    ownById: { anlushan: 6, shisiming: 6 },
    enemyById: { lilongji: 5 }
  },
  R10_lowvp: {
    name: 'R10_lowvp', vp: 4, troops: 1.0, nodes: 0.2,
    leaderOwn: 1, leaderEnemy: 1.5, keepLeader: 10
  }
};

// 上一轮选出的最佳（会随后续调参更新）
let chosenFile = path.join(__dirname, 'chosen-profiles.json');
let chosen = { tang: { name: 'baseline' }, rebel: { name: 'baseline' } };
try { chosen = JSON.parse(fs.readFileSync(chosenFile, 'utf8')); } catch (e) { /* none */ }

const mode = process.argv[2] || 'tang';
const games = parseInt(process.argv[3] || '200', 10);
const seed = parseInt(process.argv[4] || '1', 10);

const cands = mode === 'tang' ? tangCands : rebelCands;
const baseTang = mode === 'tang' ? null : (chosen.tang || {});
const baseRebel = mode === 'tang' ? (chosen.rebel || {}) : null;

let results = [];
for (const key of Object.keys(cands)) {
  const cand = cands[key];
  if (mode === 'tang') setProfiles(makeProfile(cand), makeProfile(baseRebel));
  else setProfiles(makeProfile(baseTang), makeProfile(cand));
  const r = runBatch(games, seed);
  results.push({ key, tang: r.tang, rebel: r.rebel, draw: r.draw, rate: r.rates[mode === 'tang' ? 'rebel' : 'tang'], wc: r.byWinnerCode, yearCounts: r.yearCounts });
  console.log(mode + ' cand ' + key + ': tang=' + (r.rates.tang * 100).toFixed(1) + '% rebel=' + (r.rates.rebel * 100).toFixed(1) + '% draw=' + (r.rates.draw * 100).toFixed(1) + '%');
  console.log('   byWinnerCode=' + JSON.stringify(r.byWinnerCode));
}
// 按“我方胜率”排序输出概要
if (mode === 'tang') results.sort((a, b) => b.tang - a.tang);
else results.sort((a, b) => b.rebel - a.rebel);
console.log('\n=== sorted by ' + mode + ' win ===');
for (const x of results) console.log(x.key + '\t' + (mode === 'tang' ? (x.tang / games * 100).toFixed(1) : (x.rebel / games * 100).toFixed(1)) + '%');
