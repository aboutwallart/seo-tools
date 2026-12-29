// collective-price-guard.js — v1.8 (29 Dec 2026)
// v1.8: added 7 retailers with products (NEXORA, Abshaar, Clever home solutions, Gathered Decor,
//       Faryal Nest, Koozaro, London Store); added 4 pending-publication stores (De Luay Interiors,
//       Sageheart Living, Haven & Handy, The Room Ritual); added 2 stores with no URL yet
//       (The British home co., My Store) under status 'needurl' — surfaced weekly so Mae can find
//       their link, never fetched; retired Vibelo Store (no longer exists); MDL Inspired Living
//       moved to pending (not published yet, old 404 link dropped).
// v1.7: added 8 retailers (VIBEZARO, Nook & Neat, KOKE House, Mel Luxury, BINNIE, Bunting & Bloom,
//       MAXORA, HomeReady Store); retired 4 that no longer exist (Admira Home, Assavendo Digital,
//       NovaHome, Peppervale); renamed Brass Haven → Brass & Haven; Little Good Finds new domain;
//       stores still "pending publication" (status:'pending') and Ordinova ('construction') are now
//       scanned weekly — their public product list is read to detect About Wall Art products, and
//       if none are live yet they report under a pending/construction label (not a technical error);
//       below-price alerts now mark a variant that is out of stock.
// v1.6: added 5 retailers (The Cozy Corner, Recipe Compass Pantry, Augustelle, Little Good Finds,
//       Everyday Finds); updated Brass Haven domain + The Village Standard product URL; retired
//       Avora Living (disconnected) → 55 stores checked.
// v1.5: added 3 retailers (Adornations, Homely, Via Heaven) → 51 stores checked.
// v1.4: the summary now carries a ready-to-paste "kickstartPrompt" — an English prompt listing the
//       stores that came back BELOW our price or that it could not check, each with its link, so Mae
//       can paste it into Kickstart to re-check them. The email prints it in a copy block.
// v1.3: every product request asks for UK pricing (?country=GB). Shopify Markets localises price
//       and currency by the server's country; our Vercel server is in the US, so without this it
//       saw USD (and some stores 404'd). country=GB pins the UK market, so we always get the real
//       GBP price a UK customer pays — no conversion, exact comparison to our reference grid.
// v1.2: (superseded) read price+currency from .json — still localised by the server's country.
// v1.1: (superseded) currency read from cart.js — still geo-dependent, replaced in v1.2.
// WEEKLY read-only price monitor for About Wall Art products sold by Shopify Collective retailers.
// It never changes any product, price or connection. It only reads each retailer's public product
// data, compares each variant against About Wall Art's own reference price (by set count), and writes
// a result summary to GitHub. A small Google Apps Script reads that summary and emails Mae by Gmail.
//
// Runs on Vercel cron (no Claude tokens). Mondays 10:00 UTC — see vercel.json.
//
// What it reports (3 groups, alphabetical, one store per line):
//   • BELOW          — at least one variant is STRICTLY below our reference price (GBP confirmed).
//   • UNAVAILABLE    — the product page still exists but every variant is out / not buyable.
//   • NOT CHECKED    — couldn't read it, no product URL, currency not confirmed as GBP, or the
//                      options couldn't be read — always WITH the reason. Never silently "OK".
//
// Endpoints (GET):
//   /api/collective-price-guard            -> normal run: compares, writes the summary to GitHub.
//   /api/collective-price-guard?dry=1       -> preview only: compares and returns JSON, writes NOTHING.
//   /api/collective-price-guard?debug=1     -> also include every store's full detail in the response.

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const REPO = 'aboutwallart/seo-tools';
const SUMMARY_FILE = 'data/collective-price-guard-last.json';
const VERSION = '1.8';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const lc = s => String(s == null ? '' : s).toLowerCase();
const r2 = n => Math.round(n * 100) / 100;

