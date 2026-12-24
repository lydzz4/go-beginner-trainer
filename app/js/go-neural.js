'use strict';
(function(root){
 const E=root.GoEngine;
 function color(c){ if(c===E.BLACK)return 'black';if(c===E.WHITE)return 'white';throw Error('invalid player'); }
 function matrix(g){ return Array.from({length:g.size},(_,y)=>Array.from({length:g.size},(_,x)=>{const c=g.board[y*g.size+x];return c===E.EMPTY?null:color(c)})); }
 function request(game, id, modelUrl, opts={}){
  if(!game||game.phase!=='play'||![9,13,19].includes(game.size))throw Error('invalid game');
  const snap=JSON.parse(JSON.stringify(game.toJSON()));const clone=E.GoGame.fromJSON(snap);
  const previousBoard=clone.undo()?matrix(clone):undefined;const previousPreviousBoard=clone.undo()?matrix(clone):undefined;
  const size=game.size;
  return {type:'katago:analyze',id,analysisGroup:'interactive',positionId:'position-'+id,modelUrl,backend:opts.backend||'wasm',board:matrix(game),previousBoard,previousPreviousBoard,currentPlayer:color(game.turn),moveHistory:game.moves.map(m=>m.t==='p'?{x:-1,y:-1,player:color(m.c)}:{x:m.i%size,y:Math.floor(m.i/size),player:color(m.c)}),komi:game.komi,rules:'chinese',topK:8,visits:opts.visits||24,maxTimeMs:opts.maxTimeMs||2500,wideRootNoise:0,ownershipMode:'none',ignorePreRootHistory:false};
 }
 function legalMove(game,response,id){
  if(!response||response.id!==id||response.type!=='katago:analyze_result'||response.ok!==true||!response.analysis||!Number.isFinite(response.analysis.rootVisits)||response.analysis.rootVisits<1)throw Error('invalid or stale engine result');
  const moves=response.analysis.moves;
  if(!Array.isArray(moves))throw Error('missing moves');
  for(const m of [...moves].sort((a,b)=>(a?.order??999)-(b?.order??999))){
   const move=moveFromCandidate(game,m);if(move)return move;
  }
  throw Error('engine provided no locally legal move');
 }
 // Teaching evidence comes only from the actual engine response and locally verified rules.
 function moveFromCandidate(game, m) {
  if(!m || typeof m!=='object')return null;
  if(m.x===-1&&m.y===-1)return {pass:true,reason:'neural-pass'};
  if(!Number.isInteger(m.x)||!Number.isInteger(m.y)||m.x<0||m.y<0||m.x>=game.size||m.y>=game.size)return null;
  const i=m.y*game.size+m.x;
  return game.tryMove(i,game.turn).legal?{i}:null;
 }
 function sameMove(a,b){return !!a&&!!b&&(a.pass?b.pass===true:!b.pass&&a.i===b.i);}
 function coord(game, m){return m.pass?'停一手':E.coordName(m.i,game.size);}
 function validPV(game,candidate,move){
  if(!Array.isArray(candidate.pv)||!candidate.pv.length)return [];
  const copy=E.GoGame.fromJSON(JSON.parse(JSON.stringify(game.toJSON())));
  const out=[];
  for(const raw of candidate.pv.slice(0,3)){
   if(typeof raw!=='string'||copy.phase!=='play')break;
   const m=raw.toLowerCase()==='pass'?{pass:true}:{i:E.parseCoord(raw,game.size)};
   if(out.length===0&&!sameMove(m,move))return [];
   const side=copy.turn===E.BLACK?'黑':'白';
   if(m.pass){if(!copy.pass())break;}
   else{if(m.i<0||!copy.play(m.i).legal)break;}
   out.push(side+coord(game,m));
  }
  return out;
 }
 function localFacts(game,move){
  if(move.pass)return {text:'本手选择停一手。停一手不一定代表棋局已经结束；需双方连续停一手才进入数子。',capture:0,rescue:0,atari:0,otherCapture:null};
  const sim=game.tryMove(move.i,game.turn);
  const enemy=E.opp(game.turn), oldOwn=E.chainsInAtari(game.board,game.neighbors,game.turn);
  let rescue=0,remainingAtari=0;
  for(const group of oldOwn){
   if(sim.board[group.stones[0]]!==game.turn)continue;
   const libs=E.getGroup(sim.board,game.neighbors,group.stones[0]).libs.length;
   if(libs>1)rescue+=group.stones.length;else if(libs===1)remainingAtari+=group.stones.length;
  }
  const beforeEnemy=new Set(E.chainsInAtari(game.board,game.neighbors,enemy).flatMap(g=>g.stones));
  const newAtari=E.chainsInAtari(sim.board,game.neighbors,enemy).filter(g=>g.stones.every(i=>!beforeEnemy.has(i)));
  const atari=newAtari.reduce((sum,g)=>sum+g.stones.length,0);
  const bits=[];
  if(sim.captured.length)bits.push('立即提掉对方'+sim.captured.length+'枚棋子');
  if(rescue)bits.push('使己方'+rescue+'枚原先只剩一口气的棋子暂时脱离打吃（不等于做活）');
  if(atari)bits.push('让对方'+atari+'枚原先不在打吃中的棋子只剩一口气');
  let otherCapture=null;
  if(!sim.captured.length){
   for(const group of E.chainsInAtari(game.board,game.neighbors,enemy)){
    const i=group.libs[0];
    if(i===move.i)continue;
    const alternative=game.tryMove(i,game.turn);
    if(alternative.legal&&alternative.captured.length>0&&(!otherCapture||alternative.captured.length>otherCapture.count))
     otherCapture={coord:E.coordName(i,game.size),count:alternative.captured.length};
   }
  }
  let text=bits.length?'局部效果：'+bits.join('；')+'。':'本手没有立即提子、解救一气棋或形成新打吃。';
  if(!bits.length&&game.moveNumber<=(game.size===9?12:game.size===13?20:32)){
   const x=move.i%game.size,y=Math.floor(move.i/game.size),dx=Math.min(x,game.size-1-x),dy=Math.min(y,game.size-1-y);
   const band=game.size>=13?3:2;const region=dx<=band&&dy<=band?'角部':Math.min(dx,dy)<=band?'边部':'中央';
   const principle=region==='角部'?'角部可借两条棋盘边围空':region==='边部'?'边部可借一条边发展围空':'中央更适合发展外势，但需要后续连接';
   text+='落点在'+region+'；开局常识：'+principle+'。';
  }
  if(remainingAtari)text+='己方仍有'+remainingAtari+'枚原先被打吃的棋子只剩一口气，可比较救子与舍子。';
  return {text,capture:sim.captured.length,rescue,atari,remainingAtari,otherCapture};
 }
 function reviewResult(game,response,id){
  const chosen=legalMove(game,response,id);
  const raw=[...response.analysis.moves].sort((a,b)=>((a?.order??999)-(b?.order??999)));
  const candidates=[];
  for(const item of raw){
   const move=moveFromCandidate(game,item);
   if(!move||candidates.some(c=>sameMove(c.move,move)))continue;
   const visits=Number.isInteger(item.visits)&&item.visits>=0?item.visits:null;
   candidates.push({move,coord:coord(game,move),visits,pv:validPV(game,item,move)});
   if(candidates.length===3)break;
  }
  const preferred=candidates.find(c=>sameMove(c.move,chosen));
  const alternatives=candidates.filter(c=>!sameMove(c.move,chosen));
  const facts=localFacts(game,chosen);
  const side=game.turn===E.BLACK?'黑棋':'白棋';
  const lines=['KataGo（'+Math.floor(response.analysis.rootVisits)+'次搜索）选择'+side+(chosen.pass?'停一手':'下在 '+coord(game,chosen))+'。',facts.text];
  if(facts.otherCapture)lines.push('也可在 '+facts.otherCapture.coord+' 立即提'+facts.otherCapture.count+'子，但本次搜索未选择该点；不可只凭提子数判断好坏。');
  if(alternatives.length)lines.push('其他合法候选：'+alternatives.map(c=>c.coord).join('、')+'。');
  if(preferred&&preferred.pv.length>1)lines.push('参考变化：'+preferred.pv.join(' → ')+'（搜索中的预测走法，并非必然）。');
  return {text:lines.join('\n'),candidates,facts};
 }
 function createSession({workerUrl,modelUrl,workerFactory=(url)=>new Worker(url,{type:'module'}),timeoutMs=20000}={}){
  let worker=null,seq=0,pending=null;
  const close=()=>{if(worker){worker.terminate();worker=null;}if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(Error('engine canceled'));}};
  const analyze=(game,opts={})=>{
   if(pending)close();const id=++seq,req=request(game,id,modelUrl,opts),key=JSON.stringify(game.toJSON());
   if(!worker)worker=workerFactory(workerUrl);
   return new Promise((resolve,reject)=>{
    const fail=e=>{if(!pending||pending.id!==id)return;clearTimeout(pending.timer);pending=null;close();reject(e instanceof Error?e:Error(String(e)));};
    const timer=setTimeout(()=>fail(Error('engine timeout')),timeoutMs);pending={id,timer,reject};
    worker.onerror=e=>fail(Error(e.message||'worker error'));
    worker.onmessage=({data:d})=>{if(!pending||pending.id!==id)return;if(d.type==='katago:fatal')return fail(Error(d.message));if(d.type!=='katago:analyze_result'||d.id!==id)return;try{if(JSON.stringify(game.toJSON())!==key)throw Error('position changed during search');const mv=legalMove(game,d,id);let review=null;try{review=reviewResult(game,d,id);}catch(e){console.warn('KataGo review unavailable',e);}clearTimeout(timer);pending=null;resolve({move:mv,backend:d.backend,model:d.modelName,visits:d.analysis.rootVisits,review});}catch(e){fail(e);}};
    try { worker.postMessage(req); } catch(e) { fail(e); }
   });
  };
  return {analyze,close};
 }
 const lib={request,legalMove,reviewResult,createSession};root.GoNeural=lib;if(typeof module!=='undefined'&&module.exports)module.exports=lib;
})(typeof window!=='undefined'?window:globalThis);
