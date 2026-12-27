// shopify-video.js — v2.2 (27 Dec 2026)
// v2.1: two fixes after the first live test:
//   (1) Metricool CSV import rejected the YouTube category display name ("Howto & Style") even
//       though its UI dropdown accepts it (Type=VIDEO / Privacy=PUBLIC are codes and import fine).
//       The exact CSV category token is undocumented, so the category column is now left BLANK —
//       the video still publishes and YouTube auto-categorises it. No guessed token.
//   (2) Removed the "queued/publishing" marking. Building the Metricool file no longer flags the
//       video, so it stays selectable until it is REALLY live on YouTube — a failed/aborted
//       Metricool import no longer hides a video from the publish list.
// v2.0: YouTube overflow for products WITHOUT a video (Shopify's 250 hosted-video cap is full).
//       The 250 native videos are NOT touched. New actions:
//         ?action=version                          -> backend version (the page checks this)
//         ?action=count-hosted                     -> how many native/hosted videos are used (250 counter)
//         ?action=youtube-list                     -> Drive videos, matched product, YouTube state
//         POST { action:'youtube-build-metricool' }-> build the Metricool import CSV for selected videos
//         POST { action:'youtube-attach' }         -> read the playlist, attach each YouTube URL to its
//                                                      product as an EXTERNAL_VIDEO at image 2 (also the vigilante)
//       A YouTube video is attached ONLY to a product that has NO video yet (native OR external).
// v1.7: manual "Mark as done" (action 'mark-done') + "Unmark done" (action 'unmark-done').
//       Lets the user clear videos already sent before the retry fix existed (never logged).
//       A manual log entry is flagged {manual:true} and always counts as "sent".
// v1.6: (1) metafield lookup now scans up to 50 matches and picks the EXACT code, so a short
//       code that is the prefix of longer ones (e.g. LIVLND2 vs LIVLND20..29) is found.
//       (2) backup matcher: the manual "Match" box also accepts a pasted product URL — matched
//       by handle (exact) and remembered across reloads (overrides now store an optional handle).
// v1.5: the GitHub "sent" log + manual-fix saves now RETRY on GitHub hiccups
//       (409/422/500/502/503/504), re-reading each attempt. Fixes videos you Sent/Replaced
//       not staying marked "sent" (a single failed save used to be swallowed silently).
// v1.4: match the product DIRECTLY by the custom.sku_for_print_files metafield
//       (query "metafield:custom.sku_for_print_files:CODE"). Fixes "No product found"
//       when a product's variant SKU is doubled/odd (e.g. LIVLND86LIVLND86-...), because
//       the print-file metafield is still clean (LIVLND86) and now drives the lookup.
// v1.2: (1) manual SKU fixes are saved to data/sq-video-overrides.json and re-applied on
//       every load (action 'manual-match'). (2) push accepts a `replace` flag that first
//       removes any existing video(s) on the product, then pushes the new one.
// v1.1: "sent" state comes ONLY from the github log (videos pushed by this tool), verified
//       against the live product. A pre-existing/different video is left alone (2 videos).
// Backend for the Shopify Video Uploader tool.
// Pushes square videos from the Google Drive folder "SHOPIFY SQ VIDEOS" to the
// correct Shopify product as a Video, placed at position 2. No local storage.
//
// Actions:
//   GET  ?action=list                                   -> list Drive videos, match to products, sent-state
//   GET  ?action=match&sku=XXX                          -> match one (manually typed) SKU to a product
//   POST { action:'push', fileId, fileName, productId } -> download from Drive, upload as VIDEO, move to slot 2
//   POST { action:'undo', productId, videoId }          -> remove that video from the product (resend later)
//
// Matching: video filename -> SKU (everything before the first space, UPPERCASED) ->
//           product found DIRECTLY by its custom.sku_for_print_files metafield
//           (query "metafield:custom.sku_for_print_files:CODE"), then verified by reading that
//           same metafield back. This is the real print-file code, so odd variant SKUs don't matter.
//
// Drive access: a Google Apps Script web app over the "SHOPIFY SQ VIDEOS" folder (runs as mae).
//   >>> After you deploy the script, paste its /exec URL into SQ_VIDEOS_URL below
//       (or set a Vercel env var SQ_VIDEOS_URL). <<<

const SQ_VIDEOS_URL = process.env.SQ_VIDEOS_URL || 'https://script.google.com/macros/s/AKfycbzpuelyoe4gnuQa1zZsuPOcYWWRjNyvjf-L9ECm_J5EVH2-WJQF7wo9jI2mPbI4HtO1/exec';
const SQ_VIDEOS_KEY = process.env.SQ_VIDEOS_KEY || 'awa-sqvideos-2026';

const REPO = 'aboutwallart/seo-tools';
const LOG_FILE = 'data/sq-video-log.json';
const OVERRIDES_FILE = 'data/sq-video-overrides.json'; // saved manual SKU fixes (fileId -> sku)
const API_VERSION = '2025-01';

// ---- YouTube overflow (v2.0) ----
const BACKEND_VERSION = '2.2';                          // the page checks this and warns if the backend is older
// v2.2: the YouTube description now guarantees the fixed parts (shop link, free-tools link, hub link,
//       "Follow us" socials, hashtags) AND the trailing "SKU: XXX" matching line always fit inside the
//       character limit. Only the product-pulled intro is shortened, and only when the whole thing would
//       otherwise overflow: it is rewritten shorter by Claude Haiku (cheapest model), falling back to a
//       clean last-full-sentence cut if the AI key is missing or the call fails — so the build never breaks
//       and the SKU line is never dropped.
const YT_LOG_FILE = 'data/yt-video-log.json';           // products this tool attached a YouTube video to
const YT_PLAYLIST_NAME = 'Wall Art Ideas for Every Room';
const YT_CHANNEL_HANDLE = 'aboutwallart7105';
const HOSTED_VIDEO_LIMIT = 250;                         // Shopify plan cap on hosted (native) videos

// Fixed footer links for the YouTube description (same as the social tool)
const YT_SHOP = 'https://aboutwallart.com';
const YT_FREE = 'https://aboutwallart.com/pages/free-interior-design-education';
const YT_HUB  = 'https://aboutwallart.com/blogs/news-articles-home-decor-inspiration';
const YT_SOCIALS = [
  'Instagram: https://instagram.com/aboutwallart',
  'TikTok: https://tiktok.com/@aboutwallart',
  'Pinterest: https://www.pinterest.com/aboutwallartstore',
  'Facebook: https://facebook.com/aboutwallart',
  'LinkedIn: https://www.linkedin.com/company/about-wall-art',
  'Threads: https://www.threads.net/@aboutwallart',
  'X: https://x.com/about_wall'
];

