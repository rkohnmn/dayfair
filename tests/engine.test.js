import test from 'node:test';
import assert from 'node:assert/strict';
import {apportion,dayNumber,isoDay,parseMoney,reconcile,validateBackup} from '../js/engine.js';
import {exampleData} from '../js/sample.js';
import {makeCSV,makeSummary} from '../js/export.js';
const member=(id,from='2026-09-01',to='2026-09-30',absences=[])=>({id,name:id,from,to,absences});
const bill=(props={})=>({id:'electric',name:'Electric',from:'2026-09-01',to:'2026-09-30',amount:'30.00',fixed:'0.00',fixedRule:'equal',payerId:'A',...props});
const compute=(members,bills)=>reconcile(members,bills);
test('parses money strictly in integer cents',()=>{
  assert.equal(parseMoney('19.9'),1990);assert.equal(parseMoney('0'),0);assert.equal(parseMoney('99999999.99'),9999999999);
  for(const v of ['-1','1e3','1,000','NaN','2.345','1.','', 'Infinity'])assert.throws(()=>parseMoney(v));
});
test('Gregorian UTC date validation is timezone independent',()=>{
  assert.equal(isoDay(dayNumber('2024-02-29')),'2024-02-29');
  assert.throws(()=>dayNumber('2026-02-29'));
  assert.throws(()=>dayNumber('2026-13-05'));
});
test('exact cents from largest remainder, with deterministic ties',()=>{
  assert.deepEqual(apportion(100,[1,1,1]),[34,33,33]);
  assert.deepEqual(apportion(2,[1,1,1]),[1,1,0]);
  assert.equal(apportion(999999,[1,2,3]).reduce((a,b)=>a+b),999999);
});
test('daily occupancy differs from simple person-day weighted splits',()=>{
  const r=compute([member('A'),member('B','2026-09-16')],[bill()]);
  const shares=r.entries[0].shares;
  // First 15 days A alone; last 15 days A+B. A = 15 + 7.5; B = 7.5.
  assert.deepEqual(shares.map(s=>s.due),[2250,750]);
  assert.deepEqual(shares.map(s=>s.daysPresent),[30,15]);
});
test('fixed charges are equal for contracted residents, including absences',()=>{
  const r=compute([member('A'),member('B','2026-09-16','2026-09-30',[{from:'2026-09-16',to:'2026-09-30'}])],[bill({amount:'20',fixed:'20'})]);
  assert.deepEqual(r.entries[0].shares.map(s=>s.due),[1000,1000]);
});
test('fixed charges can instead be prorated by residence days, not presence days',()=>{
  const r=compute([member('A'),member('B','2026-09-16')],[bill({amount:'30',fixed:'30',fixedRule:'days'})]);
  assert.deepEqual(r.entries[0].shares.map(s=>s.due),[2000,1000]);
});
test('uncovered usage day is a hard validation error and names the day',()=>{
  assert.throws(()=>compute([member('A','2026-09-02')],[bill({amount:'12'})]),/2026-09-01/);
  assert.doesNotThrow(()=>compute([member('A','2026-09-02')],[bill({amount:'12',fixed:'12'})]));
});
test('absence on overnight-equivalent boundary is inclusive',()=>{
  const r=compute([member('A'),member('B','2026-09-01','2026-09-30',[{from:'2026-09-01',to:'2026-09-10'}])],[bill()]);
  assert.deepEqual(r.entries[0].shares.map(s=>s.due),[2000,1000]);
});
test('multiple bills settle exactly to zero with payments to creditors',()=>{
  const r=compute([member('A'),member('B'),member('C')],[bill({id:'one',amount:'10.01',payerId:'A'}),bill({id:'two',amount:'5.00',payerId:'B'})]);
  assert.equal(r.total,1501);
  assert.equal(r.balances.reduce((sum,b)=>sum+b.net,0),0);
  assert.equal(r.balances.reduce((sum,b)=>sum+b.due,0),1501);
  assert.equal(r.balances.reduce((sum,b)=>sum+b.paid,0),1501);
  assert.equal(r.transfers.reduce((sum,t)=>sum+t.cents,0),r.balances.filter(b=>b.net>0).reduce((sum,b)=>sum+b.net,0));
});
test('example always reconciles completely',()=>{
  const x=exampleData(),r=compute(x.people,x.bills);
  assert.equal(r.total,35100);assert.equal(r.entries.length,3);
  assert.equal(r.balances.reduce((sum,b)=>sum+b.net,0),0);
  assert.equal(r.entries.reduce((sum,e)=>sum+e.shares.reduce((s,x)=>s+x.due,0),0),35100);
  assert.deepEqual(r.entries[0].shares.map(s=>s.variable),[7667,4667,2666]);
  assert.deepEqual(r.balances.map(b=>[b.paid,b.due,b.net]),[[27600,15886,11714],[7500,10799,-3299],[0,8415,-8415]]);
  assert.deepEqual(r.transfers.map(t=>[t.from,t.to,t.cents]),[['jo','alex',8415],['sam','alex',3299]]);
});
test('tied occupancy remainders keep listed resident order',()=>{
  // Three residents share every day, so each exact usage share is identical and leftover cents follow index order.
  const people=['A','B','C'].map(id=>member(id));
  const r=compute(people,[bill({amount:'1.00'})]);
  assert.deepEqual(r.entries[0].shares.map(s=>s.due),[34,33,33]);
});
test('integer apportionment stays exact when products exceed IEEE-safe integers',()=>{
  const shares=apportion(9999999999,[263783520,131891760,65945880]);
  assert.equal(shares.reduce((a,b)=>a+b,0),9999999999);
  assert.deepEqual(shares,[5714285714,2857142857,1428571428]);
});
test('occupancy cent allocation matches exact rational largest remainders',()=>{
  const people=[
    member('P0','2026-09-06','2026-09-21'),
    member('P1','2026-09-09','2026-09-22'),
    member('P2','2026-09-02','2026-09-23',[{from:'2026-09-04',to:'2026-09-07'}]),
    member('P3','2026-09-05','2026-09-24'),
    member('P4','2026-09-08','2026-09-25'),
    member('P5','2026-09-01','2026-09-26',[{from:'2026-09-03',to:'2026-09-06'}]),
    member('P6','2026-09-04','2026-09-27'),
    member('P7','2026-09-07','2026-09-28')
  ];
  const r=compute(people,[bill({from:'2026-09-01',to:'2026-09-28',amount:'45.55',fixed:'14.45',fixedRule:'days',payerId:'P0'})]);
  assert.deepEqual(r.entries[0].shares.map(s=>s.variable),[256,196,397,368,281,507,599,506]);
  assert.deepEqual(r.entries[0].shares.map(s=>s.due),[399,321,593,546,442,739,813,702]);
});
test('malformed configurations are rejected',()=>{
  assert.throws(()=>compute([member('A'),member('A')],[bill()]),/unique IDs/);
  assert.throws(()=>compute([member('A')],[bill({payerId:'missing'})]),/select a member/);
  assert.throws(()=>compute([member('A')],[bill({amount:'8',fixed:'9'})]),/larger/);
  assert.throws(()=>compute([member('A')],[bill({to:'2025-09-30'})]),/ends before/);
  assert.throws(()=>compute([member('A')],[bill({to:'2028-09-30'})]),/cannot exceed/);
});
test('backup contract validates and round trips',()=>{
  const sample=exampleData();
  assert.deepEqual(validateBackup({format:'dayfair-v1',data:sample}),sample);
  assert.throws(()=>validateBackup({format:'dayfair-v2',data:sample}),/not a Dayfair/);
  assert.throws(()=>validateBackup({format:'dayfair-v1',data:{...sample,currency:'XMR'}}),/currency/);
});
test('CSV export escapes quotes and spreadsheet formula injections',()=>{
  const r=compute([member('A'),{...member('B'),name:'=SUM(1,2)"'}],[bill()]);
  const csv=makeCSV(r,'USD');
  assert.ok(csv.includes('"\'=SUM(1,2)"""'));
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(makeSummary(r,'USD'),/BALANCES/);
});
