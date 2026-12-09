// H8Mart Console: halaman web kecil untuk MELIHAT state H8Mart dan MEMICU event ke n8n kalian.
// Hanya modul bawaan Node (tanpa npm). Dipanggil dari server.js untuk path /console dan /console/api/*.
// Batasan keamanan:
//   - Database hanya dibaca lewat PostgREST (role mcp_reader = SELECT saja). Query dibangun di sini dari daftar tetap,
//     bukan diteruskan mentah dari browser, dan hanya metode GET ke PostgREST.
//   - Header token yang diisi peserta hanya diteruskan ke n8n pada request itu, tidak disimpan atau dicatat di server.
//   - Tidak ada endpoint yang menampilkan environment, MOCK_API_KEY, atau password.
const fs = require('fs');
const path = require('path');

const PGREST = (process.env.CONSOLE_POSTGREST_URL || 'http://postgrest:3000').replace(/\/$/, '');
const FIXTURES = process.env.CONSOLE_FIXTURES_DIR || '/fixtures';
const DEFAULT_N8N = process.env.CONSOLE_N8N_URL || 'http://n8n:5678';
const HTML = path.join(__dirname, 'console.html');
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };

// Dataset yang boleh dibaca: schema, tabel, query PostgREST tetap.
const DATASETS = {
  merchants:     { schema: 'core', table: 'merchants', q: 'select=merchant_id,name,zone,merchant_type,active&order=merchant_id', limit: 50 },
  orders:        { schema: 'core', table: 'orders', q: 'select=order_id,customer_id,merchant_id,status,payment_status,total_amount,cancel_reason,created_at&order=created_at.desc', limit: 30 },
  stock:         { schema: 'core', table: 'merchant_stock', q: 'select=merchant_id,product_id,qty,synced_at,products(sku,name,category)&order=product_id', limit: 60, merchant: true },
  compensations: { schema: 'ops', table: 'compensations', q: 'select=comp_id,order_id,kind,amount,status,payment_ref,note,created_at&order=comp_id.desc', limit: 30 },
  refunds:       { schema: 'ops', table: 'refund_actions', q: 'select=action_id,order_id,amount,status,approved_by,payment_ref,note,updated_at&order=action_id.desc', limit: 30 },
  dead_letter:   { schema: 'ops', table: 'dead_letter', q: 'select=id,workflow,node,business_key,error_message,attempts,status,created_at&order=id.desc', limit: 30 },
  tickets:       { schema: 'ops', table: 'tickets', q: 'select=ticket_id,merchant_id,channel,question,ai_answer,reason,status,created_at&order=ticket_id.desc', limit: 30 },
  sync_runs:     { schema: 'ops', table: 'sync_runs', q: 'select=run_id,run_at,merchants_total,merchants_ok,rows_synced,new_stockouts,duration_ms&order=run_id.desc', limit: 20 },
};

async function readDb(name, url) {
  const d = DATASETS[name];
  if (!d) return { code: 404, body: { error: 'dataset_tidak_dikenal', tersedia: Object.keys(DATASETS) } };
  let q = d.q + '&limit=' + d.limit;
  const mid = url.searchParams.get('merchant');
  if (d.merchant) {
    if (!/^M\d{3}$/.test(mid || '')) return { code: 400, body: { error: 'merchant_wajib', hint: 'contoh ?merchant=M001' } };
    q += '&merchant_id=eq.' + mid;
  }
  try {
    const r = await fetch(`${PGREST}/${d.table}?${q}`, { headers: { 'Accept-Profile': d.schema, Prefer: 'count=exact' }, signal: AbortSignal.timeout(8000) });
    const text = await r.text();
    if (!r.ok) return { code: 502, body: { error: 'postgrest_error', status: r.status, detail: text.slice(0, 300) } };
    const total = Number((r.headers.get('content-range') || '').split('/')[1]);
    return { code: 200, body: { dataset: name, total: Number.isFinite(total) ? total : null, rows: JSON.parse(text) } };
  } catch (e) {
    return { code: 502, body: { error: 'database_tidak_terjangkau', hint: 'service postgrest belum jalan? cek docker compose ps', detail: String(e.message || e) } };
  }
}

