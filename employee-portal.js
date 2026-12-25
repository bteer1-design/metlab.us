(() => {
'use strict';
const el=id=>document.getElementById(id);
const authCard=el('access-card'), toggle=el('staff-login-toggle'),accountBar=el('account-bar'),editor=el('editor');
const loginForm=el('login-form'),publishForm=el('publish-form'),loginButton=el('login-button'),publishButton=el('publish-button'),signoutButton=el('signout-button'),cancelEdit=el('cancel-edit'),saveDraftButton=el('save-draft'),newButton=el('new-discussion');
const filterContainer=el('region-filters'),discussionList=el('discussion-list'),emptyState=el('empty-state'),deskError=el('desk-error'),countLabel=el('discussion-count'),retryButton=el('retry-button');
const config=window.METLABS_SUPABASE||{};
const baseColumns='id, title, region, valid_period, confidence, synopsis, body, created_at, updated_at';
const authorColumns=', author_display_name, author_position, author_specialties';
const editorColumns='user_id, display_name, forecast_position, specialties';
const metadataColumns=baseColumns+', issuance_version, region_tags, valid_start, valid_end';
const columns=metadataColumns+authorColumns;
const draftColumns='id, discussion_id, content, created_at, updated_at';
const presetRegions=['National','Great Plains','Midwest','Southeast','Northeast','Southwest','Pacific Northwest','Mid-Atlantic','Rockies','Southern Plains','Northern Plains','New England'];
const confidenceOptions=['Low','Moderate','High','Mixed','Not specified'];
const versionPattern=/^\d{1,4}\.\d{1,4}$/;
const issueOptions=Array.from({length:40},(_,i)=>(1+Math.floor(i/10))+'.'+(i%10));
let client,activeUser=null,canPublish=false,version=0,listVersion=0,draftListVersion=0,posts=[],drafts=[],listLoaded=false,metadataReady=false,draftReady=false,selectedRegion=null,pendingSessionUser=null;
let editingId=null,editingBaseUpdated=null,activeDraftId=null,activeDraftUpdated=null,legacyPeriod='',tags=[],baseline='',busy=false;
let staffProfile=null,profileSchemaReady=false,editingProfile=null;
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
function updateAccountProfile(){
 const target=el('account-tags');renderByline(target,staffProfile,false);target.hidden=!canPublish||!target.children.length;
 if(activeUser)el('account-email').textContent=staffProfile?.display_name||activeUser.email||'MetLabs account';
}

function status(id,message,kind=''){const target=el(id);target.textContent=message;target.dataset.kind=kind;}
function make(parent,tag,className,value=''){const node=document.createElement(tag);if(className)node.className=className;node.textContent=value;parent.append(node);return node;}
function showLogin(open){el('employee-login').hidden=!open;authCard.hidden=false;}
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

const issueSelect=el('post-issue');
for(let major=1;major<=4;major++){
 const group=document.createElement('optgroup');group.label='Issue '+major+'.x';
 for(let minor=0;minor<=9;minor++){const value=major+'.'+minor;const opt=make(group,'option','',value);opt.value=value;}
 issueSelect.append(group);
}
const customOpt=make(issueSelect,'option','','Custom version…');customOpt.value='custom';
function getIssue(){return issueSelect.value==='custom'?el('post-issue-custom').value.trim():issueSelect.value;}
function setIssue(value){
 value=String(value||'');issueSelect.value=issueOptions.includes(value)?value:value?'custom':'';
 el('post-issue-custom').value=value&&!issueOptions.includes(value)?value:'';
 el('post-issue-custom').hidden=issueSelect.value!=='custom';
}
function capture(){
 return {title:el('post-title').value.trim(),issuance_version:getIssue(),region_tags:[...tags],valid_start:el('post-start').value,valid_end:el('post-end').value,legacy_period:legacyPeriod,confidence:el('post-confidence').value,synopsis:el('post-synopsis').value.trim(),body:el('post-body').value.trim()};
}
function fingerprint(){return JSON.stringify(capture())+'|'+el('region-input').value.trim();}
function hasUnsaved(){return fingerprint()!==baseline;}
function confirmReplace(){return !hasUnsaved()||window.confirm('You have unsaved changes. Discard those changes and continue?');}
function meaningful(data){return Boolean(data.title||data.issuance_version||data.region_tags.length||data.valid_start||data.valid_end||data.confidence||data.synopsis||data.body);}

function updatePreview(){
 const p=capture();
 el('preview-title').textContent=p.title||'Discussion title';
 el('preview-issue').hidden=!p.issuance_version;el('preview-issue').textContent='Issue '+p.issuance_version;
 const wrap=el('preview-tags');wrap.replaceChildren();for(const t of tags)make(wrap,'span','region-chip',t);
 el('preview-period').textContent='Valid: '+(formatPeriod(p.valid_start,p.valid_end)||(!p.valid_start&&!p.valid_end&&legacyPeriod)||'Select a date range');
 const confidence=el('preview-confidence');confidence.hidden=!p.confidence;confidence.dataset.level=p.confidence;confidence.textContent=p.confidence==='Not specified'?'Confidence not specified':p.confidence+' confidence';
 renderByline(el('preview-author'),editingId?editingProfile:staffProfile);
 el('preview-author-hint').textContent=editingId?'Original forecaster attribution is preserved.':profileComplete(staffProfile)?'Your assigned forecaster tags will be stamped when you publish.':'Ask an administrator to assign your public name and position before submitting.';

}
function renderTags(){
 const tray=el('selected-tags');tray.replaceChildren();
 for(const [index,t] of tags.entries()){
  const b=make(tray,'button','region-chip',t+' ');b.append(window.metlabsIcon('x'));b.type='button';b.disabled=busy;b.setAttribute('aria-label','Remove '+t);
  b.addEventListener('click',()=>{if(busy)return;tags.splice(index,1);renderTags();updatePreview();});
 }
 const suggestions=el('suggested-tags');suggestions.replaceChildren();
 for(const t of presetRegions){
  const b=make(suggestions,'button','tag-suggestion',t);b.type='button';b.disabled=busy;
  const exists=tags.some(x=>x.toLowerCase()===t.toLowerCase());b.setAttribute('aria-pressed',String(exists));
  b.addEventListener('click',()=>{if(busy)return;if(exists){tags=tags.filter(x=>x.toLowerCase()!==t.toLowerCase());renderTags();updatePreview();}else addTag(t);});
 }
}
function addTag(value){
 const t=String(value||'').trim().replace(/\s+/g,' ');
 if(!t)return false;
 if(t.length>80||tags.length>=10){status('publish-status','Use at most 10 region tags, each up to 80 characters.','error');return false;}
 if(tags.some(x=>x.toLowerCase()===t.toLowerCase())){el('region-input').value='';status('publish-status','That region is already selected.');return true;}
 tags.push(t);el('region-input').value='';renderTags();updatePreview();status('publish-status','');return true;
}
el('add-tag').addEventListener('click',()=>{if(!busy)addTag(el('region-input').value);});
el('region-input').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();if(!busy)addTag(el('region-input').value);}});
issueSelect.addEventListener('change',()=>{el('post-issue-custom').hidden=issueSelect.value!=='custom';if(issueSelect.value==='custom')el('post-issue-custom').focus();else el('post-issue-custom').value='';updatePreview();});
function dateChanged(){
 const start=el('post-start').value,end=el('post-end').value;
 el('post-end').min=start||'';
 const text=legacyPeriod?'Previous valid period: '+legacyPeriod+'. Leave both blank to keep it, or choose a new range.':'Choose the first and last calendar dates, inclusive.';
 el('date-hint').textContent=start&&end&&end<start?'End date must be on or after the start date.':text;
 updatePreview();
}
el('post-start').addEventListener('change',dateChanged);el('post-end').addEventListener('change',dateChanged);
publishForm.addEventListener('input',updatePreview);

