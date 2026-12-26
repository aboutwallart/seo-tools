// youtube-product-video-guard.js — v2.0 (26 Dec 2026)
// Daily vigilante for the Video Uploader's YouTube overflow.
//
// Reads the "Wall Art Ideas for Every Room" playlist and attaches each live YouTube video to its
// product (as EXTERNAL_VIDEO at image 2) for any product that still has NO video. It does this by
// calling the shopify-video backend's youtube-attach action, so there is ONE source of truth for
// the attach logic (RULE #4.8). Idempotent and safe to run every day. Scheduled via vercel.json.

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'tools.aboutwallart.com';
    const base = 'https://' + host;
    const r = await fetch(base + '/api/shopify-video?action=youtube-attach', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
    });
    const d = await r.json();
    return res.status(200).json({ ok: !!(d && d.ok), ran: new Date().toISOString(), result: d });
  } catch (e) {
    return res.status(200).json({ ok: false, error: e.message || String(e) });
  }
};
