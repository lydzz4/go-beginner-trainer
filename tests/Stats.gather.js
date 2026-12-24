'use strict';
/* tests/Stats.gather.js —— 临时校准脚本：打印各档位对局统计（不作为正式测试） */
const path = require('path');
const E = require(path.join(__dirname, '..', 'app', 'js', 'go-engine.js'));
const AI = require(path.join(__dirname, '..', 'app', 'js', 'go-ai.js'));
const B = E.BLACK, W = E.WHITE;

function playMatch(levelB, levelW, seed, maxMoves = 220) {
  const rng = AI.mulberry32(seed);
  const g = new E.GoGame(9, 5.5);
  let illegal = 0;
  while (g.phase === 'play' && g.moveNumber < maxMoves) {
    const level = g.turn === B ? levelB : levelW;
    const mv = AI.chooseMove(g, level, rng);
    if (mv.pass) { if (!g.pass()) break; continue; }
    const t = g.tryMove(mv.i, g.turn);
    if (!t.legal) { illegal++; break; }
    g.play(mv.i);
  }
  let s = null;
  if (g.phase === 'scoring') s = g.score();
  else if (g.phase === 'play') { g.deadSet = new Set(); s = g.score(); }
  else s = { winner: g.result.winner, text: g.result.text };
  const winner = s.winner;
  return { winner, moves: g.moveNumber, illegal, text: s.text, dead: g.deadSet.size };
}

function matchup(name, levelStrong, levelWeak, n = 12) {
  let strongWins = 0, moves = 0, illegal = 0;
  const games = [];
  for (let k = 0; k < n; k++) {
    const r1 = playMatch(levelStrong, levelWeak, 1000 + k * 2 + 1); // 强方执黑
    const r2 = playMatch(levelWeak, levelStrong, 1000 + k * 2 + 2); // 强方执白
    for (const [r, strongIsBlack] of [[r1, true], [r2, false]]) {
      moves += r.moves; illegal += r.illegal;
      const strongWon = strongIsBlack ? r.winner === B : r.winner === W;
      if (strongWon) strongWins++;
      games.push(r.text);
    }
  }
  console.log(`${name}: 强方胜 ${strongWins}/${n * 2}，平均手数 ${(moves / (n * 2)).toFixed(0)}，非法 ${illegal}`);
}

console.log('== 校准统计 ==');
matchup('L1 vs L1 ', 1, 1);
matchup('L3 vs L1 ', 3, 1);
matchup('L2 vs L1 ', 2, 1);
matchup('L3 vs L2 ', 3, 2);
matchup('L2 vs L2 ', 2, 2, 6);
matchup('L3 vs L3 ', 3, 3, 6);
