'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createStore,decodeState,STORAGE_KEY}=require('../app');
const M=require('../memories');
const {MemoryStorage,browser}=require('./helpers');
const date='2026-12-29';
const photo='data:image/jpeg;base64,AA=='; // Validation fixture, not a decoded photograph.
const memory=(props={})=>({id:'memory-fixture',date,createdAt:'2026-12-29T20:00:00Z',note:'A great day',activity:'Lunch',photos:[photo],...props});
const memoryDB=(rows=[])=>({rows,async list(){return this.rows.map(m=>({...m}));},async replaceAll(next){this.rows=next.map(m=>({...m}));}});
test('memory validates text-only, photo-only, and combined records',()=>{
  assert.equal(M.createMemory(date,' note ','',[]).note,'note');
  assert.equal(M.createMemory(date,'','',[photo]).photos[0],photo);
  assert.deepEqual(M.validateMemory(memory()),memory());
  assert.throws(()=>M.createMemory(date,'','',[]),/note or photo/);
  assert.throws(()=>M.validateMemory(memory({photos:['data:text/html;base64,AA==']})),/photo/);
  assert.throws(()=>M.validateMemory(memory({date:'2026-02-30'})),/memory record/);
  assert.throws(()=>M.validateMemories([memory(),memory()]),/Duplicate/);
});
test('recap includes completed items and notes, excludes pending and skipped',()=>{
  const events=[{id:'a1',title:'Science Center'},{id:'a2',title:'Unvisited stop'},{id:'a3',title:'Lunch — cafe'}];
  const statuses={a1:'completed',a2:'skipped',a3:'completed'};
  const recap=M.recapText({title:'Day 1'},'December 29',events,id=>statuses[id],[memory()]);
  assert.match(recap,/Science Center/);assert.match(recap,/Lunch — cafe/);assert.match(recap,/Lunch: A great day/);assert.doesNotMatch(recap,/Unvisited/);
});
test('backup contains current state, additions, restaurants and memories',()=>{
  const s=createStore(()=>new MemoryStorage());
  s.setStatus('a1','completed');
  const id=s.addActivity(date,{title:'Spontaneous',start:'',end:''});
  s.addRestaurant({date},{meal:'Snack',name:'Cafe',start:''});
  const backup=M.makeBackup(s,[memory()]);
  const parsed=M.parseBackup(JSON.stringify(backup),decodeState);
  assert.equal(parsed.execution.eventStatuses.a1,'completed');
  assert.equal(parsed.execution.addedActivities[0].id,id);
  assert.equal(parsed.execution.restaurants[0].name,'Cafe');
  assert.deepEqual(parsed.memories,[memory()]);
});
test('backup rejects wrong format, versions, corrupt progress and memory records',()=>{
  const s=createStore(()=>new MemoryStorage()),b=M.makeBackup(s,[memory()]);
  for(const input of ['bad json',{}, {...b,version:99},{...b,execution:{schemaVersion:77}},{...b,memories:[memory({photos:['javascript:bad']})]}])
    assert.throws(()=>M.parseBackup(input,decodeState));
});
test('restore round trip replaces all statuses, activities, restaurants and memories',async()=>{
  const storage=new MemoryStorage(),s=createStore(()=>storage),db=memoryDB([memory()]);
  s.setStatus('a1','completed');
  const backup=M.parseBackup(M.makeBackup(s,await db.list()),decodeState);
  s.setStatus('a1','skipped');s.addActivity(date,{title:'Later'});s.addRestaurant({date},{meal:'Snack',name:'Later cafe'});await db.replaceAll([]);
  await M.restoreBackup(backup,s,db);
  assert.equal(s.getStatus('a1'),'completed');assert.equal(s.getActivities().length,0);assert.equal(s.getRestaurants().length,0);
  assert.deepEqual(await db.list(),[memory()]);
  assert.equal(createStore(()=>storage).getStatus('a1'),'completed');
});
test('failed localStorage restore retains current progress and rolls back memories',async()=>{
  const storage=new MemoryStorage(),s=createStore(()=>storage),db=memoryDB([memory()]);
  s.setStatus('a1','completed');
  const backup=M.parseBackup(M.makeBackup(s,[]),decodeState);
  s.setStatus('a1','skipped');storage.failWrites=true;
  await assert.rejects(M.restoreBackup(backup,s,db),/Previous data was retained/);
  assert.equal(s.getStatus('a1'),'skipped');assert.deepEqual(await db.list(),[memory()]);
});
test('failed memory restore leaves progress unchanged',async()=>{
  const storage=new MemoryStorage(),s=createStore(()=>storage),db=memoryDB();
  s.setStatus('a1','completed');const backup=M.parseBackup(M.makeBackup(s,[]),decodeState);
  s.setStatus('a1','skipped');db.replaceAll=async()=>{throw Error('Storage full');};
  await assert.rejects(M.restoreBackup(backup,s,db),/Storage full/);
  assert.equal(s.getStatus('a1'),'skipped');
});
test('explicit restore can recover blocked storage without overwriting until validated',()=>{
  const storage=new MemoryStorage({[STORAGE_KEY]:'invalid'}),s=createStore(()=>storage);
  assert.throws(()=>s.exportState(),/cannot be read/);
  assert.throws(()=>s.restoreState({schemaVersion:200}));assert.equal(storage.getItem(STORAGE_KEY),'invalid');
  s.restoreState({schemaVersion:1,eventStatuses:{a1:'completed'}});
  assert.equal(s.getWarning(),'');assert.equal(s.getStatus('a1'),'completed');assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).schemaVersion,3);
});
test('snapshot includes unsaved live session changes without mutating store',()=>{
  const storage=new MemoryStorage(),s=createStore(()=>storage);
  storage.failWrites=true;s.setStatus('a1','completed');
  const snapshot=s.exportState();snapshot.eventStatuses.a1='skipped';
  assert.equal(s.getStatus('a1'),'completed');
});
test('backup and recap assets are included in the updated offline shell',()=>{
  const fs=require('node:fs'),path=require('node:path');
  const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
  assert.match(read('sw.js'),/CACHE='la-trip-v13'/);
  assert.match(read('sw.js'),/\.\/memories\.js/);
  assert.match(read('index.html'),/id="tab-memories"/);
  assert.match(read('index.html'),/id="export-trip"/);
  assert.match(read('index.html'),/id="restore-trip"/);
  assert.match(read('index.html'),/memories\.js.*app\.js/);
});

