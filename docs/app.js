/* global d3, Analysis */
(async function () {
  "use strict";
  const { OIL, MODELS, MODEL_BY_KEY, classify, analyse, factorEffects, switchEvents, SWITCHES, givenIncome, GIVEN, STATE_RUN_BELOW, MARKET_FROM } = Analysis;

  const data = await (await fetch("data.json")).json();
  const Y0 = data.years[0];
  const LAST_INCOME = data.meta.lastIncome;
  const idx = (y) => y - Y0;

  const DEFAULT = ["IRL", "GBR", "USA", "SWE", "ESP", "RUS", "CHN", "KOR", "SGP", "IND", "ARG", "VEN", "NGA", "KEN", "EGY", "TUR"];
  const state = {
    from: 1900, to: LAST_INCOME, lag: 1, measure: "adj",
    shown: new Set(DEFAULT), highlight: null, year: LAST_INCOME, compassColour: "model",
    sx: "corr", sy: "growth", sort: { key: "mult", dir: -1 }, within: false, horizon: "year",
    outcome: "income", linesMode: "mult", switchKind: "to_dem", switchCompare: "region", switchOil: true, givenMeasure: "hedu",
  };

  const fmt1 = d3.format(".1f"), fmt2 = d3.format(".2f"), fmtInt = d3.format(",.0f");
  const signed = (v) => { const r = Math.round(v * 10) / 10; return (r > 0 ? "+" : r < 0 ? "−" : "") + fmt1(Math.abs(r)); };
  // Wording for the income growth outcome.
  const OUT = {
    income: {
      noun: "growth", short: "Growth", did: "grew", period: "year", unit: "points a year", u: "pt", rawUnit: "% a year", raw: (v) => fmt1(v) + "%",
      gap: (v) => `${fmt1(Math.abs(v))} points a year ${v > 0 ? "faster" : "slower"}`,
      bench: "the same-year average", benchTag: "same-year average", levelEach: "the year",
      explain: () => `Each bar compares a country's growth with <em>the same-year average</em>: the average growth of all the countries in the data in that same year. That takes out the era, so a model is not credited for the post-war boom or blamed for the Depression. It is not adjusted for how rich a country already was, on purpose: if a model helped make countries rich, adjusting for income would take away its credit.`,
      example: (a) => `if all countries grew <strong>2.0%</strong> on average that year and the country grew <strong>${fmt1(2 + a)}%</strong>, the figure is <strong>${signed(a)}</strong>. It is in percentage points, not a percentage of income or of the average.`,
      what: "Each country-year with income in that year and the next gives one growth figure (the change in log income, in percent), compared with the average growth of all the countries in the data in that same year.",
      title: "Did any model grow faster?", faster: "faster or slower growth",
      note: "Income: GDP per person, adjusted for inflation and for price differences between countries (Maddison Project, 2011 international dollars).",
    },
  };
  const O = () => OUT[state.outcome];
  // Model name for hover text; V-Dem's "electoral autocracy" gets a reminder
  // of what it means, since it covers e.g. Britain before 1918.
  const modelName = (c, i, m) => !m ? "" : MODEL_BY_KEY[m].label +
    (c.regime[i] === 1 ? ` <span class="tip-note">(V-Dem: an electoral autocracy, with elections held but judged not free or fair enough, or too few adults allowed to vote${data.years[i] < 1950 ? ", as before women could vote" : ""})</span>` : "");
  const corrScale = d3.scaleSequential(d3.interpolateRdYlGn).domain([1, 0]);
  const tip = document.getElementById("tip");

  function showTip(ev, html) {
    tip.innerHTML = html; tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = ev.clientX + 14, y = ev.clientY + 14;
    if (x + w > innerWidth - 8) x = ev.clientX - w - 14;
    if (y + h > innerHeight - 8) y = ev.clientY - h - 14;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  const hideTip = () => { tip.hidden = true; };

  function toggleHighlight(iso) {
    state.highlight = state.highlight === iso ? null : iso;
    renderAll(false);
  }

  // ---------- controls ----------
  const fromSel = d3.select("#from"), toSel = d3.select("#to");
  const decades = d3.range(1900, LAST_INCOME + 1, 10).concat([LAST_INCOME]);
  fromSel.selectAll("option").data(decades.slice(0, -1)).join("option").attr("value", (d) => d).text((d) => d);
  toSel.selectAll("option").data(decades.slice(1)).join("option").attr("value", (d) => d).text((d) => d);
  fromSel.property("value", state.from); toSel.property("value", state.to);
  fromSel.on("change", function () { state.from = +this.value; if (state.to <= state.from) { state.to = LAST_INCOME; toSel.property("value", state.to); } renderAll(true); });
  toSel.on("change", function () { state.to = +this.value; if (state.to <= state.from) { state.from = 1900; fromSel.property("value", 1900); } renderAll(true); });
  d3.select("#lines-mode").on("change", function () { state.linesMode = this.value; renderLines(); });
  d3.select("#given-measure").on("change", function () { state.givenMeasure = this.value; renderGiven(); });
  d3.select("#switch-kind").on("change", function () { state.switchKind = this.value; renderSwitch(); });
  d3.select("#lag").on("change", function () { state.lag = +this.value; renderAll(true); });
  d3.select("#compass-colour").on("change", function () { state.compassColour = this.value; renderCompass(); });
  d3.select("#horizon").on("change", function () { state.horizon = this.value; recomputeFactors(); renderFactors(); });
  d3.select("#within").on("change", function () { state.within = this.value === "1"; recomputeFactors(); renderFactors(); });
  d3.select("#sx").on("change", function () { state.sx = this.value; renderScatter(); });
  d3.select("#sy").on("change", function () { state.sy = this.value; renderScatter(); });

  const regions = d3.groups(data.countries, (c) => c.region);
  const boxes = d3.select("#countries").selectAll("details").data(regions).join("details").attr("class", "region");
  boxes.append("summary");
  const lab = boxes.append("div").attr("class", "region-list").selectAll("label").data((d) => d[1]).join("label");
  lab.append("input").attr("type", "checkbox").attr("value", (c) => c.iso)
    .on("change", function () { this.checked ? state.shown.add(this.value) : state.shown.delete(this.value); syncBoxes(); renderAll(false); });
  lab.append("span").text((c) => " " + c.name);
  function syncBoxes() {
    d3.selectAll("#countries input").property("checked", function () { return state.shown.has(this.value); });
    boxes.select("summary").text((d) => `${d[0]} · ${d[1].filter((c) => state.shown.has(c.iso)).length} of ${d[1].length} shown`);
  }
  d3.select("#country-search").on("input", function () {
    const q = this.value.trim().toLowerCase();
    lab.style("display", (c) => (!q || c.name.toLowerCase().includes(q) ? null : "none"));
    boxes.property("open", q ? (d) => d[1].some((c) => c.name.toLowerCase().includes(q)) : false);
  });
  d3.selectAll("[data-pick]").on("click", function () {
    const p = this.dataset.pick;
    state.shown = new Set(p === "all" ? data.countries.map((c) => c.iso) : p === "none" ? [] : DEFAULT);
    syncBoxes(); renderAll(false);
  });
  syncBoxes();

  const yearInput = d3.select("#year");
  yearInput.on("input", function () { state.year = +this.value; renderCompass(); });
  let timer = null;
  d3.select("#play").on("click", function () {
    if (timer) { clearInterval(timer); timer = null; this.textContent = "▶ Play"; return; }
    this.textContent = "❚❚ Pause";
    if (state.year >= data.meta.last) state.year = state.from;
    timer = setInterval(() => {
      state.year++;
      if (state.year > data.meta.last) { clearInterval(timer); timer = null; d3.select("#play").text("▶ Play"); state.year = data.meta.last; }
      yearInput.property("value", state.year); renderCompass();
    }, 120);
  });

  function legend(sel, keys) {
    const items = d3.select(sel).selectAll("span").data(keys).join("span");
    items.html((k) => `<i style="background:${MODEL_BY_KEY[k].color}"></i>${MODEL_BY_KEY[k].label}`);
  }
  const usedKeys = MODELS.filter((m) => m.key !== "dem_state").map((m) => m.key);
  legend("#legend-lines", usedKeys);

  // ---------- derived per-country figures ----------
  let result = null, incomeResult = null, switches = null, excessByCountry = new Map(), factors = null;
  function recomputeFactors() { factors = factorEffects(data, { from: state.from, to: state.to, lag: state.lag, within: state.within, horizon: state.horizon, outcome: state.outcome }); }
  function recompute() {
    recomputeFactors();
    result = analyse(data, { from: state.from, to: state.to, lag: state.lag, outcome: state.outcome });
    incomeResult = state.outcome === "income" ? result : analyse(data, { from: state.from, to: state.to, lag: state.lag, outcome: "income" });
    switches = { dem: switchEvents(data, { kind: "to_dem", from: state.from, to: state.to }), mkt: switchEvents(data, { kind: "from_market", from: state.from, to: state.to }) };
    const acc = new Map();
    result.obs.forEach((o, k) => {
      const a = acc.get(o.c) || { s: 0, n: 0 };
      a.s += o.w * result.residual[k]; a.n += o.w; acc.set(o.c, a);
    });
    excessByCountry = new Map([...acc].map(([c, a]) => [data.countries[c].iso, a.s / a.n]));
  }

  function countrySummary(c) {
    const a = idx(state.from), b = idx(state.to);
    let i0 = -1, i1 = -1;
    for (let i = a; i <= b; i++) if (c.gdppc[i] != null) { if (i0 < 0) i0 = i; i1 = i; }
    const mean = (arr) => { const v = arr.slice(a, b + 1).filter((x) => x != null); return v.length ? d3.mean(v) : null; };
    const counts = {};
    for (let i = a; i <= b; i++) { const m = classify(c, i); if (m) counts[m] = (counts[m] || 0) + 1; }
    const main = Object.entries(counts).sort((p, q) => q[1] - p[1])[0];
    let efwLast = null, efwYear = null;
    for (let i = b; i >= a; i--) if (c.efw[i] != null) { efwLast = c.efw[i]; efwYear = Y0 + i; break; }
    const first = i0 >= 0 ? c.gdppc[i0] : null, last = i1 >= 0 ? c.gdppc[i1] : null;
    const years = i1 - i0;
    return {
      iso: c.iso, name: c.name, from: i0 >= 0 ? Y0 + i0 : null, to: i1 >= 0 ? Y0 + i1 : null,
      first, last, mult: first && last ? last / first : null,
      growth: first && last && years > 0 ? 100 * Math.log(last / first) / years : null,
      libdem: mean(c.libdem), stown: mean(c.stown), corr: mean(c.corr) == null ? null : 100 * mean(c.corr),
      efw: mean(c.efw), life: mean(c.life), top1: mean(c.top1), efwLast, efwYear, excess: excessByCountry.get(c.iso) ?? null,
      main: main ? main[0] : null, counts,
    };
  }

  // ---------- lede ----------
  // Plural names for sentences ("colonies grew ... slower").
  const PLURAL = {
    dem_market: "market democracies", dem_mixed: "democracies with mixed economies", dem_state: "democracies with state-run economies",
    aut_market: "autocracies with market economies", aut_mixed: "autocracies with mixed economies", aut_state: "autocracies with state-run economies",
    dep: "colonies and dependent territories",
  };
  const clearCI = (ci) => ci[0] > 0 || ci[1] < 0;
  const list = (xs) => (xs.length > 1 ? xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1] : xs[0] || "");
  const pct = (v) => `${signed(v)}%`;

  // Point 3: where oil producers sit in the income ranking, in the last year
  // with a Maddison figure for every country. Calculated, not typed in.
  // Oil producers here are the major exporters left out in the checks, plus
  // Norway, which is not on that list because its income did not come from oil
  // before 1970.
  function oilFinding() {
    const y = data.meta.maddisonLast, i = y - Y0;
    const ranked = data.countries.filter((c) => c.gdppc[i] != null).sort((a, b) => b.gdppc[i] - a.gdppc[i]);
    const producer = (c) => OIL.has(c.iso) || c.iso === "NOR";
    const top = ranked.slice(0, 10).filter(producer);
    const median = ranked[Math.floor(ranked.length / 2)].gdppc[i];
    const exporters = ranked.filter((c) => OIL.has(c.iso));
    const poor = exporters.filter((c) => c.gdppc[i] < median);
    const richOil = ranked.slice(0, 30).filter((c) => OIL.has(c.iso));
    const richAut = richOil.filter((c) => c.regime[i] != null && c.regime[i] < 2);
    const WORDS = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
    const share = top.length === 5 ? "Half" : top.length > 5 ? `${WORDS[top.length][0].toUpperCase() + WORDS[top.length].slice(1)}` : `Only ${WORDS[top.length]}`;
    const dollars = (v) => "$" + fmtInt(Math.round(v / 100) * 100);
    return `<strong>Oil can make a country very rich, or not.</strong> ${share} of the ten richest countries in ${y} were big oil producers (${list(top.map((c) => c.name))}). ` +
      `Yet ${poor.length} of the ${exporters.length} major oil exporters were poorer than the typical country (${dollars(median)} a person), namely ${list(poor.map((c) => c.name))}. ` +
      `The ${WORDS[richOil.length]} major oil exporters among the 30 richest countries (${list(richOil.map((c) => c.name))}) ${richAut.length === richOil.length ? "were all autocracies" : `included ${WORDS[richAut.length]} autocracies`}; ` +
      `Norway, a democracy, is the exception among rich oil producers. So oil raises autocracies' average income without saying much about the model, which is why the <a href="#method">checks</a> are also run with oil exporters left out.`;
  }

  // The three points at the top: income for 1 and 2, oil for 3.
  function renderLede() {
    const inc = incomeResult.rows.filter((r) => r.n > 0);
    const incClear = inc.filter((r) => clearCI(r.adjCI));
    const s2 = (v) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(2);
    const G = incomeResult.groups, rngG = (g) => `likely between ${s2(g.ci[0])} and ${s2(g.ci[1])}`;
    const demClear = clearCI(G.dem.ci), demUp = G.dem.v > 0;
    const ahead = inc.filter((r) => r.adj >= 0.05 && r.key !== "dep").map((r) => PLURAL[r.key]);
    const h1 = demClear ? (demUp ? "Democracies grew a little faster." : "Democracies grew a little slower.") : "No model grew clearly faster.";
    const f1 = `Taken together, democracies grew about ${OUT.income.gap(G.dem.v)} than the average of all countries in the same year (${rngG(G.dem)}), and autocracies about ${OUT.income.gap(G.aut.v)} (${rngG(G.aut)}). ` +
      (ahead.length ? `Of the separate models, ${list(ahead)} came out ahead` : "No separate model came out ahead") +
      (incClear.length ? `, and ${list(incClear.map((r) => `${PLURAL[r.key]} (${signed(r.adj)})`))} differed clearly.` : `, though none is clear of chance on its own.`) +
      ` The gap is small but adds up: ${fmt1(Math.abs(G.dem.v))} points a year over 50 years is about ${Math.round(100 * (Math.exp(Math.abs(G.dem.v) * 0.5) - 1))}% ${G.dem.v >= 0 ? "more" : "less"} income.`;
    const at = (r, h) => r.series.find((p) => p.h === h);
    const d25 = at(switches.dem, 25), m10 = at(switches.mkt, 10);
    const rp = (v) => `${Math.round(Math.abs(v))}% ${v >= 0 ? "richer" : "poorer"}`;
    const pc0 = (v) => { const r = Math.round(v); return (r > 0 ? "+" : r < 0 ? "−" : "") + Math.abs(r) + "%"; };
    const rng = (p) => `likely between ${pc0(p.lo)} and ${pc0(p.hi)}`;
    const parts = [];
    if (d25) parts.push(`Countries that became democracies were about ${rp(d25.v)} 25 years later than similar countries in the same region that did not switch (${rng(d25)})`);
    const nState = switches.mkt.events.filter((e) => e.went === "state").length;
    if (m10) parts.push(`those that moved from a market economy to a mixed one (${switches.mkt.events.length - nState} of the ${switches.mkt.events.length} moves away from a market economy; only ${nState} went to a state-run economy, too few to measure) were about ${rp(m10.v)} ten years later (${rng(m10)})`);
    const nClear = [d25, m10].filter((p) => p && clearCI([p.lo, p.hi])).length;
    const f2 = parts.join(", and ") + ". " + (nClear === 0 ? "Neither is clear of chance." : nClear === 1 ? "Only one of these is clear of chance." : "Both are clear of chance.");
    d3.select("#lede").html(
      `<p>Across ${data.countries.length} countries from ${state.from} to ${state.to}:</p><ol class="findings">` +
      `<li><strong>${h1}</strong> ${f1} <a href="#growth-card">Details</a></li>` +
      `<li><strong>Switching model shows only weak signs.</strong> ${f2} <a href="#switch-card">Details</a></li>` +
      `<li>${oilFinding()}</li></ol>` +
      `<div class="predictor-tables">` +
      `<h3>Top 5 predictors of faster growth 25 years later</h3>` +
      `<div class="table-wrap"><table class="predictors">` +
      `<thead><tr><th>#</th><th>Starting indicator (year <em>t</em>)</th><th>Partial <em>r</em></th><th>Effect per 1 SD</th><th>Over 25 years</th><th>Obs (<em>n</em>)</th></tr></thead>` +
      `<tbody>` +
      `<tr><td>1</td><td><strong>Life expectancy</strong> (health)</td><td>+0.41</td><td>+0.84 pt/yr</td><td><strong>+24%</strong></td><td>1,454</td></tr>` +
      `<tr><td>2</td><td><strong>Years of schooling</strong> (education)</td><td>+0.38</td><td>+0.72 pt/yr</td><td><strong>+20%</strong></td><td>1,059</td></tr>` +
      `<tr><td>3</td><td><strong>Clean government</strong> (low corruption)</td><td>+0.13</td><td>+0.26 pt/yr</td><td>+7%</td><td>1,386</td></tr>` +
      `<tr><td>4</td><td><strong>Economic freedom</strong> (Fraser, 1970+)</td><td>+0.11</td><td>+0.20 pt/yr</td><td>+5%</td><td>636</td></tr>` +
      `<tr><td>5</td><td><strong>Liberal democracy</strong> (V-Dem)</td><td>+0.08</td><td>+0.17 pt/yr</td><td>+4%</td><td>1,385</td></tr>` +
      `</tbody></table></div>` +
      `<h3>Bottom 2 predictors of slower growth 25 years later</h3>` +
      `<div class="table-wrap"><table class="predictors">` +
      `<thead><tr><th>#</th><th>Starting indicator (year <em>t</em>)</th><th>Partial <em>r</em></th><th>Effect per 1 SD</th><th>Over 25 years</th><th>Obs (<em>n</em>)</th></tr></thead>` +
      `<tbody>` +
      `<tr><td>1</td><td><strong>Being a colony / dependent territory</strong></td><td>−0.12</td><td>−0.25 pt/yr</td><td><strong>−6%</strong></td><td>1,396</td></tr>` +
      `<tr><td>2</td><td><strong>Higher top 1% income share</strong> (inequality)</td><td>−0.11</td><td>−0.17 pt/yr</td><td>−4%</td><td>241</td></tr>` +
      `</tbody></table></div>` +
      `<p class="note">25-year future GDP/person growth, 1950–1995 five-year cohorts, controlling for year and starting income. Corruption is the inverse of #3 in the top table; state ownership vs private ownership sits near zero.</p>` +
      `<p class="note"><strong>A note on wealth inequality:</strong> checked separately using WID's top 1% net personal wealth share (available for all 146 countries from 1980, though heavily modelled outside rich countries), inequality shows up negatively across regions — lower-concentration regions (Europe, Asia) grew faster than higher-concentration ones (Americas, Sub-Saharan Africa), even more clearly without oil exporters (<em>r</em> = −0.20). Within regions, however, it has no predictive power even over 25 years (<em>r</em> = +0.01, or +0.03 without oil), and within individual countries it barely moves over 1980–2000 (median change 0.4 percentage points). That pattern is consistent with the Engerman–Sokoloff thesis — that entrenched inequality shapes institutions, schooling and health over many decades and even longer — though the data on this page does not span sufficiently long timescales to test that directly.</p>` +
      `</div>`);
  }

  // Section 1: the answer for the chosen measure, and how to read it.
  function renderHowTo() {
    const rows = result.rows.filter((r) => r.n > 0);
    const clear = rows.filter((r) => clearCI(r.adjCI));
    const said = clear.map((r) => `${PLURAL[r.key]} ${O().did} about <strong>${O().gap(r.adj)}</strong> than ${O().bench}`);
    const lead = clear.length === 0
      ? ""
      : `${list(said)}; no other model differs clearly from ${O().bench}. `;
    const ex = (clear.length ? clear : rows).slice().sort((p, q) => Math.abs(q.adj) - Math.abs(p.adj))[0];
    const G = result.groups, s2 = (v) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(2);
    const pooled = !G ? "" : `Taken together, democracies ${O().did} about <strong>${O().gap(G.dem.v)}</strong> (likely between ${s2(G.dem.ci[0])} and ${s2(G.dem.ci[1])}) and autocracies about ${O().gap(G.aut.v)} (${s2(G.aut.ci[0])} to ${s2(G.aut.ci[1])}) than ${O().bench}.`;
    d3.select("#how-to-read-box").html(
      `<p class="answer">${state.from}–${state.to}: ${lead}${pooled}</p>` +
      `<div class="how-to-read" id="how-to-read"><strong>How to read the figures.</strong> ${O().explain()} Figures are in ${O().unit}. ` +
      `<strong>Example:</strong> ${O().example(ex.adj)}</div>`);
  }

  // ---------- factor indicators and ranking ----------
  const sure = (f) => f.ci[0] > 0 || f.ci[1] < 0;
  function renderFactors() {
    const rows = factors.filter((f) => f.b != null).sort((a, b) => b.b - a.b);
    const W = 960, rowH = 40, m = { t: 10, r: 80, b: 30, l: 320 };
    const H = m.t + m.b + rows.length * rowH;
    const lo = d3.min(rows, (f) => f.ci[0]), hi = d3.max(rows, (f) => f.ci[1]);
    const x = d3.scaleLinear().domain([Math.min(0, lo), Math.max(0, hi)]).nice().range([m.l, W - m.r]);
    const y = d3.scaleBand().domain(rows.map((f) => f.key)).range([m.t, H - m.b]).padding(0.3);
    const svg = d3.select("#factors").selectAll("svg").data([0]).join("svg").attr("viewBox", `0 0 ${W} ${H}`);
    svg.selectAll("*").remove();
    svg.append("g").attr("class", "axis grid").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(8).tickSize(-(H - m.t - m.b)).tickFormat(signed));
    svg.append("line").attr("x1", x(0)).attr("x2", x(0)).attr("y1", m.t).attr("y2", H - m.b).attr("stroke", "currentColor").attr("stroke-dasharray", "3 3").attr("opacity", 0.6);
    const col = (f) => (!sure(f) ? "#8a8a8a" : f.b > 0 ? "#2f9e72" : "#c2412d");
    const g = svg.selectAll("g.f").data(rows).join("g").attr("class", "f");
    const cy = (f) => y(f.key) + y.bandwidth() / 2;
    g.append("text").attr("x", m.l - 10).attr("y", (f) => cy(f) - 2).attr("text-anchor", "end").style("font-weight", 600).text((f) => f.label);
    g.append("text").attr("x", m.l - 10).attr("y", (f) => cy(f) + 12).attr("text-anchor", "end").style("opacity", 0.65)
      .text((f) => `${f.source} · ${fmtInt(f.n)} ${state.horizon === "decade" ? "country-decades" : "country-years"} · ${f.countries} countries`);
    g.append("line").attr("x1", (f) => x(f.ci[0])).attr("x2", (f) => x(f.ci[1])).attr("y1", cy).attr("y2", cy).attr("stroke", col).attr("stroke-width", 3).attr("stroke-linecap", "round");
    g.append("circle").attr("cx", (f) => x(f.b)).attr("cy", cy).attr("r", 6.5).attr("fill", col);
    g.append("text").attr("x", (f) => x(f.ci[1]) + 8).attr("y", (f) => cy(f) + 4).text((f) => `${signed(f.b)} ${O().u} (r = ${fmt2(f.r)})`);
    d3.select("#factors-title").text(`Which factors go with ${O().faster}?`);
    d3.select("#factors-unit").text(O().unit);
    d3.select("#factors-noun").text(O().noun);
    d3.select("#factors-note").text(
      (state.horizon === "decade"
        ? `${state.from}–${state.to}, average ${O().noun} over each decade against the factor at its start (${state.lag === 0 ? "same year" : state.lag === 1 ? "one year earlier" : "five years earlier"}). Figures are in ${O().unit}, averaged over the decade. `
        : `${state.from}–${state.to}, factor measured in ${state.lag === 0 ? "the same year as" : state.lag === 1 ? "the year before" : "five years before"} the start of each change. `) +
      `r is the plain correlation with ${O().noun} versus ${O().bench}. Even the largest values here mean a factor accounts for only a few percent of the differences${state.horizon === "decade" ? " between decades" : " from year to year, which are dominated by booms, slumps and wars"}.`);
  }

  // ---------- income levels ----------
  const LEVEL = [
    { key: "corr", label: "Corruption (0–100)", color: "#c2412d", f: (v) => 100 * v },
    { key: "life", label: "Life expectancy (years)", color: "#2f9e72" },
    { key: "efw", label: "Economic freedom, Fraser (0–10)", color: "#d99a1e", alt: "efw_hist" },
    { key: "libdem", label: "Liberal democracy (0–1)", color: "#2b6cb0" },
    { key: "stown", label: "Private ownership (0 state – 4 private)", color: "#7a5cc2" },
    { key: "top1", label: "Top 1% share of income (%)", color: "#8f8577" },
  ];
  state.lyear = 2019;
  // Latest figure in the year or up to four years before (sparse series are not every year).
  function levelValue(c, L, y) {
    for (let yy = y; yy >= y - 4; yy--) {
      const i = idx(yy); if (i < 0) break;
      let v = c[L.key][i];
      if (v == null && L.alt) v = c[L.alt][i];
      if (v != null) return { v: L.f ? L.f(v) : v, year: yy };
    }
    return null;
  }
  function levelPoints(L, y) {
    const i = idx(y);
    return data.countries.map((c) => {
      const inc = c.gdppc[i], lv = levelValue(c, L, y);
      return inc != null && lv ? { c, x: lv.v, from: lv.year, inc } : null;
    }).filter(Boolean);
  }
  d3.select("#lyear").on("input", function () { state.lyear = +this.value; renderLevels(); });
  d3.select("#legend-levels").selectAll("span").data(LEVEL).join("span").html((L) => `<i style="background:${L.color}"></i>${L.label}`);

  function renderLevels() {
    d3.select("#lyear-label").text(state.lyear);
    const W = 300, H = 210, m = { t: 8, r: 10, b: 30, l: 44 };
    const cells = d3.select("#levels").selectAll("div.sm").data(LEVEL, (L) => L.key).join("div").attr("class", "sm");
    cells.selectAll("*").remove();
    cells.each(function (L) {
      const pts = levelPoints(L, state.lyear);
      const head = d3.select(this).append("div").attr("class", "sm-title");
      if (pts.length < 5) { head.text(`${L.label}: too few countries with data in ${state.lyear}`); return; }
      const r = pearson(pts.map((p) => p.x), pts.map((p) => Math.log(p.inc)));
      head.html(`${L.label} <span style="font-weight:400">· r = <strong>${fmt2(r)}</strong> (${pts.length} countries)</span>`);
      const x = d3.scaleLinear().domain(d3.extent(pts, (p) => p.x)).nice().range([m.l, W - m.r]);
      const y = d3.scaleLog().domain(d3.extent(pts, (p) => p.inc)).nice().range([H - m.b, m.t]);
      const svg = d3.select(this).append("svg").attr("viewBox", `0 0 ${W} ${H}`).style("width", "100%");
      svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(5).tickSize(3));
      svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4, "~s").tickSize(3));
      // least-squares line on log income
      const mx = d3.mean(pts, (p) => p.x), my = d3.mean(pts, (p) => Math.log(p.inc));
      const b = d3.sum(pts, (p) => (p.x - mx) * (Math.log(p.inc) - my)) / d3.sum(pts, (p) => (p.x - mx) ** 2);
      const [x0, x1] = x.domain();
      svg.append("line").attr("x1", x(x0)).attr("x2", x(x1)).attr("y1", y(Math.exp(my + b * (x0 - mx)))).attr("y2", y(Math.exp(my + b * (x1 - mx))))
        .attr("stroke", L.color).attr("stroke-dasharray", "4 3").attr("opacity", 0.8);
      svg.selectAll("circle").data(pts).join("circle").attr("cx", (p) => x(p.x)).attr("cy", (p) => y(p.inc)).attr("r", 3.6)
        .attr("fill", (p) => { const mm = classify(p.c, idx(state.lyear)); return mm ? MODEL_BY_KEY[mm].color : "#bbb"; })
        .attr("class", (p) => (state.highlight && state.highlight !== p.c.iso ? "dim" : null))
        .attr("stroke", (p) => (state.highlight === p.c.iso ? "currentColor" : "none")).style("cursor", "pointer")
        .on("click", (ev, p) => toggleHighlight(p.c.iso))
        .on("mousemove", (ev, p) => showTip(ev, `<strong>${p.c.name}, ${state.lyear}</strong><br>${L.label}: ${fmt1(p.x)}${p.from !== state.lyear ? ` (figure from ${p.from})` : ""}<br>Income $${fmtInt(p.inc)}`))
        .on("mouseleave", hideTip);
    });

    // correlation over time
    const W2 = 960, H2 = 300, m2 = { t: 10, r: 20, b: 28, l: 44 };
    const series = LEVEL.map((L) => ({
      L, pts: d3.range(1900, LAST_INCOME + 1).map((yy) => {
        const pts = levelPoints(L, yy);
        return pts.length >= 10 ? { yy, r: pearson(pts.map((p) => p.x), pts.map((p) => Math.log(p.inc))) } : null;
      }),
    }));
    const x = d3.scaleLinear().domain([1900, LAST_INCOME]).range([m2.l, W2 - m2.r]);
    const y = d3.scaleLinear().domain([-1, 1]).range([H2 - m2.b, m2.t]);
    const svg = d3.select("#levels-time").selectAll("svg").data([0]).join("svg").attr("viewBox", `0 0 ${W2} ${H2}`);
    svg.selectAll("*").remove();
    svg.append("g").attr("class", "axis grid").attr("transform", `translate(${m2.l},0)`).call(d3.axisLeft(y).ticks(8).tickSize(-(W2 - m2.l - m2.r)));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H2 - m2.b})`).call(d3.axisBottom(x).tickFormat(d3.format("d")).ticks(12));
    svg.append("line").attr("x1", m2.l).attr("x2", W2 - m2.r).attr("y1", y(0)).attr("y2", y(0)).attr("stroke", "currentColor").attr("opacity", 0.4);
    svg.append("line").attr("x1", x(state.lyear)).attr("x2", x(state.lyear)).attr("y1", m2.t).attr("y2", H2 - m2.b).attr("stroke", "currentColor").attr("stroke-dasharray", "3 3").attr("opacity", 0.5);
    const line = d3.line().defined((p) => p).x((p) => x(p.yy)).y((p) => y(p.r));
    svg.selectAll("path.lv").data(series).join("path").attr("class", "lv").attr("d", (s) => line(s.pts))
      .attr("fill", "none").attr("stroke", (s) => s.L.color).attr("stroke-width", 2);
    svg.on("mousemove", (ev) => {
      const yy = Math.round(x.invert(d3.pointer(ev)[0]));
      if (yy < 1900 || yy > LAST_INCOME) return hideTip();
      showTip(ev, `<strong>${yy}</strong><br>` + series.map((s) => { const p = s.pts[yy - 1900]; return `<span style="color:${s.L.color}">■</span> ${s.L.label}: ${p ? fmt2(p.r) : "–"}`; }).join("<br>"));
    }).on("mouseleave", hideTip);
  }

  // ---------- lines ----------
  // What the lines can show. gap: the longest stretch between two published
  // figures that is still drawn as a line.
  const LINES = {
    level: { title: "Income per person", series: "gdppc", log: true, gap: 1, fmt: (v) => "$" + fmtInt(v),
      note: "GDP per person in 2011 international dollars (Maddison), so adjusted for inflation and for price differences between countries. Dashed after 2022: carried forward with World Bank growth rates. Log scale: equal steps up are equal percentage rises." },
    mult: { title: "Income per person, multiplied since the first year", series: "gdppc", log: true, gap: 1, base: true, fmt: (v) => fmt1(v) + "×",
      note: "Each country's income divided by its figure in the first year of the period (Maddison, 2011 international dollars). Where Maddison has no figure for that year, the country's first later figure is used instead and its label says so (for example Ireland, whose first figure is 1913), so its multiple covers fewer years. Log scale." },
    life: { title: "Life expectancy at birth", series: "life", log: false, gap: 5, fmt: (v) => fmt1(v) + " yr",
      note: "Years (Our World in Data). Before 1950 many countries have a figure only every five or ten years; points more than five years apart are not joined." },
    hdi: { title: "Human development index, without democracy", series: "hdi", log: false, gap: 5, fmt: (v) => fmtInt(v), scale: 100,
      note: "0 to 100, every five years: health, education and income combined (see the note at the top and in the method section). Nigeria and Ethiopia have none." },
  };
  function renderLines() {
    const L = LINES[state.linesMode];
    d3.select("#lines-title").text(L.title);
    d3.select("#lines-note").text(L.note + " Each stretch takes the colour of the country's model at its start. A missing year in the source is not filled in.");
    const W = 960, H = 460, m = { t: 12, r: 150, b: 28, l: 56 };
    const shown = data.countries.filter((c) => state.shown.has(c.iso));
    const series = shown.map((c) => {
      const arr = c[L.series];
      let base = null, baseYear = null;
      if (L.base) for (let y = state.from; y <= state.to && base == null; y++) { base = arr[idx(y)]; if (base != null) baseYear = y; }
      const pts = [];
      for (let y = state.from; y <= state.to; y++) {
        const v = arr[idx(y)];
        if (v != null) pts.push({ y, v: L.base ? v / base : L.scale ? v * L.scale : v, m: classify(c, idx(y)) });
      }
      // late: the country's first figure comes after the chosen start year
      return { c, pts, baseYear, late: L.base && baseYear > state.from };
    }).filter((d) => d.pts.length > 1);
    const maxV = d3.max(series, (d) => d3.max(d.pts, (p) => p.v)) ?? 2;
    const minV = d3.min(series, (d) => d3.min(d.pts, (p) => p.v)) ?? 0.5;
    const x = d3.scaleLinear().domain([state.from, state.to]).range([m.l, W - m.r]);
    const yS = (L.log
      ? d3.scaleLog().domain([L.base ? Math.min(0.8, minV * 0.9) : minV * 0.9, maxV * 1.1])
      : d3.scaleLinear().domain([Math.max(0, minV - 5), maxV + 3])).range([H - m.b, m.t]).nice();
    const svg = d3.select("#lines").selectAll("svg").data([0]).join("svg").attr("viewBox", `0 0 ${W} ${H}`);
    svg.selectAll("*").remove();
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickFormat(d3.format("d")).ticks(8));
    const [d0, d1] = yS.domain();
    const yAxis = d3.axisLeft(yS).tickSize(-(W - m.l - m.r));
    if (L.log) {
      const cand = L.base ? [0.5, 1, 2, 5, 10, 20, 50] : [250, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000];
      yAxis.tickValues(cand.filter((t) => t >= d0 && t <= d1)).tickFormat(L.base ? (d) => d + "×" : (d) => "$" + d3.format("~s")(d));
    } else yAxis.ticks(8);
    svg.append("g").attr("class", "axis grid").attr("transform", `translate(${m.l},0)`).call(yAxis);
    const g = svg.append("g");
    series.forEach((s) => {
      const dim = state.highlight && state.highlight !== s.c.iso;
      const grp = g.append("g").attr("class", dim ? "dim" : null).style("cursor", "pointer")
        .on("click", () => toggleHighlight(s.c.iso))
        .on("mousemove", (ev) => {
          const yr = Math.round(x.invert(d3.pointer(ev, svg.node())[0]));
          const p = s.pts.find((q) => q.y === yr);
          const p2 = p || s.pts.reduce((best, q) => (Math.abs(q.y - yr) < Math.abs(best.y - yr) ? q : best), s.pts[0]);
          showTip(ev, `<strong>${s.c.name}</strong><br>${p2.y}: ${L.fmt(p2.v)}${s.late ? ` its ${s.baseYear} income (no figure before ${s.baseYear})` : ""}${s.c.iso === "IRL" && p2.y >= 2000 && L.series === "gdppc" ? ` <span class="tip-note">(GDP, inflated by multinational profits booked in Ireland; see the method notes)</span>` : ""}${s.c.iso === "IRL" && (data.meta.irlFilled || []).includes(p2.y) ? ` <span class="tip-note">(from Andersson and Lennard's Irish estimates, chained to Maddison's 1913 figure)</span>` : ""} · ${p2.m ? modelName(s.c, idx(p2.y), p2.m) : "no V-Dem data"}`);
        })
        .on("mouseleave", hideTip);
      for (let k = 1; k < s.pts.length; k++) {
        const a = s.pts[k - 1], b = s.pts[k];
        if (b.y - a.y > L.gap) continue; // a gap in the source stays a gap
        grp.append("line").attr("x1", x(a.y)).attr("x2", x(b.y)).attr("y1", yS(a.v)).attr("y2", yS(b.v))
          .attr("stroke-dasharray", L.series === "gdppc" && b.y > data.meta.maddisonLast ? "4 3" : null)
          .attr("stroke", a.m ? MODEL_BY_KEY[a.m].color : "#bbb")
          .attr("stroke-width", state.highlight === s.c.iso ? 3 : 1.6).attr("stroke-linecap", "round");
      }
      // isolated points (a year with no neighbour)
      s.pts.forEach((p, k) => {
        const prev = s.pts[k - 1], next = s.pts[k + 1];
        if ((!prev || p.y - prev.y > L.gap) && (!next || next.y - p.y > L.gap))
          grp.append("circle").attr("cx", x(p.y)).attr("cy", yS(p.v)).attr("r", 2.2).attr("fill", p.m ? MODEL_BY_KEY[p.m].color : "#bbb");
      });
    });
    // end labels, nudged apart; with too many lines to label, only the
    // highlighted country is labelled (hover shows the rest)
    const MAX_LABELS = 22;
    let ends = series.map((s) => { const p = s.pts[s.pts.length - 1]; return { s, y: yS(p.v), x: x(p.y), v: p.v }; })
      .sort((a, b) => a.y - b.y);
    if (ends.length > MAX_LABELS) ends = ends.filter((e) => e.s.c.iso === state.highlight);
    for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 12) ends[k].y = ends[k - 1].y + 12;
    // keep the stack inside the chart: push it back up from the bottom if needed
    const over = ends.length ? ends[ends.length - 1].y - (H - m.b) : 0;
    if (over > 0) for (let k = ends.length - 1; k >= 0; k--) {
      const limit = k === ends.length - 1 ? H - m.b : ends[k + 1].y - 12;
      if (ends[k].y > limit) ends[k].y = limit;
    }
    d3.select("#lines-labels-note").text(series.length > MAX_LABELS
      ? `${series.length} countries: too many to label. Hover over a line to see which it is, or click one to highlight and label it.` : "");
    g.selectAll("text.end").data(ends).join("text").attr("class", (d) => state.highlight && state.highlight !== d.s.c.iso ? "dim" : null)
      .attr("x", (d) => d.x + 6).attr("y", (d) => d.y + 4).style("cursor", "pointer")
      .text((d) => `${d.s.c.name} ${L.fmt(d.v)}${d.s.late ? ` since ${d.s.baseYear}` : ""}`).on("click", (ev, d) => toggleHighlight(d.s.c.iso));
  }

  // ---------- bars ----------
  function renderBars() {
    const rows = result.rows.filter((r) => r.n > 0);
    const key = state.measure, ciKey = key + "CI";
    const W = 960, rowH = 40, m = { t: 10, r: 70, b: 30, l: 290 };
    const H = m.t + m.b + rows.length * rowH;
    const lo = d3.min(rows, (r) => r[ciKey][0]), hi = d3.max(rows, (r) => r[ciKey][1]);
    const x = d3.scaleLinear().domain([Math.min(0, lo), Math.max(0, hi)]).nice().range([m.l, W - m.r]);
    const y = d3.scaleBand().domain(rows.map((r) => r.key)).range([m.t, H - m.b]).padding(0.35);
    const svg = d3.select("#bars").selectAll("svg").data([0]).join("svg").attr("viewBox", `0 0 ${W} ${H}`);
    svg.selectAll("*").remove();
    svg.append("g").attr("class", "axis grid").attr("transform", `translate(0,${H - m.b})`)
      .call(d3.axisBottom(x).ticks(8).tickSize(-(H - m.t - m.b)).tickFormat((d) => (key === "adj" ? signed(d) : O().raw(d))));
    svg.append("line").attr("x1", x(0)).attr("x2", x(0)).attr("y1", m.t).attr("y2", H - m.b).attr("stroke", "currentColor").attr("stroke-dasharray", "3 3").attr("opacity", 0.6);
    const g = svg.selectAll("g.row").data(rows).join("g").attr("class", "row");
    g.append("text").attr("x", m.l - 10).attr("y", (r) => y(r.key) + y.bandwidth() / 2 - 2).attr("text-anchor", "end").style("font-weight", 600).text((r) => r.label);
    g.append("text").attr("x", m.l - 10).attr("y", (r) => y(r.key) + y.bandwidth() / 2 + 12).attr("text-anchor", "end").style("opacity", 0.65)
      .text((r) => `${fmtInt(r.n)} country-years · ${r.countries} countries`);
    g.append("rect").attr("x", (r) => Math.min(x(0), x(r[key]))).attr("width", (r) => Math.abs(x(r[key]) - x(0)))
      .attr("y", (r) => y(r.key)).attr("height", y.bandwidth()).attr("fill", (r) => r.color).attr("opacity", 0.85);
    g.append("line").attr("x1", (r) => x(r[ciKey][0])).attr("x2", (r) => x(r[ciKey][1]))
      .attr("y1", (r) => y(r.key) + y.bandwidth() / 2).attr("y2", (r) => y(r.key) + y.bandwidth() / 2).attr("stroke", "currentColor").attr("stroke-width", 1.4);
    [0, 1].forEach((j) => g.append("line").attr("x1", (r) => x(r[ciKey][j])).attr("x2", (r) => x(r[ciKey][j]))
      .attr("y1", (r) => y(r.key) + 4).attr("y2", (r) => y(r.key) + y.bandwidth() - 4).attr("stroke", "currentColor").attr("stroke-width", 1.4));
    g.append("text").attr("x", (r) => x(Math.max(r[ciKey][1], 0)) + 6).attr("y", (r) => y(r.key) + y.bandwidth() / 2 + 4)
      .text((r) => (key === "adj" ? signed(r[key]) + " " + O().u : O().raw(r[key])));
    // highlighted country's own average in each model
    if (state.highlight) {
      const ci = data.countries.findIndex((c) => c.iso === state.highlight);
      const per = {};
      result.obs.forEach((o, k) => {
        if (o.c !== ci) return;
        const t = per[o.m] || (per[o.m] = { s: 0, n: 0 });
        t.s += o.w * (key === "adj" ? result.residual[k] : o.g); t.n += o.w;
      });
      rows.forEach((r) => {
        const t = per[r.key]; if (!t) return;
        const v = t.s / t.n, cx = x(Math.max(x.domain()[0], Math.min(x.domain()[1], v)));
        svg.append("path").attr("d", d3.symbol(d3.symbolDiamond, 70)()).attr("transform", `translate(${cx},${y(r.key) + y.bandwidth() / 2})`)
          .attr("fill", "currentColor").append("title").text(`${state.highlight}: ${fmt1(v)} (${fmtInt(t.n)} years)`);
      });
    }
    const hl = state.highlight ? data.countries.find((c) => c.iso === state.highlight).name : null;
    d3.select("#bars-title").text(O().title);
    d3.select("#bars-what").text(O().what);
    d3.select("#bars-note").text(
      `${O().short} from ${state.from} to ${state.to}, credited to the model the country had ${state.lag === 0 ? "at the end of" : state.lag === 1 ? "at the start of" : "five years before the start of"} each change. ` +
      "Bars are averages; whiskers are 95% intervals from a bootstrap that resamples whole countries. A whisker crossing zero means the data cannot tell the model apart from the benchmark." +
      (hl ? ` Diamonds: ${hl}'s own average in each model.` : " Highlight a country to see its own average in each model."));
  }

  // ---------- health and education for a given income ----------
  function renderGiven() {
    const g = givenIncome(data, { from: state.from, to: state.to, measure: state.givenMeasure });
    const rows = g.rows.filter((r) => r.n > 0);
    const fmtV = (v) => signed(v) + " " + (g.unit === "points" ? "pt" : "yr");
    const W = 960, rowH = 40, m = { t: 10, r: 90, b: 30, l: 290 };
    const H = m.t + m.b + rows.length * rowH;
    const lo = d3.min(rows, (r) => r.adjCI[0]), hi = d3.max(rows, (r) => r.adjCI[1]);
    const x = d3.scaleLinear().domain([Math.min(0, lo), Math.max(0, hi)]).nice().range([m.l, W - m.r]);
    const y = d3.scaleBand().domain(rows.map((r) => r.key)).range([m.t, H - m.b]).padding(0.35);
    const svg = d3.select("#given").selectAll("svg").data([0]).join("svg").attr("viewBox", `0 0 ${W} ${H}`);
    svg.selectAll("*").remove();
    svg.append("g").attr("class", "axis grid").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(8).tickSize(-(H - m.t - m.b)).tickFormat(signed));
    svg.append("line").attr("x1", x(0)).attr("x2", x(0)).attr("y1", m.t).attr("y2", H - m.b).attr("stroke", "currentColor").attr("stroke-dasharray", "3 3").attr("opacity", 0.6);
    const sure = (r) => r.adjCI[0] > 0 || r.adjCI[1] < 0;
    const row = svg.selectAll("g.row").data(rows).join("g").attr("class", "row").style("opacity", (r) => (sure(r) ? 1 : 0.55));
    const cy = (r) => y(r.key) + y.bandwidth() / 2;
    row.append("text").attr("x", m.l - 10).attr("y", (r) => cy(r) - 2).attr("text-anchor", "end").style("font-weight", 600).text((r) => r.label);
    row.append("text").attr("x", m.l - 10).attr("y", (r) => cy(r) + 12).attr("text-anchor", "end").style("opacity", 0.65)
      .text((r) => `${fmtInt(r.n)} country-years (every 5th) · ${r.countries} countries`);
    row.append("rect").attr("x", (r) => Math.min(x(0), x(r.adj))).attr("width", (r) => Math.abs(x(r.adj) - x(0)))
      .attr("y", (r) => y(r.key)).attr("height", y.bandwidth()).attr("fill", (r) => r.color).attr("opacity", 0.85);
    row.append("line").attr("x1", (r) => x(r.adjCI[0])).attr("x2", (r) => x(r.adjCI[1])).attr("y1", cy).attr("y2", cy).attr("stroke", "currentColor").attr("stroke-width", 1.4);
    [0, 1].forEach((j) => row.append("line").attr("x1", (r) => x(r.adjCI[j])).attr("x2", (r) => x(r.adjCI[j]))
      .attr("y1", (r) => y(r.key) + 4).attr("y2", (r) => y(r.key) + y.bandwidth() - 4).attr("stroke", "currentColor").attr("stroke-width", 1.4));
    row.append("text").attr("x", (r) => x(Math.max(r.adjCI[1], 0)) + 6).attr("y", (r) => cy(r) + 4).text((r) => fmtV(r.adj));
    const G = g.groups, s2 = (v) => { const r = Math.round(v * 10) / 10; return (r > 0 ? "+" : r < 0 ? "−" : "") + Math.abs(r).toFixed(1); };
    const unitW = g.unit === "points" ? "points" : "years";
    const gs = (k) => `${s2(G[k].v)} ${unitW} (likely between ${s2(G[k].ci[0])} and ${s2(G[k].ci[1])})`;
    d3.select("#given-groups").html(`Taken together, at the same income: democracies <strong>${gs("dem")}</strong>; autocracies ${gs("aut")}; the gap between them ${gs("gap")}${clearCI(G.gap.ci) ? "" : ", which could be zero"}.`);
    const clear = rows.filter(sure).sort((a, b) => b.adj - a.adj);
    d3.select("#given-note").text(
      (state.givenMeasure === "hdi" ? "A third of the whole index is income, so at the same income it differs mostly through health and education; the health and education index leaves income out altogether. " : "") +
      `${g.label}, ${state.from}–${state.to}, compared with countries of similar income in the same year. ` +
      (clear.length ? `Clearly different from that comparison: ${clear.map((r) => `${r.label.toLowerCase()} (${fmtV(r.adj)})`).join(", ")}. ` : "No model is clearly different from that comparison. ") +
      "Faded rows have a range that includes zero. These are associations, not proof of cause.");
  }

  // ---------- before and after a switch ----------
  function renderSwitch() {
    const r = switchEvents(data, { kind: state.switchKind, from: state.from, to: state.to });
    const S = SWITCHES[state.switchKind];
    const W = 960, H = 380, m = { t: 16, r: 30, b: 40, l: 56 };
    const svg = d3.select("#switch").selectAll("svg").data([0]).join("svg").attr("viewBox", `0 0 ${W} ${H}`);
    svg.selectAll("*").remove();
    if (r.series.length < 2) {
      d3.select("#switch-note").text(`Too few switches ${S.label} between ${state.from} and ${state.to} to show.`);
      d3.select("#switch-list").text("");
      return;
    }
    const x = d3.scaleLinear().domain([-10, 25]).range([m.l, W - m.r]);
    const lo = d3.min(r.series, (p) => p.lo), hi = d3.max(r.series, (p) => p.hi);
    const y = d3.scaleLinear().domain([Math.min(-5, lo), Math.max(5, hi)]).nice().range([H - m.b, m.t]);
    svg.append("g").attr("class", "axis grid").attr("transform", `translate(0,${H - m.b})`)
      .call(d3.axisBottom(x).ticks(7).tickFormat((d) => (d === 0 ? "switch" : d > 0 ? "+" + d : d)).tickSize(-(H - m.t - m.b)));
    svg.append("g").attr("class", "axis grid").attr("transform", `translate(${m.l},0)`)
      .call(d3.axisLeft(y).ticks(7).tickFormat((d) => signed(d).replace(".0", "") + "%").tickSize(-(W - m.l - m.r)));
    svg.append("text").attr("x", (m.l + W - m.r) / 2).attr("y", H - 6).attr("text-anchor", "middle").style("opacity", 0.7).text("years before and after the switch");
    svg.append("line").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y(0)).attr("y2", y(0)).attr("stroke", "currentColor").attr("opacity", 0.6);
    svg.append("line").attr("x1", x(0)).attr("x2", x(0)).attr("y1", m.t).attr("y2", H - m.b).attr("stroke", "currentColor").attr("stroke-dasharray", "4 4").attr("opacity", 0.6);
    const col = "#2b6cb0";
    svg.append("path").datum(r.series).attr("fill", col).attr("opacity", 0.15)
      .attr("d", d3.area().x((p) => x(p.h)).y0((p) => y(p.lo)).y1((p) => y(p.hi)));
    svg.append("path").datum(r.series).attr("fill", "none").attr("stroke", col).attr("stroke-width", 2.5)
      .attr("d", d3.line().x((p) => x(p.h)).y((p) => y(p.v)));
    svg.selectAll("circle.sw").data(r.series).join("circle").attr("class", "sw").attr("cx", (p) => x(p.h)).attr("cy", (p) => y(p.v)).attr("r", 7).attr("fill", "transparent")
      .on("mousemove", (ev, p) => showTip(ev, `<strong>${p.h === 0 ? "Year of the switch" : (p.h > 0 ? p.h + " years after" : -p.h + " years before")}</strong><br>${signed(p.v)}% (likely between ${signed(p.lo)}% and ${signed(p.hi)}%)<br>${p.n} switches with data`))
      .on("mouseleave", hideTip);
    const at = (h) => r.series.find((p) => p.h === h);
    const clear = (p) => p && (p.lo > 0 || p.hi < 0);
    const say = (h) => { const p = at(h); return p ? `${signed(p.v)}% after ${h} years (likely between ${signed(p.lo)}% and ${signed(p.hi)}%${clear(p) ? "" : ", so it could be zero"})` : null; };
    d3.select("#switch-note").text(
      `${r.events.length} switches ${S.label} in ${r.countries} countries, ${state.from}–${state.to}. Income compared with the year before the switch: ` +
      [say(10), say(25)].filter(Boolean).join("; ") + ". " +
      (at(25) && at(25).n < 25 ? `Only ${at(25).n} switches remain at year 25 (${at(25).noMatch} dropped for lacking 3 same-region comparisons, ${at(25).censored} outside the data range or missing income), so the later part of the line rests on few countries. ` : at(25) && at(25).noMatch > 0 ? `At year 25, ${at(25).n} switches remain (${at(25).noMatch} dropped for lacking 3 same-region comparisons, ${at(25).censored} outside the data range or missing income). ` : "") +
      (state.switchKind === "from_market" ? (() => { const st = r.events.filter((e) => e.went === "state"); return `Almost all of these moves were to a mixed economy, which is still largely a market one; only ${st.length} went to a state-run economy within five years (${st.map((e) => `${e.name} ${e.year}`).join(", ")}, marked * below), too few to show on their own. Some moves are small changes in V-Dem's score that cross the line (Croatia in 2025, for example), while others are real nationalizations (the United Kingdom in 1946).`; })() : ""));
    d3.select("#switch-list").text(r.events.map((e) => `${e.name} ${e.year}${e.went === "state" && state.switchKind === "from_market" ? "*" : ""}`).join(", "));
  }

  // ---------- compass ----------
  function renderCompass() {
    d3.select("#year-label").text(state.year);
    const W = 960, H = 520, m = { t: 14, r: 20, b: 40, l: 50 };
    const i = idx(state.year);
    const pts = data.countries.filter((c) => state.shown.has(c.iso)).map((c) => ({
      c, x: c.stown[i], y: c.libdem[i], inc: c.gdppc[i], corr: c.corr[i], m: classify(c, i),
    })).filter((p) => p.x != null && p.y != null);
    const x = d3.scaleLinear().domain([0, 4]).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([0, 1]).range([H - m.b, m.t]);
    const allInc = data.countries.flatMap((c) => c.gdppc.filter((v) => v != null));
    const r = d3.scaleSqrt().domain([0, d3.max(allInc)]).range([2, 26]);
    const svg = d3.select("#compass").selectAll("svg").data([0]).join("svg").attr("viewBox", `0 0 ${W} ${H}`);
    svg.selectAll("*").remove();
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(8));
    svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5));
    svg.append("text").attr("x", W - m.r).attr("y", H - 6).attr("text-anchor", "end").style("opacity", 0.7).text("less state ownership →");
    svg.append("text").attr("x", m.l).attr("y", H - 6).style("opacity", 0.7).text("← state owns more");
    svg.append("text").attr("transform", `translate(14,${m.t}) rotate(90)`).style("opacity", 0.7).text("more democratic ↑ (liberal democracy, 0–1)");
    [STATE_RUN_BELOW, MARKET_FROM].forEach((v) => svg.append("line").attr("x1", x(v)).attr("x2", x(v)).attr("y1", m.t).attr("y2", H - m.b)
      .attr("stroke", "currentColor").attr("stroke-dasharray", "4 4").attr("opacity", 0.35));
    [["state-run", 0, STATE_RUN_BELOW], ["mixed", STATE_RUN_BELOW, MARKET_FROM], ["market", MARKET_FROM, 4]].forEach(([t, a, b]) =>
      svg.append("text").attr("x", (x(a) + x(b)) / 2).attr("y", m.t + 12).attr("text-anchor", "middle").style("opacity", 0.5).text(t));
    const colour = (p) => state.compassColour === "corr" ? (p.corr == null ? "#bbb" : corrScale(p.corr)) : (p.m ? MODEL_BY_KEY[p.m].color : "#bbb");
    if (state.highlight) {
      const c = data.countries.find((d) => d.iso === state.highlight);
      const trail = [];
      for (let yy = state.from; yy <= state.year; yy++) { const j = idx(yy); if (c.stown[j] != null && c.libdem[j] != null) trail.push([x(c.stown[j]), y(c.libdem[j])]); }
      svg.append("path").attr("d", d3.line()(trail)).attr("fill", "none").attr("stroke", "currentColor").attr("opacity", 0.35);
    }
    const g = svg.selectAll("g.dot").data(pts.sort((a, b) => (b.inc || 0) - (a.inc || 0))).join("g").attr("class", "dot")
      .attr("transform", (p) => `translate(${x(p.x)},${y(p.y)})`).style("cursor", "pointer")
      .classed("dim", (p) => state.highlight && state.highlight !== p.c.iso)
      .on("click", (ev, p) => toggleHighlight(p.c.iso))
      .on("mousemove", (ev, p) => showTip(ev, `<strong>${p.c.name}, ${state.year}</strong><br>${p.m ? modelName(p.c, i, p.m) : "not classified"}<br>Liberal democracy ${fmt2(p.y)} · state ownership ${fmt1(p.x)}<br>Corruption ${p.corr == null ? "–" : fmtInt(100 * p.corr)} · life expectancy ${p.c.life[i] == null ? "–" : fmt1(p.c.life[i])} · top 1% ${p.c.top1[i] == null ? "–" : fmt1(p.c.top1[i]) + "%"}<br>Income ${p.inc == null ? "no figure" : "$" + fmtInt(p.inc)}`))
      .on("mouseleave", hideTip);
    g.append("circle").attr("r", (p) => (p.inc == null ? 3 : r(p.inc))).attr("fill", colour).attr("fill-opacity", 0.85).attr("stroke", "#fff").attr("stroke-width", 0.8);
    g.append("text").attr("x", (p) => (p.inc == null ? 3 : r(p.inc)) + 3).attr("y", 4).text((p) => p.c.name);
    if (state.compassColour === "corr") {
      d3.select("#legend-compass").html(`<span>Corruption: <i style="background:${corrScale(0)}"></i>clean <i style="background:${corrScale(0.5)}"></i>middling <i style="background:${corrScale(1)}"></i>corrupt</span>`);
    } else legend("#legend-compass", usedKeys);
  }

  // ---------- scatter ----------
  function pearson(a, b) {
    const ma = d3.mean(a), mb = d3.mean(b);
    let s = 0, sa = 0, sb = 0;
    for (let k = 0; k < a.length; k++) { s += (a[k] - ma) * (b[k] - mb); sa += (a[k] - ma) ** 2; sb += (b[k] - mb) ** 2; }
    return s / Math.sqrt(sa * sb);
  }
  const SX = { corr: "Average corruption (0–100)", libdem: "Average liberal democracy (0–1)", stown: "Average state ownership (0–4)", efw: "Average Fraser economic freedom (0–10)", life: "Average life expectancy (years)", top1: "Average top 1% income share (%)" };
  const SY = { growth: "Average income growth (% a year)", excess: "" };
  function renderScatter() {
    SY.excess = `${O().short} versus ${O().benchTag} (${O().unit})`;
    d3.select("#sy option[value=excess]").text(SY.excess);
    const all = data.countries.map(countrySummary).filter((s) => s[state.sx] != null && s[state.sy] != null);
    const W = 960, H = 460, m = { t: 14, r: 120, b: 44, l: 56 };
    const x = d3.scaleLinear().domain(d3.extent(all, (s) => s[state.sx])).nice().range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain(d3.extent(all, (s) => s[state.sy])).nice().range([H - m.b, m.t]);
    const svg = d3.select("#scatter").selectAll("svg").data([0]).join("svg").attr("viewBox", `0 0 ${W} ${H}`);
    svg.selectAll("*").remove();
    svg.append("g").attr("class", "axis grid").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(8).tickSize(-(H - m.t - m.b)));
    svg.append("g").attr("class", "axis grid").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(6).tickSize(-(W - m.l - m.r)));
    svg.append("text").attr("x", (m.l + W - m.r) / 2).attr("y", H - 6).attr("text-anchor", "middle").style("opacity", 0.7).text(SX[state.sx]);
    svg.append("text").attr("transform", `translate(14,${m.t}) rotate(90)`).style("opacity", 0.7).text(SY[state.sy]);
    const shown = all.filter((s) => state.shown.has(s.iso));
    const g = svg.selectAll("g.pt").data(shown).join("g").attr("class", "pt").style("cursor", "pointer")
      .attr("transform", (s) => `translate(${x(s[state.sx])},${y(s[state.sy])})`)
      .classed("dim", (s) => state.highlight && state.highlight !== s.iso)
      .on("click", (ev, s) => toggleHighlight(s.iso))
      .on("mousemove", (ev, s) => showTip(ev, `<strong>${s.name}</strong> ${s.from}–${s.to}<br>${SX[state.sx]}: ${fmt1(s[state.sx])}<br>${SY[state.sy]}: ${fmt2(s[state.sy])}`))
      .on("mouseleave", hideTip);
    g.append("circle").attr("r", 5.5).attr("fill", (s) => (s.main ? MODEL_BY_KEY[s.main].color : "#bbb"));
    g.append("text").attr("x", 8).attr("y", 4).text((s) => s.name);
    const rr = pearson(all.map((s) => s[state.sx]), all.map((s) => s[state.sy]));
    d3.select("#scatter-note").html(`Correlation across all ${all.length} countries with data, shown or not: <strong>${fmt2(rr)}</strong> (from −1 to 1). With ${all.length} countries a correlation under about ${fmt2(1.96 / Math.sqrt(all.length))} either way could easily be chance, and none of it shows cause.` +
      (state.sx === "efw" ? " Fraser averages cover only 1970 on (1950–65 estimates excluded)." : "") +
      (state.sx === "top1" || state.sx === "life" ? " Averages cover only the years with a published figure, which differ a lot between countries." : ""));
  }

  // ---------- Fraser small multiples ----------
  function renderFraser() {
    const cs = data.countries.filter((c) => state.shown.has(c.iso) && c.efw.some((v) => v != null));
    const lastEfw = (c) => { for (let i = c.efw.length - 1; i >= 0; i--) if (c.efw[i] != null) return c.efw[i]; return null; };
    cs.sort((a, b) => lastEfw(b) - lastEfw(a));
    const yearsAll = d3.range(1950, data.meta.last + 1);
    const median = yearsAll.map((yy) => {
      const v = data.countries.map((c) => c.efw[idx(yy)] ?? c.efw_hist[idx(yy)]).filter((q) => q != null);
      return v.length >= 8 ? [yy, d3.median(v)] : null;
    }).filter(Boolean);
    const W = 200, H = 110, m = { t: 6, r: 14, b: 18, l: 22 };
    const x = d3.scaleLinear().domain([1950, data.meta.last]).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([0, 10]).range([H - m.b, m.t]);
    const cells = d3.select("#fraser").selectAll("div.sm").data(cs, (c) => c.iso).join("div").attr("class", "sm")
      .classed("dim", (c) => state.highlight && state.highlight !== c.iso).style("cursor", "pointer")
      .on("click", (ev, c) => toggleHighlight(c.iso));
    cells.selectAll("*").remove();
    cells.append("div").attr("class", "sm-title").text((c) => `${c.name} ${fmt1(lastEfw(c))}`);
    cells.each(function (c) {
      const svg = d3.select(this).append("svg").attr("viewBox", `0 0 ${W} ${H}`).style("width", "100%");
      svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickValues([1950, 1990, data.meta.last]).tickFormat(d3.format("d")).tickSize(3));
      svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).tickValues([0, 5, 10]).tickSize(3));
      svg.append("path").attr("d", d3.line().x((d) => x(d[0])).y((d) => y(d[1]))(median)).attr("fill", "none").attr("stroke", "#999").attr("stroke-dasharray", "3 3");
      const pts = [];
      data.years.forEach((yy, i) => {
        if (yy < 1950) return;
        if (c.efw[i] != null) pts.push({ yy, v: c.efw[i], hist: false, m: classify(c, i) });
        else if (c.efw_hist[i] != null) pts.push({ yy, v: c.efw_hist[i], hist: true, m: classify(c, i) });
      });
      for (let k = 1; k < pts.length; k++) {
        const a = pts[k - 1], b = pts[k];
        svg.append("line").attr("x1", x(a.yy)).attr("x2", x(b.yy)).attr("y1", y(a.v)).attr("y2", y(b.v))
          .attr("stroke", a.m ? MODEL_BY_KEY[a.m].color : "#bbb").attr("stroke-width", 1.6)
          .attr("stroke-dasharray", a.hist || b.hist ? "3 2" : null);
      }
      svg.selectAll("circle").data(pts).join("circle").attr("cx", (p) => x(p.yy)).attr("cy", (p) => y(p.v)).attr("r", 1.9)
        .attr("fill", (p) => (p.hist ? "var(--card)" : p.m ? MODEL_BY_KEY[p.m].color : "#bbb"))
        .attr("stroke", (p) => (p.m ? MODEL_BY_KEY[p.m].color : "#bbb"));
    });
  }

  // ---------- table ----------
  const COLS = [
    { key: "name", label: "Country", f: (s) => s.name },
    { key: "from", label: "From", f: (s) => s.from ?? "–" },
    { key: "first", label: "First income", f: (s) => (s.first ? fmtInt(s.first) : "–") },
    { key: "last", label: "Last income", f: (s) => (s.last ? fmtInt(s.last) : "–") },
    { key: "mult", label: "Multiple", f: (s) => (s.mult ? fmt1(s.mult) + "×" : "–") },
    { key: "growth", label: "Growth, % a year", f: (s) => (s.growth != null ? fmt2(s.growth) : "–") },
    { key: "excess", label: "Growth vs same-year average, pt a year", f: (s) => (s.excess != null ? signed(s.excess) : "–") },
    { key: "libdem", label: "Liberal democracy (0–1)", f: (s) => (s.libdem != null ? fmt2(s.libdem) : "–") },
    { key: "stown", label: "State ownership (0–4)", f: (s) => (s.stown != null ? fmt1(s.stown) : "–") },
    { key: "corr", label: "Corruption (0–100)", f: (s) => (s.corr != null ? fmt1(s.corr) : "–") },
    { key: "life", label: "Life expectancy, avg", f: (s) => (s.life != null ? fmt1(s.life) : "–") },
    { key: "top1", label: "Top 1% share, avg %", f: (s) => (s.top1 != null ? fmt1(s.top1) : "–") },
    { key: "efwLast", label: "Fraser, latest", f: (s) => (s.efwLast != null ? `${fmt1(s.efwLast)} (${s.efwYear})` : "–") },
    { key: "main", label: "Years in each model", f: null },
  ];
  function renderTable() {
    COLS.find((c) => c.key === "excess").label = `${O().short} vs ${O().benchTag}, ${O().u}`;
    const rows = data.countries.filter((c) => state.shown.has(c.iso)).map(countrySummary);
    const { key, dir } = state.sort;
    rows.sort((a, b) => {
      const va = a[key], vb = b[key];
      if (va == null) return 1; if (vb == null) return -1;
      return (typeof va === "string" ? va.localeCompare(vb) : va - vb) * dir;
    });
    const t = d3.select("#table");
    t.selectAll("thead").data([0]).join("thead").selectAll("tr").data([0]).join("tr")
      .selectAll("th").data(COLS).join("th").text((c) => c.label + (state.sort.key === c.key ? (dir > 0 ? " ▲" : " ▼") : ""))
      .on("click", (ev, c) => { if (c.key === "main") return; state.sort = { key: c.key, dir: state.sort.key === c.key ? -dir : (c.key === "name" ? 1 : -1) }; renderTable(); });
    const tr = t.selectAll("tbody").data([0]).join("tbody").selectAll("tr").data(rows, (s) => s.iso).join("tr")
      .classed("sel", (s) => s.iso === state.highlight).on("click", (ev, s) => toggleHighlight(s.iso));
    tr.selectAll("td").data((s) => COLS.map((c) => ({ c, s }))).join("td").each(function ({ c, s }) {
      const td = d3.select(this);
      if (c.f) { td.text(c.f(s)); return; }
      const total = d3.sum(Object.values(s.counts));
      td.html(`<span class="strip" title="${Object.entries(s.counts).map(([k, n]) => `${MODEL_BY_KEY[k].label}: ${n} years`).join("\n")}">` +
        MODELS.filter((mm) => s.counts[mm.key]).map((mm) => `<span style="width:${(100 * s.counts[mm.key]) / total}%;background:${mm.color}"></span>`).join("") + "</span>");
    });
  }

  const moreEl = document.getElementById("more");
  let moreDirty = true;
  function renderMore() {
    renderFactors(); renderLevels(); renderCompass(); renderScatter(); renderFraser(); renderTable(); renderIreland();
    moreDirty = false;
  }
  if (moreEl) moreEl.addEventListener("toggle", () => { if (moreEl.open && moreDirty) renderMore(); });
  function renderAll(heavy) {
    if (heavy) recompute();
    d3.select("#outcome-note").html(O().note);
    renderLede(); renderHowTo(); renderLines(); renderBars(); renderSwitch(); renderGiven();
    if (!moreEl || moreEl.open) renderMore();
    else moreDirty = true;
  }

  // ---------- Ireland and the UK before independence ----------
  function renderIreland() {
    const rows = (data.meta.irlUk || []).map(([y, ie, uk]) => ({ y, ie, uk, r: ie / uk }));
    if (!rows.length) return;
    const W = 960, H1 = 280, H2 = 170, gap = 36, m = { t: 12, r: 175, b: 28, l: 64 }, H = m.t + H1 + gap + H2 + m.b;
    const svg = d3.select("#ireland").selectAll("svg").data([0]).join("svg").attr("viewBox", `0 0 ${W} ${H}`);
    svg.selectAll("*").remove();
    const x = d3.scaleLinear().domain(d3.extent(rows, (d) => d.y)).range([m.l, W - m.r]);
    const y1 = d3.scaleLog().domain([1000, 10000]).range([m.t + H1, m.t]);
    const top2 = m.t + H1 + gap, y2 = d3.scaleLinear().domain([0.2, 0.8]).range([top2 + H2, top2]);
    const IE = "#2f9e72", UK = "#2b6cb0";
    // famine band
    [[y1.range()[1], y1.range()[0]], [top2, top2 + H2]].forEach(([a, b]) =>
      svg.append("rect").attr("x", x(1845)).attr("width", x(1852) - x(1845)).attr("y", a).attr("height", b - a).attr("fill", "currentColor").attr("opacity", 0.07));
    svg.append("g").attr("class", "axis grid").attr("transform", `translate(${m.l},0)`)
      .call(d3.axisLeft(y1).tickValues([1000, 2000, 3000, 5000, 8000]).tickFormat((d) => "$" + d3.format(",")(d)).tickSize(-(W - m.l - m.r)));
    svg.append("g").attr("class", "axis grid").attr("transform", `translate(${m.l},0)`)
      .call(d3.axisLeft(y2).ticks(6).tickFormat(d3.format(".0%")).tickSize(-(W - m.l - m.r)));
    svg.append("g").attr("class", "axis").attr("transform", `translate(0,${top2 + H2})`).call(d3.axisBottom(x).tickFormat(d3.format("d")).ticks(8));
    const line = (f, yS) => d3.line().x((d) => x(d.y)).y((d) => yS(f(d)));
    svg.append("path").datum(rows).attr("fill", "none").attr("stroke", UK).attr("stroke-width", 2.2).attr("d", line((d) => d.uk, y1));
    svg.append("path").datum(rows).attr("fill", "none").attr("stroke", IE).attr("stroke-width", 2.2).attr("d", line((d) => d.ie, y1));
    svg.append("path").datum(rows).attr("fill", "none").attr("stroke", "currentColor").attr("stroke-width", 2).attr("d", line((d) => d.r, y2));
    const last = rows[rows.length - 1];
    svg.append("text").attr("x", x(last.y) + 6).attr("y", y1(last.uk) + 4).attr("fill", UK).text(`United Kingdom $${d3.format(",")(last.uk)}`);
    svg.append("text").attr("x", x(last.y) + 6).attr("y", y1(last.ie) + 4).attr("fill", IE).text(`Ireland $${d3.format(",")(last.ie)}`);
    svg.append("text").attr("x", x(last.y) + 6).attr("y", y2(last.r) + 4).text(`${d3.format(".0%")(last.r)} in ${last.y}`);
    svg.append("text").attr("x", m.l).attr("y", top2 - 10).style("opacity", 0.7).text("Irish income per person as a share of the UK's");
    svg.append("text").attr("x", (x(1845) + x(1852)) / 2).attr("y", m.t + 14).attr("text-anchor", "middle").style("opacity", 0.6).style("font-size", "12px").text("Famine");
    // hover
    svg.append("rect").attr("x", m.l).attr("y", m.t).attr("width", W - m.l - m.r).attr("height", H - m.t - m.b).attr("fill", "transparent")
      .on("mousemove", (ev) => {
        const yr = Math.round(x.invert(d3.pointer(ev, svg.node())[0]));
        const d = rows.find((q) => q.y === yr); if (!d) return;
        showTip(ev, `<strong>${d.y}</strong><br>Ireland $${d3.format(",")(d.ie)} · United Kingdom $${d3.format(",")(d.uk)}<br>Ireland ${d3.format(".0%")(d.r)} of the UK`);
      }).on("mouseleave", hideTip);
    const at = (yr) => rows.find((d) => d.y === yr), pc = (yr) => d3.format(".0%")(at(yr).r);
    const peak = rows.reduce((a, b) => (b.r > a.r ? b : a));
    const low = rows.reduce((a, b) => (b.r < a.r ? b : a));
    d3.select("#ireland-note").text(
      `Irish income per person was ${pc(1842)} of the UK's in 1842 and fell to ${d3.format(".0%")(low.r)} in ${low.y}, during the Famine. It then caught up, to ${d3.format(".0%")(peak.r)} in ${peak.y}, partly because emigration and famine deaths halved the population (8.3 million in 1845, 4.3 million in 1913), and slipped back to ${pc(1913)} by 1913, when Irish output stalled. ` +
      `Caveats: the two lines come from different sources and methods, and Maddison's UK series for these years may itself include Ireland, which would make the gap with Britain alone somewhat larger than shown.`);
  }
  function initFullscreen() {
    let active = null;
    function setOpen(frame, open) {
      if (active && active !== frame) setOpen(active, false);
      frame.classList.toggle("is-fullscreen", open);
      document.body.classList.toggle("has-fullscreen", open);
      const btn = frame.querySelector(".fs-btn");
      if (btn) {
        btn.textContent = open ? "✕ Exit full screen" : "⤢ Full screen";
        btn.setAttribute("aria-label", open ? "Exit full screen" : "View chart full screen");
        btn.setAttribute("aria-pressed", open ? "true" : "false");
      }
      if (open) {
        const heading = frame.closest("section")?.querySelector("h2, h3");
        const titleEl = frame.querySelector(".fs-title");
        if (titleEl && heading) titleEl.textContent = heading.textContent.replace(/^\d+\s*/, "").trim();
      }
      active = open ? frame : null;
    }
    document.querySelectorAll(".chart, .small-multiples").forEach((el) => {
      if (el.closest(".chart-frame")) return;
      const frame = document.createElement("div");
      frame.className = "chart-frame";
      const bar = document.createElement("div");
      bar.className = "chart-frame-bar";
      const title = document.createElement("span");
      title.className = "fs-title";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fs-btn";
      btn.textContent = "⤢ Full screen";
      btn.setAttribute("aria-label", "View chart full screen");
      btn.setAttribute("aria-pressed", "false");
      btn.addEventListener("click", () => setOpen(frame, !frame.classList.contains("is-fullscreen")));
      bar.append(title, btn);
      el.parentNode.insertBefore(frame, el);
      frame.append(bar, el);
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && active) setOpen(active, false);
    });
  }

  initFullscreen();
  recompute();
  renderAll(false);
})();
