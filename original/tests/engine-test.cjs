const path = require('path');
require(path.join(__dirname, '..', 'js', 'data.js'));
require(path.join(__dirname, '..', 'js', 'engine.js'));
const D = globalThis.GameData, E = globalThis.GameEngine;

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + msg); } }

const S = E.newGame();
ok(D.NODES.length === 42, '42 nodes, got ' + D.NODES.length);
ok(E.controls(S, 'fanyang') === 'rebel', 'fanyang rebel');
ok(E.controls(S, 'yingzhou') === 'rebel', 'yingzhou rebel');
ok(E.controls(S, 'yunzhong') === 'rebel', 'yunzhong rebel');
ok(E.controls(S, 'pingzhou') === 'rebel', 'pingzhou rebel');
ok(E.controls(S, 'changan') === 'tang', 'changan tang');
// control after initial units: taiyuan has tang unit => tang
ok(E.controls(S, 'taiyuan') === 'tang', 'taiyuan tang');

// unit states
const li = E.findUnit(S, 'lilongji');
ok(li.alive && li.node === 'changan' && li.troops === 1, 'lilongji start');
ok(!E.findUnit(S, 'liheng').alive, 'liheng not alive');
ok(E.findUnit(S, 'fz_weibo').align === 0, 'weibo neutral');
ok(E.findUnit(S, 'anlushan').troops === 4, 'anlushan 4 troops');

// reachable from taiyuan for liguangbi (limit 3)
const lg = E.findUnit(S, 'liguangbi');
const reach = E.reachable(S, lg, 3);
const keys = Array.from(reach.keys()).sort();
console.log('reachable from taiyuan (3):', keys.map(k=>D.NODE_BY_ID[k].name).join(','));
ok(reach.has('fenzhou') && reach.has('jiangzhou'), 'reaches fenzhou & jiangzhou (solid path)');
ok(reach.has('zhaozhou'), 'reaches zhaozhou via dashed (stop)');
ok(!reach.has('dingzhou'), 'cannot reach dingzhou within 3 (dashed zhaozhou blocks)');
// pathPrev chain
let dest = 'jiangzhou'; let cur = dest; let chain=[cur]; let guard=0;
while (cur !== 'taiyuan' && guard++<20) { cur = reach.get(cur).prev; chain.unshift(cur); }
console.log('path taiyuan->jiangzhou:', chain.map(k=>D.NODE_BY_ID[k].name).join(' -> '));
ok(chain.length === 3, 'path length 3');

// persuasion: set RNG so roll=1 (always success)
E.RNG.rnd = () => 0; // floor(0*6)+1=1
let wb = E.findUnit(S, 'fz_weibo');
let res = E.persuade(S, 'rebel', 2, wb);
ok(res.success && wb.align === -1, 'rebel persuade weibo neutral -> rebel on roll 1');
res = E.persuade(S, 'tang', 2, wb);
ok(res.success && wb.align === 0, 'tang persuade weibo rebel -> neutral on roll 1');
res = E.persuade(S, 'tang', 2, wb);
ok(res.success && wb.align === 1, 'tang persuade weibo neutral -> tang on roll 1');
ok(E.unitOwner(wb) === 'tang', 'weibo now tang');
E.RNG.rnd = () => 5/6 + 0.01; // floor(0.84*6)+1 = 6 -> always fail
let wb2 = E.findUnit(S, 'fz_chengde');
res = E.persuade(S, 'tang', 4, wb2);
ok(!res.success, 'roll 6 always fail even threshold large');

// battle test: make a controlled duel
E.RNG.rnd = () => 0.999; // die 6; 6+mod>=5 for mod>= -1 -> hit except mod<-1
const S2 = E.newGame();
const testNode = 'luoyang';
// put a tang and a rebel unit at luoyang
const gc = E.findUnit(S2, 'gaoxianzhi'); // at luoyang troops1 mod0
const an = E.findUnit(S2, 'anlushan'); an.node = testNode; an.troops = 4;
E.recomputeControl(S2);
ok(E.isContested(S2, testNode), 'luoyang contested');
E.RNG.rnd = () => 0.99; // all dice=6 => 高仙芝 1 die +0 -> 6>=5 hit; anlushan 4 dice +2 -> all hit => 4 hits
const r = E.battleRound(S2, testNode);
console.log('battle r:', JSON.stringify({th:r.tangHits, rh:r.rebelHits, after:r.tangAfter, ra:r.rebelAfter, deaths:r.deaths}));
ok(r.tangHits === 2, 'tang hits 2 (two 1-troop units), got ' + r.tangHits);
ok(r.rebelHits === 4, 'rebel hits 4, got ' + r.rebelHits);
ok(E.findUnit(S2, 'gaoxianzhi').alive === false, 'gaoxianzhi died (losses=4>1)');
ok(E.findUnit(S2, 'anlushan').troops === 2, 'anlushan lost 2 troops, got ' + E.findUnit(S2, 'anlushan').troops);

// supply test
const S3 = E.newGame();
const wb3 = E.findUnit(S3, 'fz_weibo'); wb3.node = 'taiyuan'; wb3.troops = 1;
E.supplyReturnFanzhen(S3);
ok(wb3.node === 'weizhou', 'fanzhen returned home');
ok(wb3.troops === 2, 'fanzhen +1 troop');
console.log('weibo after supply', wb3.node, wb3.troops);

// three cities check
const S4 = E.newGame();
S4.regions.changan.owner = 'tang';
S4.regions.luoyang.owner = 'tang';
S4.regions.fanyang.owner = 'tang';
// quick hack: use check via cleaning units? checkThreeCities uses controls which checks contested; these regions uncontested but units make control override only via functions? controls just reads region fields
ok(E.checkThreeCities(S4) && E.checkThreeCities(S4).winner === 'tang', 'three cities tang');

// 将领 VP：安禄山 3VP、史思明 2VP —— 被消灭时对手（唐朝）获得
const S5 = E.newGame();
ok(E.findUnit(S5, 'anlushan').vp === 3, 'anlushan has 3 VP');
ok(E.findUnit(S5, 'shisiming').vp === 2, 'shisiming has 2 VP');
const al = E.findUnit(S5, 'anlushan');
const vBefore = S5.vp.tang;
E.applyLosses([al], 4, 'battle', S5);
ok(!al.alive, 'anlushan eliminated');
ok(S5.vp.tang === vBefore + 3, 'Tang gains 3 VP on An Lushan elimination, got ' + S5.vp.tang);
const ss = E.findUnit(S5, 'shisiming');
E.applyLosses([ss], 4, 'battle', S5);
ok(S5.vp.tang === vBefore + 5, 'Tang gains +2 more for Shi Siming, got ' + S5.vp.tang);
const S6 = E.newGame();
const al6 = E.findUnit(S6, 'anlushan');
const v6 = S6.vp.tang;
E.awardKillVP(S6, al6, 'disband');
ok(S6.vp.tang === v6, 'disband does not grant general VP');

console.log('\nPASS ' + pass + '  FAIL ' + fail);
process.exit(fail ? 1 : 0);
