// Trip execution state is separate from the original planned itinerary.
// Source-compatible with the static page; also exported for dependency-free Node tests.
const TripExecution = (() => {
  'use strict';
  const STORAGE_KEY = 'la-trip-execution-v1';
  const LEGACY_KEY = 'la-trip-checkmarks-v1';
  const VERSION = 2;
  const resolved = new Set(['completed', 'skipped']);
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value+'T00:00:00Z'))
    && new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
  const validTime = value => typeof value === 'string' && (value==='' || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value));
  const activityFields = input => {
    if(!record(input))throw new Error('Enter activity details.');
    const text = (key,max) => {
      const value=input[key]??'';
      if(typeof value!=='string'||value.trim().length>max)throw new Error('Enter a valid '+key+' (maximum '+max+' characters).');
      return value.trim();
    };
    const title=text('title',120),location=text('location',200),note=text('note',1500);
    const start=input.start??'',end=input.end??'';
    if(!title)throw new Error('Enter an activity name.');
    if(!validTime(start)||!validTime(end))throw new Error('Enter valid start and end times.');
    if(end&&(!start||end<start))throw new Error('End time requires a start time and cannot be earlier than it.');
    return {title,location,note,start,end};
  };
  const normalize = value => value.trim().toLocaleLowerCase('en-US').replace(/\s+/g,' ');
  const placeKey = p => JSON.stringify([normalize(p.area),normalize(p.name)]);
  function readActivities(input){
    if(!Array.isArray(input))throw new Error('Invalid added activities');
    const ids=new Set(),sources=new Set();
    return input.map(a=>{
      if(!record(a)||typeof a.id!=='string'||!/^added-[a-zA-Z0-9-]+$/.test(a.id)||ids.has(a.id)
        ||!validDate(a.date)||!['place','spontaneous'].includes(a.source)
        ||(a.source==='place'?(typeof a.sourceKey!=='string'||!a.sourceKey):a.sourceKey!==null))
        throw new Error('Invalid added activity');
      const key=JSON.stringify([a.date,a.sourceKey]);
      if(a.source==='place'&&sources.has(key))throw new Error('Duplicate added place');
      ids.add(a.id);if(a.source==='place')sources.add(key);
      return {id:a.id,date:a.date,source:a.source,sourceKey:a.sourceKey,...activityFields(a)};
    });
  }
  const toDisplayTime = time => {
    if(!time)return '';
    const [h,m]=time.split(':').map(Number);
    return (h%12||12)+':'+String(m).padStart(2,'0')+(h<12?' AM':' PM');
  };
  const plannedMinutes = time => {
    const m=/^(\d{1,2}):(\d{2}) ([AP]M)$/.exec(time||'');
    return m?(Number(m[1])%12+(m[3]==='PM'?12:0))*60+Number(m[2]):null;
  };
  const addedMinutes = time => time?Number(time.slice(0,2))*60+Number(time.slice(3)):null;
  function mergeDay(day,activities){
    // Preserve the original event order. Timed additions are inserted after any
    // equal-time original events; flexible additions go after the original plan.
    const result=day.events.slice();
    const timed=activities.filter(a=>a.date===day.date&&a.start).sort((a,b)=>a.start.localeCompare(b.start));
    const flexible=activities.filter(a=>a.date===day.date&&!a.start);
    const asEvent=a=>({id:a.id,title:a.title,start:toDisplayTime(a.start),end:toDisplayTime(a.end),
      type:a.source==='place'?'Added place':'Added activity',note:a.note,
      maps:a.location?[a.location]:[],route:null,added:true});
    for(const a of timed){
      const min=addedMinutes(a.start);
      const i=result.findIndex(e=>{const time=plannedMinutes(e.start);return time!==null&&time>min;});
      if(i<0)result.push(asEvent(a));else result.splice(i,0,asEvent(a));
    }
    result.push(...flexible.map(asEvent));
    return result;
  }

  function createStore(getStorage) {
    let statuses = Object.create(null);
    let activities = [];
    let warning = '';
    let blocked = false;
    let legacyWarning = '';

    function save() {
      if (blocked) return false;
      try {
        getStorage().setItem(STORAGE_KEY, JSON.stringify({schemaVersion: VERSION, eventStatuses: statuses, addedActivities: activities}));
        warning = legacyWarning;
        return true;
      } catch {
        warning = 'Trip progress could not be saved. Keep this page open; changes may be lost if you close or reload it.';
        return false;
      }
    }

    try {
      const storage = getStorage();
      const saved = storage.getItem(STORAGE_KEY);
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (!record(parsed) || ![1,VERSION].includes(parsed.schemaVersion) || !record(parsed.eventStatuses) ||
            Object.entries(parsed.eventStatuses).some(([id, status]) => !id || !resolved.has(status))) {
          throw new Error('Unsupported or invalid trip progress format');
        }
        const loaded=parsed.schemaVersion===1?[]:readActivities(parsed.addedActivities);
        statuses = Object.assign(Object.create(null), parsed.eventStatuses);
        activities=loaded;
        if(parsed.schemaVersion===1)save();
      } else {
        // Migrate only if no new-format record exists. Never delete or change legacy data.
        const legacy = storage.getItem(LEGACY_KEY);
        if (legacy !== null) {
          try {
            const parsed = JSON.parse(legacy);
            if (!record(parsed)) throw new Error('Invalid legacy checkmarks');
            for (const [id, checked] of Object.entries(parsed)) {
              if (id && checked === true) statuses[id] = 'completed';
              else if (!id || typeof checked !== 'boolean') legacyWarning = 'Some old checkmarks could not be imported. New changes can still be saved.';
            }
          } catch {
            legacyWarning = 'Old checkmarks could not be imported. New changes can still be saved.';
          }
          warning = legacyWarning;
          save();
        }
      }
    } catch {
      // Preserve unreadable or newer-version data instead of silently replacing it.
      blocked = true;
      warning = 'Saved trip progress could not be read. Changes are session-only; existing saved data will not be overwritten.';
    }

    return {
      getStatus(id) { return statuses[id] || 'pending'; },
      setStatus(id, status) {
        if (typeof id !== 'string' || !id || (status !== 'pending' && !resolved.has(status))) {
          throw new Error('Invalid event ID or status');
        }
        if (status === 'pending') delete statuses[id];
        else statuses[id] = status;
        return save();
      },
      reset(ids) {
        for (const id of ids) delete statuses[id];
        return save();
      },
      count(events) {
        const counts = {completed: 0, skipped: 0, pending: 0, total: events.length};
        for (const event of events) counts[statuses[event.id] || 'pending']++;
        return counts;
      },
      getActivities(date) { return activities.filter(a=>date===undefined||a.date===date).map(a=>({...a})); },
      getActivity(id) { const a=activities.find(a=>a.id===id);return a?{...a}:null; },
      addActivity(date,input,source='spontaneous',sourceKey=null) {
        if(!validDate(date)||!['place','spontaneous'].includes(source)||
          (source==='place'?(typeof sourceKey!=='string'||!sourceKey):sourceKey!==null))throw new Error('Invalid activity day or source.');
        const fields=activityFields(input);
        if(source==='place'&&activities.some(a=>a.date===date&&a.sourceKey===sourceKey))
          throw new Error('This place is already in your itinerary.');
        let id;
        do {
          const token=typeof globalThis.crypto?.randomUUID==='function'
            ?globalThis.crypto.randomUUID():Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
          id='added-'+token;
        }while(activities.some(a=>a.id===id)||Object.hasOwn(statuses,id));
        activities.push({id,date,source,sourceKey,...fields});
        save();
        return id;
      },
      editActivity(id,input) {
        const i=activities.findIndex(a=>a.id===id);
        if(i<0)throw new Error('Activity no longer exists.');
        activities[i]={...activities[i],...activityFields(input)};
        return save();
      },
      removeActivity(id) {
        const i=activities.findIndex(a=>a.id===id);
        if(i<0)return false;
        activities.splice(i,1);
        delete statuses[id];
        return save();
      },
      eventsForDay(day) { return mergeDay(day,activities); },
      getWarning() { return warning; }
    };
  }

  return Object.freeze({createStore, STORAGE_KEY, LEGACY_KEY, placeKey, mergeDay});
})();

