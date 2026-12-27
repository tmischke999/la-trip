'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createStore,STORAGE_KEY,mergeDay,mealFor}=require('../app.js');
const {MemoryStorage,browser}=require('./helpers.js');
const date='2026-12-29';
const breakfast={id:'a5',title:'Breakfast',type:'Meal',start:'7:30 AM',end:'8:10 AM',note:'',maps:[],route:null};
const lunch={id:'a9',title:'Lunch',type:'Meal',start:'12:00 PM',end:'1:00 PM',note:'Original restaurant',maps:['Original destination'],route:null};
const day={date,events:[breakfast,lunch,{id:'a10',title:'Travel',type:'Travel',start:'1:00 PM',end:'2:00 PM',note:'',maps:[],route:null}]};
const input=(name,extra={})=>({name,location:'',note:'',meal:'Snack',start:'',...extra});
const make=s=>createStore(()=>s);
const read=s=>JSON.parse(s.getItem(STORAGE_KEY));
test('v2 migration preserves activities and statuses',()=>{
  const a={id:'added-example',date,source:'spontaneous',sourceKey:null,title:'Shop',location:'',note:'',start:'',end:''};
  const s=new MemoryStorage({[STORAGE_KEY]:JSON.stringify({schemaVersion:2,eventStatuses:{a5:'completed','added-example':'skipped'},addedActivities:[a]})});
  const store=make(s);
  assert.deepEqual(store.getActivities(),[a]);assert.equal(store.getStatus('a5'),'completed');assert.equal(store.getStatus(a.id),'skipped');
  assert.deepEqual(read(s),{schemaVersion:3,eventStatuses:{a5:'completed','added-example':'skipped'},addedActivities:[a],restaurants:[]});
});
test('existing meal restaurant replaces only its runtime card without adding to total or changing status or plan',()=>{
  const s=new MemoryStorage(),store=make(s),before=JSON.stringify(day);
  store.setStatus('a9','completed');store.setMealRestaurant(day,'a9',input('New Cafe',{location:'123 Main St',note:'Good food'}));
  const events=store.eventsForDay(day),meal=events[1];
  assert.equal(events.length,3);assert.equal(meal.id,'a9');assert.equal(meal.title,'Lunch — New Cafe');
  assert.equal(meal.start,lunch.start);assert.equal(meal.end,lunch.end);assert.deepEqual(meal.maps,['New Cafe 123 Main St']);
  assert.match(meal.originalPlan,/Original restaurant/);assert.equal(store.getStatus('a9'),'completed');
  assert.equal(JSON.stringify(day),before);
});
test('replacing or removing a restaurant keeps the planned meal and its status',()=>{
  const s=new MemoryStorage(),store=make(s);
  store.setMealRestaurant(day,'a9',input('One'));store.setStatus('a9','skipped');
  store.setMealRestaurant(day,'a9',input('Two'));assert.equal(store.getRestaurants().length,1);
  assert.equal(store.getRestaurant('a9').name,'Two');assert.equal(store.getStatus('a9'),'skipped');
  store.removeRestaurant(day,'a9');assert.equal(store.getRestaurant('a9'),null);
  assert.deepEqual(store.eventsForDay(day)[1],lunch);assert.equal(store.getStatus('a9'),'skipped');
});
test('extra restaurants are separate timed or flexible events, editable and removable',()=>{
  const s=new MemoryStorage(),store=make(s);
  const first=store.addRestaurant(day,input('Coffee',{meal:'Snack',start:'10:00'}));
  const second=store.addRestaurant(day,input('Cocktail',{meal:'Drinks'}));
  assert.deepEqual(store.eventsForDay(day).map(e=>e.id),['a5',first,'a9','a10',second]);
  store.setStatus(first,'completed');store.editRestaurant(day,first,input('Coffee Bar',{meal:'Snack',start:'10:30'}));
  const reload=make(s);assert.equal(reload.getRestaurant(first).name,'Coffee Bar');assert.equal(reload.getStatus(first),'completed');
  assert.equal(reload.eventsForDay(day)[1].type,'Meal');assert.equal(reload.eventsForDay(day)[1].start,'10:30 AM');
  reload.removeRestaurant(day,first);assert.equal(reload.getRestaurant(first),null);assert.equal(reload.getStatus(first),'pending');assert.equal(reload.getRestaurant(second).name,'Cocktail');
});
test('meal selection rejects nonmeal events, wrong dates, empty restaurants and invalid time',()=>{
  const store=make(new MemoryStorage());assert.throws(()=>store.setMealRestaurant(day,'a10',input('X')),/meal/);
  assert.throws(()=>store.setMealRestaurant(day,'other',input('X')),/meal/);
  assert.throws(()=>store.addRestaurant(day,input('  ')),/restaurant name/);
  assert.throws(()=>store.addRestaurant(day,input('X',{meal:'Unknown'})),/meal type/);
  assert.throws(()=>store.addRestaurant(day,input('X',{start:'99:99'})),/valid start/);
  assert.equal(store.getRestaurants().length,0);
  assert.equal(mealFor({id:'a2',title:'Arrival / lunch',type:'Flexible'}),'Lunch');
  assert.equal(mealFor({id:'a70',title:'Scum and Villainy Cantina',type:'Definite'}),'Dinner');
});
test('day reset preserves restaurant details, resets statuses and leaves other days alone',()=>{
  const s=new MemoryStorage(),store=make(s),other={date:'2026-12-30',events:[]};
  const a=store.addRestaurant(day,input('One')),b=store.addRestaurant(other,input('Two'));
  store.setStatus(a,'completed');store.setStatus(b,'skipped');
  store.reset(store.eventsForDay(day).map(e=>e.id));assert.equal(store.getStatus(a),'pending');
  assert.equal(store.getStatus(b),'skipped');assert.equal(store.getRestaurant(a).name,'One');
});
test('invalid persisted restaurant data is protected and failed writes warn',()=>{
  const raw=JSON.stringify({schemaVersion:3,eventStatuses:{},addedActivities:[],restaurants:[{id:'oops'}]});
  const bad=new MemoryStorage({[STORAGE_KEY]:raw}),blocked=make(bad);
  assert.match(blocked.getWarning(),/session-only/);blocked.addRestaurant(day,input('Session'));assert.equal(bad.getItem(STORAGE_KEY),raw);
  const s=new MemoryStorage(),store=make(s);s.failWrites=true;const id=store.addRestaurant(day,input('One'));
  assert.match(store.getWarning(),/could not be saved/);s.failWrites=false;store.setStatus(id,'completed');assert.equal(make(s).getRestaurant(id).name,'One');
});
const findFood=(app,name)=>app.document.querySelectorAll('.place').find(row=>row.querySelector('h3').textContent===name);
const submit=(app,values={})=>{for(const [key,value] of Object.entries(values))app.id('restaurant-'+key).value=value;app.id('restaurant-form').submit();};
test('Food card opens prefilled restaurant editor; assigning breakfast does not duplicate scheduled event',()=>{
  const storage=new MemoryStorage(),app=browser(storage);
  app.id('tab-food').click();const food=findFood(app,'Clark Street Diner');
  food.querySelector('.restaurant-add').click();assert.equal(app.id('restaurant-name').value,'Clark Street Diner');
  submit(app,{target:'a5'});
  assert.equal(app.rows().length,11);assert.equal(app.row('a5').querySelector('h3').textContent,'Breakfast — Clark Street Diner');
  app.row('a5').querySelector('.event-action-complete').click();
  assert.equal(app.row('a5').querySelector('.event-details').open,false);
  app.id('tab-food').click();assert.match(findFood(app,'Clark Street Diner').querySelector('.restaurant-selected').textContent,/Breakfast · Visited/);
  assert.equal(read(storage).eventStatuses.a5,'completed');
});
test('unlisted restaurant can be added directly from a meal card and edited after completion',()=>{
  const storage=new MemoryStorage(),app=browser(storage);
  app.row('a9').querySelector('.restaurant-edit').click();assert.equal(app.id('restaurant-target').value,'a9');
  submit(app,{name:'Surprise Cafe',location:'Hollywood',note:'Great lunch'});
  assert.equal(app.row('a9').querySelector('h3').textContent,'Lunch — Surprise Cafe');
  app.row('a9').querySelector('.event-action-complete').click();
  app.row('a9').querySelector('.restaurant-edit').click();submit(app,{name:'Corrected Cafe'});
  assert.equal(app.row('a9').dataset.status,'completed');assert.equal(app.row('a9').querySelector('.event-title').textContent,'Lunch — Corrected Cafe');
  app.row('a9').querySelector('.event-action-remove').click();assert.equal(app.row('a9').querySelector('.event-title').textContent,'Lunch');assert.equal(app.row('a9').dataset.status,'completed');
});
test('extra visit can be added on departure day with no existing meals',()=>{
  const storage=new MemoryStorage(),app=browser(storage,'#day-8');
  app.id('tab-food').click();app.id('add-restaurant').click();
  submit(app,{name:'Airport coffee',target:'extra',meal:'Snack',start:'08:00'});
  assert.equal(app.rows().length,2);const row=app.rows().find(e=>e.dataset.eventId.startsWith('restaurant-'));
  assert.equal(row.querySelector('h3').textContent,'Snack — Airport coffee');
  assert.deepEqual(app.progress(),['0 / 2 completed','0 skipped · 2 pending']);
  row.querySelector('.event-action-skip').click();assert.equal(app.row(row.dataset.eventId).dataset.status,'skipped');
  const reload=browser(storage,'#day-8');assert.equal(reload.row(row.dataset.eventId).dataset.status,'skipped');
  reload.row(row.dataset.eventId).querySelector('.event-action-remove').click();assert.equal(reload.rows().length,1);
});
test('replacement prompts confirmation and cancel leaves existing assignment intact',()=>{
  const storage=new MemoryStorage(),app=browser(storage);
  app.id('tab-food').click();findFood(app,'Clark Street Diner').querySelector('.restaurant-add').click();submit(app,{target:'a5'});
  app.id('tab-food').click();findFood(app,'Musso & Frank').querySelector('.restaurant-add').click();
  app.setConfirm(false);submit(app,{target:'a5'});assert.equal(read(storage).restaurants[0].name,'Clark Street Diner');
  app.setConfirm(true);submit(app);assert.equal(read(storage).restaurants[0].name,'Musso & Frank');assert.equal(app.rows().length,11);
});
test('cancel/validation leaves state untouched and Food retains existing map links',()=>{
  const storage=new MemoryStorage(),app=browser(storage);app.id('tab-food').click();
  const food=findFood(app,'Clark Street Diner');assert.ok(food.querySelector('a'));
  app.id('add-restaurant').click();submit(app,{target:'a5',name:'  '});
  assert.match(app.id('restaurant-form').querySelector('.activity-error').textContent,/restaurant name/);
  app.id('restaurant-form').querySelector('.event-action-pending').click();assert.equal(app.id('tab-food').getAttribute('aria-selected'),'true');assert.equal(storage.getItem(STORAGE_KEY),null);
});
