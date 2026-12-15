import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source = readFileSync(new URL('../../src/econ-app/app.js',import.meta.url),'utf8');
const clock = source.slice(source.indexOf('function tzParts('),source.indexOf('function instantAt('));
const view = source.slice(source.indexOf('function zoneFor('),source.indexOf('var DOW_FA'));
const sandbox={Intl,Date,TEHRAN:'Asia/Tehran',localStorage:{getItem:()=> 'broker3'}};
vm.createContext(sandbox);vm.runInContext(clock+'\n'+view,sandbox);
test('saved broker selection uses seasonal GMT and clock conversions for event date',()=>{
 for(const [at,zone,time] of [
 ['2026-12-15T12:00:00Z','Etc/GMT-2','14:00'],
 ['2026-07-15T12:00:00Z','Etc/GMT-3','15:00'],
 ['2027-01-15T12:00:00Z','Etc/GMT-2','14:00'],
 ]) {
  assert.equal(sandbox.VIEW(Date.parse(at)),zone);
  assert.equal(sandbox.offsetLabel(zone,new Date(at)),zone==='Etc/GMT-2'?'GMT+2':'GMT+3');
  assert.equal(sandbox.viewZone.key,'broker3');
 }
});
test('spring/fall follow US DST including weeks when Europe differs',()=>{
 for(const [at,offset] of [
 ['2026-03-08T06:59:59Z',2],['2026-03-08T07:00:00Z',3],
 ['2026-03-20T12:00:00Z',3],['2026-10-28T12:00:00Z',3],
 ['2026-11-01T05:59:59Z',3],['2026-11-01T06:00:00Z',2],
 ['2027-03-14T06:59:59Z',2],['2027-03-14T07:00:00Z',3],
 ['2027-11-07T05:59:59Z',3],['2027-11-07T06:00:00Z',2],
 ])assert.equal(sandbox.VIEW(Date.parse(at)),`Etc/GMT-${offset}`,at);
});
test('other viewing zones retain their IANA rules',()=>{
 for(const key of ['tehran','london','newyork','tokyo','sydney','broker2']) {
  const entry=sandbox.viewZoneByKey(key);
  assert.equal(sandbox.zoneFor(entry,Date.parse('2026-12-15T12:00:00Z')),entry.zone);
 }
});