function listFixtures() {
  try {
    return fs.readdirSync(FIXTURES).filter((f) => f.endsWith('.json')).sort().map((f) => {
      let kind = 'lain';
      if (f.startsWith('event-order-created')) kind = 'order.created';
      else if (f.startsWith('event-delivery-late')) kind = 'delivery.late';
      else if (f.startsWith('event-order-failed')) kind = 'order.failed';
      else if (f.startsWith('question-') || f.startsWith('dev-set-')) kind = 'asisten';
      return { name: f.replace(/\.json$/, ''), kind };
    });
  } catch (e) { return []; }
}

const readFixture = (name) => {
  if (!/^[a-z0-9-]+$/.test(name)) return null;
  try { return fs.readFileSync(path.join(FIXTURES, name + '.json'), 'utf8'); } catch (e) { return null; }
};

// Teruskan satu POST JSON ke webhook n8n peserta (dari server, jadi bisa memakai nama service di jaringan compose).
async function fire(input) {
  const base = String(input.baseUrl || DEFAULT_N8N).replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+$/.test(base)) return { code: 400, body: { error: 'base_url_tidak_valid', hint: 'contoh http://n8n:5678' } };
  const p = String(input.path || '').replace(/^\/+/, '');
  if (!/^[A-Za-z0-9._~\-\/]+$/.test(p)) return { code: 400, body: { error: 'path_tidak_valid', hint: 'isi path webhook kalian di Settings' } };
  const mode = input.mode === 'test' ? 'webhook-test' : 'webhook';
  const headers = { 'Content-Type': 'application/json' };
  if (input.headerName && input.headerValue) {
    if (!/^[A-Za-z0-9-]+$/.test(String(input.headerName))) return { code: 400, body: { error: 'nama_header_tidak_valid' } };
    headers[input.headerName] = String(input.headerValue);
  }
  const target = `${base}/${mode}/${p}`;
  const t0 = Date.now();
  try {
    const r = await fetch(target, { method: 'POST', headers, body: typeof input.body === 'string' ? input.body : JSON.stringify(input.body ?? {}), signal: AbortSignal.timeout(130000) });
    const text = await r.text();
    return { code: 200, body: { target, status: r.status, statusText: r.statusText, ms: Date.now() - t0, body: text.slice(0, 20000), truncated: text.length > 20000 } };
  } catch (e) {
    return { code: 200, body: { target, status: 0, statusText: 'tidak_terkirim', ms: Date.now() - t0, body: String(e.cause && e.cause.code ? e.cause.code + ': ' + e.cause.message : e.message || e), hint: 'n8n tidak terjangkau dari container ini? cek Base URL di Settings' } };
  }
}

// mockState() dari server.js: snapshot state in-memory mock API (hanya baca).
module.exports = async function consoleHandler(req, res, url, body, mockState) {
  const p = url.pathname.replace(/\/+$/, '') || '/';
  if (p === '/console' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(fs.readFileSync(HTML));
  }
  if (p === '/console/api/config' && req.method === 'GET') return json(res, 200, { defaultN8nUrl: DEFAULT_N8N, datasets: Object.keys(DATASETS) });
  let m;
  if (req.method === 'GET' && (m = p.match(/^\/console\/api\/db\/([a-z_]+)$/))) { const r = await readDb(m[1], url); return json(res, r.code, r.body); }
  if (req.method === 'GET' && p === '/console/api/mock') return json(res, 200, mockState());
  if (req.method === 'GET' && p === '/console/api/fixtures') return json(res, 200, { fixtures: listFixtures() });
  if (req.method === 'GET' && (m = p.match(/^\/console\/api\/fixtures\/([a-z0-9-]+)$/))) {
    const t = readFixture(m[1]);
    if (t === null) return json(res, 404, { error: 'fixture_tidak_ada' });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(t);
  }
  if (req.method === 'POST' && p === '/console/api/fire') {
    let input;
    try { input = JSON.parse(body || '{}'); } catch (e) { return json(res, 400, { error: 'invalid_json' }); }
    const r = await fire(input);
    return json(res, r.code, r.body);
  }
  return json(res, 404, { error: 'not_found' });
};
