'use strict';
/* tests/test-board-sizes.js —— 13/19 路棋盘支持测试（node tests/test-board-sizes.js） */
const path = require('path');
const E = require(path.join(__dirname, '..', 'app', 'js', 'go-engine.js'));
const AI = require(path.join(__dirname, '..', 'app', 'js', 'go-ai.js'));
const UI = require(path.join(__dirname, '..', 'app', 'js', 'go-ui.js'));
const B = E.BLACK, W = E.WHITE;

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { passed++; console.log('  PASS  ' + msg); }
  else { failed++; failures.push(msg); console.log('  FAIL  ' + msg); }
}
const p = (g, co) => g.play(E.parseCoord(co, g.size));

console.log('== 坐标与星位 ==');
{
  eq(E.coordName(E.parseCoord('K13', 19), 19), 'K13', '19路 K13 往返');
  eq(E.coordName(E.parseCoord('T19', 19), 19), 'T19', '19路 T19 往返');
  eq(E.parseCoord('I5', 19), -1, '19路仍跳过 I');
  eq(E.parseCoord('N13', 13), 12, '13路 N13 解析（右上角 x=12,y=0）');
}
{
  const s9 = UI.starPoints(9), s13 = UI.starPoints(13), s19 = UI.starPoints(19);
  ok(s9.length === 5 && s9.some(([x, y]) => x === 4 && y === 4), '9路星位5个含天元');
  ok(s13.length === 5 && s13.some(([x, y]) => x === 6 && y === 6), '13路星位5个含天元');
  ok(s19.length === 9 && s19.some(([x, y]) => x === 9 && y === 9), '19路星位9个含天元');
}
function eq(a, b, msg) { ok(a === b, msg + `（期望 ${b}，实际 ${a}）`); }

console.log('== 19 路规则抽样 ==');
{
  // 中央提单子：白 K10 被 黑 J10,L10,K9 围住只剩 K11，黑提 K11
  const g = new E.GoGame(19, 7.5);
  g.board[E.parseCoord('K10', 19)] = W;
  g.board[E.parseCoord('J10', 19)] = B;
  g.board[E.parseCoord('L10', 19)] = B;
  g.board[E.parseCoord('K9', 19)] = B;
  g.turn = B;
  const r = p(g, 'K11');
  ok(r.legal && r.captured.length === 1, '19路中央提单子');
  eq(g.board[E.parseCoord('K10', 19)], E.EMPTY, 'K10 已提走');
}
{
  // 19路角部数子：黑围左下角 3×1 空（A1,A2,A3 被 B1,B2,B3,A4? 构造封口）
  const g = new E.GoGame(19, 7.5);
  for (const co of ['A5', 'B1', 'B2', 'B3', 'B4']) g.board[E.parseCoord(co, 19)] = B;
  for (const co of ['B5', 'C5']) g.board[E.parseCoord(co, 19)] = W; // 划界
  g.pass(); g.pass();
  const s = g.score();
  eq(s.black, 5 + 4, '19路角部：黑5子+围空4点(A1..A4)');
  ok(s.text.length > 0, '数子文本生成');
}
{
  // 存档往返（19路）
  const g = new E.GoGame(19, 7.5);
  p(g, 'E5'); p(g, 'D4'); p(g, 'Q16');
  const snap = JSON.parse(JSON.stringify(g.toJSON()));
  const g2 = E.GoGame.fromJSON(snap);
  ok(JSON.stringify(g2.toJSON()) === JSON.stringify(snap), '19路存档往返一致');
}

console.log('== 影响力自动缩放 ==');
{
  const g = new E.GoGame(19, 7.5);
  for (const co of ['C3', 'D3', 'C4', 'D4']) g.board[E.parseCoord(co, 19)] = B;
  const inf = E.influenceMap(g.board, g.neighbors, 19);
  ok(inf.every(Number.isFinite), '19路影响力全部有限值');
  ok(inf[E.parseCoord('B3', 19)] > 0, '棋旁影响力为正（19路参数下）');
}

console.log('== AI 在 13/19 路对局（合法性与收敛） ==');
function playMatch(size, levelB, levelW, seed, moveCap) {
  const rng = AI.mulberry32(seed);
  const g = new E.GoGame(size, size === 9 ? 5.5 : size === 13 ? 6.5 : 7.5);
  while (g.phase === 'play' && g.moveNumber < moveCap) {
    const level = g.turn === B ? levelB : levelW;
    const mv = AI.chooseMove(g, level, rng);
    if (mv.pass) { if (!g.pass()) break; continue; }
    const t = g.tryMove(mv.i, g.turn);
    if (!t.legal) throw new Error(`非法着 idx=${mv.i} reason=${t.reason} size=${size} move=${g.moveNumber}`);
    g.play(mv.i);
  }
  if (g.phase === 'play') { g.pass(); g.pass(); }
  return { g, moves: g.moveNumber };
}
{
  const r = playMatch(13, 2, 2, 42, 400);
  ok(r.g.phase === 'scoring', `13路 AI 自弈自然终局（${r.moves} 手）`);
  ok(r.moves >= 40 && r.moves <= 380, `13路手数合理（${r.moves}）`);
  const s = r.g.score();
  ok(s.black + s.white <= 169, '13路数子不超过总点数');
}
{
  const r = playMatch(19, 2, 2, 77, 700);
  ok(r.g.phase === 'scoring', `19路 AI 自弈自然终局（${r.moves} 手）`);
  ok(r.moves >= 80 && r.moves <= 680, `19路手数合理（${r.moves}）`);
  const s = r.g.score();
  ok(s.black + s.white <= 361, '19路数子不超过总点数');
}

console.log('\n========== 结果 ==========');
console.log(`通过 ${passed} 项，失败 ${failed} 项`);
if (failed) { for (const f of failures) console.log('  ✗ ' + f); process.exit(1); }
