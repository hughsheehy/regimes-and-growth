#!/usr/bin/env node
// Print every row of the robustness table in docs/index.html directly from
// docs/data.json and docs/analysis.js so the published numbers stay in sync.
"use strict";

const fs = require("fs");
const path = require("path");
const Analysis = require(path.join(__dirname, "..", "docs", "analysis.js"));

const data = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data.json"), "utf8"));
const TO = data.meta.lastIncome;

const clear = (ci) => ci && (ci[0] > 0 || ci[1] < 0);
const s2 = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2) + (v === 0 ? "" : "");
const s1 = (v) => {
  const r = Math.round(v * 10) / 10;
  return (r > 0 ? "+" : r < 0 ? "−" : "") + Math.abs(r).toFixed(1);
};
const spct = (v) => {
  const r = Math.round(v);
  return (r > 0 ? "+" : r < 0 ? "−" : "") + Math.abs(r) + "%";
};
const fmt2ci = (v, ci) => `${s2(v)} (${s2(ci[0])} to ${s2(ci[1])})${clear(ci) ? "*" : ""}`;
const fmt1ci = (v, ci) => `${s1(v)} (${s1(ci[0])} to ${s1(ci[1])})${clear(ci) ? "*" : ""}`;
const fmtPci = (p) => `${spct(p.v)} (${spct(p.lo)} to ${spct(p.hi)})${clear([p.lo, p.hi]) ? "*" : ""} [n=${p.n}]`;

console.log("=== 1a. Democracies taken together (points a year) ===");
const s1a = [
  ["Main: same-year average, model at start of year", { from: 1900, to: TO, lag: 1 }],
  ["Model at the end of the year", { from: 1900, to: TO, lag: 0 }],
  ["Model five years earlier", { from: 1900, to: TO, lag: 5 }],
  ["1900–1949 only", { from: 1900, to: 1949, lag: 1 }],
  ["1950–1989 only", { from: 1950, to: 1989, lag: 1 }],
  ["1990 onwards only", { from: 1990, to: TO, lag: 1 }],
  ["1950 onwards only", { from: 1950, to: TO, lag: 1 }],
  ["Oil exporters left out", { from: 1900, to: TO, lag: 1, dropOil: true }],
  ["Same year × region average", { from: 1900, to: TO, lag: 1, byRegion: true }],
  ["Adjusted for starting income", { from: 1900, to: TO, lag: 1, adjustIncome: true }],
];
for (const [label, opts] of s1a) {
  const r = Analysis.analyse(data, { outcome: "income", ...opts });
  console.log(`  ${label}: ${fmt2ci(r.groups.dem.v, r.groups.dem.ci)}  | gap=${fmt2ci(r.groups.gap.v, r.groups.gap.ci)}`);
}

console.log("\n=== 1b. Separate models: market democracies; models clear ===");
const s1b = [
  ["Main: same-year average, lag 1", { from: 1900, to: TO, lag: 1 }],
  ["Model at end of year (lag 0)", { from: 1900, to: TO, lag: 0 }],
  ["Model five years earlier (lag 5)", { from: 1900, to: TO, lag: 5 }],
  ["1950 onwards only", { from: 1950, to: TO, lag: 1 }],
  ["Oil exporters left out", { from: 1900, to: TO, lag: 1, dropOil: true }],
  ["Same year × region average", { from: 1900, to: TO, lag: 1, byRegion: true }],
  ["Adjusted for starting income", { from: 1900, to: TO, lag: 1, adjustIncome: true }],
];
for (const [label, opts] of s1b) {
  const r = Analysis.analyse(data, { outcome: "income", ...opts });
  const dm = r.rows.find((x) => x.key === "dem_market");
  const cl = r.rows.filter((x) => x.n > 0 && clear(x.adjCI)).map((x) => `${x.key} ${s1(x.adj)}*`).join(", ") || "none clear";
  console.log(`  ${label}: ${fmt1ci(dm.adj, dm.adjCI)}; ${cl}`);
}

