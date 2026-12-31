#!/usr/bin/env bash
# Download the three raw datasets into raw/ (git-ignored).
set -euo pipefail
cd "$(dirname "$0")/../raw"

# Maddison Project Database 2023 (CC BY 4.0)
curl -fL -o mpd2023_web.xlsx https://dataverse.nl/api/access/datafile/421302
echo "1480521f602fbd5df64e108867ac971caa00ed1a  mpd2023_web.xlsx" | sha1sum -c -

# V-Dem v16, Country-Year Full+Others (CC BY-SA 4.0)
curl -fL -o vdem.zip https://v-dem.net/media/datasets/V-Dem-CY-FullOthers-v16_csv.zip
unzip -o -j vdem.zip '*.csv' && rm vdem.zip

# Fraser Institute, Economic Freedom of the World 2026 (free, with citation)
curl -fL -A "Mozilla/5.0" -o EFW_2026_For_Researchers.xlsx \
  https://efotw.org/downloads/EFW_2026_For_Researchers.xlsx

# Life expectancy, fertility rate, female labour-force participation, top 1% income share and years of schooling, via Our World in Data (CC BY 4.0)
for g in life-expectancy children-born-per-woman female-labor-force-participation-rates income-share-top-1-before-tax-wid mean-years-of-schooling-long-run; do
  curl -fL -A "Mozilla/5.0" -o "$g.csv" \
    "https://ourworldindata.org/grapher/$g.csv?v=1&csvType=full&useColumnShortNames=true"
done

ls -la

# World Bank GDP per person (PPP, constant prices), used only for growth after 2022
curl -fL -o wb_gdppc.json "https://api.worldbank.org/v2/country/all/indicator/NY.GDP.PCAP.PP.KD?date=2018:2026&format=json&per_page=20000"