function updateMode(){
 el('editor-mode').textContent=editingId?(activeDraftId?'Editing published discussion · saved draft':'Editing published discussion'):(activeDraftId?'Saved draft':'New discussion');
 publishButton.textContent=editingId?'Submit revision for review':'Submit for review';
 saveDraftButton.textContent=activeDraftId?'Update draft':'Save draft';
 cancelEdit.hidden=!editingId&&!activeDraftId;
}
function updateControls(){
 for(const node of publishForm.querySelectorAll('input, select, textarea, button'))node.disabled=busy;
 publishButton.disabled=busy||!canPublish||!metadataReady||!draftReady||!profileSchemaReady||(!editingId&&!profileComplete(staffProfile));
 el('refresh-drafts').disabled=busy||!canPublish;signoutButton.disabled=busy;
 const profileNotice=el('profile-notice');
 profileNotice.hidden=!canPublish||!profileSchemaReady||Boolean(editingId)||profileComplete(staffProfile);
 if(!profileNotice.hidden)status('profile-notice','Your public name and position have not been assigned. You can save drafts, but an administrator must set your profile before submitting a new discussion.','error');
 updatePreview();
 saveDraftButton.disabled=busy||!canPublish||!draftReady;
 newButton.disabled=busy;cancelEdit.disabled=busy;
 const notice=el('schema-notice');
 notice.hidden=!canPublish||(metadataReady&&draftReady&&profileSchemaReady);
 if(!notice.hidden)status('schema-notice','The updated forecast database is not ready. Run employee-portal.sql and operations-center.sql in Supabase, then reload this page. Existing public discussions remain available.','error');
 renderTags();
 renderDrafts();
}
function setBusy(value){busy=value;updateControls();}
function applyContent(data){
 el('post-title').value=String(data.title||'').slice(0,160);
 setIssue(data.issuance_version);
 tags=cleanTags(data.region_tags);
 el('post-start').value=dateValue(data.valid_start);
 el('post-end').value=dateValue(data.valid_end);
 legacyPeriod=String(data.legacy_period||'').slice(0,160);
 el('post-confidence').value=confidenceOptions.includes(data.confidence)?data.confidence:'';
 el('post-synopsis').value=String(data.synopsis||'').slice(0,600);
 el('post-body').value=String(data.body||'').slice(0,20000);
 el('region-input').value='';
 dateChanged();renderTags();updatePreview();
 baseline=fingerprint();updateMode();
}
function resetEditor(message='',kind=''){
 editingId=null;editingBaseUpdated=null;editingProfile=null;activeDraftId=null;activeDraftUpdated=null;legacyPeriod='';tags=[];
 publishForm.reset();applyContent({});status('publish-status',message,kind);updateControls();
}
function clearStaff(message='',kind='',keepLoginOpen=true){
 lockDashboard();
 el('hr-entry').hidden=true;
 activeUser=null;canPublish=false;staffProfile=null;profileSchemaReady=false;draftReady=false;drafts=[];draftListVersion++;busy=false;updateAccountProfile();
 accountBar.hidden=true;editor.hidden=true;toggle.hidden=true;showLogin(true);
 el('account-email').textContent='';el('account-role').textContent='Forecast reader';
 resetEditor();status('account-status','');status('login-status',message,kind);status('draft-status','');
 posts=[];listLoaded=false;listVersion++;discussionList.replaceChildren();filterContainer.hidden=true;discussionList.hidden=true;emptyState.hidden=true;
}
function focusEditor(){selectTab('create');editor.scrollIntoView({behavior:'smooth',block:'start'});el('post-title').focus({preventScroll:true});}
function beginEdit(item){
 if(!activeUser||!canPublish||busy||!confirmReplace())return;
 editingId=item.id;editingBaseUpdated=item.updated_at||null;editingProfile=profileFromPost(item);activeDraftId=null;activeDraftUpdated=null;
 const heading=postHeading(item);
 applyContent({title:heading.title,issuance_version:heading.issue,region_tags:postTags(item),valid_start:item.valid_start,valid_end:item.valid_end,legacy_period:!item.valid_start&&!item.valid_end?item.valid_period:'',confidence:item.confidence,synopsis:item.synopsis,body:item.body});
 status('publish-status','');updateControls();focusEditor();
}
function openReviewDraft(review){
 if(!activeUser||!canPublish||busy||!confirmReplace())return;
 editingId=review.discussion_id||null;
 if(review.is_edit&&!editingId){status('publish-status','The original discussion no longer exists.','error');return;}
 const current=posts.find(p=>p.id===editingId);
 editingBaseUpdated=current?.updated_at||null;editingProfile=profileFromPost(current);
 activeDraftId=null;activeDraftUpdated=null;
 const p=review.content||{};applyContent({...p,legacy_period:!p.valid_start&&!p.valid_end?p.valid_period||'':''});
 status('publish-status','Review returned to editor. Revise and submit again.','success');updateControls();focusEditor();
}
function beginDraft(item){
 if(!activeUser||!canPublish||busy||!confirmReplace())return;
 editingId=item.discussion_id||null;editingBaseUpdated=posts.find(p=>p.id===editingId)?.updated_at||null;editingProfile=profileFromPost(posts.find(p=>p.id===editingId));activeDraftId=item.id;activeDraftUpdated=item.updated_at;applyContent(item.content||{});
 status('publish-status','Draft restored. Make changes, save again, or publish.','success');updateControls();focusEditor();
}
newButton.addEventListener('click',()=>{if(!busy&&confirmReplace()){resetEditor();el('post-title').focus();}});
cancelEdit.addEventListener('click',()=>{if(!busy&&confirmReplace())resetEditor();});
window.addEventListener('beforeunload',event=>{if(canPublish&&hasUnsaved()&&!busy){event.preventDefault();event.returnValue='';}});

