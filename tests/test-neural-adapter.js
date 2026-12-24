'use strict';
const assert=require('node:assert/strict');
const E=require('../app/js/go-engine.js');
const N=require('../app/js/go-neural.js');
async function main(){
 for(const size of [9,13,19]){
  const g=new E.GoGame(size,5.5);g.play(size+1);g.pass();g.play(size+2);
  const before=JSON.stringify(g.toJSON()),r=N.request(g,1,'local-model');
  assert.equal(r.board.length,size);
  assert.equal(r.moveHistory[1].x,-1);
  assert.equal(r.currentPlayer,'white');
  assert.equal(r.previousBoard[1][2],null);
  assert.equal(JSON.stringify(g.toJSON()),before);
  const response={id:1,type:'katago:analyze_result',ok:true,analysis:{rootVisits:4,moves:[{x:1,y:1,order:0},{x:-2,y:0,order:1},{x:3,y:3,order:2}]}};
  assert.deepEqual(N.legalMove(g,response,1),{i:3*size+3});
  assert.throws(()=>N.legalMove(g,response,2),/stale/);
 }
 const g=new E.GoGame(9,5.5);
 let fake;
 const factory=()=> (fake={last:null,terminated:false,postMessage(r){this.last=r},terminate(){this.terminated=true}});
 const session=N.createSession({workerFactory:factory,workerUrl:'unused',modelUrl:'local-model',timeoutMs:50});
 let a=session.analyze(g);
 let old=fake;session.close();await assert.rejects(a,/canceled/);assert.equal(old.terminated,true);
 let b=session.analyze(g);g.play(10);
 fake.onmessage({data:{id:fake.last.id,type:'katago:analyze_result',ok:true,analysis:{rootVisits:3,moves:[{x:4,y:4,order:0}]}}});
 await assert.rejects(b,/position changed/);
 let c=session.analyze(g);fake.onmessage({data:{id:fake.last.id,type:'katago:analyze_result',ok:true,backend:'wasm',modelName:'test',analysis:{rootVisits:3,moves:[{x:4,y:4,order:0}]}}});
 assert.deepEqual((await c).move,{i:40});session.close();
 console.log('PASS neural adapter: board/history 3 sizes, invalid/stale moves, cancel, changed position, legal actual response mapping');
}
main().catch(e=>{console.error(e); process.exitCode=1});