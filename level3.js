// Digital radial packet 16, NEXRAD Level III. Gate spacing is 250 m for
// super-resolution reflectivity, velocity and the three dual-pol products.
const scales = {
  B: ['dBZ', [-10,0,10,20,30,40,50,60,70], ['687699','4d82ce','38d7ff','30c67b','0d9035','fbd242','ef4836','c40e41','ee74ef']],
  S: ['kt', [-64,-50,-36,-26,-20,-10,-1,0,10,20,26,36,50,64,'RF'],
    ['6cdfff','3bfeba','22ef70','13bd4f','0f903f','196038','658777','aa9592','a62e35','df3538','ff6150','ff923e','ffce62','fff495','a563d4']],
  G: ['kt', [-60,-40,-20,-5,0,5,20,40,60], ['74eaff','23ff8c','15bd53','166542','919ba6','902831','ed3835','ff9953','fcf088']],
  C: ['CC', [0,.5,.7,.8,.9,.95,.98,1], ['555e7c','4baaea','26d69c','a4e445','fcdd47','f9583c','d557ce','ffeeff']],
  X: ['dB', [-4,-2,-1,0,1,2,3,4,6], ['6144bd','4583e2','6ddaff','a4aebd','33c985','d2e043','feaf38','ee4644','f278dd']],
  K: ['°/km', [-2,-1,0,.5,1,2,3,5,8], ['6736b1','5da1ec','929aaa','1cd3b6','36c43f','e4df2c','ff9421','fb3e42','ef69cd']]
};

// Product 56 uses run-length encoded radial packet AF1F and 1 km gates.
function decodeStormVelocity(header, offset) {
  const packet = offset + header.getUint32(offset+108)*2 + 16;
  if (header.getUint16(offset) !== 56 || header.getUint16(packet) !== 0xaf1f) {
    throw Error('Unsupported storm-relative velocity packet');
  }
  const gates = header.getUint16(packet+4);
  const count = header.getUint16(packet+12);
  if (gates !== 230 || count > 720 || !count) throw Error('Invalid SRV dimensions');
  const rays = new Array(3600);
  let cursor = packet+14;
  for (let i=0; i<count; i++) {
    const end = cursor + 6 + 2*header.getUint16(cursor);
    const angle = header.getUint16(cursor+2);
    const delta = header.getUint16(cursor+4);
    cursor += 6;
    const ray = new Uint8Array(gates);
    let gate = 0;
    while (cursor < end) {
      const run = header.getUint8(cursor++);
      const next = gate + (run >>> 4);
      ray.fill(run & 15, gate, next);
      gate = next;
    }
    if (gate !== gates || delta > 20) throw Error('Invalid SRV radial');
    for (let j=0; j<delta; j++) rays[(angle+j)%3600] = ray;
  }
  const [unit, , colors] = scales.S;
  const palette = new Uint32Array(16);
  const labels = colors.map((color, index) => {
    const code = index+1;
    const rgb = parseInt(color,16);
    palette[code] = 0xff000000 | ((rgb & 255)<<16) | (rgb & 0xff00) | (rgb>>>16);
    const threshold = header.getUint16(offset+60+code*2);
    if (threshold & 0x8000) return 'RF';
    return (threshold & 0x100 ? -1 : 1) * (threshold & 255);
  });
  return {rays, gates, palette, scale:[unit,labels,colors], gateKm:1,
    lat:header.getInt32(offset+20)/1000, lon:header.getInt32(offset+24)/1000,
    tilt:header.getInt16(offset+58)/10};
}

