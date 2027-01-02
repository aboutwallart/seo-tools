// printer.js — v2.57 (2 Jan 2027)
// v2.57: (1) github_put_conflict fix — ghGet now reads with cache-busting (no-cache header + unique param) so GitHub
//   never serves a stale SHA right after a burst of writes (e.g. the 6 postage saves before a customs save), and
//   ghUpdate retries more times with a longer backoff to ride out GitHub's propagation lag. (2) save-vinted action +
//   vintedDate stamp so the close-month "Vinted" box can go green same-day (close-check returns vintedToday).
// v2.56: Close-the-month checklist — "same-day" green + cancel a no-postage order. The three month-end items
//   (Shopify label costs, Royal Mail files, Shopify invoice) now go green ONLY when their data was applied/confirmed
//   ON the day you close the month: close-confirm-upload stores the London date, and close-check turns a row green
//   only when that stored date === today. New `shopinvoice` item. New `waive-postage` action: mark a Shopify order as
//   "no postage needed" (e.g. the label was used for another order of the same customer); it drops out of the
//   "without postage" reminder for good (computeRevenueMonth honours shipWaived). close-check's noPostage now carries
//   each order's id so the page can cancel it with an ✕.
// v2.55: Shopify bill is handled "mes vencido". A Shopify bill belongs to the month BEFORE its bill date (Shopify
//   bills in arrears), so shopify-charges-plan now reads the bill's date, subtracts one month, and applies the
//   duty/plan/apps to THAT month — ignoring the month picked in the UI (so a bill dropped on the wrong month still
//   lands on the right one). It no longer drops rows by date. Duty stays in the "Extras shopify" line. It also
//   reconciles the bill's shipping (count + total) against the shipping already entered in Money in for that month,
//   and flags anything missing or any total mismatch. doc-extract (shopify) now also returns the bill date and a
//   shipping summary {total, count}.
// v2.54: New `doc-extract` action. The page can now drop ANY document (PDF, photo or screenshot) into the
//   Royal Mail manifest, Customs, Shopify-charges and Supplier fields, not just the native .xls/.csv. The page turns
//   the file into text (PDF text, or OCR for a photo) and asks Claude to pull out the fields for that document kind
//   (manifest / customs / shopify) as clean JSON; the page then feeds that into the SAME parser the native file
//   uses, so the plan/match logic is untouched. The native .xls/.csv path is unchanged and stays the most exact.
// v2.53: rm-ingest candidates now carry each order's invoiced £, so the "Postage per order" preview can show a
//   shared-tracking parcel split the SAME way Money in does (by £ paid) — the two order numbers on one tracking,
//   each with its half — instead of the whole parcel value sitting on one order.
// v2.52: Invoice uploads accept photos/screenshots too. New action `ocr-to-text` transcribes an image invoice
//   with Claude vision, so a JPG/PNG/screenshot reads the same as a PDF. Nothing changes in how invoices are
//   parsed afterwards — the transcribed text goes into the exact same path a PDF's text did.
// v2.51: Royal Mail / month-close pack. (#1) Shared-parcel split now uses the REAL Royal Mail value (the one set by
//   postage-apply, stored as shippingRM) as the parcel total, so a stale/estimate value on a sibling order can't
//   inflate it — two orders on one tracking divide the true cost (e.g. £41.98 -> £20.99 each), on open AND closed
//   months. (#2) Manifest accepts several files; dockets the manifest can't place come back with date / country /
//   weight / cost plus the month's orders, so the page can assign each by hand. (#4) Month-close now requires both
//   uploads confirmed (Shopify label costs + Royal Mail files) via close-confirm-upload before it will close.
//   (#3 needed no change: a closed month already serves via computeRevenueMonth — cost frozen, everything else live.)
// v2.50: Cancelled + refunded orders no longer vanish. A Shopify Collective order the supplier couldn't fulfil gets
//   cancelled and fully refunded — the customer's money and the supplier's cost both come back, but Shopify KEEPS the
//   processing fee on the refund, so that fee is a real loss. Such orders now show again with Money in £0 and
//   cost/shipping/duties £0, leaving profit = -fee (the fee read automatically from the payout). A cancelled order
//   that was never charged (no refund) still stays out.
// printer.js — v2.49 (31 Dec 2026)
// v2.49: Etsy fees now include `offsite_ads_fee` (Offsite Ads) + `shipping_transaction` per order.
//   Etsy `sales_tax` (US tax Etsy collects from the buyer and remits) is subtracted from the order's
//   invoiced/revenue so it no longer inflates profit. Both read from the ledger, tied per receipt.
// v2.48: read-only diagnostic — action `etsy-receipt-fees&receipt=NNN&month=YYYY-MM` returns every
//   ledger line that resolves to one order (type, £, ref, parent, counted?) + orphan fee lines that
//   resolve to no receipt. No number changes. Used to explain a per-order fee gap.
// v2.47: read-only diagnostic — etsy-fees-breakdown now also returns `typesSummary`
//   (every ledger_type seen in the month, signed £ total, count, reference_types, and whether
//   it is currently counted). No number changes; used to find ignored types (e.g. Offsite Ads).
// v2.44: AUTO payout fee. Collective / PayPal-less orders carry no fee on the order (fees:[]); we now read the real
//        processing fee from Shopify Payments (balance transactions / payout) and fill it per order — open month and
//        closed month. No more hand-typing the fee (e.g. #1713 loads £7.38 by itself). Needs the two payments scopes.
// v2.43: (diagnostic) payments-check now sorts newest-first (reverse: true) so recent orders like #1713 appear.
// v2.42: (diagnostic, read-only) ?action=payments-check — probes Shopify Payments balance transactions with the app
//        token to confirm read_shopify_payments_accounts works and to show the per-order payout fee (e.g. #1713 £7.38).
//        Changes NO fee/profit logic yet — just a probe.
// v2.41: (#4) Supplier invoice shipping — the supplies-invoice reader now returns shippingTotal (delivery/carriage,
//        VAT-inclusive); the page spreads it across the products by £ value and folds each share into the £/unit.
//        (#5) Refund per order — a hand-typed external refund (Royal Mail/supplier) stored in fields[id].refundManual,
//        ADDS on top of the auto Collective refund; counts in profit live and on closed months; totals include it.
//        (#3) Shared parcel — orders sharing one tracking now count shipping & customs ONCE (the highest value in the
//        group = the real parcel cost) and split it across those orders by £ paid, instead of double-counting.
// v2.40: Paper cost by ROLL — data/printer-roll-log.json tracks each physical roll (per paper MQ/SP/CW). While a roll
//        runs, paper is costed at an estimate rate (price ÷ metres you enter for the first roll, then the previous
//        roll's real rate). When you mark "New roll", the roll just finished is costed REAL = its price ÷ the metres
//        of all prints made on it, and those orders are trued-up — even a closed previous month is re-frozen. This
//        replaces the reading-based waste for any month at/after tracking start; older months keep the old method.
//        New actions: rolls-log / roll-new / roll-undo. PIECE B: a paper invoice (Upload invoices → Supplies) can now
//        target a paper roll (id 'paper:MQ/SP/CW') and update its Roll price in Settings automatically.
// v2.31: Auto-estimate customs & shipping — a registry (data/printer-estimate-registry.json) keyed by country +
//        basket signature (size + set + frame/unframed/canvas; frame colour ignored) records the last RM charge.
//        A new order with no real charge yet shows that last value as an estimate (red on the page, counts in profit);
//        the real RM invoice replaces it and updates the registry with the latest value. New combos stay empty.
// v2.30: Royal Mail customs — each official charge is stored per order in fields[id].customsLines keyed by
//        tracking+amount; Cust = sum of those. So official charges SUM (incl. postdated, separate invoices),
//        a re-uploaded invoice does NOT double, and the official total REPLACES a manual estimate. Match returns
//        officialTotal / thisApplied / hadManual so the page can tag each row new / adds / replaces estimate / saved.
// v2.29: Royal Mail customs per order — rm-customs-match reads the E-Customs_Supp_Debit CSVs (01=sender ref+amount,
//        02=tracking), matches tracking -> order across months, and rm-customs-save writes each order's customs into
//        REVENUE_FILE.fields[id].customs (shows in the Cust column). Customs no longer lumped into Money out.
// v2.28: Supplier refunds — paste the Shopify Collective "supplier refunded order" email (Upload → Supplier
//        refunds); Haiku reads supplier/order/Total and it credits that order's profit in Money in. New actions
//        supplier-refund-read / -save / -list / -delete / -confirm + data/printer-supplier-refunds.json. Also the
//        Monthly report density picker no longer pre-selects Medium (densitySet flag) so blanks show what's still to load.
// v2.27: Monthly per-order now carries a `p7500` flag (true only when a line is printed on the P7500
//        AND its variant size is a roll size — a2 / 20x30 / canvas; a1 SKUs map to 20x30). The page uses
//        it to show the density picker only on those orders.
// v2.26: Close the month reworked — close now FREEZES ONLY the cost (per-order COGS) of the month;
//        everything else (revenue, postage, customs, fees, refunds, Shopify extras, Vinted) stays LIVE and
//        keeps updating a closed month as late data arrives. New: close-check (reminder + density gate),
//        density hard-gate for P7500 orders, Supplies invoice VAT auto-detect, Royal Mail VAT (UK +20%, intl none).
// Ink & paper tracker — BACKEND for the Printer tool (printer-tracker.html).
//
// v2.25: Upload-invoices split into 3 sub-tabs. (1) Shopify charges CSV reader (shopify-charges-plan):
//   duty + plan -> "Extras shopify" row; apps -> their own rows (£0 ignored, new added, changed asked);
//   unknown categories -> asked. (2) Supplier-invoice reader (supplies-read-invoice / supplies-apply-invoice):
//   Haiku reads any supplier PDF, learns a per-item mapping (supplier+code/desc -> a Supplies item + unit
//   conversion) and updates that supply's £/unit. Nothing goes to Money out for supplies.
//
// v2.17: (1) Etsy per-sale fees now AUTO — read from the Etsy payment-account ledger (transaction +
//   processing + regulatory + VAT), tied to each receipt; Money-in Etsy rows stop asking for a hand fee.
//   (2) Etsy listing (renewal) fees pulled for the month -> feeds the new Money-out tab. (3) Collective
//   supplier tag fix: ignore the "holded" status tag so the supplier reads correctly (e.g. Orsina, not "holded").
//   (4) Money-out tab backend: monthly expenses tracker (carry-forward, installments, scheduled change), Vinted,
//   close-month, year view. Data in data/printer-moneyout.json.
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
// GET  ?action=monthly&month=YYYY-MM -> full month report; also freezes a snapshot to data/printer-months/, and
//                                       falls back to that snapshot if a live platform pull fails (never blank)
// GET  ?action=monthly-run        -> (cron, day 1) compute LAST month + write the email summary
// POST ?action=save-density       -> { id, density }  save one order's ink density (light|medium|intense)
// GET  ?action=update-ink&month=YYYY-MM -> manual: turn the month's real P7500 ink £ into a per-print estimate
//                                         (writes each P7500 variant's inkEst; backs supplies up first)
// GET  ?action=shopify-order&order=1234 -> what a Shopify order says (titles, options, qty) — read only
// GET  ?action=etsy-auth           -> start Etsy "Connect" (reuses your Etsy app key; asks transactions_r)
// GET  ?action=etsy-status         -> { connected }
// GET  ?action=etsy-order&receipt=123   -> what an Etsy order (receipt) says — read only
// GET  ?action=revenue-month&month=YYYY-MM -> Money in: per-order income (E), platform fees (F), carrier,
//                                       tracking + per-order cost (H) + month totals. Read only.
//
// Ink per order is an ESTIMATE: the printer never reports ink per job. We measure the real ink
// used in the month (sum of nightly % drops × cartridge price, incl. head-cleaning) and share it
// across the month's prints by  area × copies × density.  Paper per order is exact.
// Writes are race-safe: read + sha, change, PUT, retry on conflict (CLAUDE.md RULE #4.8).

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const REPO = 'aboutwallart/seo-tools';
// v2.45: Marketplace orders (Rackhams etc.) paid outside Shopify — Money in = order total, 15% commission into the FEE
//        column (tag-driven map), NO order hidden ever, and a return shows as a loss row (frame recovered, print/canvas/
//        shipping lost) with the refunded amount. Supplies invoice reader now also offers A4/A3 SHEET papers (per sheet).
// v2.46: Marketplace name on the row (Rackhams pill). Refund rows: PAID / Fee / Cost are hand-editable + persist
//        (invoicedManual / costManual / feeManual). Per-refund "Reviewed" tick (refundChecked); the month won't close
//        while any refund is unreviewed. (Roll-total save fix is page-side; backend roll logic unchanged.)
const VERSION = '2.57';
const OWN_VENDOR = 'about wall art';   // (legacy, unused) vendor is unreliable — retailers tag our prints with their own vendor name
const OWN_COLLECTION = 'gid://shopify/Collection/676983079292';   // "Discountable Products" = our own prints. Collective/dropship are NOT in it. We filter by this, not by vendor.
// Marketplaces that pay us directly (outside Shopify): their commission — charged on the order total — goes in the FEE
// column. Detected by an order tag (compared lower-cased). Add a marketplace here when its orders start coming in.
const MARKETPLACE_FEE = { rackhams: 0.15 };
const EXPECTED_SERIAL = 'X6F2003073';

const SNAP_FILE     = 'data/printer-ink-snapshots.json';
const SETTINGS_FILE = 'data/printer-settings.json';
const ORDERS_FILE   = 'data/printer-orders.json';
const ROLLS_FILE    = 'data/printer-rolls.json';
const MONTHLY_FILE  = 'data/printer-monthly-last.json';
const SUPPLIES_FILE = 'data/printer-supplies.json';
const SUPPLIES_BACKUP_FILE = 'data/printer-supplies.backup-pre-chain.json'; // one-time safety copy before the chained-supplies migration
const DENSITY_FILE  = 'data/printer-densities.json';      // { "<orderId>": "light|medium|intense" } — Mae's per-order ink density
const SUPPLIER_REFUND_FILE = 'data/printer-supplier-refunds.json'; // { refunds:{ "<digitsOrderNo>":{orderNo,supplier,amount,platform,at} }, confirmed:{ "<YYYY-MM>":true } }
const REVENUE_FILE  = 'data/printer-revenue.json';        // Money in: { fields:{ "<orderId>":{shipping,collection,customs,dispatch,soldBy,feeManual} }, manualRows:{ "<YYYY-MM>":[row...] }, costFrozen:{ "<YYYY-MM>":{ closedAt, costs:{ "<orderId>": number } } } }
// costFrozen[month] = the per-order COGS frozen at close. A closed month is still computed fully live; only each
// order's cost is overridden from here, so later price rises never rewrite a closed month's costs.
const MONEYOUT_FILE = 'data/printer-moneyout.json';       // Money out: { months:{ "<YYYY-MM>":{ rows:[...], closedAt } }, vinted:{ "<YYYY-MM>": number } }
const RM_INVOICES_FILE = 'data/printer-rm-invoices.json'; // Royal Mail invoices read from Gmail: { invoices:{ "<invoiceNumber>":{ invoiceNumber, invoiceDate, month, totalDue, dockets, parsed, storedAt } } }
const SUPPLIER_MAP_FILE = 'data/printer-supplier-map.json'; // learned supplier-invoice map: { maps:{ "<supplierKey>::<itemKey>":{ supplyId, unitsPerQty, supplyName, lastSeen } } }
const ESTIMATE_FILE = 'data/printer-estimate-registry.json'; // auto-built from RM invoices: { customs:{ "<sig>":{amount,at} }, shipping:{ "<sig>":{amount,at} } } keyed by country + basket (size+set+frame/unframed/canvas)
const ROLL_LOG_FILE = 'data/printer-roll-log.json'; // paper rolls: { trackingStart:'YYYY-MM-DD', rolls:[ { id, paper:'MQ|SP|CW', startDate, startTs, price, estRate(£/m while running), status:'open|closed', closeDate, closeTs, realRate(£/m), realMetres, seedMetres } ] }
const monthFilePath = mk => `data/printer-months/${mk}.json`; // frozen snapshot of each month (totals + per-order detail)
// inclusive list of YYYY-MM months spanning two dates (used to scan a roll's life across month boundaries)
function monthsBetween(fromDate, toDate) {
  const out = []; const f = String(fromDate || '').slice(0, 7), t = String(toDate || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(f) || !/^\d{4}-\d{2}$/.test(t)) return out;
  let [y, m] = f.split('-').map(Number); const [ty, tm] = t.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) { out.push(String(y).padStart(4, '0') + '-' + String(m).padStart(2, '0')); m++; if (m > 12) { m = 1; y++; } if (out.length > 60) break; }
  return out;
}
// Total roll metres printed on one paper (MQ/SP/CW) between two dates (inclusive) — client + internal orders.
// Used at roll close to turn the roll's price into a real £/metre (price ÷ these metres).
async function rollPrintMetres(paperCode, fromDate, toDate, settings, supplies) {
  const paperByCode = {}; for (const p of (settings.papers || [])) if (p.code) paperByCode[p.code] = p;
  const variantByKey = {}; for (const v of ((supplies && supplies.variants) || [])) variantByKey[v.key] = v;
  const internal = (await ghReadArr(ORDERS_FILE)).filter(o => o && o.internal);
  const months = monthsBetween(fromDate, toDate);
  const seen = {}; let total = 0;
  for (const mk of months) {
    let pulled; try { pulled = await pullMonthOrders(mk, variantByKey); } catch (e) { pulled = { orders: [] }; }
    const all = (pulled.orders || []).concat(internal.filter(o => String(o.date || '').slice(0, 7) === mk));
    for (const o of all) {
      const d = String(o.date || ''); if (d < String(fromDate) || d > String(toDate)) continue;
      if (seen[o.id]) continue; seen[o.id] = 1;
      for (const ln of (o.lines || [])) {
        const v = variantByKey[ln.variantKey]; if (!v) continue;
        let p = null; if (v.canvas) p = paperByCode['CW']; else if (v.paper === 'sheet') p = paperByCode[v.paperCode]; else p = paperByCode[ln.paperCode] || paperByCode['SP'];
        if (!p || p.kind === 'sheet' || (p.code || '') !== paperCode) continue;
        const copies = Math.max(1, Number(ln.copies) || 1); const set = Math.max(1, Number(ln.setSize || ln.set) || 1); const pieces = copies * set;
        let lm; if (ln.f && ln.f.rollMetres != null) lm = Number(ln.f.rollMetres) || 0;
        else { const lpp = (Number(v.rollCmPerPrint) > 0) ? (Number(v.rollCmPerPrint) / 100) : inToM(alongInches(v.wIn, v.hIn, p.widthIn || 24)); lm = lpp * pieces; }
        total += lm;
      }
    }
  }
  return total;
}
// After a roll closes, re-freeze any CLOSED month it touched so the true-up reaches it (even next month).
async function refreezeMonthIfClosed(month) {
  const rev0 = await ghReadObj(REVENUE_FILE) || {};
  if (!(rev0.costFrozen && rev0.costFrozen[month])) return false;   // only closed months
  const snap = await computeRevenueMonth(month);                    // fresh — roll rates (incl. the just-closed real rate) applied
  const costs = {}; for (const r of (snap.rows || [])) if (r && r.id) costs[r.id] = r2(Number(r.cost) || 0);
  const closedAt = rev0.costFrozen[month].closedAt || new Date().toISOString();
  await ghUpdate(REVENUE_FILE, cur => {
    cur = (cur && typeof cur === 'object') ? cur : {}; cur.costFrozen = cur.costFrozen || {};
    cur.costFrozen[month] = { closedAt, costs }; return cur;
  }, `printer refreeze ${month} (roll true-up)`, { fields: {}, manualRows: {}, costFrozen: {} });
  // refresh the Net snapshot (year view) with the new cost
  try {
    let moneyIn = 0; try { moneyIn = await moneyInProfitFor(month); } catch (e) {}
    const mo0 = await ghReadObj(MONEYOUT_FILE) || {};
    const savedRows = (mo0.months && mo0.months[month] && Array.isArray(mo0.months[month].rows)) ? mo0.months[month].rows : moneyoutRowsForMonth(mo0, month).rows;
    let etsyListing = 0; try { const x = await etsyRevenueAndFees(month); etsyListing = Number(x.breakdown.listingFeesGBP) || 0; } catch (e) {}
    const moneyOut = r2(moneyoutSum(savedRows) + etsyListing);
    const vinted = (mo0.vinted && mo0.vinted[month] != null) ? Number(mo0.vinted[month]) : 0;
    const net = r2(moneyIn - moneyOut);
    await ghUpdate(MONEYOUT_FILE, cur => {
      cur = (cur && typeof cur === 'object') ? cur : {}; cur.snapshots = cur.snapshots || {};
      cur.snapshots[month] = Object.assign({}, cur.snapshots[month] || {}, { moneyIn, moneyOut, net, etsyListing: r2(etsyListing), vinted });
      return cur;
    }, `printer refreeze net ${month}`, { months: {}, vinted: {}, snapshots: {} });
  } catch (e) {}
  return true;
}

