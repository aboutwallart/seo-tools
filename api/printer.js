// printer.js — v1.2 (7 Dec 2026)
// Ink & paper tracker — BACKEND for the Printer tool (printer-tracker.html).
//
// The Epson SureColor SC-P7500 is on Mae's LAN (192.168.0.35). Vercel can't reach a LAN address,
// so a tiny script on Mae's Mac (printer-reader/read-ink.command) reads the ink + roll every night
// and POSTs it here (action=snapshot). This endpoint persists everything to GitHub and does the
// month-end maths. It NEVER talks to the printer and NEVER prints anything.
//
// GET  ?action=version            -> { version }
// GET  ?action=latest             -> most recent reading
// GET  ?action=list&limit=60      -> last N readings
// POST ?action=snapshot           -> append one reading (from the Mac reader; serial-guarded)
// GET  ?action=settings           -> settings (seeded with defaults the first time)
// POST ?action=save-settings      -> save the whole settings object
// GET  ?action=orders             -> all orders
// POST ?action=save-order         -> add or replace one order
// POST ?action=delete-order       -> { id }
// GET  ?action=rolls              -> all roll records
// POST ?action=save-roll          -> add or replace one roll
// POST ?action=finish-roll        -> { id }  (computes leftover waste from orders)
// GET  ?action=monthly&month=YYYY-MM -> full month report (ink apportioned + paper + waste)
// GET  ?action=monthly-run        -> (cron, day 1) compute LAST month + write the email summary
// GET  ?action=shopify-order&order=1234 -> what a Shopify order says (titles, options, qty) — read only
// GET  ?action=etsy-auth           -> start Etsy "Connect" (reuses your Etsy app key; asks transactions_r)
// GET  ?action=etsy-status         -> { connected }
// GET  ?action=etsy-order&receipt=123   -> what an Etsy order (receipt) says — read only
//
// Ink per order is an ESTIMATE: the printer never reports ink per job. We measure the real ink
// used in the month (sum of nightly % drops × cartridge price, incl. head-cleaning) and share it
// across the month's prints by  area × copies × density.  Paper per order is exact.
// Writes are race-safe: read + sha, change, PUT, retry on conflict (CLAUDE.md RULE #4.8).

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const REPO = 'aboutwallart/seo-tools';
const VERSION = '1.2';
const EXPECTED_SERIAL = 'X6F2003073';

const SNAP_FILE     = 'data/printer-ink-snapshots.json';
const SETTINGS_FILE = 'data/printer-settings.json';
const ORDERS_FILE   = 'data/printer-orders.json';
const ROLLS_FILE    = 'data/printer-rolls.json';
const MONTHLY_FILE  = 'data/printer-monthly-last.json';