if (typeof module !== 'undefined' && module.exports) module.exports = TripExecution;

if (typeof window !== 'undefined') (() => {
  'use strict';
  const {days,alternatives}=window.TRIP, $=s=>document.querySelector(s);
  const execution=TripExecution.createStore(()=>window.localStorage);
  let current=0,tab='plan',editor=null;
  const pacificDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const today=()=>{const value=pacificDate();const i=days.findIndex(d=>d.date===value);return i>=0?i:(value>days.at(-1).date?days.length-1:0)};
  const dateLabel=(iso,short=false)=>new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:short?undefined:'long',month:short?'short':'long',day:'numeric'}).format(new Date(iso+'T12:00:00Z'));
  const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n};
  const link=(name,area='Los Angeles, California',label='Map')=>{const a=el('a','maplink',label+' ↗');a.href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(name+' '+area);a.target='_blank';a.rel='noopener noreferrer';return a};
  const badge=typ=>el('span','tag '+typ.toLowerCase().replace(/[^a-z]+/g,'-'),typ);
  // Fallback creation also allows this script to run with an older cached HTML shell.
  const progress=$('#progress');
  progress.setAttribute('aria-live','polite');
  let saveStatus=$('#save-status');
  if(!saveStatus){
    saveStatus=el('p','save-status');
    saveStatus.id='save-status';
    saveStatus.setAttribute('role','status');
    $('#content').before(saveStatus);
  }
  const updateWarning=()=>{
    const message=execution.getWarning();
    saveStatus.textContent=message;
    saveStatus.hidden=!message;
  };
  const updateProgress=()=>{
    const {completed,skipped,pending,total}=execution.count(execution.eventsForDay(days[current]));
    progress.replaceChildren(
      el('span','progress-count',completed+' / '+total+' completed'),
      el('span','progress-detail',skipped+' skipped · '+pending+' pending')
    );
    updateWarning();
  };
  function renderDays(){const nav=$('#days');nav.replaceChildren();days.forEach((d,i)=>{const b=el('button','day',d.label);b.append(el('small','',dateLabel(d.date,true)));b.setAttribute('aria-current',String(i===current));b.onclick=()=>select(i);nav.append(b)});nav.children[current]?.scrollIntoView({inline:'center',block:'nearest',behavior:'instant'})}
  function select(i){current=i;tab='plan';editor=null;const d=days[i];$('#day-meta').textContent=d.label.toUpperCase()+' · '+dateLabel(d.date);$('#day-title').textContent=d.title;$('#area').textContent=d.area;renderDays();render();window.scrollTo({top:0,behavior:'instant'});try{history.replaceState(null,'','#day-'+i)}catch{}}
  function eventTime(e){
    const time=el('span','time',e.start||'Flexible');
    if(e.end)time.append(el('small','',e.end));
    return time;
  }
  function eventContent(e,includeTitle){
    const body=el('div','event-body');
    if(includeTitle)body.append(el('h3','',e.title));
    body.append(badge(e.type));
    if(e.note)body.append(el('p','note',e.note));
    if(e.added&&e.maps.length)body.append(el('p','note activity-location',e.maps[0]));
    if(e.maps.length){
      const maps=el('div','maplinks');
      e.maps.forEach(m=>maps.append(link(m,'Los Angeles County, CA',e.maps.length>1?m:'Open map')));
      if(e.route&&e.maps.length===1){
        const a=el('a','maplink','Directions ↗');
        const mode=/metro|transit|dash/i.test(e.route.mode)?'transit':/walk/i.test(e.route.mode)&&!/rideshare/i.test(e.route.mode)?'walking':'driving';
        a.href='https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(e.maps[0]+' Los Angeles County CA')+'&travelmode='+mode;
        a.target='_blank';a.rel='noopener noreferrer';maps.append(a);
      }
      body.append(maps);
    }
    if(e.route){
      const det=el('details','route');
      det.append(el('summary','',e.route.mode+(e.route.eta?' · Estimated time: '+e.route.eta:'')));
      if(e.route.instruction)det.append(el('p','',e.route.instruction));
      if(e.route.cost)det.append(el('p','','Estimated cost for two: '+e.route.cost));
      body.append(det);
    }
    return body;
  }
  function smallAction(label,cls,accessible,handler){
    const b=el('button','event-action '+cls,label);
    b.type='button';b.setAttribute('aria-label',accessible);b.onclick=handler;
    return b;
  }
  function focusEvent(id){
    const row=[...document.querySelectorAll('.event')].find(e=>e.dataset.eventId===id);
    if(row){
      row.scrollIntoView({block:'center',behavior:'instant'});
      row.querySelector('.event-summary, .event-action-complete')?.focus({preventScroll:true});
    }
  }
  function openEditor(value){
    editor=value;tab='plan';render();
    const form=$('#activity-form');
    form?.scrollIntoView({block:'start',behavior:'instant'});
    $('#activity-title')?.focus({preventScroll:true});
  }
  function showItinerary(id){
    editor=null;tab='plan';render();focusEvent(id);
  }
  function activityEditor(){
    const editing=editor.editId?execution.getActivity(editor.editId):null;
    const source=editor.place;
    const form=el('form','activity-form');
    form.id='activity-form';
    const initial=editing||{title:source?.name||'',location:source?source.name+' '+(source.area==='Alternative morning'?areaOf(source,current):source.area):'',start:'',end:'',
      note:source?[source.hours&&source.hours!=='TBD'?'Hours: '+source.hours:'',source.note||''].filter(Boolean).join(' · '):''};
    const heading=el('h3','activity-form-title',editing?'Edit activity':source?'Add place to '+days[current].label:'Add activity to '+days[current].label);
    form.append(heading);
    function field(label,name,type,value,max,required=false){
      const wrapper=el('div','activity-field'),caption=el('label','',label),control=el(type==='textarea'?'textarea':'input','activity-input');
      control.id='activity-'+name;caption.htmlFor=control.id;
      if(type!=='textarea')control.type=type;else control.rows=3;
      control.value=value||'';
      if(max)control.maxLength=max;
      if(required)control.required=true;
      wrapper.append(caption,control);
      return {wrapper,control};
    }
    const title=field('Activity name','title','text',initial.title,120,true);
    const start=field('Start time (optional)','start','time',initial.start);
    const end=field('End time (optional)','end','time',initial.end);
    const place=field('Place / address (optional)','location','text',initial.location,200);
    const note=field('Notes (optional)','note','textarea',initial.note,1500);
    const times=el('div','activity-times');times.append(start.wrapper,end.wrapper);
    const error=el('p','activity-error');error.setAttribute('role','alert');error.hidden=true;
    const actions=el('div','event-actions');
    const submit=el('button','event-action event-action-complete',editing?'Save changes':'Add activity');
    submit.type='submit';
    const cancel=smallAction('Cancel','event-action-pending','Cancel activity changes',()=>{
      const previous=editor.returnTab;
      editor=null;tab=previous;render();
      if(editing)focusEvent(editing.id);
      else if(previous==='plan')$('#add-activity')?.focus({preventScroll:true});
      else{
        const key=source?TripExecution.placeKey(source):'';
        const row=[...document.querySelectorAll('.place')].find(p=>p.dataset.placeKey===key);
        row?.querySelector('.place-add')?.focus();
      }
    });
    actions.append(submit,cancel);
    form.append(title.wrapper,times,place.wrapper,note.wrapper,
      el('p','activity-form-hint','Leave times blank for a flexible activity. Existing itinerary times will not change.'),error,actions);
    form.onsubmit=event=>{
      event.preventDefault();
      const fields={title:title.control.value,start:start.control.value,end:end.control.value,location:place.control.value,note:note.control.value};
      let id;
      try{
        if(editing){execution.editActivity(editing.id,fields);id=editing.id;}
        else id=execution.addActivity(days[current].date,fields,source?'place':'spontaneous',source?TripExecution.placeKey(source):null);
      }catch(err){error.textContent=err.message;error.hidden=false;return;}
      showItinerary(id);
    };
    return form;
  }
  function appendActivityActions(body,e){
    if(!e.added)return;
    const actions=el('div','activity-manage');
    actions.append(
      smallAction('Edit','event-action-pending','Edit '+e.title,()=>openEditor({editId:e.id,returnTab:'plan'})),
      smallAction('Remove','event-action-remove','Remove '+e.title,()=>{
        if(confirm('Remove '+e.title+' and its progress from this day?')){
          execution.removeActivity(e.id);
          editor=null;render();$('#add-activity')?.focus({preventScroll:true});
        }
      })
    );
    body.append(actions);
  }
  function eventRow(e){
    const status=execution.getStatus(e.id);
    const row=el('article','event event-'+status);
    row.dataset.eventId=e.id;
    row.dataset.status=status;
    const changeStatus=next=>{
      execution.setStatus(e.id,next);
      // Replace only this event, keeping itinerary order, scroll position and other cards.
      const replacement=eventRow(e);
      row.replaceWith(replacement);
      updateProgress();
      const focusTarget=replacement.querySelector('.event-summary, .event-action-complete');
      focusTarget?.focus({preventScroll:true});
    };
    function action(label,next,description){
      const button=el('button','event-action event-action-'+(next==='completed'?'complete':next==='skipped'?'skip':'pending'),label);
      button.type='button';
      button.setAttribute('aria-label',description+' '+e.title);
      button.onclick=()=>changeStatus(next);
      return button;
    }
    const actions=el('div','event-actions');
    if(status==='pending'){
      const body=eventContent(e,true);
      actions.append(action('Complete','completed','Mark completed:'),action('Skip','skipped','Skip:'));
      body.append(actions);appendActivityActions(body,e);
      row.append(eventTime(e),body);
    }else{
      const details=el('details','event-details');
      const summary=el('summary','event-summary');
      const identity=el('span','event-identity');
      identity.append(el('span','event-title',e.title),el('span','event-status event-status-'+status,status==='completed'?'Completed':'Skipped'));
      if(e.added)identity.append(badge('Added'));
      summary.append(eventTime(e),identity,el('span','event-chevron'));
      const body=eventContent(e,false);
      actions.append(action('Undo','pending','Return to pending:'),status==='completed'
        ?action('Skip instead','skipped','Change to skipped:')
        :action('Complete instead','completed','Change to completed:'));
      body.append(actions);appendActivityActions(body,e);
      const expanded=el('div','event-expanded');
      expanded.append(body);
      details.append(summary,expanded);
      row.append(details);
    }
    return row;
  }
  function plan(d){
    const out=document.createDocumentFragment();
    if(editor)out.append(activityEditor());
    else{
      const bar=el('div','activity-toolbar');
      const add=smallAction('+ Add activity','activity-add','Add spontaneous activity',()=>openEditor({returnTab:'plan'}));
      add.id='add-activity';bar.append(add);out.append(bar);
    }
    execution.eventsForDay(d).forEach(e=>out.append(eventRow(e)));
    return out;
  }
  function place(p,food=false){
    const row=el('article','place'),body=el('div');
    body.append(el('h3','',p.name));
    if(p.priority)body.append(badge(p.priority));
    if(food&&p.type)body.append(el('p','note',p.type));
    if(p.hours&&p.hours!=='TBD')body.append(el('p','note',p.hours));
    if(p.note)body.append(el('p','note',p.note));
    if(food&&p.menu){const a=el('a','maplink','Menu ↗');a.href=p.menu;a.target='_blank';a.rel='noopener noreferrer';body.append(a);}
    if(food){row.append(body,link(p.name,p.area+' Los Angeles County CA'));return row;}
    const actions=el('div','place-actions');
    actions.append(link(p.name,p.area+' Los Angeles County CA'));
    // Only optional places and the already-visible alternatives can be added here.
    // Obvious title matches point back to the existing scheduled event instead.
    if(p.priority==='Optional'||p.fallback||!p.priority){
      const day=days[current],key=TripExecution.placeKey(p);
      row.dataset.placeKey=key;
      const added=execution.getActivities(day.date).find(a=>a.sourceKey===key);
      const planned=day.events.find(e=>e.title.toLocaleLowerCase('en-US').includes(p.name.toLocaleLowerCase('en-US')));
      if(added||planned){
        const id=added?.id||planned.id;
        actions.append(smallAction('In itinerary','place-add place-added','View '+p.name+' in itinerary',()=>showItinerary(id)));
      }else{
        actions.append(smallAction('Add to day','place-add','Add '+p.name+' to '+day.label,()=>openEditor({place:p,returnTab:'places'})));
      }
    }
    row.append(body,actions);
    return row;
  }
  // Geographic subgroups preserve each original activity and its source notes.
  const downtownLittleTokyo=new Set(['Little Tokyo','Japanese Village Plaza','Square Enix merchandise shop','Gaming and collectible shops','Square Enix Café','Japanese Village Plaza restaurants','Daikokuya','Marugame Monzo','Kouraku','Suehiro Mini','Chinchikurin','Mitsuru Cafe','Fugetsu-Do','Sushi Gen']);
  const magnolia=new Set(['Horror Row','Mystic Museum','Halloween Town','Blast From the Past','Be Kind Video','Atomic Records','Camp Horror','Horror Boodega','Porto’s']);
  function areaOf(p,day){
    if(p.area==='Hollywood — Lucas evening')return 'Hollywood';
    if(p.area==='Downtown / Little Tokyo'){
      if(downtownLittleTokyo.has(p.name))return 'Little Tokyo';
      if(['EightyTwo','Arts District Brewing Company'].includes(p.name))return 'Arts District';
      if(['Olvera Street','Union Station'].includes(p.name))return 'Olvera Street / Union Station';
      return 'Downtown / Bunker Hill';
    }
    if(p.area==='Burbank / North Hollywood'){
      if(['Warner Bros. Standard','Wonder Woman statue','Smoke House'].includes(p.name))return 'Warner Bros. / studio area';
      if(magnolia.has(p.name))return 'Magnolia Park';
      return 'Other Burbank / North Hollywood — check distance';
    }
    if(p.area==='Alternative morning'){
      if(/Santa Monica/.test(p.name))return 'Santa Monica';
      if(/Beverly Gardens|Greystone/.test(p.name))return 'Beverly Hills';
      if(/Echo Park/.test(p.name))return 'Echo Park';
      if(/Culver City/.test(p.name))return 'Culver / Sawtelle';
    }
    return p.area;
  }
  const areaOrder=[
    ['Hollywood'],
    ['Exposition Park','Griffith / Los Feliz','Hollywood'],
    ['Hollywood','Paramount / East Hollywood','Thai Town / East Hollywood'],
    ['Downtown / Bunker Hill','Little Tokyo','Arts District','Olvera Street / Union Station','Chinatown','Hollywood'],
    ['Museum Row','Koreatown','Hollywood'],
    ['Warner Bros. / studio area','Magnolia Park','Other Burbank / North Hollywood — check distance','Hollywood'],
    ['Exposition Park','Hollywood'],
    ['Hollywood','Glassell / Highland / Eagle Rock','Pasadena / South Pasadena','Culver / Sawtelle'],
    ['Hollywood']
  ];
  function groupAreas(items,food=false,caption=''){
    const frag=document.createDocumentFragment(),groups=new Map(),seen=new Set();
    for(const p of items){const area=areaOf(p,current),token=area+'|'+p.name;if(seen.has(token))continue;seen.add(token);if(!groups.has(area))groups.set(area,[]);groups.get(area).push(p)}
    const order=areaOrder[current],rank=area=>{const i=order.indexOf(area);return i<0?order.length:i};
    for(const [area,places] of [...groups].sort((a,b)=>rank(a[0])-rank(b[0]))){
      const section=el('section','area-group');section.append(el('h3','group',area+(caption?' · '+caption:'')));
      if(area==='Other Burbank / North Hollywood — check distance'||area==='Arts District'||area==='Chinatown'||area==='Koreatown'||area==='Melrose / West Hollywood')section.append(el('p','intro','Separate stop; check the route before deciding.'));
      if(!food)places.sort((a,b)=>Number(b.priority==='Definite')-Number(a.priority==='Definite'));
      places.forEach(p=>section.append(place(p,food)));frag.append(section)
    }
    return frag
  }
  function render(){
    const d=days[current],panel=$('#content');panel.replaceChildren();$('#progress').hidden=tab!=='plan';$('#reset').hidden=tab!=='plan'||!!editor;updateProgress();document.querySelectorAll('[role=tab]').forEach(b=>{b.setAttribute('aria-selected',String(b.dataset.tab===tab));if(b.dataset.tab===tab)panel.setAttribute('aria-labelledby',b.id)});if(tab==='plan'){panel.append(plan(d));return}
    if(tab==='places'){
      panel.append(el('p','intro','Places grouped by area in the order of the day. Optional stops are not necessarily walkable; check the route and opening hours.'));
      panel.append(groupAreas(d.activities.filter(p=>!p.fallback)));
      const fallback=d.activities.filter(p=>p.fallback);
      if(fallback.length)panel.append(groupAreas(fallback,false,'Kimmel fallback only'));
      if(current===7){panel.append(groupAreas(alternatives.filter(p=>!(/Not scheduled/.test(p.note||''))),false,'Unscheduled alternative'))}
      if(!d.activities.length&&current!==7)panel.append(el('div','empty','No additional stops planned.'));return
    }
    panel.append(el('p','intro','Food options grouped by the areas you will visit. Hours may vary; these are suggestions, not reservations.'));
    const local=d.food.filter(p=>!p.general&&!p.fallback);
    // Reuse the existing Exposition Park recommendations on the Science Center day.
    if(current===1)local.unshift(...days[6].food.filter(p=>p.area==='Exposition Park'&&['Holbox','Chichen Itza','Komal'].includes(p.name)));
    panel.append(groupAreas(local,true));
    panel.append(groupAreas(d.food.filter(p=>p.general&&!p.fallback&&p.area==='Hollywood'),true,'Breakfast / return'));
    panel.append(groupAreas(d.food.filter(p=>p.general&&!p.fallback&&p.area!=='Hollywood'),true,'Separate optional area'));
    panel.append(groupAreas(d.food.filter(p=>p.fallback),true,'Kimmel fallback only'))
  }
  document.querySelectorAll('[role=tab]').forEach(b=>b.onclick=()=>{editor=null;tab=b.dataset.tab;render()});
  $('#today').onclick=()=>{tab='plan';select(today())};
  $('#reset').textContent='Reset this day’s progress';
  $('#reset').onclick=()=>{
    if(confirm('Reset all completed and skipped items for '+days[current].label+' to pending?')){
      execution.reset(execution.eventsForDay(days[current]).map(e=>e.id));
      render();
    }
  };
  const hash=location.hash.match(/^#day-(\d)$/);select(hash&&Number(hash[1])<days.length?Number(hash[1]):today());
  const status=$('#offline-status');function offlineMessage(){status.textContent=navigator.onLine?'Offline copy ready on this device.':'Offline · cached itinerary';}
  if('serviceWorker'in navigator){navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{offlineMessage();window.addEventListener('online',offlineMessage);window.addEventListener('offline',offlineMessage)}).catch(()=>status.textContent='Offline copy unavailable; keep this page open.')}else status.textContent='Offline mode requires the HTTPS-hosted site.';
})();
