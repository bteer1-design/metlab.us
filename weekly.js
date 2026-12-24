(()=>{
'use strict';
const H=3600000,zone='America/New_York';
const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const wall=t=>fmt.format(new Date(t)).replace(' ','T'), date=t=>wall(t).slice(0,10);
const day=(s,n)=>new Date(Date.parse(s+'T00:00Z')+86400000*n).toISOString().slice(0,10);
const monday=s=>day(s,-((new Date(s).getUTCDay()+6)%7));
function instant(s){
 // Try both Eastern offsets. Use the first occurrence of a repeated hour.
 for(const offset of ['-04:00','-05:00']){
  const ms=Date.parse(s+offset);
  if(Number.isFinite(ms)&&wall(ms)===s)return ms;
 }
 throw Error('Choose a valid Eastern time. The clock skips an hour in spring.');
}
const label=(s,opts)=>new Date(s).toLocaleDateString('en-US',{timeZone:'UTC',...opts});
const hours=ms=>Number((ms/H).toFixed(2))+' h';
const el=(tag,cls='',value)=>{const e=document.createElement(tag);e.className=cls;if(value!=null)e.textContent=value;return e};
function button(name,click,cls=''){const e=el('button',cls,name);e.type='button';e.onclick=click;
 const glyph={'Previous week':'chevron-left','Next week':'chevron-right','+':'plus','New shift':'plus'}[name];
 if(glyph){e.replaceChildren(window.metlabsIcon(glyph));if(name==='New shift')e.append(' New shift');else{e.setAttribute('aria-label',name);e.title=name}}
 return e}
window.MetWeekTime={monday,instant,date,day,hours};
window.MetLabsWeek=async(host,{client,directory,editable,active})=>{
 const root=el('section','wk'),note=el('div','wk-note'),panel=el('div');
 note.setAttribute('role','status');root.append(note,panel);host.replaceChildren(root);
 let week=monday(date(Date.now())),busy=false,rows=[],budget=null,drag=null;
 const table=()=>client.from('metlabs_ops_records'),budgets=()=>client.from('metlabs_weekly_budgets');
 const tell=(s,bad=false)=>{note.textContent=s;note.classList.toggle('bad',bad)};
 async function load(message=''){
  if(!active()||busy)return;
  busy=true;panel.inert=true;tell('Loading schedule…');
  try{
   const list=[];
   for(let i=0;active();i+=500){
    const r=await table().select('id,title,content,updated_at').eq('kind','shift').order('id').range(i,i+499);
    if(r.error)throw r.error;
    list.push(...r.data);if(r.data.length<500)break;
   }
   const b=await budgets().select('hours').eq('week_start',week).maybeSingle();
   if(!active())return;
   rows=list.sort((a,b)=>Date.parse(a.content.start)-Date.parse(b.content.start));
   budget=b.data?.hours??null;
   render(!b.error);
   tell(b.error?'Budget unavailable. Check weekly-scheduling.sql and database access.':message,!!b.error);
  }catch(e){tell('Unable to refresh schedule. '+e.message,true);panel.replaceChildren(button('Retry',()=>load()))}
  finally{busy=false;panel.inert=false}
 }
 async function write(query,message,dialog,error){
  if(!editable||!active()||busy)return;
  busy=true;root.inert=true;if(dialog)dialog.inert=true;
  try{
   const result=await query;
   if(result.error)throw result.error;
   if(!result.data?.length)throw Error('This entry changed. Refresh the schedule and try again.');
   dialog?.close();busy=false;await load(message);
  }catch(e){if(error)error.textContent=e.message;else tell(e.message,true)}
  finally{busy=false;root.inert=false;if(dialog)dialog.inert=false}
 }
 function existing(r,patch){
  return (patch?table().update(patch):table().delete()).eq('kind','shift').eq('id',r.id).eq('updated_at',r.updated_at).select('id');
 }
 function move(r,person,target){
  if(!editable||busy)return;
  const c=r.content;
  try{
   const start=target===date(c.start)?Date.parse(c.start):instant(target+'T'+wall(c.start).slice(11));
   const end=start+(Date.parse(c.end)-Date.parse(c.start));
   const content={...c,employee_id:person,start:new Date(start).toISOString(),end:new Date(end).toISOString()};
   write(existing(r,{content}),'Shift moved.');
  }catch(e){tell(e.message,true)}
 }
 function edit(r,person,ds){
  const c=r?.content||{},dialog=el('dialog','wk-modal'),form=el('form','ops-card');
  dialog.append(form);root.append(dialog);dialog.onclose=()=>dialog.remove();
  const close=()=>dialog.close();
  form.append(el('h2','',r?(editable?'Edit shift':'Shift details'):'New shift'));
  function field(name,type,value,choices){
   const l=el('label','',name),x=el(choices?'select':type==='textarea'?'textarea':'input');
   if(choices)for(const [id,title] of choices)x.add(new Option(title,id));
   else if(type!=='textarea')x.type=type;
   x.value=value??'';x.disabled=!editable;x.required=type!=='textarea';l.append(x);form.append(l);return x;
  }
  const people=directory.map(p=>[p.user_id,p.display_name||p.user_id]);
  const who=field('Employee','',person,people);
  const title=field('Shift title','text',r?.title||'Forecast desk');title.maxLength=180;
  const assignment=field('Assignment','text',c.assignment||'Forecast desk');
  const region=field('Desk / region','text',c.region||'National');
  const start=field('Start · Eastern','datetime-local',r?wall(c.start):ds+'T09:00');
  const end=field('End · Eastern','datetime-local',r?wall(c.end):ds+'T17:00');
  const notes=field('Notes','textarea',c.notes);
  const duration=el('div','wk-sub'),error=el('div','bad'),actions=el('div','wk-flex');
  error.setAttribute('role','alert');
  function times(){
   const convert=(input,old)=>old&&wall(old)===input.value?Date.parse(old):instant(input.value);
   const a=convert(start,c.start),b=convert(end,c.end);
   if(b<=a)throw Error('End must be after start. For overnight shifts select the next date.');
   const overlap=rows.some(x=>x.id!==r?.id&&x.content.employee_id===who.value&&Date.parse(x.content.start)<b&&Date.parse(x.content.end)>a);
   duration.textContent=hours(b-a)+' scheduled'+(overlap?' · Overlaps another shift':'');
   return {start:new Date(a).toISOString(),end:new Date(b).toISOString()};
  }
  form.oninput=()=>{error.textContent='';duration.textContent='';try{times()}catch(e){error.textContent=e.message}};
  form.oninput();actions.append(button(editable?'Cancel':'Close',close));
  if(editable){
   if(r)actions.append(button('Delete',()=>{if(confirm('Remove this shift from the schedule?'))write(existing(r),'Shift removed.',dialog,error)},'bad'));
   const save=el('button','primary','Save shift');save.type='submit';actions.append(save);
  }
  form.append(duration,error,actions);
  form.onsubmit=e=>{
   e.preventDefault();if(!editable)return;
   try{
    const content={...c,employee_id:who.value,assignment:assignment.value,region:region.value,notes:notes.value,...times()};
    const patch={title:title.value.trim(),content};
    write(r?existing(r,patch):table().insert({...patch,kind:'shift'}).select('id'),'Shift saved.',dialog,error);
   }catch(e){error.textContent=e.message}
  };
  dialog.showModal();
 }
 function render(available){
  const today=date(Date.now()),days=Array.from({length:8},(_,i)=>day(week,i)),edges=days.map(d=>instant(d+'T00:00'));
  const totals=Array(7).fill(0),staff=new Map(directory.map(p=>[p.user_id,p.display_name||p.user_id]));
  const shifts=rows.filter(r=>Date.parse(r.content.end)>edges[0]&&Date.parse(r.content.start)<edges[7]);
  for(const {content:c} of shifts)if(!staff.has(c.employee_id))staff.set(c.employee_id,'Former employee');
  const wrap=el('div','wk-scroll'),grid=el('table'),head=grid.createTHead().insertRow(),body=grid.createTBody();
  wrap.append(grid);head.append(el('th','','Employee'));
  days.slice(0,7).forEach(d=>head.append(el('th',d===today?'today':'',label(d,{weekday:'short',day:'numeric'}))));
  for(const [id,name] of staff){
   const row=body.insertRow(),person=el('th','',name);row.append(person);
   let sum=0;
   const mine=shifts.filter(r=>r.content.employee_id===id);
   days.slice(0,7).forEach((d,i)=>{
    const cell=row.insertCell(),can=editable&&directory.some(p=>p.user_id===id);
    if(d===today)cell.className='today';
    for(const r of mine){
     const c=r.content,a=Date.parse(c.start),b=Date.parse(c.end),left=Math.max(a,edges[i]),right=Math.min(b,edges[i+1]);
     if(right<=left)continue;
     sum+=right-left;totals[i]+=right-left;
     const card=button('',()=>edit(r,id,d),'wk-shift');
     const span=wall(left).slice(11)+'–'+(right===edges[i+1]?'24:00':wall(right).slice(11));
     card.append(el('strong','',span),el('span','',r.title),el('small','',hours(right-left)+(b-a>right-left?' / '+hours(b-a):'')));
     if(a<left)card.firstElementChild.prepend(window.metlabsIcon('subdirectory-right'));
     card.title=[name,c.assignment,c.region,wall(a),wall(b),hours(b-a)].join(' · ');
     if(can){
      card.draggable=true;
      card.ondragstart=e=>{drag=r;e.dataTransfer.setData('text/plain',r.id);e.dataTransfer.effectAllowed='move'};
      card.ondragend=()=>{drag=null;root.querySelectorAll('.target').forEach(x=>x.classList.remove('target'))};
     }
     cell.append(card);
    }
    if(can){
     cell.ondragover=e=>{if(drag){e.preventDefault();cell.classList.add('target')}};
     cell.ondragleave=e=>{if(!cell.contains(e.relatedTarget))cell.classList.remove('target')};
     cell.ondrop=e=>{e.preventDefault();cell.classList.remove('target');if(drag)move(drag,id,d);drag=null};
     const add=button('+',()=>edit(null,id,d),'wk-add');add.setAttribute('aria-label','Add shift for '+name+' on '+d);cell.append(add);
    }
   });
   person.append(el('small','',hours(sum)));
  }
  const foot=grid.createTFoot().insertRow();foot.append(el('th','','Daily hours'));totals.forEach(t=>foot.append(el('td','',hours(t))));
  const used=totals.reduce((a,b)=>a+b,0),left=budget===null?null:Math.round(budget*H)-used;
  const nav=el('div','wk-flex'),jump=d=>{week=d;load()};
  const short=d=>label(d,{month:'short',day:'numeric'});
  nav.append(el('h2','',short(week)+' – '+short(days[6])+', '+days[6].slice(0,4)),button('Previous week',()=>jump(day(week,-7))),button('This week',()=>jump(monday(today))),button('Next week',()=>jump(days[7])));
  if(editable&&directory.length)nav.append(button('New shift',()=>edit(null,directory[0].user_id,days.includes(today)&&today!==days[7]?today:week),'primary'));
  const stats=el('div','wk-stats');
  function stat(name,value){const item=el('div','',name);item.append(el('strong','',value));stats.append(item);return item}
  stat('Scheduled',hours(used));stat('Weekly budget',!available?'Unavailable':budget===null?'Unset':hours(budget*H));
  const balance=stat(left<0?'Over budget':'Remaining',left===null?'—':hours(Math.abs(left)));
  if(left<0)balance.classList.add('over');
  const bar=el('progress');bar.max=1;bar.value=budget?used/(budget*H):budget===0&&used?1:0;bar.hidden=left===null;bar.setAttribute('aria-label','Weekly budget used');
  const tools=el('form','wk-flex');
  if(editable&&available){
   const input=el('input');input.type='number';input.min='0';input.max='9999999.99';input.step='.01';input.value=budget??'';input.placeholder='Hours';input.required=true;
   const l=el('label','','Weekly hours ');l.append(input);
   const save=el('button','','Set budget');save.type='submit';tools.append(l,save);
   tools.onsubmit=e=>{e.preventDefault();const hours=input.valueAsNumber;
    write((budget===null?budgets().insert({week_start:week,hours}):budgets().update({hours}).eq('week_start',week).eq('hours',budget)).select('week_start'),'Budget saved.')};
   if(budget!==null)tools.append(button('Clear budget',()=>write(budgets().delete().eq('week_start',week).eq('hours',budget).select('week_start'),'Budget cleared.')));
  }
  const card=el('div','ops-card');
  card.append(nav,stats,bar,tools,el('div','wk-sub','Eastern time · '+(editable?'Drag a shift to a new start day or employee. Tap to edit.':'Tap a shift for details.')+' Overnight cards show daily / full hours.'),wrap);
  panel.replaceChildren(card);
 }
 await load();
};
})();
