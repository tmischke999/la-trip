'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createStore,STORAGE_KEY,LEGACY_KEY}=require('../app.js');

const {MemoryStorage,browser}=require('./helpers.js');
const makeStore=storage=>createStore(()=>storage);
const eventList=(...ids)=>ids.map(id=>({id}));
const stored=storage=>JSON.parse(storage.getItem(STORAGE_KEY));
const expectedState=eventStatuses=>({schemaVersion:3,eventStatuses,addedActivities:[],restaurants:[]});
test('new state defaults to pending, and counts statuses separately',()=>{
  const storage=new MemoryStorage(),state=makeStore(storage);
  assert.equal(state.getStatus('a1'),'pending');
  assert.deepEqual(state.count(eventList('a1','a2','a3')),{completed:0,skipped:0,pending:3,total:3});
  assert.equal(storage.getItem(STORAGE_KEY),null);
  state.setStatus('a1','completed');state.setStatus('a2','skipped');
  assert.deepEqual(state.count(eventList('a1','a2','a3')),{completed:1,skipped:1,pending:1,total:3});
  assert.deepEqual(stored(storage),expectedState({a1:'completed',a2:'skipped'}));
});
test('legacy checkmarks migrate to completed only, preserving the original record',()=>{
  const legacy=JSON.stringify({a1:true,a2:false,a3:true});
  const storage=new MemoryStorage({[LEGACY_KEY]:legacy}),state=makeStore(storage);
  assert.deepEqual(stored(storage),expectedState({a1:'completed',a3:'completed'}));
  assert.equal(state.getStatus('a2'),'pending');
  assert.equal(storage.getItem(LEGACY_KEY),legacy);
});
test('new-format data takes precedence; reset does not resurrect migrated checkmarks',()=>{
  const storage=new MemoryStorage({[LEGACY_KEY]:'{"a1":true}',[STORAGE_KEY]:JSON.stringify(expectedState({a1:'skipped'}))});
  let state=makeStore(storage);
  assert.equal(state.getStatus('a1'),'skipped');
  state.reset(['a1']);state=makeStore(storage);
  assert.equal(state.getStatus('a1'),'pending');
  assert.deepEqual(stored(storage),expectedState({}));
});
test('state survives recreation; completing, skipping and undo are reversible',()=>{
  const storage=new MemoryStorage();
  let state=makeStore(storage);
  state.setStatus('a1','completed');state.setStatus('a2','skipped');state=makeStore(storage);
  assert.equal(state.getStatus('a1'),'completed');assert.equal(state.getStatus('a2'),'skipped');
  state.setStatus('a1','skipped');state.setStatus('a2','completed');state.setStatus('a1','pending');
  state=makeStore(storage);
  assert.equal(state.getStatus('a1'),'pending');assert.equal(state.getStatus('a2'),'completed');
});
test('day reset preserves other days and unknown event IDs',()=>{
  const storage=new MemoryStorage(),state=makeStore(storage);
  state.setStatus('a1','completed');state.setStatus('a2','skipped');state.setStatus('a3','completed');
  state.reset(['a1','a2']);
  assert.deepEqual(stored(storage),expectedState({a3:'completed'}));
});
test('invalid status cannot enter state; inherited property names do not resolve',()=>{
  const state=makeStore(new MemoryStorage());
  assert.equal(state.getStatus('toString'),'pending');
  assert.throws(()=>state.setStatus('a1','maybe'),/Invalid/);
  assert.throws(()=>state.setStatus('','completed'),/Invalid/);
});
test('malformed legacy data is preserved; new status changes persist with migration warning',()=>{
  const storage=new MemoryStorage({[LEGACY_KEY]:'bad json'}),state=makeStore(storage);
  assert.match(state.getWarning(),/Old checkmarks/);
  assert.equal(state.setStatus('a1','completed'),true);
  assert.deepEqual(stored(storage),expectedState({a1:'completed'}));assert.equal(storage.getItem(LEGACY_KEY),'bad json');
  assert.match(state.getWarning(),/Old checkmarks/);
});
test('malformed or unsupported current state is not overwritten',()=>{
  for(const raw of ['bad json','null','[]','{"schemaVersion":4,"eventStatuses":{},"addedActivities":[],"restaurants":[]}','{"schemaVersion":1,"eventStatuses":{"a1":"bogus"}}']){
    const storage=new MemoryStorage({[STORAGE_KEY]:raw}),state=makeStore(storage);
    assert.match(state.getWarning(),/session-only/);
    assert.equal(state.setStatus('a1','completed'),false);
    assert.equal(state.getStatus('a1'),'completed');
    assert.equal(storage.getItem(STORAGE_KEY),raw);
  }
});
test('write failure keeps the current session state and warns, retry saves on next mutation',()=>{
  const storage=new MemoryStorage(),state=makeStore(storage);
  storage.failWrites=true;
  assert.equal(state.setStatus('a1','completed'),false);
  assert.equal(state.getStatus('a1'),'completed');
  assert.match(state.getWarning(),/could not be saved/);
  storage.failWrites=false;
  assert.equal(state.setStatus('a2','skipped'),true);
  assert.deepEqual(stored(storage),expectedState({a1:'completed',a2:'skipped'}));
  assert.equal(state.getWarning(),'');
});
test('storage access exception does not prevent session-only use',()=>{
  const state=createStore(()=>{throw new Error('localStorage denied');});
  assert.match(state.getWarning(),/session-only/);
  assert.equal(state.setStatus('a2','skipped'),false);
  assert.equal(state.getStatus('a2'),'skipped');
});

