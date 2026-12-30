'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createStore,STORAGE_KEY,LEGACY_KEY,placeKey,mergeDay}=require('../app.js');
const {MemoryStorage,browser}=require('./helpers.js');

const date='2026-12-29',otherDate='2026-12-30';
const draft=(title,extra={})=>({title,start:'',end:'',note:'',location:'',...extra});
const make=storage=>createStore(()=>storage);
const read=storage=>JSON.parse(storage.getItem(STORAGE_KEY));
const storedActivity=(id='added-example',extra={})=>({id,date,source:'spontaneous',sourceKey:null,...draft('Example'),...extra});

test('migrates the accepted v1 envelope without losing any statuses or legacy data',()=>{
  const old=JSON.stringify({schemaVersion:1,eventStatuses:{a1:'completed',a2:'skipped'}});
  const legacy='{"a3":true}',storage=new MemoryStorage({[STORAGE_KEY]:old,[LEGACY_KEY]:legacy});
  const state=make(storage);
  assert.equal(state.getStatus('a1'),'completed');assert.equal(state.getStatus('a2'),'skipped');
  assert.equal(state.getStatus('a3'),'pending');assert.equal(storage.getItem(LEGACY_KEY),legacy);
  assert.deepEqual(read(storage),{schemaVersion:3,eventStatuses:{a1:'completed',a2:'skipped'},addedActivities:[],restaurants:[]});
});
test('upgrade keeps v1 bytes intact on a failed migration write and retries after mutation',()=>{
  const old=JSON.stringify({schemaVersion:1,eventStatuses:{a1:'completed'}});
  const storage=new MemoryStorage({[STORAGE_KEY]:old});storage.failWrites=true;
  const state=make(storage);assert.equal(state.getStatus('a1'),'completed');
  assert.equal(storage.getItem(STORAGE_KEY),old);assert.match(state.getWarning(),/could not be saved/);
  storage.failWrites=false;const id=state.addActivity(date,draft('Extra'));
  assert.equal(read(storage).schemaVersion,3);assert.equal(state.getActivity(id).title,'Extra');
  assert.equal(read(storage).eventStatuses.a1,'completed');
});
test('adds uniquely identified flexible and timed activities to the intended date only',()=>{
  const storage=new MemoryStorage();let state=make(storage);
  const a=state.addActivity(date,draft('  Record shop  ',{location:'  123 Main St  ',note:'  Note  ',start:'10:30',end:'11:10'}));
  const b=state.addActivity(otherDate,draft('Walk'));
  assert.notEqual(a,b);assert.match(a,/^added-/);assert.equal(state.getStatus(a),'pending');
  state=make(storage);
  assert.deepEqual(state.getActivities(date),[{id:a,date,source:'spontaneous',sourceKey:null,title:'Record shop',location:'123 Main St',note:'Note',start:'10:30',end:'11:10'}]);
  assert.equal(state.getActivities(otherDate)[0].id,b);
  assert.equal(state.getActivities().length,2);
});
test('guards blank, invalid, oversized and contradictory activity fields before saving',()=>{
  const storage=new MemoryStorage(),state=make(storage);
  for(const fields of [draft('  '),draft('x'.repeat(121)),draft('A',{start:'25:00'}),draft('A',{end:'11:00'}),draft('A',{start:'11:30',end:'11:00'}),draft('A',{note:'x'.repeat(1501)})])
    assert.throws(()=>state.addActivity(date,fields));
  assert.throws(()=>state.addActivity('2026-02-30',draft('A')));
  assert.throws(()=>state.addActivity(date,draft('A'),'place'));
  assert.equal(state.getActivities().length,0);assert.equal(storage.getItem(STORAGE_KEY),null);
});
test('optional source identity is stable and duplicates are blocked per day, but may be added on another date',()=>{
  const storage=new MemoryStorage();let state=make(storage);
  const key=placeKey({name:'  WACKO / Soap Plant  ',area:'Griffith / Los Feliz'});
  assert.equal(key,placeKey({name:'wacko / soap plant',area:'griffith / los feliz'}));
  const id=state.addActivity(date,draft('WACKO / Soap Plant'),'place',key);
  state.editActivity(id,draft('Renamed'));
  state=make(storage);
  assert.throws(()=>state.addActivity(date,draft('WACKO again'),'place',key),/already in your itinerary/);
  const other=state.addActivity(otherDate,draft('WACKO / Soap Plant'),'place',key);
  assert.notEqual(id,other);
  assert.equal(state.getActivity(id).sourceKey,key);
});
test('editing preserves ID, date, source and resolved status and can change time',()=>{
  const storage=new MemoryStorage();let state=make(storage);
  const id=state.addActivity(date,draft('Store'),'place','source-key');
  state.setStatus(id,'completed');
  state.editActivity(id,draft('Store updated',{start:'14:00',end:'15:00'}));
  state=make(storage);
  assert.equal(state.getStatus(id),'completed');
  assert.deepEqual(state.getActivity(id),{id,date,source:'place',sourceKey:'source-key',...draft('Store updated',{start:'14:00',end:'15:00'})});
  assert.throws(()=>state.editActivity(id,draft('')),/activity name/);
  assert.equal(state.getActivity(id).title,'Store updated');
});
test('removal cleans up only the selected added activity and its status',()=>{
  const storage=new MemoryStorage(),state=make(storage);
  const first=state.addActivity(date,draft('One'),'place','key');
  const second=state.addActivity(date,draft('Two'));state.setStatus(first,'skipped');state.setStatus(second,'completed');state.setStatus('a1','completed');
  assert.equal(state.removeActivity(first),true);
  assert.equal(state.getActivity(first),null);assert.equal(state.getStatus(first),'pending');
  assert.equal(state.getStatus(second),'completed');assert.equal(state.getStatus('a1'),'completed');
  assert.equal(state.removeActivity('a1'),false);assert.equal(state.getStatus('a1'),'completed');
  const readded=state.addActivity(date,draft('One'),'place','key');assert.notEqual(readded,first);
});
test('stored copies cannot mutate internal activity state',()=>{
  const state=make(new MemoryStorage());const id=state.addActivity(date,draft('Original'));
  state.getActivities(date)[0].title='tampered';state.getActivity(id).title='tampered again';
  assert.equal(state.getActivity(id).title,'Original');
});
test('invalid v2 additions or unsupported versions are protected against destructive writes',()=>{
  for(const activities of [null,[storedActivity('a1')],[storedActivity('added-a'),storedActivity('added-a')],[storedActivity('added-a',{start:'garbage'})],
    [storedActivity('added-a',{source:'place',sourceKey:'same'}),storedActivity('added-b',{source:'place',sourceKey:'same'})]]){
    const raw=JSON.stringify({schemaVersion:2,eventStatuses:{a1:'completed'},addedActivities:activities});
    const storage=new MemoryStorage({[STORAGE_KEY]:raw}),state=make(storage);
    assert.match(state.getWarning(),/session-only/);state.addActivity(date,draft('Session'));
    assert.equal(storage.getItem(STORAGE_KEY),raw);
  }
});
test('failed addition, edit and removal writes keep full session state for later retry',()=>{
  const storage=new MemoryStorage(),state=make(storage);storage.failWrites=true;
  const id=state.addActivity(date,draft('First'));assert.match(state.getWarning(),/could not be saved/);
  assert.equal(state.editActivity(id,draft('Edited')),false);assert.equal(state.getActivity(id).title,'Edited');
  const id2=state.addActivity(date,draft('Second'));assert.equal(state.removeActivity(id),false);
  storage.failWrites=false;state.setStatus(id2,'skipped');
  assert.equal(read(storage).addedActivities.length,1);assert.equal(read(storage).addedActivities[0].id,id2);
  assert.equal(read(storage).eventStatuses[id2],'skipped');assert.equal(state.getWarning(),'');
});
test('merging inserts timed events chronologically, preserves original relative order and appends flexible events',()=>{
  const day={date,events:[{id:'a1',start:''},{id:'a2',start:'9:00 AM'},{id:'a3',start:'12:00 PM'},{id:'a4',start:'3:00 PM'}]};
  const before=JSON.stringify(day);
  const records=[storedActivity('added-c',{start:'14:30'}),storedActivity('added-e',{start:'09:00'}),storedActivity('added-flex'),storedActivity('added-other',{date:otherDate}),storedActivity('added-early',{start:'08:00'}),storedActivity('added-noon',{start:'12:00',end:'12:45'})];
  const merged=mergeDay(day,records);
  assert.deepEqual(merged.map(e=>e.id),['a1','added-early','a2','added-e','a3','added-noon','added-c','a4','added-flex']);
  assert.equal(merged.find(e=>e.id==='added-noon').start,'12:00 PM');
  assert.equal(merged.find(e=>e.id==='added-noon').end,'12:45 PM');
  assert.equal(merged.at(-1).start,'');assert.equal(JSON.stringify(day),before);
});
test('day reset includes added activities but retains their details and other-day statuses',()=>{
  const storage=new MemoryStorage(),state=make(storage),day={date,events:[{id:'a1',start:'9:00 AM'}]};
  const id=state.addActivity(date,draft('One')),other=state.addActivity(otherDate,draft('Two'));
  state.setStatus('a1','completed');state.setStatus(id,'skipped');state.setStatus(other,'completed');
  assert.deepEqual(state.count(state.eventsForDay(day)),{completed:1,skipped:1,pending:0,total:2});
  state.reset(state.eventsForDay(day).map(e=>e.id));
  assert.equal(state.getActivity(id).title,'One');assert.equal(state.getStatus(id),'pending');assert.equal(state.getStatus(other),'completed');
  assert.deepEqual(state.count(state.eventsForDay(day)),{completed:0,skipped:0,pending:2,total:2});
});

