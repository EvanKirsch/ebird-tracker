import { geoAlbersUsa, geoPath } from "d3-geo";
import { feature, mesh } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import type { Feature, Geometry } from "geojson";
import usAtlas from "us-atlas/counties-10m.json";
import { STATE_FIPS, TERRITORY_FIPS } from "./states";
import type { CountyStat, Summary } from "./types";

type Props = { name: string };
type CountyFeature = Feature<Geometry, Props> & { id: string };
type Topo = Topology<{ counties: GeometryCollection<Props>; states: GeometryCollection<Props> }>;

const topo = usAtlas as unknown as Topo;
const W = 975;
const H = 610;
const MAX_ZOOM = 12;

/** Species-count bins: [min species, color, label]. */
const BINS: [number, string, string][] = [
  [50, "#0b5d1e", "50+"],
  [25, "#2e8b3d", "25–49"],
  [10, "#6cc070", "10–24"],
  [1, "#b9e4a8", "1–9"],
];
const UNVISITED = "#e6e6e3";
const colorFor = (s?: CountyStat) => (s ? (BINS.find(([min]) => s.species >= min)?.[1] ?? BINS[3][1]) : UNVISITED);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (n: number, d: number) => (d ? (100 * n) / d : 0);
const fmtPct = (n: number, d: number) => `${pct(n, d).toFixed(1)}%`;

