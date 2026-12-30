# CP26 · Geographic data, licences and groupings

The regional globe and the place picker add two bundled files to `src/components/globe/assets/`. They are built offline by `scripts/globe/build_geo_regions.py` and loaded only when needed: the picker's catalog when a geographic field opens, and the ID texture when a region is on the globe. Nothing is fetched at runtime, and no Apple Maps data is used.

## Sources

| Data | Source | Version | Licence |
|---|---|---|---|
| States, provinces and other first-level subdivisions (4,596 features) | **Natural Earth** 1:10m `ne_10m_admin_1_states_provinces` (GeoJSON), from https://github.com/nvkelso/natural-earth-vector at tag `v5.1.2` | 5.1.2 | Public domain (https://www.naturalearthdata.com/about/terms-of-use/) |
| Yirgachefe woreda (one district, used for the Yirgacheffe coffee region) | **geoBoundaries** gbOpen `ETH` ADM3, from https://github.com/wmgeolab/geoBoundaries (`releaseData/gbOpen/ETH/ADM3`, branch `main`) | gbOpen, retrieved Dec 2026 | Open Database License 1.0 (ODbL). Attribution: "© geoBoundaries contributors, ODbL 1.0". It is shown in that place's details in the app, and the extracted area is reproducible from the public source with the build script. |

Country borders, relief and the rest of the globe are unchanged from CP22 ([GLOBE_DATA.md](../cp22/GLOBE_DATA.md)).

**Input checksums (SHA-256)**
- `ne_10m_admin_1_states_provinces.geojson`, 40,726,851 bytes: `22d0e3ad85eb3e27f17cabf8ba2d50e554fbc27a87796ff891d958185da62fb5`
- geoBoundaries `geoBoundaries-ETH-ADM3.geojson`: `36b77745033777c0f195f7b8ac30cd4ad71606865944e1d4d730c53b41e4064d`

**Generated assets (committed)**

| File | Size | SHA-256 | What it is |
|---|---|---|---|
| `admin1.png` | 279 KB | `2f2aafa1f359d5229a6a60affd1568896154728cb3533d070e670afa37731173` | 4096×2048 equirectangular ID texture, with each pixel's subdivision id in R + G·256 (0 = none). It is sampled with nearest filtering, so ids never blend. |
| `admin1.json` | 540 KB | `befbe030ef3f24fbb06b854df11539fd6bb9c4bcf4226782435382467c255373` | One row per id: country (ISO A3), ISO 3166-2 code, local and English names, alternative names, Natural Earth region and type, label point, radius, approximate pixel size, and which extra areas it contains. |

To rebuild, run:

```
python3 -I scripts/globe/build_geo_regions.py --ne <dir with the NE file> --gb <dir with the ETH ADM3 file> --out src/components/globe/assets
```

**Extra areas.** Areas that sit inside a subdivision (only Yirgachefe so far, id 4597, inside SNNPR id 1063) are drawn after their parent, so they win their own pixels. Their parent's row lists them under `covers`, which keeps a parent highlight from hiding them.

## Three levels

1. **Country:** the CP22 country set.
2. **Subnational:**
   - Natural Earth subdivisions, merged when several features share one ISO code, and labelled "Name, Country". Names are made unique by type or code where two share a name.
   - Natural Earth's own region column is offered as a place where it groups subdivisions: Italy's, France's and Spain's regions, and the UK's nations. Example: Tuscany is the union of its provinces.
   - A curated wine or coffee area (below).
3. **Multi-country region:** the documented groupings below. They are suggested only when a person names one ("Middle Eastern", "Levantine", "Balkan"), and never inferred from a country.

## Multi-country regions

