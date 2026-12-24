'use strict';
const assert = require('node:assert/strict');
const E = require('../app/js/go-engine.js');
const AI = require('../app/js/go-ai.js');
const { BLACK:B, WHITE:W, EMPTY:N } = E;

function fixture(size, rows, color=B) {
  const g = new E.GoGame(size, 5.5);
  for (let y=0; y<rows.length; y++) for(let x=0;x<rows[y].length;x++)
    g.board[y*size+x] = rows[y][x] === 'B' ? B : rows[y][x] === 'W' ? W : N;
  g.turn=color;
  return g;
}
let total=0;
function check(name, fn){fn();console.log('PASS '+name);total++;}
for(const size of [9,13,19]){
  const g=fixture(size,['BBBBBBB','B..B.BB','BBBBBBB']);
  const i=size+1,j=size+2,k=size+4;
  check(size+'x'+size+' multi-point own eyes protected',()=>{
    assert.deepEqual([...AI.settledPoints(g,B)].sort((a,b)=>a-b),[i,j,k]);
    const m=AI.legalMovesFiltered(g).find(x=>x.i===i);
    assert.equal(m.eyeFill,false); assert.equal(m.settledWaste,true);
  });
  check(size+'x'+size+' levels never fill protected space',()=>{
    for(const color of [B,W]) {
      g.turn=color;
      for(const level of [1,2,3]) {
        const m=AI.chooseMove(g,level,AI.mulberry32(123));
        assert.ok(m.pass||![i,j,k].includes(m.i));
        if(!m.pass) assert.ok(g.tryMove(m.i,color).legal);
      }
    }
  });
}
check('open or disputed space is not treated as settled',()=>{
  const g=fixture(9,['BBBBBBB','B.....B','BBBBBBB']);
  assert.equal(AI.settledPoints(g,B).size,0);
  assert.ok(AI.legalMovesFiltered(g).some(m=>m.i===10&&!m.settledWaste));
});
check('eye-making move creates two eyes and gets tactical feature',()=>{
  const g=fixture(9,['BBBBBBB','B...BBB','BBBBBBB']);
  const m=AI.legalMovesFiltered(g).find(x=>x.i===11);
  assert.ok(m && !m.settledWaste);
  const tac=AI.moveTactics(g,m);
  assert.equal(tac.makesTwoEyes,true);
  assert.equal(tac.eyeGain,2);
  const picked=AI.chooseMove(g,3,AI.mulberry32(43));
  assert.equal(picked.i,11);
});
check('capture immediately losing own stones is detected',()=>{
  const g=fixture(9,['.W.','WBW','...']);
  // Black at (1,1), only downward liberty; playing down leaves fewer liberties
  // Use a cramped connected group surrounded on all but two edge liberties.
  const h=fixture(9,['.BW','WBW','W.W','WWW']);
  const m=AI.legalMovesFiltered(h).find(x=>x.i===19);
  assert.ok(m);
  const tac=AI.moveTactics(h,m);
  assert.ok(tac.immediateLoss>0);
});
check('same own chain touching twice is not a connection bonus',()=>{
  const g=fixture(9,['BB.','B..']);
  const m=AI.legalMovesFiltered(g).find(x=>x.i===10);
  assert.equal(AI.moveTactics(g,m).merges,false);
});
check('same enemy chain touching twice is not double atari or cut',()=>{
  const g=fixture(9,['WWB','W..','W..','B..']);
  const m=AI.legalMovesFiltered(g).find(x=>x.i===10);
  const t=AI.moveTactics(g,m);
  assert.equal(t.newAtaris.length,1);
  assert.equal(t.cuts,false);
});
check('next-turn capture loss detects an ignored endangered chain',()=>{
  const g=fixture(9,['WBW','WBW','WBW','WBW','W.W','...']);
  const m=AI.legalMovesFiltered(g).find(x=>x.i===8);
  const t=AI.moveTactics(g,m);
  assert.equal(t.immediateLoss,0);
  assert.equal(t.replyCapture,4);
});
console.log('Total '+total+' focused checks passed');