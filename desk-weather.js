window.DeskWeather=function(host,onCount,radar){
 const make=(tag,t)=>{const e=document.createElement(tag);if(t)e.textContent=t;return e};
 const action=(name,fn)=>{const e=make('button',name);e.type='button';e.className='db-btn';e.onclick=fn;return e};
 const link=(name,url)=>{const a=make('a',name);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a};
 const shell=make('div'),left=make('div'),right=make('div'),tools=make('div'),canvas=make('div'),note=make('p'),feed=make('div'),status=make('p'),legend=make('p');
 shell.className='db-weather-grid';tools.className='db-row';canvas.className='db-map';feed.className='db-list';
 host.append(shell);shell.append(left,right);left.append(tools,canvas,legend,note);right.append(make('strong','National warnings'),status,feed,link('All NWS alerts','https://www.weather.gov/'));
 let map,layer,mode='Radar',features=[],live=true,version=0,seq=0,overlay,ctrl=new AbortController();
 const colors=['#a2edac','#54bd68','#f4e742','#f79735','#f43c4f','#ed54d6'];
 function polygons(){
  if(!map||mode!=='Radar')return;
  overlay?.remove();
  overlay=L.geoJSON(features.filter(f=>/Warning/i.test(f.properties.event)&&f.geometry&&Date.parse(f.properties.expires)>Date.now()),{style:f=>({color:/Tornado/.test(f.properties.event)?'#ff3854':/Flood/.test(f.properties.event)?'#34e6bf':'#ffc045',weight:2,fillOpacity:.14}),onEachFeature:(f,l)=>l.bindPopup(make('div',f.properties.event+' · '+f.properties.areaDesc))}).addTo(map);
 }
 function warnings(){
  const expiry=x=>Date.parse(x.properties.expires);
  const current=features.filter(f=>expiry(f)>Date.now());
  const selected=current.filter(f=>/Warning/i.test(f.properties.event)).sort((a,b)=>expiry(a)-expiry(b));
  onCount(current.length);features=current;polygons();feed.replaceChildren();
  if(!selected.length)feed.append(make('p','No active warnings in the latest response.'));
  for(const f of selected){
   const p=f.properties,d=make('details'),s=make('summary'),time=make('small');
   time.dataset.exp=p.expires;s.append(make('strong',p.event),time,make('p',p.areaDesc));d.append(s,make('p',p.description||p.headline));
   if(p.id)d.append(link('NWS bulletin','https://www.weather.gov/alerts/wwacapget.php?x='+encodeURIComponent(p.id)));
   feed.append(d);
  }tick();
 }
 function tick(){
  if(features.some(f=>!(Date.parse(f.properties.expires)>Date.now()))){warnings();return}

  for(const t of feed.querySelectorAll('[data-exp]')){
   const m=Math.ceil((Date.parse(t.dataset.exp)-Date.now())/60000);
   t.textContent=m>0?'Expires in '+Math.floor(m/60)+'h '+m%60+'m':'Expired';
  }
 }
 async function get(url){
  const r=await fetch(url,{signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(18000)])});
  if(!r.ok)throw Error('HTTP '+r.status);
  const j=await r.json();if(!Array.isArray(j.features))throw Error('No data');return j;
 }
 async function update(){
  const k=++seq;status.textContent='Checking NWS…';
  try{
   let url='https://api.weather.gov/alerts/active?status=actual',all=[],pages=0;
   do{
    const j=await get(url);if(!live||k!==seq)return;
    all.push(...j.features);url=j.pagination?.next;if(url&&new URL(url).origin!=='https://api.weather.gov')throw Error();
    if(++pages>20)throw Error();
   }while(url);
   features=[...new Map(all.map(f=>[f.id||f.properties.id,f])).values()];
   warnings();status.textContent='NWS · checked '+new Date().toLocaleTimeString()+' · polygons where provided';
  }catch{if(live&&k===seq){features=[];polygons();onCount(null);status.textContent='NWS feed unavailable. Check weather.gov.';feed.replaceChildren()}}
 }
 async function show(which){
  mode=which;const k=++version;
  for(const b of tools.children)b.setAttribute('aria-pressed',String(b.textContent===mode));
  map?.remove();map=null;overlay=null;canvas.replaceChildren();legend.replaceChildren();note.replaceChildren();
  if(which==='WPC'){
   const img=make('img');img.alt='WPC Day 1 excessive rainfall outlook';img.onerror=()=>{if(k===version)legend.textContent='Outlook image unavailable.'};
   img.src='https://www.wpc.ncep.noaa.gov/qpf/94ewbg.gif';canvas.append(img);note.append(link('WPC Day 1 excessive rainfall outlook','https://www.wpc.ncep.noaa.gov/qpf/ero.php'));return;
  }
  if(!window.L){note.textContent='Map library unavailable.';return}
  const target=make('div');canvas.append(target);
  map=L.map(target,{scrollWheelZoom:false,attributionControl:true}).fitBounds([[25,-124],[49,-67]],{padding:[4,4]});
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors © CARTO',maxZoom:18}).addTo(map);
  if(which==='Radar'){
   layer=L.tileLayer('https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png',{attribution:'IEM / NWS',opacity:.84,maxNativeZoom:9}).addTo(map);
   legend.textContent='Composite reflectivity · red tornado, teal flood, amber other warnings';
   layer.on('tileerror',()=>{if(k===version)legend.textContent='Some radar tiles unavailable. Check NWS radar.'});
   polygons();note.append(action('Full radar',radar),' ',link('NWS radar','https://radar.weather.gov/'),' · May be delayed');return;
  }
  const day=Number(which.slice(-1));legend.textContent='Loading categorical outlook…';
  note.append(link('SPC Day '+day+' outlook','https://www.spc.noaa.gov/products/outlook/day'+day+'otlk.html'));
  try{
   const id=[0,1,9,17][day];
   const data=await get('https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/SPC_wx_outlks/MapServer/'+id+'/query?where=1%3D1&outFields=*&outSR=4326&f=geojson');
   if(!live||version!==k)return;
   data.features.sort((a,b)=>a.properties.dn-b.properties.dn);
   L.geoJSON(data,{style:f=>({color:f.properties.fill||colors[f.properties.dn-1]||'#55acff',weight:2,fillOpacity:.5}),onEachFeature:(f,l)=>l.bindPopup(make('strong',f.properties.label2||f.properties.label))}).addTo(map);
   legend.textContent=data.features.length?'SPC · '+[...new Set(data.features.map(f=>f.properties.label2||f.properties.label))].join(' / '):'No categorical areas returned.';
  }catch{if(k===version)legend.textContent='SPC layer unavailable. Open the official outlook below.'}
 }
 for(const t of ['Radar','SPC 1','SPC 2','SPC 3','WPC'])tools.append(action(t,()=>show(t)));
 const obs=new ResizeObserver(()=>{if(map&&canvas.clientWidth){map.invalidateSize();if(map.getZoom()<=1)map.fitBounds([[25,-124],[49,-67]])}});obs.observe(canvas);
 function refresh(){update();if(mode==='Radar'){layer?.redraw();return}show(mode)}
 const poll=setInterval(()=>{if(!document.hidden)refresh()},300000),timer=setInterval(tick,15000);
 show(mode);update();
 return {refresh,warnings:()=>{show('Radar');feed.scrollTop=0},stop:()=>{live=false;version++;ctrl.abort();obs.disconnect();map?.remove();clearInterval(timer);clearInterval(poll)}};
};
