function radarPlayer(map, statusLine) {
  const get = id => document.getElementById(id);
  const product = get('product'), tilt = get('tilt'), loop = get('loop');
  const play = get('play'), slider = get('timeline'), stamp = get('scan-time');
  const controls = [play, slider, get('prev'), get('next'), get('latest')];
  const national = {bref_qcd:'Base reflectivity',cref_qcd:'Composite reflectivity',
    neet_v18:'Echo tops',pcpn_typ:'Precipitation type'};
  const local = {B:'Base reflectivity',G:'Base velocity',S:'Storm-relative velocity (SRV)',C:'Correlation coefficient',
    X:'Differential reflectivity',K:'Specific differential phase',bdhc:'Hydrometeor classification',
    boha:'1-hour accumulation',bdsa:'Storm total accumulation'};
  const archive = 'https://unidata-nexrad-level3.s3.amazonaws.com/';
  const geo = 'https://opengeo.ncep.noaa.gov/geoserver/';
  let site, source, controller, timer, current, pending;
  let all = [], frames = [], index = 0, playing = false, sequence = 0;
  const opacity = () => Number(get('opacity').value)/100;
  const scale = () => Math.min(4, Math.max(2, Math.ceil(window.devicePixelRatio*2)));
  let density = scale();
  function stop() {
    clearTimeout(timer);
    playing = false;
    play.textContent = 'Play';
  }
  function removeLayers() {
    sequence++;
    pending?.remove();
    current?.remove();
    pending = current = null;
  }
  async function request(url, signal) {
    const response = await fetch(url, {signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
    if (!response.ok) throw Error('Radar data unavailable');
    return response;
  }
  async function xml(url, signal) {
    const response = await request(url,signal);
    return new DOMParser().parseFromString(await response.text(),'application/xml');
  }
  async function listFrames(config, signal) {
    if (config.native) {
      const now = Date.now();
      const prefix = config.site.slice(1)+'_N'+config.tilt+config.product+'_';
      const from = new Date(now-3600000).toISOString().slice(0,19).replace(/[-T:]/g,'_');
      const params = new URLSearchParams({'list-type':'2',prefix,'start-after':prefix+from});
      const doc = await xml(archive+'?'+params,signal);
      return Array.from(doc.getElementsByTagName('Key'), node => {
        const key = node.textContent;
        const [year,month,day,hour,minute,second] = key.slice(prefix.length).split('_').map(Number);
        return {time:Date.UTC(year,month-1,day,hour,minute,second),url:archive+key};
      });
    }
    const doc = await xml(config.url+'?service=WMS&version=1.1.1&request=GetCapabilities',signal);
    const name = Array.from(doc.querySelectorAll('Layer > Name')).find(el => el.textContent.split(':').pop() === config.layer);
    const extent = name?.parentElement.querySelector('Extent[name="time"], Dimension[name="time"]:not(:empty)');
    return (extent?.textContent || '').split(',').map(value => ({time:Date.parse(value.trim())}));
  }
  function legend(config, scan) {
    const host = get('legend');
    host.replaceChildren();
    if (config.native) {
      const [unit, values, colors] = scan?.scale || scales[config.product];
      const scaleBar = document.createElement('div');
      scaleBar.className = 'legend-scale';
      host.append(unit, scaleBar);
      values.forEach((value,i) => {
        const swatch = document.createElement('span');
        swatch.style.borderTop = '6px solid #'+colors[i];
        swatch.textContent = value;
        scaleBar.append(swatch);
      });
    } else {
      const link = document.createElement('a');
      link.href = config.url+'?service=WMS&version=1.1.1&request=GetLegendGraphic&format=image/png&layer='+config.layer;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Product legend';
      host.append(link);
    }
  }
  async function load() {
    stop();
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    removeLayers();
    all = frames = [];
    controls.forEach(c => c.disabled = true);
    slider.value = 0;
    stamp.textContent = '— UTC';
    statusLine.textContent = 'Checking available scans…';
    const id = site?.toLowerCase();
    const variable = product.value;
    const canTilt = !!site && variable.length === 1;
    const fixedTilt = variable === 'S';
    get('tilt-control').hidden = !canTilt || fixedTilt;
    get('srv-tilt').hidden = !fixedTilt;
    const native = canTilt && (tilt.value !== '0' || !['B','G'].includes(variable));
    const suffix = ({B:'sr_bref',G:'sr_bvel'})[variable] || variable;
    const layer = site ? id+'_'+suffix : 'conus_'+variable;
    source = {site, product:variable, tilt:fixedTilt ? '0' : tilt.value, native, layer,
      url:geo+(site ? id : 'conus/'+layer)+'/ows'};
    legend(source);
    try {
      const records = await listFrames(source,signal);
      if (signal.aborted) return;
      all = records.filter(f => Number.isFinite(f.time) && f.time <= Date.now()+60000)
        .sort((a,b)=>a.time-b.time);
      if (!all.length) {
        statusLine.textContent = 'No recent scans. Try another tilt or product.';
        return;
      }
      setWindow();
    } catch (error) {
      if (!signal.aborted) statusLine.textContent = 'Scan list unavailable. Try Refresh.';
    }
  }
  function setWindow() {
    stop();
    if (!all.length) return;
    const cutoff = all.at(-1).time - Math.min(30, Number(loop.value))*60000;
    frames = all.filter(frame => frame.time >= cutoff);
    slider.max = frames.length-1;
    controls.forEach(c => c.disabled = frames.length < 2);
    show(frames.length-1);
  }
  function makeWms(frame) {
    const layer = L.tileLayer.wms(source.url, {layers:source.layer, time:new Date(frame.time).toISOString(),
      format:'image/png',transparent:true,tileSize:512,detectRetina:true,opacity:0,
      attribution:'Radar: NOAA/NWS',keepBuffer:0});
    if (site) layer.setParams({width:512*density,height:512*density},true);
    return layer;
  }
  async function show(position) {
    if (!frames.length) return;
    clearTimeout(timer);
    const token = ++sequence;
    index = (position+frames.length)%frames.length;
    slider.value = index;
    const frame = frames[index];
    pending?.remove();
    pending = null;
    statusLine.textContent = 'Loading scan…';
    try {
      if (source.native && !frame.scan) {
        const response = await request(frame.url,controller.signal);
        const buffer = await response.arrayBuffer();
        if (token !== sequence) return;
        frame.scan = decodeRadials(buffer,source.product);
      }
      const layer = frame.scan ? radialLayer(frame.scan,0) : makeWms(frame);
      pending = layer;
      let failed = false;
      layer.on('tileerror', () => {
        failed = true;
        if (current === layer) statusLine.textContent = 'Some radar tiles unavailable';
      });
      layer.once('load', () => {
        if (token !== sequence) return;
        current?.remove();
        current = layer;
        pending = null;
        layer.setOpacity(opacity());
        if (frame.scan?.scale) legend(source, frame.scan);
        const angle = frame.scan ? ' · '+frame.scan.tilt.toFixed(1)+'°' : '';
        const time = new Date(frame.time).toISOString();
        stamp.textContent = time.slice(11,19)+' UTC'+angle;
        stamp.title = time;
        const stale = Date.now()-frames.at(-1).time > 1800000;
        statusLine.textContent = (failed ? 'Some tiles unavailable · ' : '')+
          (stale ? 'Latest scan over 30 min old · ' : '')+'Scan '+(index+1)+' of '+frames.length;
        if (playing) timer = setTimeout(() => show(index+1),index===frames.length-1 ? 1100 : 550);
      });
      layer.addTo(map);
    } catch (error) {
      if (token !== sequence) return;
      stop();
      removeLayers();
      stamp.textContent = '— UTC';
      statusLine.textContent = 'Scan unavailable. Try another frame or Refresh.';
    }
  }
  function seek(value) { stop(); show(value); }
  get('prev').onclick = () => seek(index-1);
  get('next').onclick = () => seek(index+1);
  get('latest').onclick = () => seek(frames.length-1);
  slider.oninput = () => seek(Number(slider.value));
  play.onclick = () => {
    if (playing) return stop();
    playing = true;
    play.textContent = 'Pause';
    show(index+1);
  };
  get('refresh').onclick = load;
  product.onchange = tilt.onchange = load;
  loop.onchange = setWindow;
  get('opacity').oninput = () => {
    current?.setOpacity(opacity());
    get('value').value = get('opacity').value+'%';
  };
  window.addEventListener('resize', () => {
    if (density === scale()) return;
    density = scale();
    if (site && frames.length) show(index);
  });
  setInterval(() => {
    if (!playing && !document.hidden && (!frames.length || index===frames.length-1)) load();
  },300000);
  return function selectSource(code) {
    if (source && code === site) return;
    if (!source || Boolean(code) !== Boolean(site)) {
      product.replaceChildren(...Object.entries(code ? local : national).map(([value,label])=>new Option(label,value)));
      tilt.value = '0';
    }
    site = code;
    load();
  };
}
