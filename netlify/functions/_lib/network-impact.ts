// Whole-of-Green-Loop impact: the sum of every business's own impact report.
// Summing the per-business reports (rather than recomputing fleet-wide) keeps the
// network total equal to the sum of the figures each business sees on its own page,
// the same approach as impact-summary.ts.

import { type ImpactReport, type MonthRow } from './impact';


type NumKey = Exclude<keyof MonthRow, 'month'>;
const NUM_KEYS: (NumKey | 'co2eVsLandfillBokashiKg')[] = [
  'pickups', 'bins', 'buckets', 'litres', 'kg', 'co2eVsLandfillKg', 'co2eLandfillKg', 'co2eTransportKg',
  'co2eVsGreenBinKg', 'co2eVsLandfillBokashiKg', 'measuredLitres', 'estimatedLitres',
];
type Acc = Record<(typeof NUM_KEYS)[number], number>;
const blank = (): Acc => Object.fromEntries(NUM_KEYS.map((k) => [k, 0])) as Acc;
const addInto = (a: Acc, b: Record<string, unknown>) => { for (const k of NUM_KEYS) a[k] += Number(b[k]) || 0; };
const roundAcc = (a: Acc): Acc => Object.fromEntries(NUM_KEYS.map((k) => [k, k === 'pickups' ? a[k] : Math.round(a[k] * 10) / 10])) as Acc;

export interface NetworkImpact {
  business: string; // 'Green Loop', so the client can share the business report's components
  network: {
    businesses: number; // businesses with at least one collection
    piles: number; // distinct compost piles any business's waste went into
    farms: string[]; // where finished compost goes
    failed: number; // businesses whose report could not be computed (excluded)
  };
  settings: ImpactReport['settings'];
  months: (MonthRow & { co2eVsLandfillBokashiKg: number })[];
  totals: Acc & { measuredSharePct: number };
  firstCollection: string | null;
  latestCollection: string | null;
  methodology: ImpactReport['methodology'];
  generatedAt: string;
}

export function aggregateImpact(reports: ImpactReport[], failed = 0): NetworkImpact | null {
  const active = reports.filter((r) => r.totals.pickups > 0 || r.totals.kg > 0);
  if (!reports.length) return null;
  const months = new Map<string, Acc>();
  const total = blank();
  const piles = new Set<string>();
  const farms = new Set<string>();
  let first: string | null = null;
  let latest: string | null = null;
  for (const r of active) {
    for (const m of r.months) {
      const a = months.get(m.month) ?? blank();
      addInto(a, m as unknown as Record<string, unknown>);
      months.set(m.month, a);
    }
    addInto(total, r.totals as unknown as Record<string, unknown>);
    for (const p of r.piles) piles.add(p.pile.trim().toLowerCase());
    if (r.compostDestination.kind === 'food') for (const n of r.compostDestination.names) farms.add(n);
    if (r.firstCollection && (!first || r.firstCollection < first)) first = r.firstCollection;
    if (r.latestCollection && (!latest || r.latestCollection > latest)) latest = r.latestCollection;
  }

  // Month rows with gaps filled, oldest first.
  const keys = [...months.keys()].sort();
  const monthRows: NetworkImpact['months'] = [];
  if (keys.length) {
    let [y, m] = keys[0].split('-').map(Number);
    const [ly, lm] = keys[keys.length - 1].split('-').map(Number);
    while (y < ly || (y === ly && m <= lm)) {
      const key = `${y}-${String(m).padStart(2, '0')}`;
      monthRows.push({ month: key, ...roundAcc(months.get(key) ?? blank()) });
      if (++m > 12) { m = 1; y++; }
    }
  }

  const t = roundAcc(total);
  const base = reports[0];
  return {
    business: 'Green Loop',
    network: { businesses: active.length, piles: piles.size, farms: [...farms], failed },
    settings: {
      ...base.settings,
      // Network-wide: the fleet fullness, and the standard density (a few businesses override it).
      avgFullnessPct: base.settings.fleetAvgFullnessPct,
      fullnessSource: 'fleet',
      yearStartMonth: 1,
    },
    months: monthRows,
    totals: { ...t, measuredSharePct: t.litres > 0 ? Math.round((t.measuredLitres / t.litres) * 1000) / 10 : 0 },
    firstCollection: first,
    latestCollection: latest,
    methodology: base.methodology,
    generatedAt: new Date().toISOString(),
  };
}