// ---------------- About Wall Art reference prices (GBP), from Admin 3 Dec 2026 ----------------
// Keyed by  FRAME|SIZE|PAPER.  FRAME: UN unframed, FB black, FW white, FO oak, CW canvas wrapped.
// SIZE: A4, A3, A2, A1 (A1 = 20x30in). PAPER: SP satin photo, MQ matte museum quality, CW canvas.
// Three grids: x1 (single print), x2 (set of 2), x3 (set of 3). The bundle is a single fixed price.
// Real Admin anomalies are preserved as-is (e.g. x1 black A2 MQ 132 vs white/oak 129).
const GRID = {
  x1: {
    'UN|A4|SP': 19, 'UN|A3|SP': 25, 'UN|A2|SP': 52, 'UN|A2|MQ': 66, 'UN|A1|SP': 62, 'UN|A1|MQ': 82,
    'FB|A4|SP': 33, 'FB|A3|SP': 43, 'FB|A2|SP': 110, 'FB|A2|MQ': 132, 'FB|A1|SP': 129, 'FB|A1|MQ': 159,
    'FW|A4|SP': 33, 'FW|A3|SP': 43, 'FW|A2|SP': 110, 'FW|A2|MQ': 129, 'FW|A1|SP': 129, 'FW|A1|MQ': 149,
    'FO|A4|SP': 33, 'FO|A3|SP': 43, 'FO|A2|SP': 110, 'FO|A2|MQ': 129, 'FO|A1|SP': 129, 'FO|A1|MQ': 149,
    'CW|A1|CW': 129, 'CW|A3|CW': 43, 'CW|A2|CW': 110
  },
  x2: {
    'UN|A4|SP': 20, 'UN|A3|SP': 29, 'UN|A2|SP': 62, 'UN|A2|MQ': 82, 'UN|A1|SP': 72, 'UN|A1|MQ': 92,
    'FB|A4|SP': 45, 'FB|A3|SP': 65, 'FB|A2|SP': 149, 'FB|A2|MQ': 169, 'FB|A1|SP': 159, 'FB|A1|MQ': 179,
    'FW|A4|SP': 45, 'FW|A3|SP': 65, 'FW|A2|SP': 149, 'FW|A2|MQ': 169, 'FW|A1|SP': 159, 'FW|A1|MQ': 179,
    'FO|A4|SP': 45, 'FO|A3|SP': 65, 'FO|A2|SP': 149, 'FO|A2|MQ': 159, 'FO|A1|SP': 159, 'FO|A1|MQ': 179,
    'CW|A1|CW': 159, 'CW|A3|CW': 149, 'CW|A2|CW': 65
  },
  x3: {
    'UN|A4|SP': 26, 'UN|A3|SP': 35, 'UN|A2|SP': 72, 'UN|A2|MQ': 92, 'UN|A1|SP': 82, 'UN|A1|MQ': 102,
    'FB|A4|SP': 57, 'FB|A3|SP': 87, 'FB|A2|SP': 179, 'FB|A2|MQ': 199, 'FB|A1|SP': 199, 'FB|A1|MQ': 219,
    'FW|A4|SP': 57, 'FW|A3|SP': 87, 'FW|A2|SP': 179, 'FW|A2|MQ': 199, 'FW|A1|SP': 199, 'FW|A1|MQ': 219,
    'FO|A4|SP': 57, 'FO|A3|SP': 87, 'FO|A2|SP': 179, 'FO|A2|MQ': 199, 'FO|A1|SP': 199, 'FO|A1|MQ': 219,
    'CW|A1|CW': 199, 'CW|A3|CW': 87, 'CW|A2|CW': 179
  }
};
const BUNDLE_PRICE = 665; // Full House Wall Art Bundle, single Default Title variant.