test('pending itinerary retains all scheduled rows and existing map/detail affordances',()=>{
  const app=browser(new MemoryStorage());
  assert.equal(app.rows().length,11);
  assert.equal(app.rows()[0].dataset.status,'pending');
  const routeRow=app.row('a6');
  assert.equal(routeRow.querySelectorAll('a').length,2);
  assert.ok(routeRow.querySelector('.route'));
  assert.ok(routeRow.querySelector('.event-action-complete'));
  assert.ok(routeRow.querySelector('.event-action-skip'));
  assert.deepEqual(app.progress(),['0 / 11 completed','0 skipped · 11 pending']);
});
test('complete and skip collapse only the affected cards in chronological order; undo restores content',()=>{
  const app=browser(new MemoryStorage());
  const ids=app.rows().map(row=>row.dataset.eventId),first=ids[0],second=ids[1],third=app.row(ids[2]);
  app.row(first).querySelector('.event-action-complete').click();
  assert.equal(app.row(first).querySelector('.event-details').open,false);
  assert.equal(app.row(first).querySelector('.event-status').textContent,'Completed');
  assert.equal(app.document.activeElement,app.row(first).querySelector('.event-summary'));
  app.row(second).querySelector('.event-action-skip').click();
  assert.equal(app.row(second).querySelector('.event-details').open,false);
  assert.equal(app.row(second).querySelector('.event-status').textContent,'Skipped');
  assert.deepEqual(app.progress(),['1 / 11 completed','1 skipped · 9 pending']);
  assert.deepEqual(app.rows().map(row=>row.dataset.eventId),ids);
  assert.equal(app.row(ids[2]),third);
  app.row(second).querySelector('.event-details').open=true;
  assert.equal(app.row(second).querySelectorAll('a').length,2);
  app.row(second).querySelector('.event-action-pending').click();
  assert.equal(app.row(second).dataset.status,'pending');
  assert.equal(app.row(second).querySelectorAll('a').length,2);
  assert.equal(app.document.activeElement,app.row(second).querySelector('.event-action-complete'));
  assert.deepEqual(app.progress(),['1 / 11 completed','0 skipped · 10 pending']);
});
test('changing a resolved status collapses again and updates progress',()=>{
  const app=browser(new MemoryStorage()),id=app.rows()[0].dataset.eventId;
  app.row(id).querySelector('.event-action-complete').click();
  app.row(id).querySelector('.event-details').open=true;
  app.row(id).querySelector('.event-action-skip').click();
  assert.equal(app.row(id).dataset.status,'skipped');
  assert.equal(app.row(id).querySelector('.event-details').open,false);
  app.row(id).querySelector('.event-action-complete').click();
  assert.deepEqual(app.progress(),['1 / 11 completed','0 skipped · 10 pending']);
});
test('reload and day navigation preserve both statuses, tab behavior, and hidden progress',()=>{
  const storage=new MemoryStorage();let app=browser(storage);
  const first=app.rows()[0].dataset.eventId,second=app.rows()[1].dataset.eventId;
  app.row(first).querySelector('.event-action-complete').click();app.row(second).querySelector('.event-action-skip').click();
  app=browser(storage);
  assert.equal(app.row(first).dataset.status,'completed');assert.equal(app.row(second).dataset.status,'skipped');
  assert.equal(app.row(first).querySelector('.event-details').open,false);
  app.id('tab-places').click();assert.equal(app.id('progress').hidden,true);assert.equal(app.id('reset').hidden,true);assert.ok(app.document.querySelector('.place'));
  app.id('tab-food').click();assert.ok(app.document.querySelector('.place'));
  app.day(2);assert.deepEqual(app.progress(),['0 / 14 completed','0 skipped · 14 pending']);
  app.day(1);assert.equal(app.row(first).dataset.status,'completed');assert.equal(app.row(second).dataset.status,'skipped');
  assert.equal(app.id('progress').hidden,false);
});
test('reset prompt cancellation preserves state, acceptance affects only selected day',()=>{
  const storage=new MemoryStorage(),app=browser(storage);
  const first=app.rows()[0].dataset.eventId,second=app.rows()[1].dataset.eventId;
  app.row(first).querySelector('.event-action-complete').click();app.row(second).querySelector('.event-action-skip').click();
  app.day(2);const other=app.rows()[0].dataset.eventId;app.row(other).querySelector('.event-action-complete').click();
  app.day(1);app.setConfirm(false);app.id('reset').click();assert.equal(app.row(first).dataset.status,'completed');
  app.setConfirm(true);app.id('reset').click();assert.equal(app.row(first).dataset.status,'pending');assert.equal(app.row(second).dataset.status,'pending');
  app.day(2);assert.equal(app.row(other).dataset.status,'completed');
});
test('UI visibly warns when saving fails and clears warning on a successful retry',()=>{
  const storage=new MemoryStorage(),app=browser(storage);
  storage.failWrites=true;app.rows()[0].querySelector('.event-action-complete').click();
  assert.equal(app.id('save-status').hidden,false);assert.match(app.id('save-status').textContent,/could not be saved/);
  storage.failWrites=false;app.rows()[1].querySelector('.event-action-skip').click();
  assert.equal(app.id('save-status').hidden,true);
  assert.deepEqual(app.progress(),['1 / 11 completed','1 skipped · 9 pending']);
});
test('all nine revised itinerary day lengths and planned data is not mutated',()=>{
  const app=browser(new MemoryStorage());
  const before=JSON.stringify(app.window.TRIP);
  [3,11,14,5,9,9,8,9,1].forEach((count,index)=>{
    app.day(index);assert.equal(app.rows().length,count);
    app.rows()[0].querySelector('.event-action-skip').click();
  });
  assert.equal(JSON.stringify(app.window.TRIP),before);
});
test('service worker uses a new cache version and precache paths exist',()=>{
  const root=path.join(__dirname,'..'),sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
  assert.match(sw,/CACHE='la-trip-v15'/);
  const list=sw.match(/const ASSETS=(\[.*?\]);/)[1];
  const assets=JSON.parse(list.replaceAll("'",'"'));
  for(const asset of assets)assert.ok(fs.existsSync(path.resolve(root,asset)),asset);
});

test('weather deferrals are collapsed, excluded from progress and preserve existing stored records',()=>{
  const saved=expectedState({a2:'completed',a3:'completed',a5:'completed',a6:'skipped',a34:'skipped'});
  const storage=new MemoryStorage({[STORAGE_KEY]:JSON.stringify(saved)});
  const app=browser(storage,'#day-2');
  const group=app.document.querySelector('.weather-deferred');
  assert.ok(group);assert.equal(group.open,false);
  assert.match(group.textContent,/Square Enix merchandise shop/);
  assert.match(group.textContent,/Previously marked: skipped/);
  assert.deepEqual(app.progress(),['0 / 14 completed','0 skipped · 14 pending']);
  assert.equal(app.row('a34'),undefined);
  app.day(4);assert.match(app.document.querySelector('.weather-deferred').textContent,/Urban Light/);
  assert.equal(app.progress()[0],'0 / 9 completed');
  app.day(0);assert.equal(app.row('a2').dataset.status,'completed');
  app.day(1);assert.equal(app.row('a5').dataset.status,'completed');assert.equal(app.row('a6').dataset.status,'skipped');
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)),saved);
});
