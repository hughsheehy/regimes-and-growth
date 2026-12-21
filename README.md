# Income, regime and economic model, 1900–2025

An interactive page about how income per person grew in 146 countries under
different political and economic models, and which factors go with faster or
slower growth.

**Live page:** https://hughsheehy.github.io/regimes-and-growth/

Inspired by [Manuel Fernandez Bornay](https://www.linkedin.com/in/manuelfernandezbornay/?locale=en).

It started as an audit of a dashboard shared on claude.ai ("Renta, régimen
político y corrupción, 1900–2022"). This version rebuilds the idea from the
public data and changes how it is done:

- **One measure for the economic model throughout.** Models come from V-Dem
  alone: Regimes of the World (democracy or autocracy) crossed with state
  ownership of the economy (state-run, mixed or market), plus colony or
  dependent territory. The original switched from V-Dem to the Fraser index in
  1950. Fraser measures something different and only starts in 1970, so here
  it is shown for comparison only.
- **Uncertainty shown.** Every estimate has a 95% interval from a bootstrap
  that resamples whole countries.
- **No filled-in years.** Growth is only counted between two years that both
  have a published income figure.
- **Growth credited to the year before by default,** so a crisis that brings
  down a government is not blamed on its successor.
- **All models reported** in the summary, not a selection.
- **Countries chosen by a rule, not by hand:** every country with Maddison
  income for at least 70 of the years 1950–2022 and a V-Dem record, 146 in
  all, so the sample is not tilted towards success stories or failures. Also
  life expectancy, the top 1% income share, and a
  ranking of which factors go with growth, across countries or within each
  country over time.
- **Three outcomes to explain:** growth of income per person, gains in life
  expectancy, and gains in a historical human development index. The index
  follows Prados de la Escosura's formula (health, education and income) but
  leaves out his democracy component, which would make the comparison of
  regimes circular.
- **Actual income in the curves,** in 2011 dollars, with the multiple of the
  first year, life expectancy and the HDI as alternatives.

## What the page says

The page leads with three findings, each with one chart and fixed methods:

1. Democracies taken together grew a little faster (about 0.2 points a year)
   than the average of all countries in the same year; no single model is
   clearly ahead on its own.
2. Before and after a switch of model, the signs are weak: becoming a
   democracy is followed by higher income and leaving a market economy by
   lower income, but neither is clear of chance in the main version.
3. Models differ in what income bought: for the same income, people lived
   longer in market democracies and in state-run autocracies.

A table in the method notes shows how each finding changes under the
alternative choices that were tried. Further charts are in a collapsed
"More charts" section. It includes a chart of Ireland against the United Kingdom, 1842–1913,
from Andersson and Lennard's Irish estimates and Maddison.

## Data

| What | Source | Licence |
|---|---|---|
| GDP per person | [Maddison Project Database 2023](https://doi.org/10.34894/INZBF2), Bolt and van Zanden (2024) | CC BY 4.0 |
| Ireland's GDP per person growth, 1900–1912 | Andersson and Lennard (2019), "Irish GDP between the Famine and the First World War", *European Review of Economic History* 23(1), table B1, transcribed in `data/ireland_gdppc_1842_1913.csv`, chained onto Maddison's 1913 level | cited from the published paper |
| GDP per person growth, 2023–2025 | [World Bank WDI](https://data.worldbank.org/indicator/NY.GDP.PCAP.PP.KD) (PPP, constant prices), chained onto Maddison's 2022 level | CC BY 4.0 |
| Regime, liberal democracy, state ownership, corruption, independence | [V-Dem v16](https://v-dem.net/data/the-v-dem-dataset/), Coppedge et al. (2026) | CC BY-SA 4.0 |
| Economic freedom | [Economic Freedom of the World 2026](https://efotw.org/dataset/), Gwartney, Lawson, Murphy and Mitchell, Fraser Institute | free, with citation |
| Life expectancy | Riley (2005), Zijdeman et al. (2015), HMD, UN WPP 2024, via [Our World in Data](https://ourworldindata.org/grapher/life-expectancy) | CC BY 4.0 |
| Years of schooling (for the HDI) | Barro and Lee (2015), Lee and Lee (2016), via [Our World in Data](https://ourworldindata.org/grapher/mean-years-of-schooling-long-run) | CC BY 4.0 |
| Top 1% pre-tax income share | [World Inequality Database](https://wid.world/), via [Our World in Data](https://ourworldindata.org/grapher/income-share-top-1-before-tax-wid) | CC BY 4.0 |

The raw files are not in the repository. To rebuild `docs/data.json`:

```bash
scripts/fetch.sh
uv run --with pandas --with openpyxl python scripts/prepare.py
```

The site is plain HTML, CSS and JavaScript in `docs/`, with D3 v7 bundled.
`docs/analysis.js` holds the classification and statistics and also runs
under Node.

## Licence

Code: MIT. The derived data in `docs/data.json` is shared under CC BY-SA 4.0,
because it includes V-Dem data. Please cite the original sources above.