// ---------------- Retailers (name + candidate URLs) ----------------
const RETAILERS = [
  // RETIRED 22 Dec 2026 — Admira Home: store no longer exists (confirmed by the merchant). Kept for the record, not checked.
  // { name: 'Admira Home', urls: ['https://admirahome.com/products/black-marble-gold-wall-art-set-of-3-prints'] },
  { name: 'ASHKA', urls: ['https://ashkaraw.myshopify.com/products/artwork-mid-century-modern-set-of-3-wall-art-prints'] },
  // RETIRED 22 Dec 2026 — Assavendo Digital: store no longer exists (confirmed by the merchant). Kept for the record, not checked.
  // { name: 'Assavendo Digital', urls: ['https://mh2sa0-15.myshopify.com/en-uk/products/set-of-3-beach-wall-art-seashell-prints-for-home'] },
  // HISTORICAL — Avora Living: disconnected 14 Dec 2026 (confirmed by the merchant). Kept for the record, not checked.
  // { name: 'Avora Living', urls: ['https://avora-living.com/products/cherry-blossom-wall-art-japanese-set-of-3-framed-prints'] },
  { name: 'Baytana', urls: ['https://baytana.co.uk/products/office-home-decor-ideas-set-of-3-wall-art-prints'] },
  { name: 'Beare & Bracken', urls: ['https://bearebracken.com/products/bathroom-wall-accessories-ideas-set-of-3-art-prints'] },
  // Brass & Haven: old myshopify (historical) — https://vjpruy-zd.myshopify.com/products/framed-print-set-of-3-landscape-wall-art-for-living-room
  { name: 'Brass & Haven', status: 'pending', urls: ['https://brassandhaven.co.uk/'] },
  { name: 'Carousel Store', urls: ['https://www.carouselstore.co.uk/products/abstract-wall-art-painting-set-of-3-wall-art-prints'] },
  { name: 'Christmas gifts', urls: ['https://j22y-hr10d2-rg.myshopify.com/en-gb/products/custom-family-gifts-for-christmas-wall-art-print'] },
  { name: 'COVALIA ROOMFORM', urls: ['https://covalia-2.myshopify.com/products/oriental-wall-art-panels-japanese-moon-pampas-grass-beige-black-set-of-3'] },
  { name: 'DAB Chic & Vintage', urls: ['https://dabchicvintage.co.uk/products/framed-posters-for-living-room-set-of-3-wall-art-prints'] },
  { name: 'EarthenLight', urls: ['https://earthenlight.shop/products/framed-print-set-of-3-landscape-wall-art-for-living-room'] },
  { name: 'Fashamo', urls: ['https://www.fashamo.com/products/botanical-prints-boho-dried-floral-bouquet-wall-art-set-of-3'] },
  { name: 'First Home Giftshop', urls: ['https://firsthome.lt.direct/products/full-house-wall-art-bundle-decor-for-every-room-in-a-3-bedroom-home'] },
  { name: 'Flora & Home', urls: ['https://florahome.co.uk/products/tropical-wall-art-moody-botanical-bouquets-in-blue-pink-white-set-of-3'] },
  { name: 'GiftVolt', urls: ['https://giftvolt.co.uk/products/personalised-family-tree-wall-art-print'] },
  { name: 'Hearth & Gifted', urls: ['https://tggxpn-z1.myshopify.com/products/living-room-picture-wall-set-of-3-chinoiserie-wall-art-prints'] },
  { name: 'Heulog Glow', urls: ['https://www.heulogglow.com/products/kitchen-wall-art-shabby-chic-set-of-3-prints-aboutwallart'] },
  { name: 'Hstrends', urls: ['https://hstrends.com/products/boho-style-wall-decor-set-of-3-boho-women-wall-art-prints'] },
  { name: 'Hush Little Baby', urls: ['https://www.hush-little-baby.co.uk/products/space-nursery-set-of-3-wall-art-prints'] },
  { name: "Joe's Haven", status: 'pending', urls: ['https://joeshavenliving.co.uk/'] },
  { name: 'K15 Vault', urls: ['https://k15-vault.myshopify.com/products/scandi-wall-art-set-of-3-prints-minimalist-nordic-decor'] },
  { name: 'KEENORA', urls: ['https://keenora.myshopify.com/products/bathroom-wall-accessories-ideas-set-of-3-art-prints'] },
  { name: 'Lifestyle Boutique', urls: ['https://lifestyle-boutique.store/products/coffee-artwork-irish-coffee-flat-coffee-watercolour-illustration-wall-art-prints-set-of-3'] },
  { name: 'LUXORA LIFESTYLE', urls: ['https://luxoralifstyle.myshopify.com/products/framed-posters-for-living-room-set-of-3-wall-art-prints'] },
  { name: 'Mallow & Moss', urls: ['https://mallowandmoss.co.uk/products/home-office-wall-accessories-set-of-3-wall-art-prints'] },
  // MDL Inspired Living: old Christmas product (historical, not published yet) — https://mdl-inspiredliving.myshopify.com/products/christmas-decorations-wall-art-print
  { name: 'MDL Inspired Living', status: 'pending', urls: ['https://mdl-inspiredliving.myshopify.com/'] },
  { name: 'MOOAZAA', urls: ['https://www.mooazaa.co.uk/products/scandinavian-wall-decor-set-of-3-framed-wall-art'] },
  // RETIRED 22 Dec 2026 — NovaHome: store no longer exists (confirmed by the merchant). Kept for the record, not checked.
  // { name: 'NovaHome', urls: ['https://mm8nr0-gh.myshopify.com/products/living-room-wall-decor-set-of-3-asian-inspired-wall-art-prints'] },
  // Ordinova Home: old Christmas product (historical, site under construction) — https://ordinovahome.com/products/xmas-decorations-hanging-folk-christmas-decor
  { name: 'Ordinova Home', status: 'construction', urls: ['https://ordinovahome.com/'] },
  // RETIRED 22 Dec 2026 — Peppervale: disconnected from Collective (confirmed by the merchant). Kept for the record, not checked.
  // { name: 'Peppervale', urls: ['https://peppervale.co.uk/products/family-wall-art-personalised'] },
  { name: 'PersonalizedTasbihs4u', urls: ['https://personalizedtasbihs4u.com/products/islamic-wall-art-with-frame-for-living-room-set-of-3-wall-art-prints'] },
  { name: 'Richesz', urls: ['https://richesz.com/products/canvas-for-living-room-corinthians-13-4-5-peter-4-8-ephesians-4-2-botanical-bible-verse-wall-art-prints-set-of-3'] },
  { name: 'Rizmark', urls: ['https://rizmark.co.uk/products/set-of-3-floral-wall-art-prints-botanical-home-decor'] },
  { name: 'ROOTFOLK LTD', urls: ['https://rootfolkltd.com/products/artwork-in-kitchen-set-of-3-italian-lifestyle-wall-art-prints'] },
  { name: 'Royalcraft', urls: ['https://royalcraft.co.uk/products/abstract-landscape-set-of-3-wall-art-prints'] },
  { name: 'Smart Finds UK', urls: ['https://smartfindsuk.co.uk/products/xmas-decorations-hanging-folk-christmas-decor'] },
  { name: 'Solace Blanc', urls: ['https://solaceblanc.com/products/gold-artwork-for-living-room-set-of-3-feathers-wall-art-prints'] },
  { name: 'Sparkles Specialize', urls: ['https://sparklesspecialize.co.uk/products/japanese-wall-decor-set-of-3-landscape-art-prints'] },
  { name: 'The Coach House', urls: ['https://thecoachhouse.store/products/set-of-3-botanical-wall-art-prints'] },
  { name: 'The Foalyard', urls: ['https://thefoalyard.co.uk/products/about-wall-art-botanical-prints-wall-art-set-of-3'] },
  { name: 'The Seaview Collection', urls: ['https://www.theseaviewcollection.co.uk/products/coastal-wall-art-set-of-3-framed-pictures'] },
  { name: 'The Village Standard', urls: ['https://thevillagestandard.com/products/botanical-prints-set-of-3'] },
  { name: 'Topline Store', urls: ['https://www.toplinestore.co.uk/products/botanical-art-prints-set-of-3-wall-art-for-living-room'] },
  { name: 'Trend Home Depot', urls: ['https://trendhomedepot.com/products/framed-posters-for-living-room-set-of-3-wall-art-prints'] },
  // RETIRED 29 Dec 2026 — Vibelo Store: store no longer exists (confirmed by the merchant). Kept for the record, not checked.
  // { name: 'Vibelo Store', urls: ['https://vibelostore.com/products/xmas-decorations-hanging-folk-christmas-decor'] },
  { name: 'Well Kept Goods', urls: ['https://wellkeptgoods.co.uk/products/pressed-botanical-prints-set-of-three'] },
  { name: 'Wish Interiors', urls: ['https://wishinteriors.com/products/3-pictures-above-bed-set-of-3-framed-wall-art'] },
  { name: 'Adornations', urls: ['https://adornations.com/products/set-of-3-botanical-prints-framed-home-office-wall-art'] },
  { name: 'Homely', urls: ['https://homely-10190.myshopify.com/products/home-office-decor-ideas-for-him-set-of-3-framed-wall-art'] },
  { name: 'Via Heaven', urls: ['https://viaheaven.myshopify.com/products/bathroom-wall-accessories-ideas-set-of-3-art-prints'] },
  // Added 14 Dec 2026:
  { name: 'The Cozy Corner', urls: ['https://woody87.myshopify.com/products/contemporary-art-prints-blue-beige-abstract-marble-fluid-swirl-wall-art-set-of-3?_pos=1&_sid=60a11ec34&_ss=r&variant=59944257290504'] }, // SKU base OFFICELIVLND93
  { name: 'Recipe Compass Pantry', urls: ['https://recipecompasspantry.myshopify.com/products/japandi-wall-art-set-of-3-framed-prints?_pos=3&_sid=bd0b0aabe&_ss=r&variant=68407174758732'] }, // SKU base LIVLND21
  { name: 'Augustelle', status: 'pending', urls: ['https://augustelle.co.uk/'] },
  // Little Good Finds: old password store (historical) — https://qp3czp-i1.myshopify.com/password
  { name: 'Little Good Finds', status: 'pending', urls: ['https://littlegoodfinds.co.uk/'] },
  { name: 'Everyday Finds', status: 'pending', urls: ['https://13yk3u-jd.myshopify.com/'] },
  // Added 22 Dec 2026:
  { name: 'VIBEZARO', urls: ['https://gjivkx-u8.myshopify.com/products/cherry-blossom-wall-art-japanese-set-of-3-framed-prints?variant=68591637233996&_pos=1&_sid=6ff799ef2&_ss=r'] }, // SKU base LIVJPN3
  { name: 'Nook & Neat', urls: ['https://nookandneat-store.myshopify.com/products/pictures-for-living-room-neutral-set-of-3-wall-art?_pos=1&_psq=wall&_psid=4a6f4afef&_ss=e'] }, // SKU base LIVMIDCEN1 — all 27 variants were sold out; keep monitoring
  { name: 'KOKE House', urls: ['https://kokehouse.co.uk/products/chinoiserie-wall-art-botanical-birds-blossoms-teal-beige-set-of-3?_pos=7&_psq=wall+art&_psid=891753304&_ss=e&variant=54410324476170'] }, // SKU base OFFICELIVLND86
  { name: 'Mel Luxury', urls: ['https://melluxury.co.uk/products/japanese-decor-art-prints-set-of-3-framed-wall-art?_pos=3&_psq=wall&_psid=b21ff06db&_ss=e'] }, // SKU base LIVLND29
  { name: 'BINNIE Home & Heritage', urls: ['https://binniehome.co.uk/products/botanical-artwork-set-of-3-wall-art-prints?_pos=2&_sid=e83a903e6&_ss=r&variant=56638760845691'] }, // SKU base BOTBLUE1B
  { name: 'Bunting & Bloom', urls: ['https://buntingandbloom.myshopify.com/products/personalised-valentines-wall-art-set-of-3?_pos=1&_psq=wall+a&_psid=052167383&_ss=e'] }, // SKU base LOVE2 — all £1.99 above ours (above = no alert)
  { name: 'MAXORA', urls: ['https://maxoraco.com/products/boho-style-home-decoration-fashion-wall-art-print?_pos=1&_psq=wall+art&_psid=eda4ac89f&_ss=e&variant=55411164447048'] }, // SKU base FASHPRNT3
  { name: 'HomeReady Store', urls: ['https://520kus-pi.myshopify.com/products/best-wall-art-for-living-room-set-of-3-beach-decor-wall-art-prints?_pos=1&_psq=wall+art&_psid=351dcdf81&_ss=e&variant=60354897936732'] }, // SKU base TRAVSEASIDE03 — Collective "HomeReady Studio" = same store, one entry only
  // Added 29 Dec 2026 — with products (verified by Mae, prices equal):
  { name: 'NEXORA', urls: ['https://704k4k-iq.myshopify.com/products/set-of-3-floral-wall-art-prints-botanical-home-decor?_pos=1&_psq=wall+art&_psid=b0f924baf&_ss=e&variant=65543220199754'] }, // SKU base LIVBOT19
  { name: 'Abshaar', urls: ['https://abshaar-store.myshopify.com/products/islamic-wall-art-uk-set-of-2-gold-calligraphy-prints?_pos=1&_psq=wall+art&_psid=fdb5bca17&_ss=e&variant=69755230355846'] }, // SKU base ISLWOOD1 (set of 2)
  { name: 'Clever home solutions', urls: ['https://cleverhomesolutionsuk.myshopify.com/products/set-of-3-floral-wall-art-prints-botanical-home-decor?_pos=1&_psq=wall+a&_psid=cbb525252&_ss=e'] }, // SKU base LIVBOT19 — different store from NEXORA, same product
  { name: 'Gathered Decor', urls: ['https://gathereddecor.com/products/framed-print-set-of-3-landscape-wall-art-for-living-room?_pos=1&_psq=wall+art&_psid=fb9313195&_ss=e&variant=56545630847305'] }, // SKU base LIVLND2
  { name: 'Faryal Nest', urls: ['https://faryalnest.myshopify.com/products/kitchen-art-set-of-2-shabby-chic-botanical-prints?_pos=1&_psq=wall+art&_psid=9063347b7&_ss=e&variant=68802908062027'] }, // SKU base KITCHBOTH2 (set of 2)
  { name: 'Koozaro', urls: ['https://koozaro.myshopify.com/products/botanical-wall-art-set-of-3-sage-green-gold-prints?_pos=2&_psq=wall+art&_psid=bb71117d3&_ss=e&variant=68644988256588'] }, // SKU base BOTTRAD1
  { name: 'London Store', urls: ['https://agsrhj-nh.myshopify.com/products/prints-for-hallway-set-of-3-christian-wall-art?_pos=1&_sid=dfffbfd5f&_ss=r&variant=58786827829591'] }, // SKU base LIVLND58
  // Added 29 Dec 2026 — pending publication / opening (scanned weekly; no protected content accessed):
  { name: 'De Luay Interiors', status: 'pending', urls: ['https://www.deluay.co.uk/'] },
  { name: 'Sageheart Living', status: 'pending', urls: ['https://sageheartliving.co.uk/'] },
  { name: 'Haven & Handy', status: 'pending', urls: ['https://havenandhandy.com/'] }, // store not public yet (was /password)
  { name: 'The Room Ritual', status: 'pending', urls: ['https://eadb-7jaa5p-gp.myshopify.com/'] }, // store not public yet (was /password)
  // Added 29 Dec 2026 — live per Mae but no confirmed URL yet; surfaced weekly so the link can be found:
  { name: 'The British home co.', status: 'needurl', urls: [] },
  { name: 'My Store', status: 'needurl', urls: [] }
];

