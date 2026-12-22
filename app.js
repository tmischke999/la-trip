(() => {
  'use strict';
  const {days,alternatives}=window.TRIP, $=s=>document.querySelector(s);
  const key='la-trip-checkmarks-v1';
  let checks={};try{checks=JSON.parse(localStorage.getItem(key)||'{}')||{}}catch{}
  let current=0,tab='plan';
  const pacificDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const today=()=>{const value=pacificDate();const i=days.findIndex(d=>d.date===value);return i>=0?i:(value>days.at(-1).date?days.length-1:0)};
  const dateLabel=(iso,short=false)=>new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:short?undefined:'long',month:short?'short':'long',day:'numeric'}).format(new Date(iso+'T12:00:00Z'));
  const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n};
  const link=(name,area='Los Angeles, California',label='Map')=>{const a=el('a','maplink',label+' ↗');a.href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(name+' '+area);a.target='_blank';a.rel='noopener noreferrer';return a};
  const badge=typ=>el('span','tag '+typ.toLowerCase().replace(/[^a-z]+/g,'-'),typ);
  const store=()=>{try{localStorage.setItem(key,JSON.stringify(checks))}catch{}};
  const updateProgress=()=>{const events=days[current].events,done=events.filter(e=>checks[e.id]).length;$('#progress').textContent=done+' / '+events.length+' done'};
  function renderDays(){const nav=$('#days');nav.replaceChildren();days.forEach((d,i)=>{const b=el('button','day',d.label);b.append(el('small','',dateLabel(d.date,true)));b.setAttribute('aria-current',String(i===current));b.onclick=()=>select(i);nav.append(b)});nav.children[current]?.scrollIntoView({inline:'center',block:'nearest',behavior:'instant'})}
  function select(i){current=i;tab='plan';const d=days[i];$('#day-meta').textContent=d.label.toUpperCase()+' · '+dateLabel(d.date);$('#day-title').textContent=d.title;$('#area').textContent=d.area;renderDays();render();window.scrollTo({top:0,behavior:'instant'});try{history.replaceState(null,'','#day-'+i)}catch{}}
  function plan(d){let out=document.createDocumentFragment();d.events.forEach(e=>{const row=el('article','event'+(checks[e.id]?' done':''));const time=el('div','time',e.start||'Flexible');if(e.end)time.append(el('small','',e.end));row.append(time);const body=el('div','event-body');body.append(el('h3','',e.title),badge(e.type));if(e.note)body.append(el('p','note',e.note));if(e.maps.length){const maps=el('div','maplinks');e.maps.forEach(m=>maps.append(link(m,'Los Angeles County, CA',e.maps.length>1?m:'Open map')));if(e.route&&e.maps.length===1){const a=el('a','maplink','Directions ↗');const mode=/metro|transit|dash/i.test(e.route.mode)?'transit':/walk/i.test(e.route.mode)&&!/rideshare/i.test(e.route.mode)?'walking':'driving';a.href='https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(e.maps[0]+' Los Angeles County CA')+'&travelmode='+mode;a.target='_blank';a.rel='noopener noreferrer';maps.append(a)}body.append(maps)}if(e.route){const det=el('details','route');det.append(el('summary','',e.route.mode+(e.route.eta?' · Estimated time: '+e.route.eta:'')));if(e.route.instruction)det.append(el('p','',e.route.instruction));if(e.route.cost)det.append(el('p','', 'Estimated cost for two: '+e.route.cost));body.append(det)}row.append(body);const check=el('input','check');check.type='checkbox';check.checked=!!checks[e.id];check.setAttribute('aria-label','Mark '+e.title+' complete');check.onchange=()=>{checks[e.id]=check.checked;store();row.classList.toggle('done',check.checked);updateProgress()};row.append(check);out.append(row)});return out}
  function place(p,food=false){const row=el('article','place'),body=el('div');body.append(el('h3','',p.name));if(p.priority)body.append(badge(p.priority));if(food&&p.type)body.append(el('p','note',p.type));if(p.hours&&p.hours!=='TBD')body.append(el('p','note',p.hours));if(p.note)body.append(el('p','note',p.note));if(food&&p.menu){const a=el('a','maplink','Menu ↗');a.href=p.menu;a.target='_blank';a.rel='noopener noreferrer';body.append(a)}row.append(body,link(p.name,p.area+' Los Angeles County CA'));return row}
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
    const d=days[current],panel=$('#content');panel.replaceChildren();$('#progress').hidden=tab!=='plan';$('#reset').hidden=tab!=='plan';updateProgress();document.querySelectorAll('[role=tab]').forEach(b=>{b.setAttribute('aria-selected',String(b.dataset.tab===tab));if(b.dataset.tab===tab)panel.setAttribute('aria-labelledby',b.id)});if(tab==='plan'){panel.append(plan(d));return}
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
  document.querySelectorAll('[role=tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;render()});
  $('#today').onclick=()=>{tab='plan';select(today())};
  $('#reset').onclick=()=>{if(confirm('Clear checkmarks for '+days[current].label+'?')){days[current].events.forEach(e=>delete checks[e.id]);store();render()}};
  const hash=location.hash.match(/^#day-(\d)$/);select(hash&&Number(hash[1])<days.length?Number(hash[1]):today());
  const status=$('#offline-status');function offlineMessage(){status.textContent=navigator.onLine?'Offline copy ready on this device.':'Offline · cached itinerary';}
  if('serviceWorker'in navigator){navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{offlineMessage();window.addEventListener('online',offlineMessage);window.addEventListener('offline',offlineMessage)}).catch(()=>status.textContent='Offline copy unavailable; keep this page open.')}else status.textContent='Offline mode requires the HTTPS-hosted site.';
})();
