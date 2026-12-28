// Photos and notes use IndexedDB so the itinerary's localStorage quota stays small.
// No dependencies, network uploads, or account required.
const TripMemories = (() => {
  'use strict';
  // Paused for this trip: keep all existing photo data and code for a future release.
  const ENABLE_PHOTOS=false, ENABLE_NATIVE_SHARING=false;
  const BACKUP_FORMAT='la-trip-backup', BACKUP_VERSION=2, MAX_BACKUP=150*1024*1024;
  const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
  const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const text=(value,max)=>{if(typeof value!=='string'||value.length>max)throw new Error('Invalid memory text.');return value.trim();};
  function validateMemory(m){
    if(!record(m)||typeof m.id!=='string'||!/^memory-[\w-]+$/.test(m.id)||!validDate(m.date)
       ||typeof m.createdAt!=='string'||!Number.isFinite(Date.parse(m.createdAt)))throw new Error('Invalid memory record.');
    const note=text(m.note,3000),activity=text(m.activity,300);
    // Existing single-photo records are read losslessly without rewriting the database.
    const photos=Object.hasOwn(m,'photos')?m.photos:(typeof m.photo==='string'?(m.photo?[m.photo]:[]):null);
    if(!Array.isArray(photos)||photos.some(photo=>typeof photo!=='string'||photo.length>4*1024*1024||
      !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo)))throw new Error('Invalid memory photo.');
    if(!note&&!photos.length)throw new Error('Add a note or photo.');
    return {id:m.id,date:m.date,createdAt:m.createdAt,note,activity,photos:[...photos]};
  }
  function validateMemories(input){
    if(!Array.isArray(input))throw new Error('Invalid memories.');
    const ids=new Set();
    return input.map(m=>{const next=validateMemory(m);if(ids.has(next.id))throw new Error('Duplicate memory ID.');ids.add(next.id);return next;});
  }
  function createMemory(date,note,activity,photos){
    const token=globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    return validateMemory({id:'memory-'+token,date,createdAt:new Date().toISOString(),note,activity,photos});
  }
  function createDatabase(indexedDB){
    let pending;
    function open(){
      if(pending)return pending;
      pending=new Promise((resolve,reject)=>{
        if(!indexedDB){reject(new Error('Photo storage is unavailable on this device.'));return;}
        const req=indexedDB.open('la-trip-memories',1);
        req.onupgradeneeded=()=>req.result.createObjectStore('memories',{keyPath:'id'});
        req.onerror=()=>reject(req.error||new Error('Could not open memory storage.'));
        req.onblocked=()=>reject(new Error('Close other trip app tabs and try again.'));
        req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();pending=null;};resolve(db);};
      }).catch(err=>{pending=null;throw err;});
      return pending;
    }
    async function transaction(mode,fn){
      const db=await open();
      return new Promise((resolve,reject)=>{
        const tx=db.transaction('memories',mode),store=tx.objectStore('memories');let req;
        tx.oncomplete=()=>resolve(req?.result);
        tx.onabort=()=>reject(tx.error||new Error('Memory storage operation failed.'));
        tx.onerror=()=>{}; // IndexedDB aborts the transaction on an unhandled request error.
        try{req=fn(store);}catch(err){tx.abort();reject(err);}
      });
    }
    return {
      async list(){return validateMemories(await transaction('readonly',s=>s.getAll()));},
      put(m){return transaction('readwrite',s=>s.put(validateMemory(m)));},
      remove(id){return transaction('readwrite',s=>s.delete(id));},
      replaceAll(input){const rows=validateMemories(input);return transaction('readwrite',s=>{s.clear();rows.forEach(m=>s.put(m));});}
    };
  }
  function makeBackup(execution,memories){
    return {format:BACKUP_FORMAT,version:BACKUP_VERSION,exportedAt:new Date().toISOString(),execution:execution.exportState(),memories:validateMemories(memories)};
  }
  function parseBackup(input,decodeState){
    const b=typeof input==='string'?JSON.parse(input):input;
    if(!record(b)||b.format!==BACKUP_FORMAT||![1,BACKUP_VERSION].includes(b.version))throw new Error('This is not a supported LA trip backup.');
    return {execution:decodeState(b.execution),memories:validateMemories(b.memories)};
  }
  async function restoreBackup(backup,execution,db){
    const before=await db.list();
    // IndexedDB replacement is transactional. If localStorage fails, restore the old memories.
    await db.replaceAll(backup.memories);
    try{execution.restoreState(backup.execution);}
    catch(err){
      try{await db.replaceAll(before);}catch{throw new Error('Restore could not finish or roll back memories. Keep your backup file and try restoring again.');}
      throw new Error('Trip progress could not be restored. Previous data was retained.');
    }
  }
  function recapText(day,dateLabel,events,status,memories){
    const completed=events.filter(e=>status(e.id)==='completed');
    const notes=memories.filter(m=>m.note).map(m=>(m.activity?m.activity+': ':'')+m.note);
    return ['LA trip — '+dateLabel+' • '+day.title,
      completed.length?'Today we visited / did:\n'+completed.map(e=>'• '+e.title).join('\n'):'',
      notes.length?'Memories:\n'+notes.join('\n'):''].filter(Boolean).join('\n\n');
  }
  function compressPhoto(file){
    if(!file)return Promise.resolve('');
    return new Promise((resolve,reject)=>{
      const url=URL.createObjectURL(file),img=new Image();
      img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('This photo could not be opened. Try a JPEG or PNG.'));};
      img.onload=()=>{
        try{
          if(!img.naturalWidth||!img.naturalHeight)throw Error();
          const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));
          const canvas=document.createElement('canvas');
          canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
          const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
          const data=canvas.toDataURL('image/jpeg',0.82);
          if(!data.startsWith('data:image/jpeg;base64,')||data.length>4*1024*1024)throw Error();
          resolve(data);
        }catch{reject(new Error('This photo could not be resized. Try a smaller JPEG.'));}
        finally{URL.revokeObjectURL(url);}
      };
      img.src=url;
    });
  }
  // Resize sequentially, so selecting many large phone photos does not decode them all at once.
  async function compressPhotos(files,resize=compressPhoto,onProgress=()=>{}){
    const selected=Array.from(files||[]),photos=[];
    for(const file of selected){
      onProgress(photos.length,selected.length);
      photos.push(await resize(file));
    }
    return photos;
  }
  function collectPhotos(memories){
    return memories.flatMap(m=>validateMemory(m).photos.map(photo=>({date:m.date,photo})));
  }
  function photoFile(photo,date,index){
    const bytes=atob(photo.split(',')[1]),arr=Uint8Array.from(bytes,c=>c.charCodeAt(0));
    return new File([arr],'LA-'+date+'-'+(index+1)+'.jpg',{type:'image/jpeg'});
  }
  async function sharePhotos(note,memories,status){
    try{
      const payload=note?{text:note}:{};
      const photos=collectPhotos(memories);
      if(photos.length){
        const files=photos.map((p,i)=>photoFile(p.photo,p.date,i));
        if(!navigator.canShare?.({...payload,files})){
          status('This device cannot share all '+files.length+' photos together. Copy your text and choose the photos directly in Facebook, or share individual memories.');
          return;
        }
        payload.files=files;
      }
      // A files-only payload deliberately omits text, title and URL. Some share targets
      // treat a combined payload as a link or text post instead of a photo post.
      await navigator.share(payload);
    }catch(e){if(e.name!=='AbortError')status('Sharing unavailable. Copy your text and save or select the photos separately.');}
  }
  function download(blob,name){
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  function createUI({execution,days,el,getDay,refresh,afterRestore,dateLabel}){
    const db=createDatabase(window.indexedDB),$=s=>document.querySelector(s);
    const button=(label,handler,cls='event-action event-action-pending')=>{const b=el('button',cls,label);b.type='button';b.onclick=handler;return b;};
    const field=(label,id,tag)=>{const wrap=el('div','activity-field'),l=el('label','',label),c=el(tag,'activity-input');c.id=id;l.htmlFor=id;wrap.append(l,c);return {wrap,c};};
    function render(panel,day,activity=''){
      // The container belongs to this render; async results cannot alter a newer tab/day.
      const container=el('div','memories-panel');
      panel.append(container);
      const form=el('form','activity-form');form.id='memory-form';
      form.append(el('h3','activity-form-title',activity?'Memory · '+activity:'Add a memory'));
      const note=field(ENABLE_PHOTOS?'Note (optional)':'Note','memory-note','textarea');note.c.rows=3;note.c.maxLength=3000;note.c.required=!ENABLE_PHOTOS;
      let photo;
      if(ENABLE_PHOTOS){
        photo=field('Photos (optional)','memory-photo','input');photo.c.type='file';photo.c.accept='image/*';photo.c.multiple=true;
        const selected=el('p','note');selected.setAttribute('aria-live','polite');
        photo.c.onchange=()=>{const count=photo.c.files?.length||0;selected.textContent=count?count+' photo'+(count===1?'':'s')+' selected':'';};
        photo.wrap.append(selected);
      }
      const error=el('p','activity-error');error.hidden=true;error.setAttribute('role','alert');
      const submit=el('button','event-action event-action-complete','Save memory');submit.type='submit';
      form.append(note.wrap);
      if(photo)form.append(photo.wrap);
      form.append(error,submit);
      container.append(form);
      const list=el('section','memory-list');list.append(el('p','intro','Loading memories…'));container.append(list);
      const fail=e=>{error.textContent=e.message||'Memory could not be saved.';error.hidden=false;};
      form.onsubmit=async event=>{
        event.preventDefault();if(submit.disabled)return;submit.disabled=true;error.hidden=true;
        try{
          if(!ENABLE_PHOTOS&&!note.c.value.trim())throw new Error('Add a note.');
          const photos=photo?await compressPhotos(photo.c.files,compressPhoto,(n,total)=>{submit.textContent='Preparing photos '+(n+1)+' / '+total+'…';}):[];
          await db.put(createMemory(day.date,note.c.value.trim(),activity,photos));
          // New selection is intentionally not carried into another day's form.
          if(container.isConnected)renderFresh();
        }catch(e){fail(e);}
        finally{submit.disabled=false;submit.textContent='Save memory';}
      };
      function renderFresh(){if(container.isConnected)refresh();}
      async function load(){
        try{
          const memories=(await db.list()).filter(m=>m.date===day.date).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
          list.replaceChildren();
          if(memories.length)list.append(el('h3','group','Saved memories'));
          else list.append(el('p','intro','No memories yet.'));
          memories.forEach((m,i)=>{
            const card=el('article','memory-card');
            if(m.activity)card.append(el('h3','',m.activity));
            const cardStatus=el('p','note');cardStatus.setAttribute('role','status');
            const setStatus=message=>{cardStatus.textContent=message;};
            let saving=false;
            async function mutate(fn){
              if(saving)return;
              saving=true;setStatus('Saving…');
              try{await fn();renderFresh();}
              catch(e){setStatus(e.message||'Memory could not be saved.');}
              finally{saving=false;}
            }
            if(ENABLE_PHOTOS&&m.photos.length){
              const gallery=el('div','memory-photos'+(m.photos.length===1?' memory-photos-single':''));
              m.photos.forEach((photo,j)=>{
                const tile=el('div','memory-photo-tile'),img=el('img','memory-image');img.src=photo;
                img.alt=(m.activity||m.note||'Trip memory')+' — photo '+(j+1);img.loading='lazy';tile.append(img);
                const tools=el('div','memory-photo-actions');
                const save=button('Save photo',()=>{const file=photoFile(photo,m.date,j);download(file,'LA-'+m.date+'-'+(i+1)+'-'+(j+1)+'.jpg');});
                save.setAttribute('aria-label','Save photo '+(j+1));
                const remove=button('Remove',()=>{
                  if(saving)return;
                  const last=m.photos.length===1&&!m.note;
                  if(!confirm(last?'Remove this last photo and delete the empty memory?':'Remove this photo from the memory?'))return;
                  mutate(()=>last?db.remove(m.id):db.put({...m,photos:m.photos.filter((_,n)=>n!==j)}));
                },'event-action event-action-remove');
                remove.setAttribute('aria-label','Remove photo '+(j+1));
                tools.append(save,remove);tile.append(tools);gallery.append(tile);
              });
              card.append(gallery,el('p','note',m.photos.length+' photo'+(m.photos.length===1?'':'s')));
            }
            if(!ENABLE_PHOTOS&&m.photos.length&&!m.note)card.append(el('p','note','Photo-only memory (saved photos retained in backup).'));
            if(m.note)card.append(el('p','memory-note',m.note));
            const actions=el('div','event-actions');
            if(ENABLE_PHOTOS){
              const extra=el('input');extra.type='file';extra.accept='image/*';extra.multiple=true;extra.hidden=true;extra.id='photos-'+m.id;
              extra.onchange=async()=>{
                const files=Array.from(extra.files||[]);extra.value='';
                if(!files.length||saving)return;
                await mutate(async()=>{
                  const added=await compressPhotos(files,compressPhoto,(n,total)=>setStatus('Preparing photos '+(n+1)+' / '+total+'…'));
                  await db.put({...m,photos:[...m.photos,...added]});
                });
              };
              card.append(extra);
              actions.append(button('+ Add photos',()=>{if(!saving)extra.click();}));
            }
            actions.append(button('Edit note',()=>{
              if(saving)return;
              const editing=field('Note','edit-'+m.id,'textarea');editing.c.value=m.note;editing.c.rows=3;editing.c.maxLength=3000;
              // Other mutations are unavailable while editing to avoid stale writes.
              saving=true;
              actions.replaceChildren(editing.wrap,button('Save',async()=>{
                try{await db.put({...m,note:editing.c.value});renderFresh();}catch(e){setStatus(e.message||'Memory could not be saved.');}
              },'event-action event-action-complete'),button('Cancel',renderFresh));
            }));
            if(ENABLE_NATIVE_SHARING&&navigator.share){
              actions.append(button('Share memory',()=>{if(!saving)sharePhotos([m.activity,m.note].filter(Boolean).join('\n\n'),[m],setStatus);}));
              if(m.photos.length)actions.append(button('Share photos',()=>{if(!saving)sharePhotos('',[m],setStatus);}));
            }
            actions.append(button('Delete',()=>{
              if(saving||!confirm('Delete this memory and its photos from this device?'))return;
              mutate(()=>db.remove(m.id));
            },'event-action event-action-remove'));
            card.append(actions,cardStatus);list.append(card);
          });
          const recap=el('section','activity-form recap-section');recap.append(el('h3','activity-form-title','Daily recap'));
          const preview=el('textarea','activity-input recap-text');preview.id='recap-text';preview.setAttribute('aria-label','Daily recap text');preview.rows=8;
          preview.value=recapText(day,dateLabel(day.date),execution.eventsForDay(day),id=>execution.getStatus(id),memories);
          recap.append(preview);
          const choices=el('div','event-actions'),message=el('p','note');message.setAttribute('role','status');
          choices.append(button('Copy recap',async()=>{
            try{await navigator.clipboard.writeText(preview.value);message.textContent='Recap copied.';}
            catch{preview.focus();preview.select();message.textContent='Select and copy the recap text.';}
          }));
          if(ENABLE_NATIVE_SHARING&&navigator.share){
            const hasPhotos=memories.some(m=>m.photos.length);
            choices.append(button(hasPhotos?'Share recap + photos':'Share recap',()=>sharePhotos(preview.value,memories,msg=>{message.textContent=msg;}),'event-action event-action-complete'));
            if(hasPhotos)choices.append(button('Share photos',()=>sharePhotos('',memories,msg=>{message.textContent=msg;}),'event-action event-action-complete'));
          }
          choices.append(button('Save recap',()=>download(new Blob([preview.value],{type:'text/plain;charset=utf-8'}),'LA-'+day.date+'-recap.txt')));
          recap.append(choices,message,el('p','note','Copy the recap, open Facebook to create a photo post, select your photos, and paste the recap.'));
          list.append(recap);
        }catch(e){list.replaceChildren(el('p','activity-error',e.message||'Memory storage unavailable.'));submit.disabled=true;}
      }
      load();
    }
    const backupStatus=$('#backup-status'),exportBtn=$('#export-trip'),restoreBtn=$('#restore-trip'),fileInput=$('#backup-file');
    function status(msg){if(backupStatus)backupStatus.textContent=msg;}
    function busy(value){if(exportBtn)exportBtn.disabled=value;if(restoreBtn)restoreBtn.disabled=value;}
    if(exportBtn)exportBtn.onclick=async()=>{
      busy(true);status('Preparing backup…');
      try{
        const payload=JSON.stringify(makeBackup(execution,await db.list()));
        const blob=new Blob([payload],{type:'application/json'});
        if(blob.size>MAX_BACKUP)throw new Error('Backup is too large. Keep your original backup and remove unneeded memories before retrying.');
        download(blob,'LA-trip-backup-'+getDay().date+'-'+Date.now()+'.json');
        status('Backup downloaded. Keep it in Files or another safe location; it contains your private trip notes and photos.');
      }catch(e){status(e.message||'Backup could not be created.');}
      finally{busy(false);}
    };
    if(restoreBtn&&fileInput){
      restoreBtn.onclick=()=>fileInput.click();
      fileInput.onchange=async()=>{
        const file=fileInput.files?.[0];fileInput.value='';if(!file)return;
        busy(true);status('Checking backup…');
        try{
          if(file.size>MAX_BACKUP)throw new Error('Backup is too large to restore.');
          const backup=parseBackup(await file.text(),TripExecution.decodeState);
          const dates=new Set(days.map(d=>d.date));
          if([...backup.memories,...backup.execution.addedActivities,...backup.execution.restaurants].some(m=>!dates.has(m.date)))throw new Error('This backup contains dates outside this trip.');
          if(!confirm('Replace ALL saved trip progress, restaurants, added activities and memories on this device with this backup? Close any other trip tabs first.')){status('Restore canceled.');return;}
          await restoreBackup(backup,execution,db);
          afterRestore();status('Backup restored.');
        }catch(e){status(e.message||'Restore could not be completed.');}
        finally{busy(false);}
      };
    }
    return {render};
  }
  return {validateMemory,validateMemories,createMemory,createDatabase,makeBackup,parseBackup,restoreBackup,recapText,compressPhotos,collectPhotos,createUI};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=TripMemories;
