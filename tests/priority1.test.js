'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createStore,STORAGE_KEY,LEGACY_KEY}=require('../app.js');

class MemoryStorage {
  constructor(initial={}) { this.values=new Map(Object.entries(initial)); this.failWrites=false; this.failReads=false; }
  getItem(key) { if(this.failReads)throw new Error('Storage blocked');return this.values.get(key)??null; }
  setItem(key,value) { if(this.failWrites)throw new Error('Storage full');this.values.set(key,String(value)); }
}
const makeStore=storage=>createStore(()=>storage);
const eventList=(...ids)=>ids.map(id=>({id}));
const stored=storage=>JSON.parse(storage.getItem(STORAGE_KEY));
const expectedState=eventStatuses=>({schemaVersion:1,eventStatuses});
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
  for(const raw of ['bad json','null','[]','{"schemaVersion":2,"eventStatuses":{}}','{"schemaVersion":1,"eventStatuses":{"a1":"bogus"}}']){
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

// Minimal DOM test fixture. Runs production rendering and click handlers, but does
// not emulate browser layout, native disclosure toggling, CSS, or service workers.
class Node {
  constructor(tag,document){this.tag=tag;this.document=document;this.children=[];this.parent=null;this.className='';this.dataset={};this.attrs={};this.hidden=false;this.open=false;this._text='';}
  set textContent(value){this._text=String(value);this.replaceChildren();}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('');}
  append(...nodes){for(const n of nodes){if(n.tag==='fragment'){this.append(...n.children.slice());continue;}if(n.parent){const i=n.parent.children.indexOf(n);if(i>=0)n.parent.children.splice(i,1);}n.parent=this;this.children.push(n);}}
  replaceChildren(...nodes){for(const child of this.children)child.parent=null;this.children=[];this.append(...nodes);}
  before(node){const i=this.parent.children.indexOf(this);node.parent=this.parent;this.parent.children.splice(i,0,node);}
  replaceWith(node){const parent=this.parent,i=parent.children.indexOf(this);node.parent=parent;parent.children[i]=node;this.parent=null;}
  setAttribute(k,v){this.attrs[k]=String(v);}
  getAttribute(k){return this.attrs[k]??null;}
  matches(selector){
    if(selector.startsWith('.'))return this.className.split(/\s+/).includes(selector.slice(1));
    if(selector.startsWith('#'))return this.id===selector.slice(1);
    if(selector==='[role=tab]')return this.attrs.role==='tab';
    return this.tag===selector;
  }
  querySelectorAll(selector){
    const parts=selector.split(',').map(s=>s.trim()),result=[];
    const visit=node=>{for(const child of node.children){if(parts.some(s=>child.matches(s)))result.push(child);visit(child);}};
    visit(this);return result;
  }
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  focus(){this.document.activeElement=this;}
  scrollIntoView(){}
  click(){this.onclick?.();}
}
function browser(storage,hash='#day-1'){
  const document={activeElement:null,createElement(tag){return new Node(tag,this);},
    createDocumentFragment(){return new Node('fragment',this);},
    querySelector(s){return this.root.querySelector(s);},querySelectorAll(s){return this.root.querySelectorAll(s);}};
  document.root=document.createElement('root');
  const append=(tag,id,cls,parent=document.root)=>{
    const n=document.createElement(tag);n.id=id;n.className=cls||'';parent.append(n);return n;
  };
  for(const [tag,id] of [['button','today'],['nav','days'],['p','day-meta'],['h2','day-title'],['p','area'],['div','progress'],['p','save-status'],['section','content'],['p','offline-status'],['button','reset']])append(tag,id);
  for(const tab of ['plan','places','food']){const n=append('button','tab-'+tab);n.dataset.tab=tab;n.setAttribute('role','tab');}
  let ok=true;
  const location={hash};
  const window={localStorage:storage,scrollTo(){},addEventListener(){}};
  const context=vm.createContext({document,window,location,history:{replaceState(_a,_b,h){location.hash=h;}},navigator:{},confirm(){return ok;},Intl,Date});
  for(const file of ['data.js','app.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),context,{filename:file});
  return {document,window,location,storage,setConfirm(v){ok=v;},id(id){return document.querySelector('#'+id);},rows(){return document.querySelectorAll('.event');},row(id){return this.rows().find(row=>row.dataset.eventId===id);},day(index){this.id('days').children[index].click();},progress(){return this.id('progress').children.map(n=>n.textContent);}};
}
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
  app.day(2);assert.deepEqual(app.progress(),['0 / 9 completed','0 skipped · 9 pending']);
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
test('all nine itinerary day lengths unchanged and planned data is not mutated',()=>{
  const app=browser(new MemoryStorage());
  const before=JSON.stringify(app.window.TRIP);
  [3,11,9,17,12,9,8,8,1].forEach((count,index)=>{
    app.day(index);assert.equal(app.rows().length,count);
    app.rows()[0].querySelector('.event-action-skip').click();
  });
  assert.equal(JSON.stringify(app.window.TRIP),before);
});
test('service worker uses a new cache version and precache paths exist',()=>{
  const root=path.join(__dirname,'..'),sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
  assert.match(sw,/CACHE='la-trip-v8'/);
  const list=sw.match(/const ASSETS=(\[.*?\]);/)[1];
  const assets=JSON.parse(list.replaceAll("'",'"'));
  for(const asset of assets)assert.ok(fs.existsSync(path.resolve(root,asset)),asset);
});