function renderDrafts(){
 const container=el('draft-list');container.replaceChildren();el('draft-count').textContent=String(drafts.length);
 if(!drafts.length){make(container,'p','draft-empty',draftReady?'No saved drafts yet.':'Drafts will appear here when the database is ready.');return;}
 for(const item of drafts){
  const row=make(container,'article','draft-row'+(item.id===activeDraftId?' is-active':''));
  const c=item.content||{};make(row,'h4','',c.title||'Untitled discussion');
  make(row,'p','',(c.issuance_version?'Issue '+c.issuance_version+' · ':'')+'Saved '+issueDate(item.updated_at));
  const actions=make(row,'div','draft-buttons');
  const resume=make(actions,'button','action secondary',item.id===activeDraftId?'Resume':'Open draft');resume.type='button';resume.disabled=busy;resume.addEventListener('click',()=>beginDraft(item));
  const del=make(actions,'button','action secondary draft-delete','Delete');del.type='button';del.disabled=busy;del.setAttribute('aria-label','Delete draft '+(c.title||'untitled discussion'));del.addEventListener('click',()=>deleteDraft(item));
 }
}
async function loadDrafts(){
 if(!client||!activeUser||!canPublish)return false;
 const snapshot=version,request=++draftListVersion;
 try{
  const {data,error}=await client.from('metlabs_forecast_drafts').select(draftColumns).order('updated_at',{ascending:false});
  if(error)throw error;if(snapshot!==version||request!==draftListVersion)return false;
  drafts=data||[];draftReady=true;status('draft-status','');updateControls();return true;
 }catch(error){
  if(snapshot!==version||request!==draftListVersion)return false;
  draftReady=false;status('draft-status','Could not load drafts. Check the database migration or reload.','error');updateControls();console.warn('Draft load failed:',error.code||error.message);return false;
 }
}
async function saveDraft(){
 if(!activeUser||!canPublish||busy||!draftReady)return;
 if(el('region-input').value.trim()&&!addTag(el('region-input').value))return;
 const content=capture();if(!meaningful(content)){status('publish-status','Start filling out the discussion before saving a draft.','error');return;}
 const snapshot=version,id=activeDraftId,payload={content,discussion_id:editingId};
 setBusy(true);status('publish-status','Saving private draft…');
 try{
  let result;
  if(id)result=await client.from('metlabs_forecast_drafts').update(payload).eq('id',id).eq('updated_at',activeDraftUpdated).select(draftColumns).maybeSingle();
  else result=await client.from('metlabs_forecast_drafts').insert(payload).select(draftColumns).single();
  if(result.error||!result.data?.id)throw result.error||new Error('Draft changed or unavailable');
  if(snapshot!==version)return;
  activeDraftId=result.data.id;activeDraftUpdated=result.data.updated_at;baseline=fingerprint();updateMode();
  const loaded=await loadDrafts();if(snapshot===version)status('publish-status',loaded?'Draft saved privately. You can resume it later.':'Draft saved. Reload to refresh the draft list.','success');
 }catch(error){if(snapshot===version){status('publish-status','Draft could not be saved. Your text is still here. If it was changed elsewhere, reload before trying again.','error');console.warn('Draft save failed:',error.code||error.message);}}
 finally{if(snapshot===version)setBusy(false);}
}
saveDraftButton.addEventListener('click',saveDraft);
el('refresh-drafts').addEventListener('click',loadDrafts);
async function deleteDraft(item){
 if(!activeUser||!canPublish||busy||!draftReady||!window.confirm('Delete this private draft?'+(item.id===activeDraftId?' This will also close the current editor.':'')))return;
 const snapshot=version;setBusy(true);
 try{
  const {data,error}=await client.from('metlabs_forecast_drafts').delete().eq('id',item.id).eq('updated_at',item.updated_at).select('id').maybeSingle();
  if(error||!data?.id)throw error||new Error('Draft changed or unavailable');
  if(snapshot!==version)return;
  if(item.id===activeDraftId)resetEditor('Draft deleted.','success');
  await loadDrafts();
 }catch(error){if(snapshot===version)status('draft-status','Could not delete the draft. It may have changed on another device. Reload to retry.','error');}
 finally{if(snapshot===version)setBusy(false);}
}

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
  if(activeUser&&canPublish){const actions=make(article,'div','discussion-actions');const b=make(actions,'button','action secondary','Edit discussion');b.type='button';b.addEventListener('click',()=>beginEdit(item));}
 }
}
function unavailable(message){
 listLoaded=false;posts=[];discussionList.replaceChildren();discussionList.hidden=true;filterContainer.hidden=true;emptyState.hidden=true;
 countLabel.textContent='Discussions unavailable';status('desk-status',message,'error');deskError.hidden=false;
}
async function loadDiscussions(){
 if(!client||!canPublish||!activeUser)return false;
 const request=++listVersion;countLabel.textContent='Loading discussions…';retryButton.disabled=true;deskError.hidden=true;
 try{
  let result=await client.from('metlabs_forecast_discussions').select(columns).order('created_at',{ascending:false});
  const haveMetadata=!result.error;
  // Older migrations may have only profile tags or only the modern header fields.
  if(result.error)result=await client.from('metlabs_forecast_discussions').select(metadataColumns).order('created_at',{ascending:false});
  if(result.error)result=await client.from('metlabs_forecast_discussions').select(baseColumns+authorColumns).order('created_at',{ascending:false});
  if(result.error)result=await client.from('metlabs_forecast_discussions').select(baseColumns).order('created_at',{ascending:false});
  if(result.error)result=await client.from('metlabs_forecast_discussions').select(baseColumns.replace(', updated_at','')).order('created_at',{ascending:false});
  if(result.error)throw result.error;if(request!==listVersion)return false;
  metadataReady=haveMetadata;posts=result.data||[];listLoaded=true;
  if(editingId)editingProfile=profileFromPost(posts.find(p=>p.id===editingId));
  render();updateControls();return true;
 }catch(error){if(request!==listVersion)return false;metadataReady=false;unavailable('Could not load discussions. Please try again shortly.');updateControls();console.warn('Forecast load failed:',error.code||error.message);return false;}
 finally{if(request===listVersion)retryButton.disabled=false;}
}
async function checkEditor(userId,snapshot){
 const result=await client.from('metlabs_forecast_editors').select(editorColumns).eq('user_id',userId).maybeSingle();
 if(snapshot!==version||activeUser?.id!==userId)return false;
 if(result.error)throw result.error;
 if(!result.data)return false;
 profileSchemaReady=true;staffProfile=result.data;canPublish=true;
 editor.hidden=false;accountBar.hidden=false;el('account-role').textContent='Authorized employee';updateAccountProfile();
 updateControls();return true;
}
async function hiringAccess(snapshot){
 let ok=false;
 try{
  const result=await client.rpc('hr_role');
  ok=!result.error&&['Administrator','HR Manager'].includes(result.data);
 }catch{}
 if(snapshot!==version)return false;
 el('hr-entry').hidden=!ok;
 return ok;
}
async function openSession(session,snapshot){
 if(!session||snapshot!==version)return;
 try{
  const {data,error}=await client.auth.getUser();
  if(snapshot!==version)return;
  if(error||!data?.user||data.user.id!==session.user.id||data.user.is_anonymous)throw error||new Error('Invalid session');
  activeUser=data.user;
  const [allowed,hiring]=await Promise.all([checkEditor(activeUser.id,snapshot),hiringAccess(snapshot)]);
  if(snapshot===version&&!allowed&&hiring){location.replace('hr.html');return;}
  if(snapshot!==version)return;
  if(!allowed){pendingSessionUser=null;clearStaff('This account is not approved for employee access. Contact your MetLabs administrator.','error',true);loginButton.disabled=false;return;}
  loginForm.reset();loginButton.disabled=false;showLogin(false);
  el('employee-dashboard').hidden=false;
  el('welcome-title').textContent='Welcome'+(staffProfile?.display_name?', '+staffProfile.display_name: ' to MetLabs')+'.';
  window.MetLabsOps?.start({client,user:activeUser,selectTab,openReview:openReviewDraft,refreshForecasts:()=>Promise.all([loadDiscussions(),loadDrafts()])});
  selectTab(location.hash.slice(1)||'overview');
  await Promise.all([loadDiscussions(),loadDrafts()]);
 }catch(_){if(snapshot!==version)return;pendingSessionUser=null;clearStaff('Employee access could not be verified. Check your connection and sign in again.','error',true);loginButton.disabled=false;}
}
let currentTab='overview', alertRequest=0, alertLoaded=false, checking=false;
let radarFrame=null;
function lockDashboard(){
 window.MetDesk?.stop();
 window.MetLabsOps?.reset();
 el('employee-dashboard').hidden=true;el('alert-host').replaceChildren();alertLoaded=false;alertRequest++;
 status('alert-status','');el('alert-retry').hidden=true;
 el('radar-host').replaceChildren();radarFrame=null;status('radar-status','');
}
function selectTab(tab,section){
 if(!canPublish||!activeUser)return;
 const basic=['overview','radar','alert','create','published'];const operations=window.MetLabsOps?.tabs||[];
 if(![...basic,...operations].includes(tab))tab='overview';
 window.MetDesk?.stop();
 currentTab=tab;
 for(const name of basic)el('panel-'+name).hidden=name!==tab;
 el('panel-operations').hidden=!operations.includes(tab);
 if(operations.includes(tab))window.MetLabsOps.activate(tab,section);else window.MetLabsOps?.deactivate();
 for(const b of document.querySelectorAll('.portal-nav [data-tab]')){
  if(b.dataset.tab===tab)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
 }
 history.replaceState(null,'','#'+tab);
 if(tab==='overview')window.MetDesk.start(client,activeUser,selectTab);
 if(tab==='alert'&&!alertLoaded)loadAlert();
 if(tab==='radar'&&!radarFrame)loadRadar();
 window.scrollTo({top:0,behavior:'instant'});
}
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>selectTab(b.dataset.tab)));
window.addEventListener('hashchange',()=>selectTab(location.hash.slice(1)));
// Use the existing public radar page in an integrated layout, only creating
// the iframe after employee verification. No employee credentials are appended.
function loadRadar(){
 if(!canPublish||!activeUser)return;
 const frame=document.createElement('iframe');
 frame.title='MetLabs Radar workspace';
 frame.referrerPolicy='no-referrer';
 frame.src='radar.html?view=employee&v=1';
 radarFrame=frame;
 status('radar-status','Opening radar workspace…');
 frame.addEventListener('load',()=>{if(radarFrame===frame&&canPublish)status('radar-status','');});
 frame.addEventListener('error',()=>{if(radarFrame===frame&&canPublish)status('radar-status','Radar page could not be opened. Reload radar to try again.','error');});
 el('radar-host').replaceChildren(frame);
}
el('radar-reload').addEventListener('click',loadRadar);
async function loadAlert(){
 if(!canPublish||!activeUser)return;
 const request=++alertRequest,snapshot=version;
 status('alert-status','Loading the protected Alert Studio…');el('alert-retry').hidden=true;
 try{
  const {data,error}=await client.storage.from('metlabs-employee-tools').download('Met-Labs-Alert-Studio.html');
  if(error||!data)throw error||new Error('Studio not available');
  const source=await data.text();
  if(request!==alertRequest||snapshot!==version||!canPublish)return;
  const frame=document.createElement('iframe');frame.title='Met Labs Alert Studio';
  // Isolate tool code from the parent session and credentials.
  frame.setAttribute('sandbox','allow-scripts allow-downloads allow-modals allow-popups');
  frame.referrerPolicy='no-referrer';frame.srcdoc=source;
  el('alert-host').replaceChildren(frame);alertLoaded=true;status('alert-status','');
 }catch(_){if(request!==alertRequest||snapshot!==version)return;status('alert-status','Alert Studio is unavailable. Ask an administrator to upload it to the private employee-tools bucket, then retry.','error');el('alert-retry').hidden=false;}
}
el('alert-retry').addEventListener('click',loadAlert);
// RLS is authoritative; this also locks an open portal when the account is revoked.
async function recheck(){
 if(checking||!canPublish||!activeUser)return;
 checking=true;const snapshot=version,userId=activeUser.id;
 try{
  const user=await client.auth.getUser();
  if(user.error||user.data?.user?.id!==userId||user.data.user.is_anonymous)throw new Error('Session unavailable');
  const result=await client.from('metlabs_forecast_editors').select('user_id').eq('user_id',userId).maybeSingle();
  if(result.error||!result.data)throw new Error('Employee access unavailable');
  await hiringAccess(snapshot);
 }catch(_){if(snapshot===version){version++;pendingSessionUser=null;clearStaff('Employee access has expired or could not be verified. Sign in again.','error',true);loginButton.disabled=false;}}
 finally{checking=false;}
}
window.addEventListener('focus',recheck);
window.addEventListener('pageshow',recheck);
setInterval(recheck,60000);
function configError(message){status('login-status',message,'error');unavailable('The Forecast service is temporarily unavailable.');retryButton.hidden=true;}
resetEditor();
const projectUrl=getProjectUrl(),publicKey=getPublicKey();
if(!window.METLABS_SUPABASE){configError('The site could not load supabase-config.js. Check the deployed file.');return;}
if(!projectUrl){configError('The Supabase Project URL is missing or invalid.');return;}
if(!publicKey){configError('The public API key is missing or invalid. Use the project publishable key or legacy anon key.');return;}
if(!window.supabase?.createClient){configError('The Supabase sign-in library could not load. Reload the page.');return;}
try{client=window.supabase.createClient(projectUrl,publicKey);}catch(_){configError('Unable to initialize Forecast access.');return;}
client.auth.onAuthStateChange((event,session)=>{
 const userId=session?.user?.id||null;
 if(userId&&(activeUser?.id===userId||pendingSessionUser===userId)){if(event==='TOKEN_REFRESHED')setTimeout(recheck,0);return;}
 const snapshot=++version;pendingSessionUser=userId;
 if(!userId){clearStaff();loginButton.disabled=false;return;}
 clearStaff('Verifying your session…','',true);loginButton.disabled=true;setTimeout(()=>openSession(session,snapshot),0);
});
loginForm.addEventListener('submit',async event=>{
 event.preventDefault();if(loginButton.disabled)return;loginButton.disabled=true;status('login-status','Signing in…');
 try{const {error}=await client.auth.signInWithPassword({email:el('login-email').value.trim(),password:el('login-password').value});if(error)throw error;}
 catch(error){const messages={invalid_credentials:'Unable to sign in. Check your email and password.',email_not_confirmed:'Confirm your email before signing in.',over_request_rate_limit:'Too many attempts. Wait and try again.'};status('login-status',messages[error.code]||'Unable to sign in. Check your credentials and Supabase connection.','error');loginButton.disabled=false;console.warn('Forecast sign-in failed:',error.code||error.message);}
 finally{el('login-password').value='';}
});
signoutButton.addEventListener('click',async()=>{
 if(busy||!confirmReplace())return;signoutButton.disabled=true;status('account-status','Signing out…');
 try{const {error}=await client.auth.signOut({scope:'local'});if(error)throw error;version++;pendingSessionUser=null;clearStaff();loginButton.disabled=false;}
 catch(_){status('account-status','Sign-out failed. Please try again.','error');}finally{signoutButton.disabled=false;}
});
retryButton.addEventListener('click',loadDiscussions);