/** Google Maps search URL for a county; us-atlas names omit "County"/"Parish"/"city". */
const mapsUrl = (fips: string, name: string) => {
  const st = fips.slice(0, 2);
  const code = Number(fips.slice(2));
  const suffix =
    st === "02" || st === "11" ? "" :
    code >= 510 ? (/ city$/i.test(name) ? "" : " city") :
    st === "22" ? " Parish" : " County";
  const q = `${name}${suffix}, ${STATE_FIPS[st]?.abbr ?? ""}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
};

interface StateRow { fips: string; abbr: string; name: string; total: number; visited: number }

const STYLE = `
:host { display:block; font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; color:#1d2b1f; --accent:#2e8b3d; }
* { box-sizing:border-box; }
.wrap { background:#fbfbf8; border:1px solid #dcdcd4; border-radius:12px; padding:20px; }
h2 { margin:0 0 4px; font-size:20px; }
h3 { margin:0 0 10px; font-size:15px; }
.sub { color:#5d6b60; font-size:12px; }
.kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:12px; margin:16px 0; }
.kpi { background:#fff; border:1px solid #e3e3dc; border-radius:10px; padding:12px; }
.kpi b { display:block; font-size:24px; }
.kpi span { color:#5d6b60; font-size:12px; }
.bar { height:8px; background:#e6e6e3; border-radius:4px; overflow:hidden; }
.bar > i { display:block; height:100%; background:var(--accent); }
.big.bar { height:14px; margin:4px 0 16px; }
.map { position:relative; background:#fff; border:1px solid #e3e3dc; border-radius:10px; padding:8px; }
svg { width:100%; height:auto; display:block; user-select:none; --k:1; }
svg.zoomed { cursor:grab; touch-action:none; } svg.drag, svg.drag path.c { cursor:grabbing; }
path.c { stroke:#fff; stroke-width:calc(.25px / var(--k)); cursor:pointer; }
path.c:hover { stroke:#000; stroke-width:calc(1px / var(--k)); }
path.st { fill:none; stroke:#7b857c; stroke-width:calc(.7px / var(--k)); pointer-events:none; }
path.hl { fill:none; stroke:#d9480f; stroke-width:calc(2px / var(--k)); pointer-events:none; }
.zoom { position:absolute; top:12px; right:12px; display:flex; flex-direction:column; gap:4px; z-index:1; }
.zoom button { width:30px; height:30px; padding:0; border:1px solid #dcdcd4; border-radius:6px; background:#fff; color:#1d2b1f; font:16px/1 system-ui, sans-serif; cursor:pointer; }
.zoom button:hover:not(:disabled) { background:#f1f8ee; }
.zoom button:disabled { opacity:.4; cursor:default; }
.legend { display:flex; gap:12px; flex-wrap:wrap; font-size:12px; margin-top:6px; }
.legend i { display:inline-block; width:12px; height:12px; border-radius:2px; vertical-align:-2px; margin-right:4px; }
.tip { position:absolute; pointer-events:none; background:#1d2b1f; color:#fff; padding:6px 8px; border-radius:6px; font-size:12px; white-space:nowrap; display:none; z-index:2; }
.grid { display:grid; grid-template-columns:minmax(0,3fr) minmax(0,2fr); gap:16px; margin-top:16px; }
@media (max-width:800px){ .grid { grid-template-columns:1fr; } }
.card { background:#fff; border:1px solid #e3e3dc; border-radius:10px; padding:12px; }
table { width:100%; border-collapse:collapse; font-size:13px; }
th { text-align:left; font-weight:600; color:#5d6b60; cursor:pointer; user-select:none; padding:4px; border-bottom:1px solid #e3e3dc; }
td { padding:4px; border-bottom:1px solid #f0f0ea; }
tr.s { cursor:pointer; } tr.s:hover, tr.s.sel { background:#f1f8ee; }
tr.done td:first-child::after { content:" ✓"; color:var(--accent); font-weight:700; }
td.num { text-align:right; font-variant-numeric:tabular-nums; }
td.barcell { width:35%; }
.scroll { max-height:420px; overflow:auto; }
.card.states { display:flex; flex-direction:column; }
.card.states .scroll { flex:1 1 0; max-height:none; min-height:420px; contain:size; }
.years { display:flex; align-items:flex-end; gap:8px; height:140px; padding-top:16px; }
.yr { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; height:100%; font-size:11px; }
.yr i { width:100%; background:var(--accent); border-radius:3px 3px 0 0; min-height:2px; }
ol { margin:0; padding-left:20px; font-size:13px; } li { margin:2px 0; }
.warn { color:#b04a00; font-size:12px; margin-top:8px; }
`;

/**
 * <ebird-county-dashboard> — county-birding progress for the USA.
 *
 * Data: set the `data` property to a Summary object, or the `src` attribute
 * to a URL serving summary.json (produced by `npm run data`).
 */
export class EbirdCountyDashboard extends HTMLElement {
  static observedAttributes = ["src"];
  #data?: Summary;
  #sort: { key: keyof StateRow | "pct"; dir: 1 | -1 } = { key: "pct", dir: -1 };
  #selected?: string;
  /** Map zoom/pan, in viewBox units: translate(x y) scale(k). Survives re-renders. */
  #view = { k: 1, x: 0, y: 0 };
  #root = this.attachShadow({ mode: "open" });

  set data(d: Summary | undefined) { this.#data = d; this.#render(); }
  get data() { return this.#data; }

  connectedCallback() { this.#render(); }

  async attributeChangedCallback(name: string, _old: string | null, val: string | null) {
    if (name !== "src" || !val) return;
    try {
      const r = await fetch(val);
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
      this.data = (await r.json()) as Summary;
    } catch (e) {
      this.#root.innerHTML = `<p class="warn">Failed to load ${esc(val)}: ${esc(String(e))}</p>`;
    }
  }

  #render() {
    const d = this.#data;
    if (!d) { this.#root.innerHTML = `<style>${STYLE}</style><div class="wrap sub">Loading…</div>`; return; }

    const all = (feature(topo, topo.objects.counties) as unknown as { features: CountyFeature[] }).features
      .filter((f) => !TERRITORY_FIPS.has(String(f.id).slice(0, 2)));
    const visited = (fips: string) => d.counties[fips];
    const total = all.length;
    const nVisited = all.filter((f) => visited(String(f.id))).length;

    // Per-state rollup
    const states = new Map<string, StateRow>();
    for (const [fips, s] of Object.entries(STATE_FIPS)) states.set(fips, { fips, ...s, total: 0, visited: 0 });
    for (const f of all) {
      const st = states.get(String(f.id).slice(0, 2));
      if (!st) continue;
      st.total++;
      if (visited(String(f.id))) st.visited++;
    }
    const stateRows = [...states.values()];
    const statesTouched = stateRows.filter((s) => s.visited > 0).length;
    const statesDone = stateRows.filter((s) => s.visited === s.total).length;

    // Timeline: new counties by year of first visit
    const byYear = new Map<string, number>();
    for (const c of Object.values(d.counties)) byYear.set(c.firstDate.slice(0, 4), (byYear.get(c.firstDate.slice(0, 4)) ?? 0) + 1);
    const years = [...byYear].sort(([a], [b]) => a.localeCompare(b));
    const maxYear = Math.max(...years.map(([, n]) => n), 1);

    const recent = Object.entries(d.counties)
      .sort(([, a], [, b]) => b.firstDate.localeCompare(a.firstDate))
      .slice(0, 12);
    const topSpecies = Object.entries(d.counties).sort(([, a], [, b]) => b.species - a.species).slice(0, 8);

    // Map
    const projection = geoAlbersUsa().scale(1300).translate([W / 2, H / 2]);
    const path = geoPath(projection);
    const countyPaths = all
      .map((f) => {
        const id = String(f.id);
        const dd = path(f);
        return dd ? `<path class="c" data-id="${id}" fill="${colorFor(visited(id))}" d="${dd}"/>` : "";
      })
      .join("");
    const stateMesh = path(mesh(topo, topo.objects.states, (a, b) => a !== b)) ?? "";
    const nationMesh = path(mesh(topo, topo.objects.states, (a, b) => a === b)) ?? "";
    let highlight = "";
    if (this.#selected) {
      const g = topo.objects.states.geometries.filter((x) => String(x.id) === this.#selected);
      highlight = path(mesh(topo, { type: "GeometryCollection", geometries: g } as GeometryCollection, () => true)) ?? "";
    }

    const unmatched = Object.entries(d.unmatched);
    const label = (fips: string, c: CountyStat) => `${esc(c.name)}, ${STATE_FIPS[fips.slice(0, 2)]?.abbr ?? "?"}`;

    this.#root.innerHTML = `<style>${STYLE}</style>
<div class="wrap">
  <h2>County Birding: ${nVisited.toLocaleString()} of ${total.toLocaleString()} US counties</h2>
  <div class="sub">eBird data ${d.dateRange[0]} → ${d.dateRange[1]} · generated ${d.generatedAt.slice(0, 10)}</div>
  <div class="big bar" title="${fmtPct(nVisited, total)}"><i style="width:${pct(nVisited, total)}%"></i></div>
  <div class="kpis">
    <div class="kpi"><b>${fmtPct(nVisited, total)}</b><span>of counties birded</span></div>
    <div class="kpi"><b>${(total - nVisited).toLocaleString()}</b><span>counties to go</span></div>
    <div class="kpi"><b>${statesTouched} / ${stateRows.length}</b><span>states + DC with a county</span></div>
    <div class="kpi"><b>${statesDone}</b><span>states fully completed</span></div>
  </div>
  <div class="map">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Map of US counties birded">
      <g class="vp">
        <g>${countyPaths}</g>
        <path class="st" d="${stateMesh}"/><path class="st" d="${nationMesh}"/>
        ${highlight ? `<path class="hl" d="${highlight}"/>` : ""}
      </g>
    </svg>
    <div class="zoom">
      <button data-zoom="in" title="Zoom in" aria-label="Zoom in">+</button>
      <button data-zoom="out" title="Zoom out" aria-label="Zoom out">−</button>
      <button data-zoom="reset" title="Reset zoom" aria-label="Reset zoom">⟲</button>
    </div>
    <div class="legend"><span><i style="background:${UNVISITED}"></i>not yet</span>${[...BINS].reverse()
      .map(([, c, l]) => `<span><i style="background:${c}"></i>${l} species</span>`).join("")}</div>
    <div class="tip"></div>
  </div>
  <div class="grid">
    <div class="card states">
      <h3>By state</h3>
      <div class="scroll"><table>
        <thead><tr>${this.#th("name", "State")}${this.#th("visited", "Done")}${this.#th("total", "Total")}${this.#th("pct", "%")}<th></th></tr></thead>
        <tbody>${this.#sorted(stateRows).map((s) => `
          <tr class="s${s.visited === s.total ? " done" : ""}${s.fips === this.#selected ? " sel" : ""}" data-state="${s.fips}">
            <td>${esc(s.name)}</td><td class="num">${s.visited}</td><td class="num">${s.total}</td>
            <td class="num">${fmtPct(s.visited, s.total)}</td>
            <td class="barcell"><div class="bar"><i style="width:${pct(s.visited, s.total)}%"></i></div></td>
          </tr>`).join("")}</tbody>
      </table></div>
    </div>
    <div>
      <div class="card">
        <h3>New counties per year</h3>
        <div class="years">${years.map(([y, n]) => `
          <div class="yr" title="${n} new counties in ${y}"><span>${n}</span><i style="height:${(100 * n) / maxYear}%"></i><span>${y}</span></div>`).join("")}</div>
      </div>
      <div class="card" style="margin-top:16px">
        <h3>Most recent new counties</h3>
        <ol>${recent.map(([f, c]) => `<li>${label(f, c)} <span class="sub">${c.firstDate}</span></li>`).join("")}</ol>
      </div>
      <div class="card" style="margin-top:16px">
        <h3>Most species in a county</h3>
        <ol>${topSpecies.map(([f, c]) => `<li>${label(f, c)} <span class="sub">${c.species} species</span></li>`).join("")}</ol>
      </div>
    </div>
  </div>
  ${unmatched.length ? `<div class="warn">${unmatched.length} eBird county name(s) didn't match the map: ${unmatched.map(([k]) => esc(k)).join("; ")}</div>` : ""}
</div>`;

    this.#wire(all);
  }

  #th(key: keyof StateRow | "pct", text: string) {
    const arrow = this.#sort.key === key ? (this.#sort.dir === 1 ? " ▲" : " ▼") : "";
    return `<th data-sort="${key}">${text}${arrow}</th>`;
  }

  #sorted(rows: StateRow[]) {
    const { key, dir } = this.#sort;
    const v = (r: StateRow) => (key === "pct" ? r.visited / r.total : r[key]);
    return [...rows].sort((a, b) => {
      const x = v(a), y = v(b);
      const c = typeof x === "string" ? x.localeCompare(y as string) : (x as number) - (y as number);
      return c * dir || a.name.localeCompare(b.name);
    });
  }

  /** Set zoom/pan, clamped so the map always fills the viewport, and apply it to the DOM. */
  #setView(k: number, x: number, y: number) {
    k = Math.min(MAX_ZOOM, Math.max(1, k));
    if (k < 1.001) k = 1;
    this.#view = {
      k,
      x: Math.min(0, Math.max(W - W * k, x)),
      y: Math.min(0, Math.max(H - H * k, y)),
    };
    this.#applyView();
  }

  /** Zoom by factor `f`, keeping viewBox point (cx, cy) fixed on screen. */
  #zoomAt(f: number, cx: number, cy: number) {
    const { k, x, y } = this.#view;
    const nk = Math.min(MAX_ZOOM, Math.max(1, k * f));
    const r = nk / k;
    this.#setView(nk, cx - (cx - x) * r, cy - (cy - y) * r);
  }

  #applyView() {
    const svg = this.#root.querySelector("svg");
    if (!svg) return;
    const { k, x, y } = this.#view;
    svg.querySelector(".vp")!.setAttribute("transform", `translate(${x} ${y}) scale(${k})`);
    svg.style.setProperty("--k", String(k));
    svg.classList.toggle("zoomed", k > 1);
    this.#root.querySelectorAll<HTMLButtonElement>(".zoom button").forEach((b) => {
      b.disabled = b.dataset.zoom === "in" ? k >= MAX_ZOOM : k <= 1;
    });
  }

  #wireZoom(svg: SVGSVGElement, tip: HTMLDivElement) {
    // Client (screen) coords -> viewBox coords.
    const toSvg = (cx: number, cy: number): [number, number] => {
      const r = svg.getBoundingClientRect();
      return [((cx - r.left) * W) / r.width, ((cy - r.top) * H) / r.height];
    };

    this.#root.querySelectorAll<HTMLButtonElement>(".zoom button").forEach((b) =>
      b.addEventListener("click", () => {
        if (b.dataset.zoom === "reset") this.#setView(1, 0, 0);
        else this.#zoomAt(b.dataset.zoom === "in" ? 2 : 0.5, W / 2, H / 2);
      }),
    );

    // Drag to pan while zoomed in.
    let last: [number, number] | undefined;
    svg.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !e.isPrimary || this.#view.k <= 1) return;
      last = toSvg(e.clientX, e.clientY);
      svg.setPointerCapture(e.pointerId);
      svg.classList.add("drag");
    });
    svg.addEventListener("pointermove", (e) => {
      if (!last || !e.isPrimary) return;
      const p = toSvg(e.clientX, e.clientY);
      const { k, x, y } = this.#view;
      this.#setView(k, x + p[0] - last[0], y + p[1] - last[1]);
      last = p;
      tip.style.display = "none";
    });
    const end = () => {
      last = undefined;
      svg.classList.remove("drag");
    };
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);
  }

  #wire(all: CountyFeature[]) {
    const root = this.#root;
    const d = this.#data!;
    const names = new Map(all.map((f) => [String(f.id), f.properties.name]));
    const tip = root.querySelector<HTMLDivElement>(".tip")!;
    const map = root.querySelector<HTMLDivElement>(".map")!;
    const svg = root.querySelector("svg")!;

    svg.addEventListener("mousemove", (e) => {
      const id = (e.target as Element).getAttribute?.("data-id");
      if (!id) { tip.style.display = "none"; return; }
      const c = d.counties[id];
      const st = STATE_FIPS[id.slice(0, 2)]?.abbr;
      tip.innerHTML = c
        ? `<b>${esc(c.name)}, ${st}</b><br>${c.species} species · ${c.checklists} checklist${c.checklists === 1 ? "" : "s"}<br>first visit ${c.firstDate}`
        : `<b>${esc(names.get(id) ?? id)}, ${st}</b><br>not yet birded`;
      const r = map.getBoundingClientRect();
      tip.style.display = "block";
      const x = e.clientX - r.left + 12;
      tip.style.left = `${Math.min(x, r.width - tip.offsetWidth - 4)}px`;
      tip.style.top = `${e.clientY - r.top + 12}px`;
    });
    svg.addEventListener("mouseleave", () => (tip.style.display = "none"));
    // Click a county to open it in Google Maps; ignore clicks that ended a drag-pan.
    // Record the county at pointerdown: when zoomed, #wireZoom's pointer capture
    // retargets the click to the <svg>, so e.target no longer names the county.
    let down: { id: string | null; x: number; y: number } | undefined;
    svg.addEventListener("pointerdown", (e) =>
      (down = { id: (e.target as Element).getAttribute?.("data-id"), x: e.clientX, y: e.clientY }));
    svg.addEventListener("click", (e) => {
      if (!down?.id || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      window.open(mapsUrl(down.id, names.get(down.id) ?? down.id), "_blank", "noopener");
    });
    this.#wireZoom(svg, tip);
    this.#applyView();

    root.querySelectorAll<HTMLElement>("th[data-sort]").forEach((th) =>
      th.addEventListener("click", () => {
        const key = th.dataset.sort as keyof StateRow | "pct";
        this.#sort = { key, dir: this.#sort.key === key ? (-this.#sort.dir as 1 | -1) : key === "name" ? 1 : -1 };
        this.#render();
      }),
    );
    root.querySelectorAll<HTMLElement>("tr[data-state]").forEach((tr) =>
      tr.addEventListener("click", () => {
        this.#selected = this.#selected === tr.dataset.state ? undefined : tr.dataset.state;
        this.#render();
      }),
    );
  }
}

if (!customElements.get("ebird-county-dashboard")) customElements.define("ebird-county-dashboard", EbirdCountyDashboard);