const inToM = inches => (Number(inches) || 0) * 2.54 / 100;   // inches -> metres
// A2 (and anything that fits) prints sideways, so the shorter side runs along the roll.
// If the longer side fits across the roll width, that side goes across and the shorter
// side is what gets used up the roll; otherwise the longer side runs along.
function alongInches(wIn, hIn, rollWidthIn) {
  const big = Math.max(Number(wIn) || 0, Number(hIn) || 0);
  const small = Math.min(Number(wIn) || 0, Number(hIn) || 0);
  const rw = Number(rollWidthIn) || 24;
  return (big <= rw) ? small : big;
}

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
  // Cache-busting: GitHub's Contents API is served through a CDN and, right after a burst of writes, a plain GET can
  // return a STALE sha for several seconds. A unique query param + no-cache header force a fresh read every time, so a
  // read-modify-write never PUTs with an out-of-date sha (which is what caused github_put_conflict).
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${path}?nocache=${Date.now()}`, {
    headers: { 'Authorization': `token ${GITHUB_TOKEN}`, 'Accept': 'application/vnd.github.v3+json', 'Cache-Control': 'no-cache' }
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
  for (let a = 0; a < 8; a++) {
    const cur = await ghGet(path);
    const base = (cur.json == null) ? def : cur.json;
    const next = mutate(JSON.parse(JSON.stringify(base)));
    const st = await ghPutRaw(path, next, message, cur.sha);
    if (st >= 200 && st < 300) return next;
    // 409/422 = stale sha (GitHub still propagating the last write). Back off longer and re-read a fresh sha.
    if (st === 409 || st === 422) { await sleep(400 * (a + 1)); continue; }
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
    for (const i of latestSnap.inks) inks.push({ name: i.name, label: friendlyInk(i.name), sizeMl: 350, price: 0 });
  }
  // Papers: P7500 rolls (matched by code from the SKU) + Epson 8500 sheets (A4/A3).
  const papers = [
    { id: uid('p'), code: 'MQ', kind: 'roll',  name: 'Ultra Smooth Paper 280gsm 24"',           supplier: '', rollPrice: 0, rollMeters: 0, widthIn: 24 },
    { id: uid('p'), code: 'SP', kind: 'roll',  name: 'Premium Satin Photo Paper 260gsm 24"',    supplier: '', rollPrice: 0, rollMeters: 0, widthIn: 24 },
    { id: uid('p'), code: 'CW', kind: 'roll',  name: 'Production Polyester Canvas 260gsm 24"',   supplier: '', rollPrice: 0, rollMeters: 0, widthIn: 24 },
    { id: uid('p'), code: 'A4', kind: 'sheet', name: 'A4 paper',                                 supplier: '', sheetPrice: 0 },
    { id: uid('p'), code: 'A3', kind: 'sheet', name: 'A3 paper',                                 supplier: '', sheetPrice: 0 }
  ];
  return {
    currency: '£', unit: 'in',
    density: { light: 0.6, medium: 1.0, intense: 1.4 },
    inks, papers
  };
}

// ---------- variants + supply recipes (seeded once; Mae edits names/prices and can add rows) ----------
// printer: 'p7500' (nightly ink estimate) | '8500' (fixed ink per page).
// paper:  'roll' (A2/20x30 — MQ or SP picked per line) | 'sheet' (A4/A3) | 'CW' (canvas, fixed).
// A supply row: { name, supplier, unit:'each'|'m', price, qty, perSet }  — perSet multiplies by set size.
function defaultSupplies() {
  const r = (name, qty, unit, perSet) => ({ name, supplier: '', unit: unit || 'each', price: 0, qty: qty, perSet: !!perSet });
  const variants = [
    { key: 'a4_unframed', label: 'A4 — Unframed', wIn: 8.27, hIn: 11.69, printer: '8500', inkPerPage: 0.10, paper: 'sheet', paperCode: 'A4', printerFee: false, printerFeeAmt: 0, mounts: false, mountPrice: 0,
      rows: [ r('Envelope White',1), r('Book Mailer',1), r('Cello bag',1), r('Sticker',2), r('Tissue paper',1), r('Thank you card',1), r('Postage label',1), r('Fragile',2) ] },
    { key: 'a3_unframed', label: 'A3 — Unframed', wIn: 11.69, hIn: 16.54, printer: '8500', inkPerPage: 0.20, paper: 'sheet', paperCode: 'A3', printerFee: false, printerFeeAmt: 0, mounts: false, mountPrice: 0,
      rows: [ r('Tube A3',1), r('Cello bag A3',1), r('Sticker',4), r('Tissue paper',1), r('Thank you card',1), r('Postage label',1), r('Fragile',2) ] },
    { key: 'a2_unframed', label: 'A2 — Unframed', wIn: 16.54, hIn: 23.39, printer: 'p7500', inkEst: 1.76, rollCmPerPrint: 42, paper: 'roll', printerFee: true, printerFeeAmt: 0, mounts: false, mountPrice: 0,
      rows: [ r('Tube large',1), r('Sticker',2), r('Tissue paper',1), r('Thank you card',1), r('Postage label',1), r('Fragile',2), r('White Tissue paper',2) ] },
    { key: '20x30_unframed', label: '20x30" — Unframed', wIn: 20, hIn: 30, printer: 'p7500', inkEst: 1.76, rollCmPerPrint: 76.2, paper: 'roll', printerFee: true, printerFeeAmt: 0, mounts: false, mountPrice: 0,
      rows: [ r('Tube large',1), r('Sticker',2), r('Tissue paper',1), r('Thank you card',1), r('Postage label',1), r('Fragile',2), r('White Tissue paper',2) ] },
    { key: 'a4_framed', label: 'A4 — Framed', wIn: 8.27, hIn: 11.69, printer: '8500', inkPerPage: 0.10, paper: 'sheet', paperCode: 'A4', printerFee: false, printerFeeAmt: 0, mounts: false, mountPrice: 0,
      rows: [ r('Cardboard Envelope A4',1), r('Wrap mailer A4',1), r('Sticker',2), r('Printed tissue',1), r('Bubbles',1,'m'), r('Kraft tape',3,'m'), r('Translucent tape',3,'m'), r('Thank you card',1), r('Cello bag A4',1), r('Fragile',2), r('Postage label',1) ] },
    { key: 'a3_framed', label: 'A3 — Framed', wIn: 11.69, hIn: 16.54, printer: '8500', inkPerPage: 0.20, paper: 'sheet', paperCode: 'A3', printerFee: false, printerFeeAmt: 0, mounts: false, mountPrice: 0,
      rows: [ r('Cardboard Envelope A3',1), r('Wrap mailer A3',1), r('Sticker',4), r('Printed tissue',1), r('Bubbles',1.5,'m'), r('Kraft tape',4,'m'), r('Translucent tape',4,'m'), r('Thank you card',1), r('Cello bag A3',1), r('Fragile',2), r('Postage label',1) ] },
    { key: 'a2_framed', label: 'A2 — Framed', wIn: 16.54, hIn: 23.39, printer: 'p7500', inkEst: 1.76, rollCmPerPrint: 42, paper: 'roll', printerFee: true, printerFeeAmt: 0, mounts: true, mountPrice: 0,
      rows: [ r('A2 Box',1), r('Sticker',1), r('Printed tissue',1), r('White Tissue',2), r('Bubbles',3,'m'), r('Kraft tape',8,'m'), r('Translucent tape',9,'m'), r('Thank you card',1), r('Fragile Big',4), r('Postage label',1) ] },
    { key: '20x30_framed', label: '20x30" — Framed', wIn: 20, hIn: 30, printer: 'p7500', inkEst: 1.76, rollCmPerPrint: 76.2, paper: 'roll', printerFee: true, printerFeeAmt: 0, mounts: true, mountPrice: 0,
      rows: [ r('A1 Box',1), r('Sticker',1), r('Printed tissue',1), r('White Tissue',2), r('Bubbles',6,'m'), r('Kraft tape',12,'m'), r('Translucent tape',12,'m'), r('Thank you card',1), r('Fragile Big',4), r('Postage label',1) ] },
    { key: 'canvas_12x16', label: 'Canvas 12x16"', wIn: 12, hIn: 16, printer: 'p7500', inkEst: 0, rollCmPerPrint: 30.48, paper: 'CW', canvas: true, printerFee: true, printerFeeAmt: 0, mounts: false, mountPrice: 0,
      rows: [ r('12" bars',2,'each',true), r('16" bars',2,'each',true), r('Hangers set',1,'each',true), r('Bubbles',1.5,'m'), r('A3 Wrap mailer',1), r('Sticker',2), r('Printed tissue',1), r('White tissue',1), r('Kraft tape',4,'m'), r('Translucent tape',4,'m'), r('Thank you card',1), r('Fragile',2), r('Postage label',1) ] },
    { key: 'canvas_a2', label: 'Canvas A2 (16x22")', wIn: 16, hIn: 22, printer: 'p7500', inkEst: 1.76, rollCmPerPrint: 70, paper: 'CW', canvas: true, printerFee: true, printerFeeAmt: 0, mounts: false, mountPrice: 0,
      rows: [ r('16" bars',2,'each',true), r('22" bars',2,'each',true), r('Hangers set',2,'each',true), r('Bubbles',3,'m'), r('A2 Box',1), r('Sticker',2), r('Printed tissue',1), r('White tissue',2), r('Kraft tape',8,'m'), r('Translucent tape',9,'m'), r('Thank you card',1), r('Fragile Big',4), r('Postage label',1) ] },
    { key: 'canvas_20x30', label: 'Canvas 20x30"', wIn: 20, hIn: 30, printer: 'p7500', inkEst: 1.76, rollCmPerPrint: 87.2, paper: 'CW', canvas: true, printerFee: true, printerFeeAmt: 0, mounts: false, mountPrice: 0,
      rows: [ r('20" bars',2,'each',true), r('30" bars',2,'each',true), r('Hangers set',2,'each',true), r('Bubbles',6,'m'), r('A3 Box',1), r('Sticker',2), r('Printed tissue',1), r('White tissue',2), r('Kraft tape',12,'m'), r('Translucent tape',12,'m'), r('Thank you card',1), r('Fragile Big',4), r('Postage label',1) ] }
  ];
  return migrateSupplies({ variants });
}

// ---------- chained supplies: one central catalog, variants reference it by id ----------
// New shape: { schema:2, catalog:[{id,name,supplier,unit,price}], variants:[{...,rows:[{supplyId,qty,perSet}]}] }
// Old shape: variants[].rows:[{name,supplier,unit,price,qty,perSet}] (price baked into every row).
// migrateSupplies() turns old -> new: it groups rows by name into ONE catalog entry so a price is edited once.
// It is idempotent (returns new-shape data unchanged) and applies Mae's approved corrections
// (A4 Cello bag -> £0.092; Kraft Tape unit -> m; White Tissue / White tissue / White Tissue paper -> one entry).
function canonSupplyName(raw) {
  const n = String(raw || '').trim();
  if (/^white tissue( paper)?$/i.test(n)) return 'White Tissue';
  if (/^kraft tape$/i.test(n)) return 'Kraft Tape';
  return n;
}
function migrateSupplies(sup) {
  if (!sup || typeof sup !== 'object') return { schema: 2, catalog: [], variants: [] };
  if (sup.schema === 2 && Array.isArray(sup.catalog)) return sup; // already migrated
  const variants = Array.isArray(sup.variants) ? sup.variants : [];
  const catalog = []; const byKey = {};
  function getEntry(rawName, rawUnit, rawPrice, rawSupplier) {
    const name = canonSupplyName(rawName);
    const key = name.toLowerCase();
    let e = byKey[key];
    if (!e) { e = { id: 's' + (catalog.length + 1), name, supplier: '', unit: (rawUnit || 'each'), price: 0 }; catalog.push(e); byKey[key] = e; }
    if (rawSupplier && !e.supplier) e.supplier = rawSupplier;
    if (name === 'Kraft Tape') e.unit = 'm';                 // approved unit fix
    let pr = Number(rawPrice) || 0;
    if (name === 'A4 Cello bag') { e.price = 0.092; }        // approved price fix (overrides any row value)
    else if (pr > 0 && (!e.price || e.price === 0)) e.price = pr;  // first non-zero price wins (rows in a group agree)
    return e;
  }
  const outVariants = variants.map(v => {
    const rows = (Array.isArray(v.rows) ? v.rows : []).map(r => {
      const e = getEntry(r.name, r.unit, r.price, r.supplier);
      return { supplyId: e.id, qty: Number(r.qty) || 0, perSet: !!r.perSet };
    });
    const nv = Object.assign({}, v); nv.rows = rows; return nv;
  });
  return { schema: 2, catalog, variants: outVariants };
}

// ---------- auto-pull: map a Shopify/Etsy order line to a variant ----------
// Rules (from Mae): Shopify SKUs carry MQ/SP/CW (A4/A3 are sheet on the 8500, no code → SP family, still mapped).
// Etsy never prints MQ. Canvas is identified by the word "canvas" in the title/variant (Shopify also by CW in the SKU).
function mapOrderLine(l, platform) {
  const title = String(l.title || ''), variant = String(l.variant || ''), sku = String(l.sku || '');
  const tv = (title + ' ' + variant).toLowerCase();
  const txt = (title + ' ' + variant + ' ' + sku).toLowerCase();
  const SKU = sku.toUpperCase();
  const isMount = /\bmount(s)?\b/.test(txt);
  // Size & frame come from the VARIANT NAME (tv = title + variant), never the SKU — Mae's SKUs abbreviate
  // (e.g. "A1" means 20x30), so reading the SKU mis-sizes. The variant name says the true size ("20 x 30 in").
  let size = '';
  if (/12\s*[x×]\s*16/.test(tv)) size = '12x16';
  else if (/20\s*[x×]\s*30/.test(tv)) size = '20x30';
  else if (/16\s*[x×]\s*22/.test(tv)) size = 'a2';   // Canvas A2 is sold as "16 x 22 inches" (no "A2" in the variant name)
  else if (/\ba2\b/.test(tv)) size = 'a2';
  else if (/\ba3\b/.test(tv)) size = 'a3';
  else if (/\ba4\b/.test(tv)) size = 'a4';
  const framed = /frame/.test(tv) && !/unframe/.test(tv);
  // Set size: the product tag "Set of N" (1/2/3) is the single source of truth for Shopify. Titles vary
  // ("3 Wall Art Set", "Set of 3", …) so the title is NOT used for Shopify — if a Shopify product has no
  // Set tag, setFromTag stays false and the page lets the user type the units by hand (never a wrong guess).
  // Etsy products have no Shopify tag, so for Etsy we still read the title.
  let set = 1, tagHit = false;
  const tags = (l.tags || []).map(t => String(t));
  for (const tg of tags) { const mt = tg.match(/^\s*set of (\d+)\s*$/i); if (mt) { set = parseInt(mt[1]) || 1; tagHit = true; break; } }
  if (!tagHit && platform === 'etsy') { const ms = txt.match(/set of (\d+)/); if (ms) set = parseInt(ms[1]) || 1; }
  const isCanvas = /canvas/.test(tv) || (platform === 'shopify' && /\bCW\b|CW\d|-CW/.test(SKU));
  let code = 'SP';
  if (isCanvas) code = 'CW';
  // paper: Museum Quality (MQ) read from the variant name ("Matte Museum Quality…"), SKU MQ kept as a backup. Etsy is always SP.
  else if (platform === 'shopify' && (/museum/.test(tv) || /\bMQ\b|MQ\d|MQUN|-MQ/.test(SKU))) code = 'MQ';
  let key = '';
  if (isCanvas) key = size === '12x16' ? 'canvas_12x16' : size === '20x30' ? 'canvas_20x30' : size === 'a2' ? 'canvas_a2' : '';
  else if (size === 'a4') key = 'a4_' + (framed ? 'framed' : 'unframed');
  else if (size === 'a3') key = 'a3_' + (framed ? 'framed' : 'unframed');
  else if (size === 'a2') key = 'a2_' + (framed ? 'framed' : 'unframed');
  else if (size === '20x30') key = '20x30_' + (framed ? 'framed' : 'unframed');
  return { key, code, set, setFromTag: tagHit, copies: Math.max(1, Number(l.quantity) || 1), isMount };
}

function buildPulledOrder(o, platform, variantByKey, notes) {
  const lines = []; let mountQty = 0;
  for (const l of (o.lines || [])) {
    // Shopify: only our own prints. They live in the "Discountable Products" collection; Collective/dropship don't.
    // Vendor is NOT used (retailers tag our prints with their own vendor name). inCollection null/unknown -> keep,
    // so a real product is never lost; it still shows as "couldn't map" if the size can't be read.
    if (platform === 'shopify' && l.inCollection === false) continue;
    const mp = mapOrderLine(l, platform);
    if (mp.isMount) { mountQty += mp.copies; continue; }
    if (mp.key && variantByKey[mp.key]) {
      lines.push({ variantKey: mp.key, paperCode: mp.code, setSize: mp.set, copies: mp.copies, density: 'medium', mounts: 0, sku: l.sku || '', variant: l.variant || '' });
    } else {
      const d = [(l.title || '').slice(0, 44), l.variant || '', l.sku ? ('[' + l.sku + ']') : ''].filter(Boolean).join(' / ');
      notes.push(`${platform} ${o.name}: couldn't map "${d}" (×${Math.max(1, Number(l.quantity) || 1)}).`);
    }
  }
  if (mountQty > 0) {   // mounts come as a separate Shopify item — attach to the framed A2/20x30 line
    const fr = lines.find(x => x.variantKey === 'a2_framed' || x.variantKey === '20x30_framed');
    if (fr) fr.mounts = mountQty; else notes.push(`${platform} ${o.name}: ${mountQty} mount(s) found but no framed A2/20x30 to attach them to.`);
  }
  if (!lines.length && mountQty === 0) return null;   // nothing of ours in this order (all Collective/dropship) -> skip it entirely
  return { id: platform + '_' + o.name, orderNo: o.name, platform, date: String(o.createdAt || '').slice(0, 10), internal: false, customer: o.customer || '', country: o.country || '', lines };
}

async function pullShopifyMonth(monthKey, notes) {
  const [y, m] = monthKey.split('-').map(Number);
  const start = `${monthKey}-01`;
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const qstr = `created_at:>=${start} created_at:<=${end} AND NOT status:cancelled`;
  // RICH asks for customer name + country (needs read_customers scope). If the token lacks it,
  // Shopify denies the whole query, so we fall back to LEAN (orders + costs still pull).
  const RICH = `query($q:String!,$after:String){orders(first:100,query:$q,after:$after){pageInfo{hasNextPage endCursor} edges{node{name createdAt customer{displayName} shippingAddress{countryCodeV2} lineItems(first:60){edges{node{title quantity sku variantTitle vendor product{inCollection(id:"${OWN_COLLECTION}") tags}}}}}}}}`;
  const LEAN = `query($q:String!,$after:String){orders(first:100,query:$q,after:$after){pageInfo{hasNextPage endCursor} edges{node{name createdAt lineItems(first:60){edges{node{title quantity sku variantTitle vendor product{inCollection(id:"${OWN_COLLECTION}") tags}}}}}}}}`;
  let useQuery = RICH, warned = false;
  const out = []; let cursor = null, pages = 0;
  do {
    let data;
    try {
      data = await shopifyGQL(useQuery, { q: qstr, after: cursor });
    } catch (e) {
      const msg = (e && e.message) || '';
      if (useQuery === RICH && /ACCESS_DENIED|read_customers/.test(msg)) {
        useQuery = LEAN;
        if (notes && !warned) { notes.push('Shopify name/country skipped — your Shopify token needs the read_customers scope. Orders and costs still pulled.'); warned = true; }
        data = await shopifyGQL(useQuery, { q: qstr, after: cursor });   // retry this same page with the lean query
      } else {
        throw e;
      }
    }
    const conn = data.orders || {}; const edges = conn.edges || [];
    for (const e of edges) {
      const n = e.node;
      out.push({ name: n.name, createdAt: n.createdAt, customer: (n.customer && n.customer.displayName) || '', country: (n.shippingAddress && n.shippingAddress.countryCodeV2) || '', lines: ((n.lineItems || {}).edges || []).map(x => ({ title: x.node.title || '', variant: x.node.variantTitle || '', sku: x.node.sku || '', quantity: x.node.quantity, vendor: x.node.vendor || '', inCollection: x.node.product ? !!x.node.product.inCollection : null, tags: (x.node.product && x.node.product.tags) || [] })) });
    }
    cursor = (conn.pageInfo && conn.pageInfo.hasNextPage) ? conn.pageInfo.endCursor : null; pages++;
  } while (cursor && pages < 60);
  return out;
}

async function pullEtsyMonth(monthKey) {
  const at = await etsyAccessToken();
  const [y, m] = monthKey.split('-').map(Number);
  const min = Math.floor(Date.UTC(y, m - 1, 1) / 1000);
  const max = Math.floor(Date.UTC(y, m, 1) / 1000) - 1;
  const out = []; let offset = 0;
  for (let i = 0; i < 25; i++) {
    const url = `${ETSY_API}/shops/${ETSY_SHOP_ID}/receipts?min_created=${min}&max_created=${max}&limit=100&offset=${offset}`;
    const r = await fetch(url, { headers: { 'x-api-key': ETSY_APIKEY, 'Authorization': 'Bearer ' + at } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('etsy_' + r.status + '_' + JSON.stringify(j).slice(0, 120));
    const results = j.results || [];
    for (const rc of results) {
      const ts = rc.created_timestamp || rc.create_timestamp || min;
      const lines = (rc.transactions || []).map(t => ({
        title: t.title || '',
        variant: (t.variations || []).map(v => (v.formatted_name || v.property_name || '') + ': ' + (v.formatted_value || (v.values && v.values.join('/')) || '')).join(', '),
        sku: t.sku || '', quantity: t.quantity
      }));
      out.push({ name: '#' + rc.receipt_id, createdAt: new Date(ts * 1000).toISOString(), customer: rc.name || '', country: rc.country_iso || '', lines });
    }
    if (results.length < 100) break; offset += 100;
  }
  return out;
}

async function pullMonthOrders(monthKey, variantByKey) {
  const notes = []; const orders = [];
  let shopOk = false, etsyOk = false;
  try { const shop = await pullShopifyMonth(monthKey, notes); for (const o of shop) { const po = buildPulledOrder(o, 'shopify', variantByKey, notes); if (po) orders.push(po); } shopOk = true; }
  catch (e) { notes.push('Shopify pull failed: ' + (e && e.message || e)); }
  try { const etsy = await pullEtsyMonth(monthKey); for (const o of etsy) { const po = buildPulledOrder(o, 'etsy', variantByKey, notes); if (po) orders.push(po); } etsyOk = true; }
  catch (e) { notes.push('Etsy pull: ' + (e && e.message || e)); }
  return { orders, notes, shopOk, etsyOk };
}

// ---------- month report ----------
const r2 = x => Math.round((Number(x) || 0) * 100) / 100;
function computeMonthly(monthKey, snaps, settings, orders, rolls, supplies, rollLog) {
  const cur = settings.currency || '£';
  const densityOf = d => { const map = settings.density || {}; return (d && map[d] != null) ? Number(map[d]) : 1; };
  const paperByCode = {}; const paperById = {};
  for (const p of (settings.papers || [])) { if (p.code) paperByCode[p.code] = p; paperById[p.id] = p; }
  supplies = migrateSupplies(supplies);   // works whether the saved file is old-shape or already chained
  const catalogById = {}; for (const c of (supplies.catalog || [])) catalogById[c.id] = c;
  const variantByKey = {};
  for (const v of ((supplies && supplies.variants) || [])) variantByKey[v.key] = v;
  const pricePerMeter = p => (p && p.rollPrice > 0 && p.rollMeters > 0) ? (p.rollPrice / p.rollMeters) : 0;
  const rollPpms = (settings.papers || []).filter(p => p.kind === 'roll' && pricePerMeter(p) > 0).map(pricePerMeter);
  const avgRollPpm = rollPpms.length ? rollPpms.reduce((a, b) => a + b, 0) / rollPpms.length : 0;
  const inkPriceByName = {};
  for (const i of (settings.inks || [])) inkPriceByName[i.name] = Number(i.price) || 0;

  // ---- paper roll tracking: each roll's £/metre = its price ÷ its own prints (est while running, real once closed) ----
  const _rl = (rollLog && Array.isArray(rollLog.rolls)) ? rollLog.rolls : [];
  const trackingStart = (rollLog && rollLog.trackingStart) ? String(rollLog.trackingStart) : null;
  const trackingActive = !!(trackingStart && monthKey >= trackingStart.slice(0, 7));   // from tracking start, roll rate replaces the reading-based waste
  const rollsByPaper = {};
  for (const rr of _rl) { if (!rr || !rr.paper) continue; (rollsByPaper[rr.paper] = rollsByPaper[rr.paper] || []).push(rr); }
  for (const k in rollsByPaper) rollsByPaper[k].sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)));
  function rollRateFor(code, dateStr) {
    const arr = rollsByPaper[code]; if (!arr || !arr.length) return null;
    let found = null;
    for (const r of arr) { if (String(dateStr || '') >= String(r.startDate || '')) found = r; else break; }
    if (!found) return null;
    if (found.status === 'closed' && found.closeDate && String(dateStr) > String(found.closeDate)) return null;   // after last roll closed, no active roll
    const rate = (found.status === 'closed') ? Number(found.realRate) : Number(found.estRate);
    return (rate > 0) ? rate : null;
  }

  // ---- window of readings: the month, plus the night before so day 1 counts ----
  const sorted = snaps.slice().sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  const inMonthIdx = sorted.map((s, i) => ({ s, i })).filter(x => String(x.s.date || '').slice(0, 7) === monthKey).map(x => x.i);
  let series = [];
  if (inMonthIdx.length) {
    const first = inMonthIdx[0];
    series = sorted.slice(first > 0 ? first - 1 : first, inMonthIdx[inMonthIdx.length - 1] + 1);
  }

  // ---- P7500 ink used this month (sum of nightly % drops × cartridge price) ----
  const dropPctByName = {};
  for (let k = 1; k < series.length; k++) {
    const pm = {}; for (const it of (series[k - 1].inks || [])) pm[it.name] = Number(it.level);
    for (const it of (series[k].inks || [])) {
      const was = pm[it.name]; const now = Number(it.level);
      if (was == null || isNaN(was) || isNaN(now)) continue;
      const drop = was - now;
      if (drop > 0) dropPctByName[it.name] = (dropPctByName[it.name] || 0) + drop;
    }
  }
  const inkByColor = []; let monthInkCost = 0;
  const names = new Set([...Object.keys(dropPctByName), ...Object.keys(inkPriceByName)]);
  for (const nm of names) {
    const pct = dropPctByName[nm] || 0, price = inkPriceByName[nm] || 0, cost = (pct / 100) * price;
    if (pct > 0 || price > 0) inkByColor.push({ name: friendlyInk(nm), dropPct: Math.round(pct * 10) / 10, cost: r2(cost) });
    monthInkCost += cost;
  }
  inkByColor.sort((a, b) => b.cost - a.cost);

  // ---- real P7500 paper used this month (sum of nightly metres-remaining drops) ----
  let realMetres = 0;
  for (let k = 1; k < series.length; k++) {
    const a = series[k - 1].roll && series[k - 1].roll.metersRemaining;
    const b = series[k].roll && series[k].roll.metersRemaining;
    if (a == null || b == null || isNaN(a) || isNaN(b)) continue;
    const drop = Number(a) - Number(b);     // a reload makes this negative -> ignored
    if (drop > 0) realMetres += drop;
  }

  // ---- orders this month ----
  const monthOrders = (orders || []).filter(o => String(o.date || '').slice(0, 7) === monthKey);
  const notes = [];
  let calcRollMetres = 0;         // P7500 roll metres the orders account for (client + internal)
  let clientRollMetres = 0;       // P7500 roll metres on client orders (waste apportioning)
  const perOrder = [];

  for (const o of monthOrders) {
    let inkEstCost = 0, paper = 0, inkFixed = 0, supCost = 0, fee = 0, mount = 0, rollMetres = 0;
    let hasP7500 = false;   // density only applies when a line is P7500 AND a roll size (a2 / 20x30 / canvas)
    for (const ln of (o.lines || [])) {
      const v = variantByKey[ln.variantKey];
      // density gate: printer = P7500 AND the variant's size is a roll size (a1 SKUs map to 20x30)
      if (v && v.printer === 'p7500' && /^(a2_|20x30_|canvas_)/.test(String(v.key || ''))) hasP7500 = true;
      const frozen = (ln.f && typeof ln.f === 'object') ? ln.f : null;   // frozen line: prices captured on the order's day
      if (!v && !frozen) { notes.push(`Order ${o.orderNo || o.id}: unknown variant "${ln.variantKey || ''}".`); continue; }
      const copies = Math.max(1, Number(ln.copies) || 1);
      const set = Math.max(1, Number(ln.setSize || ln.set) || 1);
      const pieces = copies * set;
      // paper target for this line (MQ/SP/CW roll, or A4/A3 sheet)
      let p = null;
      if (v) {
        if (v.canvas) p = paperByCode['CW'];
        else if (v.paper === 'sheet') p = paperByCode[v.paperCode];
        else p = paperByCode[ln.paperCode] || paperByCode['SP'];
      }
      // roll metres this line uses (geometry; a frozen line carries its own)
      let lineRollM = 0, isRollPaper = false, paperCodeLine = '';
      if (p && p.kind !== 'sheet') {
        isRollPaper = true; paperCodeLine = p.code || '';
        if (frozen && frozen.rollMetres != null) lineRollM = Number(frozen.rollMetres) || 0;
        else if (v) { const lenPerPrint = (Number(v.rollCmPerPrint) > 0) ? (Number(v.rollCmPerPrint) / 100) : inToM(alongInches(v.wIn, v.hIn, p.widthIn || 24)); lineRollM = lenPerPrint * pieces; }
      }
      // paper cost: roll rate (est/real) wins when tracking is on; else the frozen value; else nominal
      const rr = (trackingActive && isRollPaper && paperCodeLine) ? rollRateFor(paperCodeLine, o.date) : null;
      if (rr != null) {
        paper += lineRollM * rr;
      } else if (frozen) {
        paper += Number(frozen.paper) || 0;
      } else if (p && p.kind === 'sheet') {
        paper += (Number(p.sheetPrice) || 0) * pieces;
        if (!p.sheetPrice) notes.push(`"${p.name}" has no price — counted as £0.`);
      } else if (p) {
        paper += lineRollM * pricePerMeter(p);
        if (pricePerMeter(p) === 0) notes.push(`"${p.name}" has no roll price/metres — paper counted as £0.`);
      } else if (!frozen) {
        notes.push(`Order ${o.orderNo || o.id}: no paper for "${(v && v.label) || ln.variantKey}".`);
      }
      rollMetres += lineRollM;
      // ink / supplies / fee / mount — frozen uses the captured values; otherwise compute them live
      if (frozen) {
        inkFixed += Number(frozen.inkFixed) || 0;
        supCost += Number(frozen.supplies) || 0;
        fee += Number(frozen.printerFee) || 0;
        mount += Number(frozen.mounts) || 0;
        inkEstCost += Number(frozen.inkEst) || 0;
      } else {
        // ink — 8500 fixed per page; P7500 = per-print estimate (real comes from the printer at month close)
        if (v.printer === '8500') inkFixed += (Number(v.inkPerPage) || 0) * pieces;
        else inkEstCost += (Number(v.inkEst) || 0) * pieces;
        // supplies (price comes from the central catalog; old rows carried their own price)
        for (const row of (v.rows || [])) {
          const eff = (row.perSet ? row.qty * pieces : row.qty * copies);
          const price = row.supplyId ? ((catalogById[row.supplyId] || {}).price || 0) : (Number(row.price) || 0);
          supCost += eff * (Number(price) || 0);
        }
        // printer fee (only P7500 variants) and mounts (A2/20x30 framed, from the order)
        if (v.printerFee) fee += (Number(v.printerFeeAmt) || 0) * pieces;
        if (v.mounts) mount += (Number(ln.mounts) || 0) * (Number(v.mountPrice) || 0);
      }
    }
    calcRollMetres += rollMetres;
    if (!o.internal) clientRollMetres += rollMetres;
    perOrder.push({
      id: o.id, orderNo: o.orderNo || '', platform: o.platform || 'manual', internal: !!o.internal,
      date: o.date || '',
      customer: o.customer || '', country: o.country || '',
      density: o.density || ((o.lines && o.lines[0] && o.lines[0].density) || 'medium'),
      skus: (o.lines || []).map(ln => ln.sku).filter(Boolean),
      items: (o.lines || []).map(ln => ({ sku: ln.sku || '', variant: ln.variant || '' })),
      p7500: hasP7500,
      densitySet: !!o._densSet,
      rollMetres,
      paper: r2(paper), inkEst: r2(inkEstCost), inkFixed: r2(inkFixed), supplies: r2(supCost), printerFee: r2(fee), mounts: r2(mount)
    });
  }

  // ---- auto roll waste = real metres (printer) − metres the orders used. OFF once roll tracking is on:
  //      the short roll / unusable tail is already baked into each roll's real £/metre, so counting it again doubles. ----
  const wasteMetres = trackingActive ? 0 : Math.max(0, realMetres - calcRollMetres);
  const wasteCost = trackingActive ? 0 : wasteMetres * avgRollPpm;

  // ---- apportion P7500 ink (by weight) and waste (by roll metres, client orders) ----
  let bPaper = 0, bInkEst = 0, bInkFixed = 0, bSup = 0, bFee = 0, bMount = 0, bWaste = 0;
  for (const po of perOrder) {
    po.waste = (!trackingActive && !po.internal && clientRollMetres > 0 && wasteCost > 0) ? r2(wasteCost * (po.rollMetres / clientRollMetres)) : 0;
    po.total = r2(po.paper + po.inkFixed + po.inkEst + po.supplies + po.printerFee + po.mounts + po.waste);
    if (!po.internal) { bPaper += po.paper; bInkEst += po.inkEst; bInkFixed += po.inkFixed; bSup += po.supplies; bFee += po.printerFee; bMount += po.mounts; bWaste += po.waste; }
    delete po.rollMetres;
  }

  return {
    month: monthKey, currency: cur,
    totals: {
      paper: r2(bPaper),
      inkEst: r2(bInkEst),           // P7500 estimated ink (client share)
      inkFixed: r2(bInkFixed),       // Epson 8500 fixed ink per page (client)
      supplies: r2(bSup),
      printerFee: r2(bFee),
      mounts: r2(bMount),
      waste: r2(bWaste),
      total: r2(bPaper + bInkEst + bInkFixed + bSup + bFee + bMount + bWaste),
      inkConsumed: r2(monthInkCost), // all P7500 ink spent (incl. internal + cleaning)
      realMetres: r2(realMetres), calcMetres: r2(calcRollMetres), wasteMetres: r2(wasteMetres)
    },
    orderCount: monthOrders.length,
    clientCount: monthOrders.filter(o => !o.internal).length,
    inkByColor,
    orders: perOrder,
    notes: Array.from(new Set(notes))
  };
}