// Mae's cluster system — the ONLY tags allowed on a published video. Product tags that are NOT
// in this list are administrative and must never be used. slug -> readable ("living-room-decor" -> "living room decor").
const CLUSTER_TAGS = {
  room: ['babies-kids-decor','bathroom-decor','bedroom-decor','breakfast-nook-decor','dressing-room-decor','dining-room-decor','fireplace-decor','games-room-decor','hallway-decor','home-bar-decor','kitchen-decor','laundry-room-decor','living-room-decor','pets-decor','office-decor','outdoor-decor','teens-decor','above-fireplace-decor'],
  style: ['abstract-style','bohemian-style','chinoiserie-style','christian-style','coastal-style','coffee-style','contemporary-style','eclectic-style','maximalist-style','farmhouse-style','french-country-style','islamic-style','japandi-style','marble-style','minimalist-style','scandinavian-style','shabby-chic-style','sun-moon-style','travel-style','tropical-style','wildlife-style','zen-style','industrial-style','masculine-style','mediterranean-style','mid-century-style','moroccan-style','old-money-style','preppy-style','transitional-style','biophilic-style','black-white-style'],
  colour: ['black-white','earth-toned','gold-accents','pastel-tones','pink-tones','neutral-tones','teal-tones','blue-tones'],
  accessory: ['appliances-decor','bar-decor','candles','clocks','sculptures','desk-decor','fireplace-accessories','shelves','foot-stools','games-decor','garden-decor','kitchen-accessories','lamps-lighting','mirrors','plants-pots','pet-accessories','rugs','storage-solutions','tableware','textiles','toilet-accessories','wall-panels','wallpaper'],
  occasion: ['birthday-decor','birthstone-decor','christmas-decor','family-decor','love-decor','zodiac-decor']
};
const CLUSTER_ALL = new Set(
  [].concat(CLUSTER_TAGS.room, CLUSTER_TAGS.style, CLUSTER_TAGS.colour, CLUSTER_TAGS.accessory, CLUSTER_TAGS.occasion)
);

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') { res.status(200).end(); return; }

  const shopifyDomain = process.env.SHOPIFY_STORE_DOMAIN;
  const accessToken = process.env.SHOPIFY_ACCESS_TOKEN;
  const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
  if (!shopifyDomain || !accessToken) return res.status(500).json({ ok: false, error: 'Shopify credentials not configured' });

  const gqlUrl = `https://${shopifyDomain}/admin/api/${API_VERSION}/graphql.json`;

  async function shopify(query, variables) {
    const r = await fetch(gqlUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
      body: JSON.stringify({ query, variables })
    });
    const d = await r.json();
    if (d.errors) throw new Error(typeof d.errors === 'string' ? d.errors : JSON.stringify(d.errors));
    return d.data;
  }

  // ---- GitHub "sent" log (missing file = empty log, self-healing) ----
  async function logGet() {
    if (!GITHUB_TOKEN) return { entries: [], sha: null };
    const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${LOG_FILE}`, {
      headers: { 'Authorization': `token ${GITHUB_TOKEN}`, 'Accept': 'application/vnd.github.v3+json' }
    });
    if (!r.ok) return { entries: [], sha: null };
    const d = await r.json();
    let entries = [];
    try { entries = JSON.parse(Buffer.from(d.content, 'base64').toString('utf-8')); } catch (e) { entries = []; }
    if (!Array.isArray(entries)) entries = [];
    return { entries, sha: d.sha };
  }
  // Re-read + mutate + write, retrying on GitHub conflicts (409/422) and transient
  // server errors (500/502/503/504). Re-reading the sha each attempt avoids losing a
  // sibling's entry when several videos are sent at once. (Same fix as api/social.js.)
  async function logSave(mutate, message) {
    if (!GITHUB_TOKEN) return;
    for (let attempt = 0; attempt < 6; attempt++) {
      const { entries, sha } = await logGet();
      const next = mutate(entries.slice());
      const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${LOG_FILE}`, {
        method: 'PUT',
        headers: { 'Authorization': `token ${GITHUB_TOKEN}`, 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, content: Buffer.from(JSON.stringify(next, null, 2)).toString('base64'), ...(sha ? { sha } : {}) })
      });
      if (r.ok) return;
      if (r.status === 409 || r.status === 422 || r.status === 500 || r.status === 502 || r.status === 503 || r.status === 504) {
        await new Promise(function (res) { setTimeout(res, 400 * (attempt + 1)); }); continue;
      }
      throw new Error('GitHub log save failed: ' + r.status + ' ' + await r.text());
    }
    throw new Error('Log save could not complete — please try again.');
  }

  // ---- Saved manual fixes (survive reloads): [{fileId, fileName, sku, handle}] ----
  //      handle (optional) = matched via the product's live URL, so reload re-finds it exactly.
  async function overridesGet() {
    if (!GITHUB_TOKEN) return { arr: [], map: {}, byId: {}, sha: null };
    const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${OVERRIDES_FILE}`, {
      headers: { 'Authorization': `token ${GITHUB_TOKEN}`, 'Accept': 'application/vnd.github.v3+json' }
    });
    if (!r.ok) return { arr: [], map: {}, byId: {}, sha: null };
    const d = await r.json();
    let arr = [];
    try { arr = JSON.parse(Buffer.from(d.content, 'base64').toString('utf-8')); } catch (e) { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    const map = {}, byId = {};
    arr.forEach(o => {
      if (o && o.fileId) {
        byId[o.fileId] = { sku: o.sku ? String(o.sku).toUpperCase() : '', handle: o.handle || '' };
        if (o.sku) map[o.fileId] = String(o.sku).toUpperCase();
      }
    });
    return { arr, map, byId, sha: d.sha };
  }
  async function overridesSave(mutate, message) {
    if (!GITHUB_TOKEN) return;
    for (let attempt = 0; attempt < 6; attempt++) {
      const { arr, sha } = await overridesGet();
      const next = mutate(arr.slice());
      const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${OVERRIDES_FILE}`, {
        method: 'PUT',
        headers: { 'Authorization': `token ${GITHUB_TOKEN}`, 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, content: Buffer.from(JSON.stringify(next, null, 2)).toString('base64'), ...(sha ? { sha } : {}) })
      });
      if (r.ok) return;
      if (r.status === 409 || r.status === 422 || r.status === 500 || r.status === 502 || r.status === 503 || r.status === 504) {
        await new Promise(function (res) { setTimeout(res, 400 * (attempt + 1)); }); continue;
      }
      throw new Error('GitHub overrides save failed: ' + r.status + ' ' + await r.text());
    }
    throw new Error('Overrides save could not complete — please try again.');
  }

  function skuFromName(name) {
    return String(name || '').split(' ')[0].replace(/\.[^.]+$/, '').trim().toUpperCase();
  }

  function nodeToMatch(node) {
    if (!node) return null;
    const mnodes = node.media.edges.map(e => e.node);
    const videos = mnodes.filter(n => n.mediaContentType === 'VIDEO');
    const hasAnyVideo = mnodes.some(n => n.mediaContentType === 'VIDEO' || n.mediaContentType === 'EXTERNAL_VIDEO');
    return {
      productId: node.id,
      title: node.title,
      handle: node.handle,
      url: node.onlineStoreUrl || `https://aboutwallart.com/products/${node.handle}`,
      metafieldSku: node.metafield ? node.metafield.value : null,
      hasVideo: videos.length > 0,      // native (hosted) video only — used by the Shopify tab
      hasAnyVideo: hasAnyVideo,         // native OR external (YouTube) — used by the YouTube tab
      videoIds: videos.map(v => v.id)   // all native video ids currently on the product
    };
  }

  // Match a SKU -> product DIRECTLY by the print-file metafield (the real code), verified by reading it back.
  // We ask for up to 50 because a short code (e.g. LIVLND2) is the PREFIX of longer ones
  // (LIVLND20..29), so the exact one can sit well past the first 10 results.
  async function matchSku(sku) {
    const data = await shopify(`
      query($q: String!) {
        products(first: 50, query: $q) {
          edges { node {
            id title handle onlineStoreUrl
            metafield(namespace: "custom", key: "sku_for_print_files") { value }
            media(first: 50) { edges { node { mediaContentType ... on Video { id status } } } }
          } }
        }
      }`, { q: `metafield:custom.sku_for_print_files:${sku}` });
    const nodes = ((data.products && data.products.edges) || []).map(e => e.node);
    let node = nodes.find(n => n.metafield && String(n.metafield.value).trim().toUpperCase() === sku);
    if (!node && nodes.length === 1) node = nodes[0]; // single unambiguous hit
    return nodeToMatch(node);
  }

  // Backup matcher: find a product straight from its live URL / handle (exact, never ambiguous).
  async function matchByHandle(handle) {
    const data = await shopify(`
      query($q: String!) {
        products(first: 1, query: $q) {
          edges { node {
            id title handle onlineStoreUrl
            metafield(namespace: "custom", key: "sku_for_print_files") { value }
            media(first: 50) { edges { node { mediaContentType ... on Video { id status } } } }
          } }
        }
      }`, { q: `handle:${handle}` });
    const node = (((data.products && data.products.edges) || []).map(e => e.node))[0];
    return nodeToMatch(node);
  }

  // Pull the product handle out of a pasted aboutwallart product URL. Returns null if it isn't a product URL.
  function handleFromUrl(raw) {
    const m = String(raw || '').trim().match(/\/products\/([^/?#\s]+)/i);
    return m ? m[1].toLowerCase() : null;
  }

  async function driveDownload(fileId) {
    const r = await fetch(`https://drive.google.com/uc?export=download&id=${fileId}`, { redirect: 'follow' });
    if (!r.ok) throw new Error('Drive download failed: ' + r.status);
    const ab = await r.arrayBuffer();
    return Buffer.from(ab);
  }

  async function getVideos(productId) {
    const d = await shopify(`query($id:ID!){ product(id:$id){ media(first:50){ edges{ node{ mediaContentType ... on Video { id status } } } } } }`, { id: productId });
    return d.product.media.edges.map(e => e.node).filter(n => n.mediaContentType === 'VIDEO');
  }

  async function waitReady(productId, videoId, tries) {
    tries = tries || 20;
    for (let i = 0; i < tries; i++) {
      const v = (await getVideos(productId)).find(x => x.id === videoId);
      if (v && v.status === 'READY') return true;
      if (v && v.status === 'FAILED') return false;
      await new Promise(r => setTimeout(r, 3000));
    }
    return false;
  }

  // ================= YouTube overflow helpers (v2.0) =================

  // Generic GitHub JSON read / race-safe save (used by the YouTube log + Metricool queue).
  async function ghJsonGet(file) {
    if (!GITHUB_TOKEN) return { data: [], sha: null };
    const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${file}`, {
      headers: { 'Authorization': `token ${GITHUB_TOKEN}`, 'Accept': 'application/vnd.github.v3+json' }
    });
    if (!r.ok) return { data: [], sha: null };
    const d = await r.json();
    let data = []; try { data = JSON.parse(Buffer.from(d.content, 'base64').toString('utf-8')); } catch (e) { data = []; }
    if (!Array.isArray(data)) data = [];
    return { data, sha: d.sha };
  }
  async function ghJsonSave(file, mutate, message) {
    if (!GITHUB_TOKEN) return;
    for (let attempt = 0; attempt < 6; attempt++) {
      const { data, sha } = await ghJsonGet(file);
      const next = mutate(data.slice());
      const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${file}`, {
        method: 'PUT',
        headers: { 'Authorization': `token ${GITHUB_TOKEN}`, 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, content: Buffer.from(JSON.stringify(next, null, 2)).toString('base64'), ...(sha ? { sha } : {}) })
      });
      if (r.ok) return;
      if (r.status === 409 || r.status === 422 || r.status === 500 || r.status === 502 || r.status === 503 || r.status === 504) {
        await new Promise(function (res) { setTimeout(res, 400 * (attempt + 1)); }); continue;
      }
      throw new Error('GitHub save failed (' + file + '): ' + r.status + ' ' + await r.text());
    }
    throw new Error('Save could not complete (' + file + ') — please try again.');
  }

  // Count the native/hosted product videos store-wide (the metric Shopify's 250 cap applies to).
  // Stops once it is clearly at/over the cap so a full store never slows the counter down.
  async function countHostedVideos() {
    let count = 0, after = null;
    for (let page = 0; page < 20; page++) {
      const d = await shopify(`
        query($after:String){
          files(first: 250, after: $after, query: "media_type:VIDEO") {
            edges { node { ... on Video { id } } }
            pageInfo { hasNextPage endCursor }
          }
        }`, { after });
      const edges = (d.files && d.files.edges) || [];
      count += edges.length;
      const pi = d.files && d.files.pageInfo;
      if (!pi || !pi.hasNextPage) return { count, capped: count >= HOSTED_VIDEO_LIMIT };
      after = pi.endCursor;
      if (count >= HOSTED_VIDEO_LIMIT) return { count, capped: true }; // no need to keep counting past the cap
    }
    return { count, capped: count >= HOSTED_VIDEO_LIMIT };
  }

  // ---- YouTube Data API v3 (reads the public product playlist; no OAuth, just the API key) ----
  const YT_KEY = process.env.YOUTUBE_API_KEY;
  async function ytApi(pathAndQuery) {
    const sep = pathAndQuery.indexOf('?') === -1 ? '?' : '&';
    const r = await fetch(`https://www.googleapis.com/youtube/v3/${pathAndQuery}${sep}key=${encodeURIComponent(YT_KEY)}`);
    const j = await r.json();
    if (!r.ok) throw new Error('YouTube API ' + r.status + ': ' + ((j.error && j.error.message) || JSON.stringify(j).slice(0, 200)));
    return j;
  }
  // Resolve the playlist id from its name (the URL id is truncated, so never hard-code it).
  async function ytResolvePlaylistId() {
    if (!YT_KEY) throw new Error('YOUTUBE_API_KEY is not set in Vercel.');
    const ch = await ytApi(`channels?part=contentDetails&forHandle=${encodeURIComponent(YT_CHANNEL_HANDLE)}&maxResults=1`);
    const channelId = ch.items && ch.items[0] && ch.items[0].id;
    if (!channelId) throw new Error('Could not find the YouTube channel @' + YT_CHANNEL_HANDLE + '.');
    const want = YT_PLAYLIST_NAME.trim().toLowerCase();
    let pageToken = '';
    for (let i = 0; i < 10; i++) {
      const pl = await ytApi(`playlists?part=snippet&channelId=${channelId}&maxResults=50${pageToken ? ('&pageToken=' + pageToken) : ''}`);
      const hit = (pl.items || []).find(p => p.snippet && String(p.snippet.title).trim().toLowerCase() === want);
      if (hit) return hit.id;
      pageToken = pl.nextPageToken || '';
      if (!pageToken) break;
    }
    throw new Error('Playlist "' + YT_PLAYLIST_NAME + '" not found on the channel.');
  }
  // Build { SKU -> youtube watch URL } from the playlist (reads each video's full description for its "SKU:" line).
  async function ytPlaylistSkuMap() {
    const playlistId = await ytResolvePlaylistId();
    const ids = [];
    let pageToken = '';
    for (let i = 0; i < 50; i++) {
      const r = await ytApi(`playlistItems?part=contentDetails&playlistId=${playlistId}&maxResults=50${pageToken ? ('&pageToken=' + pageToken) : ''}`);
      (r.items || []).forEach(it => { const v = it.contentDetails && it.contentDetails.videoId; if (v) ids.push(v); });
      pageToken = r.nextPageToken || '';
      if (!pageToken) break;
    }
    const map = {};
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50);
      const r = await ytApi(`videos?part=snippet&id=${batch.join(',')}&maxResults=50`);
      (r.items || []).forEach(v => {
        const desc = (v.snippet && v.snippet.description) || '';
        const m = desc.match(/^\s*SKU:\s*(\S+)\s*$/im);
        if (m) { const sku = m[1].trim().toUpperCase(); if (!map[sku]) map[sku] = 'https://www.youtube.com/watch?v=' + v.id; }
      });
    }
    return { playlistId, map, total: ids.length };
  }

  // Read a product's full data for the Metricool description + tags (by GID, per RULE #4.7).
  async function ytProductData(productId) {
    const d = await shopify(`
      query($id:ID!){
        product(id:$id){ id title handle onlineStoreUrl descriptionHtml tags
          media(first:50){ edges{ node{ id status mediaContentType } } } }
      }`, { id: productId });
    const p = d.product;
    if (!p) return null;
    const mnodes = p.media.edges.map(e => e.node);
    const hasAnyVideo = mnodes.some(n => n.mediaContentType === 'VIDEO' || n.mediaContentType === 'EXTERNAL_VIDEO');
    return {
      productId: p.id, title: p.title, handle: p.handle,
      url: p.onlineStoreUrl || `https://aboutwallart.com/products/${p.handle}`,
      descriptionHtml: p.descriptionHtml || '', tags: p.tags || [], hasAnyVideo
    };
  }

  // Product intro = the text ABOVE the first <h3> in the body, tags stripped (keeps nothing but plain text).
  function introFromBody(html) {
    let s = String(html || '');
    const cut = s.search(/<h3[\s>]/i);
    if (cut > -1) s = s.slice(0, cut);
    s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '');
    s = s.replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    return s.replace(/\n{3,}/g, '\n\n').trim();
  }
  // Product tags -> readable YouTube tags, keeping ONLY the ones in Mae's cluster system.
  function ytTagsFromProduct(tags) {
    const out = [];
    (tags || []).forEach(t => {
      const slug = String(t || '').trim().toLowerCase();
      if (CLUSTER_ALL.has(slug)) { const readable = slug.replace(/-/g, ' '); if (out.indexOf(readable) === -1) out.push(readable); }
    });
    return out;
  }
  // Full YouTube description: product intro + fixed footer links + follow-us + a hidden SKU line for matching.
  function ytDescription(prod, intro, tags) {
    const lines = [];
    if (intro) { lines.push(intro); lines.push(''); }
    lines.push('🖼️ Shop this art set: ' + prod.url);
    lines.push('📚 Free design guides & tools: ' + YT_FREE);
    lines.push('🎨 More home styling ideas: ' + YT_HUB);
    lines.push('');
    lines.push('Follow us:');
    YT_SOCIALS.forEach(s => lines.push(s));
    if (tags && tags.length) { lines.push(''); lines.push(tags.map(t => '#' + t.replace(/\s+/g, '')).join(' ')); }
    return lines.join('\n');
  }

  // Clean fallback: shorten text to fit `budget` chars by cutting at the last FULL sentence that fits
  // (never mid-word, never mid-sentence). If no sentence end fits, cut at the last space.
  function sentenceCut(text, budget) {
    let s = String(text || '').trim();
    if (budget <= 0) return '';
    if (s.length <= budget) return s;
    const slice = s.slice(0, budget);
    const lastEnd = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '),
                             slice.lastIndexOf('.\n'), slice.lastIndexOf('!\n'), slice.lastIndexOf('?\n'));
    if (lastEnd > budget * 0.5) return slice.slice(0, lastEnd + 1).trim();
    const lastSpace = slice.lastIndexOf(' ');
    return (lastSpace > 0 ? slice.slice(0, lastSpace) : slice).trim();
  }

  // Rewrite a product intro shorter with Claude Haiku (cheapest model) so the full YouTube description
  // fits the character limit. Keeps the meaning, UK spelling, first person, no invented facts. Returns null
  // on any failure (missing key, API error, over-budget result) so the caller falls back to sentenceCut.
  async function rewriteIntroShort(intro, budget) {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key || budget <= 0 || !intro) return null;
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model: 'claude-haiku-5-5',
          max_tokens: 1600,
          messages: [{
            role: 'user',
            content: 'Rewrite the product description below so it is shorter and fits in UNDER ' + budget +
              ' characters. Keep it about the wall art and the room, first person, UK spelling, warm and plain. ' +
              'Do NOT invent any facts, sizes, materials or claims that are not already in the text. ' +
              'Output ONLY the rewritten description, no preamble, no quotes.\n\n' + intro
          }]
        })
      });
      if (!r.ok) return null;
      const j = await r.json();
      let out = (j && j.content && j.content[0] && j.content[0].text || '').trim();
      if (!out) return null;
      if (out.length > budget) out = sentenceCut(out, budget);   // guard: AI slightly over → clean trim
      return out || null;
    } catch (e) { return null; }
  }

  // Attach a YouTube URL to a product as EXTERNAL_VIDEO at image 2 (additive — never wipes other media).
  async function attachExternalVideo(productId, youtubeUrl, alt) {
    const created = await shopify(`
      mutation create($productId:ID!, $media:[CreateMediaInput!]!){
        productCreateMedia(productId:$productId, media:$media){ media{ id status mediaContentType } mediaUserErrors{ field message } }
      }`, { productId, media: [{ originalSource: youtubeUrl, mediaContentType: 'EXTERNAL_VIDEO', alt: alt || '' }] });
    const cErr = created.productCreateMedia.mediaUserErrors;
    if (cErr && cErr.length) throw new Error(cErr[0].message);
    const mediaId = created.productCreateMedia.media[0].id;
    // best-effort wait until processed (external videos usually go READY fast)
    for (let i = 0; i < 10; i++) {
      const d = await shopify(`query($id:ID!){ product(id:$id){ media(first:50){ edges{ node{ id status } } } } }`, { id: productId });
      const m = d.product.media.edges.map(e => e.node).find(x => x.id === mediaId);
      if (m && m.status === 'READY') break;
      if (m && m.status === 'FAILED') throw new Error('YouTube video failed to process on the product.');
      await new Promise(r => setTimeout(r, 2000));
    }
    await shopify(`
      mutation reorder($id:ID!, $moves:[MoveInput!]!){ productReorderMedia(id:$id, moves:$moves){ mediaUserErrors{ field message } } }
    `, { id: productId, moves: [{ id: mediaId, newPosition: '1' }] });
    return mediaId;
  }

  const action = (req.query && req.query.action) || (req.body && req.body.action);

  try {
    // -------------------------------------------------- LIST
    if (action === 'list') {
      if (!SQ_VIDEOS_URL || SQ_VIDEOS_URL.indexOf('PASTE_') === 0) {
        return res.status(200).json({ ok: false, error: 'Drive script not configured yet — deploy the Apps Script and set SQ_VIDEOS_URL.' });
      }
      let dj;
      try {
        const dr = await fetch(`${SQ_VIDEOS_URL}?key=${encodeURIComponent(SQ_VIDEOS_KEY)}`, { redirect: 'follow' });
        dj = await dr.json();
      } catch (e) {
        return res.status(200).json({ ok: false, error: 'Could not reach the Drive script: ' + e.message });
      }
      if (!dj || !dj.ok) return res.status(200).json({ ok: false, error: (dj && dj.error) || 'Drive script returned not-ok' });

      const files = dj.files || [];
      const { entries } = await logGet();
      const logBySku = {};
      entries.forEach(e => { logBySku[e.sku] = e; });
      const { byId: overridesById } = await overridesGet();

      const videos = [];
      for (const f of files) {
        const ov = overridesById[f.id] || null;                 // saved manual fix wins
        const sku = (ov && ov.sku) || skuFromName(f.name);
        let match = null, matchError = null;
        try {
          if (ov && ov.handle) match = await matchByHandle(ov.handle); // matched by live URL
          else match = await matchSku(sku);
        } catch (e) { matchError = e.message; }
        const logEntry = logBySku[sku] || null;
        // "Sent" = pushed via THIS tool (github log) AND that exact video still exists on the product,
        // OR manually marked done by the user.
        const sentViaTool = !!(logEntry && match && (logEntry.manual || (logEntry.videoId && match.videoIds.includes(logEntry.videoId))));
        const manualDone = !!(sentViaTool && logEntry && logEntry.manual);
        videos.push({
          fileId: f.id,
          fileName: f.name,
          sku,
          thumbnail: `https://drive.google.com/thumbnail?id=${f.id}&sz=w400`,
          matched: !!match,
          product: match ? { id: match.productId, title: match.title, handle: match.handle, url: match.url } : null,
          sentViaTool,
          videoId: logEntry ? logEntry.videoId : null,       // OUR pushed video (for undo)
          productHasVideo: match ? match.hasVideo : false,   // any pre-existing video (info only)
          sentAt: sentViaTool ? logEntry.sentAt : null,
          manual: manualDone,                                // marked done by hand (not auto-pushed)
          matchError
        });
      }
      return res.status(200).json({ ok: true, count: videos.length, videos });
    }

    // -------------------------------------------------- MATCH (manual SKU)
    if (action === 'match') {
      const sku = String((req.query && req.query.sku) || '').trim().toUpperCase();
      if (!sku) return res.status(400).json({ ok: false, error: 'Missing sku' });
      const match = await matchSku(sku);
      const { entries } = await logGet();
      const logEntry = entries.find(e => e.sku === sku) || null;
      const sentViaTool = !!(logEntry && match && (logEntry.manual || (logEntry.videoId && match.videoIds.includes(logEntry.videoId))));
      return res.status(200).json({
        ok: true, sku, matched: !!match,
        product: match ? { id: match.productId, title: match.title, handle: match.handle, url: match.url } : null,
        sentViaTool,
        videoId: logEntry ? logEntry.videoId : null,
        productHasVideo: match ? match.hasVideo : false
      });
    }

    // -------------------------------------------------- MANUAL MATCH (saved)
    // Accepts EITHER a print-file code OR a pasted product URL. A URL is matched by handle
    // (exact), which also solves ambiguous short codes.
    if (action === 'manual-match') {
      const { fileId, fileName } = req.body || {};
      const raw = String((req.body && req.body.sku) || '').trim();
      if (!fileId || !raw) return res.status(400).json({ ok: false, error: 'Missing fileId or sku/url' });

      const handle = handleFromUrl(raw);
      let match = null, saveSku = '', saveHandle = '';
      if (handle) {
        match = await matchByHandle(handle);
        if (match) { saveHandle = match.handle; saveSku = match.metafieldSku ? String(match.metafieldSku).trim().toUpperCase() : ''; }
      } else {
        saveSku = raw.toUpperCase();
        match = await matchSku(saveSku);
      }
      if (!match) return res.status(200).json({ ok: true, matched: false, sku: raw });

      // Persist the fix so it survives reloads (keyed by the Drive file id). Store the handle
      // when matched by URL so reload re-finds the exact product.
      try {
        await overridesSave(
          arr => arr.filter(o => o.fileId !== fileId).concat([{ fileId, fileName: fileName || '', sku: saveSku, handle: saveHandle }]),
          `SQ manual match: ${saveHandle || saveSku}`
        );
      } catch (e) { /* best-effort */ }

      const { entries } = await logGet();
      const logEntry = entries.find(e => e.sku === saveSku) || null;
      const sentViaTool = !!(logEntry && (logEntry.manual || (logEntry.videoId && match.videoIds.includes(logEntry.videoId))));
      return res.status(200).json({
        ok: true, matched: true, sku: saveSku,
        product: { id: match.productId, title: match.title, handle: match.handle, url: match.url },
        sentViaTool, videoId: logEntry ? logEntry.videoId : null, productHasVideo: match.hasVideo
      });
    }

    // -------------------------------------------------- MARK DONE (manual "already sent")
    if (action === 'mark-done') {
      const { fileId, fileName, productId } = req.body || {};
      const skuKey = String((req.body && req.body.sku) || '').trim().toUpperCase() || skuFromName(fileName);
      if (!skuKey) return res.status(400).json({ ok: false, error: 'Missing sku' });
      // record the product's current video (if any) so an Undo can still remove it later
      let videoId = null;
      if (productId) { try { const vids = await getVideos(productId); if (vids.length) videoId = vids[vids.length - 1].id; } catch (e) {} }
      const sentAt = new Date().toISOString();
      const entry = { sku: skuKey, fileId: fileId || null, fileName: fileName || '', productId: productId || null, videoId, sentAt, manual: true };
      try {
        await logSave(entries => entries.filter(e => e.sku !== skuKey).concat([entry]), `SQ mark done: ${skuKey}`);
      } catch (e) { return res.status(200).json({ ok: false, error: e.message }); }
      return res.status(200).json({ ok: true, videoId, sentAt, manual: true });
    }

    // -------------------------------------------------- UNMARK DONE (removes the log entry only)
    if (action === 'unmark-done') {
      const { fileId } = req.body || {};
      const skuKey = String((req.body && req.body.sku) || '').trim().toUpperCase();
      if (!skuKey && !fileId) return res.status(400).json({ ok: false, error: 'Missing sku or fileId' });
      try {
        await logSave(entries => entries.filter(e => !((skuKey && e.sku === skuKey) || (fileId && e.fileId === fileId))), `SQ unmark done: ${skuKey || fileId}`);
      } catch (e) { return res.status(200).json({ ok: false, error: e.message }); }
      return res.status(200).json({ ok: true });
    }

    // -------------------------------------------------- PUSH
    if (action === 'push') {
      const { fileId, fileName, productId, replace } = req.body || {};
      if (!fileId || !productId) return res.status(400).json({ ok: false, error: 'Missing fileId or productId' });

      // 1) download bytes (do this BEFORE any deletion, so a failed download changes nothing)
      const buf = await driveDownload(fileId);
      const head = buf.slice(0, 16).toString('latin1');
      if (head.indexOf('ftyp') === -1) {
        return res.status(200).json({ ok: false, error: 'Drive did not return a valid MP4 (got a warning/HTML page?). Check the folder is shared "Anyone with the link → Viewer".' });
      }
      const size = buf.length;

      // 1b) REPLACE: remove any video(s) already on the product first
      if (replace) {
        const existing = await getVideos(productId);
        if (existing.length) {
          await shopify(`mutation del($mediaIds:[ID!]!, $productId:ID!){ productDeleteMedia(mediaIds:$mediaIds, productId:$productId){ deletedMediaIds mediaUserErrors{ field message } } }`,
            { mediaIds: existing.map(v => v.id), productId });
        }
      }

      // 2) staged upload slot
      const staged = await shopify(`
        mutation staged($input:[StagedUploadInput!]!){
          stagedUploadsCreate(input:$input){ stagedTargets{ url resourceUrl parameters{ name value } } userErrors{ field message } }
        }`, { input: [{ resource: 'VIDEO', filename: fileName || 'video.mp4', mimeType: 'video/mp4', fileSize: String(size), httpMethod: 'POST' }] });
      const sErr = staged.stagedUploadsCreate.userErrors;
      if (sErr && sErr.length) return res.status(200).json({ ok: false, error: sErr[0].message });
      const tgt = staged.stagedUploadsCreate.stagedTargets[0];

      // 3) upload the bytes to Shopify storage (params first, file LAST)
      const form = new FormData();
      tgt.parameters.forEach(p => form.append(p.name, p.value));
      form.append('file', new Blob([buf], { type: 'video/mp4' }), fileName || 'video.mp4');
      const up = await fetch(tgt.url, { method: 'POST', body: form });
      if (!(up.status === 201 || up.status === 204)) {
        const t = await up.text().catch(() => '');
        return res.status(200).json({ ok: false, error: 'Upload to Shopify storage failed (' + up.status + '): ' + t.slice(0, 300) });
      }

      // 4) attach as VIDEO media
      const created = await shopify(`
        mutation create($productId:ID!, $media:[CreateMediaInput!]!){
          productCreateMedia(productId:$productId, media:$media){ media{ ... on Video { id status } mediaContentType } mediaUserErrors{ field message } }
        }`, { productId, media: [{ originalSource: tgt.resourceUrl, mediaContentType: 'VIDEO', alt: fileName || '' }] });
      const cErr = created.productCreateMedia.mediaUserErrors;
      if (cErr && cErr.length) return res.status(200).json({ ok: false, error: cErr[0].message });
      const videoId = created.productCreateMedia.media[0].id;

      // 5) wait until processed, then move to position 2 (index 1)
      const ready = await waitReady(productId, videoId);
      await shopify(`
        mutation reorder($id:ID!, $moves:[MoveInput!]!){ productReorderMedia(id:$id, moves:$moves){ mediaUserErrors{ field message } } }
      `, { id: productId, moves: [{ id: videoId, newPosition: '1' }] });

      // 6) verify it is really on the product in Shopify
      const present = (await getVideos(productId)).some(v => v.id === videoId);

      // 7) record it (undo record + "sent" state) — retries on GitHub hiccups so the mark sticks
      const sku = skuFromName(fileName);
      const entry = { sku, fileId, fileName, productId, videoId, sentAt: new Date().toISOString() };
      let logged = false;
      try {
        await logSave(entries => entries.filter(e => e.sku !== sku).concat([entry]), `SQ video sent: ${sku}`);
        logged = true;
      } catch (e) { /* video is on the product; only the log write failed */ }

      return res.status(200).json({ ok: true, videoId, ready, verified: present, logged });
    }

    // -------------------------------------------------- UNDO
    if (action === 'undo') {
      const { productId, videoId } = req.body || {};
      if (!productId || !videoId) return res.status(400).json({ ok: false, error: 'Missing productId or videoId' });
      const del = await shopify(`
        mutation del($mediaIds:[ID!]!, $productId:ID!){
          productDeleteMedia(mediaIds:$mediaIds, productId:$productId){ deletedMediaIds mediaUserErrors{ field message } }
        }`, { mediaIds: [videoId], productId });
      const dErr = del.productDeleteMedia.mediaUserErrors;
      if (dErr && dErr.length) return res.status(200).json({ ok: false, error: dErr[0].message });
      try {
        await logSave(entries => entries.filter(e => e.videoId !== videoId), `SQ video undo: ${productId}`);
      } catch (e) { /* best-effort */ }
      return res.status(200).json({ ok: true, deleted: del.productDeleteMedia.deletedMediaIds });
    }

    // -------------------------------------------------- VERSION (page checks this — RULE #4.8)
    if (action === 'version') {
      return res.status(200).json({ ok: true, version: BACKEND_VERSION });
    }

    // -------------------------------------------------- COUNT HOSTED (the 250 counter)
    if (action === 'count-hosted') {
      const r = await countHostedVideos();
      return res.status(200).json({ ok: true, count: r.count, limit: HOSTED_VIDEO_LIMIT, capped: r.capped });
    }

    // -------------------------------------------------- YOUTUBE LIST
    // Drive videos -> matched product -> YouTube state. Shows only what still needs a YouTube video
    // (a product that already has ANY video — native or external — is "done" and skipped).
    if (action === 'youtube-list') {
      if (!SQ_VIDEOS_URL || SQ_VIDEOS_URL.indexOf('PASTE_') === 0) {
        return res.status(200).json({ ok: false, error: 'Drive script not configured yet.' });
      }
      let dj;
      try {
        const dr = await fetch(`${SQ_VIDEOS_URL}?key=${encodeURIComponent(SQ_VIDEOS_KEY)}`, { redirect: 'follow' });
        dj = await dr.json();
      } catch (e) { return res.status(200).json({ ok: false, error: 'Could not reach the Drive script: ' + e.message }); }
      if (!dj || !dj.ok) return res.status(200).json({ ok: false, error: (dj && dj.error) || 'Drive script returned not-ok' });
      const files = dj.files || [];

      // Playlist state (best-effort — if YouTube can't be read, every video is treated as not-yet-on-YouTube)
      let ytMap = {}, ytWarn = null, ytTotal = 0;
      try { const yr = await ytPlaylistSkuMap(); ytMap = yr.map; ytTotal = yr.total; }
      catch (e) { ytWarn = e.message; }

      const ytlog = (await ghJsonGet(YT_LOG_FILE)).data; const attachedMap = {};
      ytlog.forEach(e => { if (e && e.sku) attachedMap[String(e.sku).toUpperCase()] = e; });
      const { byId: overridesById } = await overridesGet();

      const videos = [];
      for (const f of files) {
        const ov = overridesById[f.id] || null;
        const sku = (ov && ov.sku) || skuFromName(f.name);
        let match = null, matchError = null;
        try {
          if (ov && ov.handle) match = await matchByHandle(ov.handle);
          else match = await matchSku(sku);
        } catch (e) { matchError = e.message; }
        const productHasVideo = match ? match.hasAnyVideo : false;
        const onYouTube = !!ytMap[sku];
        let status;
        if (!match) status = 'unmatched';
        else if (productHasVideo) status = 'done';        // already has a video (native or YouTube) — skip
        else if (onYouTube) status = 'attach';            // live on YouTube, not on the product yet
        else status = 'publish';                          // needs sending to Metricool (stays selectable until live on YouTube)
        videos.push({
          fileId: f.id, fileName: f.name, sku,
          thumbnail: `https://drive.google.com/thumbnail?id=${f.id}&sz=w400`,
          matched: !!match,
          product: match ? { id: match.productId, title: match.title, handle: match.handle, url: match.url } : null,
          productHasVideo, onYouTube, youtubeUrl: ytMap[sku] || null,
          status, matchError
        });
      }
      return res.status(200).json({ ok: true, count: videos.length, videos, ytWarn, playlistTotal: ytTotal });
    }

    // -------------------------------------------------- YOUTUBE BUILD METRICOOL FILE
    // Builds the Metricool import CSV for the selected videos. It does NOT mark them as
    // anything — a video stays selectable until it is really live on YouTube, so a failed
    // Metricool import never hides a video from the publish list.
    if (action === 'youtube-build-metricool') {
      const items = Array.isArray(req.body && req.body.items) ? req.body.items : [];
      if (!items.length) return res.status(400).json({ ok: false, error: 'No videos selected' });
      const perDay = Math.max(1, Math.min(10, parseInt((req.body && req.body.perDay) || 3, 10)));
      const TIMES = ['09:00:00', '13:00:00', '17:00:00', '11:00:00', '15:00:00', '19:00:00', '08:00:00', '12:00:00', '16:00:00', '20:00:00'];

      // start date = tomorrow (UK), unless an explicit YYYY-MM-DD start was passed
      function addDays(iso, n) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
      let start = (req.body && /^\d{4}-\d{2}-\d{2}$/.test(req.body.startDate)) ? req.body.startDate
                                                                               : addDays(new Date().toISOString().slice(0, 10), 1);

      // Metricool 94-column import header (same template the social tool uses)
      const H = ['Text', 'Date', 'Time', 'Draft', 'Facebook', 'Twitter/X', 'LinkedIn', 'GBP', 'Instagram', 'Pinterest', 'TikTok', 'Youtube', 'Threads', 'Bluesky'];
      for (let pi = 1; pi <= 10; pi++) H.push('Picture Url ' + pi);
      for (let ali = 1; ali <= 10; ali++) H.push('Alt text picture ' + ali);
      H.push.apply(H, ['Document title', 'Shortener', 'Video Thumbnail Url', 'Video Cover Frame', 'Twitter/X Can reply', 'Twitter/X Type', 'Twitter/X Poll Duration minutes', 'Twitter/X Poll Option 1', 'Twitter/X Poll Option 2', 'Twitter/X Poll Option 3', 'Twitter/X Poll Option 4', 'Pinterest Board', 'Pinterest Pin Title', 'Pinterest Pin Link', 'Pinterest Pin New Format', 'Instagram Post Type', 'Instagram Show Reel On Feed', 'Youtube Video Title', 'Youtube Video Type', 'Youtube Video Privacy', 'Youtube video for kids', 'Youtube Video Category', 'Youtube Video Tags', 'Youtube playlist', 'GBP Post Type', 'Facebook Post Type', 'Facebook Title', 'First Comment Text', 'TikTok Title', 'TikTok disable comments', 'TikTok disable duet', 'TikTok disable stitch', 'TikTok Post Privacy', 'TikTok Branded Content', 'TikTok Your Brand', 'TikTok Auto Add Music', 'TikTok Photo Cover Index', 'TikTok musicId', 'TikTok music title', 'TikTok music author', 'TikTok music previewUrl', 'TikTok music thumbnailUrl', 'TikTok music soundVolume', 'TikTok music originalVolume', 'TikTok music startMillis', 'TikTok music endMillis', 'TikTok Ai generated content', 'LinkedIn Type', 'LinkedIn Poll Question', 'LinkedIn Poll Option 1', 'LinkedIn Poll Option 2', 'LinkedIn Poll Option 3', 'LinkedIn Poll Option 4', 'LinkedIn Poll Duration', 'LinkedIn Show link preview', 'LinkedIn Images as Carousel', 'Threads Reply Control', 'Threads Is Spoiler', 'Threads Post Type', 'Brand name']);
      const BOOLC = { 'Draft': 1, 'Youtube': 1, 'Shortener': 1, 'Youtube video for kids': 1 };
      function cell(col, val) { if (BOOLC[col]) return val === true ? 'true' : 'false'; if (val === undefined || val === null || val === '') return ''; return '"' + String(val).replace(/"/g, '""') + '"'; }
      function rowLine(o) { return H.map(h => cell(h, o[h])).join(','); }
      function trimTo(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n) : s; }

      const rows = [H.join(',')];
      const built = [], skipped = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i] || {};
        const sku = String(it.sku || skuFromName(it.fileName) || '').toUpperCase();
        if (!it.productId || !it.fileId) { skipped.push({ sku, reason: 'missing product or file' }); continue; }
        let prod; try { prod = await ytProductData(it.productId); } catch (e) { skipped.push({ sku, reason: e.message }); continue; }
        if (!prod) { skipped.push({ sku, reason: 'product not found' }); continue; }
        const intro = introFromBody(prod.descriptionHtml);
        const tags = ytTagsFromProduct(prod.tags);
        // Build the FIXED parts (links + socials + tags) and the trailing SKU line first, then give the
        // product-pulled intro only the room that is left under the limit. The fixed parts and the SKU
        // line always survive; only the intro is shortened, and only when it would otherwise overflow.
        const LIMIT = 4900;
        const fixed = ytDescription(prod, '', tags);   // links + "Follow us" + socials + tags, no intro
        const skuLine = '\n\nSKU: ' + sku;
        const budget = LIMIT - fixed.length - skuLine.length - 2;   // 2 = the "\n\n" between intro and fixed
        let introOut = intro;
        if (budget <= 0) {
          introOut = '';                               // fixed parts alone fill the limit (never happens in practice)
        } else if (intro && intro.length > budget) {
          introOut = await rewriteIntroShort(intro, budget);   // Haiku rewrite (cheapest), only when too long
          if (!introOut || introOut.length > budget) introOut = sentenceCut(intro, budget);  // safe fallback
        }
        const desc = (introOut ? introOut + '\n\n' : '') + fixed + skuLine;
        const driveUrl = 'https://drive.google.com/uc?export=download&id=' + it.fileId;
        const dayOffset = Math.floor(i / perDay);
        const date = addDays(start, dayOffset);
        const time = TIMES[i % perDay] || TIMES[0];
        const row = {
          Date: date, Time: time, Draft: false, Shortener: true, Youtube: true,
          'Picture Url 1': driveUrl, 'Alt text picture 1': prod.title, 'Video Thumbnail Url': '',
          'Youtube Video Title': trimTo(prod.title, 100),
          'Youtube Video Type': 'VIDEO', 'Youtube Video Privacy': 'PUBLIC',
          'Youtube video for kids': false, 'Youtube Video Category': '',   // left blank — Metricool's CSV import rejects the display name; YouTube auto-categorises
          'Youtube Video Tags': tags.join(','), 'Youtube playlist': YT_PLAYLIST_NAME,
          Text: desc
        };
        rows.push(rowLine(row));
        built.push({ sku, date, time, title: prod.title, tags });
      }

      return res.status(200).json({ ok: true, count: built.length, built, skipped, csv: rows.join('\n'), startDate: start, perDay });
    }

    // -------------------------------------------------- YOUTUBE ATTACH (button + vigilante)
    // Reads the playlist, and for each video whose product has NO video yet, attaches the YouTube URL
    // as EXTERNAL_VIDEO at image 2. Idempotent — safe to run again and again.
    if (action === 'youtube-attach') {
      let ytData; try { ytData = await ytPlaylistSkuMap(); } catch (e) { return res.status(200).json({ ok: false, error: e.message }); }
      const map = ytData.map;
      const ytlog = (await ghJsonGet(YT_LOG_FILE)).data; const done = {};
      ytlog.forEach(e => { if (e && e.sku) done[String(e.sku).toUpperCase()] = e; });

      const attached = [], skipped = [], failed = [];
      for (const sku of Object.keys(map)) {
        if (done[sku]) { skipped.push({ sku, reason: 'already attached by this tool' }); continue; }
        let match; try { match = await matchSku(sku); } catch (e) { failed.push({ sku, error: e.message }); continue; }
        if (!match) { skipped.push({ sku, reason: 'no product for this SKU' }); continue; }
        if (match.hasAnyVideo) { skipped.push({ sku, reason: 'product already has a video' }); continue; }
        try {
          const mediaId = await attachExternalVideo(match.productId, map[sku], match.title);
          await ghJsonSave(YT_LOG_FILE,
            arr => arr.filter(e => String(e.sku).toUpperCase() !== sku)
                       .concat([{ sku, productId: match.productId, mediaId, youtubeUrl: map[sku], attachedAt: new Date().toISOString() }]),
            `YT attach: ${sku}`);
          attached.push({ sku, productId: match.productId });
        } catch (e) { failed.push({ sku, error: e.message }); }
      }
      return res.status(200).json({
        ok: true, playlistTotal: ytData.total,
        counts: { attached: attached.length, skipped: skipped.length, failed: failed.length },
        attached, skipped, failed
      });
    }

    return res.status(400).json({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return res.status(200).json({ ok: false, error: err.message || String(err) });
  }
};