console.log("\n=== 2a. Income 25 years after switching to democracy ===");
const s2a = [
  ["Main: same region, no oil", { kind: "to_dem", sameRegion: true, dropOil: true }],
  ["Anywhere, no oil", { kind: "to_dem", sameRegion: false, dropOil: true }],
  ["Same region, with oil", { kind: "to_dem", sameRegion: true, dropOil: false }],
  ["Anywhere, with oil", { kind: "to_dem", sameRegion: false, dropOil: false }],
  ["Three settled years, not five", { kind: "to_dem", sameRegion: true, dropOil: true, settled: 3 }],
  ["Income within 1.5x, not 2x", { kind: "to_dem", sameRegion: true, dropOil: true, match: Math.log(1.5) }],
  ["Median across switchers", { kind: "to_dem", sameRegion: true, dropOil: true, agg: "median" }],
  ["Comparison countries may switch later", { kind: "to_dem", sameRegion: true, dropOil: true, condControls: false }],
];
for (const [label, opts] of s2a) {
  const r = Analysis.switchEvents(data, { from: 1900, to: TO, ...opts });
  const p = r.series.find((q) => q.h === 25);
  console.log(`  ${label}: ${p ? fmtPci(p) : "n/a"} (noMatch=${p ? p.noMatch : "?"}, censored=${p ? p.censored : "?"})`);
}

console.log("\n=== 2b. Income 10 years after leaving a market economy ===");
const s2b = [
  ["Main: same region, no oil", { kind: "from_market", sameRegion: true, dropOil: true }],
  ["Anywhere, no oil", { kind: "from_market", sameRegion: false, dropOil: true }],
  ["Same region, with oil", { kind: "from_market", sameRegion: true, dropOil: false }],
  ["Anywhere, with oil", { kind: "from_market", sameRegion: false, dropOil: false }],
  ["Three settled years, not five", { kind: "from_market", sameRegion: true, dropOil: true, settled: 3 }],
  ["Income within 1.5x, not 2x", { kind: "from_market", sameRegion: true, dropOil: true, match: Math.log(1.5) }],
  ["Min jump >= 0.25 on 0–4 scale", { kind: "from_market", sameRegion: true, dropOil: true, minJump: 0.25 }],
  ["Median across switchers", { kind: "from_market", sameRegion: true, dropOil: true, agg: "median" }],
  ["Comparison countries may switch later", { kind: "from_market", sameRegion: true, dropOil: true, condControls: false }],
];
for (const [label, opts] of s2b) {
  const r = Analysis.switchEvents(data, { from: 1900, to: TO, ...opts });
  const p = r.series.find((q) => q.h === 10);
  console.log(`  ${label}: ${p ? fmtPci(p) : "n/a"} (noMatch=${p ? p.noMatch : "?"}, censored=${p ? p.censored : "?"})`);
}

console.log("\n=== 3. Life expectancy for a given income (years): dem_market / aut_mixed / aut_state | dem-aut gap ===");
const s3 = [
  ["Main: bands 0.25, past 20 yr", {}],
  ["Bands twice as wide (0.50)", { bandWidth: 0.5 }],
  ["Model of past 10 yr", { span: 10 }],
  ["1950 onwards only", { from: 1950 }],
  ["Oil exporters left out", { dropOil: true }],
  ["Year × region × income bands", { byRegion: true }],
];
for (const [label, opts] of s3) {
  const r = Analysis.givenIncome(data, { from: 1900, to: TO, measure: "life", ...opts });
  const f = (k) => { const x = r.rows.find((y) => y.key === k); return x && x.n ? `${s1(x.adj)}${clear(x.adjCI) ? "*" : ""}` : "–"; };
  console.log(`  ${label}: ${f("dem_market")} / ${f("aut_mixed")} / ${f("aut_state")} | gap ${fmt1ci(r.groups.gap.v, r.groups.gap.ci)}`);
}

console.log("\n=== 3b. Pooled dem-aut gap across measures (all vs no oil) ===");
for (const meas of ["hedu", "life", "school", "hdi"]) {
  const a = Analysis.givenIncome(data, { from: 1900, to: TO, measure: meas });
  const b = Analysis.givenIncome(data, { from: 1900, to: TO, measure: meas, dropOil: true });
  console.log(`  ${meas}: all=${fmt1ci(a.groups.gap.v, a.groups.gap.ci)} | noOil=${fmt1ci(b.groups.gap.v, b.groups.gap.ci)}`);
}
