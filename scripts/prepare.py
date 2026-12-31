"""Build docs/data.json from the three public sources.

Run scripts/fetch.sh first; it puts the raw files in raw/ (not committed).

    uv run --with pandas --with openpyxl python scripts/prepare.py

Nothing is interpolated: a year with no figure in a source stays null.
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "raw"
OUT = ROOT / "docs" / "data.json"

FIRST, LAST = 1900, 2025  # Maddison stops in 2022 (extended with World Bank growth); V-Dem runs to 2025

# Which countries: every one with a Maddison income figure for at least
# RULE_MIN_YEARS of the years 1950-2022 and a V-Dem record (see select()).
RULE_FROM, RULE_TO, RULE_MIN_YEARS = 1950, 2022, 70

# Display names and Fraser 1950-65 names where the defaults need help.
# ISO code -> (display name, region, name in Fraser's 1950-65 sheet)
NAMED = {
    "ESP": ("Spain", "Europe", "Spain"),
    "PRT": ("Portugal", "Europe", "Portugal"),
    "FRA": ("France", "Europe", "France"),
    "ITA": ("Italy", "Europe", "Italy"),
    "GRC": ("Greece", "Europe", "Greece"),
    "DEU": ("Germany", "Europe", "Germany"),
    "AUT": ("Austria", "Europe", "Austria"),
    "CHE": ("Switzerland", "Europe", "Switzerland"),
    "NLD": ("Netherlands", "Europe", "Netherlands"),
    "GBR": ("United Kingdom", "Europe", "United Kingdom"),
    "IRL": ("Ireland", "Europe", "Ireland"),
    "DNK": ("Denmark", "Europe", "Denmark"),
    "NOR": ("Norway", "Europe", "Norway"),
    "SWE": ("Sweden", "Europe", "Sweden"),
    "FIN": ("Finland", "Europe", "Finland"),
    "POL": ("Poland", "Europe", "Poland"),
    "RUS": ("Russia / USSR", "Europe", "Russia"),
    "USA": ("United States", "Americas", "United States"),
    "CAN": ("Canada", "Americas", "Canada"),
    "MEX": ("Mexico", "Americas", "Mexico"),
    "CUB": ("Cuba", "Americas", None),
    "VEN": ("Venezuela", "Americas", "Venezuela"),
    "BRA": ("Brazil", "Americas", "Brazil"),
    "CHL": ("Chile", "Americas", "Chile"),
    "ARG": ("Argentina", "Americas", "Argentina"),
    "CHN": ("China", "Asia and Oceania", "China"),
    "JPN": ("Japan", "Asia and Oceania", "Japan"),
    "KOR": ("South Korea", "Asia and Oceania", "Korea, South"),
    "VNM": ("Vietnam", "Asia and Oceania", None),
    "SGP": ("Singapore", "Asia and Oceania", "Singapore"),
    "IND": ("India", "Asia and Oceania", "India"),
    "AUS": ("Australia", "Asia and Oceania", "Australia"),
    "IDN": ("Indonesia", "Asia and Oceania", "Indonesia"),
    "PHL": ("Philippines", "Asia and Oceania", "Philippines"),
    "MYS": ("Malaysia", "Asia and Oceania", "Malaysia"),
    "TWN": ("Taiwan", "Asia and Oceania", "Taiwan"),
    "THA": ("Thailand", "Asia and Oceania", "Thailand"),
    "COL": ("Colombia", "Americas", "Colombia"),
    "PER": ("Peru", "Americas", "Peru"),
    "URY": ("Uruguay", "Americas", "Uruguay"),
    "KEN": ("Kenya", "Africa and Middle East", "Kenya"),
    "EGY": ("Egypt", "Africa and Middle East", "Egypt"),
    "NGA": ("Nigeria", "Africa and Middle East", "Nigeria"),
    "ZAF": ("South Africa", "Africa and Middle East", "South Africa"),
    "GHA": ("Ghana", "Africa and Middle East", "Ghana"),
    "ETH": ("Ethiopia", "Africa and Middle East", "Ethiopia"),
    "TUR": ("Turkey", "Africa and Middle East", "Turkey"),
    "IRN": ("Iran", "Africa and Middle East", "Iran"),
    "ISR": ("Israel", "Africa and Middle East", "Israel"),
}
REGION_ORDER = ["Europe", "Americas", "Middle East and North Africa", "Sub-Saharan Africa", "Asia and Oceania"]
MADDISON_REGION = {
    "Western Europe": "Europe", "Eastern Europe": "Europe", "Latin America": "Americas",
    "Middle East and North Africa": "Middle East and North Africa", "Sub Saharan Africa": "Sub-Saharan Africa",
    "East Asia": "Asia and Oceania", "South and South East Asia": "Asia and Oceania",
}
WESTERN_OFFSHOOTS = {"USA": "Americas", "CAN": "Americas", "AUS": "Asia and Oceania", "NZL": "Asia and Oceania"}
COUNTRIES = {}


def select(mad_full, vdem_names, fraser_names):
    """Apply the coverage rule and return ISO -> (name, region, Fraser name)."""
    m = mad_full[mad_full.year.between(RULE_FROM, RULE_TO) & mad_full.gdppc.notna()]
    n = m.groupby("countrycode").year.count()
    keep = sorted(set(n[n >= RULE_MIN_YEARS].index) & set(vdem_names))
    region = dict(zip(mad_full.countrycode, mad_full.region))
    mname = dict(zip(mad_full.countrycode, mad_full.country))
    out = {}
    for iso in keep:
        reg = WESTERN_OFFSHOOTS.get(iso) or MADDISON_REGION[region[iso]]
        if iso in NAMED:
            out[iso] = (NAMED[iso][0], reg, NAMED[iso][2])
            continue
        name = vdem_names[iso]
        fr = next((c for c in (name, mname[iso]) if c in fraser_names), None)
        out[iso] = (name, reg, fr)
    return out


def r(x, nd):
    return None if pd.isna(x) else round(float(x), nd)


def main():
    global COUNTRIES
    years = list(range(FIRST, LAST + 1))

    mad_all = pd.read_excel(RAW / "mpd2023_web.xlsx", sheet_name="Full data")
    vn = pd.read_csv(RAW / "V-Dem-CY-Full+Others-v16.csv", usecols=["country_text_id", "country_name"], low_memory=False)
    fraser_names = set(pd.read_excel(RAW / "EFW_2026_For_Researchers.xlsx", sheet_name="EFW Ratings 1950-1965").iloc[:, 1].dropna())
    COUNTRIES = select(mad_all, dict(zip(vn.country_text_id, vn.country_name)), fraser_names)
    dropped = [iso for iso in NAMED if iso not in COUNTRIES]
    print(f"rule keeps {len(COUNTRIES)} countries; earlier ones that fail it: {dropped}")
    gbr = mad_all[mad_all.countrycode == "GBR"].set_index("year").gdppc
    mad = mad_all[mad_all.countrycode.isin(COUNTRIES)].set_index(["countrycode", "year"]).gdppc
    mad_last = int(mad.reset_index().year.max())

    # After Maddison's last year, carry each country's income forward with the
    # World Bank's growth in GDP per person (PPP, constant prices). Only growth
    # rates are used, so the level stays on Maddison's 2011-dollar scale.
    _, wb_rows = json.load(open(RAW / "wb_gdppc.json"))
    wb = {(r["countryiso3code"], int(r["date"])): r["value"] for r in wb_rows if r["value"] is not None}
    extra = {}
    for iso in COUNTRIES:
        base, ref = mad.get((iso, mad_last)), wb.get((iso, mad_last))
        if base is None or pd.isna(base) or ref is None:
            continue
        for y in range(mad_last + 1, LAST + 1):
            if (iso, y) in wb:
                extra[(iso, y)] = base * wb[(iso, y)] / ref
    mad = pd.concat([mad, pd.Series(extra, name="gdppc").rename_axis(["countrycode", "year"])]).sort_index()

    # Ireland has no Maddison figure between 1913 and 1921 and only one before
    # 1913. Fill the years from FIRST to 1912 with Andersson and Lennard's annual
    # series, chained to Maddison's 1913 level (only its growth is used).
    irl = pd.read_csv(ROOT / "data" / "ireland_gdppc_1842_1913.csv", comment="#").set_index("year").gdppc_1913_pounds
    irl_filled = []
    if "IRL" in COUNTRIES and ("IRL", 1913) in mad.index:
        k = float(mad.loc[("IRL", 1913)]) / irl[1913]
        have = {y for (c, y), v in mad.items() if c == "IRL" and pd.notna(v)}
        add = {("IRL", y): irl[y] * k for y in range(FIRST, 1913) if y in irl.index and y not in have}
        irl_filled = sorted(y for _, y in add)
        mad = pd.concat([mad.dropna(), pd.Series(add, name="gdppc").rename_axis(["countrycode", "year"])]).sort_index()
    # Ireland against the United Kingdom, 1842-1913, for the separate chart.
    irl_uk = [[int(y), round(float(irl[y] * k)), round(float(gbr[y]))] for y in irl.index if y in gbr.index and pd.notna(gbr[y])] if irl_filled else []

    vcols = ["country_text_id", "year", "v2x_libdem", "v2x_regime", "v2clstown_osp",
             "v2x_corr", "v2svindep"]
    vdem = pd.read_csv(RAW / "V-Dem-CY-Full+Others-v16.csv", usecols=vcols, low_memory=False)
    vdem = vdem[vdem.country_text_id.isin(COUNTRIES)].set_index(["country_text_id", "year"])

    efw = pd.read_excel(RAW / "EFW_2026_For_Researchers.xlsx", sheet_name="EFW Panel Dataset")
    efw = efw.iloc[:, :4]
    efw.columns = ["year", "iso", "name", "efw"]
    efw = efw.dropna(subset=["efw"]).set_index(["iso", "year"]).efw

    hist = pd.read_excel(RAW / "EFW_2026_For_Researchers.xlsx", sheet_name="EFW Ratings 1950-1965")
    hist.columns = ["year", "name", "efw"]
    hist = hist.dropna(subset=["efw"]).set_index(["name", "year"]).efw

    life = pd.read_csv(RAW / "life-expectancy.csv")
    life = life[life.code.isin(COUNTRIES)].set_index(["code", "year"]).iloc[:, -1]
    fert = pd.read_csv(RAW / "children-born-per-woman.csv")
    fert = fert[fert.code.isin(COUNTRIES)].set_index(["code", "year"]).iloc[:, -1]
    flfp = pd.read_csv(RAW / "female-labor-force-participation-rates.csv")
    flfp = flfp[flfp.code.isin(COUNTRIES)].set_index(["code", "year"]).iloc[:, -1]
    top1 = pd.read_csv(RAW / "income-share-top-1-before-tax-wid.csv")
    top1 = top1[top1.code.isin(COUNTRIES)].set_index(["code", "year"]).iloc[:, -1]

    mys = pd.read_csv(RAW / "mean-years-of-schooling-long-run.csv")
    mys = mys[mys.code.isin(COUNTRIES)].set_index(["code", "year"]).iloc[:, -1]

    # Historical HDI, built the way Prados de la Escosura builds his (geometric
    # mean of health, education and income indices) but without the freedom
    # index of his "augmented" version, which would make it partly a measure
    # of democracy. His income bounds are $100 and $47,000 in 1990 dollars;
    # they are converted to Maddison's 2011 dollars with the ratio of the US
    # figure for 1990 in the two price bases (1990 Geary-Khamis $23,201).
    to2011 = mad[("USA", 1990)] / 23201
    inc_lo, inc_hi = np.log(100 * to2011), np.log(47000 * to2011)

    def life_near(iso, y):
        for d in (0, -1, 1, -2, 2):
            v = life.get((iso, y + d))
            if v is not None and not pd.isna(v):
                return float(v)
        return None

    def hdi(iso, y):
        e, g, lv = mys.get((iso, y)), mad.get((iso, y)), life_near(iso, y)
        if e is None or g is None or lv is None or pd.isna(e) or pd.isna(g):
            return None
        h = min(max((lv - 20) / (85 - 20), 0), 1)
        ed = min(max(e / 15, 0), 1)
        inc = min(max((np.log(g) - inc_lo) / (inc_hi - inc_lo), 0), 1)
        if min(h, ed, inc) <= 0:
            return None
        return (h * ed * inc) ** (1 / 3)

    def health_edu(iso, y):
        # the HDI without its income part: geometric mean of health and education
        e, lv = mys.get((iso, y)), life_near(iso, y)
        if e is None or lv is None or pd.isna(e):
            return None
        h = min(max((lv - 20) / (85 - 20), 0), 1)
        ed = min(max(e / 15, 0), 1)
        return None if min(h, ed) <= 0 else (h * ed) ** 0.5

    out = []
    ordered = sorted(COUNTRIES.items(), key=lambda kv: (REGION_ORDER.index(kv[1][1]), kv[1][0]))
    for iso, (name, region, fraser_name) in ordered:
        def col(series, key, nd):
            return [r(series.get((key, y)), nd) for y in years]

        def vcol(var, nd):
            return [r(vdem[var].get((iso, y)), nd) for y in years]

        fh = [None] * len(years)
        if fraser_name:
            for i, y in enumerate(years):
                if (fraser_name, y) in hist.index and y < 1970:
                    fh[i] = r(hist[(fraser_name, y)], 2)

        out.append({
            "iso": iso,
            "name": name,
            "region": region,
            "gdppc": col(mad, iso, 0),           # 2011 international dollars
            "libdem": vcol("v2x_libdem", 3),      # 0-1
            "regime": vcol("v2x_regime", 0),      # 0 closed aut, 1 electoral aut, 2 electoral dem, 3 liberal dem
            "stown": vcol("v2clstown_osp", 2),    # 0 state owns almost all ... 4 very little
            "corr": vcol("v2x_corr", 3),          # 0 clean ... 1 corrupt
            "indep": vcol("v2svindep", 0),        # 1 independent, 0 dependent territory
            "efw": col(efw, iso, 2),              # Fraser panel 1970-2024
            "efw_hist": fh,                       # Fraser's separate 1950-65 estimates
            "life": col(life, iso, 1),            # life expectancy at birth, years
            "fertility": col(fert, iso, 2),       # total fertility rate, live births per woman
            "flfp": col(flfp, iso, 1),            # female labour-force participation rate, ages 15+, %
            "top1": col(top1, iso, 1),            # top 1% share of pre-tax income, %
            "school": col(mys, iso, 1),           # mean years of schooling, ages 15-64 (every 5 years)
            "hdi": [r(hdi(iso, y), 3) if y % 5 == 0 else None for y in years],  # 0-1, every 5 years
            "hedu": [r(health_edu(iso, y), 3) if y % 5 == 0 else None for y in years],  # 0-1, every 5 years
        })

    meta = {
        "first": FIRST,
        "last": LAST,
        "lastIncome": int(mad.reset_index().year.max()),
        "maddisonLast": mad_last,
        "irlFilled": irl_filled,
        "irlUk": irl_uk,                      # [year, Ireland, United Kingdom], 2011 dollars
        "sources": {
            "maddison": "Maddison Project Database 2023 (Bolt & van Zanden 2024), doi:10.34894/INZBF2",
            "vdem": "V-Dem Country-Year Full+Others v16 (Coppedge et al. 2026)",
            "life": "Life expectancy: Riley (2005), Zijdeman et al. (2015), HMD, UN WPP (2024), via Our World in Data",
            "fertility": "Total fertility rate (births per woman): Human Fertility Database (2026) and UN WPP (2024), via Our World in Data",
            "flfp": "Female labour-force participation rate (ages 15+, %): ILO Modelled Estimates via World Bank (2026) and Our World in Data",
            "wb": "From 2023: Maddison 2022 carried forward with World Bank growth in GDP per person, PPP constant prices (NY.GDP.PCAP.PP.KD); Cuba, Syria, Taiwan, Venezuela and Yemen stop in 2022, Afghanistan in 2024",
            "school": "Mean years of schooling: Barro and Lee (2015), Lee and Lee (2016), via Our World in Data",
            "hdi": "Historical HDI built from life expectancy, schooling and Maddison income with Prados de la Escosura's formula, without his freedom index",
            "top1": "Top 1% pre-tax income share: World Inequality Database (2026), via Our World in Data",
            "fraser": "Economic Freedom of the World 2026 dataset (Gwartney, Lawson, Murphy & Mitchell 2026)",
        },
    }
    OUT.write_text(json.dumps({"meta": meta, "years": years, "countries": out},
                              separators=(",", ":")))
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB, {len(out)} countries)")


if __name__ == "__main__":
    main()
