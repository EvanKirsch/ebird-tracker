import "./ebird-county-dashboard";
import type { EbirdCountyDashboard } from "./ebird-county-dashboard";
import summary from "./data/summary.json";
import type { Summary } from "./types";

const el = document.querySelector<EbirdCountyDashboard>("ebird-county-dashboard")!;
el.data = summary as unknown as Summary;
