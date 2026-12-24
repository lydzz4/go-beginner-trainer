'use strict';
/* tests/test-rules.js —— 围棋规则引擎测试（node tests/test-rules.js） */
const E = require('../app/js/go-engine.js');

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { passed++; console.log('  PASS  ' + msg); }
  else { failed++; failures.push(msg); console.log('  FAIL  ' + msg); }
}
function eq(a, b, msg) { ok(a === b, msg + `（期望 ${b}，实际 ${a}）`); }

/** 直接摆子构造局面（绕过落子合法性，用于规则测试） */
function G(stones, toPlay, size = 9, komi = 5.5) {
  const g = new E.GoGame(size, komi);
  for (const [c, co] of stones) {
    const i = E.parseCoord(co, size);
    if (i < 0) throw new Error('bad coord ' + co);
    g.board[i] = c === 'b' ? E.BLACK : E.WHITE;
  }
  if (toPlay) g.turn = toPlay === 'b' ? E.BLACK : E.WHITE;
  return g;
}
const B = E.BLACK, W = E.WHITE;
const p = (g, co) => g.play(E.parseCoord(co, g.size));

console.log('== 基础落子 ==');
{
  const g = new E.GoGame(9, 5.5);
  eq(g.turn, B, '开局黑先');
  const r = p(g, 'E5');
  ok(r.legal, 'E5 合法落子');
  eq(g.board[E.parseCoord('E5', 9)], B, 'E5 已落黑子');
  eq(g.turn, W, '落子后轮白');
  const r2 = p(g, 'E5');
  ok(!r2.legal && r2.reason === 'occupied', '重复落子非法（occupied）');
  const r3 = g.play(999);
  ok(!r3.legal, '越界索引非法');
}

console.log('== 提子 ==');
{
  // 白 E5 被 4 颗黑子围住只剩 E4，黑提 E4 应提 1 子
  const g = G([['w', 'E5'], ['b', 'D5'], ['b', 'F5'], ['b', 'E6']], 'b');
  const r = p(g, 'E4');
  ok(r.legal && r.captured.length === 1, '提单子：黑 E4 提白 E5');
  eq(g.board[E.parseCoord('E5', 9)], E.EMPTY, 'E5 已清空');
  eq(g.captures[B], 1, '黑提子数=1');
  // 悔棋还原
  ok(g.undo(), '悔棋成功');
  eq(g.board[E.parseCoord('E5', 9)], W, '悔棋后白子回到 E5');
  eq(g.captures[B], 0, '悔棋后提子数归零');
  eq(g.turn, B, '悔棋后轮次回到黑');
}
{
  // 三颗白链只剩一口气，一手全提
  const g = G([
    ['w', 'C3'], ['w', 'D3'], ['w', 'D2'],
    ['b', 'B3'], ['b', 'C4'], ['b', 'D4'], ['b', 'E3'], ['b', 'E2'], ['b', 'C1'], ['b', 'C2'],
  ], 'b');
  const r = p(g, 'D1');
  ok(r.legal && r.captured.length === 3, '提子组：黑 D1 提 3 颗白子');
  for (const co of ['C3', 'D3', 'D2']) eq(g.board[E.parseCoord(co, 9)], E.EMPTY, `提子后 ${co} 已清空`);
}

console.log('== 自杀着 ==');
{
  // 黑围住 E5 空点，白下 E5 无提子 → 自杀非法
  const g = G([['b', 'D5'], ['b', 'F5'], ['b', 'E6'], ['b', 'E4']], 'w');
  const r = p(g, 'E5');
  ok(!r.legal && r.reason === 'suicide', '自杀着非法（suicide）');
  eq(g.board[E.parseCoord('E5', 9)], E.EMPTY, '自杀后盘面不变');
}
{
  // “自杀但能提子”合法：黑 B1 只剩 A1 一口气（C1、B2 是白），白下 A1 先提黑 B1
  const g = G([['b', 'B1'], ['w', 'C1'], ['w', 'B2']], 'w');
  const r = p(g, 'A1');
  ok(r.legal && r.captured.length === 1, '先提后活的“假自杀”合法');
  eq(g.board[E.parseCoord('B1', 9)], E.EMPTY, '黑 B1 被提');
  eq(g.board[E.parseCoord('A1', 9)], W, '白子留在 A1');
}

