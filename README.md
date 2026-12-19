# :bird: eBird County Dashboard
A TypeScript web component that renders a dashboard of progress toward birding every county (or county-equivalent) in the USA, built from an eBird "Download My Data" export.

![dashboard](screenshots/dashboard.png)

## :spiral_notepad: Implementation Details
The goal covers all 50 states + DC: 3,142 county-equivalents, including Alaska boroughs/census areas, Louisiana parishes, and the independent cities of Virginia, Maryland, Missouri, and Nevada. County boundaries come from [us-atlas](https://github.com/topojson/us-atlas) (2017 Census). US territories and non-US checklists are ignored.

### Dashboard
- **Progress** : Counties birded vs. total, with a progress bar
- **KPIs** : Percent complete, counties to go, states + DC with at least one county, states fully completed
- **Map** : Every US county, shaded by species count (1–9, 10–24, 25–49, 50+). Hover a county for species, checklists, and first visit date. Click a county to open it in Google Maps
- **Zoom** : +/−/reset buttons on the map; drag to pan while zoomed in
- **By State** : Sortable table of birded / total / percent per state. Click a row to outline that state on the map
- **New Counties per Year** : Bar chart by year of first visit
- **Most Recent New Counties** : The 12 latest first-visits
- **Most Species in a County** : Top 8 counties by species count

### Data Summary
`npm run data` reads the newest `ebird*.zip` in the repo root and writes `src/data/summary.json`, one entry per birded county keyed by 5-digit FIPS:
- **name** : County name as eBird spells it
- **species** : Distinct full species (spuhs, slashes, and hybrids excluded)
- **checklists** : Distinct checklists submitted in the county
- **firstDate** : First visit

eBird county names are matched to Census FIPS codes by name within each state. Independent cities that share a name with a county (e.g. `St. Louis City` vs. `St. Louis`) resolve to the city's FIPS (county code 510+). Any name that can't be matched is printed by the script and shown as a warning under the dashboard. The raw export zip is gitignored; only the per-county summary is kept.

### Embedding
The widget is a framework-free custom element, `<ebird-county-dashboard>`, rendered in Shadow DOM. Provide data either way:
```html
<script type="module" src="ebird-county-dashboard.js"></script>
<ebird-county-dashboard src="summary.json"></ebird-county-dashboard>
```
```ts
document.querySelector("ebird-county-dashboard").data = summary;
```

## :gear: Install Instructions
1. Install Node.js 20+ and run `npm install`
2. On eBird, go to My eBird → Download My Data and request an export
3. Save the emailed `ebird_*.zip` into the repo root
4. Run `npm run data` to generate `src/data/summary.json`
5. Run `npm run dev` and open the printed local URL

To update, drop a newer export zip in the repo root and rerun `npm run data`. The newest zip is used, or pass a path: `npm run data -- path/to/export.zip`.

## :hammer_and_wrench: Build Instructions
Demo page (outputs to `dist/`):
```bash
npm run build
```
Standalone embeddable widget (outputs `dist-lib/ebird-county-dashboard.js`). Builds from the committed `src/data/summary.json`, so run `npm run data` first if the export changed:
```bash
npm run build:lib
```
Typecheck only:
```bash
npm run typecheck
```

## :rocket: Release
Every push to `master` runs `.github/workflows/release.yml`, which typechecks, builds the widget, and publishes `@evankirsch/ebird-dashboard@0.1.<run number>` to GitHub Packages and a GitHub Release tagged `v0.1.<run number>` with `ebird-county-dashboard.js` and `summary.json` attached. To publish new eBird data:

```bash
npm run data
git add src/data/summary.json
git commit -m "chore: update ebird data"
git push origin master
```

Consumers install the widget with `npm install @evankirsch/ebird-dashboard` (with `@evankirsch:registry=https://npm.pkg.github.com` in their `.npmrc`) and import it for its side effect. They fetch the data at runtime from `https://raw.githubusercontent.com/EvanKirsch/ebird-tracker/master/src/data/summary.json`, which is CORS-enabled. Release asset URLs are not.
