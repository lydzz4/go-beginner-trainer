'use strict';
/* tests/test-teach.js —— 中文讲解准确性测试（node tests/test-teach.js） */
const path = require('path');
const E = require(path.join(__dirname, '..', 'app', 'js', 'go-engine.js'));
const AI = require(path.join(__dirname, '..', 'app', 'js', 'go-ai.js'));
const T = require(path.join(__dirname, '..', 'app', 'js', 'go-teach.js'));
const B = E.BLACK, W = E.WHITE;

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { passed++; console.log('  PASS  ' + msg); }
  else { failed++; failures.push(msg); console.log('  FAIL  ' + msg); }
}
function contains(text, sub, msg) { ok(typeof text === 'string' && text.includes(sub), msg + `（文本：「${String(text).slice(0, 40)}…」）`); }

function G(stones, toPlay, size = 9, komi = 5.5) {
  const g = new E.GoGame(size, komi);
  for (const [c, co] of stones) g.board[E.parseCoord(co, size)] = c === 'b' ? B : W;
  if (toPlay) g.turn = toPlay === 'b' ? B : W;
  return g;
}

console.log('== AI 讲解 ==');
{
  // 提子讲解
  const g = G([['w', 'D5'], ['b', 'C5'], ['b', 'D4'], ['b', 'D6']], 'b');
  const text = T.explainAIMove(g, { i: E.parseCoord('E5', 9) }, 3);
  contains(text, '提', '提子讲解含“提”');
  contains(text, 'E5', '提子讲解含坐标 E5');
  contains(text, '下一步建议', '提子讲解含可行建议');
  ok(text.includes('归属尚未确定'), '提子后空点不是确定地盘');
}
{
  // 提劫说明
  const g = G([['w', 'D5'], ['w', 'E4'], ['w', 'E6'], ['w', 'F5'], ['b', 'C5'], ['b', 'D4'], ['b', 'D6']], 'b');
  const text = T.explainAIMove(g, { i: E.parseCoord('E5', 9) }, 3);
  contains(text, '劫', '提劫讲解含“劫”');
}
{
  // 打吃讲解
  const g = G([['w', 'D5'], ['w', 'E4'], ['w', 'E6'], ['b', 'C5'], ['b', 'D4'], ['b', 'D6']], 'b');
  // 黑 E5 提 D5（成劫形）→ 换个纯打吃：白 F5 单子被黑 E5? 构造：白 G5，黑 F6,G6,H5 → 黑 F5 打吃
  const g2 = G([['w', 'G5'], ['b', 'F6'], ['b', 'G6'], ['b', 'H5']], 'b');
  const text = T.explainAIMove(g2, { i: E.parseCoord('F5', 9) }, 3);
  contains(text, '打吃', '打吃讲解含“打吃”');
}
{
  // 入门随手棋讲解
  const g = G([['b', 'E5'], ['w', 'E4']], 'w');
  const text = T.explainAIMove(g, { i: E.parseCoord('B9', 9) }, 1);
  ok(text.length > 6, '入门随手棋讲解非空');
  ok(text.indexOf('下一步打算') === -1, '随手棋不编造动机');
}
{
  // 虚着讲解
  const g = new E.GoGame(9, 5.5);
  contains(T.explainAIMove(g, { pass: true, reason: 'no-profit' }, 3), '停一手', '虚着讲解');
}

console.log('== 玩家评价 ==');
{
  // 提子=好棋
  const g = G([['w', 'D5'], ['b', 'C5'], ['b', 'D4'], ['b', 'D6']], 'b');
  const r = T.evaluatePlayerMove(g, E.parseCoord('E5', 9));
  contains(r.text, '好棋', '提子评价=好棋');
  contains(r.text, '提掉', '评价含提掉');
}
{
  // 填自己的眼=坏棋
  const g = G([['b', 'A2'], ['b', 'B1']], 'b');
  const r = T.evaluatePlayerMove(g, E.parseCoord('A1', 9));
  contains(r.text, '坏棋', '填眼评价=坏棋');
}
{
  // 撞气（1 子自紧气）=疑问手
  const g = G([['w', 'D5'], ['w', 'E4'], ['w', 'E6']], 'b');
  const r = T.evaluatePlayerMove(g, E.parseCoord('E5', 9));
  contains(r.text, '疑问手', '撞气评价=疑问手');
}
{
  // 错过提子=疑问手提示
  const g = G([['w', 'D5'], ['b', 'C5'], ['b', 'D4'], ['b', 'D6']], 'b');
  const r = T.evaluatePlayerMove(g, E.parseCoord('E9', 9));
  contains(r.text, '提掉它', '漏提提示');
}
{
  // 不救被打吃的棋=疑问手提示
  const g = G([['b', 'C3'], ['w', 'B3'], ['w', 'C4'], ['w', 'C2']], 'b');
  const r = T.evaluatePlayerMove(g, E.parseCoord('E9', 9));
  contains(r.text, '只剩一口气', '漏逃提示');
}

console.log('== 局势与数子说明 ==');
{
  const g = G([['b', 'A2'], ['b', 'B1'], ['b', 'B2'], ['w', 'E5']], 'b');
  contains(T.situationText(g), '粗估', '局势文本含“粗估”');
  contains(T.situationText(g), '贴目', '局势文本含贴目');
  g.pass(); g.pass();
  ok(g.phase === 'scoring', '连续虚着进入数子');
  contains(T.scoringIntro(g), '死子', '数子引导含死子说明');
}

console.log('\n========== 结果 ==========');
console.log(`通过 ${passed} 项，失败 ${failed} 项`);
if (failed) { for (const f of failures) console.log('  ✗ ' + f); process.exit(1); }
