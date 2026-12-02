import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
const env={BOT_TOKEN:'test',ADMIN_KEY:'test',DB:{prepare(){throw Error('Closed window touched recipient database');}}};
async function at(time,fn){const RealDate=Date;globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[time]));}static now(){return RealDate.parse(time)}};try{return await fn()}finally{globalThis.Date=RealDate}}
const request=path=>new Request('https://unit.test'+path,{method:'POST',headers:{'x-admin-key':'test'}});
test('force cannot send at midnight, on another date, or after the morning closes',async()=>{for(const [time,date] of [['2026-12-01T22:34:00Z','2026-12-02'],['2026-12-02T04:05:00Z','2026-12-01'],['2026-12-02T06:30:00Z','2026-12-02']]){for(const endpoint of ['econ-digest','econ-holiday'])await at(time,async()=>{const response=await worker.fetch(request('/admin/'+endpoint+'?force=1&date='+date),env,{});assert.equal(response.status,200);const body=await response.json();assert.equal(body.done,false);assert.ok(body.skipped);assert.equal(body.business_date,date);});}});
test('preview rejects impossible dates without touching storage',async()=>{const response=await worker.fetch(request('/admin/econ-morning?date=2026-13-03&preview=1'),env,{});assert.equal(response.status,400);});
