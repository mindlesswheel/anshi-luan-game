/* 安史之乱 · 电子桌游 —— 数据层
 * 数据来源：
 *   《安史之乱桌游.docx》（规则）
 *   《单位.xlsx》（单位）
 *   《卡牌.xlsx》（策略牌 / 命运卡）
 *   《安史之乱游戏地图.png》（地图节点与连线）
 * 坐标 (x, y) 以 1728×1012 的地图原图为基准。
 */
(function (root) {
  'use strict';

  /* ---------------- 地图节点 ---------------- */
  const NODES = [
    { id: 'jiuyuan',   name: '九原',     x: 525,  y: 118 },
    { id: 'shanyu',    name: '单于都护', x: 770,  y: 226 },
    { id: 'yunzhong',  name: '云中',     x: 903,  y: 212 },
    { id: 'fanyang',   name: '范阳',     x: 1120, y: 250 },
    { id: 'pingzhou',  name: '平州',     x: 1340, y: 240 },
    { id: 'yingzhou',  name: '营州',     x: 1448, y: 92 },
    { id: 'shuozhou',  name: '朔州',     x: 866,  y: 322 },
    { id: 'taiyuan',   name: '太原',     x: 830,  y: 468 },
    { id: 'dingzhou',  name: '定州',     x: 1043, y: 372 },
    { id: 'mozhou',    name: '莫州',     x: 1150, y: 358 },
    { id: 'cangzhou',  name: '沧州',     x: 1225, y: 430 },
    { id: 'zhaozhou',  name: '赵州',     x: 1005, y: 462 },
    { id: 'jizhou',    name: '冀州',     x: 1100, y: 470 },
    { id: 'dezhou',    name: '德州',     x: 1180, y: 495 },
    { id: 'bozhou',    name: '博州',     x: 1138, y: 548 },
    { id: 'qizhou',    name: '齐州',     x: 1218, y: 572 },
    { id: 'qingzhou',  name: '青州',     x: 1313, y: 556 },
    { id: 'yanzhou',   name: '兖州',     x: 1198, y: 655 },
    { id: 'songzhou',  name: '宋州',     x: 1080, y: 798 },
    { id: 'xuzhou',    name: '徐州',     x: 1218, y: 828 },
    { id: 'xingzhou',  name: '邢州',     x: 985,  y: 540 },
    { id: 'xiangzhou', name: '相州',     x: 972,  y: 625 },
    { id: 'weizhou',   name: '魏州',     x: 1060, y: 620 },
    { id: 'luzhou',    name: '潞州',     x: 880,  y: 622 },
    { id: 'huazhou',   name: '滑州',     x: 1012, y: 692 },
    { id: 'heyang',    name: '河阳',     x: 878,  y: 720 },
    { id: 'luoyang',   name: '洛阳',     x: 840,  y: 775 },
    { id: 'zhengzhou', name: '郑州',     x: 922,  y: 765 },
    { id: 'bianzhou',  name: '汴州',     x: 985,  y: 768 },
    { id: 'shanzhou',  name: '陕州',     x: 725,  y: 788 },
    { id: 'tongguan',  name: '潼关',     x: 645,  y: 800 },
    { id: 'changan',   name: '长安',     x: 545,  y: 805 },
    { id: 'tongzhou',  name: '同州',     x: 610,  y: 700 },
    { id: 'fuzhou',    name: '鄜州',     x: 580,  y: 640 },
    { id: 'jiangzhou', name: '绛州',     x: 735,  y: 672 },
    { id: 'fenzhou',   name: '汾州',     x: 785,  y: 548 },
    { id: 'lingwu',    name: '灵武',     x: 350,  y: 430 },
    { id: 'xiazhou',   name: '夏州',     x: 545,  y: 430 },
    { id: 'jingzhou',  name: '泾州',     x: 400,  y: 645 },
    { id: 'binzhou',   name: '邠州',     x: 485,  y: 715 },
    { id: 'fengxiang', name: '凤翔',     x: 372,  y: 775 },
    { id: 'dengzhou',  name: '邓州',     x: 820,  y: 925 }
  ];

  /* 连线：[a, b, dashed?]   dashed 表示虚线（不良路况，通过后立刻停止） */
  const EDGES = [
    // 北方
    ['jiuyuan', 'shanyu', 1],
    ['shanyu', 'yunzhong', 1],
    ['yunzhong', 'fanyang', 1],
    ['yunzhong', 'shuozhou', 0],
    ['shuozhou', 'taiyuan', 0],
    ['fanyang', 'pingzhou', 0],
    ['pingzhou', 'yingzhou', 0],
    ['fanyang', 'dingzhou', 0],
    ['fanyang', 'mozhou', 0],
    ['dingzhou', 'mozhou', 0],
    ['dingzhou', 'zhaozhou', 0],
    // 河北
    ['mozhou', 'cangzhou', 0],
    ['mozhou', 'jizhou', 0],
    ['jizhou', 'dezhou', 0],
    ['jizhou', 'bozhou', 0],
    ['cangzhou', 'dezhou', 0],
    ['dezhou', 'bozhou', 0],
    ['dezhou', 'qizhou', 0],
    ['bozhou', 'qizhou', 0],
    ['bozhou', 'weizhou', 0],
    ['qizhou', 'qingzhou', 0],
    ['qizhou', 'yanzhou', 0],
    ['zhaozhou', 'xingzhou', 0],
    ['zhaozhou', 'jizhou', 0],
    ['zhaozhou', 'taiyuan', 1],
    ['xingzhou', 'xiangzhou', 0],
    ['xiangzhou', 'weizhou', 0],
    ['xiangzhou', 'luzhou', 1],
    ['xiangzhou', 'huazhou', 0],
    ['weizhou', 'huazhou', 0],
    ['weizhou', 'yanzhou', 0],
    // 河东 / 中原
    ['taiyuan', 'fenzhou', 0],
    ['taiyuan', 'luzhou', 0],
    ['fenzhou', 'jiangzhou', 0],
    ['luzhou', 'heyang', 1],
    ['heyang', 'luoyang', 0],
    ['heyang', 'xiangzhou', 0],
    ['heyang', 'zhengzhou', 0],
    ['huazhou', 'bianzhou', 0],
    ['yanzhou', 'xuzhou', 0],
    ['xuzhou', 'songzhou', 0],
    ['songzhou', 'bianzhou', 0],
    ['bianzhou', 'zhengzhou', 0],
    ['zhengzhou', 'luoyang', 0],
    ['luoyang', 'shanzhou', 0],
    ['shanzhou', 'tongguan', 0],
    ['tongguan', 'changan', 0],
    ['changan', 'tongzhou', 0],
    ['changan', 'binzhou', 0],
    ['changan', 'fengxiang', 0],
    ['fengxiang', 'binzhou', 0],
    ['binzhou', 'jingzhou', 0],
    ['jingzhou', 'lingwu', 1],
    // 关中 / 西北
    ['xiazhou', 'fuzhou', 1],
    ['fuzhou', 'tongzhou', 0],
    ['fuzhou', 'jiangzhou', 1],
    ['tongzhou', 'jiangzhou', 1],
    ['jiangzhou', 'shanzhou', 1],
    ['luoyang', 'dengzhou', 1]
  ].map(function (e) { return { a: e[0], b: e[1], dashed: !!e[2] }; });

  const NODE_BY_ID = {};
  NODES.forEach(function (n) { NODE_BY_ID[n.id] = n; });

  const ADJ = {};
  NODES.forEach(function (n) { ADJ[n.id] = []; });
  EDGES.forEach(function (e) {
    ADJ[e.a].push({ to: e.b, dashed: e.dashed });
    ADJ[e.b].push({ to: e.a, dashed: e.dashed });
  });

  function edgeBetween(a, b) {
    for (const e of EDGES) {
      if ((e.a === a && e.b === b) || (e.a === b && e.b === a)) return e;
    }
    return null;
  }

  /* ---------------- 单位定义 ---------------- */
  const UNITS = [
    /* 唐朝 */
    { id: 'lilongji',   name: '李隆基', type: 'tang', category: 'general', max: 3, mod: -3, start: 'changan',   troops: 1, rebuild: null, leader: true,  note: '唐玄宗 · 不可重建 · 不可解散' },
    { id: 'liheng',     name: '李亨',   type: 'tang', category: 'general', max: 3, mod: -2, start: null,       troops: 0, rebuild: null, leader: true,  note: '唐肃宗 · 由命运卡「玄宗入蜀」加入 · 不可重建' },
    { id: 'guoziyi',    name: '郭子仪', type: 'tang', category: 'general', max: 4, mod: 2,  start: null,       troops: 0, rebuild: null, note: '由事件「郭子仪」加入 · 不可重建' },
    { id: 'liguangbi',  name: '李光弼', type: 'tang', category: 'general', max: 4, mod: 1,  start: 'taiyuan',  troops: 1, rebuild: null, note: '不可重建' },
    { id: 'huijun',     name: '回纥军', type: 'tang', category: 'general', max: 4, mod: 1,  start: null,       troops: 0, rebuild: null, note: '由事件「回纥军」加入，下一年开始时移除 · 不可重建（唐时称回纥，788 年后改称回鹘）' },
    { id: 'yuchaoen',   name: '鱼朝恩', type: 'tang', category: 'general', max: 4, mod: -1, start: 'changan',  troops: 2, rebuild: 'any', note: '可在任意己方占领地块重建' },
    { id: 'gaoxianzhi', name: '高仙芝', type: 'tang', category: 'general', max: 3, mod: 0,  start: 'luoyang',  troops: 1, rebuild: null, note: '不可重建' },
    { id: 'fengchangqing', name: '封常清', type: 'tang', category: 'general', max: 3, mod: 0, start: 'luoyang', troops: 1, rebuild: null, note: '不可重建' },
    { id: 'geshuhan',   name: '哥舒翰', type: 'tang', category: 'general', max: 3, mod: 0,  start: 'tongguan', troops: 2, rebuild: null, note: '不可重建' },

    /* 叛军 */
    { id: 'anlushan',   name: '安禄山', type: 'rebel', category: 'general', max: 4, mod: 2, start: 'fanyang',  troops: 4, rebuild: null, leader: true, vp: 3, note: '不可重建 · 被消灭时对手获得 3VP' },
    { id: 'shisiming',  name: '史思明', type: 'rebel', category: 'general', max: 4, mod: 1, start: 'yunzhong', troops: 4, rebuild: null, leader: true, vp: 2, note: '不可重建 · 被消灭时对手获得 2VP' },
    { id: 'anqingxu',   name: '安庆绪', type: 'rebel', category: 'general', max: 3, mod: 0, start: null,       troops: 0, rebuild: null, leader: true, note: '由命运卡「弑亲禽兽」加入 · 不可重建' },
    { id: 'shichaoyi',  name: '史朝义', type: 'rebel', category: 'general', max: 3, mod: 0, start: null,       troops: 0, rebuild: null, leader: true, note: '由命运卡「穷途末路」加入 · 不可重建' },
    { id: 'lulong',     name: '范阳兵马使', type: 'rebel', category: 'general', max: 2, mod: 0, start: 'fanyang', troops: 2, rebuild: 'fanyang', note: '可在范阳重建（「卢龙节度使」为平乱后 763 年所设，755 年时称范阳）' },
    { id: 'pinglu',     name: '平卢兵马使', type: 'rebel', category: 'general', max: 2, mod: 0, start: 'pingzhou', troops: 2, rebuild: 'yingzhou', note: '可在营州重建' },
    { id: 'yongwang',   name: '永王',   type: 'rebel', category: 'general', max: 3, mod: -1, start: null,       troops: 0, rebuild: null, note: '由命运卡「永王叛乱」加入 · 不可重建' },

    /* 藩镇 */
    { id: 'fz_weibo',    name: '魏州刺史', type: 'fanzhen', max: 3, mod: 1, start: 'weizhou',   troops: 2, rebuild: 'weizhou',   loyalty: -2, hebei: true },
    { id: 'fz_chengde',  name: '赵州刺史', type: 'fanzhen', max: 3, mod: 0, start: 'zhaozhou',  troops: 2, rebuild: 'zhaozhou',  loyalty: -1, hebei: true },
    { id: 'fz_henghai',  name: '沧州刺史', type: 'fanzhen', max: 3, mod: 0, start: 'cangzhou',  troops: 2, rebuild: 'cangzhou',  loyalty: -1, hebei: true },
    { id: 'fz_yiwu',     name: '定州刺史', type: 'fanzhen', max: 3, mod: 0, start: 'dingzhou',  troops: 2, rebuild: 'dingzhou',  loyalty: -1, hebei: true },
    { id: 'fz_zhaoyi',   name: '潞州刺史', type: 'fanzhen', max: 2, mod: 0, start: 'luzhou',    troops: 1, rebuild: 'luzhou',    loyalty: 0,  hebei: false },
    { id: 'fz_pingyuan', name: '平原太守', type: 'fanzhen', max: 2, mod: 1, start: 'dezhou',    troops: 1, rebuild: 'dezhou',    loyalty: 1,  hebei: true },
    { id: 'fz_xuanwu',   name: '汴州刺史', type: 'fanzhen', max: 2, mod: 0, start: 'bianzhou',  troops: 1, rebuild: 'bianzhou',  loyalty: 0,  hebei: false },
    { id: 'fz_fengxiang',name: '扶风太守', type: 'fanzhen', max: 2, mod: 0, start: 'fengxiang', troops: 1, rebuild: 'fengxiang', loyalty: 1,  hebei: false },
    { id: 'fz_jingyuan', name: '泾州刺史', type: 'fanzhen', max: 1, mod: 0, start: 'jingzhou',  troops: 1, rebuild: 'jingzhou',  loyalty: 1,  hebei: false },
    { id: 'fz_hezhong',  name: '蒲州刺史', type: 'fanzhen', max: 1, mod: 0, start: 'jiangzhou', troops: 1, rebuild: 'jiangzhou', loyalty: 1,  hebei: false },
    { id: 'fz_zhenwu',   name: '单于都护', type: 'fanzhen', max: 2, mod: 0, start: 'shanyu',    troops: 1, rebuild: 'shanyu',    loyalty: 0,  hebei: false },
    { id: 'fz_wuning',   name: '徐州刺史', type: 'fanzhen', max: 2, mod: 0, start: 'xuzhou',    troops: 1, rebuild: 'xuzhou',    loyalty: 0,  hebei: false },
    { id: 'fz_ziqing',   name: '青州刺史', type: 'fanzhen', max: 2, mod: 0, start: 'qingzhou',  troops: 1, rebuild: 'qingzhou',  loyalty: 0,  hebei: false },
    { id: 'fz_xiasui',   name: '夏州刺史', type: 'fanzhen', max: 2, mod: 0, start: 'xiazhou',   troops: 1, rebuild: 'xiazhou',   loyalty: 0,  hebei: false }
  ];

  /* ---------------- 策略牌 ---------------- */
  const STRATEGY = {
    /* 唐朝 */
    shoujian: {
      id: 'shoujian', side: 'tang', name: '坚守', ap: 2, copies: 2,
      text: '指定一场战斗，敌方命中数减二，影响撤退判定。'
    },
    yaoyi: {
      id: 'yaoyi', side: 'tang', name: '徭役', ap: 2, copies: 2,
      text: '获得3兵力以增加或重建。'
    },
    qiangxingjun: {
      id: 'qiangxingjun', side: 'tang', name: '强行军', ap: 3, copies: 1,
      text: '使同一地块的己方单位一起移动三个地块，或一个己方单位移动五个地块。'
    },
    qixi: {
      id: 'qixi', side: 'tang', name: '奇袭', ap: 2, copies: 1,
      text: '立刻结算一个地块的战斗。'
    },
    zhongchen: {
      id: 'zhongchen', side: 'tang', name: '中臣', ap: 1, copies: 1,
      text: '进行一场行动点为三的劝说。'
    },
    yuzhi: {
      id: 'yuzhi', side: 'tang', name: '御旨', ap: 2, copies: 1,
      text: '进行两场行动点为二的劝说。'
    },
    gaoguan: {
      id: 'gaoguan', side: 'tang', name: '高官厚禄', ap: 3, copies: 1,
      text: '进行一场行动点为四的劝说（可以立刻将该藩镇的状态变为加入己方阵营）。'
    },
    chetui: {
      id: 'chetui', side: 'tang', name: '撤退', ap: 1, copies: 1,
      text: '将一个对峙地块中的己方单位移动至相邻己方占领地块（必须要有，否则无法作为事件打出）。'
    },
    huijun: {
      id: 'huijun', side: 'tang', name: '回纥军', ap: 2, copies: 1, permanentEvent: true,
      text: '失去3VP，将回纥军（满兵力）放置在长安或单于都护（无论长安或单于都护是否己方控制），在下一年开始时移除。（作为事件打出时移出游戏）'
    },
    guoziyi: {
      id: 'guoziyi', side: 'tang', name: '郭子仪', ap: 3, copies: 1, permanentEvent: true,
      text: '将郭子仪（满兵力）放置在己方控制的灵武或九原（必须要有，否则无法作为事件打出）。（作为事件打出时移出游戏）'
    },
    zhangxun: {
      id: 'zhangxun', side: 'tang', name: '张巡', ap: 1, copies: 1, permanentEvent: true,
      text: '指定一场战斗，敌方命中数减三，影响撤退判定。（作为事件打出时移出游戏）'
    },
    yanzhenqing: {
      id: 'yanzhenqing', side: 'tang', name: '颜真卿', ap: 2, copies: 1, permanentEvent: true,
      text: '进行两场行动点为二的劝说（对象是河北藩镇），然后进行一次行动点为二的移动。（作为事件打出时移出游戏）'
    },
    huainan: {
      id: 'huainan', side: 'tang', name: '淮南赋税', ap: 2, copies: 1,
      text: '抽一张牌，然后作为二行动点使用。'
    },
    lijian: {
      id: 'lijian', side: 'tang', name: '离间', ap: 1, copies: 1,
      text: '随机选择叛军的一张手牌，弃之。'
    },

    jijie: {
      id: 'jijie', side: 'tang', name: '集结', ap: 2, copies: 2,
      text: '指定任意两个己方藩镇，将其移动至任意己方占领地块。'
    },

    /* 叛军 */
    qingjunce: {
      id: 'qingjunce', side: 'rebel', name: '清君侧', ap: 4, copies: 1, permanentEvent: true,
      text: '激活安禄山及其所有在同一地块的单位，移动四个地块，所经过的地块的藩镇会加入叛军，并可以一起移动。（第一年必定抽取，作为事件打出时移出游戏）'
    },
    hebeirenshi: {
      id: 'hebeirenshi', side: 'rebel', name: '河北人士', ap: 3, copies: 2, permanentEvent: true,
      text: '进行三场行动点为三的劝说（对象是河北藩镇）。（作为事件打出时移出游戏）'
    },
    menggong: {
      id: 'menggong', side: 'rebel', name: '猛攻', ap: 2, copies: 2,
      text: '指定一场战斗，己方命中数加二，影响撤退判定。'
    },
    qiangxi: {
      id: 'qiangxi', side: 'rebel', name: '强袭', ap: 3, copies: 2,
      text: '使同一地块的己方单位一起移动三个地块，或一个己方单位移动五个地块。'
    },
    tupo: {
      id: 'tupo', side: 'rebel', name: '突破', ap: 2, copies: 2, permanentEvent: true,
      text: '立刻结算一个地块的战斗，然后进行一次行动点为二的移动。（作为事件打出时移出游戏）'
    },
    lueduo: {
      id: 'lueduo', side: 'rebel', name: '掠夺', ap: 1, copies: 2,
      text: '如果控制洛阳，获得3VP。'
    },
    beizhen: {
      id: 'beizhen', side: 'rebel', name: '北镇军团', ap: 2, copies: 1, permanentEvent: true,
      text: '获得4兵力以增加或重建。（作为事件打出时移出游戏）'
    },
    weixia: {
      id: 'weixia', side: 'rebel', name: '威吓', ap: 2, copies: 1, permanentEvent: true,
      text: '唐朝玩家立刻失去3兵力，由其分配损失。（作为事件打出时移出游戏）'
    },
    weibi: {
      id: 'weibi', side: 'rebel', name: '威逼利诱', ap: 2, copies: 1,
      text: '进行一场行动点为三的劝说（可以立刻将该藩镇的状态变为加入己方阵营）。'
    },
    hunluan: {
      id: 'hunluan', side: 'rebel', name: '混乱', ap: 1, copies: 1, permanentEvent: true,
      text: '无。（作为事件打出时移出游戏）'
    },
    tieji: {
      id: 'tieji', side: 'rebel', name: '铁骑', ap: 1, copies: 1, permanentEvent: true,
      text: '进行一次行动点为二的移动，然后立刻结算一场战斗。（作为事件打出时移出游戏）'
    },
    yexin: {
      id: 'yexin', side: 'rebel', name: '野心', ap: 3, copies: 1,
      text: '无。'
    },
    jijie_rebel: {
      id: 'jijie_rebel', side: 'rebel', name: '集结', ap: 2, copies: 1,
      text: '指定任意两个己方藩镇，将其移动至任意己方占领地块。'
    }
  };

  /* ---------------- 命运卡 ---------------- */
  const FATE = [
    { id: 'jingzhong', name: '京中骚乱', text: '本年唐朝少抽一张策略牌。' },
    { id: 'panniunluan', name: '叛军内乱', text: '本年叛军少抽一张策略牌。' },
    { id: 'xuanzongru', name: '玄宗入蜀', text: '若李隆基还在场上，移除之，唐朝获得1VP，将李亨（1兵力）放置在灵武；若李隆基已不在场上或灵武非唐朝占领，唐朝失去3VP，将李亨放置在一个距离长安最近的己方地块。' },
    { id: 'shiqin', name: '弑亲禽兽', text: '若安禄山还在场上，移除之，将安庆绪（满兵力）放置在范阳；若安禄山已不在场上或范阳非叛军占领，叛军失去3VP，将安庆绪放置在一个距离范阳最近的己方地块。' },
    { id: 'qiongtu', name: '穷途末路', text: '若史思明还在场上，移除之，将史朝义（满兵力）放置在范阳；若史思明已不在场上或范阳非叛军占领，叛军失去2VP，将史朝义放置在一个距离范阳最近的己方地块。' },
    { id: 'duizhi1', name: '对峙', text: '无效果。' },
    { id: 'duizhi2', name: '对峙', text: '无效果。' },
    { id: 'jihuang', name: '饥荒', text: '本年，双方征兵时行动点减一。' },
    { id: 'dizhen', name: '地震', text: '本年，双方征兵时行动点减一。' },
    { id: 'maweiyi', name: '马嵬驿', text: '若李隆基还在场上，并且不位于长安，抽一张策略牌并弃掉，然后失去等同于其行动点的VP。' },
    { id: 'guohaodayan', name: '国号大燕', text: '直到本回合末，若叛军占领洛阳，获得3VP。' },
    { id: 'yongwangpan', name: '永王叛乱', text: '投掷一个六面骰，若为4、5、6，则由叛军玩家决定将永王（满兵力）放置于邓州或徐州。' },
    { id: 'yangguozhong', name: '杨国忠', text: '若李隆基还在场上，本年唐朝少抽一张策略牌。' },
    { id: 'ersheng', name: '二圣宾天', text: '玄宗、肃宗先后驾崩，代宗（李豫）即位。若李隆基、李亨仍在场上，将其移除；唐朝失去 1VP。' },
    { id: 'tufan', name: '吐蕃入寇', text: '吐蕃乘虚攻入长安，唐代宗出奔陕州。唐朝失去 2VP。' }
  ];

  const YEAR_INFO = [
    { year: 755, era: '天宝十四载', note: '安禄山以讨杨国忠为名，自范阳起兵，河北诸郡多陷。' },
    { year: 756, era: '至德元载', note: '安禄山称大燕皇帝；潼关失守、玄宗奔蜀，马嵬驿之变；李亨于灵武即位。' },
    { year: 757, era: '至德二载', note: '安庆绪杀安禄山；唐借回纥兵收复两京；永王李璘败亡。' },
    { year: 758, era: '乾元元年', note: '唐廷以九节度使围安庆绪于邺城（相州）。' },
    { year: 759, era: '乾元二年', note: '史思明败唐军于邺、杀安庆绪，复取洛阳，称大燕皇帝。' },
    { year: 760, era: '上元元年', note: '唐与史思明在河阳、怀州一线反复争夺。' },
    { year: 761, era: '上元二年', note: '史朝义杀史思明；唐军邙山战败。' },
    { year: 762, era: '宝应元年', note: '玄宗、肃宗先后崩，代宗即位；再借回纥兵收复洛阳。' },
    { year: 763, era: '广德元年', note: '史朝义败亡自杀，安史之乱平息；吐蕃乘虚攻入长安。' }
  ];

  // 编年命运表：按历史年份安排事件卡（同一年的多张按顺序结算）
  const YEAR_FATE = {
    755: ['yangguozhong'],
    756: ['guohaodayan', 'maweiyi', 'xuanzongru'],
    757: ['shiqin', 'yongwangpan'],
    758: ['jingzhong'],
    759: ['panniunluan'],
    760: ['jihuang'],
    761: ['qiongtu'],
    762: ['ersheng'],
    763: ['tufan']
  };

  root.GameData = {
    NODES: NODES,
    NODE_BY_ID: NODE_BY_ID,
    EDGES: EDGES,
    ADJ: ADJ,
    UNITS: UNITS,
    STRATEGY: STRATEGY,
    FATE: FATE,
    YEAR_INFO: YEAR_INFO,
    YEAR_FATE: YEAR_FATE,
    edgeBetween: edgeBetween
  };
})(typeof window !== 'undefined' ? window : globalThis);
