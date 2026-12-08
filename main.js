/* Wildfire & insurance explorer: map, controls, tooltip, detail panel. */
(async function () {
  const W = 600, H = 700;
  const YEARS = d3.range(2015, 2024);
  const EMPTY = "#dde2e1";
  const CAUSES = {
    1: "Lightning", 2: "Equipment use", 3: "Smoking", 4: "Campfire", 5: "Debris burning",
    6: "Railroad", 7: "Arson", 8: "Playing with fire", 9: "Miscellaneous", 10: "Vehicle",
    11: "Power line", 12: "Firefighter training", 13: "Non-firefighter training", 14: "Unknown",
    15: "Structure", 16: "Aircraft", 18: "Escaped prescribed burn", 19: "Illegal campfire"
  };

  const scales = {
    premium: d3.scaleSequential(d3.interpolateLab("#e3e7f4", "#1c2766")).domain([800, 2600]).clamp(true),
    // change in non-renewal rate vs. the ZIP's own 2015–17 average, in percentage points
    change: d3.scaleDiverging(d3.piecewise(d3.interpolateLab, ["#7f909b", "#f3f5f4", "#9cc5c0", "#2f7f86", "#0d3b4a"]))
      .domain([-10, 0, 25]).clamp(true),
    nonrenewal: d3.scaleSequential(d3.piecewise(d3.interpolateLab, ["#eef4f2", "#9cc5c0", "#2f7f86", "#0d3b4a"])).domain([0, 40]).clamp(true)
  };
  const fmt$ = d => d == null || isNaN(d) ? "No data" : "$" + d3.format(",")(Math.round(d));
  const fmtPct = d => d == null || isNaN(d) ? "No data" : d.toFixed(1) + "%";

  const state = { layer: "fires", year: 2023, selected: null };
  let lastFireYear = 2023;
  let showBurned = false;   // outline ZIPs a fire burned into, from the callout button

  // ---------- load ----------
  const [zipTopo, countyTopo, statsRows, statewide, fireTopo, burnedZips] = await Promise.all([
    d3.json("data/ca_zips.topo.json"),
    d3.json("data/ca_counties.topo.json"),
    d3.csv("data/zip_stats.csv", d3.autoType),
    d3.json("data/statewide.json"),
    d3.json("data/fire_perimeters.topo.json").catch(() => null),
    // {zip: {year: share of ZIP area burned}} from scripts/find_burned_zips.mjs
    d3.json("data/burned_zips.json").catch(() => ({}))
  ]);
  document.getElementById("map-loading").remove();

  const zips = topojson.feature(zipTopo, zipTopo.objects.zips).features;
  const counties = topojson.feature(countyTopo, countyTopo.objects.ca_counties);
  const countyMesh = topojson.mesh(countyTopo, countyTopo.objects.ca_counties, (a, b) => a !== b);
  const outline = topojson.merge(countyTopo, countyTopo.objects.ca_counties.geometries);
  const fires = fireTopo ? topojson.feature(fireTopo, fireTopo.objects.fires).features
    .filter(f => f.properties.year >= 2015 && f.properties.year <= 2023) : [];

  const stats = new Map();
  for (const r of statsRows) {
    const z = String(r.zip).padStart(5, "0");
    if (!stats.has(z)) stats.set(z, { county: r.county, years: new Map() });
    stats.get(z).years.set(+r.year, r);
  }
  // each ZIP's pre-fire-era baseline (mean 2015–17 rate), and the statewide rate per year
  for (const info of stats.values()) {
    const b = [2015, 2016, 2017].map(y => info.years.get(y)?.nonrenewal_rate).filter(v => v != null);
    info.baseline = b.length ? d3.mean(b) : null;
  }
  const stateRate = new Map(d3.rollups(statsRows, v => 100 * d3.sum(v, r => r.nr) / d3.sum(v, r => r.expiring), r => r.year));
  const fmtPts = d => d == null || isNaN(d) ? "No data" : (d > 0 ? "+" : d < 0 ? "−" : "") + Math.abs(d).toFixed(1) + " pts";
  const zipById = new Map(zips.map(f => [f.properties.zip, f]));

  // ---------- map ----------
  const projection = d3.geoConicEqualArea().parallels([34, 40.5]).rotate([120, 0])
    .fitExtent([[12, 12], [W - 12, H - 12]], counties);
  const path = d3.geoPath(projection);

  const svg = d3.select("#map").attr("viewBox", `0 0 ${W} ${H}`);
  // diagonal hatch for past burn scars, so they stay visible on top of the color layers
  const hatch = svg.append("defs").append("pattern").attr("id", "burn-hatch")
    .attr("patternUnits", "userSpaceOnUse").attr("width", 4).attr("height", 4)
    .attr("patternTransform", "rotate(45)");
  hatch.append("rect").attr("width", 4).attr("height", 4).attr("fill", "#c2410c").attr("fill-opacity", 0.12);
  hatch.append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 4)
    .attr("stroke", "#c2410c").attr("stroke-width", 1.2).attr("stroke-opacity", 0.65);
  const root = svg.append("g");
  root.append("path").datum(outline).attr("fill", "#f5f7f6").attr("d", path);
  const gZips = root.append("g");
  root.append("path").datum(countyMesh).attr("class", "county-mesh").attr("d", path);
  const gFires = root.append("g");
  root.append("path").datum(outline).attr("class", "state-outline").attr("d", path);

  zips.forEach(f => { f.bounds = path.bounds(f); });
  fires.forEach(f => { f.bounds = path.bounds(f); });

  const zipPaths = gZips.selectAll("path").data(zips).join("path")
    .attr("class", "zip").attr("d", path)
    .on("pointermove", onHover).on("pointerleave", hideTip)
    .on("click", (e, d) => select(d.properties.zip, { zoom: true }));

  const firePaths = gFires.selectAll("path").data(fires).join("path")
    .attr("class", "fire").attr("d", path);

  const zoom = d3.zoom().scaleExtent([1, 14]).translateExtent([[0, 0], [W, H]])
    .on("zoom", e => {
      root.attr("transform", e.transform);
      // keep hatch stripes the same on-screen width at any zoom level
      hatch.attr("patternTransform", `rotate(45) scale(${1 / e.transform.k})`);
    });
  svg.call(zoom);
  d3.select("#reset-view").on("click", () => svg.transition().duration(600).call(zoom.transform, d3.zoomIdentity));

  function zoomTo(f) { zoomToBounds(f.bounds); }
  // fit a box (in map pixels) to ~22% of the view, never closer than maxK
  function zoomToBounds([[x0, y0], [x1, y1]], maxK = 6) {
    const k = Math.min(maxK, 0.22 / Math.max((x1 - x0) / W, (y1 - y0) / H));
    const t = d3.zoomIdentity.translate(W / 2, H / 2).scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
    svg.transition().duration(750).call(zoom.transform, t);
  }

  // ---------- rendering ----------
  // 2015–17 is the baseline for the "change" layer, so change is only shown from 2018 on
  // (comparing 2016 with an average that includes 2016 would be circular).
  const BASELINE_END = 2017;
  // one-line definition under the layer buttons, so the short button names stay clear
  const LAYER_HINTS = {
    fires: "Fires from 2015 to the selected year, with that year’s fires brightest.",
    nonrenewal: "Share of each ZIP’s policies up for renewal that were not renewed that year.",
    change: "How far each ZIP’s non-renewal rate rose above its own 2015–17 average. Darker teal = bigger rise."
  };
  const inBaseline = (layer, year) => layer === "change" && year <= BASELINE_END;

  function value(zip, year, layer) {
    const r = stats.get(zip)?.years.get(year);
    if (!r) return null;
    if (layer === "change") {
      if (year <= BASELINE_END) return null;
      const b = stats.get(zip).baseline;
      return r.nonrenewal_rate == null || b == null ? null : r.nonrenewal_rate - b;
    }
    return r.nonrenewal_rate;
  }

  function render(animate = true) {
    const { layer, year } = state;
    const t = animate ? d3.transition().duration(550) : null;
    const fill = d => {
      if (layer === "fires" || inBaseline(layer, year)) return "#e7ebea";
      const v = value(d.properties.zip, year, layer);
      return v == null ? EMPTY : scales[layer](v);
    };
    (t ? zipPaths.transition(t) : zipPaths).attr("fill", fill);

    const isNow = d => d.properties.year === year;
    const onColor = layer !== "fires";   // change / non-renewal layers
    firePaths
      .attr("display", d => d.properties.year <= year ? null : "none")
      // past fires: solid soft fill on the fire layer, hatched scar on the color layers
      .attr("fill", d => isNow(d) ? "#c2410c" : onColor ? "url(#burn-hatch)" : "#f0b497")
      .attr("fill-opacity", d => isNow(d) ? (onColor ? 0.35 : 0.85) : (onColor ? 1 : 0.6))
      .attr("stroke", d => onColor ? (isNow(d) ? "#7c2d12" : "#c2410c") : "none")
      .attr("stroke-width", d => isNow(d) ? 1.6 : 0.8)
      .attr("stroke-opacity", d => isNow(d) ? 1 : 0.8)
      .attr("vector-effect", "non-scaling-stroke");
    firePaths.filter(isNow).raise();

    // flash the fires that are new this year so the eye catches them
    if (animate && year !== lastFireYear) {
      firePaths.filter(isNow)
        .attr("stroke", "#7c2d12").attr("stroke-width", 5).attr("stroke-opacity", 1)
        .transition().duration(900)
        .attr("stroke-width", onColor ? 1.6 : 0).attr("stroke-opacity", onColor ? 1 : 0);
    }
    lastFireYear = year;

    zipPaths.classed("is-selected", d => d.properties.zip === state.selected);
    zipPaths.filter(".is-selected").raise();
    zipPaths.classed("is-burned", d => showBurned && burnedBy(d.properties.zip, year));
    if (showBurned) zipPaths.filter(".is-burned").raise();
    zipPaths.filter(".is-selected").raise();
    drawLegend();
    drawFinding();
    document.getElementById("layer-hint").textContent = LAYER_HINTS[layer];
    if (state.selected) drawDetail(state.selected);

  }

  function drawLegend() {
    const el = d3.select("#legend").html("");
    const w = 280;
    if (state.layer === "fires") {
      const svgL = el.append("svg").attr("viewBox", `0 0 ${w} 58`).attr("width", w).style("max-width", "100%");
      svgL.append("text").attr("class", "legend-title").attr("y", 13).text("Fire perimeters, 100+ acres");
      if (!fires.length) {
        el.append("p").attr("class", "hint is-error")
          .text("Fire perimeter file not found. Run scripts/prepare_fires.sh to create data/fire_perimeters.topo.json.");
        svgL.attr("viewBox", `0 0 ${w} 20`);
        return;
      }
      [["#c2410c", `Burned in ${state.year}`], ["#f0b497", `Burned 2015–${state.year - 1}`]].forEach(([c, label], i) => {
        const g = svgL.append("g").attr("transform", `translate(${i * 135},28)`);
        g.append("rect").attr("width", 18).attr("height", 14).attr("fill", c);
        g.append("text").attr("x", 24).attr("y", 11).text(label);
      });
      const n = fires.filter(f => f.properties.year === state.year);
      const acres = d3.sum(n, f => f.properties.acres);
      el.append("p").attr("class", "hint")
        .text(`${n.length} mapped fires in ${state.year}, about ${d3.format(",")(Math.round(acres / 1000) * 1000)} acres.`);
      return;
    }
    const s = scales[state.layer];
    const dom = s.domain(), d0 = dom[0], d1 = dom[dom.length - 1];
    if (inBaseline(state.layer, state.year)) {
      el.append("p").attr("class", "legend-title").style("margin", "0 0 .3rem").style("font-weight", 700)
        .text(`${state.year} is part of the 2015–17 baseline`);
      el.append("p").attr("class", "hint").style("margin", 0)
        .text("This layer compares each ZIP with its own 2015–17 average, so there is no change to show yet. Move the slider to 2018 or later.");
      return;
    }
    const svgL = el.append("svg").attr("viewBox", `0 0 ${w} 90`).attr("width", w).style("max-width", "100%");
    // fire key under the color ramp
    [[`Burned in ${state.year}`, "#c2410c", 0.35, "#7c2d12"],
     [state.year > 2015 ? `Burn scars 2015–${state.year - 1}` : "Earlier burn scars", "url(#burn-hatch-l)", 1, "#c2410c"]]
      .forEach(([label, fill, op, stroke], i) => {
        const g = svgL.append("g").attr("transform", `translate(${i * 120},70)`);
        g.append("rect").attr("width", 16).attr("height", 12).attr("fill", fill).attr("fill-opacity", op)
          .attr("stroke", stroke).attr("stroke-width", 1.2);
        g.append("text").attr("x", 21).attr("y", 10).text(label);
      });
    const lp = svgL.append("defs").append("pattern").attr("id", "burn-hatch-l")
      .attr("patternUnits", "userSpaceOnUse").attr("width", 4).attr("height", 4).attr("patternTransform", "rotate(45)");
    lp.append("rect").attr("width", 4).attr("height", 4).attr("fill", "#c2410c").attr("fill-opacity", 0.12);
    lp.append("line").attr("y2", 4).attr("stroke", "#c2410c").attr("stroke-width", 1.2).attr("stroke-opacity", 0.65);
    svgL.append("text").attr("class", "legend-title").attr("y", 13)
      .text(state.layer === "change" ? `Increase in non-renewal rate vs. 2015–17, ${state.year}` : `Share of policies not renewed, ${state.year}`);
    const id = "grad-" + state.layer;
    const grad = svgL.append("defs").append("linearGradient").attr("id", id);
    d3.range(0, 1.01, 0.1).forEach(t => grad.append("stop").attr("offset", t).attr("stop-color", s(d0 + t * (d1 - d0))));
    svgL.append("rect").attr("x", 0).attr("y", 22).attr("width", w - 70).attr("height", 12).attr("fill", `url(#${id})`);
    const x = d3.scaleLinear().domain([d0, d1]).range([0, w - 70]);
    svgL.append("g").attr("transform", "translate(0,36)")
      .call(d3.axisBottom(x).ticks(4).tickSize(4).tickFormat(state.layer === "change" ? d => (d > 0 ? "+" : "") + d + " pts" : d => d + "%"))
      .call(a => a.select(".domain").remove());
    svgL.append("rect").attr("x", w - 58).attr("y", 22).attr("width", 12).attr("height", 12).attr("fill", EMPTY);
    svgL.append("text").attr("x", w - 42).attr("y", 32).text("No data");
  }

  // ---------- key finding callout ----------
  // did a fire burn into this ZIP in 2015..year?
  function burnedBy(zip, year) {
    const b = burnedZips[zip];
    return !!b && Object.keys(b).some(y => +y <= year);
  }
  // burned-vs-not comparison for every year (computed once): "burned" = a fire reached the ZIP in 2015..that year
  const zipOf = r => String(r.zip).padStart(5, "0");
  const gapByYear = YEARS.map(year => {
    const rows = statsRows.filter(r => r.year === year && r.nonrenewal_rate != null);
    const isB = r => burnedBy(zipOf(r), year);
    const burned = rows.filter(isB), other = rows.filter(r => !isB(r));
    const top = rows.slice().sort((a, b) => b.nonrenewal_rate - a.nonrenewal_rate).slice(0, 50);
    return {
      year, n: burned.length,
      burned: burned.length ? d3.mean(burned, r => r.nonrenewal_rate) : null,
      other: d3.mean(other, r => r.nonrenewal_rate),
      share: burned.length / rows.length,
      topShare: top.filter(isB).length / top.length
    };
  });

  function drawFinding() {
    const g0 = gapByYear.find(g => g.year === state.year);
    const el = d3.select("#finding").html("");
    if (!g0) return;
    const pct = v => v.toFixed(1) + "%";
    const gap = g0.burned == null ? 0 : g0.burned - g0.other;
    el.append("p").attr("class", "finding-kicker").text("Burned vs. unburned ZIPs");
    if (g0.burned == null || g0.n < 30) {
      el.append("p").text(`In ${g0.year}, too few ZIPs had burned yet to compare.`);
    } else if (gap < 0.5) {
      el.append("p").html(`In ${g0.year}, ZIPs a fire had reached since 2015 had about the same non-renewal rate as others ` +
        `(<strong class="ember">${pct(g0.burned)}</strong> vs. <strong>${pct(g0.other)}</strong>).` +
        (g0.year < 2019 ? " That changes after the 2018 Camp Fire." : ""));
    } else {
      el.append("p").html(`In ${g0.year}, ZIPs a fire had reached since 2015 averaged <strong class="ember">${pct(g0.burned)}</strong> ` +
        `non-renewals vs. <strong>${pct(g0.other)}</strong> elsewhere. Of the 50 ZIPs with the highest rates, ` +
        `<strong class="ember">${Math.round(g0.topShare * 50)}</strong> had burned, though only about ` +
        `1 in ${Math.round(1 / g0.share)} ZIPs has.`);
    }

    // two-line chart, all years, current year marked
    const w = 270, h = 92, m = { t: 8, r: 64, b: 18, l: 30 };
    const svgF = el.append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("width", w).style("max-width", "100%")
      .attr("role", "img").attr("aria-label", "Average non-renewal rate in burned vs. unburned ZIPs, 2015 to 2023");
    const pts = gapByYear.filter(g => g.burned != null && g.n >= 30);
    const x = d3.scaleLinear().domain([2015, 2023]).range([m.l, w - m.r]);
    const y = d3.scaleLinear().domain([8, Math.max(15, d3.max(pts, g => g.burned))]).nice().range([h - m.b, m.t]);
    svgF.append("g").attr("transform", `translate(0,${h - m.b})`)
      .call(d3.axisBottom(x).tickValues([2015, 2019, 2023]).tickFormat(d3.format("d")).tickSize(3))
      .call(a => a.select(".domain").attr("stroke", "#cfd6d8"));
    svgF.append("g").attr("transform", `translate(${m.l},0)`)
      .call(d3.axisLeft(y).ticks(3).tickFormat(d => d + "%").tickSize(3)).call(a => a.select(".domain").remove());
    svgF.append("line").attr("x1", x(state.year)).attr("x2", x(state.year)).attr("y1", m.t).attr("y2", h - m.b)
      .attr("stroke", "#1d2b33").attr("stroke-dasharray", "2 2");
    [["burned", "#c2410c", "Burned"], ["other", "#7f909b", "Not burned"]].forEach(([k, c, label]) => {
      const data = k === "burned" ? pts : gapByYear;
      svgF.append("path").datum(data).attr("fill", "none").attr("stroke", c).attr("stroke-width", 2)
        .attr("d", d3.line().x(g => x(g.year)).y(g => y(g[k])));
      const cur = data.find(g => g.year === state.year);
      if (cur) svgF.append("circle").attr("cx", x(cur.year)).attr("cy", y(cur[k])).attr("r", 3).attr("fill", c);
      const last = data[data.length - 1];
      svgF.append("text").attr("class", "series").attr("fill", c).style("fill", c)
        .attr("x", x(last.year) + 5).attr("y", y(last[k]) + (k === "burned" ? -2 : 9)).text(label);
    });

    el.append("button").attr("type", "button").attr("class", "link-btn")
      .attr("aria-pressed", showBurned)
      .text(showBurned ? "Hide burned ZIPs" : "Outline burned ZIPs on the map")
      .on("click", () => { showBurned = !showBurned; render(false); });
  }

  // ---------- tooltip ----------
  const tip = d3.select("#tooltip");
  const wrap = document.querySelector(".map-wrap");

  function onHover(event, d) {
    const z = d.properties.zip;
    const info = stats.get(z);
    const r = info?.years.get(state.year);
    tip.attr("hidden", null).html(`
      <h3>${z}${info?.county ? `, ${info.county} County` : ""}</h3>
      <dl>
        <dt>Not renewed (${state.year})</dt><dd>${fmtPct(r?.nonrenewal_rate)}</dd>
        <dt>State rate</dt><dd>${fmtPct(stateRate.get(state.year))}</dd>
        <dt>vs. 2015–17 here</dt><dd>${state.year <= BASELINE_END ? "Baseline year" : fmtPts(value(z, state.year, "change"))}</dd>
        <dt>Policies up for renewal</dt><dd>${r?.expiring != null ? d3.format(",")(r.expiring) : "No data"}</dd>
      </dl>
      <svg class="spark" viewBox="0 0 230 44" width="100%"></svg>`);
    if (info) sparkline(tip.select(".spark"), info);
    const [px, py] = d3.pointer(event, wrap);
    const tw = 250, th = tip.node().offsetHeight;
    const left = px + 16 + tw > wrap.clientWidth ? px - tw - 12 : px + 16;
    const top = Math.max(8, Math.min(py - 20, wrap.clientHeight - th - 8));
    tip.style("left", left + "px").style("top", top + "px");
  }
  function hideTip() { tip.attr("hidden", true); }

  function sparkline(sel, info) {
    const pts = YEARS.map(y => ({ y, v: info.years.get(y)?.nonrenewal_rate })).filter(p => p.v != null);
    if (pts.length < 2) return;
    const x = d3.scaleLinear().domain([2015, 2023]).range([4, 200]);
    const y = d3.scaleLinear().domain([0, Math.max(20, d3.max(pts, p => p.v))]).range([36, 4]);
    sel.append("path").datum(pts).attr("fill", "none").attr("stroke", "#1f6f78").attr("stroke-width", 1.8)
      .attr("d", d3.line().x(p => x(p.y)).y(p => y(p.v)));
    const cur = pts.find(p => p.y === state.year);
    if (cur) sel.append("circle").attr("cx", x(cur.y)).attr("cy", y(cur.v)).attr("r", 3.5).attr("fill", "#1f6f78");
    sel.append("text").attr("x", 206).attr("y", 40).attr("font-size", 10).attr("fill", "#56646c").text("2023");
    sel.append("text").attr("x", 0).attr("y", 44).attr("font-size", 10).attr("fill", "#56646c").text("Non-renewals since 2015");
  }

  // ---------- detail panel ----------
  function drawDetail(z) {
    const info = stats.get(z);
    const f = zipById.get(z);
    const el = d3.select("#detail").html("");
    el.append("h3").text(`ZIP ${z}`);
    el.append("p").attr("class", "sub").text(info?.county ? `${info.county} County` : "County unknown");

    if (!info) {
      el.append("p").attr("class", "hint").text("CDI reports no renewal data for this ZIP.");
    } else {
      const r = info.years.get(state.year);
      const ch = value(z, state.year, "change");
      el.append("p").html(r?.nonrenewal_rate == null
        ? `Too few policies here in ${state.year} for a reliable rate.`
        : `In ${state.year}, <strong>${fmtPct(r.nonrenewal_rate)}</strong> of policies up for renewal here were not renewed ` +
          `(state: ${fmtPct(stateRate.get(state.year))})` +
          (ch != null ? `, <strong>${fmtPts(ch)}</strong> compared with this ZIP’s 2015–17 average.` : "."));

      el.append("h4").text("Non-renewal rate vs. state rate, 2015–2023");
      lineChart(el, YEARS.map(y => ({ x: y, v: info.years.get(y)?.nonrenewal_rate })),
        YEARS.map(y => ({ x: y, v: stateRate.get(y) })), "#1f6f78", d => d + "%");
    }

    el.append("h4").text("Fires that reached or came near this ZIP, 2015–2023");
    if (!fires.length) {
      el.append("p").attr("class", "hint").text("Add the fire perimeter file to list nearby fires.");
      return;
    }
    const [[a0, b0], [a1, b1]] = f.bounds;
    const near = fires.filter(fi => {
      const [[c0, d0], [c1, d1]] = fi.bounds;
      return c0 <= a1 && c1 >= a0 && d0 <= b1 && d1 >= b0;
    }).sort((p, q) => q.properties.year - p.properties.year || q.properties.acres - p.properties.acres);
    if (!near.length) { el.append("p").attr("class", "hint").text("None on record."); return; }
    el.append("ul").attr("class", "fire-list").selectAll("li").data(near).join("li").html(d =>
      `<span>${d.properties.name || "Unnamed"} (${d.properties.year})</span>` +
      `<span>${d3.format(",")(d.properties.acres)} ac, ${CAUSES[d.properties.cause] || "cause unknown"}</span>`);
  }

  function lineChart(parent, series, ref, color, tickFmt) {
    const w = 300, h = 116, m = { t: 10, r: 8, b: 22, l: 44 };
    const pts = series.filter(p => p.v != null);
    if (pts.length < 2) { parent.append("p").attr("class", "hint").text("Not enough data to chart."); return; }
    const all = pts.concat(ref || []);
    const x = d3.scaleLinear().domain([2015, 2023]).range([m.l, w - m.r]);
    const y = d3.scaleLinear().domain([0, d3.max(all, p => p.v) * 1.1]).nice().range([h - m.b - 6, m.t]);
    const s = parent.append("svg").attr("viewBox", `0 0 ${w} ${h}`);
    s.append("g").attr("transform", `translate(0,${h - m.b})`)
      .call(d3.axisBottom(x).tickValues([2015, 2017, 2019, 2021, 2023]).tickFormat(d3.format("d")).tickSize(3))
      .call(a => a.select(".domain").attr("stroke", "#cfd6d8"));
    s.append("g").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(3).tickFormat(tickFmt).tickSize(3))
      .call(a => a.select(".domain").remove());
    const line = d3.line().x(p => x(p.x)).y(p => y(p.v));
    if (ref) s.append("path").datum(ref).attr("fill", "none").attr("stroke", "#a7b1b5").attr("stroke-dasharray", "4 3").attr("d", line);
    s.append("path").datum(pts).attr("fill", "none").attr("stroke", color).attr("stroke-width", 2).attr("d", line);
    s.append("line").attr("x1", x(state.year)).attr("x2", x(state.year)).attr("y1", m.t).attr("y2", h - m.b)
      .attr("stroke", "#c2410c").attr("stroke-width", 1);
    if (ref) s.append("text").attr("x", w - m.r).attr("y", y(ref[ref.length - 1].v) - 8).attr("text-anchor", "end").text("State avg.");
  }

  // ---------- selection ----------
  function select(z, { zoom: doZoom } = {}) {
    const f = zipById.get(z);
    if (!f) return false;
    state.selected = z;
    if (doZoom) zoomTo(f);
    render(false);
    return true;
  }

  // ---------- controls ----------
  d3.selectAll('input[name="layer"]').on("change", e => { state.layer = e.target.value; render(); });

  // year slider + play
  const slider = document.getElementById("year-slider");
  const yearOut = document.getElementById("year-out");
  const playBtn = document.getElementById("play");
  let playTimer = null;
  function setYear(y, animate = true) {
    state.year = y;
    slider.value = y;
    paintSlider();
    yearOut.textContent = y;
    render(animate);
  }
  function stopPlay() {
    clearInterval(playTimer); playTimer = null;
    playBtn.textContent = "▶ Play";
  }
  // fill the track up to the thumb (custom slider styling, same in every browser)
  function paintSlider() {
    const pct = (slider.value - slider.min) / (slider.max - slider.min) * 100;
    slider.style.setProperty("--pct", pct + "%");
  }
  paintSlider();
  slider.addEventListener("input", () => { stopPlay(); setYear(+slider.value); });
  playBtn.addEventListener("click", () => {
    if (playTimer) return stopPlay();
    playBtn.textContent = "❚❚ Pause";
    // the change layer has nothing to show before 2018, so it plays from there
    setYear(state.layer === "change" ? BASELINE_END + 1 : 2015, false);
    playTimer = setInterval(() => {
      if (state.year >= 2023) return stopPlay();
      setYear(state.year + 1);
    }, 1100);
  });
  d3.select("#zip-list").selectAll("option").data([...zipById.keys()].sort()).join("option").attr("value", d => d);
  const msg = d3.select("#zip-msg");
  d3.select("#zip-form").on("submit", e => {
    e.preventDefault();
    const z = document.getElementById("zip-input").value.trim();
    if (!/^\d{5}$/.test(z)) { msg.classed("is-error", true).text("Enter a 5-digit ZIP code."); return; }
    if (!select(z, { zoom: true })) {
      msg.classed("is-error", true).text(`ZIP ${z} isn’t on this map. Check the number, or try a nearby ZIP.`);
      return;
    }
    const c = stats.get(z)?.county;
    msg.classed("is-error", false).text(`Showing ${z}${c ? `, ${c} County` : ""}.`);
  });

  // story chart → open that ZIP in the Explore tab
  drawStoryCharts(statewide, z => {
    setView("explore");
    document.getElementById("zip-input").value = z;
    select(z, { zoom: true });
  });

  // ---------- scrollytelling tour ----------
  // Each step in the right-hand column sets the map; steps fire as they cross the middle of the screen.
  const unionBounds = zips => {
    const fs = zips.map(z => zipById.get(z)).filter(Boolean);
    return [[d3.min(fs, f => f.bounds[0][0]), d3.min(fs, f => f.bounds[0][1])],
            [d3.max(fs, f => f.bounds[1][0]), d3.max(fs, f => f.bounds[1][1])]];
  };
  const STEPS = {
    before:    { layer: "fires",      year: 2017 },
    camp:      { layer: "fires",      year: 2018, zoom: ["95969", "95954", "95978", "95916"], maxK: 4 },
    paradise:  { layer: "change",     year: 2019, select: "95969", zoom: ["95969", "95954"], maxK: 4.5 },
    magalia:   { layer: "change",     year: 2023, select: "95954", zoom: ["95969", "95954"], maxK: 4.5 },
    statewide: { layer: "nonrenewal", year: 2023, burned: true },
    risk:      { layer: "change",     year: 2023, select: "95379", zoom: ["95379"], maxK: 3 },
    explore:   { layer: "change",     year: 2023 }
  };
  function applyStep(name) {
    const s = STEPS[name];
    if (!s) return;
    stopPlay();
    state.layer = s.layer;
    document.querySelector(`input[name="layer"][value="${s.layer}"]`).checked = true;
    state.year = s.year; slider.value = s.year; yearOut.textContent = s.year; paintSlider();
    showBurned = !!s.burned;
    state.selected = s.select || null;
    if (!state.selected) d3.select("#detail").html(
      '<p class="detail-empty">Hover a ZIP for a quick read, or click one to pin its history here.</p>');
    if (s.zoom) zoomToBounds(unionBounds(s.zoom), s.maxK);
    else svg.transition().duration(750).call(zoom.transform, d3.zoomIdentity);
    render(true);
  }
  const tourOn = !window.matchMedia("(max-width: 900px)").matches;   // tour is hidden on narrow screens
  let current = null;
  function resetTour() { current = null; }   // the observer re-applies the visible step
  if (tourOn) {
    const steps = document.querySelectorAll("#tour .step");
    const io = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const name = e.target.dataset.step;
        if (name === current) continue;
        current = name;
        steps.forEach(st => st.classList.toggle("is-active", st === e.target));
        applyStep(name);
      }
    }, { rootMargin: "-50% 0px -50% 0px" });   // a step is "on" while it crosses the middle line
    steps.forEach(st => io.observe(st));
    steps[0].classList.add("is-active");
    // start in the first step's state
    Object.assign(state, { layer: STEPS.before.layer, year: STEPS.before.year });
    document.querySelector('input[name="layer"][value="fires"]').checked = true;
    slider.value = state.year; yearOut.textContent = state.year; paintSlider();
  }
  // ---------- in-page tabs: "The story" / "Explore any ZIP" ----------
  // The map is shared; tabs swap what sits beside it. In the story the legend rides on the pinned map.
  const legendEl = document.getElementById("legend");
  const legendHome = legendEl.nextElementSibling;          // the finding callout follows it in the panel
  const legendSlot = document.getElementById("legend-slot");
  function setView(view, { scroll = true } = {}) {
    document.body.dataset.view = view;
    document.querySelectorAll(".view-tabs [role=tab]").forEach(b => b.setAttribute("aria-selected", b.dataset.view === view));
    document.getElementById("explorer").setAttribute("aria-labelledby", "tab-" + view);
    if (view === "story") legendSlot.appendChild(legendEl);
    else legendHome.parentNode.insertBefore(legendEl, legendHome);
    if (view === "explore") {
      if (location.hash !== "#explore") history.replaceState(null, "", "#explore");
      applyStep("explore");                  // start exploring from the 2023 statewide view
    } else {
      if (location.hash) history.replaceState(null, "", location.pathname + location.search);
      resetTour();                           // re-sync the map to whichever step is on screen
    }
    // Explore opens with its intro paragraph above the tabs in view; the story scrolls to the tabs
    if (scroll) document.querySelector(view === "explore" ? ".explore-intro" : ".view-tabs")
      .scrollIntoView({ behavior: "smooth", block: "start" });
  }
  d3.selectAll(".view-tabs [role=tab]").on("click", e => setView(e.currentTarget.dataset.view));
  d3.selectAll(".go-explore").on("click", e => { e.preventDefault(); setView("explore"); });
  window.addEventListener("hashchange", () => setView(location.hash === "#explore" ? "explore" : "story"));

  // open on Explore for #explore links and on narrow screens (the tour needs the side-by-side layout)
  setView(location.hash === "#explore" || !tourOn ? "explore" : "story", { scroll: false });
  render(false);
})().catch(err => {
  console.error(err);
  const el = document.getElementById("map-loading");
  if (el) el.textContent = "The map data didn’t load. Serve the site over HTTP (GitHub Pages or `python -m http.server`), not by opening the file directly.";
});