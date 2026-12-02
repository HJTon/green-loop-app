import { getSheetsClient, readSettingsRows, parseSettings } from './_lib/impact-settings';
import { computeImpact, type ImpactReport } from './_lib/impact';
import { aggregateImpact } from './_lib/network-impact';

// PUBLIC endpoint: whole-of-Green-Loop impact (all businesses summed), for the
// Compost Monitor page at /impact. Only totals are returned, never business names.
// Reads the sheets ONCE for all businesses (see impact-summary.ts on Sheets quota),
// and is CDN-cached for 5 minutes.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(body: unknown, status: number, cache: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': cache },
  });
}

export default async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, 'no-store');

  try {
    const invoicingId = process.env.GOOGLE_SPREADSHEET_ID;
    const binsId = process.env.MATURING_BINS_SPREADSHEET_ID;
    if (!invoicingId || !binsId) return json({ error: 'Server misconfigured' }, 500, 'no-store');

    const sheets = getSheetsClient();
    const [{ rows: settingsRows }, inv, bt] = await Promise.all([
      readSettingsRows(sheets, invoicingId),
      sheets.spreadsheets.values.get({ spreadsheetId: invoicingId, range: 'invoicing' }),
      sheets.spreadsheets.values.get({ spreadsheetId: binsId, range: "'Bin Tracker'" }),
    ]);
    const invRows = (inv.data.values as (string | number)[][]) ?? [];
    const btRows = (bt.data.values as (string | number)[][]) ?? [];
    const today = new Date();

    const reports: ImpactReport[] = [];
    let failed = 0;
    for (const s of parseSettings(settingsRows)) {
      try {
        reports.push(computeImpact(invRows, btRows, s, today));
      } catch (e) {
        console.error(`network-impact: ${s.business} failed`, e);
        failed++;
      }
    }
    const network = aggregateImpact(reports, failed);
    if (!network) return json({ error: 'No data' }, 500, 'no-store');
    return json(network, 200, 'public, max-age=300');
  } catch (error) {
    console.error('network-impact failed:', error);
    return json({ error: 'Failed to build report' }, 500, 'no-store');
  }
};
