'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const E=require('../app/js/go-engine.js');
const AI=require('../app/js/go-ai.js');
assert.equal(AI.normalizeTrainingLevel(1),2);
assert.equal(AI.normalizeTrainingLevel(2),2);
assert.equal(AI.normalizeTrainingLevel(3),3);
assert.equal(AI.normalizeTrainingLevel('3'),3);
for(const v of [undefined,null,0,4,'oops'])assert.equal(AI.normalizeTrainingLevel(v),2);
for(const size of [9,13,19]){
 for(const level of [1,2,3]){
  const g=new E.GoGame(size,5.5);
  assert.deepEqual(AI.chooseMove(g,AI.normalizeTrainingLevel(level),AI.mulberry32(12)),
    AI.chooseMove(g,level===3?3:2,AI.mulberry32(12)));
 }
}
const html=fs.readFileSync(path.join(__dirname,'../app/index.html'),'utf8');
const app=fs.readFileSync(path.join(__dirname,'../app/js/app.js'),'utf8');
const radios=[...html.matchAll(/name="level" value="(\d+)"/g)].map(m=>m[1]);
assert.deepEqual(radios,['2','3','4']);
assert.ok(app.includes('normalizeAppLevel(o.settings.level)'));
assert.ok(app.includes('normalizeAppLevel(App.level)'));
console.log('PASS difficulty mapping, legacy defaults, 9/13/19 engine equivalence, radio values');