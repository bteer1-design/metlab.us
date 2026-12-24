/* MetLabs employee operations — authenticated data via Supabase.
   No service keys, no public/private data fallbacks. */
(() => {
'use strict';
const TABS={
 severe:['Severe weather operations','Live NWS alerts and operational incident triage.'],
 ema:['Emergency management desk','Client jurisdictions, facilities, thresholds and decision-support briefings.'],
 incidents:['Incident operations','Track weather events and append timestamped operational reports.'],
 models:['Model guidance','Official numerical model resources, point guidance and soundings.'],
 comms:['Internal communications','Employee messages, team announcements and shift handoffs.'],
 shifts:['Shift scheduling','Staff assignments, regions and shift times.'],
 reviews:['Forecast approval','Lead forecasters review and approve submitted discussions before publication.'],
 graphics:['Graphics studio','Design original forecast, snowfall and outlook briefing graphics.'],
 verify:['Forecast verification','Compare issued forecast quantities with documented observations.'],
 staff:['Staff administration','Manage authorized employee profiles, responsibilities and access roles.']
};
const KEYS=Object.keys(TABS);
let session=null,tab=null,token=0,role=null,records={},directory=[],poll=null,prefill=null,cleanup=null;
const $=id=>document.getElementById(id);
const h=(tag,cls='',txt='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==''&&txt!==null&&txt!==undefined)n.textContent=String(txt);return n};
const put=(p,...children)=>{for(const c of children.flat())if(c)p.append(c);return p};
const button=(label,fn,primary=false)=>{const b=h('button','action '+(primary?'':'secondary'),label);b.type='button';b.addEventListener('click',fn);return b};
const text=(t)=>h('p','ops-muted',t);
const card=(title)=>put(h('section','ops-card'),h('h2','',title));
const link=(label,url)=>{const a=h('a','ops-link',label+' ');a.append(window.metlabsIcon('link-external'));a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a};
const stamp=v=>{if(!v)return '—'; const d=new Date(v);return Number.isNaN(d.valueOf())?String(v):d.toISOString().slice(0,16).replace('T',' ')+' UTC'};
const local=v=>{if(!v)return '';const d=new Date(v);if(Number.isNaN(d.valueOf()))return '';return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)};
const asISO=v=>v?new Date(v).toISOString():null;
const isLead=()=>['lead','admin'].includes(role);
const isAdmin=()=>role==='admin';
const active=k=>session&&k===token;
const errorText=e=>String(e?.message||'Request failed. Check connection, permissions and database migration.').slice(0,300);
function status(msg,kind=''){const n=$('ops-status');if(n){n.textContent=msg;n.dataset.kind=kind;n.hidden=!msg}}
function field(key,label,type='text',options=[],required=false,placeholder='',max=180){return {key,label,type,options,required,placeholder,max}}
const sel=(key,label,opts,req=true)=>field(key,label,'select',opts,req);
const listOf=(kind)=>[...(records[kind]||[])].sort((a,b)=>a.title.localeCompare(b.title)).map(r=>[r.id,r.title]);
const employeeOpts=()=>directory.map(r=>[r.user_id,r.display_name||'Unnamed employee']);
const opts=(values)=>values.map(v=>[v,v]);
const clientName=id=>records.client?.find(r=>r.id===id)?.title||'—';
const incidentName=id=>records.incident?.find(r=>r.id===id)?.title||'—';
const employeeName=id=>directory.find(r=>r.user_id===id)?.display_name||'Unknown employee';
const stateCodes='AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR GU VI AS MP'.split(' ');
const hazards=['Severe thunderstorms','Tornado','Flash flooding','Winter weather','Tropical weather','Extreme heat','High winds','Fire weather','Other'];
const specs={
 client:()=>({title:'Client / jurisdiction',fields:[field('jurisdiction','Jurisdiction / organization','text',[],true),sel('state','State',opts(stateCodes)),field('contact','Primary contact'),field('email','Contact email','email'),field('latitude','Latitude','number'),field('longitude','Longitude','number'),field('facilities','Facilities / critical assets','textarea',[],false,'Schools, hospitals, transportation…',3000),field('notes','Operational notes','textarea',[],false,'',4000)]}),
 threshold:()=>({title:'Client-defined decision threshold',fields:[sel('client_id','Client',listOf('client')),sel('metric','Quantity',opts(['Wind gust (mph)','Rainfall (in)','Snowfall (in)','Temperature (°F)','Heat index (°F)','Lightning distance (mi)','Other (specified units)'])),sel('operator','Trigger if value is',opts(['At or above','At or below'])),field('unit_details','Other metric and units (if selected)'),field('threshold','Threshold value','number',[],true),field('value','Latest observed / forecast value','number'),field('valid','Valid time (local)','datetime-local'),field('source','Measurement source / model run','text',[],false),field('notes','Decision / notification procedure','textarea',[],false,'',2000)]}),
 briefing:()=>({title:'Client weather briefing',fields:[sel('client_id','Client',listOf('client')),sel('incident_id','Related incident (optional)',listOf('incident'),false),field('valid','Valid period','text',[],true),sel('confidence','Confidence',opts(['Low','Moderate','High','Mixed'])),field('hazards','Hazards & timing','textarea',[],true,'',4000),field('impacts','Expected impacts','textarea',[],true,'',4000),field('actions','Planning considerations / coordination notes','textarea',[],true,'',4000),field('sources','Source products and issue times','textarea',[],true,'',2000)]}),
 incident:()=>({title:'Weather incident',fields:[sel('hazard','Hazard',opts(hazards)),sel('severity','Operational priority',opts(['Monitoring','Elevated','High','Critical'])),sel('status','Incident status',opts(['Monitoring','Active','Recovery','Closed'])),field('region','Affected region / jurisdiction','text',[],true),sel('client_id','Client (optional)',listOf('client'),false),field('start','Event start (local)','datetime-local',[],true),field('source','Source / bulletin ID'),field('summary','Situation overview','textarea',[],true,'',4000)]}),
 timeline:()=>({title:'Incident timeline entry',fields:[sel('incident_id','Incident',listOf('incident')),sel('event_type','Entry type',opts(['Observation','NWS alert','Forecast update','Impact report','Coordination','Decision','Other'])),field('event_time','Event time (local)','datetime-local',[],true),field('body','Report / action','textarea',[],true,'',4000),field('source','Source / reference')]}),
 message:()=>({title:'Team message',fields:[sel('channel','Channel',opts(['General','Forecast desk','Severe weather','Winter weather','Emergency management'])),field('body','Message','textarea',[],true,'',4000)]}),
 handoff:()=>({title:'Shift handoff',fields:[field('region','Desk / region','text',[],true),field('valid','Shift period','text',[],true),field('body','Situation, outstanding work and next steps','textarea',[],true,'',6000)]}),
 announcement:()=>({title:'Team announcement',fields:[field('body','Announcement','textarea',[],true,'',4000)]}),
 shift:()=>({title:'Shift assignment',fields:[sel('employee_id','Assigned employee',employeeOpts()),field('region','Desk / region','text',[],true),field('start','Shift start (local)','datetime-local',[],true),field('end','Shift end (local)','datetime-local',[],true),sel('assignment','Assignment',opts(['Lead forecaster','Forecast desk','Severe weather','Winter weather','Emergency management','Research'])),field('notes','Shift notes','textarea',[],false,'',2000)]}),
 verification:()=>({title:'Forecast verification record',fields:[field('location','Location / station','text',[],true),sel('metric','Comparable quantity',opts(['Maximum temperature (°F)','Minimum temperature (°F)','Wind gust (mph)','Rainfall (in)','Snowfall (in)','Other'])),field('units','Other quantity and units (if selected)'),field('forecast','Forecast value','number',[],true),field('observed','Observed value','number',[],true),field('valid','Valid time or period','text',[],true),field('issue','Forecast issue / ID','text',[],true),field('source','Verified observation source','text',[],true),field('notes','Verification notes','textarea',[],false,'',2000)]}),
 graphic:()=>({title:'Graphic template',fields:[]})
};
const tabKinds={severe:['incident','client'],ema:['client','threshold','briefing','incident'],incidents:['incident','timeline','client'],models:[],comms:['message','handoff','announcement'],shifts:[],reviews:[],graphics:['graphic'],verify:['verification'],staff:[]};
const pretty={client:'Client profiles',threshold:'Decision thresholds',briefing:'Client briefings',incident:'Incidents',timeline:'Incident timeline',message:'Team messages',handoff:'Shift handoffs',announcement:'Announcements',shift:'Shift assignments',verification:'Verification records',graphic:'Saved templates'};
function isMutable(r){if(['message','timeline'].includes(r.kind))return false;if(['shift','announcement'].includes(r.kind))return isLead();return isLead()||r.owner_id===session.user.id}
function canCreate(kind){return !['shift','announcement'].includes(kind)||isLead()}
async function queryRecords(kind){const {data,error}=await session.client.from('metlabs_ops_records').select('id,kind,title,content,owner_id,owner_name,created_at,updated_at').eq('kind',kind).order('updated_at',{ascending:false}).limit(200);if(error)throw error;return data||[]}
async function loadData(k){const c=session.client;const [r,d]=await Promise.all([c.rpc('metlabs_ops_role'),c.rpc('metlabs_ops_directory')]);if(r.error)throw r.error;if(d.error)throw d.error;if(!active(k))return false;role=r.data;if(!role)throw Error('Employee access required');directory=d.data||[];const account=$('account-role');if(account)account.textContent=({forecaster:'Authorized forecaster',lead:'Lead forecaster',admin:'Operations administrator'}[role]||'Authorized employee');const pairs=await Promise.all((tabKinds[tab]||[]).map(async kind=>[kind,await queryRecords(kind)]));if(!active(k))return false;records=Object.fromEntries(pairs);return true}
async function reload(){if(tab)await activate(tab)}
function section(title){const s=h('section','ops-section');s.append(h('h2','',title));return s}
function formField(f,value){let input;const wrapper=h('label','ops-field');wrapper.append(h('span','',f.label));if(f.type==='select'){input=h('select');const blank=h('option','','Select…');blank.value='';input.append(blank);for(const [v,l] of f.options){const o=h('option','',l);o.value=v;input.append(o)}}else if(f.type==='textarea'){input=h('textarea');input.maxLength=f.max;input.placeholder=f.placeholder||''}else{input=h('input');input.type=f.type;if(f.type==='number')input.step='any';else if(!['datetime-local','date'].includes(f.type))input.maxLength=f.max;input.placeholder=f.placeholder||''}
 input.name=f.key;input.required=f.required;input.value=f.type==='datetime-local'?local(value):value??'';wrapper.append(input);return [wrapper,input]}
function displayValue(key,val){if(val===null||val===undefined||val==='')return '—';if(['start','end','event_time'].includes(key)||(key==='valid'&&String(val).includes('T')))return stamp(val);if(key==='client_id')return clientName(val);if(key==='incident_id')return incidentName(val);if(key==='employee_id')return employeeName(val);return String(val)}
function fieldsFor(kind){return specs[kind]().fields}
function validateRecord(kind,c){
 if(kind==='client'){if((c.latitude==='')!==(c.longitude===''))throw Error('Enter both latitude and longitude, or neither.');if(c.latitude!==''&&(Math.abs(+c.latitude)>90||Math.abs(+c.longitude)>180))throw Error('Invalid coordinates.')}
 if(kind==='shift'&&new Date(c.start)>=new Date(c.end))throw Error('Shift end must follow start.');
 if(kind==='verification'&&c.metric==='Other'&&!c.units.trim())throw Error('Specify the other quantity and units.');
 if(kind==='threshold'&&c.metric==='Other (specified units)'&&!c.unit_details.trim())throw Error('Specify the other quantity and units.');
 if(kind==='threshold'&&c.value!==''&&(!c.source.trim()||!c.valid))throw Error('Enter the source and valid time for the comparison value.');
}
function recordForm(kind,initial={},existing=null,onSaved=reload){
 const schema=specs[kind](),box=card(existing?'Edit '+schema.title:'New '+schema.title),form=h('form','ops-fields');
 const fixedTitle=kind==='message'?'Team message':'';
 const [tw,ti]=formField(field('title','Title','text',[],true,'',180),existing?.title||initial.title||fixedTitle);form.append(tw);if(kind==='message'){tw.hidden=true;ti.value=fixedTitle}
 const values={...initial,...(existing?.content||{})};const inputs={};
 for(const f of schema.fields){const [wrap,inpt]=formField(f,values[f.key]);form.append(wrap);inputs[f.key]=[inpt,f]}
 const actions=h('div','ops-row'),save=h('button','action',existing?'Save changes':'Save '+schema.title);save.type='submit';actions.append(save);
 if(existing)actions.append(button('Cancel',reload));
 const message=h('p','status');message.setAttribute('role','status');form.append(actions,message);box.append(form);
 form.addEventListener('submit',async e=>{e.preventDefault();if(!session||save.disabled)return;const k=token;const content={};try{
  for(const [key,[node,f]] of Object.entries(inputs)){const value=node.value.trim();content[key]=f.type==='datetime-local'?(value?asISO(value):''):f.type==='number'?(value===''?'':Number(value)):value}
  validateRecord(kind,content);if(kind==='briefing')content.approval='draft';
  if(!ti.value.trim())throw Error('Enter a title.');
  save.disabled=true;message.textContent='Saving…';
  let req=session.client.from('metlabs_ops_records');const result=existing?await req.update({title:ti.value.trim(),content}).eq('id',existing.id).eq('updated_at',existing.updated_at).select('id').maybeSingle():await req.insert({kind,title:ti.value.trim(),content}).select('id').single();
  if(result.error)throw result.error;if(!result.data?.id)throw Error('Record changed or access denied. Reload and retry.');
  if(active(k))await onSaved();
 }catch(err){if(active(k)){message.textContent=errorText(err);message.dataset.kind='error'}}finally{save.disabled=false}});
 return box;
}
function renderRecord(r,extra){const n=h('article','ops-record'),header=h('div','ops-row');header.append(h('h3','',r.title));if(r.kind==='incident')header.append(h('span','ops-tag '+(r.content.status==='Active'?'warn':''),r.content.status||'Monitoring'));if(r.kind==='briefing')header.append(h('span','ops-tag '+(r.content.approval==='approved'?'good':'warn'),r.content.approval==='approved'?'Approved':'Draft'));n.append(header,h('div','ops-meta',r.owner_name+' · '+stamp(r.updated_at)));
 const dl=h('dl','ops-dl');for(const f of fieldsFor(r.kind)){if(r.content[f.key]!==undefined&&r.content[f.key]!==''){dl.append(h('dt','',f.label),h('dd','',displayValue(f.key,r.content[f.key])))}}
 if(dl.children.length)n.append(dl);
 if(r.kind==='threshold'&&r.content.value!==''&&r.content.threshold!==''){const met=r.content.operator==='At or above'?Number(r.content.value)>=Number(r.content.threshold):Number(r.content.value)<=Number(r.content.threshold);n.append(h('span','ops-tag '+(met?'warn':'good'),met?'Entered value meets threshold':'Entered value does not meet threshold'),text('Manual comparison only; confirm source and timing.'))}
 if(extra)extra(n,r);
 return n}
function recordList(kind,container,editor,options={}){
 const arr=records[kind]||[],list=h('div','ops-list');
 const search=h('input');search.type='search';search.placeholder='Filter '+pretty[kind].toLowerCase();search.setAttribute('aria-label','Filter '+pretty[kind]);const searchwrap=put(h('label','ops-field'),search);container.append(searchwrap,list);
 const draw=()=>{const q=search.value.trim().toLowerCase();const filtered=arr.filter(r=>!q||(r.title+' '+JSON.stringify(r.content)).toLowerCase().includes(q));list.replaceChildren();
 if(!filtered.length)list.append(text(arr.length?'No matching records.':'No '+pretty[kind].toLowerCase()+' yet.'));
 for(const r of filtered){const node=renderRecord(r,options.extra);const actions=h('div','ops-row');
  if(isMutable(r)&&!options.noEdit)actions.append(button('Edit',()=>{editor.replaceChildren(recordForm(kind,{},r));editor.scrollIntoView({block:'start',behavior:'smooth'})}));
  if(isMutable(r)&&!['incident','client','timeline','message','briefing'].includes(kind)&&!options.noEdit)actions.append(button('Delete',async()=>{if(!confirm('Delete this record?'))return;const k=token;try{const {data,error}=await session.client.from('metlabs_ops_records').delete().eq('id',r.id).eq('updated_at',r.updated_at).select('id').maybeSingle();if(error||!data?.id)throw error||Error('Record changed or unavailable');if(active(k))reload()}catch(e){if(active(k))status(errorText(e),'error')}}));
  if(actions.children.length)node.append(actions);list.append(node);
 }if(arr.length===200)list.append(text('Showing the latest 200 records.'))};
 search.addEventListener('input',draw);draw();return list;
}
function crud(kind,host,options={}){
 const s=section(pretty[kind]);s.dataset.section=kind;const cols=h('div','ops-columns'),ed=h('div'),ls=card('Records');if(canCreate(kind))ed.append(recordForm(kind,options.initial||{}));else ed.append(put(card('Read only'),text('A lead forecaster or administrator can create these records.')));
 recordList(kind,ls,ed,options);cols.append(ed,ls);s.append(cols);host.append(s);return s;
}
function download(name,body,type='text/plain'){const url=URL.createObjectURL(new Blob([body],{type})),a=h('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function briefingText(r){const c=r.content;return ['MET LABS | Weather decision support',r.title,'Client: '+clientName(c.client_id),'Valid: '+c.valid,'Confidence: '+c.confidence,'HAZARDS & TIMING\n'+c.hazards,'EXPECTED IMPACTS\n'+c.impacts,'PLANNING CONSIDERATIONS\n'+c.actions,'SOURCES\n'+c.sources,'Status: '+(c.approval==='approved'?'Approved':'Draft — not for distribution'),'MetLabs editorial briefing; follow official NWS warnings and local emergency guidance.'].join('\n\n')}
async function clientAlerts(r,node){
 const c=r.content;if(c.latitude===''||c.longitude===''||c.latitude==null||c.longitude==null){status('Add a valid client latitude and longitude first.','error');return}
 const k=token;const out=h('div','ops-list');node.append(out);out.textContent='Checking NWS alerts for this point…';
 try{const data=await getJSON('https://api.weather.gov/alerts/active?'+new URLSearchParams({point:c.latitude+','+c.longitude}));if(!active(k))return;out.replaceChildren(text('NWS point lookup · '+stamp(new Date())));for(const f of data.features||[]){const p=f.properties||{};out.append(put(h('div','ops-record'),h('h3','',p.event||'Alert'),text(p.areaDesc||''),text('Expires '+stamp(p.expires))))}if(!data.features?.length)out.append(text('No active alerts returned for this point. This is not an all-clear.'))}catch(e){if(active(k))out.textContent='NWS request unavailable: '+errorText(e)}
}
function renderEMA(host){
 crud('client',host,{extra:(n,r)=>n.append(button('Check NWS alerts at point',()=>clientAlerts(r,n)))});
 crud('threshold',host);
 crud('briefing',host,{extra:(n,r)=>{
 const c=r.content,actions=h('div','ops-row');
 actions.append(button('Download briefing',()=>download('metlabs-briefing.txt',briefingText(r))));
 if(isLead()&&c.approval!=='approved')actions.append(button('Approve briefing',async()=>{const k=token;try{const {data,error}=await session.client.from('metlabs_ops_records').update({content:{...c,approval:'approved'}}).eq('id',r.id).eq('updated_at',r.updated_at).select('id').maybeSingle();if(error||!data?.id)throw error||Error('Briefing changed');if(active(k))reload()}catch(e){if(active(k))status(errorText(e),'error')}},true));
 if(c.approval==='approved')actions.append(button('Open email draft',()=>{const client=records.client.find(x=>x.id===c.client_id);const address=client?.content?.email||'';const safe=/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(address)?address:'';location.href='mailto:'+encodeURIComponent(safe)+'?subject='+encodeURIComponent(r.title)+'&body='+encodeURIComponent(briefingText(r))}));n.append(actions);
 }});
}
function renderIncidents(host){
 crud('incident',host,{initial:prefill||{},extra:(n,r)=>n.append(button('Add timeline entry',()=>{const t=document.querySelector('#ops-timeline-editor');if(t){t.replaceChildren(recordForm('timeline',{incident_id:r.id,event_time:new Date().toISOString()}));t.scrollIntoView({block:'start',behavior:'smooth'})}}))});
 const sectionNode=crud('timeline',host,{noEdit:true,initial:{event_time:new Date().toISOString()}});sectionNode.querySelector('.ops-columns').firstElementChild.id='ops-timeline-editor';
}
async function getJSON(url){const response=await fetch(url,{signal:AbortSignal.timeout(15000),headers:{Accept:'application/json'}});if(!response.ok)throw Error('HTTP '+response.status);const j=await response.json();if(j.error)throw Error(j.reason||'Provider returned an error');return j}
function renderSevere(host){
 const grid=h('div','ops-grid');const feed=card('NWS active alert feed'),row=h('div','ops-row');const [stateBox,state]=formField(sel('state','State / territory',opts(stateCodes)),'NC');const [typeBox,type]=formField(sel('filter','Filter',opts(['All alerts','Warnings','Watches'])),'All alerts');const results=h('div','ops-list'),load=button('Load alerts',async()=>{const k=token;load.disabled=true;results.replaceChildren(text('Loading official alerts…'));try{const j=await getJSON('https://api.weather.gov/alerts/active?'+new URLSearchParams({area:state.value}));if(!active(k))return;const entries=(j.features||[]).filter(f=>type.value==='All alerts'||String(f.properties?.event).toLowerCase().includes(type.value==='Warnings'?'warning':'watch'));results.replaceChildren(text('Retrieved '+stamp(new Date())+' · '+entries.length+' matching official alerts'));
 for(const f of entries){const p=f.properties||{},r=put(h('article','ops-record'),h('h3','',p.event||'NWS alert'),text(p.areaDesc||''),text('Issued '+stamp(p.sent)+' / expires '+stamp(p.expires)));const det=h('details');det.append(h('summary','','Official bulletin'),h('p','ops-record-body',p.description||p.headline||''));r.append(det,button('Open incident from alert',()=>{prefill={title:p.event+' — '+state.value,hazard:'Other',severity:'Elevated',status:'Monitoring',region:p.areaDesc||state.value,start:p.onset||p.effective||new Date().toISOString(),source:String(p.id||f.id||'NWS').slice(0,180),summary:String(p.headline||p.description||'Official NWS alert').slice(0,4000)};session.selectTab('incidents')}));results.append(r)}
 if(!entries.length)results.append(text('No matching alerts returned. Check official NWS products and local guidance.'));}catch(e){if(active(k))results.replaceChildren(text('NWS alert feed unavailable: '+errorText(e)))}finally{load.disabled=false}},true);row.append(stateBox,typeBox,load);feed.append(row,results,text('Source: National Weather Service API. Data may be delayed or unavailable; this is not an official issuing system.'));
 const ops=card('Active incident board');const rows=(records.incident||[]).filter(r=>r.content.status!=='Closed');ops.append(text(rows.length+' open or monitoring incidents'));for(const r of rows.slice(0,12))ops.append(put(h('div','ops-record'),h('h3','',r.title),text(r.content.status+' · '+r.content.region)));ops.append(button('Open incident operations',()=>session.selectTab('incidents')),put(h('div','ops-links'),link('SPC outlooks','https://www.spc.noaa.gov/products/outlook/'),link('NWS active alerts','https://www.weather.gov/'),link('National radar','https://radar.weather.gov/')));grid.append(feed,ops);host.append(grid);
}
function renderComms(host){
 crud('message',host,{noEdit:true});crud('announcement',host);crud('handoff',host);host.prepend(text('Employee-only shared channels. Use Refresh to retrieve new messages and handoffs; this is not an external or emergency messaging service.'));
 // Poll only on this screen, without replacing unsaved forms; a visible
 // message offers a deliberate refresh once new records are detected.
 poll=setInterval(async()=>{const k=token;try{const latest=await queryRecords('message');if(active(k)&&latest[0]?.id!==records.message?.[0]?.id)status('New team messages available. Use Refresh to read them.')}catch(_){}},30000);
}
function renderShifts(host,k){return window.MetLabsWeek(host,{client:session.client,directory,editable:isLead(),active:()=>active(k)})}
function renderVerification(host){
 const groups={};for(const r of records.verification||[]){const c=r.content;if(c.forecast===''||c.observed===''||!Number.isFinite(Number(c.forecast))||!Number.isFinite(Number(c.observed)))continue;const key=c.metric==='Other'?c.units:c.metric;const e=Number(c.forecast)-Number(c.observed);(groups[key]??=[]).push(e)}
 const c=card('Verification statistics');const t=h('table','ops-table'),th=h('thead'),tr=h('tr');for(const x of ['Quantity','N','Mean error (bias)','MAE','RMSE'])tr.append(h('th','',x));th.append(tr);t.append(th);const body=h('tbody');for(const [name,errors] of Object.entries(groups)){const n=errors.length,v=h('tr');for(const x of [name,n,(errors.reduce((s,x)=>s+x,0)/n).toFixed(2),(errors.reduce((s,x)=>s+Math.abs(x),0)/n).toFixed(2),Math.sqrt(errors.reduce((s,x)=>s+x*x,0)/n).toFixed(2)])v.append(h('td','',x));body.append(v)}t.append(body);c.append(put(h('div','ops-scroll'),t),text('Forecast minus observed; quantities grouped by matching units. Only manually entered valid-time matched records are included.'));if(!body.children.length)c.append(text('Add verification records to calculate statistics.'));host.append(c);crud('verification',host,{extra:(n,r)=>{const a=Number(r.content.forecast),b=Number(r.content.observed);if(Number.isFinite(a)&&Number.isFinite(b))n.append(h('span','ops-tag','Error: '+(a-b).toFixed(2))) }});
}
function renderModels(host){
 const sources=card('Official model products');sources.append(put(h('div','ops-links'),link('NOAA model analyses (GFS / HRRR / RRFS)','https://mag.ncep.noaa.gov/'),link('NOAA NOMADS data','https://nomads.ncep.noaa.gov/'),link('NAM model reference / legacy','https://emc.ncep.noaa.gov/emc/pages/numerical_forecast_systems/nam.php'),link('SPC mesoanalysis','https://www.spc.noaa.gov/exper/mesoanalysis/')),text('NAM legacy resources may not have current runs. Consult provider availability. Point guidance below uses the Open-Meteo NOAA GFS/RRFS blended endpoint, not a raw individual HRRR or NAM run.'));host.append(sources);
 const point=card('Point model guidance'),form=h('form','ops-fields'),latField=formField(field('lat','Latitude','number',[],true),'35.23'),lonField=formField(field('lon','Longitude','number',[],true),'-80.84'),grid=h('div','ops-grid');grid.append(latField[0],lonField[0]);form.append(grid);const controls=h('div','ops-row'),load=h('button','action','Load point guidance');load.type='submit';const result=h('div','ops-list');controls.append(load,button('Open point sounding',()=>{if(!form.reportValidity())return;const lat=Number(latField[1].value),lon=Number(lonField[1].value);if(Math.abs(lat)>90||Math.abs(lon)>180){status('Invalid coordinates.','error');return}const f=h('iframe','ops-sounding');f.title='MetLabs model sounding';f.src='thermodynamics-fixed%20(1).html?'+new URLSearchParams({lat,lon});result.replaceChildren(f)}));form.append(controls);point.append(form,result,text('Point guidance is provided by Open-Meteo for non-commercial evaluation. Confirm provider terms before commercial use. Missing variables are displayed as —.'));host.append(point);
 form.addEventListener('submit',async e=>{e.preventDefault();const lat=+latField[1].value,lon=+lonField[1].value;if(Math.abs(lat)>90||Math.abs(lon)>180){status('Invalid coordinates.','error');return}const k=token;load.disabled=true;result.replaceChildren(text('Retrieving guidance…'));try{
 const variables=['temperature_2m','dew_point_2m','wind_gusts_10m','precipitation','snowfall','cape','convective_inhibition','lifted_index'];const q=new URLSearchParams({latitude:lat,longitude:lon,hourly:variables.join(','),temperature_unit:'fahrenheit',wind_speed_unit:'mph',precipitation_unit:'inch',forecast_hours:'24',timezone:'GMT'});const j=await getJSON('https://api.open-meteo.com/v1/gfs?'+q);if(!active(k))return;const t=h('table','ops-table'),head=h('tr');head.append(h('th','','Valid UTC'));const labels=['Temp','Dew point','Gust','Precip','Snow','CAPE','CIN','LI'];variables.forEach((v,i)=>head.append(h('th','',labels[i]+' '+(j.hourly_units?.[v]||''))));t.append(put(h('thead'),head));const body=h('tbody');for(let i=0;i<(j.hourly?.time?.length||0);i++){const row=h('tr');row.append(h('td','',j.hourly.time[i].replace('T',' ')));for(const v of variables){const val=j.hourly[v]?.[i];row.append(h('td','',val==null?'—':Number.isFinite(val)?val.toFixed(1):String(val)))}body.append(row)}t.append(body);result.replaceChildren(text('GFS/RRFS blended point guidance · retrieved '+stamp(new Date())),put(h('div','ops-scroll'),t));if(!body.children.length)result.append(text('No hourly values supplied.'));
 }catch(err){if(active(k))result.replaceChildren(text('Model guidance unavailable: '+errorText(err)))}finally{load.disabled=false}});
}
function renderGraphics(host){
 const box=card('Graphic composer'),layout=h('div','ops-columns'),left=h('div','ops-fields'),right=h('div','ops-fields');
 const defs=[sel('style','Template',opts(['Severe weather outlook','Snowfall briefing','General weather briefing','Emergency management briefing'])),field('title','Headline','text',[],true,'MetLabs weather outlook',100),field('region','Forecast region','text',[],true,'Area / jurisdiction',100),field('valid','Valid period','text',[],true,'Date and time',100),field('headline','Main impact / amount','text',[],true,'e.g. 2–4 inches',100),field('body','Forecast details','textarea',[],true,'Timing, expected impacts, uncertainty',650),field('source','Author / data source','text',[],true,'MetLabs · source and issue time',160)];
 const inputs={};for(const f of defs){const [wrapper,input]=formField(f,f.key==='style'?'General weather briefing':'');left.append(wrapper);inputs[f.key]=input}
 const imageInput=h('input');imageInput.type='file';imageInput.accept='image/png,image/jpeg,image/webp';left.append(put(h('label','ops-field'),h('span','','Optional map / radar image (local file)'),imageInput));const canvas=h('canvas','ops-canvas');canvas.width=1600;canvas.height=900;canvas.setAttribute('aria-label','MetLabs weather graphic preview');right.append(canvas,text('Use Alert Studio to draw county-based alert graphics, or add a finished map as the background. This composer does not generate meteorological contour data.'));const ctx=canvas.getContext('2d');let picture=null,pictureURL=null;cleanup=()=>{if(pictureURL)URL.revokeObjectURL(pictureURL);pictureURL=null;picture=null};const logo=new Image();logo.src='Met%20Labs%20Storm%20Cloud%20Logo.webp';
 function values(){return Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value.trim()]))}
 function wrap(str,x,y,maxWidth,step,maxLines){let lines=[];for(const paragraph of String(str).split('\n')){let line='';for(const word of paragraph.split(/\s+/)){if(!word)continue;const next=line?line+' '+word:word;if(ctx.measureText(next).width>maxWidth&&line){lines.push(line);line=word}else line=next}lines.push(line)}const overflow=lines.length>maxLines;lines=lines.slice(0,maxLines);if(overflow)lines[lines.length-1]+='…';lines.forEach((l,i)=>ctx.fillText(l,x,y+step*i,maxWidth));return lines.length}
 function draw(){const v=values(),accent=v.style.includes('Snowfall')?'#77d9ff':v.style.includes('Severe')?'#ffbe61':'#72c9fd';ctx.fillStyle='#07172d';ctx.fillRect(0,0,1600,900);ctx.fillStyle='#0e2b48';ctx.fillRect(0,0,1600,125);if(logo.complete&&logo.naturalWidth)ctx.drawImage(logo,42,20,88,88);ctx.fillStyle='#fff';ctx.font='bold 38px Arial';ctx.fillText('MET LABS',145,62);ctx.font='20px Arial';ctx.fillStyle='#a9c5dd';ctx.fillText('FORECASTING & ANALYTICS',145,93);ctx.textAlign='right';ctx.fillText(v.style.toUpperCase(),1540,74,600);ctx.textAlign='left';
 const has=picture&&picture.complete&&picture.naturalWidth;
 if(has){const bx=800,by=151,bw=755,bh=585;ctx.fillStyle='#041322';ctx.fillRect(bx,by,bw,bh);const scale=Math.min(bw/picture.naturalWidth,bh/picture.naturalHeight);ctx.drawImage(picture,bx+(bw-picture.naturalWidth*scale)/2,by+(bh-picture.naturalHeight*scale)/2,picture.naturalWidth*scale,picture.naturalHeight*scale)}
 const w=has?700:1450;ctx.fillStyle=accent;ctx.font='bold 26px Arial';wrap(v.region||'FORECAST REGION',55,185,w,31,2);ctx.fillStyle='#f9fcff';ctx.font='bold 62px Arial';const headLines=wrap(v.title||'Forecast headline',55,260,w,68,2);let y=260+headLines*68;ctx.fillStyle=accent;ctx.font='bold 48px Arial';const impactLines=wrap(v.headline||'Main impact',55,y,w,55,2);y+=impactLines*55+13;ctx.font='24px Arial';ctx.fillStyle='#b6cde4';const validLines=wrap(v.valid||'Valid period',55,y,w,29,2);y+=validLines*29+28;ctx.fillStyle='#e3edf8';ctx.font='32px Arial';wrap(v.body||'Add timing, impacts and uncertainty.',55,y,w,41,Math.max(1,Math.floor((760-y)/41)));
 ctx.fillStyle='#0e2b48';ctx.fillRect(0,780,1600,120);ctx.fillStyle='#e3edf8';ctx.font='24px Arial';wrap(v.source||'Add data source and issue time',55,824,1490,30,1);ctx.fillStyle='#a7c1d9';ctx.font='20px Arial';ctx.fillText('MetLabs editorial guidance · Follow official NWS warnings and local emergency guidance.',55,866,1490)}
 logo.onload=draw;for(const input of Object.values(inputs))input.addEventListener('input',draw);imageInput.addEventListener('change',()=>{if(pictureURL)URL.revokeObjectURL(pictureURL);const file=imageInput.files?.[0];if(!file){picture=null;draw();return}if(file.size>15*1024*1024){status('Choose an image up to 15 MB.','error');return}pictureURL=URL.createObjectURL(file);picture=new Image();picture.onload=draw;picture.onerror=()=>status('Image could not be opened.','error');picture.src=pictureURL});
 const actions=h('div','ops-row');let selected=null;actions.append(button('Export PNG',()=>{const v=values();if(!v.title||!v.region||!v.valid||!v.headline||!v.source||!v.body){status('Complete all graphic text and source fields first.','error');return}draw();canvas.toBlob(blob=>{if(!blob)return;const a=h('a'),u=URL.createObjectURL(blob);a.href=u;a.download='metlabs-weather-graphic.png';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)},'image/png')},true));
 actions.append(button('Save text template',async()=>{const v=values(),k=token;if(!v.title){status('Enter a graphic headline first.','error');return}try{const q=session.client.from('metlabs_ops_records');const rec=selected?await q.update({title:v.title,content:v}).eq('id',selected.id).eq('updated_at',selected.updated_at).select('id').maybeSingle():await q.insert({kind:'graphic',title:v.title,content:v}).select('id').single();if(rec.error||!rec.data?.id)throw rec.error||Error('Template changed');if(active(k)){status('Template saved. Local images are not uploaded.','success');records.graphic=await queryRecords('graphic');if(active(k)){selected=records.graphic.find(r=>r.id===rec.data.id)||null;drawTemplates()}}}catch(e){if(active(k))status(errorText(e),'error')}}));
 actions.append(button('Open Alert Studio',()=>session.selectTab('alert')));left.append(actions);layout.append(left,right);box.append(layout);host.append(box);
 const saved=card('Saved templates'),list=h('div','ops-list');saved.append(list);host.append(saved);
 function drawTemplates(){list.replaceChildren();if(!records.graphic?.length)list.append(text('No templates yet.'));for(const r of records.graphic||[]){list.append(put(h('div','ops-record'),h('h3','',r.title),text(r.owner_name+' · '+stamp(r.updated_at)),button('Open template',()=>{selected=isMutable(r)?r:null;for(const [key,input] of Object.entries(inputs))input.value=r.content[key]||'';draw()})))}}
 drawTemplates();draw();
}
async function renderReviews(host,k){
 const c=card('Review queue'),list=h('div','ops-list');c.append(text(isLead()?'Review other forecasters’ submissions. You cannot approve your own discussion.':'Your submissions appear here. A different lead or administrator must approve them.'),list);host.append(c);
 try{const {data,error}=await session.client.from('metlabs_forecast_reviews').select('id,submitter_id,submitter_name,discussion_id,is_edit,content,status,submitted_at,reviewed_at,reviewer_name,feedback,published_id').order('submitted_at',{ascending:false}).limit(200);if(error)throw error;if(!active(k))return;if(!data?.length){list.append(text('No forecast submissions yet.'));return}
 for(const r of data){const p=r.content||{},n=put(h('article','ops-record'),put(h('div','ops-row'),h('h3','',p.title||'Untitled'),h('span','ops-tag '+(r.status==='approved'?'good':r.status==='pending'?'warn':'bad'),r.status)),text(r.submitter_name+' · '+stamp(r.submitted_at)+' · '+(r.is_edit?'Revision':'New discussion')),text('Issue '+(p.issuance_version||'—')+' · '+(p.region_tags||[]).join(', ')+' · '+(p.valid_period||'')),h('p','ops-record-body',p.synopsis||''));const det=h('details');det.append(h('summary','','Read complete forecast'),h('p','ops-record-body',p.body||''));n.append(det);
  if(r.feedback)n.append(text('Reviewer feedback: '+r.feedback));if(r.reviewed_at)n.append(text((r.reviewer_name||'Employee')+' · '+stamp(r.reviewed_at)));
  if(r.status==='pending'){
   const actions=h('div','ops-row');const feedback=h('textarea');feedback.maxLength=3000;feedback.placeholder='Review feedback (required when returning)';feedback.setAttribute('aria-label','Review feedback');
   async function resolve(decision){if(decision==='approved'&&!confirm('Approve and publish this forecast to the public MetLabs website?'))return;if(decision==='withdrawn'&&!confirm('Withdraw this review?'))return;if(decision==='returned'&&!feedback.value.trim()){status('Enter review feedback first.','error');return}const snap=token;try{const {error}=await session.client.rpc('metlabs_resolve_forecast_review',{p_review_id:r.id,p_decision:decision,p_feedback:feedback.value.trim()});if(error)throw error;if(active(snap)){status(decision==='approved'?'Forecast approved and published.':'Review updated.','success');session.refreshForecasts();reload()}}catch(e){if(active(snap))status(errorText(e),'error')}}
   if(isAdmin() || (isLead() && r.submitter_id !== session.user.id)){n.append(put(h('label','ops-field'),h('span','','Reviewer feedback'),feedback));actions.append(button('Approve & publish',()=>resolve('approved'),true),button('Return for revision',()=>resolve('returned')))}
   if(r.submitter_id===session.user.id)actions.append(button('Withdraw',()=>resolve('withdrawn')));
   if(actions.children.length)n.append(actions);
  }
  if(['returned','withdrawn'].includes(r.status)&&r.submitter_id===session.user.id)n.append(button('Revise in forecast editor',()=>session.openReview(r)));
  list.append(n);
 }
 }catch(e){if(active(k))list.append(text('Review queue unavailable: '+errorText(e)))}
}
function renderStaff(host){
 const table=card('Employee directory'),list=h('div','ops-list');table.append(text('Employee role is separate from the public forecaster title. Existing editors default to Forecaster.'),list);
 let formHost=h('div');
 function makeForm(r=null){const b=card(r?'Edit employee access':'Authorize existing Auth account'),f=h('form','ops-fields'),spec=[field('uid','Supabase user UID','text',[],true,'UUID from Authentication > Users',36),field('name','Public display name','text',[],true,'',100),field('position','Forecaster position','text',[],true,'',80),field('specialties','Specialties (comma separated)','text',[],false,'Severe Weather, Winter Weather',360),sel('role','Operations role',[['forecaster','Forecaster'],['lead','Lead forecaster'],['admin','Administrator']])];const v={uid:r?.user_id||'',name:r?.display_name||'',position:r?.forecast_position||'',specialties:(r?.specialties||[]).join(', '),role:r?.role||'forecaster'},inputs={};for(const field of spec){const [w,i]=formField(field,v[field.key]);if(r&&field.key==='uid')i.readOnly=true;inputs[field.key]=i;f.append(w)}const save=h('button','action','Save access');save.type='submit';f.append(save,text('Create the person’s Auth account in Supabase first. Do not submit or share passwords here.'));b.append(f);
 f.addEventListener('submit',async e=>{e.preventDefault();const k=token;save.disabled=true;try{const uid=inputs.uid.value.trim();if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uid))throw Error('Use the exact Auth user UUID.');const specialties=inputs.specialties.value.split(',').map(s=>s.trim()).filter(Boolean);if(specialties.length>6)throw Error('Use at most six specialty tags.');const {error}=await session.client.rpc('metlabs_ops_manage_staff',{p_user_id:uid,p_name:inputs.name.value.trim(),p_position:inputs.position.value.trim(),p_specialties:specialties,p_role:inputs.role.value,p_action:'save'});if(error)throw error;if(active(k))reload()}catch(err){if(active(k))status(errorText(err),'error')}finally{save.disabled=false}});formHost.replaceChildren(b)}
 for(const r of directory){const n=put(h('article','ops-record'),h('h3','',r.display_name||'Unnamed employee'),text(r.forecast_position||'No public position assigned'),h('span','ops-tag',r.role),text((r.specialties||[]).join(' · ')));if(isAdmin()){const a=h('div','ops-row');a.append(button('Edit access',()=>makeForm(r)));if(r.user_id!==session.user.id)a.append(button('Revoke employee access',async()=>{if(!confirm('Remove this person’s employee access? Their Auth account will remain.'))return;const k=token;try{const {error}=await session.client.rpc('metlabs_ops_manage_staff',{p_user_id:r.user_id,p_name:null,p_position:null,p_specialties:null,p_role:null,p_action:'revoke'});if(error)throw error;if(active(k))reload()}catch(e){if(active(k))status(errorText(e),'error')}}));n.append(a)}list.append(n)}
 if(!directory.length)list.append(text('No employees returned.'));
 if(isAdmin()){makeForm();host.append(put(h('div','ops-columns'),formHost,table))}else host.append(table,text('Only operations administrators can change access and roles.'));
}
const renderers={severe:renderSevere,ema:renderEMA,incidents:renderIncidents,models:renderModels,comms:renderComms,shifts:renderShifts,reviews:renderReviews,graphics:renderGraphics,verify:renderVerification,staff:renderStaff};
function deactivate(){token++;clearInterval(poll);poll=null;if(cleanup){cleanup();cleanup=null}tab=null;$('ops-content')?.replaceChildren();status('');}
async function activate(name,section){
 if(!session||!KEYS.includes(name))return;clearInterval(poll);poll=null;if(cleanup){cleanup();cleanup=null}const k=++token;tab=name;
 const root=$('ops-content');root.replaceChildren();const heading=h('div','portal-heading');heading.append(h('p','eyebrow','Operations center'),h('h1','',TABS[name][0]),text(TABS[name][1]));root.append(put(h('div','ops-toolbar'),heading,button('Refresh',reload)));const content=h('div','ops-list');root.append(content);status('Loading employee workspace…');
 try{if(!await loadData(k)||!active(k))return;status('');const fn=renderers[name];await fn(content,k);if(active(k)&&section)content.querySelector('[data-section="'+section+'"]')?.scrollIntoView({block:'start'});if(name==='incidents')prefill=null;}
 catch(e){if(active(k)){status('Operations database unavailable: '+errorText(e)+' Run operations-center.sql in Supabase and reload.','error');content.append(text('The employee-only records are unavailable. Existing radar, Alert Studio and public forecasts are unchanged.'))}}
}
function start(context){session=context;role=null;records={};directory=[];prefill=null;deactivate()}
function reset(){deactivate();session=null;role=null;records={};directory=[];prefill=null}
window.MetLabsOps={tabs:KEYS,start,activate,deactivate,reset};
})();