const crypto = require('crypto');
// --- Shopify (read an order) — same connection your other tools use ---
const SHOP_DOMAIN = process.env.SHOPIFY_STORE_DOMAIN;
const SHOP_TOKEN = process.env.SHOPIFY_ACCESS_TOKEN;
const SHOP_API = '2025-01';
// --- Etsy (read an order) — reuses your Etsy app key+secret; own connect + token stored in GitHub ---
const ETSY_KEY = process.env.ETSY_KEYSTRING;
const ETSY_SECRET = process.env.ETSY_SHARED_SECRET;
const ETSY_APIKEY = (ETSY_KEY || '') + ':' + (ETSY_SECRET || ''); // Etsy wants keystring:shared_secret in x-api-key
const ETSY_REDIRECT = 'https://tools.aboutwallart.com/api/printer';
const ETSY_SCOPES = 'transactions_r';
const ETSY_SHOP_ID = '25023670';
const ETSY_API = 'https://openapi.etsy.com/v3/application';
const ETSY_TOKEN_URL = 'https://api.etsy.com/v3/public/oauth/token';
const ETSY_TOKEN_FILE = 'data/printer-etsy-token.json';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function ghGet(path) {
  if (!GITHUB_TOKEN) return { json: null, sha: null };
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${path}`, {
    headers: { 'Authorization': `token ${GITHUB_TOKEN}`, 'Accept': 'application/vnd.github.v3+json' }
  });
  if (!r.ok) return { json: null, sha: null };
  const d = await r.json();
  let json = null;
  try { json = JSON.parse(Buffer.from(d.content, 'base64').toString('utf-8')); } catch (e) {}
  return { json, sha: d.sha };
}
async function ghPutRaw(path, obj, message, sha) {
  const body = { message, content: Buffer.from(JSON.stringify(obj, null, 2)).toString('base64') };
  if (sha) body.sha = sha;
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${path}`, {
    method: 'PUT',
    headers: { 'Authorization': `token ${GITHUB_TOKEN}`, 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return r.status;
}
// Race-safe read-modify-write. mutate(current) returns the new value.
async function ghUpdate(path, mutate, message, def) {
  if (!GITHUB_TOKEN) throw new Error('no_github_token');
  for (let a = 0; a < 5; a++) {
    const cur = await ghGet(path);
    const base = (cur.json == null) ? def : cur.json;
    const next = mutate(JSON.parse(JSON.stringify(base)));
    const st = await ghPutRaw(path, next, message, cur.sha);
    if (st >= 200 && st < 300) return next;
    if (st === 409 || st === 422) { await sleep(300 * (a + 1)); continue; }
    throw new Error('github_put_failed_' + st);
  }
  throw new Error('github_put_conflict');
}
async function ghReadArr(path) { const c = await ghGet(path); return Array.isArray(c.json) ? c.json : []; }
async function ghReadObj(path) { const c = await ghGet(path); return (c.json && typeof c.json === 'object') ? c.json : null; }

function londonDate(iso) {
  const d = iso ? new Date(iso) : new Date();
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const g = t => p.find(x => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}
function prevMonthKey() {
  const today = londonDate();
  const [y, m] = today.split('-').map(Number);
  const py = (m === 1) ? y - 1 : y;
  const pm = (m === 1) ? 12 : m - 1;
  return `${py}-${String(pm).padStart(2, '0')}`;
}
function friendlyInk(name) { return String(name || '').replace(/\s*Ink Cartridge.*/i, '').trim() || name; }
function readBody(req) {
  return new Promise((resolve) => {
    if (req.body && typeof req.body === 'object') return resolve(req.body);
    let raw = ''; req.on('data', c => { raw += c; });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch (e) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}
function uid(prefix) { return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

// ---------- Shopify / Etsy order lookup (read only) ----------
function b64url(buf) { return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function parseCookies(req) {
  const h = (req.headers && req.headers.cookie) || ''; const o = {};
  h.split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return o;
}
function cookie(name, value, maxAge) { return name + '=' + encodeURIComponent(value) + '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=' + maxAge; }
async function etsyTokenExchange(body) {
  const r = await fetch(ETSY_TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, json: j };
}
async function etsyAccessToken() {
  const t = await ghReadObj(ETSY_TOKEN_FILE);
  if (!t || !t.refresh_token) throw new Error('etsy_not_connected');
  const ref = await etsyTokenExchange({ grant_type: 'refresh_token', client_id: ETSY_KEY, refresh_token: t.refresh_token });
  if (!ref.ok || !ref.json.access_token) throw new Error('etsy_refresh_failed');
  if (ref.json.refresh_token && ref.json.refresh_token !== t.refresh_token) {
    await ghUpdate(ETSY_TOKEN_FILE, () => ({ refresh_token: ref.json.refresh_token, updatedAt: new Date().toISOString() }), 'printer etsy token refresh', {});
  }
  return ref.json.access_token;
}
async function shopifyGQL(query, variables) {
  if (!SHOP_DOMAIN || !SHOP_TOKEN) throw new Error('shopify_env_missing');
  const r = await fetch(`https://${SHOP_DOMAIN}/admin/api/${SHOP_API}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': SHOP_TOKEN },
    body: JSON.stringify({ query, variables })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j && j.errors)) throw new Error('shopify_error_' + r.status + '_' + JSON.stringify((j && j.errors) || ''));
  return j.data;
}

function defaultSettings(latestSnap) {
  const inks = [];
  if (latestSnap && Array.isArray(latestSnap.inks)) {
    for (const i of latestSnap.inks) inks.push({ name: i.name, label: friendlyInk(i.name), sizeMl: 700, price: 0 });
  }
  const rollW = (latestSnap && latestSnap.roll && latestSnap.roll.widthMm) || null;
  const papers = [
    { id: uid('p'), name: 'Matte', rollPrice: 0, rollMeters: 0, widthMm: rollW },
    { id: uid('p'), name: 'Satin', rollPrice: 0, rollMeters: 0, widthMm: null }
  ];
  const sizes = [
    { id: uid('s'), name: 'A4', wCm: 21, hCm: 29.7 },
    { id: uid('s'), name: 'A3', wCm: 29.7, hCm: 42 },
    { id: uid('s'), name: 'A2', wCm: 42, hCm: 59.4 },
    { id: uid('s'), name: '20x30', wCm: 20, hCm: 30 },
    { id: uid('s'), name: 'Canvas S', wCm: 0, hCm: 0 },
    { id: uid('s'), name: 'Canvas M', wCm: 0, hCm: 0 },
    { id: uid('s'), name: 'Canvas L', wCm: 0, hCm: 0 }
  ];
  return {
    currency: '£', unit: 'cm',
    density: { light: 0.6, medium: 1.0, intense: 1.4 },
    inks, papers, sizes
  };
}

// ---------- month report ----------
function computeMonthly(monthKey, snaps, settings, orders, rolls) {
  const cur = settings.currency || '£';
  const densityOf = d => {
    const map = settings.density || {};
    return (d && map[d] != null) ? Number(map[d]) : 1;
  };
  const paperById = {};
  for (const p of (settings.papers || [])) paperById[p.id] = p;
  const pricePerMeter = p => (p && p.rollPrice > 0 && p.rollMeters > 0) ? (p.rollPrice / p.rollMeters) : 0;
  const inkPriceByName = {};
  for (const i of (settings.inks || [])) inkPriceByName[i.name] = Number(i.price) || 0;

  // ---- ink used this month (sum of nightly % drops × price) ----
  const sorted = snaps.slice().sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  const inMonthIdx = sorted.map((s, i) => ({ s, i })).filter(x => String(x.s.date || '').slice(0, 7) === monthKey).map(x => x.i);
  let series = [];
  if (inMonthIdx.length) {
    const first = inMonthIdx[0];
    const start = first > 0 ? first - 1 : first;   // include the night before, so day 1 counts
    series = sorted.slice(start, inMonthIdx[inMonthIdx.length - 1] + 1);
  }
  const dropPctByName = {};
  for (let k = 1; k < series.length; k++) {
    const prev = series[k - 1], cur2 = series[k];
    const pm = {}; for (const it of (prev.inks || [])) pm[it.name] = Number(it.level);
    for (const it of (cur2.inks || [])) {
      const was = pm[it.name]; const now = Number(it.level);
      if (was == null || isNaN(was) || isNaN(now)) continue;
      const drop = was - now;
      if (drop > 0) dropPctByName[it.name] = (dropPctByName[it.name] || 0) + drop;
    }
  }
  const inkByColor = [];
  let monthInkCost = 0;
  const names = new Set([...Object.keys(dropPctByName), ...Object.keys(inkPriceByName)]);
  for (const nm of names) {
    const pct = dropPctByName[nm] || 0;
    const price = inkPriceByName[nm] || 0;
    const cost = (pct / 100) * price;
    if (pct > 0 || price > 0) inkByColor.push({ name: friendlyInk(nm), dropPct: Math.round(pct * 10) / 10, cost: Math.round(cost * 100) / 100 });
    monthInkCost += cost;
  }
  inkByColor.sort((a, b) => b.cost - a.cost);

  // ---- orders this month ----
  const monthOrders = (orders || []).filter(o => String(o.date || '').slice(0, 7) === monthKey);
  const notes = [];
  let totalWeight = 0;            // ALL prints (client + internal) — so internal absorbs its share
  const perOrder = [];
  let clientPaperLenTotal = 0;    // metres on client orders, for waste apportioning

  for (const o of monthOrders) {
    let weight = 0, paperCost = 0, paperLen = 0;
    const lines = [];
    for (const ln of (o.lines || [])) {
      const copies = Math.max(0, Number(ln.copies) || 0);
      const setSize = Math.max(1, Number(ln.setSize) || 1);   // pieces in the set (e.g. Set of 3)
      const pieces = copies * setSize;
      const across = Math.max(0, Number(ln.wCm) || 0);
      const along = Math.max(0, Number(ln.hCm) || 0);
      const dens = densityOf(ln.density);
      const area = across * along * pieces * dens;
      weight += area;
      const p = paperById[ln.paperId];
      const ppm = pricePerMeter(p);
      const lenM = (along * pieces) / 100;
      paperLen += lenM;
      const cost = lenM * ppm;
      paperCost += cost;
      if (!p) notes.push(`Order ${o.orderNo || o.id}: a print has no paper selected.`);
      else if (ppm === 0) notes.push(`Paper "${p.name}" has no price set — paper cost counted as £0.`);
      lines.push({ sizeName: ln.sizeName || '', wCm: across, hCm: along, density: ln.density || 'medium', copies, setSize, pieces, paperId: ln.paperId || '', paperName: p ? p.name : '', lengthM: Math.round(lenM * 1000) / 1000, paperCost: Math.round(cost * 100) / 100 });
    }
    totalWeight += weight;
    if (!o.internal) clientPaperLenTotal += paperLen;
    perOrder.push({ id: o.id, orderNo: o.orderNo || '', platform: o.platform || 'manual', internal: !!o.internal, weight, paperLen, paperCost: Math.round(paperCost * 100) / 100, lines });
  }

  // ---- roll waste finished this month ----
  let wasteCost = 0;
  const wasteDetail = [];
  for (const r of (rolls || [])) {
    if (!r.finishedDate || String(r.finishedDate).slice(0, 7) !== monthKey) continue;
    const p = (settings.papers || []).find(x => x.id === r.paperId) || paperById[r.paperId];
    const ppm = pricePerMeter(p);
    const w = Number(r.wasteMeters) || 0;
    const c = w * ppm;
    wasteCost += c;
    wasteDetail.push({ paper: p ? p.name : (r.paperId || ''), wasteMeters: Math.round(w * 100) / 100, cost: Math.round(c * 100) / 100 });
  }

  // ---- apportion ink (by weight, all prints) and waste (by paper length, client orders) ----
  let billedInk = 0, clientPaper = 0, clientWaste = 0;
  for (const po of perOrder) {
    po.inkCost = totalWeight > 0 ? Math.round(monthInkCost * (po.weight / totalWeight) * 100) / 100 : 0;
    po.wasteCost = 0;
    if (!po.internal && clientPaperLenTotal > 0 && wasteCost > 0) {
      po.wasteCost = Math.round(wasteCost * (po.paperLen / clientPaperLenTotal) * 100) / 100;
    }
    po.total = Math.round((po.paperCost + po.inkCost + po.wasteCost) * 100) / 100;
    if (!po.internal) { billedInk += po.inkCost; clientPaper += po.paperCost; clientWaste += po.wasteCost; }
    delete po.weight; delete po.paperLen;
  }

  return {
    month: monthKey, currency: cur,
    totals: {
      inkConsumed: Math.round(monthInkCost * 100) / 100,   // all ink spent (incl. internal + cleaning)
      inkBilled: Math.round(billedInk * 100) / 100,        // ink charged to client orders
      paper: Math.round(clientPaper * 100) / 100,
      waste: Math.round(clientWaste * 100) / 100,
      total: Math.round((billedInk + clientPaper + clientWaste) * 100) / 100
    },
    orderCount: monthOrders.length,
    clientCount: monthOrders.filter(o => !o.internal).length,
    inkByColor, wasteDetail,
    orders: perOrder,
    notes: Array.from(new Set(notes))
  };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const q = req.query || {};
  const action = q.action || '';

  try {
    if (action === 'version') return res.status(200).json({ ok: true, version: VERSION });

    // ----- Etsy OAuth callback (Etsy redirects back here with ?code=) -----
    if (q.code) {
      const ck = parseCookies(req);
      if (!ck.p_etsy_state || q.state !== ck.p_etsy_state) { res.status(400).send('State mismatch. Please connect Etsy again.'); return; }
      const ex = await etsyTokenExchange({ grant_type: 'authorization_code', client_id: ETSY_KEY, redirect_uri: ETSY_REDIRECT, code: q.code, code_verifier: ck.p_etsy_cv || '' });
      if (!ex.ok || !ex.json.refresh_token) { res.status(400).send('Etsy token error: ' + JSON.stringify(ex.json)); return; }
      await ghUpdate(ETSY_TOKEN_FILE, () => ({ refresh_token: ex.json.refresh_token, updatedAt: new Date().toISOString() }), 'printer etsy token', {});
      res.setHeader('Set-Cookie', [cookie('p_etsy_cv', '', 0), cookie('p_etsy_state', '', 0)]);
      res.writeHead(302, { Location: '/printer-tracker.html?etsy=connected' });
      res.end();
      return;
    }

    // ----- Etsy: start "Connect" (PKCE). Needs tools.aboutwallart.com/api/printer whitelisted in your Etsy app. -----
    if (action === 'etsy-auth') {
      if (!ETSY_KEY) return res.status(500).json({ ok: false, error: 'ETSY_KEYSTRING not set in Vercel' });
      const verifier = b64url(crypto.randomBytes(32));
      const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
      const state = b64url(crypto.randomBytes(16));
      const url = 'https://www.etsy.com/oauth/connect?response_type=code'
        + '&client_id=' + encodeURIComponent(ETSY_KEY)
        + '&redirect_uri=' + encodeURIComponent(ETSY_REDIRECT)
        + '&scope=' + encodeURIComponent(ETSY_SCOPES)
        + '&state=' + state + '&code_challenge=' + challenge + '&code_challenge_method=S256';
      res.setHeader('Set-Cookie', [cookie('p_etsy_cv', verifier, 600), cookie('p_etsy_state', state, 600)]);
      res.writeHead(302, { Location: url });
      res.end();
      return;
    }

    if (action === 'etsy-status') {
      const t = await ghReadObj(ETSY_TOKEN_FILE);
      return res.status(200).json({ ok: true, version: VERSION, connected: !!(t && t.refresh_token) });
    }

    if (action === 'shopify-order') {
      const raw = String(q.order || '').trim().replace(/^#/, '');
      if (!raw) return res.status(400).json({ ok: false, error: 'order_missing' });
      const data = await shopifyGQL(
        `query($q:String!){orders(first:1,query:$q){edges{node{name createdAt displayFulfillmentStatus customer{displayName} lineItems(first:60){edges{node{title quantity sku variantTitle}}}}}}}`,
        { q: `name:#${raw}` }
      );
      const edge = ((data.orders || {}).edges || [])[0];
      if (!edge) return res.status(200).json({ ok: true, version: VERSION, found: false });
      const n = edge.node;
      const lines = ((n.lineItems || {}).edges || []).map(e => ({ title: e.node.title || '', variant: e.node.variantTitle || '', sku: e.node.sku || '', quantity: e.node.quantity }));
      return res.status(200).json({ ok: true, version: VERSION, found: true, order: { name: n.name, date: n.createdAt, customer: (n.customer && n.customer.displayName) || '', fulfillment: n.displayFulfillmentStatus || '', lines } });
    }

    if (action === 'etsy-order') {
      const receipt = String(q.receipt || q.order || '').replace(/[^0-9]/g, '');
      if (!receipt) return res.status(400).json({ ok: false, error: 'receipt_missing' });
      let at;
      try { at = await etsyAccessToken(); }
      catch (e) { return res.status(200).json({ ok: true, version: VERSION, found: false, error: String(e && e.message || e) }); }
      const r = await fetch(`${ETSY_API}/shops/${ETSY_SHOP_ID}/receipts/${receipt}/transactions`, { headers: { 'x-api-key': ETSY_APIKEY, 'Authorization': 'Bearer ' + at } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return res.status(200).json({ ok: true, version: VERSION, found: false, error: 'etsy_' + r.status + '_' + JSON.stringify(j).slice(0, 200) });
      const lines = (j.results || []).map(t => ({
        title: t.title || '',
        variant: (t.variations || []).map(v => (v.formatted_name || v.property_name || '') + ': ' + (v.formatted_value || v.values && v.values.join('/') || '')).join(', '),
        sku: t.sku || '', quantity: t.quantity
      }));
      return res.status(200).json({ ok: true, version: VERSION, found: lines.length > 0, order: { name: '#' + receipt, lines } });
    }

    if (action === 'latest') {
      const arr = await ghReadArr(SNAP_FILE);
      return res.status(200).json({ ok: true, version: VERSION, latest: arr[arr.length - 1] || null, count: arr.length });
    }
    if (action === 'list') {
      const arr = await ghReadArr(SNAP_FILE);
      const limit = Math.max(1, Math.min(2000, parseInt(q.limit || '60', 10) || 60));
      return res.status(200).json({ ok: true, version: VERSION, count: arr.length, snapshots: arr.slice(-limit) });
    }

    if (action === 'snapshot') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      if (body.serial !== EXPECTED_SERIAL) return res.status(403).json({ ok: false, error: 'serial_mismatch' });
      if (!Array.isArray(body.inks) || !body.inks.length) return res.status(400).json({ ok: false, error: 'inks_missing' });
      const ts = (typeof body.ts === 'string' && body.ts) ? body.ts : new Date().toISOString();
      const record = {
        ts, date: londonDate(ts), serial: body.serial,
        inks: body.inks.map(i => ({ name: String(i.name || ''), level: Number(i.level) })),
        maintenanceBox: body.maintenanceBox == null ? null : Number(body.maintenanceBox),
        roll: (body.roll && typeof body.roll === 'object') ? {
          type: String(body.roll.type || ''), widthMm: body.roll.widthMm == null ? null : Number(body.roll.widthMm),
          metersRemaining: body.roll.metersRemaining == null ? null : Number(body.roll.metersRemaining)
        } : null,
        state: String(body.state || '')
      };
      const next = await ghUpdate(SNAP_FILE, arr => { arr = Array.isArray(arr) ? arr : []; arr.push(record); return arr; }, `printer snapshot ${record.date}`, []);
      return res.status(200).json({ ok: true, version: VERSION, saved: true, count: next.length, date: record.date });
    }

    if (action === 'settings') {
      let s = await ghReadObj(SETTINGS_FILE);
      if (!s) { const arr = await ghReadArr(SNAP_FILE); s = defaultSettings(arr[arr.length - 1] || null); }
      return res.status(200).json({ ok: true, version: VERSION, settings: s });
    }
    if (action === 'save-settings') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const s = body.settings || body;
      if (!s || typeof s !== 'object') return res.status(400).json({ ok: false, error: 'settings_missing' });
      await ghUpdate(SETTINGS_FILE, () => s, 'printer settings', {});
      return res.status(200).json({ ok: true, version: VERSION, saved: true });
    }

    if (action === 'orders') {
      const arr = await ghReadArr(ORDERS_FILE);
      return res.status(200).json({ ok: true, version: VERSION, orders: arr });
    }
    if (action === 'save-order') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const o = body.order || body;
      if (!o || typeof o !== 'object') return res.status(400).json({ ok: false, error: 'order_missing' });
      if (!o.id) o.id = uid('o');
      if (!o.date) o.date = londonDate();
      o.lines = Array.isArray(o.lines) ? o.lines : [];
      const next = await ghUpdate(ORDERS_FILE, arr => {
        arr = Array.isArray(arr) ? arr : [];
        const i = arr.findIndex(x => x.id === o.id);
        if (i >= 0) arr[i] = o; else arr.push(o);
        return arr;
      }, `printer order ${o.orderNo || o.id}`, []);
      return res.status(200).json({ ok: true, version: VERSION, saved: true, id: o.id, count: next.length });
    }
    if (action === 'delete-order') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      if (!body.id) return res.status(400).json({ ok: false, error: 'id_missing' });
      await ghUpdate(ORDERS_FILE, arr => (Array.isArray(arr) ? arr : []).filter(x => x.id !== body.id), `printer delete order ${body.id}`, []);
      return res.status(200).json({ ok: true, version: VERSION, deleted: true });
    }

    if (action === 'rolls') {
      const arr = await ghReadArr(ROLLS_FILE);
      return res.status(200).json({ ok: true, version: VERSION, rolls: arr });
    }
    if (action === 'save-roll') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const r = body.roll || body;
      if (!r || typeof r !== 'object') return res.status(400).json({ ok: false, error: 'roll_missing' });
      if (!r.id) r.id = uid('r');
      if (!r.startedDate) r.startedDate = londonDate();
      if (r.finishedDate === undefined) r.finishedDate = null;
      if (r.wasteMeters === undefined) r.wasteMeters = null;
      const next = await ghUpdate(ROLLS_FILE, arr => {
        arr = Array.isArray(arr) ? arr : [];
        const i = arr.findIndex(x => x.id === r.id);
        if (i >= 0) arr[i] = r; else arr.push(r);
        return arr;
      }, `printer roll ${r.id}`, []);
      return res.status(200).json({ ok: true, version: VERSION, saved: true, id: r.id, count: next.length });
    }
    if (action === 'finish-roll') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      if (!body.id) return res.status(400).json({ ok: false, error: 'id_missing' });
      const finished = body.finishedDate || londonDate();
      const orders = await ghReadArr(ORDERS_FILE);
      const next = await ghUpdate(ROLLS_FILE, arr => {
        arr = Array.isArray(arr) ? arr : [];
        const r = arr.find(x => x.id === body.id);
        if (!r) return arr;
        let used = 0;
        for (const o of orders) {
          const d = String(o.date || '');
          if (d < String(r.startedDate || '') || d > finished) continue;
          for (const ln of (o.lines || [])) {
            if (ln.paperId !== r.paperId) continue;
            used += ((Number(ln.hCm) || 0) * (Number(ln.copies) || 0) * Math.max(1, Number(ln.setSize) || 1)) / 100;
          }
        }
        const total = Number(r.totalMeters) || 0;
        r.finishedDate = finished;
        r.usedMeters = Math.round(used * 100) / 100;
        r.wasteMeters = Math.max(0, Math.round((total - used) * 100) / 100);
        return arr;
      }, `printer finish roll ${body.id}`, []);
      const r = next.find(x => x.id === body.id) || null;
      return res.status(200).json({ ok: true, version: VERSION, roll: r });
    }

    if (action === 'monthly' || action === 'monthly-run') {
      const month = action === 'monthly-run' ? prevMonthKey() : (q.month || londonDate().slice(0, 7));
      const [snaps, settings0, orders, rolls] = await Promise.all([
        ghReadArr(SNAP_FILE), ghReadObj(SETTINGS_FILE), ghReadArr(ORDERS_FILE), ghReadArr(ROLLS_FILE)
      ]);
      let settings = settings0;
      if (!settings) { settings = defaultSettings(snaps[snaps.length - 1] || null); }
      const report = computeMonthly(month, snaps, settings, orders, rolls);

      if (action === 'monthly-run') {
        const summary = Object.assign({ ranAt: month, shouldEmail: report.orderCount > 0, generatedAt: new Date().toISOString() }, report);
        await ghUpdate(MONTHLY_FILE, () => summary, `printer monthly ${month}`, {});
        return res.status(200).json({ ok: true, version: VERSION, wrote: true, month, shouldEmail: summary.shouldEmail });
      }
      return res.status(200).json({ ok: true, version: VERSION, report });
    }

    return res.status(200).json({ ok: true, version: VERSION, help: 'see file header for actions' });
  } catch (e) {
    return res.status(500).json({ ok: false, version: VERSION, error: String(e && e.message || e) });
  }
};
