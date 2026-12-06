// For each ZIP: distance (km) from the ZIP's center to every fire perimeter (100+ ac, 2015–2023) within 30 km.
// 0 = center inside the perimeter. Output: {zip: [[fireYear, km], ...]} used by build_distance.py.
import fs from 'fs'; import * as d3 from 'd3'; import * as topojson from 'topojson-client';
const [zt, ft, out] = process.argv.slice(2);
const Z = JSON.parse(fs.readFileSync(zt)), F = JSON.parse(fs.readFileSync(ft));
const zips = topojson.feature(Z, Z.objects.zips).features;
const fires = topojson.feature(F, F.objects.fires).features.filter(f => f.properties.year >= 2015 && f.properties.year <= 2023);
const R = 6371, PAD = 0.4; // degrees of padding around a fire's box (~30+ km)
for (const f of fires) {
  f.b = d3.geoBounds(f);
  f.v = []; const walk = c => typeof c[0] === 'number' ? f.v.push(c) : c.forEach(walk); walk(f.geometry.coordinates);
}
const res = {};
for (const z of zips) {
  const c = d3.geoCentroid(z), out = [];
  for (const f of fires) {
    if (c[0] < f.b[0][0] - PAD || c[0] > f.b[1][0] + PAD || c[1] < f.b[0][1] - PAD || c[1] > f.b[1][1] + PAD) continue;
    let km;
    if (d3.geoContains(f, c)) km = 0;
    else { let m = Infinity; for (const v of f.v) { const d = d3.geoDistance(c, v); if (d < m) m = d; } km = m * R; }
    if (km <= 30) out.push([f.properties.year, +km.toFixed(2)]);
  }
  if (out.length) res[z.properties.zip] = out;
}
fs.writeFileSync(out, JSON.stringify(res)); console.log(Object.keys(res).length, 'zips within 30 km of a fire');
