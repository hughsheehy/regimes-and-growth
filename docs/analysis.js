// Classification and growth analysis. No DOM here, so it also runs under Node for checks.
(function (root) {
  "use strict";

  // Cut-offs on V-Dem's state ownership of the economy (v2clstown_osp, 0-4,
  // where 0 = the state owns almost everything and 4 = very little).
  const STATE_RUN_BELOW = 1.0;
  const MARKET_FROM = 2.5;

  const MODELS = [
    { key: "dem_market", label: "Democracy, market economy", color: "#2b6cb0" },
    { key: "dem_mixed", label: "Democracy, mixed economy", color: "#2f9e72" },
    { key: "dem_state", label: "Democracy, state-run economy", color: "#9ccf5a" },
    { key: "aut_market", label: "Autocracy, market economy", color: "#d99a1e" },
    { key: "aut_mixed", label: "Autocracy, mixed economy", color: "#d4622b" },
    { key: "aut_state", label: "Autocracy, state-run economy", color: "#9b1c31" },
    { key: "dep", label: "Colony or dependent territory", color: "#8f8577" },
  ];
  const OIL = new Set(["SAU", "KWT", "QAT", "ARE", "BHR", "OMN", "IRQ", "IRN", "LBY", "DZA", "NGA", "AGO", "GNQ", "GAB", "COG", "VEN", "TTO", "YEM", "SDN"]);
  const MODEL_BY_KEY = Object.fromEntries(MODELS.map((m) => [m.key, m]));

  function economy(stown) {
    if (stown == null) return null;
    if (stown < STATE_RUN_BELOW) return "state";
    if (stown < MARKET_FROM) return "mixed";
    return "market";
  }

  // Model of country c in year index i, or null when V-Dem has no figure.
  function classify(c, i) {
    if (i < 0 || i >= c.indep.length) return null;
    if (c.indep[i] === 0) return "dep";
    const reg = c.regime[i];
    const eco = economy(c.stown[i]);
    if (reg == null || eco == null) return null;
    return (reg >= 2 ? "dem_" : "aut_") + eco;
  }

  // One observation per country-year with income in both t and t+1 (no interpolation).
  // lag: the model is taken from year t - lag.
  // What is being explained: income growth per person (log change * 100 / n).
  // Compared with the average growth of all countries in the same year only.
  // Starting income is deliberately not adjusted for by default: if a model
  // helped make countries rich, adjusting for income would take away its credit.
  const OUTCOMES = {
    income: { series: "gdppc", maxGap: 1, change: (a, b, n) => (100 * Math.log(b / a)) / n, level: () => 0, skipFactors: [] },
  };

  // One observation per pair of consecutive published figures at most maxGap
  // years apart (for income, consecutive years only). Nothing is interpolated.
  // w = years covered, used as the weight. The model is taken from year t - lag.
  function observations(data, from, to, lag, outcome = "income", opts = {}) {
    const O = OUTCOMES[outcome];
    const { dropOil = false, adjustIncome = false } = opts;
    const y0 = data.years[0];
    const obs = [];
    data.countries.forEach((c, ci) => {
      if (dropOil && OIL.has(c.iso)) return;
      const v = c[O.series];
      for (let y = from; y < to; y++) {
        const a = v[y - y0];
        if (a == null) continue;
        let y2 = null;
        for (let k = 1; k <= O.maxGap && y + k <= to; k++) if (v[y + k - y0] != null) { y2 = y + k; break; }
        if (y2 == null) continue;
        const m = classify(c, y - y0 - lag);
        if (m != null) {
          obs.push({
            c: ci, reg: c.region, year: y,
            g: O.change(a, v[y2 - y0], y2 - y),
            lny: adjustIncome ? Math.log(a) : O.level(a),
            band: O.band ? Math.floor(a / O.band) : null,
            m, w: y2 - y,
          });
        }
        y = y2 - 1; // next interval starts where this one ends
      }
    });
    return obs;
  }

  // Change in excess of what the year (or year × region) and optional starting
  // level predict: by Frisch-Waugh (demean within group), weighted.
  function residuals(obs, opts = {}) {
    const { byRegion = false } = opts;
    const byGroup = new Map();
    if (obs.length && obs[0].band != null) return residualsBanded(obs, opts);
    const gKey = (o) => (byRegion ? o.year + "|" + o.reg : o.year);
    obs.forEach((o) => {
      const k = gKey(o);
      let s = byGroup.get(k);
      if (!s) byGroup.set(k, (s = { w: 0, g: 0, x: 0 }));
      s.w += o.w; s.g += o.w * o.g; s.x += o.w * o.lny;
    });
    let sxy = 0, sxx = 0;
    const gt = new Float64Array(obs.length), xt = new Float64Array(obs.length);
    obs.forEach((o, k) => {
      const s = byGroup.get(gKey(o));
      gt[k] = o.g - s.g / s.w;
      xt[k] = o.lny - s.x / s.w;
      sxy += o.w * gt[k] * xt[k];
      sxx += o.w * xt[k] * xt[k];
    });
    const beta = sxx > 0 ? sxy / sxx : 0;
    const e = new Float64Array(obs.length);
    for (let k = 0; k < obs.length; k++) e[k] = gt[k] - beta * xt[k];
    return { e, beta };
  }

  // Year (or year × region) effects plus starting-level band effects, weighted,
  // by alternating demeaning until it settles.
  function residualsBanded(obs, opts = {}) {
    const { byRegion = false } = opts;
    const n = obs.length, e = new Float64Array(n), w = new Float64Array(n);
    const ky = new Int32Array(n), kb = new Int32Array(n);
    const yMap = new Map();
    let bMin = Infinity;
    for (const o of obs) if (o.band < bMin) bMin = o.band;
    let ny = 0, nb = 0;
    obs.forEach((o, k) => {
      e[k] = o.g; w[k] = o.w;
      const gk = byRegion ? o.year + "|" + o.reg : o.year;
      let yi = yMap.get(gk);
      if (yi === undefined) { yi = ny++; yMap.set(gk, yi); }
      ky[k] = yi;
      kb[k] = o.band - bMin;
      if (kb[k] >= nb) nb = kb[k] + 1;
    });
    const pass = (K, m) => {
      const s = new Float64Array(m), t = new Float64Array(m);
      for (let k = 0; k < n; k++) { s[K[k]] += w[k] * e[k]; t[K[k]] += w[k]; }
      let moved = 0;
      for (let j = 0; j < m; j++) { if (t[j]) { s[j] /= t[j]; if (Math.abs(s[j]) > moved) moved = Math.abs(s[j]); } }
      for (let k = 0; k < n; k++) e[k] -= s[K[k]];
      return moved;
    };
    for (let it = 0; it < 100; it++) if (Math.max(pass(ky, ny), pass(kb, nb)) < 1e-4) break;
    return { e, beta: null };
  }

  // Democracies and autocracies pooled (colonies left out), and the gap between them.
  function groupMeans(obs, values) {
    const s = { dem: [0, 0], aut: [0, 0] };
    obs.forEach((o, k) => {
      const g = o.m && o.m.startsWith("dem_") ? "dem" : o.m && o.m.startsWith("aut_") ? "aut" : null;
      if (g) { s[g][0] += o.w * values[k]; s[g][1] += o.w; }
    });
    const dem = s.dem[0] / s.dem[1], aut = s.aut[0] / s.aut[1];
    return { dem, aut, gap: dem - aut };
  }

  function meansByModel(obs, values) {
    const s = {};
    obs.forEach((o, k) => {
      const t = s[o.m] || (s[o.m] = { sum: 0, w: 0 });
      t.sum += o.w * values[k]; t.w += o.w;
    });
    const out = {};
    for (const k in s) out[k] = s[k].sum / s[k].w;
    return out;
  }

  // Small seeded generator so the intervals do not jump on every redraw.
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function quantile(sorted, q) {
    if (!sorted.length) return null;
    const p = (sorted.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (p - lo);
  }

  // Estimates by model, raw and adjusted, with 95% intervals from a bootstrap
  // that resamples whole countries (years of one country are not independent).
  function analyse(data, opts) {
    const { from, to, lag = 0, outcome = "income", reps = 400, seed = 7, dropOil = false, adjustIncome = false, byRegion = false } = opts;
    const obs = observations(data, from, to, lag, outcome, { dropOil, adjustIncome });
    const res = residuals(obs, { byRegion });
    const raw = meansByModel(obs, obs.map((o) => o.g));
    const adj = meansByModel(obs, res.e);

    const byCountry = new Map();
    obs.forEach((o) => {
      if (!byCountry.has(o.c)) byCountry.set(o.c, []);
      byCountry.get(o.c).push(o);
    });
    const ids = [...byCountry.keys()];
    const draws = { raw: {}, adj: {}, groups: { dem: [], aut: [], gap: [] } };
    MODELS.forEach((m) => { draws.raw[m.key] = []; draws.adj[m.key] = []; });
    const rand = rng(seed);
    for (let b = 0; b < reps; b++) {
      const sample = [];
      for (let j = 0; j < ids.length; j++) {
        const pick = byCountry.get(ids[Math.floor(rand() * ids.length)]);
        for (const o of pick) sample.push(o);
      }
      const rr = residuals(sample, { byRegion });
      const mr = meansByModel(sample, sample.map((o) => o.g));
      const ma = meansByModel(sample, rr.e);
      for (const k in mr) draws.raw[k].push(mr[k]);
      for (const k in ma) draws.adj[k].push(ma[k]);
      const gm = groupMeans(sample, rr.e);
      for (const k in gm) draws.groups[k].push(gm[k]);
    }

    const rows = MODELS.map((m) => {
      const mine = obs.filter((o) => o.m === m.key);
      const countries = new Set(mine.map((o) => o.c));
      const ci = (arr) => {
        const s = arr.slice().sort((a, b) => a - b);
        return [quantile(s, 0.025), quantile(s, 0.975)];
      };
      return {
        key: m.key, label: m.label, color: m.color,
        n: mine.reduce((t, o) => t + o.w, 0), countries: countries.size,
        raw: raw[m.key] ?? null, rawCI: ci(draws.raw[m.key]),
        adj: adj[m.key] ?? null, adjCI: ci(draws.adj[m.key]),
        // share of bootstrap draws where the model is missing entirely
        coverage: draws.adj[m.key].length / reps,
      };
    });
    const gp = groupMeans(obs, res.e);
    const ciOf = (arr) => { const t = arr.slice().sort((a, b) => a - b); return [quantile(t, 0.025), quantile(t, 0.975)]; };
    const groups = {};
    for (const k in gp) groups[k] = { v: gp[k], ci: ciOf(draws.groups[k]) };
    return { obs, rows, groups, beta: res.beta, residual: res.e };
  }

  // Factors compared against growth. sign: which way is "more" of the label.
  const FACTORS = [
    { key: "libdem", label: "More democracy (liberal democracy index)", source: "V-Dem", get: (c, i) => c.libdem[i] },
    { key: "stown", label: "Less state ownership of the economy", source: "V-Dem", get: (c, i) => c.stown[i] },
    { key: "corr", label: "More corruption", source: "V-Dem", get: (c, i) => c.corr[i] },
    { key: "efw", label: "More economic freedom (Fraser, 1970 on)", source: "Fraser", get: (c, i) => c.efw[i] },
    { key: "life", label: "Longer life expectancy", source: "OWID", get: (c, i) => c.life[i] },
    { key: "top1", label: "Higher top 1% share of income (more inequality)", source: "WID", get: (c, i) => c.top1[i] },
  ];

  // Points of growth above expected that go with one standard deviation more of
  // each factor, measured lag years earlier. within: compare each country with
  // itself over time (removes everything fixed about a country).
  function factorEffects(data, opts) {
    const { from, to, lag = 1, within = false, horizon = "year", outcome = "income", reps = 300, seed = 11 } = opts;
    const obs = observations(data, from, to, lag, outcome);
    const y0 = data.years[0];
    const byCAll = new Map();
    obs.forEach((o) => { if (!byCAll.has(o.c)) byCAll.set(o.c, []); byCAll.get(o.c).push(o); });
    const allIds = [...byCAll.keys()];

    function buildPts(obsArr, residArr, f) {
      const pts = [];
      if (horizon === "decade") {
        // Average growth above expected per country and calendar decade (at least
        // 8 of its 10 years), against the factor near the start of the decade (within 2 years).
        const dec = new Map();
        obsArr.forEach((o, k) => {
          const d0 = Math.floor(o.year / 10) * 10, key = (o.b ?? o.c) + "_" + d0;
          const t = dec.get(key) || { c: o.c, b: o.b, d0, s: 0, n: 0 };
          t.s += o.w * residArr[k]; t.n += o.w; dec.set(key, t);
        });
        dec.forEach((t) => {
          if (t.n < 8) return;
          let v = null;
          for (let y = t.d0; y <= t.d0 + 2 && v == null; y++) v = f.get(data.countries[t.c], y - y0 - lag);
          if (v != null) pts.push({ c: t.c, b: t.b, x: v, e: t.s / t.n });
        });
      } else {
        obsArr.forEach((o, k) => {
          const v = f.get(data.countries[o.c], o.year - y0 - lag);
          if (v != null) pts.push({ c: o.c, b: o.b, x: v, e: residArr[k] });
        });
      }
      return pts;
    }

    const resFull = residuals(obs);
    // Pre-generate bootstrap country draws so residuals are recomputed cleanly per draw
    const rand = rng(seed);
    const bootSamples = [];
    for (let r = 0; r < reps; r++) {
      const sample = [];
      for (let j = 0; j < allIds.length; j++) {
        // tag each draw so a country drawn twice is demeaned as two clusters
        for (const o of byCAll.get(allIds[Math.floor(rand() * allIds.length)])) sample.push({ ...o, b: j });
      }
      bootSamples.push({ sample, e: residuals(sample).e });
    }

    return FACTORS.filter((f) => !OUTCOMES[outcome].skipFactors.includes(f.key)).map((f) => {
      const pts = buildPts(obs, resFull.e, f);
      const est = (samplePts) => {
        let xs = samplePts.map((p) => p.x), es = samplePts.map((p) => p.e);
        if (within) {
          const g = new Map();
          samplePts.forEach((p, k) => {
            const key = p.b ?? p.c;
            const t = g.get(key) || { x: 0, e: 0, n: 0 };
            t.x += xs[k]; t.e += es[k]; t.n++; g.set(key, t);
          });
          xs = xs.map((x, k) => { const t = g.get(samplePts[k].b ?? samplePts[k].c); return x - t.x / t.n; });
          es = es.map((e, k) => { const t = g.get(samplePts[k].b ?? samplePts[k].c); return e - t.e / t.n; });
        }
        const n = xs.length;
        if (n < 20) return null;
        const mx = xs.reduce((a, b) => a + b, 0) / n, me = es.reduce((a, b) => a + b, 0) / n;
        let sxx = 0, sxe = 0, see = 0;
        for (let k = 0; k < n; k++) { const dx = xs[k] - mx, de = es[k] - me; sxx += dx * dx; sxe += dx * de; see += de * de; }
        if (sxx === 0) return null;
        const sd = Math.sqrt(sxx / n);
        return { b: (sxe / sxx) * sd, r: sxe / Math.sqrt(sxx * see) };
      };
      const point = est(pts);
      const bs = [];
      for (const { sample, e } of bootSamples) {
        const resEst = est(buildPts(sample, e, f));
        if (resEst) bs.push(resEst.b);
      }
      bs.sort((a, b) => a - b);
      const countries = new Set(pts.map((p) => p.c)).size;
      return {
        key: f.key, label: f.label, source: f.source, n: pts.length, countries,
        b: point ? point.b : null, r: point ? point.r : null,
        ci: [quantile(bs, 0.025), quantile(bs, 0.975)],
      };
    });
  }

  // ---------- health and education for a given income ----------
  // A level comparison, not a change: every fifth year, each country's figure
  // is set against countries with a similar income (log-income bands of 0.25,
  // about 28% wide) in the same year. The model is the one the country had for
  // most of the previous 20 years, because levels like these build up slowly.
  const GIVEN = {
    hedu: { label: "Health and education index (0–100)", unit: "points", get: (c, i) => (c.hedu[i] == null ? null : 100 * c.hedu[i]) },
    life: { label: "Life expectancy (years)", unit: "years", get: (c, i) => c.life[i] },
    school: { label: "Years of schooling", unit: "years", get: (c, i) => c.school[i] },
    // the whole index; a third of it is income, so at the same income it
    // mostly reflects health and education
    hdi: { label: "Human development index, whole (0–100)", unit: "points", get: (c, i) => (c.hdi[i] == null ? null : 100 * c.hdi[i]) },
  };
  function mainModel(c, i, span = 20) {
    const n = {};
    let total = 0;
    for (let k = i - span + 1; k <= i; k++) { const m = classify(c, k); if (m) { n[m] = (n[m] || 0) + 1; total++; } }
    if (total < span / 2) return null;
    return Object.entries(n).sort((p, q) => q[1] - p[1])[0][0];
  }
  function givenIncome(data, opts) {
    const { from, to, measure = "hedu", reps = 400, seed = 9, bandWidth = 0.25, span = 20, dropOil = false, byRegion = false } = opts;
    const G = GIVEN[measure], y0 = data.years[0];
    const obs = [];
    data.countries.forEach((c, ci) => {
      if (dropOil && OIL.has(c.iso)) return;
      for (let y = Math.ceil(from / 5) * 5; y <= to; y += 5) {
        const i = y - y0, v = G.get(c, i), inc = c.gdppc[i];
        if (v == null || inc == null) continue;
        const m = mainModel(c, i, span);
        if (m) obs.push({ c: ci, reg: c.region, year: y, g: v, band: Math.floor(Math.log(inc) / bandWidth), lny: Math.log(inc), m, w: 1 });
      }
    });
    const res = residualsBanded(obs, { byRegion });
    const raw = meansByModel(obs, obs.map((o) => o.g)), adj = meansByModel(obs, res.e);
    const byC = new Map();
    obs.forEach((o) => { if (!byC.has(o.c)) byC.set(o.c, []); byC.get(o.c).push(o); });
    const ids = [...byC.keys()], rand = rng(seed);
    const draws = {}, gDraws = { dem: [], aut: [], gap: [] };
    MODELS.forEach((m) => { draws[m.key] = []; });
    for (let b = 0; b < reps; b++) {
      const sample = [];
      for (let j = 0; j < ids.length; j++) sample.push(...byC.get(ids[Math.floor(rand() * ids.length)]));
      const re = residualsBanded(sample, { byRegion }).e;
      const ma = meansByModel(sample, re);
      for (const k in ma) draws[k].push(ma[k]);
      const gm = groupMeans(sample, re);
      for (const k in gm) gDraws[k].push(gm[k]);
    }
    const gp = groupMeans(obs, res.e), groups = {};
    for (const k in gp) { const t = gDraws[k].sort((p, q) => p - q); groups[k] = { v: gp[k], ci: [quantile(t, 0.025), quantile(t, 0.975)] }; }
    const rows = MODELS.map((m) => {
      const mine = obs.filter((o) => o.m === m.key);
      const d = draws[m.key].sort((p, q) => p - q);
      return { key: m.key, label: m.label, color: m.color, n: mine.length, countries: new Set(mine.map((o) => o.c)).size,
        raw: raw[m.key] ?? null, adj: adj[m.key] ?? null, adjCI: [quantile(d, 0.025), quantile(d, 0.975)] };
    });
    return { measure, label: G.label, unit: G.unit, obs, residual: res.e, rows, groups };
  }

  // ---------- before and after a change of model ----------
  // Major oil and gas exporters: their income follows the oil price far more
  // than any model, so they are left out of the before-and-after comparisons
  // (as growth studies such as Mankiw, Romer and Weil 1992 leave them out).
  // Each kind of switch: which side of the line a country-year is on.
  // null = not classifiable (no V-Dem figure, or not independent).
  const SWITCHES = {
    to_dem: { label: "to democracy", from: "autocracy", to: "democracy", side: (c, i) => (c.indep[i] !== 1 || c.regime[i] == null ? null : c.regime[i] >= 2) },
    to_aut: { label: "to autocracy", from: "democracy", to: "autocracy", side: (c, i) => (c.indep[i] !== 1 || c.regime[i] == null ? null : c.regime[i] < 2) },
    to_market: { label: "to a market economy", from: "a mixed or state-run economy", to: "a market economy", side: (c, i) => (c.indep[i] !== 1 || c.stown[i] == null ? null : c.stown[i] >= MARKET_FROM) },
    from_market: { label: "away from a market economy", from: "a market economy", to: "a mixed or state-run economy", side: (c, i) => (c.indep[i] !== 1 || c.stown[i] == null ? null : c.stown[i] < MARKET_FROM) },
  };

  // An event is a year t when a country crosses to the new side after at least
  // `settled` years in a row on the old side. Whatever happens afterwards
  // (including switching back) is kept: the question is what followed the switch.
  // Income is compared with year t-1: for each horizon h, the change in log
  // income from t-1 to t+h, minus the average change over the same years in
  // the comparison countries: those on the old side in t-1 that did not
  // cross at any point from t to t+h.
  function switchEvents(data, opts) {
    const {
      kind, from, to, pre = 10, post = 25, settled = 5, reps = 300, seed = 5,
      match = Math.log(2), sameRegion = true, dropOil = true, dest = null,
      minJump = 0, agg = "mean", condControls = true,
    } = opts;
    const S = SWITCHES[kind];
    const y0 = data.years[0], n = data.years.length;
    const C = data.countries;
    const side = C.map((c) => data.years.map((_, i) => S.side(c, i)));
    const lny = C.map((c) => c.gdppc.map((v) => (v == null ? null : Math.log(v))));
    // first year index at or after i where the country is on the new side (or not classifiable)
    const crossAt = side.map((sd) => {
      const out = new Array(n).fill(n);
      for (let i = n - 1; i >= 0; i--) out[i] = sd[i] === false ? (i + 1 < n ? out[i + 1] : n) : i;
      return out;
    });
    const events = [];
    const noMatchByH = {};
    const censoredByH = {};
    for (let h = -pre; h <= post; h++) { noMatchByH[h] = 0; censoredByH[h] = 0; }
    C.forEach((c, ci) => {
      if (dropOil && OIL.has(c.iso)) return;
      for (let i = settled; i < n; i++) {
        const yr = y0 + i;
        if (yr < from || yr > to || side[ci][i] !== true) continue;
        let ok = true;
        for (let k = 1; k <= settled; k++) if (side[ci][i - k] !== false) { ok = false; break; }
        if (!ok || lny[ci][i - 1] == null) continue;
        if (minJump > 0 && (kind === "to_market" || kind === "from_market")) {
          if (c.stown[i] == null || c.stown[i - 1] == null || Math.abs(c.stown[i] - c.stown[i - 1]) < minJump) continue;
        }
        const path = {};
        for (let h = -pre; h <= post; h++) {
          const j = i + h;
          if (j < 0 || j >= n || lny[ci][j] == null) { censoredByH[h]++; continue; }
          // comparison: on the old side at t-1, and (if condControls) no crossing from t to t+max(h,0)
          const last = condControls ? i + Math.max(h, 0) : i;
          const diffs = [];
          for (let k = 0; k < C.length; k++) {
            if (k === ci || side[k][i - 1] !== false || crossAt[k][i] <= last) continue;
            if (sameRegion && C[k].region !== c.region) continue;
            if (dropOil && OIL.has(C[k].iso)) continue;
            const a = lny[k][i - 1], b = lny[k][j];
            if (a == null || b == null) continue;
            // similar income at the start: within a factor of exp(match)
            if (Math.abs(a - lny[ci][i - 1]) > match) continue;
            diffs.push(b - a);
          }
          // the median comparison country, so that a few oil booms or wars
          // among the comparison countries do not set the benchmark
          if (diffs.length >= 3) path[h] = 100 * ((lny[ci][j] - lny[ci][i - 1]) - quantile(diffs.sort((p, q) => p - q), 0.5));
          else noMatchByH[h]++;
        }
        // where a move away from a market economy went: state-run if state
        // ownership fell below the state-run line within five years, else mixed
        let lowest = Infinity;
        for (let k = i; k <= Math.min(i + 5, n - 1); k++) if (c.stown[k] != null) lowest = Math.min(lowest, c.stown[k]);
        const went = lowest < STATE_RUN_BELOW ? "state" : "mixed";
        if (dest && went !== dest) continue;
        events.push({ c: ci, iso: c.iso, name: c.name, year: yr, path, went });
      }
    });
    const hs = [];
    for (let h = -pre; h <= post; h++) hs.push(h);
    const aggAt = (evs, h) => {
      const vals = [];
      for (const e of evs) if (e.path[h] != null) vals.push(e.path[h]);
      if (!vals.length) return null;
      if (agg === "median") return { v: quantile(vals.sort((p, q) => p - q), 0.5), n: vals.length };
      return { v: vals.reduce((a, b) => a + b, 0) / vals.length, n: vals.length };
    };
    // bootstrap over countries (a country can have several events)
    const byC = new Map();
    events.forEach((e) => { if (!byC.has(e.c)) byC.set(e.c, []); byC.get(e.c).push(e); });
    const ids = [...byC.keys()];
    const rand = rng(seed);
    const draws = hs.map(() => []);
    for (let r = 0; r < reps && ids.length; r++) {
      const sample = [];
      for (let j = 0; j < ids.length; j++) sample.push(...byC.get(ids[Math.floor(rand() * ids.length)]));
      hs.forEach((h, k) => { const m = aggAt(sample, h); if (m) draws[k].push(m.v); });
    }
    const pct = (x) => 100 * (Math.exp(x / 100) - 1); // log points -> percent
    const series = hs.map((h, k) => {
      const m = aggAt(events, h);
      const d = draws[k].sort((a, b) => a - b);
      return m && m.n >= 5 ? { h, v: pct(m.v), n: m.n, noMatch: noMatchByH[h], censored: censoredByH[h], lo: pct(quantile(d, 0.025)), hi: pct(quantile(d, 0.975)) } : null;
    }).filter(Boolean);
    return { kind, label: S.label, events, series, countries: ids.length };
  }

  const api = { OIL, GIVEN, givenIncome, SWITCHES, switchEvents, OUTCOMES, MODELS, MODEL_BY_KEY, FACTORS, STATE_RUN_BELOW, MARKET_FROM, economy, classify,
    observations, residuals, analyse, factorEffects };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Analysis = api;
})(typeof window !== "undefined" ? window : globalThis);
