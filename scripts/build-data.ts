/**
 * Reads the newest ebird_*.zip (eBird "Download My Data" export) in the repo
 * root and writes src/data/summary.json: one entry per US county visited,
 * keyed by 5-digit FIPS code so it lines up with the us-atlas geometry.
 *
 * Usage: npm run data [-- path/to/export.zip]
 */
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync, strFromU8 } from "fflate";
import Papa from "papaparse";
import type { Topology, GeometryCollection } from "topojson-specification";
import { STATE_FIPS, TERRITORY_FIPS } from "../src/states";
import type { CountyStat, Summary } from "../src/types";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function findZip(): string {
  const arg = process.argv[2];
  if (arg) return resolve(arg);
  const zips = readdirSync(root)
    .filter((f) => /^ebird.*\.zip$/i.test(f))
    .map((f) => join(root, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (!zips.length) throw new Error(`No ebird*.zip found in ${root}`);
  return zips[0];
}

type Row = Record<string, string>;

function readCsv(zipPath: string): Row[] {
  const files = unzipSync(readFileSync(zipPath));
  const name = Object.keys(files).find((f) => f.toLowerCase().endsWith(".csv"));
  if (!name) throw new Error(`No CSV inside ${zipPath}`);
  const parsed = Papa.parse<Row>(strFromU8(files[name]), { header: true, skipEmptyLines: true });
  // eBird omits trailing empty columns, so "TooFewFields" is expected noise.
  const errors = parsed.errors.filter((e) => e.code !== "TooFewFields");
  if (errors.length) console.warn(`CSV warnings: ${errors.length} (first: row ${errors[0].row}: ${errors[0].message})`);
  return parsed.data;
}

// ---- county name matching -------------------------------------------------

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\bsaint\b/g, "st")
    .replace(/\b(county|parish|borough|census area|city and borough|municipality)\b/g, "")
    .replace(/[^a-z0-9]/g, "");

interface GeoCounty { fips: string; name: string }

function loadGeoCounties(): Map<string, GeoCounty[]> {
  const topo = JSON.parse(
    readFileSync(join(root, "node_modules/us-atlas/counties-10m.json"), "utf8"),
  ) as Topology<{ counties: GeometryCollection<{ name: string }> }>;
  const byState = new Map<string, GeoCounty[]>();
  for (const g of topo.objects.counties.geometries) {
    const fips = String(g.id);
    if (TERRITORY_FIPS.has(fips.slice(0, 2))) continue;
    const list = byState.get(fips.slice(0, 2)) ?? [];
    list.push({ fips, name: (g.properties as { name: string }).name });
    byState.set(fips.slice(0, 2), list);
  }
  return byState;
}

/**
 * eBird and Census names mostly agree; the tricky cases are independent
 * cities (FIPS county code >= 510) that share a name with a county, e.g.
 * eBird "St. Louis City" vs "St. Louis", or "Baltimore" vs "Baltimore City".
 */
function matchCounty(geo: Map<string, GeoCounty[]>, stateFips: string, ebirdName: string): string | undefined {
  const cands = geo.get(stateFips) ?? [];
  const isCityCode = (f: string) => Number(f.slice(2)) >= 510;
  const n = norm(ebirdName);
  const exact = cands.filter((c) => norm(c.name) === n);
  if (exact.length === 1) return exact[0].fips;
  if (exact.length > 1) return exact.find((c) => !isCityCode(c.fips))?.fips;
  if (n.endsWith("city")) {
    const base = n.slice(0, -4);
    const city = cands.find((c) => norm(c.name) === base && isCityCode(c.fips));
    if (city) return city.fips;
  }
  return undefined;
}

// ---- main ------------------------------------------------------------------

const zipPath = findZip();
const rows = readCsv(zipPath);
const geo = loadGeoCounties();
const abbrToFips = new Map(Object.entries(STATE_FIPS).map(([f, s]) => [s.abbr, f]));

interface Acc { name: string; species: Set<string>; checklists: Set<string>; first: string; last: string }
const acc = new Map<string, Acc>();
const unmatched = new Map<string, number>();
let minDate = "9999", maxDate = "0000";

for (const r of rows) {
  const region = r["State/Province"] ?? "";
  if (!region.startsWith("US-")) continue;
  const date = r["Date"];
  if (date < minDate) minDate = date;
  if (date > maxDate) maxDate = date;
  const stateFips = abbrToFips.get(region.slice(3));
  const county = r["County"]?.trim();
  const fips = stateFips && county ? matchCounty(geo, stateFips, county) : undefined;
  if (!fips) {
    const key = `${region} / ${county || "(no county)"}`;
    unmatched.set(key, (unmatched.get(key) ?? 0) + 1);
    continue;
  }
  let a = acc.get(fips);
  if (!a) acc.set(fips, (a = { name: county!, species: new Set(), checklists: new Set(), first: date, last: date }));
  // Count only full species (skip "sp.", slashes, hybrids) for species totals.
  const sci = r["Scientific Name"] ?? "";
  if (!/ sp\.|\/| x |\(/.test(sci)) a.species.add(sci);
  a.checklists.add(r["Submission ID"]);
  if (date < a.first) a.first = date;
  if (date > a.last) a.last = date;
}

const counties: Record<string, CountyStat> = {};
for (const [fips, a] of [...acc].sort(([x], [y]) => x.localeCompare(y))) {
  counties[fips] = { name: a.name, species: a.species.size, checklists: a.checklists.size, firstDate: a.first, lastDate: a.last };
}

const summary: Summary = {
  generatedAt: new Date().toISOString(),
  source: zipPath.split("/").pop()!,
  dateRange: [minDate, maxDate],
  counties,
  unmatched: Object.fromEntries(unmatched),
};

const out = join(root, "src/data/summary.json");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(summary, null, 1) + "\n");

console.log(`Read ${rows.length} rows from ${summary.source}`);
console.log(`Counties visited: ${Object.keys(counties).length}`);
if (unmatched.size) {
  console.warn(`Unmatched (${unmatched.size}):`);
  for (const [k, v] of unmatched) console.warn(`  ${k}  (${v} rows)`);
}
console.log(`Wrote ${out}`);
