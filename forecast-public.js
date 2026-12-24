(() => {
'use strict';
const el=id=>document.getElementById(id),config=window.METLABS_SUPABASE||{};
const filterContainer=el('region-filters'),discussionList=el('discussion-list'),emptyState=el('empty-state'),deskError=el('desk-error'),countLabel=el('discussion-count'),retryButton=el('retry-button');
let client,listVersion=0,posts=[],listLoaded=false,selectedRegion=null;
const baseColumns='id, title, region, valid_period, confidence, synopsis, body, created_at, updated_at';
const authorColumns=', author_display_name, author_position, author_specialties';
const editorColumns='user_id, display_name, forecast_position, specialties';
const metadataColumns=baseColumns+', issuance_version, region_tags, valid_start, valid_end';
const columns=metadataColumns+authorColumns;
function profileFromPost(post){return post?{display_name:post.author_display_name,forecast_position:post.author_position,specialties:post.author_specialties}:null;}
function profileComplete(profile){return Boolean(String(profile?.display_name||'').trim()&&String(profile?.forecast_position||'').trim());}
function renderByline(parent,profile,showName=true){
 parent.replaceChildren();
 const name=String(profile?.display_name||'').trim(),position=String(profile?.forecast_position||'').trim();
 const specialties=Array.isArray(profile?.specialties)?[...new Set(profile.specialties.filter(v=>typeof v==='string').map(v=>v.trim()).filter(Boolean))]:[];
 if(showName)make(parent,'span','byline-name',name||'MET LABS Forecast Desk');
 if(position)make(parent,'span','forecaster-tag position',position);
 for(const specialty of specialties)make(parent,'span','forecaster-tag specialty',specialty);
}
function status(id,message,kind=''){const target=el(id);target.textContent=message;target.dataset.kind=kind;}
function make(parent,tag,className,value=''){const node=document.createElement(tag);if(className)node.className=className;node.textContent=value;parent.append(node);return node;}
function getPublicKey(){
 const key=String(config.publishableKey||'').trim();
 if(key.startsWith('sb_publishable_')&&key.length>'sb_publishable_'.length)return key;
 try{const payload=key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');if(key.split('.').length===3&&JSON.parse(atob(payload)).role==='anon')return key;}catch(_){}
 return null;
}
function getProjectUrl(){try{const u=new URL(String(config.url||'').trim());if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||/YOUR_PROJECT_REF/i.test(u.hostname))return null;return u.origin;}catch(_){return null;}}
function issueDate(value){const d=new Date(value);return !value||Number.isNaN(d.getTime())?'Time not specified':d.toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'})+' UTC';}
function dateValue(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return '';
 const d=new Date(value+'T00:00:00Z');
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value?value:'';
}
function dateLabel(value,opts){return new Intl.DateTimeFormat('en-US',{...opts,timeZone:'UTC'}).format(new Date(value+'T00:00:00Z'));}
function formatPeriod(start,end){
 start=dateValue(start);end=dateValue(end);if(!start||!end||end<start)return '';
 if(start===end)return dateLabel(start,{month:'short',day:'numeric',year:'numeric'});
 if(start.slice(0,7)===end.slice(0,7))return dateLabel(start,{month:'short',day:'numeric'})+'–'+Number(end.slice(8))+', '+start.slice(0,4);
 if(start.slice(0,4)===end.slice(0,4))return dateLabel(start,{month:'short',day:'numeric'})+' – '+dateLabel(end,{month:'short',day:'numeric',year:'numeric'});
 return dateLabel(start,{month:'short',day:'numeric',year:'numeric'})+' – '+dateLabel(end,{month:'short',day:'numeric',year:'numeric'});
}
function cleanTags(values){
 const out=[],seen=new Set();
 for(const v of Array.isArray(values)?values:[]){
  if(typeof v!=='string')continue;
  const t=v.trim().replace(/\s+/g,' ');const k=t.toLowerCase();
  if(!t||t.length>80||seen.has(k))continue;
  out.push(t);seen.add(k);if(out.length===10)break;
 }
 return out;
}
function postTags(post){return cleanTags(Array.isArray(post.region_tags)&&post.region_tags.length?post.region_tags:String(post.region||'').split(/\s*\/\s*|;\s*/));}
function postHeading(post){
 const raw=String(post.title||'');
 const m=raw.match(/^(?:Weather\s+Discussion\s*[|—–:-]\s*)?Issue\s+(\d{1,4}\.\d{1,4})(?:\s*[|—–:-]\s*(.*))?$/i);
 return {issue:post.issuance_version||m?.[1]||'',title:m?.[2]?.trim()||raw};
}
function postPeriod(post){return formatPeriod(post.valid_start,post.valid_end)||post.valid_period||'Not specified';}

function render(){
 if(!listLoaded)return;
 const regionMap=new Map();for(const p of posts)for(const t of postTags(p))if(!regionMap.has(t.toLowerCase()))regionMap.set(t.toLowerCase(),t);
 const regions=[...regionMap.values()].sort((a,b)=>a.localeCompare(b));if(selectedRegion!==null&&!regionMap.has(selectedRegion))selectedRegion=null;
 filterContainer.replaceChildren(filterContainer.firstElementChild);
 for(const region of [null,...regions]){
  const code=region===null?null:region.toLowerCase();const b=make(filterContainer,'button','region-filter',region===null?'All regions':region);b.type='button';b.setAttribute('aria-pressed',String(code===selectedRegion));b.addEventListener('click',()=>{selectedRegion=code;render();});
 }
 const visible=selectedRegion===null?posts:posts.filter(p=>postTags(p).some(t=>t.toLowerCase()===selectedRegion));
 countLabel.textContent=visible.length+(visible.length===1?' discussion':' discussions')+(selectedRegion===null?'':' · '+regionMap.get(selectedRegion));
 filterContainer.hidden=posts.length===0;discussionList.replaceChildren();discussionList.hidden=visible.length===0;emptyState.hidden=visible.length>0;deskError.hidden=true;
 for(const item of visible){
  const article=make(discussionList,'article','discussion');
  const top=make(article,'div','discussion-top'),heading=make(top,'div');
  const h=postHeading(item),kicker=make(heading,'div','issue-line');
  make(kicker,'span','issue-kicker','Weather discussion');if(h.issue)make(kicker,'span','issue-badge','Issue '+h.issue);
  make(heading,'h3','',h.title);const tagWrap=make(heading,'div','post-tags');for(const t of postTags(item))make(tagWrap,'span','region-chip',t);
  renderByline(make(heading,'div','forecaster-byline'),profileFromPost(item));
  const conf=make(top,'span','confidence',item.confidence==='Not specified'?'Confidence not specified':item.confidence+' confidence');conf.dataset.level=item.confidence;
  const meta=make(article,'div','meta');
  function metaField(label,value){const s=make(meta,'span');make(s,'span','meta-key',label);make(s,'span','',value);}
  metaField('Issued',issueDate(item.created_at));metaField('Valid period',postPeriod(item));if(item.updated_at)metaField('Updated',issueDate(item.updated_at));
  const body=make(article,'div','discussion-body');
  const synopsis=make(body,'p','synopsis');make(synopsis,'strong','','Synopsis: ');synopsis.append(document.createTextNode(item.synopsis||''));
  make(body,'div','discussion-text',item.body||''); // user content is always rendered as text
 }
}
function unavailable(message){
 listLoaded=false;posts=[];discussionList.replaceChildren();discussionList.hidden=true;filterContainer.hidden=true;emptyState.hidden=true;
 countLabel.textContent='Discussions unavailable';status('desk-status',message,'error');deskError.hidden=false;
}
async function loadDiscussions(){
 if(!client)return false;
 const request=++listVersion;countLabel.textContent='Loading discussions…';retryButton.disabled=true;deskError.hidden=true;
 try{
  let result=await client.from('metlabs_forecast_discussions').select(columns).order('created_at',{ascending:false});
  // Older migrations may have only profile tags or only the modern header fields.
  if(result.error)result=await client.from('metlabs_forecast_discussions').select(metadataColumns).order('created_at',{ascending:false});
  if(result.error)result=await client.from('metlabs_forecast_discussions').select(baseColumns+authorColumns).order('created_at',{ascending:false});
  if(result.error)result=await client.from('metlabs_forecast_discussions').select(baseColumns).order('created_at',{ascending:false});
  if(result.error)result=await client.from('metlabs_forecast_discussions').select(baseColumns.replace(', updated_at','')).order('created_at',{ascending:false});
  if(result.error)throw result.error;if(request!==listVersion)return false;
  posts=result.data||[];listLoaded=true;
  render();return true;
 }catch(error){if(request!==listVersion)return false;unavailable('Could not load discussions. Please try again shortly.');console.warn('Forecast load failed:',error.code||error.message);return false;}
 finally{if(request===listVersion)retryButton.disabled=false;}
}

const projectUrl=getProjectUrl(),publicKey=getPublicKey();
if(!projectUrl||!publicKey||!window.supabase?.createClient){unavailable('Forecast service unavailable. Check the site configuration or reload.');return;}
try{client=window.supabase.createClient(projectUrl,publicKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});}catch(_){unavailable('Unable to connect to the forecast desk.');return;}
retryButton.addEventListener('click',loadDiscussions);loadDiscussions();
})();