const findPlace=(app,name)=>app.document.querySelectorAll('.place').find(row=>row.querySelector('h3').textContent===name);
const form=(app,values={})=>{
  for(const [key,value] of Object.entries(values))app.id('activity-'+key).value=value;
  app.id('activity-form').submit();
};
const addedRows=app=>app.rows().filter(e=>e.dataset.eventId.startsWith('added-'));
test('UI adds a spontaneous activity, displays map, includes it in progress and navigates to it',()=>{
  const app=browser(new MemoryStorage());const before=JSON.stringify(app.window.TRIP);
  app.id('add-activity').click();
  assert.equal(app.id('activity-title').value,'');assert.equal(app.id('reset').hidden,true);
  form(app,{title:'A new shop',location:'Shop address',start:'12:30',end:'13:00',note:'Quick stop'});
  const added=addedRows(app);assert.equal(added.length,1);assert.equal(added[0].querySelector('h3').textContent,'A new shop');
  assert.equal(added[0].querySelector('.time').textContent,'12:30 PM1:00 PM');
  assert.match(added[0].querySelector('a').href,/Shop%20address/);
  assert.equal(added[0].querySelector('.activity-location').textContent,'Shop address');
  assert.ok(added[0].querySelector('.activity-manage'));assert.equal(app.id('activity-form'),null);
  assert.deepEqual(app.progress(),['0 / 12 completed','0 skipped · 12 pending']);
  assert.equal(JSON.stringify(app.window.TRIP),before);
});
test('UI validation and cancel do not alter the itinerary or storage',()=>{
  const storage=new MemoryStorage(),app=browser(storage);
  app.id('add-activity').click();form(app,{title:'  '});
  assert.match(app.id('activity-form').querySelector('.activity-error').textContent,/activity name/);assert.equal(addedRows(app).length,0);
  form(app,{title:'Bad time',start:'15:30',end:'14:00'});assert.match(app.id('activity-form').querySelector('.activity-error').textContent,/End time/);
  app.id('activity-form').querySelector('.event-action-pending').click();
  assert.equal(app.id('activity-form'),null);assert.equal(addedRows(app).length,0);assert.equal(storage.getItem(STORAGE_KEY),null);
});
test('UI optional place prefills content, adds once, and the place card links to its itinerary item',()=>{
  const storage=new MemoryStorage(),app=browser(storage);
  app.id('tab-places').click();
  const name='WACKO / Soap Plant',p=findPlace(app,name);
  assert.equal(p.querySelector('.place-add').textContent,'Add to day');
  p.querySelector('.place-add').click();
  assert.equal(app.id('activity-title').value,name);assert.match(app.id('activity-location').value,/WACKO/);
  form(app);
  const id=addedRows(app)[0].dataset.eventId;
  assert.equal(read(storage).addedActivities[0].source,'place');
  app.id('tab-places').click();assert.equal(findPlace(app,name).querySelector('.place-add').textContent,'In itinerary');
  findPlace(app,name).querySelector('.place-add').click();
  assert.equal(app.id('tab-plan').getAttribute('aria-selected'),'true');assert.equal(app.row(id).dataset.status,'pending');
  assert.equal(addedRows(app).length,1);
});
test('UI recognizes already scheduled optional stops without creating duplicate cards',()=>{
  const app=browser(new MemoryStorage(),'#day-7');app.id('tab-places').click();
  const p=findPlace(app,'Larry Edmunds Bookshop');
  assert.equal(p.querySelector('.place-add').textContent,'In itinerary');
  p.querySelector('.place-add').click();assert.equal(addedRows(app).length,0);
  assert.equal(app.id('tab-plan').getAttribute('aria-selected'),'true');
});
test('UI visible alternatives may be added, but food cards do not expose place activity controls',()=>{
  const app=browser(new MemoryStorage(),'#day-7');app.id('tab-places').click();
  const p=findPlace(app,'Santa Monica Pier');assert.equal(p.querySelector('.place-add').textContent,'Add to day');
  p.querySelector('.place-add').click();assert.equal(app.id('activity-location').value,'Santa Monica Pier Santa Monica');form(app);
  assert.equal(addedRows(app)[0].querySelector('h3').textContent,'Santa Monica Pier');
  app.id('tab-food').click();assert.equal(app.document.querySelector('.place-add'),null);
});
test('UI edits completed added event without changing status; removal asks for confirmation',()=>{
  const storage=new MemoryStorage(),app=browser(storage);
  app.id('add-activity').click();form(app,{title:'Flexible visit'});
  const id=addedRows(app)[0].dataset.eventId;
  app.row(id).querySelector('.event-action-complete').click();
  app.row(id).querySelector('.event-details').open=true;
  app.row(id).querySelector('.activity-manage').querySelector('.event-action-pending').click();
  form(app,{title:'Changed visit',start:'10:00'});
  assert.equal(app.row(id).dataset.status,'completed');assert.equal(app.row(id).querySelector('.event-details').open,false);
  assert.equal(app.row(id).querySelector('.event-title').textContent,'Changed visit');
  app.setConfirm(false);app.row(id).querySelector('.event-action-remove').click();assert.ok(app.row(id));
  app.setConfirm(true);app.row(id).querySelector('.event-action-remove').click();assert.equal(app.row(id),undefined);
  assert.equal(read(storage).addedActivities.length,0);assert.equal(read(storage).eventStatuses[id],undefined);
  assert.deepEqual(app.progress(),['0 / 11 completed','0 skipped · 11 pending']);
});
test('UI reload, day navigation and reset preserve additions and isolate each day',()=>{
  const storage=new MemoryStorage();let app=browser(storage);
  app.id('add-activity').click();form(app,{title:'Day 1 extra'});const a=addedRows(app)[0].dataset.eventId;
  app.row(a).querySelector('.event-action-skip').click();
  app.day(2);app.id('add-activity').click();form(app,{title:'Day 2 extra'});const b=addedRows(app)[0].dataset.eventId;
  app.row(b).querySelector('.event-action-complete').click();
  app=browser(storage);assert.equal(app.row(a).dataset.status,'skipped');assert.equal(app.row(b),undefined);
  app.id('reset').click();assert.equal(app.row(a).dataset.status,'pending');assert.equal(addedRows(app).length,1);
  app.day(2);assert.equal(app.row(b).dataset.status,'completed');assert.equal(addedRows(app).length,1);
});
test('UI optional place cancel returns to Places; navigating away discards unsaved editor',()=>{
  const app=browser(new MemoryStorage());app.id('tab-places').click();
  findPlace(app,'WACKO / Soap Plant').querySelector('.place-add').click();
  app.id('activity-form').querySelector('.event-action-pending').click();
  assert.equal(app.id('tab-places').getAttribute('aria-selected'),'true');
  findPlace(app,'WACKO / Soap Plant').querySelector('.place-add').click();
  app.day(2);assert.equal(app.id('activity-form'),null);assert.equal(addedRows(app).length,0);
  app.day(1);assert.equal(addedRows(app).length,0);
});
test('UI flags an unsaved activity after a write failure, and retries on subsequent status action',()=>{
  const storage=new MemoryStorage(),app=browser(storage);storage.failWrites=true;
  app.id('add-activity').click();form(app,{title:'Unsaved'});
  const id=addedRows(app)[0].dataset.eventId;assert.equal(app.id('save-status').hidden,false);
  storage.failWrites=false;app.row(id).querySelector('.event-action-complete').click();
  assert.equal(app.id('save-status').hidden,true);assert.equal(read(storage).addedActivities[0].id,id);
  assert.equal(read(storage).eventStatuses[id],'completed');
});
