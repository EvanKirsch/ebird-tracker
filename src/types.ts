export interface CountyStat {
  /** County name as eBird spells it. */
  name: string;
  /** Distinct full species (spuh/slash/hybrid excluded). */
  species: number;
  checklists: number;
  firstDate: string; // YYYY-MM-DD
  lastDate: string;
}

export interface Summary {
  generatedAt: string;
  source: string;
  dateRange: [string, string];
  /** Keyed by 5-digit county FIPS. */
  counties: Record<string, CountyStat>;
  /** "US-XX / County" -> row count, for anything that didn't map to a FIPS. */
  unmatched: Record<string, number>;
}
