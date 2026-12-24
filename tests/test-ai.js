'use strict';
/* tests/test-ai.js —— AI 合法性/对局收敛/征子读取/强度阶梯（node tests/test-ai.js） */
const path = require('path');
const E = require(path.join(__dirname, '..', 'app', 'js', 'go-engine.js'));
const AI = require(path.join(__dirname, '..', 'app', 'js', 'go-ai.js'));
const B = E.BLACK, W = E.WHITE;

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { passed++; console.log('  PASS  ' + msg); }
  else { failed++; failures.push(msg); console.log('  FAIL  ' + msg); }
}

function G(stones, toPlay, size = 9, komi = 5.5) {
  const g = new E.GoGame(size, komi);
  for (const [c, co] of stones) g.board[E.parseCoord(co, size)] = c === 'b' ? B : W;
  if (toPlay) g.turn = toPlay === 'b' ? B : W;
  return g;
}

/** 完整对局：校验每手合法、能自然终局 */
function playMatch(levelB, levelW, seed, maxMoves = 220) {
  const rng = AI.mulberry32(seed);
  const g = new E.GoGame(9, 5.5);
  while (g.phase === 'play' && g.moveNumber < maxMoves) {
    const level = g.turn === B ? levelB : levelW;
    const mv = AI.chooseMove(g, level, rng);
    if (mv.pass) { if (!g.pass()) break; continue; }
    const t = g.tryMove(mv.i, g.turn);
    if (!t.legal) throw new Error(`AI 非法着 idx=${mv.i} reason=${t.reason} level=${level} move=${g.moveNumber}`);
    g.play(mv.i);
  }
  let s;
  if (g.phase === 'scoring') s = g.score();
  else if (g.phase === 'play') { g.deadSet = new Set(); s = g.score(); }
  else s = { winner: g.result.winner };
  return { winner: s.winner, moves: g.moveNumber };
}

console.log('== 征子读取 readLadder ==');
{
  // 边线梯子：黑 A1,A2 被 B1,B2 封住 → 沿 A 列逃必死
  const g = G([['b', 'A1'], ['b', 'A2'], ['w', 'B1'], ['w', 'B2']], 'b');
  const r = AI.readLadder(g.board, g.neighbors, g.koPoint, [E.parseCoord('A1', 9)], B, 12);
  ok(r === 'dead', '边线梯子读取=dead（逃不掉）');
}
{
  // 加一颗“梯子解除”子 B3 → 逃跑链并连，延气成功
  const g = G([['b', 'A1'], ['b', 'A2'], ['b', 'B3'], ['w', 'B1'], ['w', 'B2']], 'b');
  const r = AI.readLadder(g.board, g.neighbors, g.koPoint, [E.parseCoord('A1', 9)], B, 12);
  ok(r === 'alive', '梯子有解除子读取=alive');
}
{
  // 中腹简单延气：黑 C3 被 B3,C4,C2 打吃，向 D3 长出得 3 气 → 活
  const g = G([['b', 'C3'], ['w', 'B3'], ['w', 'C4'], ['w', 'C2']], 'b');
  const r = AI.readLadder(g.board, g.neighbors, g.koPoint, [E.parseCoord('C3', 9)], B, 12);
  ok(r === 'alive', '中腹延气读取=alive');
}

console.log('== 对局合法性 / 收敛性 ==');
{
  let total = 0, illegal = 0, ended = 0, moves = 0;
  const combos = [[1, 1], [2, 2], [3, 3], [1, 2], [2, 1], [1, 3], [3, 1], [2, 3], [3, 2]];
  for (const [lb, lw] of combos) {
    for (let k = 0; k < 3; k++) {
      total++;
      try {
        const r = playMatch(lb, lw, 500 + total * 7 + k);
        moves += r.moves;
        if (r.moves < 220) ended++;
      } catch (e) { illegal++; console.log('    ' + e.message); }
    }
  }
  ok(illegal === 0, `27 局随机组合对局无非法着（非法 ${illegal}）`);
  ok(ended === total, `全部对局在 220 手内自然终局（终局 ${ended}/${total}）`);
  ok(moves / total > 40, `平均手数 ${Math.round(moves / total)} 合理（>40，非秒终局）`);
}

console.log('== 强度阶梯 ==');
{
  function matchup(levelStrong, levelWeak, n) {
    let strongWins = 0;
    for (let k = 0; k < n; k++) {
      const r1 = playMatch(levelStrong, levelWeak, 1000 + k * 2 + 1);
      if (r1.winner === B) strongWins++;
      const r2 = playMatch(levelWeak, levelStrong, 1000 + k * 2 + 2);
      if (r2.winner === W) strongWins++;
    }
    return strongWins;
  }
  const a = matchup(3, 1, 12);
  ok(a >= 20, `进阶 vs 入门：${a}/24 ≥ 20`);
  const b = matchup(2, 1, 12);
  ok(b >= 16, `初级 vs 入门：${b}/24 ≥ 16`);
  const c = matchup(3, 2, 12);
  ok(c >= 12, `进阶 vs 初级：${c}/24 ≥ 12`);
  // 自战胜率应接近一半（无系统性偏色）
  const d = matchup(1, 1, 6);
  ok(d >= 4 && d <= 8, `入门自战 ${d}/12 接近 50%`);
}

console.log('\n========== 结果 ==========');
console.log(`通过 ${passed} 项，失败 ${failed} 项`);
if (failed) { for (const f of failures) console.log('  ✗ ' + f); process.exit(1); }
