function setupRadarOverlays(map) {
  const root = 'https://mapservices.weather.noaa.gov/';
  const boundaries = root + 'static/rest/services/nws_reference_maps/nws_reference_map/MapServer/';
  const outlooks = root + 'vector/rest/services/outlooks/SPC_wx_outlks/MapServer/';
  const watches = document.getElementById('show-watches');
  const warnings = document.getElementById('show-warnings');
  const day = document.getElementById('outlook-day');
  const alertStatus = document.getElementById('alert-status');
  const outlookStatus = document.getElementById('outlook-status');
  const legend = document.getElementById('outlook-legend');

  // Keep outlines above every radar animation frame and below station markers.
  map.createPane('outlook-polygons').style.zIndex = 310;
  map.createPane('alert-polygons').style.zIndex = 350;
  const outlookLayers = L.layerGroup().addTo(map);
  const alertLayers = L.layerGroup().addTo(map);
  const alertsByPath = new WeakMap();

  async function query(layer, where, fields, signal) {
    const features = [];
    const pageSize = 250;
    for (let offset = 0; ; offset += pageSize) {
      const params = new URLSearchParams({
        where, outFields: fields, outSR: '4326', f: 'geojson',
        orderByFields: 'objectid', resultOffset: offset, resultRecordCount: pageSize
      });
      const response = await fetch(layer + '/query?' + params, {
        cache: 'no-store',
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)])
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.features)) throw Error('Overlay unavailable');
      features.push(...data.features.filter(feature => feature.geometry));
      if (data.features.length < pageSize && !data.properties?.exceededTransferLimit) return features;
    }
  }

  const stateFips = Object.fromEntries(
    'AL01 AK02 AZ04 AR05 CA06 CO08 CT09 DE10 DC11 FL12 GA13 HI15 ID16 IL17 IN18 IA19 KS20 KY21 LA22 ME23 MD24 MA25 MI26 MN27 MS28 MO29 MT30 NE31 NV32 NH33 NJ34 NM35 NY36 NC37 ND38 OH39 OK40 OR41 PA42 RI44 SC45 SD46 TN47 TX48 UT49 VT50 VA51 WA53 WV54 WI55 WY56 AS60 GU66 MP69 PR72 VI78'.split(' ')
      .map(code => [code.slice(0,2), code.slice(2)])
  );

  async function activeAlerts(enabled, signal) {
    const response = await fetch('https://api.weather.gov/alerts/active', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(20000)])
    });
    const data = await response.json();
    if (!response.ok || !Array.isArray(data.features)) throw Error('NWS alerts unavailable');
    const features = [];
    const groups = new Map();
    for (const feature of data.features) {
      const {event, status, ends, expires, affectedZones, areaDesc, senderName, description, instruction} = feature.properties;
      const sig = event.endsWith(' Watch') ? 'A' : event.endsWith(' Warning') ? 'W' : '';
      if (status !== 'Actual' || !enabled.includes(sig) || Date.parse(ends || expires) <= Date.now()) continue;
      const alert = {sig, event, end: ends || expires, areaDesc, senderName, description, instruction};
      if (feature.geometry) {
        features.push({...feature, properties: {sig, alerts: [alert]}});
        continue;
      }
      for (const url of affectedZones || []) {
        const match = url.match(/\/zones\/(county|forecast|firewx|marine)\/([A-Z]{2}[CZ][0-9]{3})$/);
        if (!match) continue;
        const [,type,id] = match;
        const marine = !stateFips[id.slice(0,2)] || type === 'marine';
        const county = type === 'county';
        const layers = county ? [2] : marine ? [5,6,10] : [type === 'firewx' ? 9 : 8];
        const field = county ? 'fips' : marine ? 'id' : 'state_zone';
        const key = county ? stateFips[id.slice(0,2)] + id.slice(3) : id;
        if (county && !stateFips[id.slice(0,2)]) continue;
        for (const layer of layers) {
          if (!groups.has(layer)) groups.set(layer, {field, zones: new Map()});
          const {zones} = groups.get(layer);
          if (!zones.has(key)) zones.set(key, []);
          zones.get(key).push(alert);
        }
      }
    }
    const found = new Set();
    const results = await Promise.allSettled([...groups].map(async ([layer,{field,zones}]) => {
      const ids = [...zones.keys()].map(id => "'" + id + "'").join(',');
      const polygons = await query(boundaries + layer, field + ' IN (' + ids + ')', 'objectid,' + field, signal);
      for (const polygon of polygons) {
        const id = String(polygon.properties[field]);
        const alerts = zones.get(id);
        if (!alerts) continue;
        found.add(id);
        const sig = alerts.some(alert => alert.sig === 'W') ? 'W' : 'A';
        features.push({...polygon, properties: {sig, alerts}});
      }
    }));
    const missing = [...groups.values()].some(({zones}) => [...zones.keys()].some(id => !found.has(id)));
    return {features:features.sort((a,b) => a.properties.sig.localeCompare(b.properties.sig)),
      incomplete:missing || results.some(result => result.status === 'rejected')};
  }

  function alertDetails(alerts) {
    const content = document.createElement('div');
    content.className = 'alert-details';
    const timeFormat = new Intl.DateTimeFormat(undefined, {
      month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
    });
    for (const alert of alerts) {
      const entry = document.createElement('article');
      entry.className = alert.sig === 'A' ? 'watch' : 'warning';
      const title = document.createElement('h3');
      title.textContent = alert.event;
      entry.append(title);
      const expires = Date.parse(alert.end);
      const metadata = [alert.senderName, Number.isFinite(expires) && 'Until ' + timeFormat.format(expires)]
        .filter(Boolean).join(' · ');
      for (const value of [metadata, alert.areaDesc, alert.description, alert.instruction]) {
        if (!value) continue;
        const paragraph = document.createElement('p');
        if (value === metadata) paragraph.className = 'alert-meta';
        paragraph.textContent = value;
        entry.append(paragraph);
      }
      content.append(entry);
    }
    return content;
  }

  let alertRequest, outlookRequest, alertPopup;
  async function updateAlerts() {
    alertRequest?.abort();
    const enabled = [watches.checked && 'A', warnings.checked && 'W'].filter(Boolean);
    alertPopup?.remove();
    alertLayers.clearLayers();
    alertStatus.textContent = '';
    if (!enabled.length) return;
    alertRequest = new AbortController();
    const {signal} = alertRequest;
    alertStatus.textContent = 'Loading NWS alerts…';
    try {
      const {features: active, incomplete} = await activeAlerts(enabled, signal);
      if (signal.aborted) return;
      L.geoJSON(active, {
        pane: 'alert-polygons', bubblingMouseEvents: false,
        onEachFeature: ({properties}, layer) => {
          layer.on('add', () => {
            const path = layer.getElement();
            if (path) alertsByPath.set(path, properties.alerts);
          });
          layer.on('click', event => {
            const {clientX, clientY} = event.originalEvent;
            const alerts = new Set(properties.alerts);
            for (const path of document.elementsFromPoint(clientX, clientY)) {
              for (const alert of alertsByPath.get(path) || []) alerts.add(alert);
            }
            alertPopup = L.popup({className: 'alert-popup', maxWidth: 340, maxHeight: 225})
              .setLatLng(event.latlng)
              .setContent(alertDetails(alerts))
              .openOn(map);
          });
        },
        style: ({properties}) => {
          const watch = properties.sig === 'A';
          const color = watch ? '#edaa26' : '#ef3d44';
          return {color, weight: watch ? 2 : 3, dashArray: watch ? '7 5' : null, fillOpacity: .07};
        }
      }).addTo(alertLayers);
      const key = [watches.checked && 'Gold dashed · Watches', warnings.checked && 'Red solid · Warnings']
        .filter(Boolean).join(' | ');
      alertStatus.textContent = (active.length ? key : 'No mapped areas for the selected NWS alerts.') +
        (incomplete ? ' Some alert boundaries are unavailable.' : '');
    } catch (error) {
      if (!signal.aborted) alertStatus.textContent = 'NWS alerts unavailable. Retrying automatically.';
    }
  }

  function color(value, fallback) {
    return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  }

  async function updateOutlook() {
    outlookRequest?.abort();
    outlookLayers.clearLayers();
    legend.replaceChildren();
    outlookStatus.textContent = '';
    if (!day.value) return;
    const selectedDay = day.value;
    outlookRequest = new AbortController();
    const {signal} = outlookRequest;
    outlookStatus.textContent = 'Loading SPC outlook…';
    try {
      const id = {1: 1, 2: 9, 3: 17}[selectedDay];
      const features = await query(outlooks + id, '1=1', 'objectid,dn,label,label2,stroke,fill', signal);
      if (signal.aborted) return;
      features.sort((a,b) => a.properties.dn - b.properties.dn);
      L.geoJSON(features, {
        pane: 'outlook-polygons', interactive: false,
        style: ({properties}) => ({
          color: color(properties.stroke, '#628567'),
          fillColor: color(properties.fill, '#8ecc8e'), weight: 2, fillOpacity: .24
        })
      }).addTo(outlookLayers);
      outlookStatus.textContent = features.length ? 'SPC Day ' + selectedDay + ' categorical outlook'
        : 'No categorical areas in the latest SPC Day ' + selectedDay + ' outlook.';
      const categories = new Map(features.map(({properties}) => [properties.label, properties]));
      for (const properties of categories.values()) {
        const item = document.createElement('span');
        item.textContent = properties.label;
        item.title = properties.label2;
        item.style.borderLeftColor = color(properties.fill,'#8ecc8e');
        legend.append(item);
      }
    } catch (error) {
      if (!signal.aborted) outlookStatus.textContent = 'SPC outlook unavailable. Retrying automatically.';
    }
  }

  watches.addEventListener('change', updateAlerts);
  warnings.addEventListener('change', updateAlerts);
  day.addEventListener('change', updateOutlook);
  updateAlerts();
  updateOutlook();
  setInterval(() => {
    if (document.hidden) return;
    updateAlerts();
    updateOutlook();
  }, 120000);
}
