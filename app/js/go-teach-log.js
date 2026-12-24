'use strict';
(function(global){
  function valid(entries,moveCount){
    if(!Array.isArray(entries))return [];
    const map=new Map();
    for(const e of entries){
      if(!e||!Number.isInteger(e.move)||e.move<1||e.move>moveCount||typeof e.tag!=='string'||typeof e.text!=='string')continue;
      map.set(e.move,{move:e.move,tag:e.tag.slice(0,40),text:e.text.slice(0,2000),level:['info','ai','good','nice','ok','warn','bad'].includes(e.level)?e.level:'info'});
    }
    return Array.from(map.values()).sort((a,b)=>a.move-b.move);
  }
  function add(entries,entry,moveCount){return valid([...entries,entry],moveCount);}
  function view(entries,moveCount,count){
    const all=valid(entries,moveCount),limit=count===3?3:1;
    return {current:all.slice(-limit).reverse(),history:all.slice(0,Math.max(0,all.length-limit)).reverse()};
  }
  const api={valid,add,view};global.GoTeachLog=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