function validatePost(data){
 if(!data.title)return 'Enter a discussion title.';
 if(!versionPattern.test(data.issuance_version))return 'Select an issuance version or enter a custom version such as 5.0.';
 if(!data.region_tags.length)return 'Add at least one region tag.';
 const both=Boolean(data.valid_start&&data.valid_end);
 if(!both&&!(editingId&&!data.valid_start&&!data.valid_end&&data.legacy_period))return 'Choose both the start and end date.';
 if(both&&!formatPeriod(data.valid_start,data.valid_end))return 'The end date must be on or after the start date.';
 if(!confidenceOptions.includes(data.confidence))return 'Choose forecast confidence.';
 if(!data.synopsis||!data.body)return 'Complete the synopsis and forecast discussion.';
 return '';
}
publishForm.addEventListener('submit',async event=>{
 event.preventDefault();if(!activeUser||!canPublish||busy||!metadataReady||!draftReady||!profileSchemaReady)return;
 if(!editingId&&!profileComplete(staffProfile)){status('publish-status','Ask an administrator to assign your public name and position before submitting.','error');return;}
 if(el('region-input').value.trim()&&!addTag(el('region-input').value))return;
 const data=capture(),errorText=validatePost(data);if(errorText){status('publish-status',errorText,'error');return;}
 if(!window.confirm('Submit this forecast for lead-forecaster review? It will not be public until a different reviewer approves.'))return;
 const snapshot=version,id=editingId;
 const post={title:data.title,issuance_version:data.issuance_version,region_tags:data.region_tags,valid_start:data.valid_start||null,valid_end:data.valid_end||null,valid_period:formatPeriod(data.valid_start,data.valid_end)||data.legacy_period,confidence:data.confidence,synopsis:data.synopsis,body:data.body};
 setBusy(true);status('publish-status','Submitting for review…');
 try{
  const {data:published,error}=await client.rpc('metlabs_submit_forecast_review',{p_post:post,p_discussion_id:id,p_draft_id:activeDraftId,p_draft_updated_at:activeDraftUpdated,p_base_updated_at:editingBaseUpdated});
  if(error||!published)throw error||new Error('Submission did not complete');
  if(snapshot!==version)return;
  selectedRegion=null;
  const [refreshed]=await Promise.all([loadDiscussions(),loadDrafts()]);
  if(snapshot===version){const result='Submitted for approval. Open Forecast approval to track its status.';resetEditor(result,'success');}
 }catch(error){if(snapshot===version){status('publish-status','Could not submit. Your text and saved draft remain available. Check operations-center.sql, existing pending reviews, and your connection.','error');console.warn('Forecast publish failed:',error.code||error.message);}}
 finally{if(snapshot===version)setBusy(false);}
});
})();