console.log('== 劫争 ==');
{
  // 经典劫形：黑 C5,D4,D6 包 D5；白 E4,E6,F5 包 E5；白 D5 只剩 E5 一口气
  const g = G([['w', 'D5'], ['w', 'E4'], ['w', 'E6'], ['w', 'F5'], ['b', 'C5'], ['b', 'D4'], ['b', 'D6']], 'b');
  const r1 = p(g, 'E5');
  ok(r1.legal && r1.captured.length === 1, '黑 E5 提白 D5（1 子）');
  ok(g.koPoint === E.parseCoord('D5', 9), '劫点=D5 已标记');
  const r2 = p(g, 'D5');
  ok(!r2.legal && r2.reason === 'ko', '白立即回提被禁（ko）');
  eq(g.board[E.parseCoord('E5', 9)], B, '黑 E5 仍在盘上');
  p(g, 'A1'); // 白找劫材
  p(g, 'A2'); // 黑应一手
  const r3 = p(g, 'D5');
  ok(r3.legal && r3.captured.length === 1, '隔一手后白可以回提（解开劫争）');
}
{
  // 提 1 子但提子点气多 → 不设劫点
  const g = G([['b', 'A1'], ['w', 'A2']], 'w');
  const r = p(g, 'B1');
  ok(r.legal && r.captured.length === 1, '白 B1 提黑 A1');
  ok(r.ko2 === -1, '提子点有多口气不设劫点');
}

console.log('== 虚着与终局 ==');
{
  const g = new E.GoGame(9, 5.5);
  p(g, 'E5'); p(g, 'E4');
  g.pass(); eq(g.phase, 'play', '一手虚着仍在对局');
  g.pass(); eq(g.phase, 'scoring', '两手虚着进入数子阶段');
  const s = g.score();
  // 盘面：黑 E5、白 E4，死子预标应为空 → 黑=1，白=1+5.5=6.5 → 白胜5.5
  eq(s.black, 1, '数子：黑 1 子');
  eq(s.white, 1, '数子：白 1 子');
  eq(s.diff, -5.5, '白胜 5.5 点');
  ok(s.text.indexOf('白胜') >= 0, '结果文本=白胜 5.5 点');
  // 悔棋可退出数子阶段
  ok(g.undo(), '数子阶段悔棋');
  eq(g.phase, 'play', '退回对局阶段');
}

console.log('== 数子（死子处理）==');
{
  // 黑围住左下角 A1：黑 A2,B1,B2 → 角空 1 点；另放一颗白子 H9 划开公气
  const g = G([['b', 'A2'], ['b', 'B1'], ['b', 'B2'], ['w', 'H9']], 'b');
  g.pass(); g.pass();
  const s = g.score();
  eq(s.black, 4, '黑 3 子 + 角空 1 = 4 点');
  eq(s.white, 1, '白 1 子');
  eq(s.diff, -2.5, '白 1+5.5=6.5 → 白胜 2.5 点');
}
{
  // 白 D5,E5 两子被黑完全围死（0 气），预标死子 → 计入黑方；白 H9 活子划界
  const g = G([
    ['w', 'D5'], ['w', 'E5'], ['w', 'H9'],
    ['b', 'C5'], ['b', 'D4'], ['b', 'E4'], ['b', 'D6'], ['b', 'E6'], ['b', 'F5'],
  ], 'b');
  g.pass(); g.pass();
  eq(g.deadSet.size, 2, '启发式预标：2 颗死子');
  const s = g.score();
  eq(s.black, 8, '黑 6 子 + 死子处 2 点空 = 8');
  eq(s.white, 1, '白仅剩活的 H9');
  eq(s.diff, 1.5, '黑 8 vs 白 1+5.5=6.5 → 黑胜 1.5 点');
  // 把白组改判活 → 白多 2 子、黑少 2 点
  g.toggleDead(E.parseCoord('D5', 9)); // 死→活
  eq(g.deadSet.size, 0, '手动改判活');
  const s2 = g.score();
  eq(s2.black, 6, '改判活后黑 6 子');
  eq(s2.white, 3, '改判活后白 3 子');
}
{
  // 带一口气的白棋不该被误标死（保守性）
  const g = G([
    ['w', 'D5'], ['w', 'E5'],
    ['b', 'C5'], ['b', 'D4'], ['b', 'E4'], ['b', 'D6'], ['b', 'E6'],
  ], 'b'); // F5 空着，白棋有 1 口气且周围未封死
  g.pass(); g.pass();
  eq(g.deadSet.size, 0, '未封死的棋不预标死子');
  // 手动标记死子后计分变化
  g.toggleDead(E.parseCoord('D5', 9));
  eq(g.deadSet.size, 2, '手动整组标死');
  const s = g.score();
  ok(s.black > 5, '标死后黑分上升');
}