// ---------------- GitHub ----------------
async function ghGet(path) {
  if (!GITHUB_TOKEN) return { json: null, sha: null };
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${path}`, { headers: { 'Authorization': `token ${GITHUB_TOKEN}`, 'Accept': 'application/vnd.github.v3+json' } });
  if (!r.ok) return { json: null, sha: null };
  const d = await r.json();
  let json = null; try { json = JSON.parse(Buffer.from(d.content, 'base64').toString('utf-8')); } catch (e) {}
  return { json, sha: d.sha };
}
async function ghPut(path, obj, message) {
  if (!GITHUB_TOKEN) return false;
  const cur = await ghGet(path);
  const body = { message: message || `collective-price-guard ${path}`, content: Buffer.from(JSON.stringify(obj, null, 2)).toString('base64') };
  if (cur.sha) body.sha = cur.sha;
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${path}`, { method: 'PUT', headers: { 'Authorization': `token ${GITHUB_TOKEN}`, 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.ok;
}

// ---------------- Web reading ----------------
async function fetchText(url, tries) {
  tries = tries || 3;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AWA-price-monitor)', 'Accept': '*/*' } });
      if (r.status === 429) { await sleep(2500 * (i + 1)); continue; }
      const text = r.ok ? await r.text() : '';
      return { ok: r.ok, status: r.status, text };
    } catch (e) { await sleep(1200 * (i + 1)); }
  }
  return { ok: false, status: 0, text: '' };
}

function productUrl(urls) {
  for (const u of (urls || [])) { if (u && u.indexOf('/products/') !== -1) return u.split('?')[0].replace(/\/$/, ''); }
  return null;
}

// Store origin (scheme + host) from the first URL. Used to scan a store that has no product URL yet.
function storeRoot(urls) {
  const u = (urls && urls[0]) || '';
  const m = u.match(/^https?:\/\/[^/]+/);
  return m ? m[0] : null;
}

// Set count from the product title/handle.
function setCount(title, handle) {
  const s = lc(title) + ' ' + lc(handle);
  if (/full house|\bbundle\b/.test(s)) return 'bundle';
  if (/set of 3|set of three|set-of-3|x\s?3\b/.test(s)) return 'x3';
  if (/set of 2|set of two|set-of-2|x\s?2\b/.test(s)) return 'x2';
  return 'x1';
}

// Classify a variant's options into FRAME|SIZE|PAPER. Returns the grid key, or null if unreadable.
function classify(optionValues) {
  const s = optionValues.map(lc).join(' | ');
  // frame
  let frame = null;
  if (/unframed|non[- ]?encadr|sans cadre|no frame|frameless/.test(s)) frame = 'UN';
  else if (/canvas/.test(s)) frame = 'CW';
  else if (/black/.test(s)) frame = 'FB';
  else if (/white/.test(s)) frame = 'FW';
  else if (/oak|wood/.test(s)) frame = 'FO';
  // size
  let size = null;
  if (frame === 'CW') {
    if (/20 ?x ?30|50 ?x ?76/.test(s)) size = 'A1';
    else if (/12 ?x ?16|30\.5/.test(s)) size = 'A3';
    else if (/16 ?x ?22|40\.65/.test(s)) size = 'A2';
  } else {
    if (/\ba4\b|21 ?x ?29\.7/.test(s)) size = 'A4';
    else if (/\ba3\b|29\.7 ?x ?42/.test(s)) size = 'A3';
    else if (/\ba2\b|42 ?x ?59\.4/.test(s)) size = 'A2';
    else if (/\ba1\b|20 ?x ?30|50 ?x ?76/.test(s)) size = 'A1';
  }
  // paper
  let paper = null;
  if (frame === 'CW') paper = 'CW';
  else if (/museum|matte|290/.test(s)) paper = 'MQ';
  else if (/satin|photo|280/.test(s)) paper = 'SP';
  else if (size === 'A4' || size === 'A3') paper = 'SP'; // A4/A3 have only SP in our grid
  if (!frame || !size || !paper) return null;
  return frame + '|' + size + '|' + paper;
}

function variantLabel(v) {
  const vals = [v.option1, v.option2, v.option3].filter(Boolean);
  return vals.join(' / ') || (v.title || '').trim() || 'variant';
}

// A store that hasn't published yet (status 'pending') or whose site is being rebuilt
// (status 'construction'). We scan its public product list weekly and look for About Wall Art
// products. If one is live, we compare it like any other store; if not, we report it under a
// pending / under-construction label (never as a technical error). We never sign in or open a
// password-protected page: a closed store simply reads as "still pending".
async function checkPending(ret) {
  const construction = ret.status === 'construction';
  const label = (construction ? '🚧 web en construcción' : '⏳ pendiente de publicación');
  const root = storeRoot(ret.urls);
  const out = { store: ret.name, url: root, bucket: 'notChecked', reason: label + ' — todavía sin productos About Wall Art', items: [] };
  if (!root) { out.reason = label; return out; }

  const r = await fetchText(root + '/products.json?limit=250');
  if (!r.ok || !r.text) { out.reason = label + ' (todavía no pude ver sus productos)'; return out; }
  let data; try { data = JSON.parse(r.text); } catch (e) { out.reason = label + ' (tienda cerrada o con contraseña)'; return out; }
  const products = Array.isArray(data.products) ? data.products : [];
  const awa = products.filter(p => /about\s*wall\s*art/i.test(String(p.vendor || '')));
  if (!awa.length) { return out; } // still pending — reason already set

  // Published! Compare the first About Wall Art product using the normal, proven path.
  const handle = awa[0].handle;
  const sub = await checkStore({ name: ret.name, urls: [root + '/products/' + handle] });
  if (sub.bucket === 'ok' || sub.bucket === 'notChecked') {
    sub.reason = '✅ ' + ret.name + ' ya publicó (' + handle + ') — revisá y agregá su link de producto a la lista';
    sub.bucket = 'notChecked'; // surface it so Mae sees it went live, even when the price is fine
  }
  return sub;
}

// ---------------- One store ----------------
async function checkStore(ret) {
  if (ret.status === 'pending' || ret.status === 'construction') return await checkPending(ret);
  // Store Mae marked as live but with no confirmed URL yet: surface it so the link can be found. Never guess a domain.
  if (ret.status === 'needurl') {
    return { store: ret.name, url: null, bucket: 'notChecked', reason: '📍 falta identificar su URL — Mae la marca como live; conseguir su web para poder chequear', items: [] };
  }
  const out = { store: ret.name, url: null, bucket: 'notChecked', reason: '', items: [] };
  const pUrl = productUrl(ret.urls);
  if (!pUrl) { out.reason = 'no hay URL de producto (no pude identificar el producto)'; return out; }
  out.url = pUrl;

  // PRICES + CURRENCY from .json, asking for UK pricing (?country=GB) so Shopify Markets gives us
  // the real GBP price a UK customer pays, regardless of where our server sits.
  const jr = await fetchText(pUrl + '.json?country=GB');
  if (jr.status === 404) { out.reason = 'producto no encontrado (404)'; return out; }
  if (!jr.ok || !jr.text) { out.reason = 'no pude abrir la página' + (jr.status ? ' (' + jr.status + ')' : ''); return out; }
  let pj; try { pj = JSON.parse(jr.text); } catch (e) { out.reason = 'la página no devolvió datos legibles'; return out; }
  const prod = (pj && pj.product) ? pj.product : {};
  const variants = Array.isArray(prod.variants) ? prod.variants : [];
  if (!variants.length) { out.reason = 'el producto no tiene variantes legibles'; return out; }

  // currency = per-variant price_currency (base). Take the first one present.
  let currency = null;
  for (const v of variants) { if (v.price_currency) { currency = String(v.price_currency).toUpperCase(); break; } }

  // AVAILABILITY from .js (live stock; matched by variant id). If .js can't be read, availability
  // is unknown — we still compare prices but never claim "unavailable".
  const availById = {};
  let haveAvail = false;
  const js = await fetchText(pUrl + '.js?country=GB');
  if (js.ok && js.text) { try { const jd = JSON.parse(js.text); if (Array.isArray(jd.variants)) { haveAvail = true; for (const v of jd.variants) availById[v.id] = !!v.available; } } catch (e) {} }

  const set = setCount(prod.title, prod.handle);
  const availableCount = haveAvail ? variants.filter(v => availById[v.id]).length : variants.length;

  // BUNDLE: single fixed price
  if (set === 'bundle') {
    if (haveAvail && availableCount === 0) { out.bucket = 'unavailable'; return out; }
    if (currency && currency !== 'GBP') { out.reason = 'precios en ' + currency + ', no comparo (no es GBP)'; return out; }
    if (currency !== 'GBP') { out.reason = 'no pude confirmar que la moneda sea libras (GBP)'; return out; }
    const v = variants[0];
    const price = parseFloat(v.price);
    if (isFinite(price) && price < BUNDLE_PRICE) { out.bucket = 'below'; out.items.push({ variant: variantLabel(v), price: r2(price), ref: BUNDLE_PRICE, diff: r2(BUNDLE_PRICE - price) }); return out; }
    out.bucket = 'ok'; return out;
  }

  const grid = GRID[set];
  let classified = 0;
  const below = [];
  for (const v of variants) {
    const key = classify([v.option1, v.option2, v.option3].filter(Boolean));
    if (!key || !(key in grid)) continue;
    classified++;
    const price = parseFloat(v.price);
    if (!isFinite(price)) continue;
    const ref = grid[key];
    if (price < ref) {
      // Mark a below-price variant that is out of stock, so the alert says so (rule: indicarlo expresamente).
      let vlabel = variantLabel(v);
      if (haveAvail && !availById[v.id]) vlabel += ' (AGOTADA)';
      below.push({ variant: vlabel, price: r2(price), ref, diff: r2(ref - price) });
    }
  }

  if (currency && currency !== 'GBP') { out.reason = 'precios en ' + currency + ', no comparo (no es GBP)'; return out; }
  if (haveAvail && availableCount === 0) { out.bucket = 'unavailable'; return out; }
  if (classified === 0) { out.reason = 'no pude leer las opciones (marco/tamaño/papel) para comparar'; return out; }
  if (below.length) {
    if (currency === 'GBP') { out.bucket = 'below'; out.items = below; return out; }
    out.reason = 'hay precios más bajos, pero no pude confirmar que estén en libras (GBP)'; return out;
  }
  if (currency !== 'GBP') { out.reason = 'no pude confirmar que la moneda sea libras (GBP)'; return out; }
  out.bucket = 'ok';
  return out;
}

// Build an English prompt for Kickstart, listing the stores that failed or came back below price.
function buildKickstartPrompt(items) {
  const lines = items.map((s, i) => (i + 1) + '. ' + s.store + ' — ' + (s.link || '(no link)') + ' — issue: ' + s.issue);
  return [
    'You resell About Wall Art products. Check each store below. Open its link, find the products by',
    'vendor "About Wall Art", and report back in GBP (British pounds):',
    ' - the price of each option (frame / size / paper)',
    ' - whether it is in stock',
    ' - whether any price is BELOW ours, and by how much.',
    '',
    'Stores to check:',
    lines.join('\n'),
    '',
    'If a link is a store homepage (not a product page), search that store for About Wall Art products',
    'and check those. Reply as a short list: store -> OK / below (how much) / still cannot read (why).'
  ].join('\n');
}

// ---------------- Handler ----------------
module.exports = async (req, res) => {
  const q = (req.query || {});
  const dry = q.dry === '1' || q.dry === 'true';
  const debug = q.debug === '1' || q.debug === 'true';

  const below = [], unavailable = [], notChecked = [];
  const kickstartItems = [];
  const detail = [];
  let okCount = 0;

  for (const ret of RETAILERS) {
    let r;
    try { r = await checkStore(ret); }
    catch (e) { r = { store: ret.name, url: productUrl(ret.urls), bucket: 'notChecked', reason: 'error inesperado: ' + (e && e.message ? e.message : String(e)), items: [] }; }
    detail.push(r);
    if (r.bucket === 'below') below.push({ store: r.store, url: r.url, items: r.items });
    else if (r.bucket === 'unavailable') unavailable.push({ store: r.store, url: r.url });
    else if (r.bucket === 'ok') okCount++;
    else notChecked.push({ store: r.store, url: r.url, reason: r.reason });

    // Collect the ones Kickstart should re-check: below our price, or we could not check (incl. wrong currency).
    if (r.bucket === 'below' || r.bucket === 'notChecked') {
      const link = r.url || (ret.urls && ret.urls[0]) || '';
      const issue = r.bucket === 'below'
        ? 'below our price: ' + (r.items || []).map(it => it.variant + ' £' + Number(it.price).toFixed(2) + ' vs our £' + Number(it.ref).toFixed(2)).join('; ')
        : r.reason;
      kickstartItems.push({ store: r.store, link, issue });
    }
    await sleep(900); // be gentle: avoid rate limits across ~47 stores
  }

  const sortByStore = (a, b) => a.store.localeCompare(b.store);
  below.sort(sortByStore); unavailable.sort(sortByStore); notChecked.sort(sortByStore);
  kickstartItems.sort(sortByStore);
  const kickstartPrompt = kickstartItems.length ? buildKickstartPrompt(kickstartItems) : '';

  const summary = {
    version: VERSION,
    ranAt: new Date().toISOString(),
    tz: 'Europe/London',
    checked: RETAILERS.length,
    okCount,
    shouldEmail: (below.length + unavailable.length + notChecked.length) > 0,
    below, unavailable, notChecked,
    kickstartPrompt
  };

  if (!dry) {
    const saved = await ghPut(SUMMARY_FILE, summary, `collective-price-guard run ${summary.ranAt}`);
    summary.saved = saved; // so a run can tell whether the summary actually persisted
  } else {
    summary.saved = false;
    summary.dryRun = true;
  }

  if (debug) summary.detail = detail;
  res.status(200).json(summary);
};
