// For each ZIP, which years did a fire (100+ ac) burn into it? Test: >=1% of sampled ZIP points inside a fire.
import fs from 'fs'; import * as d3 from 'd3'; import * as topojson from 'topojson-client';
const [zt, ft, out] = process.argv.slice(2);
const Z = JSON.parse(fs.readFileSync(zt)), F = JSON.parse(fs.readFileSync(ft));
const zips = topojson.feature(Z, Z.objects.zips).features, fires = topojson.feature(F, F.objects.fires).features.filter(f=>f.properties.year>=2015&&f.properties.year<=2023);
const bb = f => d3.geoBounds(f); fires.forEach(f => f.b = bb(f));
const res = {};
for (const z of zips) {
  const [[x0,y0],[x1,y1]] = bb(z); const cand = fires.filter(f => !(f.b[1][0]<x0||f.b[0][0]>x1||f.b[1][1]<y0||f.b[0][1]>y1));
  if (!cand.length) continue;
  const pts=[]; const n=24; for(let i=0;i<n;i++)for(let j=0;j<n;j++){const p=[x0+(i+.5)*(x1-x0)/n,y0+(j+.5)*(y1-y0)/n]; if(d3.geoContains(z,p))pts.push(p);}
  if(!pts.length) continue;
  const yrs={};
  for (const f of cand){ const k=pts.filter(p=>d3.geoContains(f,p)).length; if(k/pts.length>=0.01){const y=f.properties.year; yrs[y]=Math.max(yrs[y]||0,+(k/pts.length).toFixed(3));} }
  if(Object.keys(yrs).length) res[z.properties.zip]=yrs;
}
fs.writeFileSync(out, JSON.stringify(res)); console.log(Object.keys(res).length,'burned zips of',zips.length);
