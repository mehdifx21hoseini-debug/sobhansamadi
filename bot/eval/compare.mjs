// Both ledgers must be built from the same input in the same order.
// Print counts only. Stop on lost reference coverage, routing, or delivery.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const load=path=>JSON.parse(readFileSync(path,'utf8'));
const [left,right]=process.argv.slice(2).map(load);
assert.ok(left?.length>0 && left.length===right?.length,'Expected two equal, nonempty ledgers');
const regressions={route:0,hit:0,exact:0,delivery:0};
const improvements={route:0,hit:0,exact:0};
let toHuman=0,fromHuman=0,unverified=0;
for(let i=0;i<left.length;i++){
  const a=left[i],b=right[i];
  for(const key of ['n','prior','ref','logged','known','review']){
    if(a[key]!==b[key])throw Error('Different input at row '+(i+1));
  }
  if(b.failed || b.replies!==1)regressions.delivery++;
  for(const metric of ['route','hit','exact']){
    if(a[metric]===true && b[metric]!==true)regressions[metric]++;
    if(a[metric]===false && b[metric]===true)improvements[metric]++;
  }
  if(a.replay==='human' && ['auto','context'].includes(b.replay))fromHuman++;
  if(b.replay==='human' && ['auto','context'].includes(a.replay))toHuman++;
  if(!b.ref)unverified++;
}
console.log(JSON.stringify({cases:left.length,unverified,toHuman,fromHuman,improvements,regressions}));
if(Object.values(regressions).some(Boolean))process.exitCode=1;
