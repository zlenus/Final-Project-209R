// Intro animation: a home-buying checklist that gets interrupted by fire risk.
// Plays once when the card scrolls into view; "Replay" runs it again.
// Uses the statewide premium series from data/statewide.json (CDI).
(async function () {
  const root = d3.select("#intro-anim");
  if (root.empty()) return;

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const statewide = await d3.json("data/statewide.json");
  const series = statewide.premiums.filter(d => d.year >= 2015 && d.year <= 2023);
  const first = series[0], last = series[series.length - 1];
  const rise = Math.round((last.value / first.value - 1) * 100);
  const nonrenewed2023 = statewide.policies.find(d => d.year === 2023)?.nonrenewals;   // thousands
  const fmt$ = d3.format("$,.0f");

  // ---------- build the card ----------
  const head = root.append("div").attr("class", "ia-head");
  head.append("span").attr("class", "ia-title").text("Home search checklist");
  const replay = head.append("button").attr("type", "button").attr("class", "ia-replay").text("↻ Replay");

  const items = ["Price of the house", "School quality", "Neighborhood safety", "Community activity", "Shopping nearby"];
  const list = root.append("ul").attr("class", "ia-list");
  const rows = list.selectAll("li.ia-check").data(items).join("li").attr("class", "ia-item ia-check");
  const box = rows.append("svg").attr("class", "ia-box").attr("viewBox", "0 0 18 18").attr("aria-hidden", true);
  box.append("rect").attr("x", 1).attr("y", 1).attr("width", 16).attr("height", 16).attr("rx", 3);
  box.append("path").attr("d", "M4.5 9.5 L7.8 12.5 L13.5 5.8");
  rows.append("span").text(d => d);

  const fire = list.append("li").attr("class", "ia-item ia-fire");
  fire.append("span").attr("class", "ia-q").attr("aria-hidden", true).text("?");
  fire.append("span").html('Fire risk &amp; insurance <span class="ia-flame" aria-hidden="true">🔥</span>');

  // premium chart (D3)
  const chart = root.append("div").attr("class", "ia-chart");
  const ch = chart.append("div").attr("class", "ia-chart-head");
  const left = ch.append("div");
  left.append("div").attr("class", "ia-chart-label").text("Average CA homeowner premium");
  const price = left.append("div").attr("class", "ia-price");
  const priceNum = price.append("span").text(fmt$(first.value));
  const priceYear = price.append("small").text(first.year);
  const badge = price.append("span").attr("class", "ia-badge").text(`+${rise}%`);

  const W = 300, H = 92, m = { t: 8, r: 8, b: 18, l: 8 };
  const svg = chart.append("svg").attr("class", "ia-svg").attr("viewBox", `0 0 ${W} ${H}`).attr("aria-hidden", true);
  const x = d3.scaleLinear().domain([first.year, last.year]).range([m.l, W - m.r]);
  const y = d3.scaleLinear().domain([900, d3.max(series, d => d.value) * 1.04]).range([H - m.b, m.t]);
  const grad = svg.append("defs").append("linearGradient").attr("id", "ia-grad").attr("x1", 0).attr("x2", 0).attr("y1", 0).attr("y2", 1);
  grad.append("stop").attr("offset", "0%").attr("stop-color", "#c2410c").attr("stop-opacity", .28);
  grad.append("stop").attr("offset", "100%").attr("stop-color", "#c2410c").attr("stop-opacity", 0);
  const clip = svg.append("clipPath").attr("id", "ia-clip").append("rect")
    .attr("x", 0).attr("y", 0).attr("height", H).attr("width", 0);
  svg.append("path").datum(series).attr("clip-path", "url(#ia-clip)").attr("fill", "url(#ia-grad)")
    .attr("d", d3.area().x(d => x(d.year)).y0(H - m.b).y1(d => y(d.value)).curve(d3.curveMonotoneX));
  const line = svg.append("path").datum(series).attr("fill", "none").attr("stroke", "#c2410c").attr("stroke-width", 2.5)
    .attr("stroke-linecap", "round").attr("d", d3.line().x(d => x(d.year)).y(d => y(d.value)).curve(d3.curveMonotoneX));
  const len = line.node().getTotalLength();
  const dot = svg.append("circle").attr("r", 4).attr("fill", "#c2410c").attr("stroke", "#fff").attr("stroke-width", 1.5);
  svg.append("line").attr("x1", m.l).attr("x2", W - m.r).attr("y1", H - m.b).attr("y2", H - m.b).attr("stroke", "#cfd6d8");
  [first.year, 2017, 2019, 2021, last.year].forEach(yr =>
    svg.append("text").attr("x", x(yr)).attr("y", H - 4)
      .attr("text-anchor", yr === first.year ? "start" : yr === last.year ? "end" : "middle").text(yr));

  const stamp = root.append("div").attr("class", "ia-stamp").attr("aria-hidden", true)
    .html(`Not renewed<small>${nonrenewed2023 ? d3.format(",")(nonrenewed2023 * 1000) + " CA policies in 2023" : ""}</small>`);
  root.append("p").attr("class", "ia-source").text("Premiums and non-renewals: California Department of Insurance.");

  // ---------- timeline ----------
  let timers = [];
  const at = (ms, fn) => timers.push(setTimeout(fn, ms));
  const pointAt = t => line.node().getPointAtLength(t * len);

  function reset() {
    timers.forEach(clearTimeout); timers = [];
    root.selectAll(".ia-item").classed("is-in is-checked is-burning", false);
    chart.classed("is-in", false); badge.classed("is-in", false); stamp.classed("is-in", false);
    root.classed("is-shake", false);
    line.interrupt().attr("stroke-dasharray", `${len} ${len}`).attr("stroke-dashoffset", len);
    clip.interrupt().attr("width", 0);
    const p = pointAt(0); dot.interrupt().attr("cx", p.x).attr("cy", p.y).attr("opacity", 0);
    priceNum.interrupt().text(fmt$(first.value)); priceYear.text(first.year);
  }

  function finalState() {
    reset();
    root.selectAll(".ia-item").classed("is-in", true);
    rows.classed("is-checked", true);
    fire.classed("is-burning", true);
    chart.classed("is-in", true); badge.classed("is-in", true); stamp.classed("is-in", true);
    line.attr("stroke-dashoffset", 0); clip.attr("width", W);
    const p = pointAt(1); dot.attr("cx", p.x).attr("cy", p.y).attr("opacity", 1);
    priceNum.text(fmt$(last.value)); priceYear.text(last.year);
  }

  function play() {
    if (reduceMotion) return finalState();
    reset();
    // 1) the usual checklist ticks off
    rows.each(function (d, i) {
      at(250 + i * 380, () => d3.select(this).classed("is-in", true));
      at(450 + i * 380, () => d3.select(this).classed("is-checked", true));
    });
    // 2) fire risk shows up and starts to glow
    at(2350, () => fire.classed("is-in", true));
    at(2650, () => fire.classed("is-burning", true));
    // 3) premiums climb: line draws, dot rides it, the price counts up
    at(3100, () => {
      chart.classed("is-in", true);
      const dur = 2200;
      dot.attr("opacity", 1);
      line.transition().duration(dur).ease(d3.easeCubicInOut).attr("stroke-dashoffset", 0);
      clip.transition().duration(dur).ease(d3.easeCubicInOut).attr("width", W);
      dot.transition().duration(dur).ease(d3.easeCubicInOut).tween("ride", () => t => {
        const p = pointAt(t); dot.attr("cx", p.x).attr("cy", p.y);
      });
      priceNum.transition().duration(dur).ease(d3.easeCubicInOut).tween("count", () => {
        const i = d3.interpolateNumber(first.value, last.value), iy = d3.interpolateRound(first.year, last.year);
        return t => { priceNum.text(fmt$(i(t))); priceYear.text(iy(t)); };
      });
    });
    at(5400, () => badge.classed("is-in", true));
    // 4) or you can't get covered at all
    at(6000, () => {
      stamp.classed("is-in", true);
      root.classed("is-shake", false); void root.node().offsetWidth; root.classed("is-shake", true);
    });
  }

  replay.on("click", play);
  reset();
  if (reduceMotion) { finalState(); return; }
  // play when the card is mostly on screen
  const io = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) { io.disconnect(); play(); }
  }, { threshold: 0.6 });
  io.observe(root.node());
})();
