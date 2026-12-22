// Generates docs/defaults.json so the default initial view renders without
// running bootstrap simulations on the browser's main thread.
// Re-run whenever docs/data.json or docs/analysis.js changes:
//   node scripts/build-defaults.js
"use strict";

const fs = require("fs");
const path = require("path");
const Analysis = require("../docs/analysis.js");

const dataPath = path.join(__dirname, "..", "docs", "data.json");
const outPath = path.join(__dirname, "..", "docs", "defaults.json");
const data = JSON.parse(fs.readFileSync(dataPath, "utf8"));

const from = 1900;
const to = data.meta.lastIncome;
const lag = 1;
const r4 = (v) => (v == null || !Number.isFinite(v) ? v : Math.round(v * 1e4) / 1e4);
const roundRow = (row) => ({
  ...row,
  raw: r4(row.raw),
  adj: r4(row.adj),
  rawCI: row.rawCI ? row.rawCI.map(r4) : row.rawCI,
  adjCI: row.adjCI ? row.adjCI.map(r4) : row.adjCI,
});
const roundGroups = (groups) =>
  Object.fromEntries(
    Object.entries(groups).map(([k, g]) => [k, { v: r4(g.v), ci: g.ci.map(r4) }])
  );

const r = Analysis.analyse(data, { from, to, lag, outcome: "income" });
const acc = new Map();
const perCM = {};
r.obs.forEach((o, k) => {
  const a = acc.get(o.c) || { s: 0, n: 0 };
  a.s += o.w * r.residual[k];
  a.n += o.w;
  acc.set(o.c, a);
  const iso = data.countries[o.c].iso;
  const cm = perCM[iso] || (perCM[iso] = {});
  const t = cm[o.m] || (cm[o.m] = { sAdj: 0, sRaw: 0, n: 0 });
  t.sAdj += o.w * r.residual[k];
  t.sRaw += o.w * o.g;
  t.n += o.w;
});
const excess = Object.fromEntries(
  [...acc].map(([c, a]) => [data.countries[c].iso, r4(a.s / a.n)])
);
const countryModel = {};
for (const [iso, models] of Object.entries(perCM)) {
  countryModel[iso] = {};
  for (const [m, t] of Object.entries(models)) {
    countryModel[iso][m] = [r4(t.sAdj / t.n), r4(t.sRaw / t.n), t.n];
  }
}

const trimSw = (sw) => ({
  kind: sw.kind,
  label: sw.label,
  countries: sw.countries,
  series: sw.series.map((p) => ({ ...p, v: r4(p.v), lo: r4(p.lo), hi: r4(p.hi) })),
  events: sw.events.map(({ name, year, went }) => ({ name, year, went })),
});

const swDem = Analysis.switchEvents(data, { kind: "to_dem", from, to });
const swMkt = Analysis.switchEvents(data, { kind: "from_market", from, to });
const given = Analysis.givenIncome(data, { from, to, measure: "hedu" });
const factors = Analysis.factorEffects(data, {
  from, to, lag, within: false, horizon: "year", outcome: "income",
});

const payload = {
  from,
  to,
  lag,
  result: {
    rows: r.rows.map(roundRow),
    groups: roundGroups(r.groups),
  },
  excess,
  countryModel,
  switches: { dem: trimSw(swDem), mkt: trimSw(swMkt) },
  given: {
    measure: given.measure,
    label: given.label,
    unit: given.unit,
    rows: given.rows.map(roundRow),
    groups: roundGroups(given.groups),
  },
  factors: factors.map((f) => ({
    ...f,
    b: r4(f.b),
    r: r4(f.r),
    ci: f.ci.map(r4),
  })),
};

const json = JSON.stringify(payload);
fs.writeFileSync(outPath, json);
console.log(`Wrote ${outPath} (${(json.length / 1024).toFixed(1)} KB)`);