function decodeRadials(buffer, product) {
  const bytes = new Uint8Array(buffer);
  const header = new DataView(buffer);
  const start = bytes.indexOf(10) + 1;
  const offset = bytes.indexOf(10, start) + 1;
  if (!offset || header.getInt16(offset+18) !== -1) throw Error('Invalid Level III header');
  if (product === 'S') return decodeStormVelocity(header,offset);
  const length = header.getUint32(offset+102);
  if (!length || length > 4000000) throw Error('Unsupported Level III size');
  const bits = bzip2.array(bytes.subarray(offset+120));
  const block = new Int32Array(bzip2.header(bits)*100000);
  const raw = new Uint8Array(length);
  let cursor = 0, crc = 0;
  function write(byte) {
    if (cursor >= length) throw Error('Invalid scan size');
    raw[cursor++] = byte;
  }
  do {
    crc = bzip2.decompress(bits, write, block, block.length, crc);
  } while (crc !== null);
  const view = new DataView(raw.buffer);
  if (cursor !== length || view.getUint16(16) !== 16) throw Error('Invalid radial packet');
  const gates = view.getUint16(20);
  const radialCount = view.getUint16(28);
  const rays = new Array(3600);
  let pos = 30;
  for (let i = 0; i < radialCount; i++) {
    const size = view.getUint16(pos);
    const angle = view.getUint16(pos+2);
    const delta = view.getUint16(pos+4);
    const ray = raw.subarray(pos+6, pos+6+gates);
    for (let j=0; j<delta; j++) rays[(angle+j)%3600] = ray;
    pos += 6 + size;
  }
  const [, thresholds, colors] = scales[product];
  const palette = new Uint32Array(256);
  for (let code=2; code<256; code++) {
    let value;
    if (product === 'B' || product === 'G') {
      value = (header.getInt16(offset+60) + (code-2)*header.getInt16(offset+62))/10;
      if (product === 'G') value *= 1.943844;
    } else {
      if (code > header.getUint16(offset+70)) continue;
      value = (code-header.getFloat32(offset+64))/header.getFloat32(offset+60);
    }
    let index = thresholds.findLastIndex(t => value >= t);
    if (index < 0 && product === 'B') continue;
    const rgb = parseInt(colors[Math.max(0,index)],16);
    palette[code] = 0xff000000 | ((rgb & 255)<<16) | (rgb & 0xff00) | (rgb>>>16);
  }
  return {rays, gates, palette, gateKm:0.25, lat:header.getInt32(offset+20)/1000,
    lon:header.getInt32(offset+24)/1000, tilt:header.getInt16(offset+58)/10};
}

function radialLayer(scan, opacity) {
  const rad = Math.PI/180;
  const sinLat = Math.sin(scan.lat*rad), cosLat = Math.cos(scan.lat*rad);
  const layer = L.gridLayer({opacity, attribution:'NEXRAD via Unidata', keepBuffer:0});
  layer.createTile = function(coords) {
    const canvas = document.createElement('canvas');
    const size = window.devicePixelRatio > 1 ? 512 : 256;
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(size,size);
    const pixels = new Uint32Array(image.data.buffer);
    const step = 2*Math.PI/(size*2**coords.z);
    const sinLon = new Float64Array(size), cosLon = new Float64Array(size);
    for (let x=0;x<size;x++) {
      const delta = (coords.x*size+x+.5)*step-Math.PI-scan.lon*rad;
      sinLon[x] = Math.sin(delta);
      cosLon[x] = Math.cos(delta);
    }
    // Invert Web Mercator and sample each pixel at its range and bearing.
    const gatesPerRadian = 6371 / scan.gateKm;
    const limit = Math.cos(scan.gates/gatesPerRadian);
    for (let y=0;y<size;y++) {
      const lat = Math.atan(Math.sinh(Math.PI-(coords.y*size+y+.5)*step));
      const s = Math.sin(lat), c = Math.cos(lat);
      for (let x=0;x<size;x++) {
        const dot = sinLat*s+cosLat*c*cosLon[x];
        if (dot < limit) continue;
        const bearing = Math.atan2(c*sinLon[x],cosLat*s-sinLat*c*cosLon[x]);
        const ray = scan.rays[Math.floor(3600+bearing*10/rad)%3600];
        const gate = Math.floor(Math.acos(Math.min(1,dot))*gatesPerRadian);
        if (ray) pixels[y*size+x] = scan.palette[ray[gate]];
      }
    }
    ctx.putImageData(image,0,0);
    return canvas;
  };
  return layer;
}