// ---------- Revenue (Money in): per-order income, platform fees, carrier, tracking ----------
// Sum a Shopify order's platform fees INCL. tax (matches Mae's Excel column F). Only SUCCESS transactions
// carry fees; PayPal/manual gateways report none (fees:[]) -> F stays 0 (then entered by hand).
// International orders charge in the customer's currency (e.g. USD), so the fees come in that currency. We
// convert each to the shop currency using THAT transaction's own FX rate (shopMoney / presentmentMoney of the
// transaction amount) — the exact rate Shopify applied to that order, not a guessed/today rate.
function sumShopifyFees(transactions, shopCur) {
  let fee = 0; let foreign = false;
  for (const t of (transactions || [])) {
    if (t.status && t.status !== 'SUCCESS') continue;
    const sm = (t.amountSet && t.amountSet.shopMoney) || null;
    const pm = (t.amountSet && t.amountSet.presentmentMoney) || null;
    let rate = 1;
    if (pm && sm && Number(pm.amount) > 0 && pm.currencyCode && shopCur && pm.currencyCode !== shopCur) {
      rate = Number(sm.amount) / Number(pm.amount);   // e.g. 116.23 GBP / 150.96 USD = 0.77
    }
    for (const f of (t.fees || [])) {
      const amt = Number(f.amount && f.amount.amount) || 0;
      const tax = Number(f.taxAmount && f.taxAmount.amount) || 0;
      const fcur = (f.amount && f.amount.currencyCode) || '';
      const useRate = (fcur && shopCur && fcur !== shopCur) ? rate : 1;  // fee already in £ -> no conversion
      if (useRate !== 1) foreign = true;
      fee += (amt + tax) * useRate;
    }
  }
  return { fee: r2(fee), foreign };
}
// First carrier + tracking number found across an order's fulfillments.
function firstTracking(fulfillments) {
  for (const f of (fulfillments || [])) {
    for (const ti of (f.trackingInfo || [])) {
      if (ti && (ti.company || ti.number)) return { carrier: ti.company || '', tracking: ti.number || '' };
    }
  }
  return { carrier: '', tracking: '' };
}
// Total physical pieces in an order (a "set of 3" line = 3 pieces). Own prints map to a variant (copies×set);
// anything else (Collective/dropship, unmappable) counts its quantity.
function revenueUnits(lines, platform) {
  let u = 0, needsManual = false;
  for (const l of (lines || [])) {
    const mp = mapOrderLine(l, platform);
    if (mp.isMount) continue;
    if (mp.key) {
      // Shopify own print with no "Set of N" tag -> we can't know the set size. Don't guess: flag it so the
      // page shows an editable Units cell for a hand entry. (Etsy has no tags, so it's never flagged here.)
      if (platform === 'shopify' && !mp.setFromTag) needsManual = true;
      u += mp.copies * Math.max(1, mp.set || 1);
    } else u += Math.max(1, Number(l.quantity) || 1);
  }
  return { units: u, needsManual };
}
function revenueVariantText(lines) {
  return (lines || [])
    .filter(l => !/\bmount(s)?\b/i.test((l.title || '') + ' ' + (l.variant || '')))
    .map(l => (l.variant || l.title || '').trim()).filter(Boolean).join(' · ');
}
// Short SKU-style code for a line, e.g. "A3FO SP" (A3 Frame Oak, Satin). From the SKU tail first (reliable);
// otherwise derived from the variant title; empty if neither works (page then falls back to the full text).
function variantCodeFromLine(l) {
  const s = String((l && l.sku) || '');
  let m = s.match(/A\s?([1-4])\s?(F[OBW]|UN|WH)\s*(SP|MQ)?/i);
  if (m) return 'A' + m[1] + m[2].toUpperCase() + (m[3] ? ' ' + m[3].toUpperCase() : '');
  const t = String((l && (l.variant || l.title)) || '');
  let size = ''; const ms = t.match(/\bA([1-4])\b/i);
  if (ms) size = 'A' + ms[1]; else if (/20\s*x\s*30\s*in/i.test(t)) size = 'A1';
  let fr = '';
  if (/oak frame/i.test(t)) fr = 'FO'; else if (/white frame/i.test(t)) fr = 'FW';
  else if (/black frame/i.test(t)) fr = 'FB'; else if (/unframed/i.test(t)) fr = 'UN';
  else if (/white mount/i.test(t)) fr = 'WH'; else if (/\bmount\b/i.test(t)) fr = 'MO';
  let pr = ''; if (/matte museum/i.test(t)) pr = 'MQ'; else if (/satin photo/i.test(t)) pr = 'SP';
  const code = size + fr;
  return code ? (code + (pr ? ' ' + pr : '')) : '';
}
function revenueCodeText(lines) {
  const codes = (lines || []).map(variantCodeFromLine).filter(Boolean);
  return Array.from(new Set(codes)).join(' · ');
}

// Shopify Payments processing fee by order. Collective and PayPal-less orders carry no fee on the order's own
// transactions (fees:[]); the real fee only lands in the payout (balance transactions). We pull those newest-first
// and sum the fee per order name, so a Collective order like #1713 gets its true fee with no manual entry. We stop
// paging once we're past the month start (reverse order = everything older follows). Needs the
// read_shopify_payments_accounts + read_shopify_payments_payouts scopes (added 23 Dec 2026). If the scope is missing
// or the call fails, the map comes back empty and fees fall back to the manual column exactly as before.
async function payoutFeeMap(monthKey) {
  const map = {};
  const start = `${monthKey}-01T00:00:00Z`;
  const norm = s => String(s || '').replace(/[^0-9]/g, '');
  const Q = `query($after:String){ shopifyPaymentsAccount { balanceTransactions(first:100, reverse:true, after:$after){ pageInfo{hasNextPage endCursor} edges{ node{ createdAt fee{amount} associatedOrder{ name } } } } } }`;
  let after = null, pages = 0, pastMonth = false;
  try {
    do {
      const data = await shopifyGQL(Q, { after });
      const conn = (data && data.shopifyPaymentsAccount && data.shopifyPaymentsAccount.balanceTransactions) || {};
      for (const e of (conn.edges || [])) {
        const nd = (e && e.node) || {};
        if (String(nd.createdAt || '') < start) pastMonth = true;
        const nm = nd.associatedOrder && nd.associatedOrder.name; if (!nm) continue;
        const fee = Number(nd.fee && nd.fee.amount) || 0;
        if (fee > 0) { const k = norm(nm); map[k] = r2((map[k] || 0) + fee); }
      }
      after = (conn.pageInfo && conn.pageInfo.hasNextPage && !pastMonth) ? conn.pageInfo.endCursor : null;
      pages++;
    } while (after && pages < 25);
  } catch (e) { /* scope missing / API error -> empty map, behaves as before */ }
  return map;
}

async function pullShopifyRevenue(monthKey, notes) {
  const [y, m] = monthKey.split('-').map(Number);
  const start = `${monthKey}-01`;
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const qstr = `created_at:>=${start} created_at:<=${end}`;   // cancelled orders are kept too; only cancelled-and-never-refunded ones are skipped below
  const FIELDS = `name createdAt cancelledAt displayFinancialStatus tags currentTotalPriceSet{shopMoney{amount currencyCode}} netPaymentSet{shopMoney{amount}} originalTotalDutiesSet{shopMoney{amount}} totalShippingPriceSet{shopMoney{amount}} totalRefundedSet{shopMoney{amount}} transactions{status kind gateway amountSet{shopMoney{amount currencyCode} presentmentMoney{amount currencyCode}} fees{amount{amount currencyCode} taxAmount{amount}}} fulfillments(first:5){trackingInfo{company number}} lineItems(first:60){edges{node{title quantity sku variantTitle product{inCollection(id:"${OWN_COLLECTION}") tags} variant{inventoryItem{unitCost{amount}}}}}}`;
  const RICH = `query($q:String!,$after:String){orders(first:20,query:$q,after:$after){pageInfo{hasNextPage endCursor} edges{node{customer{displayName} shippingAddress{name countryCodeV2} ${FIELDS}}}}}`;
  const LEAN = `query($q:String!,$after:String){orders(first:20,query:$q,after:$after){pageInfo{hasNextPage endCursor} edges{node{${FIELDS}}}}}`;
  let useQuery = RICH, warned = false;
  const out = []; let cursor = null, pages = 0;
  do {
    let data;
    try { data = await shopifyGQL(useQuery, { q: qstr, after: cursor }); }
    catch (e) {
      const msg = (e && e.message) || '';
      if (useQuery === RICH && /ACCESS_DENIED|read_customers/.test(msg)) {
        useQuery = LEAN;
        if (notes && !warned) { notes.push('Shopify name/country skipped — your Shopify token needs the read_customers scope.'); warned = true; }
        data = await shopifyGQL(useQuery, { q: qstr, after: cursor });
      } else throw e;
    }
    const conn = data.orders || {}; const edges = conn.edges || [];
    for (const e of edges) {
      const n = e.node;
      // Cancelled orders used to be excluded wholesale. Keep a cancelled order that was REFUNDED (money moved, so the
      // Shopify fee is a real loss); skip one that was cancelled without ever being charged — same as the old filter.
      const cancelled = !!n.cancelledAt;
      const refAmt0 = Number(n.totalRefundedSet && n.totalRefundedSet.shopMoney && n.totalRefundedSet.shopMoney.amount) || 0;
      if (cancelled && !(refAmt0 > 0)) continue;
      const sm = (n.currentTotalPriceSet && n.currentTotalPriceSet.shopMoney) || {};
      const shopCur = sm.currencyCode || '';
      const feeInfo = sumShopifyFees(n.transactions, shopCur);
      const hasFees = (n.transactions || []).some(t => (t.status === 'SUCCESS') && (t.fees || []).length > 0);
      const saleTx = (n.transactions || []).find(t => t.status === 'SUCCESS' && (t.kind === 'SALE' || t.kind === 'CAPTURE')) || {};
      const gateway = saleTx.gateway || '';
      const paypal = /paypal/i.test(gateway);
      const netPay = Number(n.netPaymentSet && n.netPaymentSet.shopMoney && n.netPaymentSet.shopMoney.amount);
      // "Money in" = only what actually reaches us. Shopify collects customs duties / import VAT and declares &
      // pays them on our behalf, so they never enter our account — subtract them. (Fees stay in their own column.)
      const duties = Number(n.originalTotalDutiesSet && n.originalTotalDutiesSet.shopMoney && n.originalTotalDutiesSet.shopMoney.amount) || 0;
      const refunded = Number(n.totalRefundedSet && n.totalRefundedSet.shopMoney && n.totalRefundedSet.shopMoney.amount) > 0;
      const tr = firstTracking(n.fulfillments);
      const lines = ((n.lineItems || {}).edges || []).map(x => ({ title: x.node.title || '', variant: x.node.variantTitle || '', sku: x.node.sku || '', quantity: x.node.quantity, inCollection: x.node.product ? !!x.node.product.inCollection : null, tags: (x.node.product && x.node.product.tags) || [], unitCost: Number(x.node.variant && x.node.variant.inventoryItem && x.node.variant.inventoryItem.unitCost && x.node.variant.inventoryItem.unitCost.amount) || 0 }));
      // Shopify Collective: the order is tagged "Shopify Collective" + one tag with the partner's name.
      // Who the partner is depends on whose product it is (Discountable Products = our own, vendor About Wall Art):
      //  • product IS ours  -> a RETAILER sold our product (we're the supplier). Pill "Retailer-<name>". Cost = our print engine.
      //  • product NOT ours -> we RESOLD their product (they're the supplier). Pill "Supplier-<name>". Cost = unitCost + shipping.
      const otags = (n.tags || []).map(t => String(t));
      const isColl = otags.some(t => /^\s*shopify collective\s*$/i.test(t));
      // The partner (supplier/retailer) is the one meaningful tag next to "Shopify Collective".
      // Ignore status tags Mae adds herself (e.g. "holded" = on hold until she confirms) — they are NOT the supplier.
      const IGNORE_TAG = t => /^\s*shopify collective\s*$/i.test(t) || /^\s*holded\s*$/i.test(t);
      const partner = otags.find(t => !IGNORE_TAG(t)) || '';
      const hasLines = lines.length > 0;
      const allOurs = hasLines && lines.every(l => l.inCollection === true);
      const noneOurs = hasLines && lines.every(l => l.inCollection === false);
      let retailer = '', supplier = '', resellerCost = null, resellerShip = null;
      if (isColl && allOurs) { retailer = partner; }
      else if (isColl && noneOurs) {
        supplier = partner;
        resellerCost = r2(lines.reduce((a, l) => a + (Number(l.unitCost) || 0) * (Math.max(1, Number(l.quantity) || 1)), 0));
        resellerShip = r2(Number(n.totalShippingPriceSet && n.totalShippingPriceSet.shopMoney && n.totalShippingPriceSet.shopMoney.amount) || 0);
      }
      // Marketplace orders (Rackhams etc.): paid OUTSIDE Shopify (deposited to us directly), so Shopify captures £0.
      // Money in = the order total; the marketplace's commission goes in the FEE column. A normal order keeps netPayment.
      const total = Number(sm.amount) || 0;
      const moneyBase = (netPay > 0) ? netPay : total;
      let mpName = '';
      const mpPct = (() => { for (const t of otags) { const k = String(t).toLowerCase().trim(); if (MARKETPLACE_FEE[k] != null) { mpName = k.charAt(0).toUpperCase() + k.slice(1); return MARKETPLACE_FEE[k]; } } return 0; })();
      let feeVal = feeInfo.fee, feeIsAuto = hasFees;
      if (mpPct > 0) { feeVal = r2(moneyBase * mpPct); feeIsAuto = true; }
      const refundedAmount = Number(n.totalRefundedSet && n.totalRefundedSet.shopMoney && n.totalRefundedSet.shopMoney.amount) || 0;
      out.push({
        name: n.name, createdAt: n.createdAt, cancelled,
        // Customer name is ALWAYS the shipping-address name (for Collective orders the account/billing name is the retailer, not the buyer).
        customer: (n.shippingAddress && n.shippingAddress.name) || (n.customer && n.customer.displayName) || '',
        country: (n.shippingAddress && n.shippingAddress.countryCodeV2) || '',
        // Money kept = received − duties − refunded. For a normal order it's total minus duties; full refund -> 0.
        netPayment: r2(moneyBase - duties),
        refunded, refundedAmount: r2(refundedAmount),
        fee: feeVal, feeAuto: feeIsAuto, feeForeign: feeInfo.foreign, marketplace: mpName,
        gateway, paypal,
        retailer, supplier, resellerCost, resellerShip,
        carrier: tr.carrier, tracking: tr.tracking, lines
      });
    }
    cursor = (conn.pageInfo && conn.pageInfo.hasNextPage) ? conn.pageInfo.endCursor : null; pages++;
  } while (cursor && pages < 100);
  // Fill the real Shopify Payments payout fee for orders whose fee isn't on the order itself (Collective, PayPal-less).
  const feeMap = await payoutFeeMap(monthKey);
  for (const o of out) {
    if (o.feeAuto && Number(o.fee) > 0) continue;   // already has a real fee from the order's own transactions
    const pf = feeMap[String(o.name).replace(/[^0-9]/g, '')];
    if (pf != null && pf > 0) { o.fee = r2(pf); o.feeAuto = true; o.feePayout = true; }
  }
  return out;
}