// Minimal asynchronous IndexedDB fixture; checks the actual adapter and UI event handlers.
// It is deliberately not a substitute for a device/browser test.
function fakeIDB(){
  const values=new Map();
  let opened=false;
  return {open(){
    const req={};
    queueMicrotask(()=>{
      req.result={createObjectStore(){},close(){},transaction(){
        const tx={objectStore(){return {
          getAll(){return {result:[...values.values()].map(x=>({...x}))};},
          put(value){values.set(value.id,{...value});return {result:value.id};},
          delete(id){values.delete(id);return {};},
          clear(){values.clear();return {};}
        };}};
        queueMicrotask(()=>tx.oncomplete?.());
        return tx;
      }};
      if(!opened){opened=true;req.onupgradeneeded?.();}
      req.onsuccess?.();
    });
    return req;
  }};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
async function waitFor(fn){for(let i=0;i<20;i++){const result=fn();if(result)return result;await settle();}throw Error('Expected UI did not appear');}
const findButton=(app,label)=>app.document.querySelectorAll('button').find(b=>b.textContent===label);
test('IndexedDB adapter stores, edits, removes and replaces memory records',async()=>{
  const db=M.createDatabase(fakeIDB());
  assert.deepEqual(await db.list(),[]);
  await db.put(memory()); assert.deepEqual(await db.list(),[memory()]);
  await db.put(memory({note:'Edited'}));assert.equal((await db.list())[0].note,'Edited');
  await db.remove('memory-fixture');assert.deepEqual(await db.list(),[]);
  await db.replaceAll([memory()]);assert.deepEqual(await db.list(),[memory()]);
  await db.replaceAll([]);assert.deepEqual(await db.list(),[]);
});
test('Memories UI saves a note, includes it in the recap, and isolates selected days',async()=>{
  const storage=new MemoryStorage(),indexedDB=fakeIDB();
  const app=browser(storage,'#day-1',{indexedDB});
  app.id('tab-memories').click();await waitFor(()=>app.id('recap-text'));
  app.id('memory-note').value='Today was great';app.id('memory-form').submit();
  await waitFor(()=>app.document.querySelector('.memory-card'));
  assert.match(app.id('recap-text').value,/Today was great/);
  app.day(2);app.id('tab-memories').click();await waitFor(()=>app.id('recap-text'));
  assert.equal(app.document.querySelector('.memory-card'),null);
  const reopened=browser(storage,'#day-1',{indexedDB});
  reopened.id('tab-memories').click();await waitFor(()=>reopened.document.querySelector('.memory-card'));
  assert.match(reopened.id('recap-text').value,/Today was great/);
});
test('memory action on a completed itinerary card retains activity title',async()=>{
  const app=browser(new MemoryStorage(),'#day-1',{indexedDB:fakeIDB()});
  const row=app.rows()[0],title=row.querySelector('h3').textContent;
  row.querySelector('.event-action-complete').click();
  const action=app.row(row.dataset.eventId).querySelector('.memory-event');assert.ok(action);action.click();
  await waitFor(()=>app.id('recap-text'));
  assert.match(app.id('memory-form').textContent,new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  app.id('memory-note').value='A personal memory';app.id('memory-form').submit();
  await waitFor(()=>app.document.querySelector('.memory-card'));
  assert.match(app.id('recap-text').value,/A personal memory/);
});
test('restore UI confirms replacement, cancels without changes, restores when accepted',async()=>{
  const storage=new MemoryStorage(),indexedDB=fakeIDB();
  const app=browser(storage,'#day-1',{indexedDB});
  const backup=M.makeBackup(createStore(()=>new MemoryStorage()),[memory()]);
  const id=app.rows()[0].dataset.eventId;app.rows()[0].querySelector('.event-action-complete').click();
  const file={size:1000,text:async()=>JSON.stringify(backup)};
  app.setConfirm(false);app.id('backup-file').files=[file];await app.id('backup-file').onchange();
  assert.match(app.id('backup-status').textContent,/canceled/);assert.equal(app.row(id).dataset.status,'completed');
  app.setConfirm(true);app.id('backup-file').files=[file];await app.id('backup-file').onchange();
  assert.match(app.id('backup-status').textContent,/restored/);assert.equal(app.row(id).dataset.status,'pending');
  app.id('tab-memories').click();await waitFor(()=>app.document.querySelector('.memory-card'));
  assert.match(app.document.querySelector('.memory-card').textContent,/A great day/);
});

const photo2='data:image/jpeg;base64,AQ==',photo3='data:image/jpeg;base64,Ag==';
const legacyMemory=()=>{const {photos,...rest}=memory();return {...rest,photo:photos[0]};};
test('legacy single-photo and note-only records upgrade without losing their contents',()=>{
  const original=legacyMemory();
  assert.deepEqual(M.validateMemory(original),memory());
  assert.deepEqual(M.validateMemory({...original,photo:''}),memory({photos:[]}));
  assert.equal(original.photo,photo);
  const s=createStore(()=>new MemoryStorage());
  const oldBackup={...M.makeBackup(s,[]),version:1,memories:[original]};
  assert.deepEqual(M.parseBackup(JSON.stringify(oldBackup),decodeState).memories,[memory()]);
});
test('multi-photo backup round trips all photos in order without a hardcoded count cap',()=>{
  const images=Array.from({length:120},(_,i)=>i%2?photo:photo2);
  const m=memory({photos:images});
  const b=M.makeBackup(createStore(()=>new MemoryStorage()),[m]);
  assert.equal(b.version,2);
  assert.deepEqual(M.parseBackup(JSON.stringify(b),decodeState).memories,[m]);
  const normalized=M.validateMemory(m);normalized.photos.pop();assert.equal(m.photos.length,120);
  assert.throws(()=>M.validateMemory(memory({photos:[photo,'javascript:bad']})),/photo/);
});
test('photo processing is sequential, ordered and reports progress; failure rejects batch',async()=>{
  let active=0;const steps=[];
  const result=await M.compressPhotos([photo,photo2,photo3],async input=>{
    assert.equal(active++,0);await settle();active--;return input;
  },(n,total)=>steps.push([n,total]));
  assert.deepEqual(result,[photo,photo2,photo3]);assert.deepEqual(steps,[[0,3],[1,3],[2,3]]);
  await assert.rejects(M.compressPhotos([photo,photo2],async p=>{if(p===photo2)throw Error('Bad photo');return p;}),/Bad photo/);
});
test('share collection flattens every photo across multiple memories in order',()=>{
  assert.deepEqual(M.collectPhotos([memory({photos:[photo,photo2]}),memory({id:'memory-second',photos:[photo3]}),memory({id:'memory-note',photos:[]})]),[
    {date,photo},{date,photo:photo2},{date,photo:photo3}]);
});
function photoFixture(){
  // Fake browser image decoding and canvas JPEG output; real raster decoding is device-tested separately.
  let current;
  class Image {
    constructor(){this.naturalWidth=2000;this.naturalHeight=1000;}
    set src(value){current=value;queueMicrotask(()=>value.bad?this.onerror():this.onload());}
  }
  return {globals:{Image,URL:{createObjectURL:file=>file,revokeObjectURL(){}},atob,File:globalThis.File||require('node:buffer').File},
     canvas:{getContext(){return {fillRect(){},drawImage(){}};},toDataURL(){return current.data;}}};
}
test('UI selects multiple photos, saves a collection, adds more and removes only the selected photo',async()=>{
  const storage=new MemoryStorage(),indexedDB=fakeIDB(),app=browser(storage,'#day-1',{indexedDB,...photoFixture()});
  app.id('tab-memories').click();await waitFor(()=>app.id('recap-text'));
  const chooser=app.id('memory-photo');assert.equal(chooser.multiple,true);
  chooser.files=[{data:photo},{data:photo2}];chooser.onchange();
  app.id('memory-note').value='Collection';app.id('memory-form').submit();
  await waitFor(()=>app.document.querySelectorAll('.memory-image').length===2);
  const db=M.createDatabase(indexedDB),saved=(await db.list())[0];
  assert.deepEqual(Array.from(saved.photos),[photo,photo2]);
  const extra=app.id('photos-'+saved.id);assert.equal(extra.multiple,true);
  extra.files=[{data:photo3}];await extra.onchange();
  await waitFor(()=>app.document.querySelectorAll('.memory-image').length===3);
  assert.deepEqual(Array.from((await db.list())[0].photos),[photo,photo2,photo3]);
  const remove=app.document.querySelectorAll('button').find(b=>b.getAttribute('aria-label')==='Remove photo 2');
  app.setConfirm(false);remove.click();assert.equal((await db.list())[0].photos.length,3);
  app.setConfirm(true);remove.click();await waitFor(()=>app.document.querySelectorAll('.memory-image').length===2);
  assert.deepEqual(Array.from((await db.list())[0].photos),[photo,photo3]);
  const reopened=browser(storage,'#day-1',{indexedDB});reopened.id('tab-memories').click();
  await waitFor(()=>reopened.document.querySelectorAll('.memory-image').length===2);
});
test('failed photo append preserves original photos and note',async()=>{
  const indexedDB=fakeIDB(),db=M.createDatabase(indexedDB);
  await db.put(memory({photos:[photo,photo2]}));
  const app=browser(new MemoryStorage(),'#day-1',{indexedDB,...photoFixture()});
  app.id('tab-memories').click();await waitFor(()=>app.id('photos-memory-fixture'));
  const extra=app.id('photos-memory-fixture');extra.files=[{data:photo3},{bad:true}];await extra.onchange();
  assert.deepEqual(Array.from((await db.list())[0].photos),[photo,photo2]);
  assert.match(app.document.querySelector('.memory-card').textContent,/could not be opened/);
});
test('memory and daily recap share all their photos; unsupported batch is not silently dropped',async()=>{
  const indexedDB=fakeIDB(),db=M.createDatabase(indexedDB),payloads=[];
  await db.put(memory({photos:[photo,photo2]}));
  await db.put(memory({id:'memory-second',photos:[photo3]}));
  let supported=true;
  const app=browser(new MemoryStorage(),'#day-1',{indexedDB,...photoFixture(),
    navigator:{canShare:()=>supported,share:async payload=>payloads.push(payload)}});
  app.id('tab-memories').click();await waitFor(()=>app.id('recap-text'));
  findButton(app,'Share memory').click();await waitFor(()=>payloads.length===1);
  assert.equal(payloads[0].files.length,2);
  findButton(app,'Share recap + photos').click();await waitFor(()=>payloads.length===2);
  assert.equal(payloads[1].files.length,3);
  supported=false;findButton(app,'Share recap + photos').click();await settle();
  assert.equal(payloads.length,2);assert.match(app.document.querySelector('.recap-section').textContent,/cannot share all 3 photos/);
});

test('dedicated photo share passes only image files for a memory and a daily recap',async()=>{
  const indexedDB=fakeIDB(),db=M.createDatabase(indexedDB),payloads=[],checked=[];
  await db.put(memory({photos:[photo,photo2]}));
  await db.put(memory({id:'memory-second',photos:[photo3]}));
  const app=browser(new MemoryStorage(),'#day-1',{indexedDB,...photoFixture(),
    navigator:{canShare:payload=>{checked.push(payload);return !Object.hasOwn(payload,'text');},share:async payload=>payloads.push(payload)}});
  app.id('tab-memories').click();await waitFor(()=>app.id('recap-text'));
  const card=app.document.querySelector('.memory-card'),recap=app.document.querySelector('.recap-section');
  const buttonIn=area=>area.querySelectorAll('button').find(b=>b.textContent==='Share photos');
  buttonIn(card).click();await waitFor(()=>payloads.length===1);
  assert.deepEqual(Object.keys(payloads[0]),['files']);assert.equal(payloads[0].files.length,2);
  assert.ok(payloads[0].files.every(f=>f.type==='image/jpeg'));
  buttonIn(recap).click();await waitFor(()=>payloads.length===2);
  assert.deepEqual(Object.keys(payloads[1]),['files']);assert.equal(payloads[1].files.length,3);
  assert.deepEqual(Object.keys(checked[1]),['files']);
});
