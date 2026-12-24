'use strict';
/**
 * go-teach.js —— 中文讲解模块
 *
 * - explainAIMove: AI 每一步棋的通俗讲解（基于事实特征：提子/打吃/逃子/连接/切断/占角/打入/收官等）
 * - evaluatePlayerMove: 玩家落子后的评价（好棋/不错/一般/疑问手/坏棋 + 原因）
 * - situationText: 局势粗估提示（Bouzy 影响力数点，含贴目）
 * - scoringIntro: 数子阶段的引导说明
 *
 * 原则：只陈述引擎计算出的确定事实，估计值一律标注“粗估”。
 */
(function (global) {
  const E = global.GoEngine;
  const { EMPTY, BLACK, WHITE, opp, getGroup, chainsInAtari, isTrueEye, influenceMap, coordName, simulate } = E;

  const cname = c => (c === BLACK ? '黑' : '白');

  function lineOf(size, i) {
    const x = i % size, y = (i / size) | 0;
    return Math.min(x, y, size - 1 - x, size - 1 - y);
  }

  /** 提取一手棋的讲解用特征（game 为落子前局面，i 为着点） */
  function features(game, i) {
    const color = game.turn, enemy = opp(color);
    const sim = game.tryMove(i, color);
    if (!sim.legal) return null;
    const preOwnAtari = chainsInAtari(game.board, game.neighbors, color);
    const preEnemyAtari = chainsInAtari(game.board, game.neighbors, enemy);

    const saved = [];
    for (const ch of preOwnAtari) {
      const gAfter = getGroup(sim.board, game.neighbors, ch.stones[0]);
      if (gAfter.libs.length >= 2) saved.push({ stones: ch.stones, size: ch.stones.length, libs: gAfter.libs.length });
    }
    const stillAtari = [];
    for (const ch of preOwnAtari) {
      const gAfter = getGroup(sim.board, game.neighbors, ch.stones[0]);
      if (gAfter.libs.length <= 1) stillAtari.push(ch);
    }
    const selfAtari = sim.group.libs.length === 1; // 落子后自身仅 1 气（含提子后撞气）

    const newAtaris = [];
    const seenG = new Set();
    for (const nb of game.neighbors[i]) {
      if (sim.board[nb] !== enemy) continue;
      const gE = getGroup(sim.board, game.neighbors, nb);
      if (seenG.has(gE.stones[0])) continue;
      seenG.add(gE.stones[0]);
      const wasAtari = preEnemyAtari.some(p => p.stones[0] === gE.stones[0]);
      if (gE.libs.length === 1 && !wasAtari) {
        let escapeEasy = false;
        const r = simulate(sim.board, game.neighbors, sim.ko2, gE.libs[0], enemy);
        if (r.legal && r.group.libs.length >= 2) escapeEasy = true;
        newAtaris.push({ stones: gE.stones, size: gE.stones.length, coord: coordName(gE.stones[0], game.size), escapeEasy });
      }
    }

    // 错过的提子：此前已打吃的敌链，这手没提且它还在盘上；若其最后一气是当前劫禁点则玩家确实不能提，不算错过
    const missedCaptures = preEnemyAtari.filter(ch =>
      ch.stones.every(s => sim.board[s] === enemy) && ch.libs[0] !== game.koPoint);

    const ownPreChains = new Set();
    for (const nb of game.neighbors[i]) {
      if (game.board[nb] === color) ownPreChains.add(getGroup(game.board, game.neighbors, nb).stones[0]);
    }
    const merges = ownPreChains.size >= 2;
    const ownPreChainCount = ownPreChains.size;

    const enemyPostChains = new Set();
    for (const nb of game.neighbors[i]) {
      if (sim.board[nb] === enemy) enemyPostChains.add(getGroup(sim.board, game.neighbors, nb).stones[0]);
    }
    const cuts = enemyPostChains.size >= 2;

    const fillsOwnEye = isTrueEye(game.board, game.neighbors, game.size, i, color) && sim.captured.length === 0;

    const inf = influenceMap(game.board, game.neighbors, game.size);
    const iv = color === BLACK ? inf[i] : -inf[i];
    const noTactical = sim.captured.length === 0 && saved.length === 0 && newAtaris.length === 0 && !merges && !cuts;
    // 影响力标定：9 路盘 dil=4 时空点 |v| 上限 16，±10 为“明显控制/敌方腹地”阈值
    const fillsOwnSolid = iv > 10 && noTactical;
    const invades = iv < -10 && sim.captured.length === 0;

    const size = game.size, x = i % size, y = (i / size) | 0;
    const line = lineOf(size, i);
    const SC = global.GoAI ? global.GoAI.boardScales(game) : { cornerLimit: 12, endgameAt: 40, earlyLineLimit: 26 };
    const cornerZone = Math.min(x, size - 1 - x) <= 3 && Math.min(y, size - 1 - y) <= 3 && line >= 2;
    let nearEnemyCorner = false, nearOwnCorner = false;
    if (cornerZone) {
      const cx = x < size / 2 ? 0 : size - 1, cy = y < size / 2 ? 0 : size - 1;
      for (let j = 0; j < game.board.length; j++) {
        if (game.board[j] === EMPTY) continue;
        const dx = Math.abs((j % size) - cx), dy = Math.abs(((j / size) | 0) - cy);
        if (dx <= 3 && dy <= 3) {
          if (game.board[j] === enemy) { if (dx <= 2 && dy <= 2) nearEnemyCorner = true; }
          else nearOwnCorner = true;
        }
      }
    }

    return {
      i, sim, color, enemy, coord: coordName(i, size),
      captured: sim.captured, ko2: sim.ko2, saved, stillAtari, selfAtari,
      newAtaris, missedCaptures, merges, ownPreChainCount, cuts, fillsOwnEye,
      iv, fillsOwnSolid, invades, line, cornerZone, nearEnemyCorner, nearOwnCorner,
      moveNumber: game.moveNumber, _sc: SC,
    };
  }


  // 按实际盘面事实讲解；不把启发式估计当成确定地盘或死活结论。
  function advice(game, f) {
    const e=cname(f.enemy);
    if(f.ko2>=0) return '这是劫争，'+e+'棋不能立即回提，需先在别处下一手。';
    if(f.selfAtari){
      const lib=f.sim.group.libs[0];
      const reply=simulate(f.sim.board,game.neighbors,f.ko2,lib,f.enemy);
      return reply.legal && reply.captured.includes(f.i)
        ? e+'棋可考虑在 '+coordName(lib,game.size)+' 提掉这组棋。'
        : '先检查最后一口气，以及对方能否合法提子。';
    }
    if(f.newAtaris.length){
      const n=f.newAtaris[0], g=getGroup(f.sim.board,game.neighbors,n.stones[0]), lib=g.libs[0];
      if(lib!==undefined && simulate(f.sim.board,game.neighbors,f.ko2,lib,f.enemy).legal)
        return e+'棋可以考虑在 '+coordName(lib,game.size)+' 补气，再看是否安全。';
      return '注意这组棋的最后一口气，能否救出仍需计算。';
    }
    if(f.saved.length) return '多了气不代表已经活棋，继续留意连接和逃跑空间。';
    if(f.captured.length) return '检查双方剩余棋子的气和空点归属。';
    if(f.fillsOwnEye) return '通常应保留自己的眼，可以考虑下在别处。';
    if(f.merges) return '检查连成一组后剩余多少气，再考虑进攻。';
    return '先观察附近棋子的气和连接，再决定下一手。';
  }
  function fact(game,f){
    const c=cname(f.color),e=cname(f.enemy);
    if(f.captured.length) return '提掉 '+f.captured.length+' 颗'+e+'子，被提的位置成为空点，归属尚未确定。';
    if(f.selfAtari) return '自己的棋组只剩一口气（撞气），有被提走的危险。';
    if(f.newAtaris.length>=2) return '双打吃：同时让 '+f.newAtaris.length+' 组'+e+'棋只剩一口气；仍要考虑对方反击或同时救棋。';
    if(f.newAtaris.length){
      const n=f.newAtaris[0];
      return '打吃：'+n.coord+' 附近 '+n.size+' 颗'+e+'子只剩一口气（相邻的空点）。';
    }
    if(f.saved.length) return '让原先只剩一口气的 '+f.saved[0].size+' 颗'+c+'子增加到 '+f.saved[0].libs+' 口气，暂时缓解危险。';
    if(f.merges) return '连接了 '+f.ownPreChainCount+' 组'+c+'棋，现在整组有 '+f.sim.group.libs.length+' 口气。';
    if(f.fillsOwnEye) return '填了一个自己的眼（棋块内部的空点），通常会减少自己的气。';
    if(f.cuts) return '落在多组对方棋附近，双方后续连接情况值得关注。';
    if(f.invades) return '按影响力粗估，落点靠近对方势力范围；能否活下来仍需判断。';
    if(f.fillsOwnSolid) return '按影响力粗估，落点靠近己方势力范围，不一定增加地盘。';
    if(f.cornerZone && f.line===2 && f.moveNumber<=f._sc.cornerLimit) return '布局阶段在靠近角落的位置落子，角部通常比较容易围空。';
    return '这手没有发现明显的提子、打吃或救子等战术变化。';
  }
  function explainAIMove(game,move,level){
    if(move.pass || move.i===undefined){
      if(move.reason==='no-legal') return 'AI 停一手：当前未找到合法落点。双方连续停着才进入数子。';
      if(move.reason==='move-limit') return 'AI 停一手：达到练习局手数限制，不代表棋已下完。';
      return 'AI 停一手（虚着）：当前策略没有选到满意落点，不代表盘上没有可下之处。双方连续停着才进入数子。';
    }
    const f=features(game,move.i);
    if(!f) return '这不是合法落点。';
    const detail=fact(game,f);
    return cname(f.color)+'棋下在 '+f.coord+'。'+detail+' 下一步建议：'+advice(game,f);
  }
  function evaluatePlayerMove(game,i){
    const f=features(game,i);
    if(!f){
      const r=game.tryMove(i,game.turn).reason;
      const desc={occupied:'已有棋子',suicide:'落子后无气且无法提子',ko:'劫争禁止立即回提，请先在别处下一手'};
      return {level:'warn',text:'【疑问手】这里不能落子：'+(desc[r]||'不符合规则')+'。'};
    }
    let v='ok', detail=fact(game,f), next=advice(game,f);
    if(f.selfAtari){
      v=f.sim.group.stones.length>=3&&!f.captured.length&&f.ko2<0?'bad':'warn';
      detail=(f.captured.length?'提掉 '+f.captured.length+' 颗对方棋后，':'')+'自己的棋组只剩一口气（撞气），先核对对方是否可以提子。';
    }else if(f.fillsOwnEye){
      v='bad';detail='把自己的眼填掉了，通常会减少气。';next='考虑下在其他地方。';
    }else if(f.captured.length||f.saved.length)v='good';
    else if(f.newAtaris.length||f.merges)v='nice';
    else if(f.stillAtari.length){
      const ch=f.stillAtari[0];v='warn';detail='你在 '+coordName(ch.stones[0],game.size)+' 附近的 '+ch.stones.length+' 颗棋仍只剩一口气。';next='先检查这组棋是否可以延气、连接或反提。';
    }else if(f.missedCaptures.length){
      const ch=f.missedCaptures[0],lib=ch.libs[0],trial=game.tryMove(lib,game.turn);
      if(trial.legal&&trial.captured.some(s=>ch.stones.includes(s))){
        v='warn';detail='对方 '+coordName(ch.stones[0],game.size)+' 附近的一组棋原本只剩一口气。';next='原先可以在 '+coordName(lib,game.size)+' 提掉它；本手是否更好，还要看全局。';
      }
    }
    const title={good:'好棋',nice:'不错',ok:'一般',warn:'疑问手',bad:'坏棋'}[v];
    return {level:v,text:'【'+title+'】你下在 '+f.coord+'。'+detail+' 下一步建议：'+next};
  }
  /** 局势粗估文本 */
  function situationText(game) {
    const inf = influenceMap(game.board, game.neighbors, game.size);
    let b = 0, w = 0;
    for (const v of inf) { if (v > 0) b++; else if (v < 0) w++; }
    const wTotal = w + game.komi;
    const diff = b - wTotal;
    const leader = diff >= 0 ? '黑' : '白';
    return `局势粗估（影响力估算，含贴目 ${game.komi}）：黑约 ${b} 点，白约 ${w} 点 + 贴目 = ${wTotal} 点 → ${leader}方领先约 ${Math.abs(Math.round(diff * 2) / 2)} 点。这是影响力粗估，不是终局数子或胜负判定。空点归属、死活和后续落子仍会改变结果。`;
  }

  /** 数子阶段引导 */
  function scoringIntro(game) {
    const n = game.deadSet.size;
    return `双方连续停着，进入数子阶段。死子要先用红点标记出来（点击棋子切换死/活）${n ? `，AI 已自动预标 ${n} 颗` : ''}。确认后计算：每方的棋子数 + 围住的空点 = 总点数，白棋另加贴目 ${game.komi} 点。`;
  }

  const GoTeach = { features, explainAIMove, evaluatePlayerMove, situationText, scoringIntro, cname };
  global.GoTeach = GoTeach;
  if (typeof module !== 'undefined' && module.exports) module.exports = GoTeach;
})(typeof window !== 'undefined' ? window : globalThis);
