'use strict';
/**
 * go-ai.js —— 三档难度的围棋 AI（均面向初学者，有实际棋力差异）
 *
 * L1 入门：只在 70% 的情况下抓最明显的提子、50% 的情况下逃要子，
 *          其余按轻微位置偏好随机落子；不算棋、常漏机会、会犯错。
 * L2 初级：完整战术启发（提子/逃子/打吃/双打/连接/切断/避免自紧气/不填自己的眼）
 *          + 位置启发（占角/开拆/一线惩罚/影响力惩罚），软性选择（会犯错但大体合理）。
 * L3 进阶：在 L2 基础上增加征子/逃子读取（readLadder）与 Bouzy 数子粗评估，
 *          低温度选择，接近自身水平的最优。
 */
(function (global) {
  const E = global.GoEngine;
  const { EMPTY, BLACK, WHITE, opp, getGroup, allChains, chainsInAtari, isTrueEye, simulate, influenceMap, bensonPassAlive } = E;

  // ---------- 通用工具 ----------

  /** 确定性随机源（测试用） */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Reuse the engine's conservative Benson pass-alive classification.
   * Only protect SMALL empty regions bounded entirely by pass-alive stones.
   * Larger, disputed, or mixed-boundary spaces remain playable (including
   * invasions); never mark an unknown group dead just because it is surrounded.
   */
  function settledPoints(game, color) {
    const { board, neighbors, size } = game;
    const alive = bensonPassAlive(board, neighbors, size, color);
    const result = new Set();
    if (!alive.size) return result;
    const seen = new Uint8Array(board.length);
    for (let i = 0; i < board.length; i++) {
      if (seen[i] || board[i] !== EMPTY) continue;
      const pts = [i], boundary = new Set();
      seen[i] = 1;
      for (let k = 0; k < pts.length; k++) {
        for (const nb of neighbors[pts[k]]) {
          if (board[nb] === EMPTY) {
            if (!seen[nb]) { seen[nb] = 1; pts.push(nb); }
          } else boundary.add(nb);
        }
      }
      if (pts.length <= 9 && boundary.size &&
          [...boundary].every(p => board[p] === color && alive.has(p))) {
        for (const p of pts) result.add(p);
      }
    }
    return result;
  }

  /** All legal points, with non-capturing settled-area moves flagged. */
  function legalMovesFiltered(game) {
    const color = game.turn;
    const ownSettled = settledPoints(game, color);
    const enemySettled = settledPoints(game, opp(color));
    const out = [];
    for (let i = 0; i < game.board.length; i++) {
      if (game.board[i] !== EMPTY) continue;
      const sim = simulate(game.board, game.neighbors, game.koPoint, i, color);
      if (!sim.legal) continue;
      const eyeFill = isTrueEye(game.board, game.neighbors, game.size, i, color) && sim.captured.length === 0;
      out.push({ i, sim, eyeFill, settledWaste: !sim.captured.length && (ownSettled.has(i) || enemySettled.has(i)) });
    }
    return out;
  }

  /** 各类阶段门槛随盘面面积缩放（9 路基准，13/19 路等比放大） */
  function boardScales(game) {
    const f = (game.size * game.size) / 81;
    return {
      f,
      openLimit: Math.round(10 * f),        // 开局占角加分窗口
      cornerLimit: Math.round(12 * f),      // 讲解“占角”窗口
      endgameAt: Math.round(40 * f),        // 讲解“收官”起点
      passGateL2: Math.max(20, Math.round(20 * f)),
      passGateL3: Math.max(24, Math.round(24 * f)),
      followAt: Math.max(30, Math.round(30 * f)),
      earlyLineLimit: Math.round(26 * f),   // 一线惩罚窗口
      moveLimit: game.size <= 9 ? 150 : game.size <= 13 ? 300 : 500,
    };
  }

  function minDistToColor(board, size, i, color) {
    const x = i % size, y = (i / size) | 0;
    let best = 99;
    for (let j = 0; j < board.length; j++) {
      if (board[j] !== color) continue;
      const dx = Math.abs((j % size) - x), dy = Math.abs(((j / size) | 0) - y);
      if (dx + dy < best) best = dx + dy;
    }
    return best;
  }

  /** 路数：0=一线（贴边），越大越靠中腹 */
  function lineOf(size, i) {
    const x = i % size, y = (i / size) | 0;
    return Math.min(x, y, size - 1 - x, size - 1 - y);
  }

  /** 数值稳定的 softmax 抽选（scored: [{item, s}] 已降序） */
  function softmaxPick(scored, tau, rng) {
    if (!scored.length) return null;
    const mx = Math.max(...scored.map(x => x.s));
    const ws = scored.map(x => Math.exp((x.s - mx) / tau));
    let total = 0;
    for (const w of ws) total += w;
    let r = rng() * total;
    for (let k = 0; k < scored.length; k++) { r -= ws[k]; if (r <= 0) return scored[k].item; }
    return scored[0].item;
  }

  function weightedPick(items, weightFn, rng) {
    let total = 0;
    const ws = items.map(it => { const w = Math.max(1e-6, weightFn(it)); total += w; return w; });
    let r = rng() * total;
    for (let k = 0; k < items.length; k++) { r -= ws[k]; if (r <= 0) return items[k]; }
    return items[items.length - 1];
  }

  // ---------- 战术特征 ----------

  /**
   * 对着点 i 提取战术特征（game 为当前局面，m = {i, sim}）。
   */
  function moveTactics(game, m) {
    const color = game.turn, enemy = opp(color);
    const sim = m.sim;
    const preOwnAtari = chainsInAtari(game.board, game.neighbors, color);
    const preEnemyAtari = chainsInAtari(game.board, game.neighbors, enemy);

    // 逃子/连回：此前被打吃的己方链，落子后气 ≥2
    const saved = [];
    for (const ch of preOwnAtari) {
      const gAfter = getGroup(sim.board, game.neighbors, ch.stones[0]);
      if (gAfter.libs.length >= 2) saved.push({ stones: ch.stones, size: ch.stones.length, libs: gAfter.libs.length });
    }

    const selfAtari = sim.group.libs.length === 1;
    // Inspect whether the opponent can ACTUALLY capture immediately (ko and
    // suicide included). A capture that loses a bigger connected chain is a trap.
    let immediateLoss = 0;
    if (selfAtari) {
      const reply = simulate(sim.board, game.neighbors, sim.ko2, sim.group.libs[0], enemy);
      if (reply.legal && reply.captured.includes(m.i)) immediateLoss = reply.captured.length;
    }

    // If we ignore our already-atari chains, how many stones can the
    // opponent take on the very next legal move? Reuse precomputed threatened
    // chains; friendly stones cannot lose liberties elsewhere except by merging.
    let replyCapture = immediateLoss;
    const replyPoints = new Set();
    for (const ch of preOwnAtari) {
      const after = getGroup(sim.board, game.neighbors, ch.stones[0]);
      if (after.libs.length === 1) replyPoints.add(after.libs[0]);
    }
    if (selfAtari) replyPoints.add(sim.group.libs[0]);
    for (const lib of replyPoints) {
      const reply = simulate(sim.board, game.neighbors, sim.ko2, lib, enemy);
      if (reply.legal) replyCapture = Math.max(replyCapture, reply.captured.length);
    }

    // Approximate eye-making, not a full life/death verdict. Count distinct
    // true eyes belonging to the connected chain, before and after this move.
    const oldEyes = new Set();
    const seenOwn = new Set();
    for (const nb of game.neighbors[m.i]) {
      if (game.board[nb] !== color || seenOwn.has(nb)) continue;
      const old = getGroup(game.board, game.neighbors, nb);
      for (const p of old.stones) seenOwn.add(p);
      for (const l of old.libs) {
        if (isTrueEye(game.board, game.neighbors, game.size, l, color)) oldEyes.add(l);
      }
    }
    const afterEyes = sim.group.libs.filter(l => isTrueEye(sim.board, game.neighbors, game.size, l, color)).length;
    const eyeGain = Math.max(0, afterEyes - oldEyes.size);
    const makesTwoEyes = oldEyes.size < 2 && afterEyes >= 2;

    // 新打吃：落子后相邻敌链气=1 且此前不是
    const newAtaris = [];
    const seenG = new Set();
    for (const nb of game.neighbors[m.i]) {
      if (sim.board[nb] !== enemy) continue;
      const gE = getGroup(sim.board, game.neighbors, nb);
      if (gE.stones.some(s => seenG.has(s))) continue;
      for (const s of gE.stones) seenG.add(s);
      const wasAtari = preEnemyAtari.some(p => p.stones.includes(nb));
      if (gE.libs.length === 1 && !wasAtari) newAtaris.push({ stones: gE.stones, size: gE.stones.length });
    }

    // 打吃的敌链逃跑难度：敌延气后是否 ≥2 气
    let atariEscapeEasy = false;
    if (newAtaris.length === 1) {
      const gE = getGroup(sim.board, game.neighbors, newAtaris[0].stones[0]);
      if (gE.libs.length === 1) {
        const r = simulate(sim.board, game.neighbors, sim.ko2, gE.libs[0], enemy);
        if (r.legal && r.group.libs.length >= 2) atariEscapeEasy = true;
      }
    }

    // 连接：落子点相邻 ≥2 块己棋
    const ownPreChains = new Set();
    for (const nb of game.neighbors[m.i]) {
      if (game.board[nb] !== color) continue;
      ownPreChains.add(Math.min(...getGroup(game.board, game.neighbors, nb).stones));
    }
    const merges = ownPreChains.size >= 2;

    // 分断：落子后相邻敌棋属于 ≥2 块不同链
    const enemyPostChains = new Set();
    for (const nb of game.neighbors[m.i]) {
      if (sim.board[nb] !== enemy) continue;
      enemyPostChains.add(Math.min(...getGroup(sim.board, game.neighbors, nb).stones));
    }
    const cuts = enemyPostChains.size >= 2;

    return { i: m.i, sim, saved, selfAtari, immediateLoss, replyCapture, eyeGain, makesTwoEyes, newAtaris, atariEscapeEasy, merges, cuts };
  }

  function tacticalScore(game, m) {
    const t = m.tac;
    let s = 0;
    if (t.sim.captured.length) s += 14 + 4 * t.sim.captured.length;
    for (const sv of t.saved) s += 10 + 3 * sv.size;
    if (t.eyeGain && t.sim.group.stones.length >= 3) s += 5 * t.eyeGain;
    if (t.makesTwoEyes && t.sim.group.stones.length >= 3) s += 16;
    if (t.immediateLoss) {
      s -= 10 + 5 * t.immediateLoss;
      if (t.immediateLoss >= t.sim.captured.length) s -= 24;
    } else if (t.selfAtari) s -= 6; // ko-protected capture is not an immediate loss
    s -= 2 * Math.max(0, t.replyCapture - t.immediateLoss - 2); // ignoring a larger atari has a material cost
    if (t.newAtaris.length >= 2) s += 10;
    else if (t.newAtaris.length === 1) {
      // 对方能轻松延气逃脱的打吃几乎无收益，只记极小分
      s += t.atariEscapeEasy ? 0.5 : 3 + 0.5 * t.newAtaris[0].size + 4;
    }
    if (t.merges) s += 2;
    if (t.cuts) s += 2.5;
    return s;
  }

  function positionalScore(game, i, inf) {
    const size = game.size, color = game.turn;
    const SC = boardScales(game);
    const line = lineOf(size, i);
    let s = [-5, -2, 2, 3, 1.5][Math.min(line, 4)];
    if (game.moveNumber < SC.openLimit && line >= 2) s += 1.5;
    const dOwn = minDistToColor(game.board, size, i, color);
    const dOpp = minDistToColor(game.board, size, i, opp(color));
    if (dOwn === 1) s -= 1;
    else if (dOwn === 2) s += 1.5;
    else if (dOwn === 3) s += 1;
    if (dOpp === 1) s += 0.3;
    const iv = (color === BLACK ? inf[i] : -inf[i]);
    // 影响力标定：9 路盘 dil=4 时空点 |v| 理论上限 16，取 ±10 为“明显控制/敌方腹地”阈值
    if (iv > 10) s -= 5;        // 自己围住的实空：无战术收益时下这里不加点
    else if (iv < -10) s -= 5;  // 对方势力腹地
    return s;
  }

  /** 黑视角粗估分（Bouzy 数点 - 贴目），再换算到 color 视角 */
  function evalFor(game, board, color) {
    const inf = influenceMap(board, game.neighbors, game.size);
    let b = 0, w = 0;
    for (const v of inf) { if (v > 0) b++; else if (v < 0) w++; }
    const raw = b - w - game.komi;
    return color === BLACK ? raw : -raw;
  }

  // ---------- 征子/逃子读取 ----------

  /**
   * 假设轮到 runner 行棋且 stones[0] 所在链恰好剩 1 口气，读取“只靠连续打吃追杀”能否提掉。
   * 返回 'dead'（追死）/ 'alive'（逃出或延气成功）/ 'unknown'（超出读取深度）。
   * 注：这是经典征子（交替打吃）读取，覆盖常见追杀与梯子解除（贴子并连）情形。
   */
  function readLadder(board, neighbors, koPoint, stones, runner, depth) {
    if (depth <= 0) return 'unknown';
    const g0 = getGroup(board, neighbors, stones[0]);
    if (g0.libs.length === 0) return 'dead';
    if (g0.libs.length >= 2) return 'alive';
    const lib = g0.libs[0];
    const t = simulate(board, neighbors, koPoint, lib, runner);
    if (!t.legal) {
      // 唯一延气点走不了（禁着/自杀且无提子）→ 只能等死
      return 'dead';
    }
    const g1 = t.group;
    if (g1.libs.length >= 2) {
      // 追方尝试继续打吃：在每个气点试
      let worst = 'alive';
      for (const a of g1.libs) {
        const ta = simulate(t.board, neighbors, t.ko2, a, opp(runner));
        if (!ta.legal) continue;
        const g2 = getGroup(ta.board, neighbors, g1.stones[0]);
        if (g2.libs.length === 0) return 'dead';       // 直接提掉
        if (g2.libs.length === 1) {                    // 又被打吃，继续读
          const r = readLadder(ta.board, neighbors, ta.ko2, g2.stones, runner, depth - 1);
          if (r === 'dead') return 'dead';
          if (r === 'unknown') worst = 'unknown';
        }
      }
      return worst;
    } else if (g1.libs.length === 1) {
      const ta = simulate(t.board, neighbors, t.ko2, g1.libs[0], opp(runner));
      return ta.legal ? 'dead' : 'alive';
    }
    return 'unknown';
  }

  // ---------- L1 入门 ----------

  function chooseL1(game, rng) {
    const color = game.turn, enemy = opp(color);
    const SC = boardScales(game);
    if (game.moveNumber >= SC.moveLimit) return { pass: true, reason: 'move-limit' };
    const legal = legalMovesFiltered(game);
    const real = legal.filter(m => !m.eyeFill && !m.settledWaste && !(m.sim.group.libs.length === 1 && m.sim.captured.length === 0));
    if (!real.length) return { pass: true, reason: 'no-legal' };

    const capMoves = real.filter(m => m.sim.captured.length > 0);
    // 抓明显提子（70% 概率，入门会漏）
    if (capMoves.length && rng() < 0.7) {
      return { i: weightedPick(capMoves, m => m.sim.captured.length, rng).i };
    }
    const ownAtari = chainsInAtari(game.board, game.neighbors, color);
    // 逃要子（50% 概率）
    if (ownAtari.length && rng() < 0.5) {
      const esc = real.filter(m => {
        for (const ch of ownAtari) {
          const gAfter = getGroup(m.sim.board, game.neighbors, ch.stones[0]);
          if (gAfter.libs.length >= 2) return true;
        }
        return false;
      });
      if (esc.length) return { i: esc[(rng() * esc.length) | 0].i };
    }
    // 对方刚停一手且没有吃逃机会 → 也停一手（让棋局能结束）
    if (game.lastMove && game.lastMove.pass && !capMoves.length && game.moveNumber >= SC.followAt) {
      return { pass: true, reason: 'follow-pass' };
    }
    // 轻微位置偏好的加权随机
    return {
      i: weightedPick(real, m => {
        const line = lineOf(game.size, m.i);
        let w = 1;
        if (line === 0) w *= 0.35;
        else if (line === 1) w *= 0.7;
        else if (line <= 3) w *= 1.6;
        if (game.moveNumber < 6 && line >= 2) w *= 1.8;
        return w;
      }, rng).i,
    };
  }

  // ---------- L2 初级 ----------

  function chooseL2(game, rng) {
    const SC = boardScales(game);
    if (game.moveNumber >= SC.moveLimit) return { pass: true, reason: 'move-limit' };
    const inf = influenceMap(game.board, game.neighbors, game.size);
    const pool = legalMovesFiltered(game).filter(m => !m.eyeFill && !m.settledWaste);
    if (!pool.length) return { pass: true, reason: 'no-legal' };
    const scored = pool.map(m => {
      m.tac = moveTactics(game, m);
      return { item: m, s: tacticalScore(game, m) + positionalScore(game, m.i, inf) };
    });
    scored.sort((a, b) => b.s - a.s);
    if (scored[0].s < 0 && game.moveNumber >= SC.passGateL2) return { pass: true, reason: 'no-profit' };
    const picked = softmaxPick(scored.slice(0, 6), 2.2, rng);
    return picked ? { i: picked.i } : { pass: true, reason: 'no-legal' };
  }

  // ---------- L3 进阶 ----------

  function chooseL3(game, rng) {
    const SC = boardScales(game);
    if (game.moveNumber >= SC.moveLimit) return { pass: true, reason: 'move-limit' };
    const color = game.turn, enemy = opp(color);
    const inf = influenceMap(game.board, game.neighbors, game.size);
    const pool = legalMovesFiltered(game).filter(m => !m.eyeFill && !m.settledWaste);
    if (!pool.length) return { pass: true, reason: 'no-legal' };
    const preEval = evalFor(game, game.board, color);
    const scored = pool.map(m => {
      m.tac = moveTactics(game, m);
      let s = tacticalScore(game, m) + positionalScore(game, m.i, inf) * 0.6;
      // 数子粗评估增量
      const after = evalFor(game, m.sim.board, color);
      s += (after - preEval) * 0.35;
      // 征子修正：逃子是否徒劳（对所有获救链逐一检查）
      for (const ch of m.tac.saved) {
        // Test the actual saved chain AFTER this candidate, rather than reading
        // the same pre-move board for every possible rescue.
        const g = getGroup(m.sim.board, game.neighbors, ch.stones[0]);
        if (g.libs.length >= 3) { s += 2; continue; }
        let forced = false;
        for (const lib of g.libs) {
          const attack = simulate(m.sim.board, game.neighbors, m.sim.ko2, lib, enemy);
          if (!attack.legal) continue;
          if (attack.captured.includes(ch.stones[0])) { forced = true; break; }
          const threatened = getGroup(attack.board, game.neighbors, ch.stones[0]);
          if (threatened.libs.length === 1 &&
              readLadder(attack.board, game.neighbors, attack.ko2, threatened.stones, color, 6) === 'dead') {
            forced = true; break;
          }
        }
        if (forced) s -= 8 + ch.size;
      }
      // 打吃是否真的追死（征子有利）
      if (m.tac.newAtaris.length === 1) {
        const r = readLadder(m.sim.board, game.neighbors, m.sim.ko2, m.tac.newAtaris[0].stones, enemy, 12);
        if (r === 'dead') s += 4;
        else if (r === 'alive') s -= 1;
      }
      return { item: m, s };
    });
    scored.sort((a, b) => b.s - a.s);
    if (scored[0].s < 0.3 && game.moveNumber >= SC.passGateL3) return { pass: true, reason: 'no-profit' };
    const picked = softmaxPick(scored.slice(0, 4), 0.5, rng);
    return picked ? { i: picked.i } : { pass: true, reason: 'no-legal' };
  }

  // ---------- 入口 ----------

  function chooseMove(game, level, rng = Math.random) {
    if (game.phase !== 'play') return { pass: true, reason: 'phase' };
    if (level === 1) return chooseL1(game, rng);
    if (level === 2) return chooseL2(game, rng);
    return chooseL3(game, rng);
  }

  // Training UI uses the established internal IDs 2 and 3. Legacy level 1
  // saves are upgraded to 2; keep level 1 available only for regression tests.
  function normalizeTrainingLevel(level) { return Number(level) === 3 ? 3 : 2; }

  const GoAI = { normalizeTrainingLevel, chooseMove, readLadder, moveTactics, legalMovesFiltered, settledPoints, mulberry32, evalFor, lineOf, boardScales };
  global.GoAI = GoAI;
  if (typeof module !== 'undefined' && module.exports) module.exports = GoAI;
})(typeof window !== 'undefined' ? window : globalThis);
