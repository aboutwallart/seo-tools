// printer.js — v1.0 (7 Dec 2026)
// Ink & paper tracker — BACKEND (Piece 1 of the Printer tool).
//
// What this does:
//   The Epson SureColor SC-P7500 sits on Mae's LAN (192.168.0.35). Vercel (the cloud) can NOT reach
//   a LAN address, so the READING is done by a tiny script that runs on Mae's Mac (printer-reader/
//   read-ink.command). That script reads the ink levels + roll paper over the local network (SNMP +
//   the printer's status page) and POSTs the numbers here. This endpoint only PERSISTS them to GitHub
//   (data/printer-ink-snapshots.json). It never talks to the printer and never prints anything.
//
// Endpoints:
//   POST /api/printer?action=snapshot   -> append one reading (body = JSON, see below). Guarded by serial.
//   GET  /api/printer?action=latest     -> the most recent reading.
//   GET  /api/printer?action=list&limit=60 -> the last N readings (default 60).
//   GET  /api/printer?action=version    -> { version } (so the page can check the backend is deployed).
//
// Snapshot body (sent by the Mac reader):
//   { "serial":"X6F2003073",
//     "ts":"2026-12-07T23:00:00Z",
//     "inks":[{"name":"Photo Black Ink Cartridge T44J1/T44Q1","level":84}, ...12...],
//     "maintenanceBox":68,
//     "roll":{"type":"Fine Art Matte","widthMm":609.6,"metersRemaining":7.7},
//     "state":"Available." }
//
// Storage: data/printer-ink-snapshots.json = an array of { ...body, date } where `date` is the
// Europe/London calendar day (so monthly grouping lines up with Mae's day, not UTC). Writes are
// race-safe: read the current file + sha, append, PUT with that sha; on a 409 conflict, re-read and
// retry (so two writes never clobber each other — CLAUDE.md RULE #4.8).

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const REPO = 'aboutwallart/seo-tools';
const SNAP_FILE = 'data/printer-ink-snapshots.json';
const VERSION = '1.0';

// Only this printer's readings are accepted (a light guard so a stray POST can't corrupt the data).
const EXPECTED_SERIAL = 'X6F2003073';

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

// Append one record race-safely: re-read fresh + retry on conflict.
async function appendSnapshot(record) {
  if (!GITHUB_TOKEN) throw new Error('no_github_token');
  for (let attempt = 0; attempt < 5; attempt++) {
    const cur = await ghGet(SNAP_FILE);
    const arr = Array.isArray(cur.json) ? cur.json : [];
    arr.push(record);
    const status = await ghPutRaw(SNAP_FILE, arr, `printer snapshot ${record.date} (${record.ts})`, cur.sha);
    if (status >= 200 && status < 300) return arr.length;
    if (status === 409 || status === 422) { await new Promise(r => setTimeout(r, 300 * (attempt + 1))); continue; }
    throw new Error('github_put_failed_' + status);
  }
  throw new Error('github_put_conflict');
}

function londonDate(iso) {
  // YYYY-MM-DD in Europe/London for the given ISO timestamp.
  const d = iso ? new Date(iso) : new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(d);
  const get = t => parts.find(p => p.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function readBody(req) {
  return new Promise((resolve) => {
    if (req.body && typeof req.body === 'object') return resolve(req.body);
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch (e) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const action = (req.query && req.query.action) || '';

  try {
    if (action === 'version') {
      return res.status(200).json({ ok: true, version: VERSION });
    }

    if (action === 'latest') {
      const cur = await ghGet(SNAP_FILE);
      const arr = Array.isArray(cur.json) ? cur.json : [];
      return res.status(200).json({ ok: true, version: VERSION, latest: arr[arr.length - 1] || null, count: arr.length });
    }

    if (action === 'list') {
      const cur = await ghGet(SNAP_FILE);
      const arr = Array.isArray(cur.json) ? cur.json : [];
      const limit = Math.max(1, Math.min(1000, parseInt((req.query && req.query.limit) || '60', 10) || 60));
      return res.status(200).json({ ok: true, version: VERSION, count: arr.length, snapshots: arr.slice(-limit) });
    }

    if (action === 'snapshot') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);

      if (body.serial !== EXPECTED_SERIAL) {
        return res.status(403).json({ ok: false, error: 'serial_mismatch' });
      }
      if (!Array.isArray(body.inks) || body.inks.length === 0) {
        return res.status(400).json({ ok: false, error: 'inks_missing' });
      }

      const ts = typeof body.ts === 'string' && body.ts ? body.ts : new Date().toISOString();
      const record = {
        ts,
        date: londonDate(ts),
        serial: body.serial,
        inks: body.inks.map(i => ({ name: String(i.name || ''), level: Number(i.level) })),
        maintenanceBox: (body.maintenanceBox == null ? null : Number(body.maintenanceBox)),
        roll: body.roll && typeof body.roll === 'object' ? {
          type: String(body.roll.type || ''),
          widthMm: (body.roll.widthMm == null ? null : Number(body.roll.widthMm)),
          metersRemaining: (body.roll.metersRemaining == null ? null : Number(body.roll.metersRemaining))
        } : null,
        state: String(body.state || '')
      };

      const count = await appendSnapshot(record);
      return res.status(200).json({ ok: true, version: VERSION, saved: true, count, date: record.date });
    }

    return res.status(200).json({
      ok: true, version: VERSION,
      help: 'actions: snapshot (POST), latest (GET), list (GET), version (GET)'
    });
  } catch (e) {
    return res.status(500).json({ ok: false, version: VERSION, error: String(e && e.message || e) });
  }
};