console.log('== Benson 无条件活 ==');
{
  // 两眼活棋：黑 A2,B1,B2,C2,D2,D1，眼位 A1、C1
  const g = G([['b', 'A2'], ['b', 'B1'], ['b', 'B2'], ['b', 'C2'], ['b', 'D2'], ['b', 'D1']], 'b');
  const alive = E.bensonPassAlive(g.board, g.neighbors, 9, B);
  eq(alive.size, 6, '两只眼 → 6 子全部无条件活');
}
{
  // 单眼棋不是无条件活：黑 A2,B1,B2（只有 A1 一个眼位空间）
  const g = G([['b', 'A2'], ['b', 'B1'], ['b', 'B2']], 'b');
  const alive = E.bensonPassAlive(g.board, g.neighbors, 9, B);
  eq(alive.size, 0, '单眼 → 不判无条件活');
}
{
  // 被围死且无眼位 → 非活（配合 guessDead 逻辑）
  const g = G([
    ['w', 'D5'], ['w', 'E5'],
    ['b', 'C5'], ['b', 'D4'], ['b', 'E4'], ['b', 'D6'], ['b', 'E6'], ['b', 'F5'],
  ], 'b');
  const aliveW = E.bensonPassAlive(g.board, g.neighbors, 9, W);
  eq(aliveW.size, 0, '被围死无眼 → 白非无条件活');
}

console.log('== 影响力图（局势估计）==');
{
  const g = new E.GoGame(9, 5.5);
  const inf = E.influenceMap(g.board, g.neighbors, 9);
  let nonzero = 0;
  for (const v of inf) if (v !== 0) nonzero++;
  eq(nonzero, 0, '空盘影响力全 0');
}
{
  const g = G([['b', 'A2'], ['b', 'B1'], ['b', 'B2']], 'b');
  const inf = E.influenceMap(g.board, g.neighbors, 9);
  ok(inf[E.parseCoord('A1', 9)] > 0, '黑围住的角空影响力为正');
  ok(inf[E.parseCoord('E5', 9)] === 0 || Math.abs(inf[E.parseCoord('E5', 9)]) < 1, '远处影响力近似 0');
}

console.log('== 悔棋 / 存档往返 ==');
{
  const g = new E.GoGame(9, 5.5);
  p(g, 'E5'); p(g, 'D4'); p(g, 'F6'); g.pass();
  const snap = JSON.parse(JSON.stringify(g.toJSON()));
  const g2 = E.GoGame.fromJSON(snap);
  ok(JSON.stringify(g2.toJSON()) === JSON.stringify(snap), 'JSON 往返一致');
  while (g.moves.length) g.undo();
  eq(g.moveNumber, 0, '全部悔棋后手数=0');
  eq(g.turn, B, '全部悔棋后轮黑');
  let empty = true;
  for (const v of g.board) if (v !== E.EMPTY) empty = false;
  ok(empty, '全部悔棋后棋盘清空');
  ok(!g.undo(), '空历史悔棋返回 false');
}

console.log('== 坐标工具 ==');
{
  eq(E.coordName(E.parseCoord('A1', 9), 9), 'A1', 'A1 往返');
  eq(E.coordName(E.parseCoord('E5', 9), 9), 'E5', 'E5 往返');
  eq(E.coordName(E.parseCoord('J9', 9), 9), 'J9', 'J9 往返');
  eq(E.parseCoord('I5', 9), -1, '跳过 I：I5 非法');
  eq(E.parseCoord('Z5', 9), -1, '非法列返回 -1');
}

console.log('\n========== 结果 ==========');
console.log(`通过 ${passed} 项，失败 ${failed} 项`);
if (failed) { for (const f of failures) console.log('  ✗ ' + f); process.exit(1); }