// ---- Etsy payment-account ledger: the ONLY place Etsy reports the real per-sale fees + listing (renewal) fees.
// Amounts are in the shop currency's minor unit (pence for GBP); negative = a charge. We tie each fee to a receipt
// so Money-in can fill the fee column per order automatically (no more hand entry). Needs the transactions_r scope
// (printer.js's own Etsy token already has it — it reads receipts, which require that scope).
const ETSY_MINOR = 100;              // GBP minor unit (pence) -> £ ; |amount| / 100
async function pullEtsyLedger(at, min, max) {
  const all = []; let offset = 0;
  for (let i = 0; i < 25; i++) {
    const url = `${ETSY_API}/shops/${ETSY_SHOP_ID}/payment-account/ledger-entries?min_created=${min}&max_created=${max}&limit=100&offset=${offset}`;
    const r = await fetch(url, { headers: { 'x-api-key': ETSY_APIKEY, 'Authorization': 'Bearer ' + at } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('etsy_ledger_' + r.status + '_' + JSON.stringify(j).slice(0, 120));
    const rows = j.results || [];
    for (const x of rows) all.push(x);
    if (rows.length < 100) break; offset += 100;
  }
  return all;
}
// payment_id -> receipt_id, so a PAYMENT_PROCESSING_FEE (which only carries the payment id) can be tied to its order.
async function etsyPaymentsToReceipt(at, payIds) {
  const map = {};
  for (let i = 0; i < payIds.length; i += 50) {
    const chunk = payIds.slice(i, i + 50);
    if (!chunk.length) break;
    const url = `${ETSY_API}/shops/${ETSY_SHOP_ID}/payments?payment_ids=${chunk.join(',')}`;
    const r = await fetch(url, { headers: { 'x-api-key': ETSY_APIKEY, 'Authorization': 'Bearer ' + at } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) continue;   // best-effort: an unmapped processing fee just won't attach to a row
    for (const p of (j.results || [])) { if (p.payment_id != null && p.receipt_id != null) map[String(p.payment_id)] = String(p.receipt_id); }
  }
  return map;
}
const ETSY_LISTING_TYPES = ['auto_renew_expired', 'renew_sold_auto']; // the £0.15 listing/renewal fees (NOT tied to a sale)
// Split a month's ledger into: per-order fees by receipt, the listing-fee total (Money out), and the label total.
function etsyLedgerBreakdown(ledger, txnToReceipt, payToReceipt) {
  const byId = {}; for (const e of ledger) byId[String(e.entry_id)] = e;
  const gbp = e => Math.abs(Number(e.amount) || 0) / ETSY_MINOR;
  const isListing = lt => ETSY_LISTING_TYPES.indexOf(lt) >= 0;
  const receiptOf = e => {
    const lt = String(e.ledger_type);
    if (e.reference_type === 'receipt') return String(e.reference_id);
    if (lt === 'transaction') return txnToReceipt[String(e.reference_id)] || null;
    if (lt.toUpperCase() === 'PAYMENT_PROCESSING_FEE') return payToReceipt[String(e.reference_id)] || null;
    return null;
  };
  const byReceipt = {}, salesTaxByReceipt = {}; let listing = 0, labels = 0, perOrderTotal = 0;
  const add = (rcpt, amt) => { if (rcpt) byReceipt[rcpt] = (byReceipt[rcpt] || 0) + amt; perOrderTotal += amt; };
  for (const e of ledger) {
    const lt = String(e.ledger_type); const amt = gbp(e);
    if (lt === 'shipping_labels') { labels += amt; continue; }         // postage labels — handled separately (not per-order yet)
    if (isListing(lt)) { listing += amt; continue; }                   // Money-out listing fees (renewals), excl. VAT
    if (lt === 'sales_tax') {                                          // buyer's tax Etsy collects + remits -> removed from REVENUE, never a fee
      const rc = (e.reference_type === 'receipt') ? String(e.reference_id) : receiptOf(e);
      if (rc) salesTaxByReceipt[rc] = (salesTaxByReceipt[rc] || 0) + amt; continue;
    }
    if (lt === 'vat_seller_services') {                                 // VAT on a fee -> follow its parent
      const p = byId[String(e.parent_entry_id)];
      if (!p || isListing(String(p.ledger_type))) continue;            // listing VAT -> excluded (Mae: listing fees sin IVA)
      add(receiptOf(p), amt); continue;
    }
    if (lt === 'vat_on_processing_fees') { add(e.reference_type === 'receipt' ? String(e.reference_id) : receiptOf(e), amt); continue; }
    if (lt === 'offsite_ads_fee' || lt === 'shipping_transaction') { add(receiptOf(e), amt); continue; }   // real per-order fees Etsy charges us (Offsite Ads + the shipping transaction fee)
    if (lt === 'transaction' || lt === 'regulatory_operating_fee' || lt.toUpperCase() === 'PAYMENT_PROCESSING_FEE') { add(receiptOf(e), amt); continue; }
    // ignored: PAYMENT_GROSS (that's revenue), DISBURSE* (bank transfer), etc.
  }
  const round = x => Math.round(x * 100) / 100;
  const feesRounded = {}; let attributed = 0;
  for (const k in byReceipt) { feesRounded[k] = round(byReceipt[k]); attributed += byReceipt[k]; }
  const salesTaxRounded = {}; for (const k in salesTaxByReceipt) salesTaxRounded[k] = round(salesTaxByReceipt[k]);
  // --- read-only diagnostic (v2.47): every ledger_type seen, its signed £ total (negative = charge),
  //     count, which reference_types it carries, and whether we currently count it. Changes no number above. ---
  const HANDLED = new Set(['TRANSACTION', 'REGULATORY_OPERATING_FEE', 'PAYMENT_PROCESSING_FEE', 'VAT_SELLER_SERVICES', 'VAT_ON_PROCESSING_FEES', 'SHIPPING_LABELS', 'AUTO_RENEW_EXPIRED', 'RENEW_SOLD_AUTO', 'OFFSITE_ADS_FEE', 'SHIPPING_TRANSACTION', 'SALES_TAX']);
  const typesSummary = {};
  for (const e of ledger) {
    const lt = String(e.ledger_type);
    const t = typesSummary[lt] || (typesSummary[lt] = { count: 0, totalGBP: 0, refTypes: {}, counted: HANDLED.has(lt.toUpperCase()) });
    t.count++; t.totalGBP += (Number(e.amount) || 0) / ETSY_MINOR;
    const rt = String(e.reference_type || ''); t.refTypes[rt] = (t.refTypes[rt] || 0) + 1;
  }
  for (const k in typesSummary) typesSummary[k].totalGBP = round(typesSummary[k].totalGBP);
  return {
    byReceipt: feesRounded,
    listingFeesGBP: round(listing), labelsGBP: round(labels),
    perOrderFeesGBP: round(perOrderTotal), attributedGBP: round(attributed), unattributedGBP: round(perOrderTotal - attributed),
    salesTaxByReceipt: salesTaxRounded,
    typesSummary
  };
}
// One Etsy pull for a month: the per-order revenue rows AND the ledger breakdown, with the fee filled in per row.
async function etsyRevenueAndFees(monthKey) {
  const at = await etsyAccessToken();
  const [y, m] = monthKey.split('-').map(Number);
  const min = Math.floor(Date.UTC(y, m - 1, 1) / 1000);
  const max = Math.floor(Date.UTC(y, m, 1) / 1000) - 1;
  const out = []; const txnToReceipt = {}; let offset = 0;
  const money = v => (v && v.amount != null && v.divisor) ? (Number(v.amount) / Number(v.divisor)) : 0;
  for (let i = 0; i < 25; i++) {
    const url = `${ETSY_API}/shops/${ETSY_SHOP_ID}/receipts?min_created=${min}&max_created=${max}&limit=100&offset=${offset}`;
    const r = await fetch(url, { headers: { 'x-api-key': ETSY_APIKEY, 'Authorization': 'Bearer ' + at } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('etsy_' + r.status + '_' + JSON.stringify(j).slice(0, 120));
    const results = j.results || [];
    for (const rc of results) {
      const ts = rc.created_timestamp || rc.create_timestamp || min;
      const total = money(rc.grandtotal) || money(rc.total_price) || 0;
      const sh = (rc.shipments || [])[0] || {};
      for (const t of (rc.transactions || [])) { if (t.transaction_id != null) txnToReceipt[String(t.transaction_id)] = String(rc.receipt_id); }
      const lines = (rc.transactions || []).map(t => ({
        title: t.title || '',
        variant: (t.variations || []).map(v => (v.formatted_name || v.property_name || '') + ': ' + (v.formatted_value || (v.values && v.values.join('/')) || '')).join(', '),
        sku: t.sku || '', quantity: t.quantity, inCollection: null
      }));
      out.push({
        name: '#' + rc.receipt_id, receiptId: String(rc.receipt_id), createdAt: new Date(ts * 1000).toISOString(),
        customer: rc.name || '', country: rc.country_iso || '',
        netPayment: r2(total), refunded: false,
        fee: 0, feeAuto: false,
        carrier: sh.carrier_name || '', tracking: sh.tracking_code || '', lines
      });
    }
    if (results.length < 100) break; offset += 100;
  }
  // real per-sale fees from the ledger
  let breakdown = { byReceipt: {}, listingFeesGBP: 0, labelsGBP: 0, perOrderFeesGBP: 0, attributedGBP: 0, unattributedGBP: 0, error: '' };
  try {
    const ledger = await pullEtsyLedger(at, min, max);
    const payIds = Array.from(new Set(ledger.filter(e => String(e.ledger_type).toUpperCase() === 'PAYMENT_PROCESSING_FEE').map(e => String(e.reference_id))));
    const payToReceipt = await etsyPaymentsToReceipt(at, payIds);
    breakdown = Object.assign(breakdown, etsyLedgerBreakdown(ledger, txnToReceipt, payToReceipt));
    for (const o of out) {
      const f = breakdown.byReceipt[o.receiptId]; if (f != null) { o.fee = r2(f); o.feeAuto = true; }
      const st = breakdown.salesTaxByReceipt && breakdown.salesTaxByReceipt[o.receiptId];
      if (st) { o.salesTax = r2(st); o.netPayment = r2((Number(o.netPayment) || 0) - st); }   // US tax Etsy remits — out of our revenue
    }
  } catch (e) { breakdown.error = (e && e.message) || String(e); }  // ledger failed -> leave fees as hand-entered
  return { rows: out, breakdown, min, max };
}
async function pullEtsyRevenue(monthKey) { return (await etsyRevenueAndFees(monthKey)).rows; }

// Build the full Money-in report for a month (live): rows + 10 totals. Used by revenue-month and close-month.
// frozenCosts (optional) = { "<orderId>": cost } from a closed month: each matching order's cost is overridden
// with the frozen value so a closed month keeps its cost even if supply/ink prices change later.
// Basket signature for a parcel: country + each line's variant (size + frame/unframed/canvas) × set × copies, sorted.
// Two identical orders -> identical signature. Frame colour is not in the variantKey, so all frames count the same.
// Any line we can't map (no variantKey) -> null, so that order gets NO estimate (we never guess a wrong number).
function orderSig(country, lines) {
  if (!Array.isArray(lines) || !lines.length) return null;
  const parts = [];
  for (const l of lines) {
    if (!l || !l.variantKey) return null;
    const set = Math.max(1, Number(l.setSize) || 1);
    const cop = Math.max(1, Number(l.copies) || 1);
    parts.push(l.variantKey + '*s' + set + '*' + cop);
  }
  parts.sort();
  const ctry = String(country || '').toUpperCase().replace(/[^A-Z0-9]/g, '') || '??';
  return ctry + '|' + parts.join('+');
}
async function computeRevenueMonth(month, frozenCosts) {
  const [snaps, settings0, orders, rolls, supplies0, densMap0, rev0, refObj0, estObj0, rollLog0] = await Promise.all([
    ghReadArr(SNAP_FILE), ghReadObj(SETTINGS_FILE), ghReadArr(ORDERS_FILE), ghReadArr(ROLLS_FILE), ghReadObj(SUPPLIES_FILE), ghReadObj(DENSITY_FILE), ghReadObj(REVENUE_FILE), ghReadObj(SUPPLIER_REFUND_FILE), ghReadObj(ESTIMATE_FILE), ghReadObj(ROLL_LOG_FILE)
  ]);
  const settings = settings0 || defaultSettings(snaps[snaps.length - 1] || null);
  const supplies = (supplies0 && Array.isArray(supplies0.variants) && supplies0.variants.length) ? supplies0 : defaultSupplies();
  const densMap = densMap0 || {};
  const refMap = (refObj0 && refObj0.refunds) || {};   // supplier refunds keyed by digits-only order number
  const refNorm = s => String(s || '').replace(/[^0-9]/g, '');
  const rev = rev0 || {}; const fields = rev.fields || {}; const manualRows = rev.manualRows || {};
  const shipWaived = rev.shipWaived || {};   // orders marked "no postage needed" (label used for another order) — never flagged again
  const variantByKey = {}; for (const v of (supplies.variants || [])) variantByKey[v.key] = v;
  const estObj = estObj0 || {}; const estC = estObj.customs || {}; const estS = estObj.shipping || {};  // auto-estimate registry

  const notes = [];
  // cost side (H per order). computeMonthly drops Collective/dropship, so those simply get H = 0 here.
  const pulledCost = await pullMonthOrders(month, variantByKey);
  const internalSaved = (orders || []).filter(o => o && o.internal);
  const allCostOrders = pulledCost.orders.concat(internalSaved);
  for (const o of allCostOrders) { if (o && densMap[o.id]) { o.density = densMap[o.id]; o._densSet = true; } }
  const costReport = computeMonthly(month, snaps, settings, allCostOrders, rolls, supplies, rollLog0 || {});
  const costById = {}; for (const po of (costReport.orders || [])) costById[po.id] = Number(po.total) || 0;
  const mountById = {}; for (const po of (costReport.orders || [])) mountById[po.id] = Number(po.mounts) || 0;   // frame cost per order — recovered on a return
  const linesById = {}; for (const po of allCostOrders) if (po && po.id) linesById[po.id] = po.lines || [];  // per-order lines for the basket signature

  // revenue side — own pull, keeps Collective
  let shopOk = false, etsyOk = false, shopRev = [], etsyRev = [];
  try { shopRev = await pullShopifyRevenue(month, notes); shopOk = true; }
  catch (e) { notes.push('Shopify revenue pull failed: ' + (e && e.message || e)); }
  try { etsyRev = await pullEtsyRevenue(month); etsyOk = true; }
  catch (e) { notes.push('Etsy revenue pull: ' + (e && e.message || e)); }

  const autoRows = [];
  const buildAuto = (o, platform) => {
    const id = platform + '_' + o.name;
    const isCollective = (o.lines || []).length > 0 && (o.lines || []).every(l => l.inCollection === false);
    const ru = revenueUnits(o.lines, platform);
    // On a return the FRAME is recovered (reusable), so pull it back out of the cost. Print / canvas / shipping stay lost.
    const frame = (o.resellerCost != null) ? 0 : r2(mountById[id] || 0);
    let baseCost = r2(o.resellerCost != null ? o.resellerCost : (costById[id] || 0));
    let frameRecovered = false;
    if (o.refunded && frame > 0) { baseCost = r2(Math.max(0, baseCost - frame)); frameRecovered = true; }
    return {
      id, orderNo: o.name, platform, date: String(o.createdAt || '').slice(0, 10),
      customer: o.customer || '', country: o.country || '',
      variant: revenueVariantText(o.lines), code: revenueCodeText(o.lines), units: ru.units, unitsManual: ru.needsManual,
      carrier: o.carrier || '', tracking: o.tracking || '',
      invoiced: r2(o.netPayment || 0), fee: r2(o.fee || 0), feeAuto: !!o.feeAuto,
      gateway: o.gateway || '', paypal: !!o.paypal,
      // Reseller Collective orders cost us unitCost + shipping (what the supplier charges), not our print cost.
      cost: baseCost, frame, frameRecovered,
      resellerShip: (o.resellerShip != null ? r2(o.resellerShip) : null),
      retailer: o.retailer || '', supplier: o.supplier || '', marketplace: o.marketplace || '',
      refunded: !!o.refunded, refundedAmount: r2(o.refundedAmount || 0), collective: isCollective, cancelled: !!o.cancelled, manual: false
    };
  };
  for (const o of shopRev) autoRows.push(buildAuto(o, 'shopify'));
  for (const o of etsyRev) autoRows.push(buildAuto(o, 'etsy'));

  // Show every active order — nothing is hidden. If it's in Shopify and not cancelled, it counts. A return shows as a
  // loss row (Money in £0, the frame recovered, print / canvas / shipping lost → a negative profit that counts).
  const kept = autoRows.slice();

  // manual rows for this month (fully hand-entered)
  const normM = m => ({
    id: m.id, orderNo: m.orderNo || '', platform: m.platform || 'manual', date: m.date || '',
    customer: m.customer || '', country: m.country || '', variant: m.variant || '', code: '', units: Number(m.units) || 0,
    carrier: m.carrier || '', tracking: m.tracking || '',
    invoiced: r2(Number(m.invoiced) || 0), fee: r2(Number(m.fee) || 0), feeAuto: false,
    gateway: '', paypal: false,
    cost: r2(Number(m.cost) || 0), refunded: !!m.refunded, refundChecked: !!m.refundChecked, collective: false, manual: true,
    shipping: r2(Number(m.shipping) || 0), collection: r2(Number(m.collection) || 0), customs: r2(Number(m.customs) || 0),
    refundManual: r2(Number(m.refundManual) || 0),
    dispatch: m.dispatch || '', retailer: '', supplier: '', unitsManual: false
  });
  const mrows = (manualRows[month] || []).map(normM);

  const all = kept.concat(mrows);
  const sharedAll = {};
  for (const r of all) { if (r.tracking) sharedAll[r.tracking] = (sharedAll[r.tracking] || 0) + 1; }
  for (const r of all) {
    if (!r.manual) {
      const mf = fields[r.id] || {};
      // Shipping: hand-typed value wins; otherwise use the reseller default (supplier's shipping charge) when present.
      r.shipping = (mf.shipping != null && String(mf.shipping) !== '') ? r2(Number(mf.shipping) || 0) : r2(Number(r.resellerShip) || 0);
      r.shippingRM = r2(Number(mf.shippingRM) || 0);   // #1: the REAL Royal Mail parcel cost (set by postage-apply). Authoritative for the shared-parcel split — beats any stale per-order value.
      r.collection = r2(Number(mf.collection) || 0);
      r.customs = r2(Number(mf.customs) || 0);
      r.dispatch = mf.dispatch || '';
      if (!r.feeAuto && mf.feeManual != null && mf.feeManual !== '') r.fee = r2(Number(mf.feeManual) || 0);
      // Units typed by hand (only offered when a Shopify product had no Set tag) win over the computed value.
      if (mf.units != null && String(mf.units) !== '') r.units = Number(mf.units) || 0;
      // Refund rows: a refund can have many causes, so PAID / Fee / Cost are all hand-editable — a typed value wins.
      if (mf.invoicedManual != null && String(mf.invoicedManual) !== '') r.invoiced = r2(Number(mf.invoicedManual) || 0);
      if (mf.costManual != null && String(mf.costManual) !== '') { r.cost = r2(Number(mf.costManual) || 0); r.costManualSet = true; }
      if (r.refunded && mf.feeManual != null && String(mf.feeManual) !== '') r.fee = r2(Number(mf.feeManual) || 0);
      r.refundChecked = !!mf.refundChecked;   // per-refund "reviewed" tick (gates month close)
    }
    // Closed month: freeze the cost (COGS) only — everything else stays live. A hand-set refund cost still wins.
    if (frozenCosts && frozenCosts[r.id] != null) { r.cost = r2(Number(frozenCosts[r.id]) || 0); r.costFrozen = true; }
    // Supplier refund credited to us (Shopify Collective email) — adds back to this order's profit.
    const _rr = (r.platform === 'shopify') ? refMap[refNorm(r.orderNo)] : null;
    r.supplierRefund = _rr ? r2(Number(_rr.amount) || 0) : 0;
    // #5: a hand-typed refund (Royal Mail / supplier credit from outside Shopify/Etsy) — EXTRA, adds on top of the auto one.
    r.refundManual = r.manual ? r2(Number(r.refundManual) || 0) : r2(Number((fields[r.id] || {}).refundManual) || 0);
    // Auto-estimate: when there's no real customs/shipping yet, fill from the last RM charge for this basket + country.
    // Shown in red on the page; counts in profit; replaced the moment the real RM invoice is saved.
    r.sig = r.manual ? null : orderSig(r.country, linesById[r.id]);
    if (r.sig) {
      if (!(Number(r.customs) > 0) && estC[r.sig] && Number(estC[r.sig].amount) > 0) { r.customs = r2(Number(estC[r.sig].amount)); r.customsEst = true; }
      if (!(Number(r.shipping) > 0) && estS[r.sig] && Number(estS[r.sig].amount) > 0) { r.shipping = r2(Number(estS[r.sig].amount)); r.shippingEst = true; }
    }
    // Cancelled + refunded order (e.g. Shopify Collective supplier out of stock): the customer's money and the
    // supplier's cost both come back, so cost / shipping / duties all net to £0. The only real loss is the Shopify fee
    // Shopify keeps on the refund. Zero the rest so profit shows exactly -fee (Money in stays whatever was kept — £0 on
    // a full refund). A hand-typed cost/refund is not applied here; these orders are driven entirely by the fee.
    if (r.cancelled) { r.cost = 0; r.frame = 0; r.frameRecovered = false; r.shipping = 0; r.collection = 0; r.customs = 0; r.customsEst = false; r.shippingEst = false; r.supplierRefund = 0; r.refundManual = 0; }
    r.feePct = r.invoiced > 0 ? r2(r.fee / r.invoiced * 100) : 0;
    r.profit = r2(r.invoiced - r.fee - r.cost - r.shipping - r.collection - r.customs + r.supplierRefund + r.refundManual);
    r.trackingShared = !!(r.tracking && sharedAll[r.tracking] > 1);
    r.needsShip = !r.manual && r.platform === 'shopify' && !!(r.carrier || r.tracking) && !(Number(r.shipping) > 0) && !shipWaived[r.id];
  }
  // #3: orders sharing ONE tracking number went in ONE parcel. Count shipping & customs once (the real label / the
  //     highest value in the group — estimates for each sub-basket are partial) and split it across the orders by £ paid.
  const trackGroups = {};
  for (const r of all) { if (r.tracking && sharedAll[r.tracking] > 1) (trackGroups[r.tracking] = trackGroups[r.tracking] || []).push(r); }
  for (const key in trackGroups) {
    const grp = trackGroups[key];
    // The parcel total: for shipping, the REAL Royal Mail value (r.shippingRM) on the order the invoice matched wins —
    // it's the true cost of the one physical parcel, so a stale/estimate value on a sibling order can't inflate the split.
    // Fall back to the highest per-order value only when no real RM value is on file yet (e.g. before the invoice is applied).
    const parcelOf = fld => {
      if (fld === 'shipping') { let rm = 0; for (const r of grp) { const v = Number(r.shippingRM) || 0; if (v > rm) rm = v; } if (rm > 0) return { total: r2(rm), est: false }; }
      let mx = 0, est = false; for (const r of grp) { const v = Number(r[fld]) || 0; if (v > mx) { mx = v; est = !!r[fld + 'Est']; } } return { total: r2(mx), est };
    };
    const sumInv = grp.reduce((a, r) => a + (Number(r.invoiced) || 0), 0);
    const nG = grp.length;
    const splitTo = (fld, info) => {
      let used = 0, bigR = null, bigShare = -1;
      grp.forEach(r => {
        const share = (info.total > 0) ? (sumInv > 0 ? info.total * ((Number(r.invoiced) || 0) / sumInv) : info.total / nG) : 0;
        r[fld] = r2(share); r[fld + 'Est'] = !!(info.est && share > 0);
        used = r2(used + r[fld]); if (share > bigShare) { bigShare = share; bigR = r; }
      });
      if (bigR && info.total > 0) { const drift = r2(info.total - used); if (Math.abs(drift) >= 0.01) bigR[fld] = r2(bigR[fld] + drift); }   // penny drift onto the biggest share
    };
    splitTo('shipping', parcelOf('shipping'));
    splitTo('customs', parcelOf('customs'));
    for (const r of grp) {
      r.profit = r2(r.invoiced - r.fee - r.cost - r.shipping - r.collection - r.customs + r.supplierRefund + r.refundManual);
      r.needsShip = !r.manual && r.platform === 'shopify' && !!(r.carrier || r.tracking) && !(Number(r.shipping) > 0) && !shipWaived[r.id];
    }
  }
  // Vinted income — entered on the Money-out "Close the month" step, stored in the Money-out file. It's income, so it
  // lands here (not a Money-out row): a single row with the Vinted wordmark. Included in Total Money in + Total profit.
  try {
    const mo = await ghReadObj(MONEYOUT_FILE);
    const v = mo && mo.vinted && Number(mo.vinted[month]);
    if (v > 0) all.push({
      id: 'vinted_' + month, orderNo: 'Vinted', platform: 'vinted', date: month + '-01', customer: '', country: '',
      variant: 'Vinted sales', code: '', units: 0, carrier: '', tracking: '', invoiced: r2(v), fee: 0, feeAuto: true,
      feePct: 0, gateway: '', paypal: false, cost: 0, resellerShip: null, retailer: '', supplier: '', refunded: false,
      collective: false, manual: true, shipping: 0, collection: 0, customs: 0, dispatch: '', unitsManual: false, profit: r2(v)
    });
  } catch (e) {}
  all.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.orderNo).localeCompare(String(b.orderNo)));

  const n = all.length;
  const sum = k => r2(all.reduce((a, r) => a + (Number(r[k]) || 0), 0));
  const totInvoiced = sum('invoiced'), totFees = sum('fee'), totCost = sum('cost');
  const totShipping = sum('shipping'), totCollection = sum('collection'), totCustoms = sum('customs'), totProfit = sum('profit');
  const totRefund = r2(sum('supplierRefund') + sum('refundManual'));   // #5: auto (Collective) + hand-typed
  const feesPctAvg = n ? r2(all.reduce((a, r) => a + (Number(r.feePct) || 0), 0) / n) : 0;

  return {
    month, currency: settings.currency || '£', rows: all,
    totals: {
      orders: n, invoiced: totInvoiced, fees: totFees, cost: totCost,
      shipping: totShipping, collection: totCollection, customs: totCustoms, supplierRefund: totRefund, profit: totProfit,
      profitPct: totInvoiced > 0 ? r2(totProfit / totInvoiced * 100) : 0,
      profitPerOrder: n ? r2(totProfit / n) : 0, feesPctAvg
    },
    pull: { shopOk, etsyOk }, frozen: false, closedAt: '',
    notes: Array.from(new Set(notes))
  };
}

// A closed (frozen) month: serve the saved snapshot, but re-check Shopify so a NEW refund still updates its own row.
async function frozenRevenueMonth(month, snap) {
  const notes = [];
  let shopNow = [];
  try { shopNow = await pullShopifyRevenue(month, notes); }
  catch (e) { notes.push('Shopify refund check failed — showing the frozen figures: ' + (e && e.message || e)); }
  const nowById = {}; for (const o of shopNow) nowById['shopify_' + o.name] = o;
  const base = (snap.rows || []).map(r => Object.assign({}, r));
  const sharedAll = {}; for (const r of base) { if (r.tracking) sharedAll[r.tracking] = (sharedAll[r.tracking] || 0) + 1; }
  const rev0 = await ghReadObj(REVENUE_FILE) || {}; const fields = rev0.fields || {};   // #5: refunds stay live on a closed month
  const outRows = [];
  for (const r of base) {
    r.frozen = true; r.refundChanged = false;
    const now = nowById[r.id];
    if (now) {
      const newNet = r2(now.netPayment || 0);
      const refundAppeared = (!!now.refunded && !r.refunded) || (newNet < Number(r.invoiced) - 0.005);
      if (refundAppeared) {
        r.invoiced = newNet; r.refunded = true; r.refundChanged = true;
        if (now.refundedAmount != null) r.refundedAmount = r2(now.refundedAmount);
        // The frame is recovered on a return — pull it back out of the frozen cost, once. Nothing is hidden.
        if (!r.frameRecovered && Number(r.frame) > 0) { r.cost = r2(Math.max(0, Number(r.cost) - Number(r.frame))); r.frameRecovered = true; }
      }
    }
    // Fee can settle after the month closed (a Collective payout lands later) — fill it if the frozen row still has none.
    if (now && Number(now.fee) > 0 && !(Number(r.fee) > 0)) { r.fee = r2(now.fee); r.feeAuto = true; }
    // Refund rows stay hand-editable on a closed month too — a typed PAID / Fee / Cost wins. Reviewed tick carries through.
    const mf = r.manual ? {} : (fields[r.id] || {});
    if (mf.invoicedManual != null && String(mf.invoicedManual) !== '') r.invoiced = r2(Number(mf.invoicedManual) || 0);
    if (mf.costManual != null && String(mf.costManual) !== '') r.cost = r2(Number(mf.costManual) || 0);
    if (r.refunded && mf.feeManual != null && String(mf.feeManual) !== '') r.fee = r2(Number(mf.feeManual) || 0);
    r.refundChecked = r.manual ? !!r.refundChecked : !!mf.refundChecked;
    r.refundManual = r.manual ? r2(Number(r.refundManual) || 0) : r2(Number((fields[r.id] || {}).refundManual) || 0);
    r.feePct = r.invoiced > 0 ? r2(r.fee / r.invoiced * 100) : 0;
    r.profit = r2(r.invoiced - r.fee - r.cost - r.shipping - r.collection - r.customs + r.refundManual);
    outRows.push(r);
  }
  const n = outRows.length;
  const sum = k => r2(outRows.reduce((a, r) => a + (Number(r[k]) || 0), 0));
  const totInvoiced = sum('invoiced'), totProfit = sum('profit');
  return {
    month, currency: snap.currency || '£', rows: outRows,
    totals: {
      orders: n, invoiced: totInvoiced, fees: sum('fee'), cost: sum('cost'),
      shipping: sum('shipping'), collection: sum('collection'), customs: sum('customs'),
      supplierRefund: r2(sum('supplierRefund') + sum('refundManual')), profit: totProfit,
      profitPct: totInvoiced > 0 ? r2(totProfit / totInvoiced * 100) : 0,
      profitPerOrder: n ? r2(totProfit / n) : 0,
      feesPctAvg: n ? r2(outRows.reduce((a, r) => a + (Number(r.feePct) || 0), 0) / n) : 0
    },
    pull: { shopOk: true, etsyOk: true }, frozen: true, closedAt: snap.closedAt || '',
    notes: Array.from(new Set(notes))
  };
}

// ========================= MONEY OUT — monthly expenses =========================
// A month is built by COPYING the previous month (carry-forward). 5 types: fixed, variable (prefilled RED until
// confirmed), one-off (doesn't carry), installment (+1 cuota/month, auto-drops after the last), scheduled (amount
// switches at a future month). The ✕ in the page just removes a row from the saved set, so it stops carrying forward.
// The Etsy "listing fees" row is AUTO (not saved) — injected live from the ledger. Vinted (income) lives in Money IN.
const MONTH_RE = /^\d{4}-\d{2}$/;
function monthAdd(mk, n) { const [y, m] = String(mk).split('-').map(Number); const d = new Date(Date.UTC(y, (m - 1) + n, 1)); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); }
// The confirmed December-2026 baseline (seed) — used only when there is no saved data at all.
function moneyoutSeedDec2026() {
  const V = (name, amount, pb) => ({ name, amount, pb, type: 'variable' });
  const F = (name, amount, pb) => ({ name, amount, pb, type: 'fixed' });
  const rows = [
    V('IOSS-EAS', 60.06, 'business'), V('Klaviyo', 18.50, 'business'), V('Claude', 18.34, 'business'),
    V('Vercel', 18.58, 'business'), V('Microsoft', 8.49, 'business'), V('Wix', 8.28, 'business'),
    V('Eleven Labs', 0, 'business'), V('Judge.me', 11.44, 'business'), V('Metricool', 24.20, 'business'),
    V('Home', 835.00, 'personal'), V('Cliparts', 1.94, 'business'),
    F('Add Intent', 174.57, 'business'), F('Google', 1.48, 'personal'), F('GiffGaff plan', 8.00, 'personal'),
    { name: 'Gym', amount: 16.99, pb: 'personal', type: 'scheduled', switchMonth: '2027-05', switchAmount: 32.99 },
    { name: 'iPhone / GiffGaff', amount: 30.67, pb: 'personal', type: 'installment', cuotaNow: 32, cuotaTotal: 36 },
    { name: 'Expedia — Ticket Bs As', amount: 69.00, pb: 'personal', type: 'installment', lastMonth: '2027-09' },
    { name: 'Protein #1', amount: 69.33, pb: 'personal', type: 'installment', cuotaNow: 3, cuotaTotal: 3 },
    { name: 'Protein #2', amount: 61.01, pb: 'personal', type: 'installment', cuotaNow: 1, cuotaTotal: 3 },
    { name: 'Extras shopify', amount: 3.87, pb: 'business', type: 'variable' },
    { name: 'Charity', amount: 0, pb: 'personal', type: 'fixed' },
    { name: 'Personal stuff', amount: 85.99, pb: 'personal', type: 'variable' }
  ];
  return rows.map((r, i) => Object.assign({ id: 'mo' + (i + 1) }, r));
}
// advance one row from its month into the next (targetMonth). Returns null when the row should not appear.
function moneyoutAdvanceRow(r, targetMonth) {
  const t = r.type;
  if (t === 'oneoff') return null;
  const n = Object.assign({}, r);
  if (t === 'variable') { n.variablePending = true; }       // keep last value as a RED prefill until Mae confirms
  else if (t === 'scheduled') { if (r.switchMonth && targetMonth >= r.switchMonth) n.amount = (Number(r.switchAmount) != null ? Number(r.switchAmount) : n.amount); }
  else if (t === 'installment') {
    if (r.cuotaTotal) { const nn = (Number(r.cuotaNow) || 0) + 1; if (nn > Number(r.cuotaTotal)) return null; n.cuotaNow = nn; }
    else if (r.lastMonth) { if (targetMonth > r.lastMonth) return null; }
  }
  return n;
}
function moneyoutAdvanceRows(rows, targetMonth) { const out = []; for (const r of (rows || [])) { const a = moneyoutAdvanceRow(r, targetMonth); if (a) out.push(a); } return out; }
// The saved (Mae-managed) rows for a month: the explicit saved set if there is one, else carried forward.
function moneyoutRowsForMonth(mo, month) {
  mo = mo || {}; const months = mo.months || {};
  if (months[month] && Array.isArray(months[month].rows)) return { rows: months[month].rows.slice(), closedAt: months[month].closedAt || '', saved: true };
  const savedKeys = Object.keys(months).filter(k => MONTH_RE.test(k) && Array.isArray(months[k].rows) && k < month).sort();
  if (savedKeys.length) {
    const prev = savedKeys[savedKeys.length - 1];
    let rows = months[prev].rows.slice(); let cur = prev;
    while (cur < month) { const nxt = monthAdd(cur, 1); rows = moneyoutAdvanceRows(rows, nxt); cur = nxt; }
    return { rows, closedAt: '', saved: false };
  }
  // no saved data yet — seed December 2026 and carry forward to the requested month
  if (month < '2026-12') return { rows: [], closedAt: '', saved: false };
  let rows = moneyoutSeedDec2026(); let cur = '2026-12';
  while (cur < month) { const nxt = monthAdd(cur, 1); rows = moneyoutAdvanceRows(rows, nxt); cur = nxt; }
  return { rows, closedAt: '', saved: false };
}
function moneyoutSum(rows) { return r2((rows || []).reduce((a, r) => a + (Number(r.amount) || 0), 0)); }
// The Money-in "Total profit" for a month (used for Net). Served frozen for a closed month, live otherwise.
// A closed month stores only its per-order costs (costFrozen). Legacy closes stored full rows under .frozen —
// migrate those on read by taking each row's cost. Returns { costs:{id:cost}, closedAt } or null (open month).
function frozenCostsForMonth(rev, month) {
  rev = rev || {};
  const cf = (rev.costFrozen || {})[month];
  if (cf && cf.costs) return { costs: cf.costs, closedAt: cf.closedAt || '' };
  const legacy = (rev.frozen || {})[month];
  if (legacy && Array.isArray(legacy.rows)) {
    const costs = {}; for (const r of legacy.rows) { if (r && r.id) costs[r.id] = Number(r.cost) || 0; }
    return { costs, closedAt: legacy.closedAt || '' };
  }
  return null;
}

async function moneyInProfitFor(month) {
  const rev0 = await ghReadObj(REVENUE_FILE) || {};
  const fc = frozenCostsForMonth(rev0, month);
  const rep = await computeRevenueMonth(month, fc ? fc.costs : null);
  return r2((rep.totals && rep.totals.profit) || 0);
}

// Close-the-month check: the density hard-gate + the (non-blocking) reminder list.
// densityMissing = every order with a P7500 print (A2 / 20x30 / canvas, framed or unframed) that has no density set.
async function closeCheckForMonth(month) {
  const [settings0, ordersSaved, supplies0, densMap0, rev0, mo0, refObj0] = await Promise.all([
    ghReadObj(SETTINGS_FILE), ghReadArr(ORDERS_FILE), ghReadObj(SUPPLIES_FILE), ghReadObj(DENSITY_FILE),
    ghReadObj(REVENUE_FILE), ghReadObj(MONEYOUT_FILE), ghReadObj(SUPPLIER_REFUND_FILE)
  ]);
  const supplies = (supplies0 && Array.isArray(supplies0.variants) && supplies0.variants.length) ? supplies0 : defaultSupplies();
  const variantByKey = {}; for (const v of (supplies.variants || [])) variantByKey[v.key] = v;
  const densMap = densMap0 || {};
  // orders (live) — cost orders carry per-line variantKey, so we know which printer each line uses
  let orders = [];
  try { const pulled = await pullMonthOrders(month, variantByKey); orders = pulled.orders.slice(); } catch (e) {}
  const internal = (ordersSaved || []).filter(o => o && o.internal && String(o.date || '').slice(0, 7) === month);
  orders = orders.concat(internal);
  const isP7500Order = o => (o.lines || []).some(ln => { const v = variantByKey[ln.variantKey]; return v && v.printer === 'p7500'; });
  const densityMissing = [];
  for (const o of orders) { if (isP7500Order(o) && !densMap[o.id]) densityMissing.push({ id: o.id, orderNo: o.orderNo || o.name || o.id, platform: o.platform || '' }); }
  // reminder (non-blocking) from the live money-in rows
  const fc = frozenCostsForMonth(rev0 || {}, month);
  let noPostage = [], noUnits = [], noFee = [], supplierRefunds = [], supplierRefundTotal = 0, refundsUnchecked = [];
  try {
    const rep = await computeRevenueMonth(month, fc ? fc.costs : null);
    noPostage = (rep.rows || []).filter(r => r.needsShip).map(r => ({ orderNo: r.orderNo, id: r.id }));
    noUnits = (rep.rows || []).filter(r => r.unitsManual && !(Number(r.units) > 0)).map(r => r.orderNo);
    noFee = (rep.rows || []).filter(r => !r.manual && r.paypal && Number(r.invoiced) > 0 && !(Number(r.fee) > 0)).map(r => r.orderNo);
    supplierRefunds = (rep.rows || []).filter(r => Number(r.supplierRefund) > 0).map(r => ({ orderNo: r.orderNo, supplier: r.supplier || '', amount: r2(Number(r.supplierRefund) || 0) }));
    supplierRefundTotal = r2(supplierRefunds.reduce((a, x) => a + x.amount, 0));
    // Hard gate: every refund must be reviewed (ticked) before the month can close.
    refundsUnchecked = (rep.rows || []).filter(r => r.refunded && !r.refundChecked).map(r => r.orderNo);
  } catch (e) {}
  const vinted = (mo0 && mo0.vinted && mo0.vinted[month] != null) ? r2(Number(mo0.vinted[month])) : null;
  const refundsConfirmed = !!(refObj0 && refObj0.confirmed && refObj0.confirmed[month]);
  // #4: month-close upload checklist — both must be confirmed before the month can close (so nothing is left hanging).
  const cu = (rev0 && rev0.closeUploads && rev0.closeUploads[month]) || {};
  const today = londonDate().slice(0, 10);   // same-day rule: a row is green ONLY if it was applied/confirmed TODAY
  return {
    month, densityMissing, noPostage, noUnits, noFee, refundsUnchecked,
    supplierRefunds, supplierRefundTotal, refundsConfirmed,
    labelsUploaded: cu.labels === today, rmFilesUploaded: cu.rmfiles === today, shopInvoiceUploaded: cu.shopinvoice === today,
    shopifyInvoiceMonth: monthAdd(month, 1),   // month M's Shopify invoice arrives 1–10 of M+1
    vinted, vintedToday: ((mo0 && mo0.vintedDate && mo0.vintedDate[month]) || '') === today, alreadyClosed: !!fc
  };
}

// ---------- Royal Mail invoice PDF parser (Part 1) ----------
// Takes the TEXT extracted from a weekly Royal Mail invoice PDF (from royalmailinvoices)
// and returns the per-docket lines: shipping (docket, service, cost, surcharge, country)
// and customs/extras (Export Handling fee, RM Export PDDP Duty). Cost = Net value (already includes surcharge).
function rmNum(x) { return Number(String(x).replace(/,/g, '')) || 0; }
function rmMoneyOnLine(s) { const m = String(s).match(/([\d,]+\.\d{2})/); return m ? rmNum(m[1]) : null; }
// VAT-inclusive cost for one Royal Mail line. Mae is not VAT-registered, so costs must include VAT.
// Rule: international shipping (zero-rated code "Z", an Intl/DDP/DDU service, or a non-UK destination) and all
// customs/duty lines carry no VAT -> cost = net. A UK domestic shipment is standard-rated -> cost = net x 1.20.
function rmLineCost(rec) {
  const net = Number(rec && rec.net) || 0;
  if (!rec || rec.kind === 'customs') return r2(net);
  const svc = String(rec.service || ''); const ctry = String(rec.country || '').toUpperCase();
  const intl = (String(rec.vat || '').toUpperCase() === 'Z')
    || /intl|international|\bddp\b|\bddu\b/i.test(svc)
    || (!!ctry && !/^(GB|UK|GBR|JERSEY|GUERNSEY)$/.test(ctry));
  return intl ? r2(net) : r2(net * 1.20);
}
// Line-position-agnostic: works whether the PDF text came out one field per line (pypdf-style)
// or whole table-rows on one line (pdf.js-style). It finds each docket + posting date, then reads
// the text BETWEEN that docket and the next as one blob (newlines flattened to spaces).
function parseRmInvoice(text) {
  const raw = String(text || '');
  const lines = raw.split(/\r?\n/).map(s => s.trim());
  const out = { invoiceNumber: null, invoiceDate: null, totalDue: null, lines: [], totals: {} };
  const MON = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)';
  // ---- header fields (label alone then value next line, OR "label: value" on one line) ----
  for (let i = 0; i < lines.length; i++) {
    if (/Invoice number/i.test(lines[i]) && out.invoiceNumber == null) { const m = lines[i].match(/Invoice number\D*(\d{5,})/i); out.invoiceNumber = m ? m[1] : (/^\d{5,}$/.test(lines[i + 1] || '') ? lines[i + 1] : null); }
    if (/Invoice date/i.test(lines[i]) && out.invoiceDate == null) { const m = lines[i].match(/Invoice date\s*[:\-]?\s*(\d{1,2}\s+\w+\s+\d{4}|\d{2}[\/\-]\d{2}[\/\-]\d{2,4})/i); out.invoiceDate = (m && m[1]) || (lines[i + 1] || null); }
  }
  // ---- dockets: scan the whole text flattened to one line ----
  const hay = raw.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ');
  const dueI = lines.findIndex(l => /Total amount due/i.test(l));
  if (dueI >= 0) { for (let j = dueI; j < Math.min(dueI + 3, lines.length); j++) { const v = rmMoneyOnLine(lines[j]); if (v != null) { out.totalDue = v; break; } } }
  if (out.totalDue == null) { const dm = hay.match(/Total amount due[^\d]*£?\s*([\d,]+\.\d{2})/i); if (dm) out.totalDue = rmNum(dm[1]); }
  const RX = new RegExp('(\\d{6,}|J\\d+)\\s+(\\d{1,2})\\s+(' + MON + ')(?:\\s+(\\d{4}))?', 'gi');
  const marks = []; let m;
  while ((m = RX.exec(hay))) { marks.push({ i: m.index, end: RX.lastIndex, docket: m[1], day: m[2], mon: m[3], year: m[4] || '' }); }
  for (let k = 0; k < marks.length; k++) {
    const seg = hay.slice(marks[k].end, (k + 1 < marks.length) ? marks[k + 1].i : hay.length);
    const rec = { docket: marks[k].docket, postingDate: marks[k].day + ' ' + marks[k].mon + (marks[k].year ? (' ' + marks[k].year) : '') };
    if (/CLICK AND DRO/i.test(seg)) {
      rec.kind = 'shipping';
      const sm = seg.match(/CLICK AND DRO\w*\s+(.+?)\s+([\d,]+\.\d{2})\s+([A-Z])\b/i);
      if (sm) { rec.service = sm[1].trim(); rec.net = rmNum(sm[2]); rec.vat = sm[3]; }
      else { const any = seg.match(/([\d,]+\.\d{2})\s+([A-Z])\b/); if (any) { rec.net = rmNum(any[1]); rec.vat = any[2]; } const sv = seg.match(/CLICK AND DRO\w*\s+([A-Za-z][A-Za-z \-]+)/i); rec.service = sv ? sv[1].trim() : ''; }
      const c = seg.match(/Ctry\s+([A-Z]{2,3})/); if (c) rec.country = c[1];
      const u = seg.match(/£\s*([\d.]+)\s+each/); if (u) rec.unitCost = rmNum(u[1]);
      const qw = seg.match(/(\d+)\s+items\s+([\d.]+)\s+kg/); if (qw) { rec.qty = rmNum(qw[1]); rec.weightKg = rmNum(qw[2]); }
      const pre = seg.match(/Pre Surcharge £\s*([\d.]+),\s*Surcharge of £\s*([\d.]+)/i); if (pre) { rec.preSurcharge = rmNum(pre[1]); rec.surcharge = rmNum(pre[2]); }
      const pk = seg.match(/Peak Surcharge of £\s*([\d.]+)/i); if (pk) rec.peak = rmNum(pk[1]);
    } else {
      const cm = seg.match(/^\s*(.+?)\s+([\d,]+\.\d{2})\s+([A-Z])\b/);
      if (!cm) continue;
      rec.kind = 'customs'; rec.desc = cm[1].trim(); rec.net = rmNum(cm[2]); rec.vat = cm[3];
      const r = seg.match(/\b([A-Z]{2}\d{6,}[A-Z0-9]*)\b/); if (r) rec.senderRef = r[1];
    }
    if (rec.net != null) { rec.cost = rmLineCost(rec); rec.vatRate = (rec.cost > rec.net + 0.001) ? 20 : 0; out.lines.push(rec); }
  }
  const tsI = lines.findIndex(l => /Total surcharge included/i.test(l)); if (tsI >= 0) out.totals.surcharge = rmMoneyOnLine(lines[tsI]) != null ? rmMoneyOnLine(lines[tsI]) : rmMoneyOnLine(lines[tsI + 1]);
  const tnI = lines.findIndex(l => /^Total Net\b/i.test(l)); if (tnI >= 0) out.totals.net = rmMoneyOnLine(lines[tnI]) != null ? rmMoneyOnLine(lines[tnI]) : rmMoneyOnLine(lines[tnI + 1]);
  const ship = out.lines.filter(l => l.kind === 'shipping');
  const customs = out.lines.filter(l => l.kind === 'customs');
  out.summary = {
    shippingLines: ship.length, customsLines: customs.length,
    shippingTotal: r2(ship.reduce((a, x) => a + (x.cost != null ? x.cost : (x.net || 0)), 0)),
    customsTotal: r2(customs.reduce((a, x) => a + (x.cost != null ? x.cost : (x.net || 0)), 0)),
    dockets: Array.from(new Set(ship.map(l => l.docket))),
  };
  return out;
}

// #2b: an invoice docket's posting date ("9 Dec 2026") -> "YYYY-MM", or null when it carries no year.
function rmPostingMonth(pd) {
  const pm = String(pd || '').match(/(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\s+(\d{4})/);
  if (!pm) return null;
  const mo = RM_MONTHS[pm[2].slice(0, 3).toLowerCase()];
  return mo ? (pm[3] + '-' + mo) : null;
}

// ---- Royal Mail "customs supplement" CSV (E-Customs_Supp_Debit), comma- OR pipe-delimited ----
// Each parcel is a 01-line (sender ref + duty/handling amounts) followed by a 02-line (tracking + ship date).
//   01,US20261213PR,United States,1,0.00,9.84,0.00,0.50,MARIELA OSZLAK,0.00,0.00
//   02,LA634775960GB,9 Dec 2026,United States,0.00,9.84,0.00,0.50,0.00,0.00
// Amount = sum of the money fields on the 01 line (duty + handling); zeros (VAT) add nothing.
// Returns [{ ref, tracking, amount, shipDate }].
function parseRmCustomsCsv(text) {
  const out = [];
  const lines = String(text || '').split(/\r?\n/);
  const cells = ln => (ln.indexOf('|') >= 0 ? ln.split('|') : ln.split(',')).map(s => s.trim());
  const REF = /^[A-Z]{2}\d{6,}[A-Z0-9]*$/;
  for (let i = 0; i < lines.length; i++) {
    const a = cells(lines[i]);
    if (a[0] !== '01' || !REF.test(a[1] || '')) continue;
    const ref = a[1];
    const amount = r2(a.reduce((s, f) => s + (/^\d+\.\d{2}$/.test(f) ? Number(f) : 0), 0));
    let tracking = '', shipDate = '';
    for (let j = i + 1; j < lines.length; j++) {
      if (!lines[j].trim()) continue;
      const b = cells(lines[j]);
      if (b[0] === '02') { tracking = String(b[1] || '').toUpperCase(); shipDate = b[2] || ''; }
      break;
    }
    out.push({ ref, tracking, amount, shipDate });
  }
  return out;
}

// Stable key for one official customs charge (so the same charge never counts twice, but two different charges
// on the same parcel — e.g. a later top-up in a separate invoice — each count). tracking + amount.
function rmCustomsKey(ref, tracking, amount) { return String(ref || '') + '|' + String(tracking || '') + '|' + r2(amount).toFixed(2); }

const RM_MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
// "9 Dec 2026" -> "2026-12"
function rmDateToMonth(s) {
  const m = String(s || '').match(/(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})/);
  if (!m) return null;
  const mm = RM_MONTHS[m[2].slice(0, 3).toLowerCase()];
  return mm ? (m[3] + '-' + mm) : null;
}
// previous "YYYY-MM"
function prevMonthYm(ym) {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})$/); if (!m) return null;
  let y = Number(m[1]), mo = Number(m[2]) - 1; if (mo < 1) { mo = 12; y -= 1; }
  return y + '-' + String(mo).padStart(2, '0');
}
// Which month (YYYY-MM) does an invoice belong to? From its invoice date, else its first dated docket line.
function rmInvoiceMonth(parsed) {
  const d = String((parsed && parsed.invoiceDate) || '');
  let m = d.match(/(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})/);
  if (m) { const mo = RM_MONTHS[m[2].slice(0, 3).toLowerCase()]; if (mo) return m[3] + '-' + mo; }
  m = d.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\b/); if (m) return m[3] + '-' + String(m[2]).padStart(2, '0');
  m = d.match(/\b(\d{4})[\/\-](\d{1,2})[\/\-]\d{1,2}\b/); if (m) return m[1] + '-' + String(m[2]).padStart(2, '0');
  const line = ((parsed && parsed.lines) || []).find(l => /\d{4}/.test(String(l.postingDate || '')));
  if (line) { const pm = String(line.postingDate).match(/(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})/); if (pm) { const mo = RM_MONTHS[pm[2].slice(0, 3).toLowerCase()]; if (mo) return pm[3] + '-' + mo; } }
  return null;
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

    if (action === 'payments-check') {
      // Diagnostic (read-only): confirm the app token can read Shopify Payments balance transactions and show the fee per order.
      const runGQL = async (query) => {
        const r = await fetch(`https://${SHOP_DOMAIN}/admin/api/${SHOP_API}/graphql.json`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': SHOP_TOKEN },
          body: JSON.stringify({ query })
        });
        return r.json().catch(() => ({}));
      };
      let probe;
      try { probe = await runGQL('{ shopifyPaymentsAccount { id } }'); }
      catch (e) { return res.status(200).json({ ok: false, step: 'fetch', error: String((e && e.message) || e) }); }
      if (probe && probe.errors) return res.status(200).json({ ok: false, step: 'access', errors: probe.errors });
      const want = String(q.orders || '1713,1706,1703').split(',').map(s => s.trim().replace(/^#/, '')).filter(Boolean);
      const detail = await runGQL('{ shopifyPaymentsAccount { balanceTransactions(first: 100, reverse: true) { edges { node { createdAt amount{amount currencyCode} fee{amount currencyCode} net{amount currencyCode} associatedOrder{ id name } } } } } }');
      if (detail && detail.errors) return res.status(200).json({ ok: true, access: true, step: 'fields', errors: detail.errors });
      const edges = ((((detail || {}).data || {}).shopifyPaymentsAccount || {}).balanceTransactions || {}).edges || [];
      const rows = edges.map(e => (e && e.node) || {}).map(n => ({
        order: (n.associatedOrder && n.associatedOrder.name) || '',
        amount: n.amount && n.amount.amount, fee: n.fee && n.fee.amount, net: n.net && n.net.amount,
        date: n.createdAt
      }));
      const matched = rows.filter(r => want.some(w => String(r.order || '').replace(/^#/, '') === w));
      return res.status(200).json({ ok: true, access: true, total: rows.length, matched, sample: rows.slice(0, 8) });
    }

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

    // Etsy fee breakdown for a month: per-sale fees (already folded into Money-in), the listing-fee total
    // (for Money out), and the postage-label total. Also used to verify the numbers against the Etsy statement.
    if (action === 'etsy-fees-breakdown') {
      const month = q.month || londonDate().slice(0, 7);
      try {
        const x = await etsyRevenueAndFees(month);
        const perOrderFromRows = r2((x.rows || []).reduce((a, r) => a + (Number(r.fee) || 0), 0));
        return res.status(200).json({ ok: true, version: VERSION, month, ...x.breakdown, perOrderFromRows, orders: (x.rows || []).length });
      } catch (e) { return res.status(200).json({ ok: false, version: VERSION, month, error: String(e && e.message || e) }); }
    }

    // read-only diagnostic (v2.48): every ledger line that resolves to ONE order, + orphan fee lines (resolve to no receipt)
    if (action === 'etsy-receipt-fees') {
      const receipt = String(q.receipt || q.order || '').replace(/[^0-9]/g, '');
      const month = q.month || londonDate().slice(0, 7);
      if (!receipt) return res.status(400).json({ ok: false, error: 'receipt_missing' });
      try {
        const at = await etsyAccessToken();
        const [y, mm] = month.split('-').map(Number);
        const min = Math.floor(Date.UTC(y, mm - 1, 1) / 1000);
        const max = Math.floor(Date.UTC(y, mm, 1) / 1000) - 1;
        const txnToReceipt = {}; let offset = 0;
        for (let i = 0; i < 25; i++) {
          const r = await fetch(`${ETSY_API}/shops/${ETSY_SHOP_ID}/receipts?min_created=${min}&max_created=${max}&limit=100&offset=${offset}`, { headers: { 'x-api-key': ETSY_APIKEY, 'Authorization': 'Bearer ' + at } });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error('etsy_' + r.status);
          const results = j.results || [];
          for (const rc of results) for (const t of (rc.transactions || [])) { if (t.transaction_id != null) txnToReceipt[String(t.transaction_id)] = String(rc.receipt_id); }
          if (results.length < 100) break; offset += 100;
        }
        const ledger = await pullEtsyLedger(at, min, max);
        const payIds = Array.from(new Set(ledger.filter(e => String(e.ledger_type).toUpperCase() === 'PAYMENT_PROCESSING_FEE').map(e => String(e.reference_id))));
        const payToReceipt = await etsyPaymentsToReceipt(at, payIds);
        const byId = {}; for (const e of ledger) byId[String(e.entry_id)] = e;
        const gbp = e => Math.round((Number(e.amount) || 0) / ETSY_MINOR * 100) / 100;
        const receiptOf = (e, depth) => {
          if (!e || depth > 4) return null;
          const lt = String(e.ledger_type);
          if (e.reference_type === 'receipt') return String(e.reference_id);
          if (lt === 'transaction') return txnToReceipt[String(e.reference_id)] || null;
          if (lt.toUpperCase() === 'PAYMENT_PROCESSING_FEE') return payToReceipt[String(e.reference_id)] || null;
          if (lt === 'vat_seller_services' || lt === 'vat_on_processing_fees') return receiptOf(byId[String(e.parent_entry_id)], depth + 1);
          return null;
        };
        const COUNTED = new Set(['TRANSACTION', 'REGULATORY_OPERATING_FEE', 'PAYMENT_PROCESSING_FEE', 'VAT_SELLER_SERVICES', 'VAT_ON_PROCESSING_FEES']);
        const row = e => ({ type: String(e.ledger_type), amtGBP: gbp(e), refType: String(e.reference_type || ''), refId: String(e.reference_id), parentId: e.parent_entry_id == null ? null : String(e.parent_entry_id), parentType: byId[String(e.parent_entry_id)] ? String(byId[String(e.parent_entry_id)].ledger_type) : null, resolved: receiptOf(e, 0), counted: COUNTED.has(String(e.ledger_type).toUpperCase()) });
        const all = ledger.map(row);
        const SKIP = new Set(['shipping_labels', 'auto_renew_expired', 'renew_sold_auto', 'DISBURSE2', 'PAYMENT_GROSS', 'sales_tax']);
        const mine = all.filter(x => x.resolved === receipt);
        const orphanFees = all.filter(x => x.resolved == null && x.amtGBP < 0 && !SKIP.has(x.type));
        const r2sum = arr => Math.round(arr.reduce((a, x) => a + x.amtGBP, 0) * 100) / 100;
        return res.status(200).json({
          ok: true, version: VERSION, receipt, month,
          toolFeeGBP: r2sum(mine.filter(x => x.counted)), mineSumGBP: r2sum(mine),
          mine, orphanFees
        });
      } catch (e) { return res.status(200).json({ ok: false, version: VERSION, error: String(e && e.message || e) }); }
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

    if (action === 'supplies') {
      const raw = await ghGet(SUPPLIES_FILE);
      const hasFile = raw.json && Array.isArray(raw.json.variants) && raw.json.variants.length;
      const base = hasFile ? raw.json : defaultSupplies();
      // already chained? serve as-is
      if (base.schema === 2 && Array.isArray(base.catalog)) {
        return res.status(200).json({ ok: true, version: VERSION, supplies: base });
      }
      // old-shape on disk -> one-time migration. Back the old file up first (undo), then write the chained version.
      const migrated = migrateSupplies(base);
      if (hasFile && GITHUB_TOKEN) {
        try { const bkp = await ghGet(SUPPLIES_BACKUP_FILE); if (!bkp.json) await ghPutRaw(SUPPLIES_BACKUP_FILE, raw.json, 'printer supplies backup (pre-chain)', null); } catch (e) {}
      }
      let out = migrated;
      if (GITHUB_TOKEN) {
        try {
          out = await ghUpdate(SUPPLIES_FILE, cur => {
            const b = (cur && Array.isArray(cur.variants) && cur.variants.length) ? cur : defaultSupplies();
            return migrateSupplies(b);   // idempotent: if another call already migrated, keeps it
          }, 'printer supplies migrate to catalog', defaultSupplies());
        } catch (e) {}
      }
      return res.status(200).json({ ok: true, version: VERSION, supplies: out });
    }
    if (action === 'save-supplies') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const s = body.supplies || body;
      if (!s || !Array.isArray(s.variants)) return res.status(400).json({ ok: false, error: 'supplies_missing' });
      await ghUpdate(SUPPLIES_FILE, () => migrateSupplies(s), 'printer supplies', {});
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

    // ----- Paper roll log: list all rolls + the current open roll per paper (for the Settings "Paper rolls" card) -----
    if (action === 'rolls-log') {
      const log = await ghReadObj(ROLL_LOG_FILE) || { rolls: [], trackingStart: null };
      log.rolls = Array.isArray(log.rolls) ? log.rolls : [];
      return res.status(200).json({ ok: true, version: VERSION, log });
    }

    // ----- Mark a NEW roll of a paper (MQ/SP/CW). Closes the current open roll (real £/m = its price ÷ its prints,
    //        trues up its orders incl. a closed previous month), then opens a new roll whose estimate = that real rate.
    //        First roll of a paper (no prior): seeds the estimate from the price + metres you pass. -----
    if (action === 'roll-new') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const paper = String(body.paper || '').toUpperCase();
      if (!['MQ', 'SP', 'CW'].includes(paper)) return res.status(400).json({ ok: false, error: 'bad_paper' });
      const today = londonDate();
      const [settings0, supplies0, log0] = await Promise.all([ghReadObj(SETTINGS_FILE), ghReadObj(SUPPLIES_FILE), ghReadObj(ROLL_LOG_FILE)]);
      const settings = settings0 || defaultSettings(null);
      const supplies = (supplies0 && Array.isArray(supplies0.variants) && supplies0.variants.length) ? supplies0 : defaultSupplies();
      const paperRec = (settings.papers || []).find(p => p.code === paper) || {};
      const settingsPrice = Number(paperRec.rollPrice) || 0;
      const settingsMetres = Number(paperRec.rollMeters) || 0;
      const rolls = Array.isArray(log0 && log0.rolls) ? log0.rolls : [];
      const byStart = (a, b) => String(a.startDate).localeCompare(String(b.startDate));
      const open = rolls.filter(r => r.paper === paper && r.status === 'open').sort(byStart).pop() || null;
      const lastClosed = rolls.filter(r => r.paper === paper && r.status === 'closed').sort(byStart).pop() || null;
      const seedPrice = (body.price != null && body.price !== '') ? Number(body.price) : settingsPrice;
      const seedMetres = (body.metres != null && body.metres !== '') ? Number(body.metres) : settingsMetres;

      let closeInfo = null, newEstRate = 0, newPrice = settingsPrice;
      if (open) {
        const realM = await rollPrintMetres(paper, open.startDate, today, settings, supplies);
        const realRate = (realM > 0 && Number(open.price) > 0) ? (Number(open.price) / realM) : (Number(open.estRate) || 0);
        closeInfo = { id: open.id, realRate: r2(realRate), realMetres: r2(realM), span: monthsBetween(open.startDate, today) };
        newEstRate = realRate;                                  // the new roll runs at the previous roll's real rate
        newPrice = settingsPrice > 0 ? settingsPrice : Number(open.price) || 0;
      } else if (lastClosed && Number(lastClosed.realRate) > 0) {
        newEstRate = Number(lastClosed.realRate);
        newPrice = settingsPrice > 0 ? settingsPrice : Number(lastClosed.price) || 0;
      } else {
        newEstRate = (seedPrice > 0 && seedMetres > 0) ? (seedPrice / seedMetres) : 0;   // very first roll of this paper
        newPrice = seedPrice > 0 ? seedPrice : settingsPrice;
      }
      const newRoll = {
        id: uid('rl'), paper, startDate: today, startTs: new Date().toISOString(),
        price: r2(newPrice), estRate: r2(newEstRate), status: 'open',
        seedMetres: (!open && !lastClosed) ? r2(seedMetres) : null
      };
      await ghUpdate(ROLL_LOG_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {}; cur.rolls = Array.isArray(cur.rolls) ? cur.rolls : [];
        if (!cur.trackingStart) cur.trackingStart = today;
        if (closeInfo) { const o = cur.rolls.find(r => r.id === closeInfo.id); if (o) { o.status = 'closed'; o.closeDate = today; o.closeTs = new Date().toISOString(); o.realRate = closeInfo.realRate; o.realMetres = closeInfo.realMetres; } }
        cur.rolls.push(newRoll);
        return cur;
      }, `printer roll-new ${paper}`, { rolls: [], trackingStart: today });
      // true-up any closed month the just-finished roll touched
      const refrozen = [];
      if (closeInfo) { for (const mk of closeInfo.span) { try { if (await refreezeMonthIfClosed(mk)) refrozen.push(mk); } catch (e) {} } }
      return res.status(200).json({ ok: true, version: VERSION, paper, newRoll, closed: closeInfo ? { realRate: closeInfo.realRate, realMetres: closeInfo.realMetres } : null, refrozen });
    }

    // ----- Undo a roll entry (misclick). Removes it and re-opens the roll it had closed, if any. -----
    if (action === 'roll-undo') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req); const id = String(body.id || '');
      const next = await ghUpdate(ROLL_LOG_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : { rolls: [] }; cur.rolls = Array.isArray(cur.rolls) ? cur.rolls : [];
        const idx = cur.rolls.findIndex(r => r.id === id); if (idx < 0) return cur;
        const removed = cur.rolls[idx];
        const pred = cur.rolls.find(r => r.paper === removed.paper && r.status === 'closed' && r.closeDate === removed.startDate);
        if (pred) { pred.status = 'open'; delete pred.closeDate; delete pred.closeTs; delete pred.realRate; delete pred.realMetres; }
        cur.rolls.splice(idx, 1);
        return cur;
      }, `printer roll-undo ${id}`, { rolls: [], trackingStart: null });
      return res.status(200).json({ ok: true, version: VERSION, log: next });
    }

    if (action === 'monthly' || action === 'monthly-run') {
      const month = action === 'monthly-run' ? prevMonthKey() : (q.month || londonDate().slice(0, 7));
      const [snaps, settings0, orders, rolls, supplies0, densMap0, rollLog0] = await Promise.all([
        ghReadArr(SNAP_FILE), ghReadObj(SETTINGS_FILE), ghReadArr(ORDERS_FILE), ghReadArr(ROLLS_FILE), ghReadObj(SUPPLIES_FILE), ghReadObj(DENSITY_FILE), ghReadObj(ROLL_LOG_FILE)
      ]);
      let settings = settings0;
      if (!settings) { settings = defaultSettings(snaps[snaps.length - 1] || null); }
      const supplies = (supplies0 && Array.isArray(supplies0.variants) && supplies0.variants.length) ? supplies0 : defaultSupplies();
      const densMap = densMap0 || {};
      // auto-pull Shopify + Etsy orders of the month; keep only internal saved orders (client orders come from the platforms)
      const variantByKey = {}; for (const v of (supplies.variants || [])) variantByKey[v.key] = v;
      const pulled = await pullMonthOrders(month, variantByKey);
      const internalSaved = (orders || []).filter(o => o && o.internal);
      const allOrders = pulled.orders.concat(internalSaved);
      for (const o of allOrders) { if (o && densMap[o.id]) { o.density = densMap[o.id]; o._densSet = true; } }   // apply Mae's saved per-order density
      const report = computeMonthly(month, snaps, settings, allOrders, rolls, supplies, rollLog0 || {});
      report.pull = { shopOk: pulled.shopOk, etsyOk: pulled.etsyOk };
      report.notes = Array.from(new Set((report.notes || []).concat(pulled.notes)));

      if (action === 'monthly-run') {
        const summary = Object.assign({ ranAt: month, shouldEmail: report.orderCount > 0, generatedAt: new Date().toISOString() }, report);
        await ghUpdate(MONTHLY_FILE, () => summary, `printer monthly ${month}`, {});
        return res.status(200).json({ ok: true, version: VERSION, wrote: true, month, shouldEmail: summary.shouldEmail });
      }

      const liveOk = pulled.shopOk && pulled.etsyOk;
      if (liveOk) {
        // freeze this month to GitHub (totals + per-order detail + density) so it never shows blank later
        const frozen = Object.assign({ month, frozenAt: new Date().toISOString() }, report);
        try { await ghUpdate(monthFilePath(month), () => frozen, `printer month snapshot ${month}`, {}); } catch (e) {}
        report.saved = true;
        return res.status(200).json({ ok: true, version: VERSION, report });
      }
      // a platform pull failed -> show the saved frozen snapshot instead of blank/incomplete totals
      const saved = await ghReadObj(monthFilePath(month));
      if (saved && saved.totals) {
        saved.servedFrom = 'saved';
        saved.notes = Array.from(new Set((saved.notes || []).concat(['Showing the saved snapshot for this month — a live pull just failed, so these are the last good totals.'])));
        return res.status(200).json({ ok: true, version: VERSION, report: saved });
      }
      return res.status(200).json({ ok: true, version: VERSION, report });   // no snapshot yet -> live totals with the warning banner
    }

    // ----- Revenue tab — "Money in": per-order income + fees + carrier + tracking + manual costs + month totals -----
    // Income (E = money kept = received − refunded), platform fees (F, FX-converted to £), carrier and tracking come
    // from our own Shopify/Etsy pull (keeps Collective — the money still came in). Cost (H) is reused from the cost side.
    // Shipping / cost of collection / customs / dispatch date / sold-by-supplier / manual fee are entered by hand and
    // stored in REVENUE_FILE. Profit = E − F − H − shipping − collection − customs.
    // Refunds: a fully-refunded order (E = 0) is EXCLUDED when its tracking is shared with another order (a cancel &
    // re-buy where the label was reused) or when it never shipped; a refund with its own tracking that really shipped
    // stays as a loss. Partial refunds keep what was left.
    if (action === 'revenue-month') {
      const month = q.month || londonDate().slice(0, 7);
      const rev0 = await ghReadObj(REVENUE_FILE) || {};
      const fc = frozenCostsForMonth(rev0, month);           // closed month: freeze cost only, everything else live
      const report = await computeRevenueMonth(month, fc ? fc.costs : null);
      if (fc) { report.frozen = true; report.closedAt = fc.closedAt; }
      return res.status(200).json({ ok: true, version: VERSION, report });
    }

    // ----- close-check: the month's reminder list + the density hard-gate (no writes) -----
    if (action === 'close-check') {
      const month = q.month || londonDate().slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ ok: false, error: 'month_missing' });
      const check = await closeCheckForMonth(month);
      return res.status(200).json({ ok: true, version: VERSION, month, check });
    }

    // POST ?action=save-vinted { month, value } -> save the month's Vinted income + stamp today, so the close-month
    //   "Vinted" box goes green the same day it's entered (without having to close the month first).
    if (action === 'save-vinted') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const month = String(body.month || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ ok: false, error: 'month_missing' });
      const value = r2(Number(body.value) || 0);
      const stamp = londonDate().slice(0, 10);
      await ghUpdate(MONEYOUT_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        cur.vinted = cur.vinted || {}; cur.vintedDate = cur.vintedDate || {};
        cur.vinted[month] = value; cur.vintedDate[month] = stamp;
        return cur;
      }, `printer save vinted ${month}=${value}`, { months: {}, vinted: {}, vintedDate: {} });
      return res.status(200).json({ ok: true, version: VERSION, month, value, date: stamp });
    }

    // ----- Close the month (unified): freeze the per-order COST only; keep everything else live. Also saves the
    //        Money-out rows + Vinted and a Net snapshot for the year view. Density is the one hard gate. -----
    if (action === 'close-month') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req); const month = String(body.month || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ ok: false, error: 'month_missing' });
      // Two hard blocks: every P7500 order needs its density, and every refund must be reviewed (ticked) first.
      const check = await closeCheckForMonth(month);
      if (check.densityMissing.length && !body.force) {
        return res.status(200).json({ ok: false, error: 'density_missing', version: VERSION, check });
      }
      if (check.refundsUnchecked && check.refundsUnchecked.length) {
        return res.status(200).json({ ok: false, error: 'refunds_unchecked', version: VERSION, check });
      }
      // #4: both month-end uploads (Shopify label costs + Royal Mail files) must be confirmed first — no loose ends.
      if (!check.labelsUploaded || !check.rmFilesUploaded) {
        return res.status(200).json({ ok: false, error: 'uploads_unconfirmed', version: VERSION, check });
      }
      // Money in: freeze the per-order cost (COGS) only — the rest stays live.
      // If the month is ALREADY closed (e.g. closing again just to update Vinted), KEEP the cost frozen at its
      // original value — never re-freeze at today's (maybe higher) prices. Re-open first to refresh the cost.
      const rev0 = await ghReadObj(REVENUE_FILE) || {};
      const existing = frozenCostsForMonth(rev0, month);
      let costs, closedAt;
      if (existing) { costs = existing.costs; closedAt = existing.closedAt || new Date().toISOString(); }
      else {
        const snap = await computeRevenueMonth(month);
        costs = {}; for (const r of (snap.rows || [])) { if (r && r.id) costs[r.id] = r2(Number(r.cost) || 0); }
        closedAt = new Date().toISOString();
      }
      await ghUpdate(REVENUE_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        cur.fields = cur.fields || {}; cur.manualRows = cur.manualRows || {}; cur.costFrozen = cur.costFrozen || {};
        cur.costFrozen[month] = { closedAt, costs };
        if (cur.frozen) delete cur.frozen[month];   // drop any legacy full-snapshot for this month
        return cur;
      }, `printer close month ${month} (freeze costs)`, { fields: {}, manualRows: {}, costFrozen: {} });
      // Money out: save the month's rows (if sent), store the Vinted total, mark closed.
      const vinted = r2(Number(body.vinted) || 0);
      const moRows = Array.isArray(body.rows) ? body.rows : null;
      await ghUpdate(MONEYOUT_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        cur.months = cur.months || {}; cur.vinted = cur.vinted || {}; cur.vintedDate = cur.vintedDate || {};
        cur.vinted[month] = vinted;
        cur.vintedDate[month] = londonDate().slice(0, 10);   // stamp the close day so the Vinted box shows green same-day
        if (moRows) cur.months[month] = Object.assign({}, cur.months[month], { rows: moRows });
        cur.months[month] = Object.assign({}, cur.months[month], { closedAt });
        return cur;
      }, `printer close month ${month} (money out + vinted)`, { months: {}, vinted: {}, snapshots: {} });
      // Net snapshot (Money in with frozen cost − Money out) for the fast year view.
      let etsyListing = 0; try { const x = await etsyRevenueAndFees(month); etsyListing = Number(x.breakdown.listingFeesGBP) || 0; } catch (e) {}
      let moneyIn = 0; try { moneyIn = await moneyInProfitFor(month); } catch (e) {}
      const mo0 = await ghReadObj(MONEYOUT_FILE) || {};
      const savedRows = (mo0.months && mo0.months[month] && Array.isArray(mo0.months[month].rows)) ? mo0.months[month].rows : moneyoutRowsForMonth(mo0, month).rows;
      const moneyOut = r2(moneyoutSum(savedRows) + etsyListing);
      const net = r2(moneyIn - moneyOut);
      await ghUpdate(MONEYOUT_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {}; cur.snapshots = cur.snapshots || {};
        cur.snapshots[month] = { moneyIn, moneyOut, net, etsyListing: r2(etsyListing), vinted, closedAt };
        return cur;
      }, `printer close month ${month} (net snapshot)`, { months: {}, vinted: {}, snapshots: {} });
      return res.status(200).json({ ok: true, version: VERSION, closed: true, month, closedAt, vinted, moneyIn, moneyOut, net });
    }

    // ----- Re-open a closed month -> drop the frozen cost + net snapshot, fully live/editable again -----
    if (action === 'reopen-month') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req); const month = String(body.month || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ ok: false, error: 'month_missing' });
      await ghUpdate(REVENUE_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        cur.costFrozen = cur.costFrozen || {}; delete cur.costFrozen[month];
        if (cur.frozen) delete cur.frozen[month];
        return cur;
      }, `printer reopen month ${month}`, { fields: {}, manualRows: {}, costFrozen: {} });
      await ghUpdate(MONEYOUT_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        if (cur.months && cur.months[month]) delete cur.months[month].closedAt;
        if (cur.snapshots) delete cur.snapshots[month];
        return cur;
      }, `printer reopen month ${month} (money out)`, { months: {}, vinted: {}, snapshots: {} });
      return res.status(200).json({ ok: true, version: VERSION, reopened: true, month });
    }

    // ===================== MONEY OUT =====================
    // GET  ?action=moneyout-month&month=YYYY-MM  -> the month's expense rows (carried forward if unsaved) + the live
    //       Etsy listing-fees auto row + the Money-in Total profit (for Net) + the saved Vinted total.
    if (action === 'moneyout-month') {
      const month = q.month || londonDate().slice(0, 7);
      if (!MONTH_RE.test(month)) return res.status(400).json({ ok: false, error: 'month_missing' });
      const mo = await ghReadObj(MONEYOUT_FILE) || {};
      const info = moneyoutRowsForMonth(mo, month);
      let etsyListing = 0, etsyErr = '';
      try { const x = await etsyRevenueAndFees(month); etsyListing = Number(x.breakdown.listingFeesGBP) || 0; if (x.breakdown.error) etsyErr = x.breakdown.error; }
      catch (e) { etsyErr = String(e && e.message || e); }
      let moneyInProfit = 0, moneyInErr = '';
      try { moneyInProfit = await moneyInProfitFor(month); } catch (e) { moneyInErr = String(e && e.message || e); }
      const vinted = (mo.vinted && mo.vinted[month] != null) ? r2(Number(mo.vinted[month])) : null;
      return res.status(200).json({
        ok: true, version: VERSION, month, rows: info.rows, saved: info.saved, closedAt: info.closedAt,
        etsyListingFees: r2(etsyListing), etsyErr, moneyInProfit, moneyInErr, vinted
      });
    }
    // GET ?action=rm-test  -> probe the Royal Mail Click & Drop API: list orders AND pull one order's full detail,
    // so we can see whether the docket (Sales order number) + cost/tracking live in the API (read-only diagnostic).
    if (action === 'rm-test') {
      const key = process.env.ROYALMAIL_API_KEY || '';
      if (!key) return res.status(200).json({ ok: false, error: 'no_key', hint: 'Set ROYALMAIL_API_KEY in Vercel env vars.' });
      const base = 'https://api.parcel.royalmail.com/api/v1';
      const H = { 'Authorization': key, 'Accept': 'application/json' };
      async function get(path) {
        try { const r = await fetch(base + path, { headers: H }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {} return { status: r.status, json: j, text: j ? null : t.slice(0, 800) }; }
        catch (e) { return { fetchError: String((e && e.message) || e) }; }
      }
      const out = {};
      // 1) list orders
      const list = await get('/orders');
      out.list = { status: list.status };
      const arr = list.json && (Array.isArray(list.json) ? list.json : (Array.isArray(list.json.orders) ? list.json.orders : null));
      if (arr && arr.length) { out.list.count = arr.length; out.list.firstOrderKeys = Object.keys(arr[0]); out.list.firstOrder = arr[0]; }
      else out.list.body = list.json || list.text;
      // 2) full detail of the first order — look for docket / manifest / tracking / cost
      const firstId = (arr && arr[0]) ? (arr[0].orderIdentifier != null ? arr[0].orderIdentifier : (arr[0].orderId != null ? arr[0].orderId : arr[0].id)) : null;
      if (firstId != null) {
        const det = await get('/orders/' + encodeURIComponent(firstId));
        out.detail = { endpoint: '/orders/' + firstId, status: det.status };
        const dj = det.json;
        const dOrder = Array.isArray(dj) ? dj[0] : (dj && Array.isArray(dj.orders) ? dj.orders[0] : dj);
        if (dOrder && typeof dOrder === 'object') { out.detail.keys = Object.keys(dOrder); out.detail.order = dOrder; }
        else out.detail.body = det.json || det.text;
      }
      return res.status(200).json({ ok: true, version: VERSION, results: out });
    }
    // POST ?action=rm-parse  { text }  -> parse a Royal Mail invoice PDF's extracted text into structured lines.
    if (action === 'rm-parse') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const text = String(body.text || '');
      if (!text.trim()) return res.status(400).json({ ok: false, error: 'text_missing', hint: 'POST { text } — the invoice PDF text.' });
      const parsed = parseRmInvoice(text);
      return res.status(200).json({ ok: true, version: VERSION, parsed });
    }
    // POST ?action=rm-store-invoice  { text }  -> the Apps Script reads the weekly invoice PDF from Gmail, extracts its
    //   text, and posts it here. We parse it and keep it, keyed by invoice number, so at month-end Mae only uploads the xls.
    if (action === 'rm-store-invoice') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const text = String(body.text || '');
      if (!text.trim()) return res.status(400).json({ ok: false, error: 'text_missing', hint: 'POST { text } — the invoice PDF text.' });
      const parsed = parseRmInvoice(text);
      if (!parsed.summary || !parsed.summary.shippingLines) return res.status(200).json({ ok: false, error: 'no_shipping_lines', hint: 'Could not find any docket lines in this PDF text.' });
      const month = rmInvoiceMonth(parsed);
      const key = String(parsed.invoiceNumber || ('inv-' + String(parsed.invoiceDate || '').replace(/\W+/g, '') + '-' + (parsed.summary.dockets[0] || 'x')));
      let stored = null;
      await ghUpdate(RM_INVOICES_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {}; cur.invoices = cur.invoices || {};
        stored = {
          invoiceNumber: parsed.invoiceNumber || null, invoiceDate: parsed.invoiceDate || null, month: month || null,
          totalDue: parsed.totalDue, shippingTotal: parsed.summary.shippingTotal, customsTotal: parsed.summary.customsTotal,
          dockets: parsed.summary.dockets, parsed, storedAt: new Date().toISOString()
        };
        cur.invoices[key] = stored;
        return cur;
      }, `printer rm invoice ${key}`, { invoices: {} });
      return res.status(200).json({ ok: true, version: VERSION, stored: { key, invoiceNumber: stored.invoiceNumber, month: stored.month, totalDue: stored.totalDue, dockets: stored.dockets.length } });
    }
    // GET ?action=rm-stored-invoices&month=YYYY-MM  -> list the invoices read from Gmail (for the month, plus a total count).
    if (action === 'rm-stored-invoices') {
      const month = String(q.month || '').slice(0, 7);
      const store = await ghReadObj(RM_INVOICES_FILE) || {};
      const all = Object.entries(store.invoices || {}).map(([key, v]) => ({ key, invoiceNumber: v.invoiceNumber, invoiceDate: v.invoiceDate, month: v.month, totalDue: v.totalDue, shippingTotal: v.shippingTotal, customsTotal: v.customsTotal, dockets: (v.dockets || []).length, storedAt: v.storedAt }));
      const forMonth = month ? all.filter(x => x.month === month || !x.month) : all;
      return res.status(200).json({ ok: true, version: VERSION, month: month || null, invoices: forMonth, total: all.length });
    }
    // POST ?action=rm-ingest  { month, invoiceText, rows }
    //   invoiceText = text of the weekly Royal Mail invoice PDF (docket + cost + customs)
    //   rows        = the ManifestedOrdersReport xls rows the page parsed, each:
    //                 { channel, channelRef, docket, weight, service, tracking, country }
    //                 channelRef = the order (#1702 / Etsy receipt), docket = "Sales order number", weight = "Weight (kg)".
    // Joins invoice docket -> xls rows by docket, splits each docket's shipping cost across its orders by weight,
    // matches channelRef -> the month's order (so we can save shipping per order), and sums customs into one lump.
    // Returns a plan to confirm; it writes nothing.
    if (action === 'rm-ingest') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const month = String(body.month || '').slice(0, 7);
      const invoiceText = String(body.invoiceText || '');
      const rows = Array.isArray(body.rows) ? body.rows : [];
      if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ ok: false, error: 'month_missing' });

      // Invoice source: an uploaded PDF's text, OR the invoices already read from Gmail and stored for this month.
      let invList = [];
      if (invoiceText.trim()) {
        invList = [parseRmInvoice(invoiceText)];
      } else {
        const store = await ghReadObj(RM_INVOICES_FILE) || {};
        invList = Object.values(store.invoices || {}).filter(v => v && v.parsed && (v.month === month || !v.month)).map(v => v.parsed);
        if (!invList.length) return res.status(200).json({ ok: true, version: VERSION, assignments: [], unmatchedDockets: [], unmatchedOrders: [], customs: { total: 0, lines: [] }, shippingTotal: 0, dockets: [], invoiceNumber: null, invoiceDate: null, totalDue: null, noInvoices: true });
      }

      // 1) invoice: total shipping cost per docket (a docket can have >1 service line — sum them), across all invoices
      const costByDocket = {};
      const metaByDocket = {};   // #2b: per-docket date / country / weight from the invoice, so an UNMATCHED docket still shows enough to place it by hand
      for (const parsed of invList) for (const l of parsed.lines) {
        if (l.kind !== 'shipping') continue;
        costByDocket[l.docket] = r2((costByDocket[l.docket] || 0) + (Number(l.cost != null ? l.cost : l.net) || 0));
        if (!metaByDocket[l.docket]) metaByDocket[l.docket] = { postingDate: l.postingDate || '', country: l.country || '', weight: Number(l.weightKg) || 0 };
      }

      // 2) xls: group order-rows by docket (Sales order number)
      const platformOf = ch => (/etsy/i.test(String(ch || '')) ? 'etsy' : 'shopify');
      const rowsByDocket = {};
      for (const r of rows) {
        const dk = String(r.docket || '').trim(); if (!dk) continue;
        (rowsByDocket[dk] = rowsByDocket[dk] || []).push({
          channel: String(r.channel || ''), channelRef: String(r.channelRef || '').trim(),
          platform: platformOf(r.channel), weight: Number(r.weight) || 0,
          service: String(r.service || ''), tracking: String(r.tracking || ''), country: String(r.country || '')
        });
      }

      // 3) the month's orders, so we can map channelRef -> a real order id (and warn when there's no match)
      const rev0 = await ghReadObj(REVENUE_FILE) || {}; const fcIng = frozenCostsForMonth(rev0, month);
      const rep = await computeRevenueMonth(month, fcIng ? fcIng.costs : null);
      const normKey = (plat, ref) => plat + ':' + String(ref || '').replace(/[^0-9a-z]/gi, '').toLowerCase();
      const orderByKey = {};
      for (const r of (rep.rows || [])) orderByKey[normKey(r.platform, r.orderNo)] = { id: r.id, orderNo: r.orderNo, platform: r.platform, existingShip: Number(r.shipping) || 0, sig: r.sig || null };
      // #2b: the month's real orders, so the page can offer an "assign to order" picker for any docket the manifest didn't cover.
      const candidates = (rep.rows || []).filter(r => r && !r.manual && r.platform && r.orderNo).map(r => ({ id: r.id, orderNo: r.orderNo, platform: r.platform, customer: r.customer || '', country: r.country || '', shipping: r2(Number(r.shipping) || 0), invoiced: r2(Number(r.invoiced) || 0), tracking: r.tracking || '' }));

      // 4) split each invoice docket across its xls order-rows by weight; match to a real order
      const assignments = [], unmatchedDockets = [], unmatchedOrders = [];
      for (const docket of Object.keys(costByDocket)) {
        const cost = costByDocket[docket];
        const drows = rowsByDocket[docket] || [];
        if (!drows.length) { const md = metaByDocket[docket] || {}; const dm = rmPostingMonth(md.postingDate); unmatchedDockets.push({ docket, cost, postingDate: md.postingDate || '', country: md.country || '', weight: md.weight || 0, month: dm, inMonth: dm ? (dm === month) : null }); continue; }
        const totalW = drows.reduce((a, x) => a + (x.weight > 0 ? x.weight : 0), 0);
        const n = drows.length;
        drows.forEach((x, idx) => {
          const share = totalW > 0 ? cost * ((x.weight > 0 ? x.weight : 0) / totalW) : cost / n;
          const hit = orderByKey[normKey(x.platform, x.channelRef)];
          const base = { docket, channelRef: x.channelRef, platform: x.platform, weight: x.weight, country: x.country, service: x.service, shipping: r2(share) };
          if (hit) assignments.push(Object.assign(base, { id: hit.id, orderNo: hit.orderNo, existingShip: hit.existingShip, sig: hit.sig || null }));
          else unmatchedOrders.push(base);
        });
        // rounding: push any penny drift onto the largest matched share for this docket
        const mine = assignments.filter(a => a.docket === docket);
        if (mine.length) {
          const got = r2(mine.reduce((a, x) => a + x.shipping, 0)) + r2(unmatchedOrders.filter(u => u.docket === docket).reduce((a, x) => a + x.shipping, 0));
          const drift = r2(cost - got);
          if (Math.abs(drift) >= 0.01) { const big = mine.reduce((a, b) => (b.shipping > a.shipping ? b : a)); big.shipping = r2(big.shipping + drift); }
        }
      }

      const customsLines = [];
      for (const parsed of invList) for (const l of parsed.lines) { if (l.kind === 'customs') customsLines.push({ desc: l.desc, net: r2(Number(l.cost != null ? l.cost : l.net) || 0), senderRef: l.senderRef || '' }); }
      const customsTotal = r2(customsLines.reduce((a, x) => a + x.net, 0));

      return res.status(200).json({
        ok: true, version: VERSION,
        invoiceNumber: invList.map(p => p.invoiceNumber).filter(Boolean).join(', ') || null,
        invoiceDate: (invList[0] && invList[0].invoiceDate) || null,
        totalDue: r2(invList.reduce((a, p) => a + (Number(p.totalDue) || 0), 0)),
        invoiceCount: invList.length,
        assignments, unmatchedDockets, unmatchedOrders, candidates,
        customs: { total: customsTotal, lines: customsLines },
        shippingTotal: r2(invList.reduce((a, p) => a + (Number(p.summary && p.summary.shippingTotal) || 0), 0)),
        dockets: Array.from(new Set([].concat.apply([], invList.map(p => (p.summary && p.summary.dockets) || []))))
      });
    }
    // POST ?action=moneyout-add-row  { month, row }  -> upsert ONE Money-out row by id (race-safe).
    // Used by the invoices tab to drop the Royal Mail customs lump into Money out without touching the other rows.
    if (action === 'moneyout-add-row') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const month = String(body.month || '').slice(0, 7);
      const row = body.row || {};
      if (!MONTH_RE.test(month)) return res.status(400).json({ ok: false, error: 'month_missing' });
      if (!row.id) return res.status(400).json({ ok: false, error: 'id_missing' });
      await ghUpdate(MONEYOUT_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        cur.months = cur.months || {};
        const info = moneyoutRowsForMonth(cur, month);
        const rows = info.rows.slice();
        const TYPES2 = ['fixed', 'variable', 'oneoff', 'installment', 'scheduled'];
        const clean = { id: String(row.id), name: String(row.name || '').slice(0, 80), amount: r2(Number(row.amount) || 0), pb: (row.pb === 'personal' ? 'personal' : 'business'), type: (TYPES2.indexOf(row.type) >= 0 ? row.type : 'oneoff') };
        if (row.info) clean.info = String(row.info).slice(0, 120);
        if (clean.type === 'variable') clean.variablePending = false;
        if (row.highlight) clean.highlight = true;
        const i = rows.findIndex(x => x && x.id === clean.id);
        if (i >= 0) rows[i] = Object.assign({}, rows[i], clean); else rows.push(clean);
        cur.months[month] = Object.assign({}, cur.months[month] || {}, { rows });
        return cur;
      }, `printer moneyout add row ${month} ${row.id}`, { months: {} });
      return res.status(200).json({ ok: true, version: VERSION, saved: true, id: row.id });
    }

    // POST ?action=shopify-charges-plan  { month, rows }  -> read a Shopify billing "charges export" CSV
    // (rows = array of {header:value} objects, parsed on the page). Classify each line by Charge category:
    //   shipping_fee -> ignore (already in each order's postage) · duties_fee -> duty · subscription/plan -> plan
    //   (duty + plan go together into the "Extras shopify" row) · application_fee -> an App (its own Money-out
    //   row; £0 ignored, new added, already-in-month-at-another-price asked) · anything else non-zero -> asked.
    // Returns a plan the page shows BEFORE anything is written. Nothing is saved here.
    if (action === 'shopify-charges-plan') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const rows = Array.isArray(body.rows) ? body.rows : [];
      const selMonth = String(body.selectedMonth || body.month || '').slice(0, 7);
      const norm = s => String(s == null ? '' : s).trim();
      const key = s => norm(s).toLowerCase().replace(/[^a-z0-9]/g, '');
      const toNum = v => Number(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')) || 0;
      const getF = (o, names) => { for (const k of Object.keys(o)) { if (names.indexOf(key(k)) >= 0) return o[k]; } return ''; };
      // --- "Mes vencido": a Shopify bill belongs to the month BEFORE its bill date. Work out the bill month (from the
      //     bill date the page read, else from the latest charge date in the rows), subtract one month, and apply
      //     EVERYTHING to that month — ignoring the UI's selected month, so a bill dropped on the wrong month still lands right.
      let billMonth = '';
      if (/^\d{4}-\d{2}/.test(String(body.billDate || ''))) billMonth = String(body.billDate).slice(0, 7);
      if (!billMonth) { let mx = ''; for (const o of rows) { if (!o || typeof o !== 'object') continue; const d = norm(getF(o, ['date', 'chargedate', 'billingdate'])); const mk = /^\d{4}-\d{2}/.test(d) ? d.slice(0, 7) : ''; if (mk && mk > mx) mx = mk; } billMonth = mx; }
      let monthGuessed = false;
      let month = prevMonthYm(billMonth);
      if (!month) { month = selMonth; monthGuessed = true; billMonth = ''; }
      if (!MONTH_RE.test(month)) return res.status(400).json({ ok: false, error: 'month_undetermined' });
      function classify(cat) {
        const c = key(cat);
        if (c.indexOf('shipping') >= 0) return 'shipping';
        if (c.indexOf('dut') >= 0) return 'duty';
        if (c.indexOf('subscription') >= 0 || c.indexOf('plan') >= 0) return 'plan';
        if (c.indexOf('application') >= 0) return 'app';
        return 'unknown';
      }
      let dutyTotal = 0, planTotal = 0; const appMap = {}; const unknowns = [];
      let usedRows = 0; let shipRowsTotal = 0, shipRowsCount = 0;
      // The whole bill is ONE billing cycle -> one "mes vencido", so we keep every row (no per-row month filter).
      for (const o of rows) {
        if (!o || typeof o !== 'object') continue;
        usedRows++;
        const cat = getF(o, ['chargecategory', 'category']);
        const amt = toNum(getF(o, ['amount']));
        const appName = norm(getF(o, ['app', 'appname']));
        const desc = norm(getF(o, ['description', 'desc']));
        const kind = classify(cat);
        if (kind === 'shipping') { shipRowsTotal += amt; shipRowsCount++; continue; }
        if (kind === 'duty') { dutyTotal += amt; continue; }
        if (kind === 'plan') { planTotal += amt; continue; }
        if (kind === 'app') {
          const nm = appName || desc || 'Shopify app';
          const kk = key(nm);
          if (!appMap[kk]) appMap[kk] = { name: nm, amount: 0 };
          appMap[kk].amount += amt;
          continue;
        }
        if (Math.abs(amt) > 0.005) unknowns.push({ category: norm(cat), desc: desc || norm(cat), amount: r2(amt) });
      }
      dutyTotal = r2(dutyTotal); planTotal = r2(planTotal);
      const extrasTotal = r2(dutyTotal + planTotal);
      const mo = await ghReadObj(MONEYOUT_FILE) || {};
      const existRows = moneyoutRowsForMonth(mo, month).rows || [];
      const byName = {}; existRows.forEach(r => { byName[key(r.name)] = r; });
      const extrasExisting = byName[key('Extras shopify')];
      const appsToAdd = [], appsChanged = [], appsSame = [];
      Object.keys(appMap).forEach(kk => {
        const a = appMap[kk]; a.amount = r2(a.amount);
        if (Math.abs(a.amount) <= 0.005) return; // £0 app -> ignore
        const ex = byName[kk];
        if (!ex) appsToAdd.push({ name: a.name, amount: a.amount });
        else if (Math.abs((Number(ex.amount) || 0) - a.amount) > 0.005) appsChanged.push({ name: a.name, oldAmount: r2(Number(ex.amount) || 0), newAmount: a.amount, id: ex.id });
        else appsSame.push({ name: a.name, amount: a.amount });
      });
      // --- Shipping reconciliation: the bill's labels (count + total) vs the shipping already entered in Money in for
      //     this month. We do NOT add shipping here (it is already on each order) — we only check nothing is missing.
      const billShip = (body.billShip && typeof body.billShip === 'object') ? body.billShip : null;
      const billShipTotal = r2(billShip ? (Number(billShip.total) || 0) : shipRowsTotal);
      const billShipCount = Math.round(billShip ? (Number(billShip.count) || 0) : shipRowsCount);
      let haveShipTotal = 0, haveShipCount = 0;
      try { const rep = await computeRevenueMonth(month, null); const sh = (rep.rows || []).filter(r => r && r.platform === 'shopify' && (Number(r.shipping) || 0) > 0.005); haveShipCount = sh.length; haveShipTotal = r2(sh.reduce((a, r) => a + (Number(r.shipping) || 0), 0)); } catch (e) {}
      const shipDiff = r2(billShipTotal - haveShipTotal);
      const shipReconcile = { billTotal: billShipTotal, billCount: billShipCount, haveTotal: haveShipTotal, haveCount: haveShipCount,
        missingCount: Math.max(0, billShipCount - haveShipCount), diff: shipDiff,
        ok: (billShipCount > 0 ? (billShipCount === haveShipCount && Math.abs(shipDiff) <= 0.02) : (Math.abs(shipDiff) <= 0.02)) };
      return res.status(200).json({ ok: true, version: VERSION, month, billMonth, applyMonth: month, monthGuessed, usedRows, skippedMonth: 0,
        extras: { duty: dutyTotal, plan: planTotal, total: extrasTotal, existingAmount: extrasExisting ? r2(Number(extrasExisting.amount) || 0) : null, existingId: extrasExisting ? extrasExisting.id : null },
        appsToAdd, appsChanged, appsSame, unknowns, shipReconcile });
    }

    // POST ?action=supplies-read-invoice  { text }  -> Haiku reads a supplier invoice (any layout), extracts the
    // supplier + line items, and we match each item against the learned map (supplier+code/desc -> a Supplies
    // item + unit conversion). Returns a review plan. Nothing is saved here.
    if (action === 'supplies-read-invoice') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ ok: false, error: 'ANTHROPIC_API_KEY not set in Vercel' });
      const body = await readBody(req);
      const text = String(body.text || '').slice(0, 24000);
      if (!text.trim()) return res.status(400).json({ ok: false, error: 'text_missing' });
      const prompt = 'You are reading the plain text of ONE supplier invoice for a shop. Return ONLY JSON, no prose:\n'
        + '{"supplier":"<company name>","pricesIncludeVat":<true if the per-line prices already include VAT, false if VAT is added on top at the end>,"totalNet":<invoice net total GBP or 0>,"totalVat":<invoice VAT total GBP or 0>,"totalGross":<invoice gross/grand total GBP or 0>,"shippingTotal":<the delivery/carriage/postage/freight charge on this invoice in GBP as a number, 0 if there is none>,"items":[{"code":"<item/SKU code or empty>","description":"<item description>","qty":<number billed>,"lineTotal":<line total in GBP as a number, no symbol>,"totalUnits":<best estimate of the TOTAL base units this line covers>,"unitLabel":"<m or each>"}]}\n'
        + 'Rules: one entry per product line (ignore subtotals, VAT, page totals). qty = the quantity billed on that line. lineTotal = the money printed for that line in GBP (if the invoice shows ex-VAT and VAT is added separately at the end, use the ex-VAT line value and set pricesIncludeVat false; if the line prices already include VAT, use them and set pricesIncludeVat true).\n'
        + 'shippingTotal = any delivery / carriage / postage / freight / shipping charge billed on this invoice (same ex-VAT or inc-VAT basis as the lines; 0 if none). Do NOT put it in items — it goes only in shippingTotal.\n'
        + 'pricesIncludeVat / totalNet / totalVat / totalGross: read them from the invoice so VAT can be added back when needed. If the invoice clearly adds VAT at the end, pricesIncludeVat = false. If there is no VAT at all (zero-rated), pricesIncludeVat = true and totalVat = 0.\n'
        + 'totalUnits = how many base units the whole line represents, for matching to a stock list measured per metre or per each. If the description shows a size and a pack count (e.g. "48mm x 66m [36 rolls]"), multiply them (66 x 36 = 2376) and set unitLabel "m". If it is a simple count of pieces, totalUnits = the number of pieces and unitLabel "each". If unsure, set totalUnits = qty and unitLabel "each".\n'
        + 'If you cannot read it at all, return {"supplier":"","items":[]}.';
      const ar = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 1500, messages: [{ role: 'user', content: [{ type: 'text', text: prompt + '\n\nINVOICE TEXT:\n' + text }] }] })
      });
      const aj = await ar.json().catch(() => ({}));
      if (!ar.ok) return res.status(502).json({ ok: false, error: 'ai_' + ar.status + '_' + JSON.stringify(aj).slice(0, 160) });
      const out = ((aj.content || []).map(c => c.text || '').join('')) || '';
      let parsed = { supplier: '', items: [] };
      try { const jm = out.match(/\{[\s\S]*\}/); parsed = JSON.parse(jm ? jm[0] : out); } catch (e) {}
      const toNum = v => Number(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')) || 0;
      const supplier = String(parsed.supplier || '').trim();
      // VAT: Mae is not VAT-registered, so costs must be VAT-INCLUSIVE. If the invoice adds VAT on top
      // (pricesIncludeVat === false), multiply each line by the invoice's gross/net ratio (else 1.20 fallback).
      const pricesIncludeVat = (parsed.pricesIncludeVat !== false);
      const tNet = r2(toNum(parsed.totalNet)), tVat = r2(toNum(parsed.totalVat)), tGross = r2(toNum(parsed.totalGross));
      let vatMult = 1;
      if (!pricesIncludeVat) vatMult = (tNet > 0 && tGross > tNet) ? (tGross / tNet) : ((tNet > 0 && tVat > 0) ? (1 + tVat / tNet) : 1.20);
      const vat = { pricesIncludeVat, mult: Math.round(vatMult * 10000) / 10000, totalNet: tNet, totalVat: tVat, totalGross: tGross };
      const shippingTotal = r2(toNum(parsed.shippingTotal) * vatMult);   // #4: delivery/carriage, VAT-inclusive, spread across products on the page
      const items = (Array.isArray(parsed.items) ? parsed.items : []).map(it => ({
        code: String(it.code || '').trim(),
        description: String(it.description || '').trim(),
        qty: toNum(it.qty) || 1,
        lineTotal: r2(toNum(it.lineTotal) * vatMult),   // VAT-inclusive
        totalUnits: toNum(it.totalUnits) || (toNum(it.qty) || 1),
        unitLabel: (String(it.unitLabel || '').toLowerCase() === 'm') ? 'm' : 'each'
      })).filter(it => it.description || it.code);
      const [mapObj, supObj, settingsObj] = await Promise.all([ghReadObj(SUPPLIER_MAP_FILE), ghGet(SUPPLIES_FILE), ghReadObj(SETTINGS_FILE)]);
      const maps = (mapObj && mapObj.maps) || {};
      const sup = (supObj.json && supObj.json.schema === 2 && Array.isArray(supObj.json.catalog)) ? supObj.json
        : migrateSupplies((supObj.json && Array.isArray(supObj.json.variants) && supObj.json.variants.length) ? supObj.json : defaultSupplies());
      const catalog = (sup.catalog || []).map(c => ({ id: c.id, name: c.name, unit: c.unit || 'each', price: Number(c.price) || 0 }));
      // paper rolls as pickable targets (id 'paper:MQ/SP/CW') so a paper invoice updates the Roll price in Settings
      const settingsP = settingsObj || defaultSettings(null);
      const papers = (settingsP.papers || []).filter(p => p.code).map(p => (p.kind === 'sheet')
        ? ({ id: 'paper:' + p.code, name: p.name + ' (sheet — updates Sheet price)', unit: 'sheet', price: Number(p.sheetPrice) || 0 })
        : ({ id: 'paper:' + p.code, name: p.name + ' (roll — updates Roll price)', unit: 'roll', price: Number(p.rollPrice) || 0 }));
      const targetById = {}; catalog.forEach(c => { targetById[c.id] = c; }); papers.forEach(p => { targetById[p.id] = p; });
      const sKey = supplier.toLowerCase().replace(/[^a-z0-9]/g, '');
      const itemKey = it => (it.code ? ('c:' + it.code.toLowerCase()) : ('d:' + it.description.toLowerCase())).replace(/\s+/g, ' ').trim();
      const matched = [], unmatched = [];
      items.forEach(it => {
        const ik = itemKey(it);
        const m = maps[sKey + '::' + ik];
        if (m && targetById[m.supplyId]) {
          const tgt = targetById[m.supplyId];
          const isPaper = String(m.supplyId).startsWith('paper:');
          const isRoll = isPaper && (tgt.unit === 'roll');   // a ROLL is priced per roll (units = qty); a SHEET paper is priced per sheet (like a supply)
          const units = isRoll ? it.qty : ((Number(m.unitsPerQty) > 0) ? (m.unitsPerQty * it.qty) : it.totalUnits);
          matched.push({ itemKey: ik, code: it.code, description: it.description, qty: it.qty, lineTotal: it.lineTotal,
            supplyId: m.supplyId, supplyName: tgt.name, unit: tgt.unit || 'each',
            totalUnits: r2(units), oldPrice: Number(tgt.price) || 0, newPrice: r2(it.lineTotal / Math.max(1, units)) });
        } else {
          unmatched.push({ itemKey: ik, code: it.code, description: it.description, qty: it.qty, lineTotal: it.lineTotal,
            totalUnits: it.totalUnits, unitLabel: it.unitLabel, suggestPrice: r2(it.lineTotal / Math.max(1, it.totalUnits)) });
        }
      });
      return res.status(200).json({ ok: true, version: VERSION, supplier, supplierKey: sKey, matched, unmatched, catalog, papers, vat, shippingTotal });
    }

    // POST ?action=supplies-apply-invoice  { supplierKey, updates:[{supplyId,newPrice}], maps:[{itemKey,supplyId,unitsPerQty,supplyName}] }
    // Updates each supply's £/unit in the catalog (race-safe) and remembers the item->supply mapping so next
    // time it is automatic. Nothing goes to Money out.
    if (action === 'supplies-apply-invoice') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const supplierKey = String(body.supplierKey || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const updates = Array.isArray(body.updates) ? body.updates : [];
      const maps = Array.isArray(body.maps) ? body.maps : [];
      let priced = 0;
      const paperUpdates = updates.filter(u => String(u.supplyId || '').startsWith('paper:'));   // Piece B: target a paper roll
      const supplyUpdates = updates.filter(u => !String(u.supplyId || '').startsWith('paper:'));
      if (supplyUpdates.length) {
        await ghUpdate(SUPPLIES_FILE, cur => {
          const hasData = cur && ((Array.isArray(cur.variants) && cur.variants.length) || cur.schema === 2);
          const s = migrateSupplies(hasData ? cur : defaultSupplies());
          s.catalog = s.catalog || [];
          supplyUpdates.forEach(u => { const c = s.catalog.find(x => x.id === u.supplyId); if (c) { c.price = r2(Number(u.newPrice) || 0); priced++; } });
          return s;
        }, 'printer supplies price from supplier invoice', defaultSupplies());
      }
      if (paperUpdates.length) {
        await ghUpdate(SETTINGS_FILE, cur => {
          cur = (cur && typeof cur === 'object') ? cur : defaultSettings(null); cur.papers = cur.papers || [];
          paperUpdates.forEach(u => { const code = String(u.supplyId).slice(6); const p = cur.papers.find(x => x.code === code); if (p) { if (p.kind === 'sheet') p.sheetPrice = r2(Number(u.newPrice) || 0); else p.rollPrice = r2(Number(u.newPrice) || 0); priced++; } });
          return cur;
        }, 'printer paper roll price from supplier invoice', defaultSettings(null));
      }
      if (maps.length && supplierKey) {
        await ghUpdate(SUPPLIER_MAP_FILE, cur => {
          cur = (cur && typeof cur === 'object') ? cur : {}; cur.maps = cur.maps || {};
          maps.forEach(m => {
            if (!m || !m.itemKey || !m.supplyId) return;
            cur.maps[supplierKey + '::' + m.itemKey] = { supplyId: m.supplyId, unitsPerQty: r2(Number(m.unitsPerQty) || 0), supplyName: String(m.supplyName || ''), lastSeen: new Date().toISOString() };
          });
          return cur;
        }, 'printer supplier-invoice map learn', { maps: {} });
      }
      return res.status(200).json({ ok: true, version: VERSION, priced, learned: maps.length });
    }
    // POST ?action=moneyout-save  { month, rows }  -> save the month's Mae-managed rows (auto rows are dropped).
    if (action === 'moneyout-save') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req); const month = String(body.month || '').slice(0, 7);
      if (!MONTH_RE.test(month)) return res.status(400).json({ ok: false, error: 'month_missing' });
      const TYPES = ['fixed', 'variable', 'oneoff', 'installment', 'scheduled'];
      const clean = (Array.isArray(body.rows) ? body.rows : []).filter(r => r && r.auto !== 'etsy-listing' && r.type !== 'auto').map(r => {
        const o = { id: String(r.id || ('mo' + Math.random().toString(36).slice(2, 8))), name: String(r.name || '').slice(0, 80), amount: r2(Number(r.amount) || 0), pb: (r.pb === 'personal' ? 'personal' : 'business'), type: TYPES.indexOf(r.type) >= 0 ? r.type : 'fixed' };
        if (o.type === 'variable') o.variablePending = !!r.variablePending;
        if (o.type === 'installment') { if (r.cuotaTotal != null && r.cuotaTotal !== '') { o.cuotaNow = Number(r.cuotaNow) || 0; o.cuotaTotal = Number(r.cuotaTotal) || 0; } if (r.lastMonth) o.lastMonth = String(r.lastMonth).slice(0, 7); }
        if (o.type === 'scheduled') { if (r.switchMonth) o.switchMonth = String(r.switchMonth).slice(0, 7); if (r.switchAmount != null && r.switchAmount !== '') o.switchAmount = r2(Number(r.switchAmount) || 0); }
        if (r.highlight) o.highlight = true;
        return o;
      });
      await ghUpdate(MONEYOUT_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {}; cur.months = cur.months || {};
        cur.months[month] = Object.assign({}, cur.months[month], { rows: clean });
        return cur;
      }, `printer moneyout ${month}`, { months: {}, vinted: {} });
      return res.status(200).json({ ok: true, version: VERSION, saved: true, month, count: clean.length });
    }
    // POST ?action=moneyout-close-month  { month, vinted, rows }  -> save rows, store Vinted (-> Money in), and freeze a
    // Net snapshot (Money in − Money out) so the year view is instant (no 12 live pulls).
    if (action === 'moneyout-close-month') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req); const month = String(body.month || '').slice(0, 7);
      if (!MONTH_RE.test(month)) return res.status(400).json({ ok: false, error: 'month_missing' });
      const vinted = r2(Number(body.vinted) || 0);
      // save the Vinted total FIRST so the Money-in profit below includes it
      await ghUpdate(MONEYOUT_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {}; cur.vinted = cur.vinted || {}; cur.vinted[month] = vinted; return cur;
      }, `printer moneyout vinted ${month}`, { months: {}, vinted: {} });
      // compute the month's Net now and store a cheap snapshot for the year view
      let etsyListing = 0; try { const x = await etsyRevenueAndFees(month); etsyListing = Number(x.breakdown.listingFeesGBP) || 0; } catch (e) {}
      let moneyIn = 0; try { moneyIn = await moneyInProfitFor(month); } catch (e) {}
      const mo0 = await ghReadObj(MONEYOUT_FILE) || {};
      const savedRows = (mo0.months && mo0.months[month] && Array.isArray(mo0.months[month].rows)) ? mo0.months[month].rows : moneyoutRowsForMonth(mo0, month).rows;
      const moneyOut = r2(moneyoutSum(savedRows) + etsyListing);
      const net = r2(moneyIn - moneyOut);
      await ghUpdate(MONEYOUT_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {}; cur.months = cur.months || {}; cur.snapshots = cur.snapshots || {};
        cur.months[month] = Object.assign({}, cur.months[month]); cur.months[month].closedAt = new Date().toISOString();
        cur.snapshots[month] = { moneyIn, moneyOut, net, etsyListing: r2(etsyListing), vinted, closedAt: cur.months[month].closedAt };
        return cur;
      }, `printer moneyout close ${month}`, { months: {}, vinted: {}, snapshots: {} });
      return res.status(200).json({ ok: true, version: VERSION, saved: true, month, vinted, moneyIn, moneyOut, net });
    }
    // GET  ?action=moneyout-year&year=YYYY  -> each month's Net from its stored snapshot (closed months) + year total +
    //       green/red count. Months not closed yet show as "open" (no live pull here, to stay fast).
    if (action === 'moneyout-year') {
      const year = String(q.year || londonDate().slice(0, 4)).slice(0, 4);
      if (!/^\d{4}$/.test(year)) return res.status(400).json({ ok: false, error: 'year_missing' });
      const mo = await ghReadObj(MONEYOUT_FILE) || {};
      const snaps = mo.snapshots || {};
      const out = [];
      for (let m = 1; m <= 12; m++) {
        const month = year + '-' + String(m).padStart(2, '0');
        const s = snaps[month];
        if (s) out.push({ month, moneyIn: r2(s.moneyIn), moneyOut: r2(s.moneyOut), net: r2(s.net), closed: true });
        else out.push({ month, moneyIn: null, moneyOut: null, net: null, closed: false });
      }
      const closed = out.filter(r => r.closed);
      const total = r2(closed.reduce((a, r) => a + (Number(r.net) || 0), 0));
      const green = closed.filter(r => r.net > 0).length, red = closed.filter(r => r.net < 0).length;
      return res.status(200).json({ ok: true, version: VERSION, year, months: out, total, green, red });
    }

    // ----- Money in: save one manual field for one pulled order (shipping / collection / customs / dispatch / soldBy / feeManual) -----
    if (action === 'save-revenue-field') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const id = String(body.id || ''); const field = String(body.field || '');
      const allowed = ['shipping', 'collection', 'customs', 'dispatch', 'soldBy', 'feeManual', 'units', 'refundManual', 'invoicedManual', 'costManual', 'refundChecked'];
      if (!id) return res.status(400).json({ ok: false, error: 'id_missing' });
      if (allowed.indexOf(field) < 0) return res.status(400).json({ ok: false, error: 'bad_field' });
      const numFields = ['shipping', 'collection', 'customs', 'feeManual', 'units', 'refundManual', 'invoicedManual', 'costManual'];
      const boolFields = ['refundChecked'];
      const value = boolFields.indexOf(field) >= 0 ? !!body.value
        : (numFields.indexOf(field) >= 0 ? (body.value === '' || body.value == null ? '' : Number(body.value) || 0) : String(body.value || ''));
      const next = await ghUpdate(REVENUE_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        cur.fields = cur.fields || {}; cur.manualRows = cur.manualRows || {};
        cur.fields[id] = cur.fields[id] || {};
        cur.fields[id][field] = value;
        // #1: postage-apply (body.rm) records the REAL Royal Mail parcel cost separately, so the shared-parcel split
        // uses it as the source of truth. A plain hand edit of shipping clears it, so the typed value wins instead.
        if (field === 'shipping') {
          if (body.rm && typeof value === 'number' && value > 0) cur.fields[id].shippingRM = r2(value);
          else if (!body.rm) delete cur.fields[id].shippingRM;
        }
        return cur;
      }, `printer revenue field ${id}.${field}`, { fields: {}, manualRows: {} });
      // Postage-apply passes sig -> record the shipping estimate for this basket + country (last value wins).
      const sig = String(body.sig || '');
      if (field === 'shipping' && sig && typeof value === 'number' && value > 0) {
        await ghUpdate(ESTIMATE_FILE, cur => {
          cur = (cur && typeof cur === 'object') ? cur : {};
          cur.customs = cur.customs || {}; cur.shipping = cur.shipping || {};
          cur.shipping[sig] = { amount: r2(value), at: new Date().toISOString() };
          return cur;
        }, `printer estimate registry shipping`, { customs: {}, shipping: {} });
      }
      return res.status(200).json({ ok: true, version: VERSION, saved: true, id, field, value });
    }

    // ----- Royal Mail customs: read the supplement CSVs, match each parcel's tracking to its order -----
    // POST ?action=rm-customs-match  { csvs:[text...], month }
    //   csvs  = text of each E-Customs_Supp_Debit CSV (01=sender ref+amount, 02=tracking+ship date)
    //   month = the month being closed (fallback when a supplement carries no ship date)
    // Returns { matches:[{ref,tracking,amount,id,orderNo,month,customer,country,existingCustoms}], unmatched:[...], total }
    if (action === 'rm-customs-match') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const csvs = Array.isArray(body.csvs) ? body.csvs : [];
      const fallbackMonth = String(body.month || '').slice(0, 7);
      const norm = t => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      // 1) parse all supplements, de-dupe (same parcel can appear in more than one CSV)
      let sup = [];
      for (const t of csvs) sup = sup.concat(parseRmCustomsCsv(t));
      const seen = {}; const supplements = [];
      for (const s of sup) { const k = norm(s.tracking) + '|' + s.ref; if (seen[k]) continue; seen[k] = 1; supplements.push(s); }
      // 2) candidate months — each supplement's ship month and the month before (sale may be the prior month)
      const months = new Set();
      for (const s of supplements) { const mm = rmDateToMonth(s.shipDate); if (mm) { months.add(mm); const p = prevMonthYm(mm); if (p) months.add(p); } }
      if (/^\d{4}-\d{2}$/.test(fallbackMonth)) { months.add(fallbackMonth); const p = prevMonthYm(fallbackMonth); if (p) months.add(p); }
      // 3) build tracking -> order map across those months
      const trackMap = {};
      for (const mo of months) {
        let rep; try { rep = await computeRevenueMonth(mo, null); } catch (e) { continue; }
        for (const r of (rep.rows || [])) {
          if (!r.tracking) continue; const k = norm(r.tracking);
          if (!trackMap[k]) trackMap[k] = { id: r.id, orderNo: r.orderNo, month: mo, customer: r.customer || '', country: r.country || '', existingCustoms: r2(Number(r.customs) || 0), sig: r.sig || null };
        }
      }
      // 4) match — annotate with the per-order customs ledger so the page can tag each row (new / adds / replaces estimate / saved)
      const rev = await ghReadObj(REVENUE_FILE) || {}; const revFields = rev.fields || {};
      const matches = [], unmatched = [];
      for (const s of supplements) {
        const hit = s.tracking ? trackMap[norm(s.tracking)] : null;
        if (!hit) { unmatched.push({ ref: s.ref, tracking: s.tracking, amount: s.amount, shipDate: s.shipDate }); continue; }
        const lines = (revFields[hit.id] && revFields[hit.id].customsLines) || {};
        const officialTotal = r2(Object.keys(lines).reduce((a, k) => a + (Number(lines[k]) || 0), 0));
        const key = rmCustomsKey(s.ref, s.tracking, s.amount);
        const thisApplied = Object.prototype.hasOwnProperty.call(lines, key) ? r2(Number(lines[key]) || 0) : null;
        const hadManual = officialTotal === 0 && hit.existingCustoms > 0;
        matches.push({ ref: s.ref, tracking: s.tracking, amount: s.amount, id: hit.id, orderNo: hit.orderNo, month: hit.month, customer: hit.customer, country: hit.country, existingCustoms: hit.existingCustoms, officialTotal, thisApplied, hadManual, sig: hit.sig || null });
      }
      const total = r2(supplements.reduce((a, x) => a + (Number(x.amount) || 0), 0));
      return res.status(200).json({ ok: true, version: VERSION, matches, unmatched, total, count: supplements.length });
    }

    // ----- Royal Mail customs: save the confirmed matches into each order's Cust column -----
    // POST ?action=rm-customs-save  { items:[{id,amount}] }  (two parcels on one order are summed)
    if (action === 'rm-customs-save') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const items = (Array.isArray(body.items) ? body.items : []).filter(it => it && it.id);
      if (!items.length) return res.status(400).json({ ok: false, error: 'no_items' });
      const ids = Array.from(new Set(items.map(it => String(it.id))));
      const nextRev = await ghUpdate(REVENUE_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        cur.fields = cur.fields || {}; cur.manualRows = cur.manualRows || {};
        for (const it of items) {
          const id = String(it.id);
          const f = cur.fields[id] = cur.fields[id] || {};
          const lines = f.customsLines = (f.customsLines && typeof f.customsLines === 'object') ? f.customsLines : {};
          // merge this official charge by its stable key: re-uploading the same invoice overwrites the same key
          // (never doubles); a genuinely different charge (even on the same parcel) gets its own key and adds.
          lines[rmCustomsKey(it.ref, it.tracking, it.amount)] = r2(Number(it.amount) || 0);
          // Cust = sum of the official charges -> replaces any manual estimate, and sums every official charge.
          f.customs = r2(Object.keys(lines).reduce((a, k) => a + (Number(lines[k]) || 0), 0));
        }
        return cur;
      }, `printer customs save ${ids.length} order(s)`, { fields: {}, manualRows: {} });
      // Feed the estimate registry: this basket + country now costs (sum of official charges). Last value always wins.
      const estUp = {};
      for (const it of items) { if (it && it.sig) estUp[String(it.sig)] = r2(Number(((nextRev.fields || {})[String(it.id)] || {}).customs) || 0); }
      const estSigs = Object.keys(estUp);
      if (estSigs.length) {
        const nowIso = new Date().toISOString();
        await ghUpdate(ESTIMATE_FILE, cur => {
          cur = (cur && typeof cur === 'object') ? cur : {};
          cur.customs = cur.customs || {}; cur.shipping = cur.shipping || {};
          for (const s of estSigs) cur.customs[s] = { amount: estUp[s], at: nowIso };
          return cur;
        }, `printer estimate registry customs ${estSigs.length}`, { customs: {}, shipping: {} });
      }
      return res.status(200).json({ ok: true, version: VERSION, saved: ids.length });
    }

    // ----- Money in: add / replace a fully-manual row for a month (a sale on a platform we can't read) -----
    if (action === 'save-revenue-row') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const month = String(body.month || '').slice(0, 7);
      const row = body.row || {};
      if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ ok: false, error: 'month_missing' });
      if (!row.id) row.id = uid('mrow');
      const next = await ghUpdate(REVENUE_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        cur.fields = cur.fields || {}; cur.manualRows = cur.manualRows || {};
        const arr = Array.isArray(cur.manualRows[month]) ? cur.manualRows[month] : [];
        const i = arr.findIndex(x => x.id === row.id);
        if (i >= 0) arr[i] = row; else arr.push(row);
        cur.manualRows[month] = arr;
        return cur;
      }, `printer revenue manual row ${month} ${row.id}`, { fields: {}, manualRows: {} });
      return res.status(200).json({ ok: true, version: VERSION, saved: true, id: row.id });
    }
    if (action === 'delete-revenue-row') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const month = String(body.month || '').slice(0, 7); const id = String(body.id || '');
      if (!/^\d{4}-\d{2}$/.test(month) || !id) return res.status(400).json({ ok: false, error: 'bad_args' });
      await ghUpdate(REVENUE_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        cur.manualRows = cur.manualRows || {};
        cur.manualRows[month] = (Array.isArray(cur.manualRows[month]) ? cur.manualRows[month] : []).filter(x => x.id !== id);
        return cur;
      }, `printer revenue delete manual row ${month} ${id}`, { fields: {}, manualRows: {} });
      return res.status(200).json({ ok: true, version: VERSION, deleted: true });
    }

    // ----- Money in: read a screenshot of Shopify's "Shipping labels" page -> [{orderNo, cost}] (Claude vision) -----
    if (action === 'revenue-shipping-ocr') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ ok: false, error: 'ANTHROPIC_API_KEY not set in Vercel' });
      const body = await readBody(req);
      let data = String(body.image || '');
      let media = String(body.mediaType || '');
      const m = data.match(/^data:([^;]+);base64,(.*)$/);
      if (m) { media = media || m[1]; data = m[2]; }
      if (!data) return res.status(400).json({ ok: false, error: 'image_missing' });
      if (!media) media = 'image/png';
      const prompt = 'This is a screenshot of Shopify\'s "Shipping labels" page. Read every row and return ONLY JSON, no prose: {"matches":[{"orderNo":"#1696","cost":4.37}, ...]}. orderNo is the order number exactly as shown (keep the # if present). cost is the label Cost as a number in the page\'s currency (no symbol). Skip rows with no cost. If you cannot read it, return {"matches":[]}.';
      const ar = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model: 'claude-sonnet-4-6', max_tokens: 2000,
          messages: [{ role: 'user', content: [
            { type: 'image', source: { type: 'base64', media_type: media, data } },
            { type: 'text', text: prompt }
          ] }]
        })
      });
      const aj = await ar.json().catch(() => ({}));
      if (!ar.ok) return res.status(502).json({ ok: false, error: 'vision_' + ar.status + '_' + JSON.stringify(aj).slice(0, 160) });
      const txt = ((aj.content || []).map(c => c.text || '').join('')) || '';
      let matches = [];
      try { const jm = txt.match(/\{[\s\S]*\}/); const parsed = JSON.parse(jm ? jm[0] : txt); matches = Array.isArray(parsed.matches) ? parsed.matches : []; } catch (e) { matches = []; }
      const toNum = v => Number(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')) || 0; // tolerate "£4.52", "4,52", spaces
      matches = matches.map(x => ({ orderNo: String(x.orderNo || '').trim(), cost: toNum(x.cost) })).filter(x => x.orderNo && x.cost > 0);
      return res.status(200).json({ ok: true, version: VERSION, matches });
    }

    // ----- OCR: transcribe a photo/screenshot of an invoice to plain text (Claude vision) -----
    // Used when an invoice is uploaded as an image instead of a PDF. The returned text is then fed into the
    // exact same parser the PDF text used (Royal Mail invoice regex, or the Supplies invoice reader).
    if (action === 'ocr-to-text') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ ok: false, error: 'ANTHROPIC_API_KEY not set in Vercel' });
      const body = await readBody(req);
      let data = String(body.image || '');
      let media = String(body.mediaType || '');
      const m = data.match(/^data:([^;]+);base64,(.*)$/);
      if (m) { media = media || m[1]; data = m[2]; }
      if (!data) return res.status(400).json({ ok: false, error: 'image_missing' });
      if (!media) media = 'image/png';
      const prompt = 'This image is a photo or screenshot of ONE invoice. Transcribe ALL of its text exactly as printed, line by line, top to bottom. Keep every number, code, date, currency amount and label exactly as shown. Do not summarise, do not reformat into a table, do not add any commentary, and do not leave anything out. Return ONLY the transcribed text.';
      const ar = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model: 'claude-sonnet-4-6', max_tokens: 4000,
          messages: [{ role: 'user', content: [
            { type: 'image', source: { type: 'base64', media_type: media, data } },
            { type: 'text', text: prompt }
          ] }]
        })
      });
      const aj = await ar.json().catch(() => ({}));
      if (!ar.ok) return res.status(502).json({ ok: false, error: 'ocr_' + ar.status + '_' + JSON.stringify(aj).slice(0, 160) });
      const txt = ((aj.content || []).map(c => c.text || '').join('')) || '';
      return res.status(200).json({ ok: true, version: VERSION, text: txt });
    }

    // POST ?action=doc-extract { kind:'manifest'|'customs'|'shopify', text } -> Claude reads the document text and
    //   returns clean JSON rows for that kind. The page feeds these into the same parser the native file uses, so a
    //   dropped PDF/photo works in the manifest / customs / Shopify-charges fields. Native .xls/.csv never comes here.
    if (action === 'doc-extract') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ ok: false, error: 'ANTHROPIC_API_KEY not set in Vercel' });
      const body = await readBody(req);
      const kind = String(body.kind || '');
      const text = String(body.text || '').slice(0, 30000);
      if (!text.trim()) return res.status(400).json({ ok: false, error: 'text_missing' });
      let prompt = '';
      if (kind === 'manifest') {
        prompt = 'You are reading the text of ONE Royal Mail / Click&Drop manifest (a list of dispatched orders). Return ONLY JSON, no prose:\n'
          + '{"rows":[{"channelRef":"<channel reference / order number>","docket":"<sales order number / docket>","weight":<weight in kg as a number>,"service":"<shipping service>","tracking":"<tracking number>","country":"<country>"}]}\n'
          + 'One object per dispatched order. Copy every value exactly as printed. weight in kg as a number (0 if none). If a field is missing use "". If you find no orders return {"rows":[]}.';
      } else if (kind === 'customs') {
        prompt = 'You are reading the text of ONE Royal Mail customs-charge document (import VAT / customs charges per parcel). Return ONLY JSON, no prose:\n'
          + '{"rows":[{"ref":"<customs charge reference, e.g. GB123456789>","tracking":"<the parcel tracking number>","amount":<the customs/VAT amount charged for that parcel in GBP as a number>,"shipDate":"<ship date, e.g. 9 Dec 2026>"}]}\n'
          + 'One object per parcel/charge. amount is the money charged (a number). Copy ref, tracking and date exactly. If a field is missing use "". If you find no charges return {"rows":[]}.';
      } else if (kind === 'shopify') {
        prompt = 'You are reading the text of ONE Shopify bill / invoice (the monthly charges: plan/subscription, duties, and app charges). Return ONLY JSON, no prose:\n'
          + '{"billDate":"<the bill date — its \\"Paid on\\" or \\"Billing cycle\\" date — as YYYY-MM-DD>","shipping":{"total":<the Shipping total in GBP as a number>,"count":<the number of shipping items/fees/labels, e.g. from \\"10 Fees\\" or \\"Shipping (10 items)\\">},"rows":[{"category":"<one of: Subscription, Duty, Application, Shipping, Other>","amount":<amount in GBP as a number>,"app":"<app name if this is an app charge, else empty>","description":"<short description of the line>"}]}\n'
          + 'billDate MUST be the bill\'s own date (Paid on / Billing cycle), not a line-item period. shipping = the Shipping section total and item count (0/0 if there is no shipping). rows: one object per charge line. Use "Subscription" for the Shopify plan, "Duty" for duty/import-tax fees, "Application" for a paid app (put the app name in app), "Shipping" for shipping labels, "Other" otherwise. amount as a number. If you find no charges return {"billDate":"","shipping":{"total":0,"count":0},"rows":[]}.';
      } else {
        return res.status(400).json({ ok: false, error: 'bad_kind' });
      }
      const ar = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 6000, messages: [{ role: 'user', content: [{ type: 'text', text: prompt + '\n\nDOCUMENT TEXT:\n' + text }] }] })
      });
      const aj = await ar.json().catch(() => ({}));
      if (!ar.ok) return res.status(502).json({ ok: false, error: 'ai_' + ar.status + '_' + JSON.stringify(aj).slice(0, 160) });
      const out = ((aj.content || []).map(c => c.text || '').join('')) || '';
      let parsed = { rows: [] };
      try { const jm = out.match(/\{[\s\S]*\}/); parsed = JSON.parse(jm ? jm[0] : out); } catch (e) {}
      const rows = Array.isArray(parsed.rows) ? parsed.rows : [];
      const billDate = String(parsed.billDate || '');
      const sh = (parsed.shipping && typeof parsed.shipping === 'object') ? parsed.shipping : {};
      const shipping = { total: r2(Number(sh.total) || 0), count: Math.round(Number(sh.count) || 0) };
      return res.status(200).json({ ok: true, version: VERSION, kind, rows, billDate, shipping });
    }

    // ----- Part C: save one order's ink density (used by Part D's real-ink apportioning) -----
    if (action === 'save-density') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const id = String(body.id || ''); const density = String(body.density || 'medium');
      if (!id) return res.status(400).json({ ok: false, error: 'id_missing' });
      if (['light', 'medium', 'intense'].indexOf(density) < 0) return res.status(400).json({ ok: false, error: 'bad_density' });
      const next = await ghUpdate(DENSITY_FILE, m => { m = (m && typeof m === 'object') ? m : {}; m[id] = density; return m; }, `printer density ${id}=${density}`, {});
      return res.status(200).json({ ok: true, version: VERSION, saved: true, id, density });
    }

    // ----- Supplier refunds (Shopify Collective) -----
    // POST ?action=supplier-refund-read { text } -> Haiku reads the "<supplier> has refunded order #N" email.
    //   amount = the email's "Total" (what is credited to us), NOT the line item price.
    if (action === 'supplier-refund-read') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ ok: false, error: 'ANTHROPIC_API_KEY not set in Vercel' });
      const body = await readBody(req);
      const text = String(body.text || '').slice(0, 12000);
      if (!text.trim()) return res.status(400).json({ ok: false, error: 'text_missing' });
      const prompt = 'You are reading ONE Shopify Collective email that tells a retailer a supplier refunded an order. Return ONLY JSON, no prose:\n'
        + '{"supplier":"<the supplier/company name, e.g. Orsina>","orderNo":"<the order number digits only, e.g. 1703>","amount":<the TOTAL amount credited to the retailer in GBP as a number>}\n'
        + 'The amount MUST be the "Total" line (the money credited to the account), NOT a product line price. Example: a line item shows 23.96 but the Total is 4.79 -> amount = 4.79.\n'
        + 'orderNo = digits only (drop any #). If you cannot read it, return {"supplier":"","orderNo":"","amount":0}.';
      const ar = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 400, messages: [{ role: 'user', content: [{ type: 'text', text: prompt + '\n\nEMAIL TEXT:\n' + text }] }] })
      });
      const aj = await ar.json().catch(() => ({}));
      if (!ar.ok) return res.status(502).json({ ok: false, error: 'ai_' + ar.status + '_' + JSON.stringify(aj).slice(0, 160) });
      const out = ((aj.content || []).map(c => c.text || '').join('')) || '';
      let parsed = { supplier: '', orderNo: '', amount: 0 };
      try { const jm = out.match(/\{[\s\S]*\}/); parsed = JSON.parse(jm ? jm[0] : out); } catch (e) {}
      const supplier = String(parsed.supplier || '').trim();
      const orderNo = String(parsed.orderNo || '').replace(/[^0-9]/g, '');
      const amount = r2(Number(String(parsed.amount == null ? '' : parsed.amount).replace(/[^0-9.\-]/g, '')) || 0);
      return res.status(200).json({ ok: true, version: VERSION, supplier, orderNo, amount });
    }

    // POST ?action=supplier-refund-save { orderNo, supplier, amount } -> store one refund, keyed by digits-only order no.
    if (action === 'supplier-refund-save') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const orderNo = String(body.orderNo || '').replace(/[^0-9]/g, '');
      const supplier = String(body.supplier || '').trim();
      const amount = r2(Number(body.amount) || 0);
      if (!orderNo) return res.status(400).json({ ok: false, error: 'orderNo_missing' });
      const next = await ghUpdate(SUPPLIER_REFUND_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        cur.refunds = cur.refunds || {}; cur.confirmed = cur.confirmed || {};
        cur.refunds[orderNo] = { orderNo, supplier, amount, platform: 'shopify', at: new Date().toISOString() };
        return cur;
      }, `printer supplier refund #${orderNo} ${amount}`, { refunds: {}, confirmed: {} });
      return res.status(200).json({ ok: true, version: VERSION, saved: true, refunds: (next && next.refunds) || {} });
    }

    // GET ?action=supplier-refund-list -> all stored refunds (array, newest first) + per-month confirmed flags.
    if (action === 'supplier-refund-list') {
      const obj = await ghReadObj(SUPPLIER_REFUND_FILE) || {};
      const refunds = Object.values(obj.refunds || {}).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
      return res.status(200).json({ ok: true, version: VERSION, refunds, confirmed: obj.confirmed || {} });
    }

    // POST ?action=supplier-refund-delete { orderNo } -> remove one.
    if (action === 'supplier-refund-delete') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const orderNo = String(body.orderNo || '').replace(/[^0-9]/g, '');
      if (!orderNo) return res.status(400).json({ ok: false, error: 'orderNo_missing' });
      const next = await ghUpdate(SUPPLIER_REFUND_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        if (cur.refunds) delete cur.refunds[orderNo];
        return cur;
      }, `printer supplier refund delete #${orderNo}`, { refunds: {}, confirmed: {} });
      return res.status(200).json({ ok: true, version: VERSION, deleted: true, refunds: (next && next.refunds) || {} });
    }

    // POST ?action=supplier-refund-confirm { month } -> mark the month's supplier refunds as reviewed/complete.
    if (action === 'supplier-refund-confirm') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const month = String(body.month || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ ok: false, error: 'month_missing' });
      await ghUpdate(SUPPLIER_REFUND_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        cur.confirmed = cur.confirmed || {}; cur.confirmed[month] = true;
        return cur;
      }, `printer supplier refunds confirmed ${month}`, { refunds: {}, confirmed: {} });
      return res.status(200).json({ ok: true, version: VERSION, confirmed: true, month });
    }

    // POST ?action=close-confirm-upload { month, what:'labels'|'rmfiles', value } -> the month-close upload checklist.
    //   Marks that the Shopify label-costs screenshot (labels) or the Royal Mail files (rmfiles) were uploaded for the
    //   month. Both must be true before close-month will close (item #4). Persisted per month, so re-closing won't re-ask.
    if (action === 'close-confirm-upload') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const month = String(body.month || '').slice(0, 7);
      const what = String(body.what || '');
      if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ ok: false, error: 'month_missing' });
      if (what !== 'labels' && what !== 'rmfiles' && what !== 'shopinvoice') return res.status(400).json({ ok: false, error: 'bad_what' });
      const value = !!body.value;
      const stamp = value ? londonDate().slice(0, 10) : '';   // same-day rule: record the day it was confirmed/applied
      await ghUpdate(REVENUE_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        cur.closeUploads = cur.closeUploads || {};
        cur.closeUploads[month] = cur.closeUploads[month] || {};
        cur.closeUploads[month][what] = stamp;
        return cur;
      }, `printer close-upload ${month}.${what}=${stamp}`, { fields: {}, manualRows: {}, closeUploads: {} });
      return res.status(200).json({ ok: true, version: VERSION, month, what, value, date: stamp });
    }
    // POST ?action=waive-postage { id, value } -> mark a Shopify order as "no postage needed" (e.g. the label was used
    //   for another order of the same customer). It drops out of the "without postage" reminder for good, every month
    //   (computeRevenueMonth honours shipWaived). value:false un-cancels it.
    if (action === 'waive-postage') {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'use_POST' });
      const body = await readBody(req);
      const id = String(body.id || '');
      if (!id) return res.status(400).json({ ok: false, error: 'id_missing' });
      const value = (body.value === undefined) ? true : !!body.value;
      await ghUpdate(REVENUE_FILE, cur => {
        cur = (cur && typeof cur === 'object') ? cur : {};
        cur.shipWaived = cur.shipWaived || {};
        if (value) cur.shipWaived[id] = true; else delete cur.shipWaived[id];
        return cur;
      }, `printer waive-postage ${id}=${value}`, { fields: {}, manualRows: {}, shipWaived: {} });
      return res.status(200).json({ ok: true, version: VERSION, id, value });
    }

    // ----- Part D: manual "Update ink from last month" — turn real cartridge spend into a per-print estimate -----
    // Shares the month's real P7500 ink £ across every P7500 print by area x density x pieces, then writes
    // each P7500 variant's inkEst (per print). Manual + safe: backs supplies up first, and does nothing if
    // there is no real ink data yet (snapshots at 0%). Returns a before/after table.
    if (action === 'update-ink') {
      const month = q.month || londonDate().slice(0, 7);
      const [snaps, settings0, orders, supplies0, densMap0] = await Promise.all([
        ghReadArr(SNAP_FILE), ghReadObj(SETTINGS_FILE), ghReadArr(ORDERS_FILE), ghReadObj(SUPPLIES_FILE), ghReadObj(DENSITY_FILE)
      ]);
      const settings = settings0 || defaultSettings(snaps[snaps.length - 1] || null);
      let supplies = migrateSupplies((supplies0 && Array.isArray(supplies0.variants) && supplies0.variants.length) ? supplies0 : defaultSupplies());
      const densMap = densMap0 || {};
      const variantByKey = {}; for (const v of (supplies.variants || [])) variantByKey[v.key] = v;
      const pulled = await pullMonthOrders(month, variantByKey);
      const allOrders = pulled.orders.concat((orders || []).filter(o => o && o.internal));
      for (const o of allOrders) { if (o && densMap[o.id]) o.density = densMap[o.id]; }

      // real P7500 ink £ spent this month (sum of nightly % drops x cartridge price)
      const rep = computeMonthly(month, snaps, settings, allOrders, [], supplies);
      const realInk = Number(rep.totals.inkConsumed) || 0;
      const densityOf = d => { const map = settings.density || {}; return (d && map[d] != null) ? Number(map[d]) : 1; };

      // total weight (area x density x pieces) over every P7500 piece, and per-variant weight-per-piece
      let totalWeight = 0; const vWeightPerPiece = {}; const vPieces = {};
      for (const o of allOrders.filter(o => String(o.date || '').slice(0, 7) === month)) {
        const dens = densityOf(o.density || ((o.lines && o.lines[0] && o.lines[0].density) || 'medium'));
        for (const ln of (o.lines || [])) {
          const v = variantByKey[ln.variantKey]; if (!v || v.printer === '8500') continue;
          const pieces = Math.max(1, Number(ln.copies) || 1) * Math.max(1, Number(ln.setSize || ln.set) || 1);
          const wPiece = (Number(v.wIn) || 0) * (Number(v.hIn) || 0) * dens;
          totalWeight += wPiece * pieces;
          if (!(v.key in vWeightPerPiece)) { vWeightPerPiece[v.key] = wPiece; vPieces[v.key] = 0; }
          vPieces[v.key] += pieces;
        }
      }
      if (realInk <= 0 || totalWeight <= 0) {
        return res.status(200).json({ ok: true, version: VERSION, updated: false, reason: realInk <= 0 ? 'no_real_ink' : 'no_p7500_orders', month, realInk: r2(realInk) });
      }
      const perWeight = realInk / totalWeight;   // £ per unit of (area x density)
      const changes = [];
      for (const v of supplies.variants) {
        if (v.printer === '8500' || !(v.key in vWeightPerPiece)) continue;
        const before = Number(v.inkEst) || 0;
        const after = r2(vWeightPerPiece[v.key] * perWeight);   // £ per print for this variant
        changes.push({ key: v.key, label: v.label, before: r2(before), after, pieces: vPieces[v.key] });
        v.inkEst = after;
      }
      if (!changes.length) return res.status(200).json({ ok: true, version: VERSION, updated: false, reason: 'no_p7500_orders', month });
      // back supplies up (dated) before writing, then save
      try { const bk = `data/printer-supplies.ink-${month}.bak.json`; const cur = await ghGet(SUPPLIES_FILE); if (cur.json) await ghPutRaw(bk, cur.json, `printer supplies backup before ink update ${month}`, null); } catch (e) {}
      await ghUpdate(SUPPLIES_FILE, () => supplies, `printer ink update from ${month}`, {});
      return res.status(200).json({ ok: true, version: VERSION, updated: true, month, realInk: r2(realInk), changes });
    }

    return res.status(200).json({ ok: true, version: VERSION, help: 'see file header for actions' });
  } catch (e) {
    return res.status(500).json({ ok: false, version: VERSION, error: String(e && e.message || e) });
  }
};

// test-only handles (no effect on Vercel; used by local compute checks)
module.exports.__t = { computeMonthly, defaultSupplies, defaultSettings, mapOrderLine, buildPulledOrder, migrateSupplies, sumShopifyFees, firstTracking, revenueUnits, revenueVariantText, parseRmInvoice };