| Region | Basis | Countries | Members |
|---|---|---|---|
| Middle East | The 17 states of the common modern definition of the Middle East | 17 | Bahrain, Cyprus, Egypt, Iran, Iraq, Israel, Jordan, Kuwait, Lebanon, Oman, Palestine, Qatar, Saudi Arabia, Syria, Türkiye, United Arab Emirates, Yemen |
| Levant | The Levant in its narrow, modern sense | 5 | Israel, Jordan, Lebanon, Palestine, Syria |
| Gulf states | Members of the Gulf Cooperation Council | 6 | Bahrain, Kuwait, Oman, Qatar, Saudi Arabia, United Arab Emirates |
| Maghreb | Members of the Arab Maghreb Union | 5 | Algeria, Libya, Mauritania, Morocco, Tunisia |
| North Africa | UN M49 Northern Africa (sovereign states) | 6 | Algeria, Egypt, Libya, Morocco, Sudan, Tunisia |
| West Africa | UN M49 Western Africa | 16 | Benin, Burkina Faso, Cabo Verde, Côte d'Ivoire, Gambia, Ghana, Guinea, Guinea-Bissau, Liberia, Mali, Mauritania, Niger, Nigeria, Senegal, Sierra Leone, Togo |
| East Africa | East African Community members and the Horn of Africa | 11 | Burundi, DR Congo, Djibouti, Eritrea, Ethiopia, Kenya, Rwanda, Somalia, South Sudan, Tanzania, Uganda |
| Southern Africa | UN M49 Southern Africa | 5 | Botswana, Eswatini, Lesotho, Namibia, South Africa |
| Balkans | Countries wholly or mostly on the Balkan Peninsula | 9 | Albania, Bosnia and Herzegovina, Bulgaria, Croatia, Greece, Kosovo, Montenegro, North Macedonia, Serbia |
| Scandinavia | Scandinavia in its strict sense | 3 | Denmark, Norway, Sweden |
| Nordic countries | Members of the Nordic Council (sovereign states) | 5 | Denmark, Finland, Iceland, Norway, Sweden |
| Baltic states | Estonia, Latvia and Lithuania | 3 | Estonia, Latvia, Lithuania |
| Benelux | Members of the Benelux Union | 3 | Belgium, Luxembourg, Netherlands |
| Iberian Peninsula | Sovereign states on the Iberian Peninsula | 3 | Andorra, Portugal, Spain |
| British Isles | The sovereign states of the British Isles | 2 | Ireland, United Kingdom |
| South Caucasus | The three South Caucasus states | 3 | Armenia, Azerbaijan, Georgia |
| Central Asia | UN M49 Central Asia | 5 | Kazakhstan, Kyrgyzstan, Tajikistan, Turkmenistan, Uzbekistan |
| South Asia | Members of SAARC | 8 | Afghanistan, Bangladesh, Bhutan, India, Maldives, Nepal, Pakistan, Sri Lanka |
| Southeast Asia | UN M49 South-eastern Asia | 11 | Brunei, Cambodia, Indonesia, Laos, Malaysia, Myanmar, Philippines, Singapore, Thailand, Timor-Leste, Vietnam |
| East Asia | UN M49 Eastern Asia (sovereign states and Taiwan) | 6 | China, Japan, Mongolia, North Korea, South Korea, Taiwan |
| Central America | The seven states of the Central American isthmus | 7 | Belize, Costa Rica, El Salvador, Guatemala, Honduras, Nicaragua, Panama |
| Caribbean | UN M49 Caribbean (sovereign states) | 13 | Antigua and Barbuda, Bahamas, Barbados, Cuba, Dominica, Dominican Republic, Grenada, Haiti, Jamaica, Saint Kitts and Nevis, Saint Lucia, Saint Vincent and the Grenadines, Trinidad and Tobago |
| South America | UN M49 South America (sovereign states) | 12 | Argentina, Bolivia, Brazil, Chile, Colombia, Ecuador, Guyana, Paraguay, Peru, Suriname, Uruguay, Venezuela |
| Mediterranean | Countries with a Mediterranean Sea coast | 22 | Albania, Algeria, Bosnia and Herzegovina, Croatia, Cyprus, Egypt, France, Greece, Israel, Italy, Lebanon, Libya, Malta, Monaco, Montenegro, Morocco, Palestine, Slovenia, Spain, Syria, Tunisia, Türkiye |

