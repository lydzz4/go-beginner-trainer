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

  /** AI 每步讲解。move = {i} 或 {pass:true, reason} */
  function explainAIMove(game, move, level) {
    if (move.pass || move.i === undefined) {
      const r = move.reason || '';
      if (r === 'no-legal') return '盘上已经没有可以落子的点，只能停一手（虚着）。';
      if (r === 'follow-pass') return '对方停了一手，盘上也没有能占便宜的地方了，AI 也停一手。双方都停着就终局数子。';
      if (r === 'move-limit') return 'AI 觉得这局已经下得很长了，先停一手。你也可以点「新对局」重新开始一盘。';
      return 'AI 停一手（虚着）：盘面上已经没有能增加地盘的点——再下只会白费一手棋。双方都停着就进入数子。';
    }
    const f = features(game, move.i);
    if (!f) return '（AI 选择了一手棋。）';
    const c = cname(f.color), e = cname(f.enemy);
    let text = '';

    if (f.captured.length > 0) {
      const n = f.captured.length;
      if (n >= 3) text = `${c}棋下在 ${f.coord}，一口气提掉了 ${n} 颗${e}子——这块棋早就被围得只剩最后一口气，现在彻底没气了。提子是最实在的收获，这几颗子直接变成${c}棋的地盘。`;
      else if (n === 2) text = `${c}棋下在 ${f.coord}，把 2 颗${e}子一起提掉，收获不小！被提的子从棋盘上拿掉，这里就是${c}棋的地盘了。`;
      else text = `${c}棋下在 ${f.coord}，把那颗${e}子提掉了。被提的子从棋盘上拿掉，这里变成了${c}棋的地盘。`;
      if (f.ko2 >= 0) text += `另外注意：这一手是“提劫”，按规则${e}方不能马上回提，必须先在别处下一手（找劫材）。`;
      text += ` 下一步打算：提子后这一带变厚实了，可以借势往边上开拆，或者相机打入对方阵地。`;
      return text;
    }

    if (f.selfAtari && level === 1) {
      return `${c}棋下在 ${f.coord}——这一手下完自己只剩一口气，是个失误，下一手就会被提掉。（入门级 AI 会犯错，抓住机会！）`;
    }

    if (f.newAtaris.length >= 2) {
      return `双打吃！${f.coord} 这一手同时打吃两块${e}棋——对方一次只能救一块，另一块下一手就能提掉。 下一步打算：别急着提，先看它怎么应，再决定吃哪边还是脱先占大场。`;
    }

    if (f.saved.length > 0) {
      const sv = f.saved[0];
      return `这一手把刚才只剩一口气的${c}棋（${sv.size} 颗子）接了出去，现在有了 ${sv.libs} 口气，暂时安全了。被打吃的棋要第一时间处理，这是基本功。 下一步打算：气多了之后，可以反过来打吃周围孤立的${e}棋，或者继续往外跑。`;
    }

    if (f.newAtaris.length === 1) {
      const na = f.newAtaris[0];
      let t = `打吃：这一手让 ${na.coord} 附近那块 ${na.size} 颗子的${e}棋只剩最后一口气。对方要么逃跑、要么连接、要么反打一手，不然下一手就会被提掉。`;
      if (!na.escapeEasy) t += `这块棋延一口气后还是会被打吃，想逃出去并不容易。`;
      t += na.escapeEasy
        ? ` 下一步打算：对方多半会往外逃，逃的时候顺势把外围围厚，或者先脱先占别的大场。`
        : ` 下一步打算：这块棋基本逃不掉——对方不管，下一手就提；它来救，就顺势攻击周围。`;
      return t;
    }

    if (f.merges) {
      return `连接：这一手把 ${f.ownPreChainCount} 块${c}棋连成一体，气变多了，也不容易被切断。把弱棋连厚实是稳妥的下法。 下一步打算：连成一体后没有断点，可以放心往外面发展，这块棋暂时不用再操心了。`;
    }

    if (f.cuts) {
      return `切断！这一手下在${e}棋两块棋中间，把它们隔开了。接下来两块棋都得各自处理，${e}棋两边忙。 下一步打算：两边轮流施加压力，让对方顾此失彼；它补哪边，另一边就是你的机会。`;
    }

    if (f.invades) {
      return `打入：这一手下进了${e}棋的势力范围，目的是不让对方把空围完。能不能活出来是关键——活了就破掉不少地盘。 下一步打算：要么就地做眼求活，要么等机会连回大部队，别轻易放弃。`;
    }

    if (f.fillsOwnSolid) {
      return `这一手棋下在了${c}棋自己围住的空里——数子法下这样下不会增加地盘，等于白费一手，一般应下在别处或停一手。${level === 1 ? '（入门 AI 偶尔会随手，这就是你的机会。）' : ''}`;
    }

    if (f.cornerZone && f.moveNumber <= f._sc.cornerLimit) {
      if (f.nearEnemyCorner) return `挂角：贴着对方在角上的棋下，不让它舒服地把角围完。角上最容易出实地，布局阶段要抢先占角。 下一步打算：对方应对之后，可以借劲往边上开拆，或者继续压过去取外势。`;
      if (f.nearOwnCorner) return `守角：把自己角上的棋补厚实，稳稳地把角上地盘收进囊中。 下一步打算：角围稳了，接下来把重心转到边上或中腹。`;
      return `占角：布局先抢角——角上用最少的子围最多的空，${f.coord} 是角上的好点。 下一步打算：接下来可以沿着边往两边开拆，把角上的实地连出去。`;
    }

    if (f.moveNumber >= f._sc.endgameAt && f.line <= 3) {
      return `收官：大块的地盘都占得差不多了，这手棋在边界上再抠一点。别小看这些小地方——盘面接近时它们能决定胜负。 下一步打算：继续挑盘面上最大的那处官子下。`;
    }

    if (f.line >= 2) {
      return `这手棋向开阔的地方发展，把棋下得舒展一些——先占大场，方便以后围空和做眼。 下一步打算：先占住这处大场，再根据对方的动向决定攻守。`;
    }

    if (level === 1) {
      return `${c}棋随手下了 ${f.coord}，没有明显的战术目的。入门级的 AI 就是这个水平——看到它的漏洞，就抓住机会惩罚它！`;
    }
    return `${c}棋下在 ${f.coord}，是一手平稳的行棋。`;
  }

  /** 玩家落子评价（game 为落子前局面）。返回 {level, text} */
  function evaluatePlayerMove(game, i) {
    const f = features(game, i);
    if (!f) return { level: 'warn', text: '【疑问手】这里不能落子哦。' };
    const e = cname(f.enemy);
    const notes = [];
    let verdict = 'ok'; // ok < nice < good / ok < warn < bad

    const rank = { ok: 0, nice: 1, warn: 1.5, good: 2, bad: 2.5 };
    const setVerdict = v => { if (v === 'bad' || v === 'good' || (rank[v] > rank[verdict])) verdict = v; };

    if (f.captured.length > 0) {
      const n = f.captured.length;
      notes.push(n >= 2 ? `提掉 ${n} 颗${e}子，实打实的收获` : `提掉 1 颗${e}子`);
      setVerdict('good');
    }
    if (f.saved.length > 0) {
      notes.push(`先救只剩一口气的棋（${f.saved[0].size} 颗子），处理了最紧急的问题`);
      setVerdict('good');
    }
    if (f.newAtaris.length >= 2) {
      notes.push('双打吃！对方一次只能救一块');
      setVerdict('good');
    } else if (f.newAtaris.length === 1) {
      notes.push(`打吃对方一块 ${f.newAtaris[0].size} 颗子的棋${f.newAtaris[0].escapeEasy ? '（对方还能逃）' : '（对方很难逃出去）'}`);
      setVerdict('nice');
    }
    if (f.merges) {
      notes.push('把两块棋连接起来，更安全了');
      setVerdict('nice');
    }
    if (f.cuts) {
      notes.push('切断对方，让两边棋都要处理');
      setVerdict('nice');
    }
    if (f.selfAtari) {
      if (f.captured.length > 0) {
        notes.push(`提掉 ${f.captured.length} 颗${e}子后自己只剩一口气，对方一手就能全提回去（除非提的是大龙且算清了转换，否则不划算）`);
        verdict = 'warn';
      } else {
        const big = f.sim.group.stones.length >= 3;
        notes.push(big
          ? `这手把自己 ${f.sim.group.stones.length} 颗子的棋撞得只剩一口气，对方下一手就能全部提掉`
          : '这手棋把自己下到只剩一口气（撞气），容易被提，一般不这么下');
        setVerdict(big ? 'bad' : 'warn');
      }
    }
    if (f.fillsOwnEye) {
      notes.push('把自己的眼填掉了——眼是棋的命根子，填眼等于自己紧自己的气');
      setVerdict('bad');
    }
    if (f.missedCaptures.length > 0) {
      const ch = f.missedCaptures[0];
      notes.push(`对方一块 ${ch.stones.length} 颗子的棋（${coordName(ch.stones[0], game.size)}）只剩一口气，你本来可以提掉它`);
      setVerdict('warn');
    }
    if (f.stillAtari.length > 0) {
      const ch = f.stillAtari[0];
      notes.push(`你还有一块 ${ch.stones.length} 颗子的棋（${coordName(ch.stones[0], game.size)}）只剩一口气没处理，通常要先救它`);
      setVerdict('warn');
    }
    if (f.fillsOwnSolid) {
      notes.push('这一点在自己围住的空里：数子法下这手不会增加地盘，等于白费一手，可以下别处或停一手');
      setVerdict('warn');
    }
    if (f.line === 0 && f.moveNumber < f._sc.earlyLineLimit && f.captured.length === 0 && f.saved.length === 0 && verdict === 'ok') {
      notes.push('一线（贴着边的第一路）此刻价值很小，一般留到最后收官再下');
      setVerdict('warn');
    }

    const title = { good: '好棋', nice: '不错', ok: '一般', warn: '疑问手', bad: '坏棋' }[verdict];
    let text = `【${title}】你下在 ${f.coord}`;
    if (notes.length) text += '：' + notes.join('；') + '。';
    else {
      // 无显著特征时按粗估增量给结论
      const pre = GoAI.evalFor(game, game.board, f.color);
      const after = GoAI.evalFor(game, f.sim.board, f.color);
      const d = after - pre;
      if (d >= 2) text += `：稳稳地占住了地盘（粗估约 ${Math.round(d)} 点），不错的方向。`;
      else if (d >= 0.5) text += '：占到了一些地盘，方向没问题。';
      else if (d >= -0.2) text += '：这手棋影响不大，可以找更大的地方下。';
      else text += '：这一手几乎没有收获（粗估为负），可能下小了或者下重了。';
    }
    return { level: verdict, text };
  }

  /** 局势粗估文本 */
  function situationText(game) {
    const inf = influenceMap(game.board, game.neighbors, game.size);
    let b = 0, w = 0;
    for (const v of inf) { if (v > 0) b++; else if (v < 0) w++; }
    const wTotal = w + game.komi;
    const diff = b - wTotal;
    const leader = diff >= 0 ? '黑' : '白';
    return `局势粗估（影响力估算，含贴目 ${game.komi}）：黑约 ${b} 点，白约 ${w} 点 + 贴目 = ${wTotal} 点 → ${leader}方领先约 ${Math.abs(Math.round(diff * 2) / 2)} 点。仅供参考：还没死透的棋按现状估算。`;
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
