(()=>{
'use strict';
const el=(tag,cls='',value)=>{const n=document.createElement(tag);n.className=cls;if(value!=null)n.textContent=value;return n};
const box=(...kids)=>{const n=el('div','db-row');n.append(...kids);return n};
const text=t=>el('p','',t),bold=t=>el('strong','',t),icon=window.metlabsIcon;
function btn(label,fn,glyph){
 const b=el('button','db-btn');b.type='button';b.onclick=fn;if(glyph)b.append(icon(glyph));b.append(label);return b;
}
function select(label,values,value){
 const s=el('select');s.setAttribute('aria-label',label);
 for(const [k,v] of values)s.add(new Option(v,k));if(value!=null)s.value=value;return s;
}
const stamp=t=>new Date(t).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/New_York',timeZoneName:'short'});
const countdown=t=>{const n=Math.ceil((Date.parse(t)-Date.now())/60000);return n<=0?'Ended':Math.floor(n/60)+'h '+n%60+'m'};
const levelNames=['','Full activation','Partial activation','Elevated operations','Enhanced monitoring','Routine operations'];
let destroy=()=>{};
window.MetDesk={stop:()=>destroy(),start(client,user,go){
 destroy();
 const host=document.getElementById('desk'),uid=user.id,key='metlabs-layout-v1:'+uid;
 let retry=false,live=true,loading=false,writing=false,manager=false,staff=[],desk=[],ops=[],posts=[],reviews=[],budget=null,loaded=false,alerts=null;
 let layout={},drag,widgets={},weatherStop=()=>{};
 try{layout=JSON.parse(localStorage.getItem(key))||{}}catch{}
 const save=()=>{try{localStorage.setItem(key,JSON.stringify(layout))}catch{notice.textContent='Layout storage unavailable in this browser.'}};
 const notice=el('p','db-notice'),clock=el('strong','db-clock'),updated=el('span'),grid=el('div','db-grid'),top=box(clock,updated,btn('Refresh',()=>{load();wx.refresh()},'refresh'),btn('Reset layout',()=>{layout={};save();arrange()}));
 notice.setAttribute('role','status');host.replaceChildren(top,notice,grid);
 const names={level:['Operational status','shield-alt-2'],summary:['Operations overview','grid-alt'],quick:['Quick actions','bolt-circle'],weather:['Weather intelligence','radar'],mine:['My shift','calendar-week'],queue:['Forecast production','task'],feed:['Operations feed','chat'],manage:['Management','group']};
 function order(){return [...new Set([...(Array.isArray(layout.order)?layout.order:[]),...Object.keys(names)])].filter(k=>Object.hasOwn(widgets,k))}
 function arrange(){
  for(const k of order()){
   const w=widgets[k];grid.append(w.node);w.body.hidden=!!layout[k];w.toggle.textContent=layout[k]?'Expand':'Collapse';w.toggle.setAttribute('aria-expanded',String(!layout[k]));
  }
 }
 function move(a,b){
  const keys=order(),i=keys.indexOf(a),j=keys.indexOf(b);if(i<0||j<0)return;
  keys.splice(i,1);keys.splice(j,0,a);layout.order=keys;save();arrange();
 }
 function widget(k){
  const [title,glyph]=names[k],node=el('section','db-widget db-'+k),body=el('div','db-body'),heading=el('h2','',title);
  heading.prepend(icon(glyph));heading.draggable=true;heading.title='Drag to reorder';
  heading.ondragstart=e=>{drag=k;e.dataTransfer.setData('text/plain',k)};heading.ondragend=()=>drag=null;
  node.ondragover=e=>{if(drag)e.preventDefault()};node.ondrop=e=>{if(drag){e.preventDefault();move(drag,k);drag=null}};
  const arrow=(delta,label)=>{const b=btn('',()=>move(k,order()[order().indexOf(k)+delta]),delta<0?'chevron-left':'chevron-right');b.title='Move '+title+' '+label;b.setAttribute('aria-label',b.title);b.classList.add('db-arrow');return b};
  const toggle=btn('',()=>{layout[k]=!layout[k];save();arrange()});
  const h=box(heading,arrow(-1,'up'),arrow(1,'down'),toggle);h.classList.add('db-head');node.append(h,body);widgets[k]={node,body,toggle};return body;
 }
 for(const k of Object.keys(names))if(k!=='manage')widget(k);
 arrange();
 const body=k=>widgets[k].body,kind=k=>desk.filter(x=>x.kind===k),person=id=>staff.find(x=>x.user_id===id)?.display_name||(id?'Employee':'Unassigned');
 const nav=(label,tab,glyph,section)=>btn(label,()=>go(tab,section),glyph);
 const quick=body('quick');quick.classList.add('db-actions');
 quick.append(nav('Create forecast','create','edit-alt'),nav('Issue alert','alert','bolt-circle'),nav('Open radar','radar','radar'),nav('Create incident','incidents','clipboard'),nav('Send briefing','ema','news','briefing'),btn('Submit storm report',()=>editor('report'),'error'),nav('Start handoff','comms','chat','handoff'),btn('Log alert issuance',()=>editor('alert'),'bolt-circle'));
 function summary(){
  const s=body('summary');s.classList.add('db-tiles');s.replaceChildren();
  const duty=kind('clock').filter(x=>!x.body.end),pending=reviews.filter(r=>r.status==='pending');
  for(const [label,n,action,g] of [
   ['NWS alerts',alerts,()=>showWeather(),'error'],
   ['On duty',loaded?duty.length:null,()=>roster(duty),'group'],
   [manager?'Pending approvals':'My pending reviews',loaded?pending.length:null,()=>go('reviews'),'task'],
   ['Open incidents',loaded?ops.filter(r=>r.kind==='incident'&&r.content.status!=='Closed').length:null,()=>go('incidents'),'clipboard']
  ]){
   const b=btn('',action,g);b.append(bold(n??'—'),el('span','',label));s.append(b);
  }
 }
 summary();
 function showWeather(){layout.weather=false;arrange();save();wx.warnings();widgets.weather.node.scrollIntoView({block:'start'})}
 const wx=window.DeskWeather(body('weather'),n=>{alerts=n;summary()},()=>go('radar'));weatherStop=wx.stop;
 function modal(title){
  const d=el('dialog','db-modal'),header=box(el('h2','',title),btn('Close',()=>d.close()));d.append(header);host.append(d);d.onclose=()=>d.remove();d.showModal();return d;
 }
 function roster(list){
  const d=modal('Forecasters on duty');if(!list.length)d.append(text('No active clock-ins.'));
  list.forEach(x=>d.append(text(person(x.person)+' · since '+stamp(x.created_at))));d.append(nav('View schedule','shifts','calendar-week'));
 }
 const {instant,date,monday,day,hours}=window.MetWeekTime;
 const shifts=()=>ops.filter(x=>x.kind==='shift').sort((a,b)=>Date.parse(a.content.start)-Date.parse(b.content.start));
 const mine=()=>shifts().filter(x=>x.content.employee_id===uid&&Date.parse(x.content.end)>Date.now());
 const shiftLabel=x=>x.title+' · '+stamp(x.content.start)+' – '+stamp(x.content.end);
 const people=()=>[['','Unassigned'],...staff.map(p=>[p.user_id,person(p.user_id)])];
 async function action(op,payload={},d){
  if(writing||!live)return;
  writing=true;const err=d?.querySelector('[role=alert]')||notice;
  try{
   const r=await client.rpc('metlabs_desk_action',{op,payload});if(r.error)throw r.error;
   if(!live)return;d?.close();await load(true);
  }catch(e){err.textContent=e.code==='23505'?'Already recorded. Refresh the dashboard.':e.message;err.scrollIntoView({block:'nearest'})}
  finally{writing=false}
 }
 function editor(op,item){
  const titles={opening:'Unfilled shift',fill:'Fill shift',product:'New forecast assignment',assign:'Reassign product',request:'Request coverage or a swap',availability:'My availability',report:'Internal storm report',alert:'Log an issued alert'};
  const d=modal(titles[op]),form=el('form'),fields={};
  function add(k,label,input=el('input'),required=true){
   const l=el('label','',label);l.append(input);form.append(l);fields[k]=input;input.required=required;return input;
  }
  if(op==='request'){
   add('type','Request',select('Request',[['Coverage','Coverage'],['Swap','Swap']]));
   add('ref','My shift',select('My shift',mine().map(x=>[x.id,shiftLabel(x)])));
   form.append(text('Management reviews this request and updates the schedule separately.'));
  }
  if(op==='product'){add('title','Product name').maxLength=150;add('due','Due time · local').type='datetime-local'}
  if(op==='opening'){
   add('title','Desk / assignment').maxLength=180;add('region','Region').maxLength=180;
   add('start','Start · local').type='datetime-local';add('end','End · local').type='datetime-local';
  }else if(op==='fill')add('assignee','Assign shift to',select('Employee',people().slice(1)));
  else if(op==='product'||op==='assign')add('assignee','Assigned to',select('Assigned to',people(),item?.body.assignee),false);
  else{
   if(op==='alert'||op==='report')form.append(text('For the employee feed only. This does not issue an official alert or notify the NWS.'));
   const t=add('title',({availability:'Available dates and times, including time zone',request:'Notes or proposed exchange',report:'Location, observation time, hazard and source',alert:'Product, area, issuance time and channel'})[op],el('textarea'));
   t.maxLength=600;if(op==='availability')t.value=kind(op).find(x=>x.person===uid)?.body.title||'';
  }
  const error=el('p','db-notice');error.setAttribute('role','alert');const submit=el('button','db-btn','Save');form.append(error,submit);d.append(form);
  form.onsubmit=async e=>{e.preventDefault();const data=Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,f.value.trim()]));
   for(const k of ['due','start','end'])if(data[k])data[k]=new Date(data[k]).toISOString();
   if(data.end&&Date.parse(data.end)<=Math.max(Date.now(),Date.parse(data.start))){error.textContent='End must be in the future and after start.';return}
   if(item)data.ref=item.id;
   if('title' in data&&!data.title){error.textContent='Enter details.';return}
   submit.disabled=true;await action(op,data,d);submit.disabled=false;
  };
 }
 function status(){
  const current=kind('level')[0],n=current?.body.level||5;
  const tag=bold('Level '+n+' · '+levelNames[n]);tag.className='db-lvl db-l'+n;
  const r=box(tag,text(current?person(current.person)+' · '+stamp(current.created_at):'Default status'));
  if(manager){
   const choice=select('Operational level',levelNames.slice(1).map((t,i)=>[i+1,(i+1)+' · '+t]),n);
   r.append(choice,btn('Update level',()=>action('level',{level:+choice.value})));
  }
  body('level').replaceChildren(r);
 }
 function personal(){
  const b=body('mine'),list=mine(),current=list.find(x=>Date.parse(x.content.start)<=Date.now()),next=list.find(x=>Date.parse(x.content.start)>Date.now()),punch=kind('clock').find(x=>x.person===uid&&!x.body.end);
  const [a,z]=bounds(),scheduled=sum(shifts().filter(x=>x.content.employee_id===uid),a,z);
  const worked=kind('clock').filter(x=>x.person===uid).reduce((t,x)=>t+overlap(x.created_at,x.body.end||Date.now(),a,z),0);
  b.replaceChildren(bold(current?current.content.assignment+' · '+current.content.region:'No current shift'));
  if(current){const line=text(shiftLabel(current));line.dataset.ends=current.content.end;line.dataset.prefix=line.textContent+' · ';b.append(line)}
  b.append(text(next?'Next · '+shiftLabel(next):'No upcoming shift'),box(bold(hours(scheduled)+' scheduled'),text(hours(worked)+' clocked this week')),text(punch?'Clocked in · '+stamp(punch.created_at):'Clocked out'));
  const buttons=box(btn(punch?'Clock out':'Clock in',()=>action(punch?'out':'in')),nav('Schedule','shifts','calendar-week'),btn('Availability',()=>editor('availability')));
  if(list.length)buttons.append(btn('Coverage / swap',()=>editor('request')));b.append(buttons);
  for(const r of kind('request').filter(x=>x.person===uid&&!x.body.resolved))b.append(box(text(r.body.type+' requested · '+stamp(r.body.start)),btn('Cancel request',()=>action('cancel',{ref:r.id}))));
 }
 function production(){
  const b=body('queue'),items=kind('product').sort((a,b)=>Date.parse(a.body.due)-Date.parse(b.body.due));
  b.replaceChildren(box(nav('Write forecast','create','edit-alt'),nav('Review queue','reviews','task')));
  if(manager)b.firstChild.append(btn('Add product',()=>editor('product'),'plus'));
  if(!items.length)b.append(text('No products assigned.'));
  const list=el('div','db-list');b.append(list);
  for(const x of items){
   const c=x.body,ref=x.id,row=el('article'),due=new Date(c.due);
   const line=text(person(c.assignee)+' · '+due.toUTCString().slice(5,22)+'Z · '+c.stage);
   if(+due<Date.now()&&c.stage!=='Complete')line.className='db-notice';
   const buttons=box();row.append(bold(c.title),line,buttons);
   if(!c.assignee)buttons.append(btn('Claim',()=>action('claim',{ref})));
   else if(manager||c.assignee===uid){
    const stage=select('Status for '+c.title,['In progress','Awaiting review','Complete'].map(s=>[s,s]),c.stage);
    stage.onchange=()=>action('stage',{ref,stage:stage.value});buttons.append(stage);
   }
   if(manager)buttons.append(btn('Assign',()=>editor('assign',x)),btn('Remove',()=>{if(confirm('Remove this assignment?'))action('remove',{ref})}));
   list.append(row);
  }
  b.append(text('Assignment status is tracked separately from forecast submission and approval.'));
 }
 function feed(){
  const b=body('feed'),pins=kind('pin').map(x=>x.body.ref),list=el('div','db-list');
  b.replaceChildren(box(nav('Team channels','comms','chat'),nav('Forecasts','published','news')),list);
  const events=ops.filter(x=>['announcement','message','handoff'].includes(x.kind)).map(x=>({...x,detail:x.content.body,canPin:true}));
  for(const x of posts)events.push({...x,kind:'Published',owner_name:x.author_display_name||'Forecast desk'});
  for(const x of desk.filter(x=>['report','alert'].includes(x.kind)))events.push({...x,kind:x.kind==='alert'?'Alert log':'Storm report',title:x.body.title,owner_name:person(x.person)});
  events.sort((a,b)=>Number(pins.includes(b.id))-Number(pins.includes(a.id))||Date.parse(b.created_at)-Date.parse(a.created_at));
  if(!events.length)list.append(text('No recent updates.'));
  for(const x of events.slice(0,60)){
   const pin=pins.includes(x.id),row=el('article');
   row.append(text((pin?'PINNED · ':'')+x.kind.toUpperCase()+' · '+x.owner_name+' · '+stamp(x.created_at)),bold(x.title));
   if(x.detail)row.append(text(x.detail));if(manager&&x.canPin)row.append(btn(pin?'Unpin':'Pin',()=>action(pin?'unpin':'pin',{ref:x.id})));
   list.append(row);
  }
 }
 function bounds(){const d=monday(date(Date.now()));return [instant(d+'T00:00'),instant(day(d,7)+'T00:00')]}
 const overlap=(start,end,a,z)=>Math.max(0,Math.min(+new Date(end),z)-Math.max(+new Date(start),a));
 const sum=(list,a,z)=>list.reduce((s,x)=>s+overlap(x.content.start,x.content.end,a,z),0);
 function management(){
  const b=body('manage'),[a,z]=bounds(),used=sum(shifts(),a,z),left=budget*3600000-used;
  const week=t=>Date.parse(t)>=a&&Date.parse(t)<z;
  b.replaceChildren(bold(hours(used)+' scheduled · '+(budget==null?'No weekly budget':hours(Math.abs(left))+(left<0?' over budget':' remaining'))));
  if(budget!=null){const p=el('progress');p.max=budget||1;p.value=budget?used/3600000:+!!used;p.setAttribute('aria-label','Weekly hours used');b.append(p,text('Budget · '+budget+' h'))}
  b.append(box(nav('Manage shifts','shifts','calendar-week'),nav(reviews.filter(x=>x.status==='pending').length+' pending reviews','reviews','task')));
  b.append(text('This week · '+posts.filter(x=>week(x.created_at)).length+' published · '+reviews.filter(x=>week(x.submitted_at)).length+' submitted'));
  const open=kind('request').filter(x=>!x.body.resolved);
  const openings=kind('opening').filter(x=>Date.parse(x.body.end)>Date.now());
  b.append(box(bold('Unfilled shifts · '+openings.length),btn('Add opening',()=>editor('opening'),'plus')));
  for(const r of openings)b.append(text(shiftLabel({title:r.body.title+' · '+r.body.region,content:r.body})),box(btn('Fill shift',()=>editor('fill',r)),btn('Withdraw',()=>action('withdraw',{ref:r.id}))));
  b.append(bold('Coverage & swap requests · '+open.length));
  if(!open.length)b.append(text('No open coverage requests.'));
  for(const r of open){
   const x=shifts().find(x=>x.id===r.body.ref);
   b.append(text(person(r.person)+' · '+r.body.type+' · '+stamp(r.body.start)+' · '+r.body.title),text(x?'Scheduled to '+person(x.content.employee_id):'Shift removed'),btn('Mark resolved',()=>action('resolve',{ref:r.id})));
  }
  b.append(bold('Availability & overtime watch'),text('Watch at 35 h · overtime flag above 40 h. Times are Eastern.'));
  const list=el('div','db-list');b.append(list);
  for(const p of staff){
   const id=p.user_id,n=sum(shifts().filter(x=>x.content.employee_id===id),a,z),actual=kind('clock').filter(x=>x.person===id).reduce((t,x)=>t+overlap(x.created_at,x.body.end||Date.now(),a,z),0);
   const row=el('article'),peak=Math.max(n,actual);
   row.append(bold(person(id)+' · '+hours(n)+' scheduled / '+hours(actual)+' clocked'),text(kind('availability').find(x=>x.person===id)?.body.title||'Availability not set'));
   if(peak>=35*3600000)row.prepend(el('p','db-notice',peak>40*3600000?'Above 40 h':'Approaching 40 h'));list.append(row);
  }
 }
 async function all(table,cols,filter){
  let out=[];
  for(let i=0;live;i+=500){
   let q=client.from(table).select(cols);if(filter)q=q.eq('kind',filter);
   const r=await q.order('id').range(i,i+499);if(r.error)throw r.error;
   out.push(...r.data);if(r.data.length<500)break;
  }return out;
 }
 async function read(q){const r=await q;if(r.error)throw r.error;return r.data}
 async function load(force=false){
  if(!live)return;
  if(loading){if(force)retry=true;return}loading=true;
  try{
   const role=await read(client.rpc('metlabs_ops_role'));if(!role)throw Error('Employee access required');
   const lead=['lead','admin'].includes(role);
   const data=await Promise.all([read(client.rpc('metlabs_ops_directory')),all('metlabs_desk','*'),Promise.all(['shift','incident','message','announcement','handoff'].map(k=>all('metlabs_ops_records','id,kind,title,content,created_at,owner_name',k))),all('metlabs_forecast_discussions','id,title,created_at,author_display_name'),all('metlabs_forecast_reviews','id,status,submitted_at'),lead?read(client.from('metlabs_weekly_budgets').select('hours').eq('week_start',monday(date(Date.now()))).maybeSingle()):null]);
   if(!live)return;
   manager=lead;[staff,desk,ops,posts,reviews]=data;ops=ops.flat();budget=data[5]?.hours??null;
   if(manager&&!widgets.manage){widget('manage');arrange()}
   if(!manager&&widgets.manage){widgets.manage.node.remove();delete widgets.manage}
   loaded=true;notice.textContent='';updated.textContent='Updated '+new Date().toLocaleTimeString();
   status();summary();personal();production();feed();if(manager)management();tick();
  }catch(e){if(live){notice.textContent='Shared data unavailable. Check dashboard.sql and access. '+e.message;
   loaded=false;for(const k of ['manage','mine','queue','feed','level'])widgets[k]?.body.replaceChildren();summary()}}
  finally{loading=false;if(retry){retry=false;load()}}
 }
 function tick(){
  const now=new Date();clock.textContent=now.toLocaleTimeString('en-US',{hour12:false,timeZoneName:'short'})+'  /  '+now.toISOString().slice(11,19)+'Z';
  for(const n of host.querySelectorAll('[data-ends]'))n.textContent=n.dataset.prefix+countdown(n.dataset.ends)+' remaining';
 }
 const timer=setInterval(tick,1000),poll=setInterval(()=>{if(!document.hidden&&!writing&&!host.querySelector('dialog')&&!host.querySelector('select:focus,input:focus,textarea:focus'))load()},60000);
 destroy=()=>{live=false;clearInterval(timer);clearInterval(poll);weatherStop();host.replaceChildren();destroy=()=>{}};
 tick();load();
}};
})();
