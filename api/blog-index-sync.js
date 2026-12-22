// blog-index-sync.js — v1.0
// Daily blog list sync, MOVED from a GitHub Action to a Vercel cron so it uses the Shopify + GitHub tokens
// already set in Vercel (no GitHub secrets needed). Rebuilds data/blog-index.json from LIVE Shopify, so the
// saved blog list always matches reality: blogs you delete drop out, new ones come in. Costs no AI tokens —
// it only talks to Shopify + GitHub. Same logic as the old scripts/blog-index-sync.js, as a Vercel endpoint.
// Scheduled in vercel.json: { "path": "/api/blog-index-sync", "schedule": "0 5 * * *" }.
// Needs env (already in Vercel): SHOPIFY_STORE_DOMAIN, SHOPIFY_ACCESS_TOKEN, GITHUB_TOKEN.
// Manual check (no write): /api/blog-index-sync?dry=1

const API_VERSION = '2025-01';
const REPO = 'aboutwallart/seo-tools';
const INDEX_PATH = 'data/blog-index.json';
const NEWS_BLOG_ID = '93572858142';            // the one blog all articles live in
const NEWS_BLOG_HANDLE = 'news-articles-home-decor-inspiration';

async function shopifyGraphQL(STORE, TOKEN, query, variables) {
  const r = await fetch(`https://${STORE}/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'X-Shopify-Access-Token': TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables })
  });
  if (!r.ok) throw new Error('Shopify error: ' + r.status);
  const d = await r.json();
  if (d.errors) throw new Error('Shopify GraphQL error: ' + JSON.stringify(d.errors).slice(0, 300));
  return d.data;
}

// Pull every article (published + scheduled) from the news blog, live.
async function fetchAllArticles(STORE, TOKEN) {
  const out = [];
  let cursor = null;
  const QUERY = `query($c:String){ articles(first:250, after:$c, query:"blog_id:${NEWS_BLOG_ID}"){ pageInfo{ hasNextPage endCursor } edges{ node{ id title handle tags publishedAt blog{ handle } } } } }`;
  for (let page = 0; page < 30; page++) {
    let data = null;
    try { data = await shopifyGraphQL(STORE, TOKEN, QUERY, { c: cursor }); }
    catch (e1) { await new Promise(r => setTimeout(r, 800)); data = await shopifyGraphQL(STORE, TOKEN, QUERY, { c: cursor }); }
    const conn = data && data.articles; if (!conn) break;
    for (const e of (conn.edges || [])) {
      const n = e.node; if (!n || !n.id) continue;
      out.push({
        gid: n.id,
        handle: n.handle || '',
        title: n.title || '',
        tags: n.tags || [],
        blogHandle: (n.blog && n.blog.handle) || NEWS_BLOG_HANDLE,
        publishedAt: n.publishedAt || null
      });
    }
    if (!conn.pageInfo || !conn.pageInfo.hasNextPage) break;
    cursor = conn.pageInfo.endCursor;
  }
  return out;
}

async function getGitHubSha(GH_TOKEN, filePath) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${filePath}`, {
    headers: { 'Authorization': `token ${GH_TOKEN}`, 'Accept': 'application/vnd.github.v3+json', 'User-Agent': 'blog-index-sync' }
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('GitHub read error: ' + r.status);
  const j = await r.json();
  return j.sha || null;
}

async function putGitHubFile(GH_TOKEN, filePath, contentStr, sha, message) {
  const body = { message, content: Buffer.from(contentStr, 'utf8').toString('base64'), branch: 'main' };
  if (sha) body.sha = sha;
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${filePath}`, {
    method: 'PUT',
    headers: { 'Authorization': `token ${GH_TOKEN}`, 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json', 'User-Agent': 'blog-index-sync' },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error('GitHub write error: ' + r.status + ' ' + (await r.text()).slice(0, 300));
  return r.json();
}

module.exports = async (req, res) => {
  const STORE = process.env.SHOPIFY_STORE_DOMAIN;
  const TOKEN = process.env.SHOPIFY_ACCESS_TOKEN;
  const GH_TOKEN = process.env.GITHUB_TOKEN;
  const dry = req.query && (req.query.dry === '1' || req.query.dry === 'true');
  try {
    if (!STORE || !TOKEN) return res.status(500).json({ ok: false, error: 'Missing SHOPIFY_STORE_DOMAIN or SHOPIFY_ACCESS_TOKEN' });
    if (!dry && !GH_TOKEN) return res.status(500).json({ ok: false, error: 'Missing GITHUB_TOKEN' });

    const articles = await fetchAllArticles(STORE, TOKEN);
    // Safety: if Shopify returns nothing, never overwrite the saved list with an empty one.
    if (!articles.length) return res.status(200).json({ ok: false, error: 'Shopify returned no articles — not overwriting the list (safety).' });

    articles.sort((a, b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0)); // newest first
    const index = { updatedAt: new Date().toISOString(), count: articles.length, articles };
    const out = JSON.stringify(index, null, 2);

    if (dry) return res.status(200).json({ ok: true, dryRun: true, count: articles.length });

    // Skip the write if nothing actually changed (avoid a pointless daily commit).
    let changed = true;
    try {
      const r = await fetch(`https://raw.githubusercontent.com/${REPO}/main/${INDEX_PATH}?_=${Date.now()}`);
      if (r.ok) { const prev = JSON.parse(await r.text()); changed = JSON.stringify(prev.articles || []) !== JSON.stringify(articles); }
    } catch (e) { /* if we can't read the old one, just write */ }
    if (!changed) return res.status(200).json({ ok: true, count: articles.length, changed: false });

    const sha = await getGitHubSha(GH_TOKEN, INDEX_PATH);
    await putGitHubFile(GH_TOKEN, INDEX_PATH, out, sha, `Blog list daily sync — ${articles.length} live blogs`);
    return res.status(200).json({ ok: true, count: articles.length, changed: true });
  } catch (e) {
    return res.status(500).json({ ok: false, error: (e && e.message) || String(e) });
  }
};
