/* 特化 AI 对战胜率报告
 * node tools/profile-report.cjs
 * 使用 tools/chosen-profiles.json 中选出的双方特化 AI。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const sim = require('./simulate.cjs');

const chosen = JSON.parse(fs.readFileSync(path.join(__dirname, 'chosen-profiles.json'), 'utf8'));
const base = { name: 'baseline' };

const configs = [
  { key: 'baseline_vs_baseline', label: '通用AI vs 通用AI', tang: base, rebel: base, games: 800 },
  { key: 'tang_spec_vs_rebel_base', label: '唐朝特化AI vs 通用叛军AI', tang: chosen.tang, rebel: base, games: 800 },
  { key: 'tang_base_vs_rebel_spec', label: '通用唐朝AI vs 叛军特化AI', tang: base, rebel: chosen.rebel, games: 800 },
  { key: 'both_specialized', label: '唐朝特化AI vs 叛军特化AI', tang: chosen.tang, rebel: chosen.rebel, games: 2000 }
];

const out = { profiles: chosen, matches: [] };
for (const cfg of configs) {
  sim.setProfiles(cfg.tang, cfg.rebel);
  const t0 = Date.now();
  const r = sim.runBatch(cfg.games, 1);
  const rec = {
    key: cfg.key, label: cfg.label, games: cfg.games, seed: 1,
    tang: r.tang, rebel: r.rebel, draw: r.draw,
    rates: r.rates, byWinnerCode: r.byWinnerCode,
    yearCounts: r.yearCounts,
    avgVp: { tang: r.avgs.vpTang, rebel: r.avgs.vpRebel },
    seconds: +((Date.now() - t0) / 1000).toFixed(1)
  };
  out.matches.push(rec);
  console.log(cfg.key + ' (' + cfg.games + '局): 唐 ' + (r.rates.tang * 100).toFixed(2) + '% 叛 ' + (r.rates.rebel * 100).toFixed(2) + '% 平 ' + (r.rates.draw * 100).toFixed(2) + '%');
  console.log('   ' + JSON.stringify(r.byWinnerCode));
}
fs.writeFileSync(path.join(__dirname, '..', 'simulation-specialized.json'), JSON.stringify(out, null, 2), 'utf8');
console.log('written simulation-specialized.json');