**Counting**
- A grouping is one place in a category's count.
- It never adds to Travel's country count.
- On the globe it shades its members at most once, at the same tint as a country, never stacked.

## Curated wine and coffee areas

**Shaded with an approximation.** CP26.1: these are drawn **hatched** on the globe (diagonal stripes in the shader), with a chip on the globe naming them. The list rows say "approximate area on the globe", and the details sheet shows the note. A subdivision that is also completed as an exact place (Gironde itself) is drawn solid.

| Area | Country | Kind | Shaded as (ISO 3166-2 / extra area) | Note shown |
|---|---|---|---|---|
| Bordeaux | France | wine | FR-33 | Shown as the Gironde department, which holds the Bordeaux appellations. |
| Burgundy | France | wine | FR-21, FR-71, FR-89 | Shown as the Côte-d’Or, Saône-et-Loire and Yonne departments. |
| Champagne | France | wine | FR-51, FR-10, FR-02 | Shown as the Marne, Aube and Aisne departments; a few vineyards lie just outside them. |
| Alsace | France | wine | FR-67, FR-68 | Shown as the Bas-Rhin and Haut-Rhin departments. |
| Rioja | Spain | wine | ES-LO | Shown as La Rioja; the appellation also reaches into Álava and Navarre. |
| Yirgacheffe | Ethiopia | coffee | ETH-ADM3-Yirgachefe | Shown as the Yirgachefe woreda (district). |
| Sumatra | Indonesia | coffee | ID-AC, ID-SU, ID-SB, ID-RI, ID-JA, ID-BE, ID-SS, ID-LA | Shown as the provinces on Sumatra. |
| Java | Indonesia | coffee | ID-BT, ID-JK, ID-JB, ID-JT, ID-YO, ID-JI | Shown as the provinces on Java. |
| Sulawesi | Indonesia | coffee | ID-SA, ID-GO, ID-ST, ID-SR, ID-SN, ID-SG | Shown as the provinces on Sulawesi. |

**Recognised but not shaded**, because no licensed boundary is bundled. The globe never substitutes the country: these appear in the place list with "No map boundary for this region", and their details sheet says so.

Loire Valley (France), Rhône Valley (France), Provence (France), Languedoc-Roussillon (France), Ribera del Duero (Spain), Priorat (Spain), Douro (Portugal), Mosel (Germany), Napa Valley (United States), Sonoma County (United States), Willamette Valley (United States), Barossa Valley (Australia), Sidama (Ethiopia), Guji (Ethiopia), Harrar (Ethiopia), Limu (Ethiopia), Kona (United States), Blue Mountains (Jamaica) (Jamaica), Tarrazú (Costa Rica), Cerrado Mineiro (Brazil), Sul de Minas (Brazil), Mogiana (Brazil), Kiambu (Kenya), Nyeri (Kenya), Kirinyaga (Kenya), Boquete (Panama).

Estates and appellations that name a region (for example Sassicaia → Tuscany; Château Margaux, Pauillac → Bordeaux; Barolo → Piedmont) are listed in `WINE_NAMES` in `src/lib/geo/curated.ts`. Each points only to a region it is unambiguously in. Grape varieties are never listed.

## Countries, territories and the Passport (CP26.1)

**Which places count as a country.** Only the app's own country set (`COUNTRIES` in `src/lib/achievements/normalize.ts`) counts as a country, for Countries visited, Around the World, Bean Explorer and My World's country counts.
- Natural Earth territories can be chosen and are shown on the globe, but never count as a country. Examples: Aruba, Bermuda, Hong Kong S.A.R., Greenland, American Samoa, Northern Cyprus.
- Their subdivisions are listed under "Territories and other areas" when browsing.

**A subnational place.** A subnational place counts its country: "Tuscany, Italy" is Italy, and "Cauca (Department), Colombia" is Colombia.

**A multi-country region.** A multi-country region counts as regional: shaded, but never a country.

`tests/cp26GeoConsistency.test.ts` checks every one of the catalog's 4,797 labels, for each field, gives the same country in My Passport and in My World.
