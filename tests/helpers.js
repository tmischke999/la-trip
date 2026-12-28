'use strict';
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
class MemoryStorage {
  constructor(initial={}) { this.values=new Map(Object.entries(initial)); this.failWrites=false; this.failReads=false; }
  getItem(key) { if(this.failReads)throw new Error('Storage blocked');return this.values.get(key)??null; }
  setItem(key,value) { if(this.failWrites)throw new Error('Storage full');this.values.set(key,String(value)); }
}
// Minimal DOM test fixture. Runs production rendering and click handlers, but does
// not emulate browser layout, native disclosure toggling, CSS, or service workers.
class Node {
  constructor(tag,document){this.tag=tag;this.document=document;this.children=[];this.parent=null;this.className='';this.dataset={};this.attrs={};this.hidden=false;this.open=false;this._text='';}
  set textContent(value){this._text=String(value);this.replaceChildren();}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('');}
  get isConnected(){return this===this.document.root||!!this.parent?.isConnected;}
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
  select(){this.selected=true;}
  scrollIntoView(){}
  click(){this.onclick?.();}
  submit(){this.onsubmit?.({preventDefault(){}});}
}
function browser(storage,hash='#day-1',options={}){
  const document={activeElement:null,createElement(tag){const n=new Node(tag,this);if(tag==='canvas'&&options.canvas)Object.assign(n,options.canvas);return n;},
    createDocumentFragment(){return new Node('fragment',this);},
    querySelector(s){return this.root.querySelector(s);},querySelectorAll(s){return this.root.querySelectorAll(s);}};
  document.root=document.createElement('root');
  const append=(tag,id,cls,parent=document.root)=>{
    const n=document.createElement(tag);n.id=id;n.className=cls||'';parent.append(n);return n;
  };
  for(const [tag,id] of [['header','page-top'],['button','return-to-top'],['button','today'],['nav','days'],['p','day-meta'],['h2','day-title'],['p','area'],['div','progress'],['p','save-status'],['section','content'],['p','offline-status'],['button','reset']])append(tag,id);
  if(options.indexedDB){append('button','export-trip');append('button','restore-trip');append('input','backup-file');append('p','backup-status');}
  for(const tab of (options.indexedDB?['plan','places','food','memories']:['plan','places','food'])){const n=append('button','tab-'+tab);n.dataset.tab=tab;n.setAttribute('role','tab');}
  let ok=true;
  const location={hash};
  const listeners={};
  const window={localStorage:storage,indexedDB:options.indexedDB,scrollY:0,lastScroll:null,
    scrollTo(params){this.lastScroll=params;this.scrollY=params.top;listeners.scroll?.();},
    addEventListener(type,callback){listeners[type]=callback;},
    matchMedia(){return {matches:!!options.reducedMotion};}};
  const context=vm.createContext({document,window,location,history:{replaceState(_a,_b,h){location.hash=h;}},navigator:options.navigator||{},confirm(){return ok;},Intl,Date,...options.globals});
  for(const file of (options.indexedDB?['data.js','memories.js','app.js']:['data.js','app.js']))vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),context,{filename:file});
  return {document,window,location,storage,setConfirm(v){ok=v;},id(id){return document.querySelector('#'+id);},rows(){return document.querySelectorAll('.event');},row(id){return this.rows().find(row=>row.dataset.eventId===id);},day(index){this.id('days').children[index].click();},progress(){return this.id('progress').children.map(n=>n.textContent);}};
}

module.exports={MemoryStorage,browser};
