
const express = require('express');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT              = process.env.PORT || 3000;
const SHOPIFY_STORE     = process.env.SHOPIFY_STORE;
const SHOPIFY_TOKEN     = process.env.SHOPIFY_TOKEN;
const SHOPIFY_CLIENT_ID = process.env.SHOPIFY_CLIENT_ID;
const SHOPIFY_SECRET    = process.env.SHOPIFY_CLIENT_SECRET;
const SUPABASE_URL      = process.env.SUPABASE_URL;
const SUPABASE_KEY      = process.env.SUPABASE_KEY;
const RESEND_KEY        = process.env.RESEND_API_KEY;
const RESEND_FROM       = process.env.RESEND_FROM || 'Artelier Saint <newsletter@arteliersaint.ca>';
const SITE_URL          = process.env.SITE_URL || 'http://localhost:' + PORT;

let supabase = null;
if (SUPABASE_URL && SUPABASE_KEY) {
  supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
  console.log('✅ Supabase connecte');
} else {
  console.warn('⚠️  Supabase non configure');
}

/* ══════════════════════════════════════
   HELPERS
══════════════════════════════════════ */
async function shopifyFetch(path, options = {}) {
  if (!SHOPIFY_STORE) throw new Error('Variable SHOPIFY_STORE manquante dans Railway');
  if (!SHOPIFY_TOKEN) throw new Error('Token Shopify manquant — visite ' + SITE_URL + '/shopify/auth pour obtenir ton token');
  // Essayer les versions API les plus recentes en premier
  for (const version of ['2026-04', '2025-01', '2024-07']) {
    const url = `https://${SHOPIFY_STORE}/admin/api/${version}/${path}`;
    const r = await fetch(url, {
      ...options,
      headers: { 'X-Shopify-Access-Token': SHOPIFY_TOKEN, 'Content-Type': 'application/json', ...options.headers },
    });
    if (r.status === 404 && !options.method) { continue; } // essayer version suivante
    const data = await r.json();
    if (!r.ok) throw new Error(`Shopify ${r.status} (API ${version}): ${JSON.stringify(data.errors || data)}`);
    return data;
  }
  throw new Error('Toutes les versions API Shopify ont echoue — verifie le token dans Railway Variables');
}

async function resendFetch(endpoint, options = {}) {
  if (!RESEND_KEY) throw new Error('RESEND_API_KEY non configure');
  const r = await fetch(`https://api.resend.com/${endpoint}`, {
    ...options,
    headers: { 'Authorization': `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json', ...options.headers },
  });
  const data = await r.json();
  if (!r.ok) throw new Error(`Resend ${r.status}: ${JSON.stringify(data)}`);
  return data;
}

function buildEmailHtml(content, name) {
  const greeting = `Bonjour ${name || 'cher client'},`;
  const paragraphs = content.split('\n').filter(l => l.trim()).map(l => `<p style="margin:0 0 18px">${l}</p>`).join('');
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;padding:0;background:#f0ebe4;font-family:Georgia,serif}table{border-collapse:collapse}a{color:#c49b55}</style></head><body><table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:40px 16px"><table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:3px;overflow:hidden"><tr><td style="background:#141414;padding:32px;text-align:center"><div style="color:#c49b55;font-size:20px;letter-spacing:8px;font-weight:400;text-transform:uppercase">Artelier Saint</div><div style="color:#444;font-size:9px;letter-spacing:5px;margin-top:6px;text-transform:uppercase">Mobilier Vintage · Montreal</div></td></tr><tr><td style="padding:40px 48px;color:#333;font-size:15px;line-height:1.8"><p style="margin:0 0 18px">${greeting}</p>${paragraphs}<hr style="border:none;border-top:1px solid #e8e3dc;margin:32px 0"><p style="font-size:12px;color:#999;text-align:center;margin:0">L'equipe Artelier Saint</p></td></tr><tr><td style="background:#141414;padding:20px;text-align:center"><p style="color:#444;font-size:10px;letter-spacing:.5px;margin:0 0 6px">Artelier Saint · Montreal, QC</p><p style="margin:0"><a href="{{UNSUB}}" style="color:#555;font-size:10px;letter-spacing:.5px">Se desabonner</a></p></td></tr></table></td></tr></table></body></html>`;
}

/* ══════════════════════════════════════
   HEALTH
══════════════════════════════════════ */
app.get('/health', (req, res) => {
  res.json({ ok: true, shopify: !!(SHOPIFY_STORE && SHOPIFY_TOKEN), supabase: !!supabase, resend: !!RESEND_KEY });
});

/* ══════════════════════════════════════
   PRODUITS — Supabase
══════════════════════════════════════ */
app.get('/api/products', async (req, res) => {
  try {
    if (!supabase) return res.json({ products: [] });
    const { data, error } = await supabase.from('products').select('id,data,updated_at').order('updated_at', { ascending: false });
    if (error) throw error;
    res.json({ products: data.map(r => ({ ...r.data, id: r.id })) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/products', async (req, res) => {
  try {
    const p = req.body;
    if (!p?.id) return res.status(400).json({ error: 'id manquant' });
    const toStore = { ...p, photos: (p.photos || []).map(ph => ({ id: ph.id, name: ph.name, url: ph.url?.startsWith('data:') ? null : ph.url })).filter(ph => ph.url) };
    if (!supabase) return res.json({ ok: true });
    const { error } = await supabase.from('products').upsert({ id: p.id, data: toStore, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/products/:id', async (req, res) => {
  try {
    if (!supabase) return res.json({ ok: true });
    const { error } = await supabase.from('products').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ══════════════════════════════════════
   SHOPIFY
══════════════════════════════════════ */
app.get('/api/shopify/test', async (req, res) => {
  try { const d = await shopifyFetch('shop.json'); res.json({ ok: true, shop: d.shop?.name }); }
  catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.get('/api/shopify/import', async (req, res) => {
  try {
    const data = await shopifyFetch('products.json?limit=250&fields=id,title,body_html,product_type,tags,variants,images,status,created_at');
    const products = data.products.map(p => ({
      id: 'sh_' + p.id, shopifyId: String(p.id), name: p.title || '',
      category: p.product_type || '', description: p.body_html ? p.body_html.replace(/<[^>]+>/g,'').trim() : '',
      tags: p.tags || '', price: p.variants?.[0]?.price || '', purchasePrice: '',
      epoch: '', style: '', materials: [], condition: '',
      dimensions: { length:'', width:'', height:'' },
      photos: (p.images||[]).map(img => ({ id: String(img.id), url: img.src, name: img.alt||'' })),
      notes: '', status: p.status==='active'?'published':'draft', imported: true, createdAt: p.created_at || new Date().toISOString(),
    }));
    res.json({ products, count: products.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/shopify/publish', async (req, res) => {
  try {
    const p = req.body;
    if (!p?.name) return res.status(400).json({ error: 'Produit invalide' });
    const dims = [p.dimensions?.length&&p.dimensions.length+' cm (L)', p.dimensions?.width&&p.dimensions.width+' cm (l)', p.dimensions?.height&&p.dimensions.height+' cm (H)'].filter(Boolean);
    let html = `<p>${p.description||''}</p>`;
    if (dims.length) html += `<p><strong>Dimensions :</strong> ${dims.join(' × ')}</p>`;
    if (p.materials?.length) html += `<p><strong>Materiaux :</strong> ${p.materials.join(', ')}</p>`;
    if (p.epoch) html += `<p><strong>Epoque :</strong> ${p.epoch}</p>`;
    if (p.condition) html += `<p><strong>Etat :</strong> ${p.condition}</p>`;
    const payload = { product: { title: p.name, body_html: html, product_type: p.category||'', tags: p.tags||'', vendor:'Artelier Saint', variants:[{ price: String(p.price||'0'), inventory_management:null }], status:'active' }};
    let shopifyId = p.shopifyId, result;
    if (shopifyId) { result = await shopifyFetch(`products/${shopifyId}.json`, { method:'PUT', body:JSON.stringify(payload) }); }
    else { result = await shopifyFetch('products.json', { method:'POST', body:JSON.stringify(payload) }); shopifyId = String(result.product.id); }
    const b64Photos = (p.photos||[]).filter(ph => ph.url?.startsWith('data:'));
    let uploaded = 0;
    for (const ph of b64Photos.slice(0,10)) {
      try { await shopifyFetch(`products/${shopifyId}/images.json`, { method:'POST', body:JSON.stringify({ image:{ attachment: ph.url.split(',')[1], filename: ph.name||'photo.jpg' } }) }); uploaded++; }
      catch (e) { console.error('Image upload:', e.message); }
    }
    if (supabase && p.id) {
      const updated = { ...p, shopifyId, status:'published', photos: (p.photos||[]).map(ph=>({ id:ph.id, name:ph.name, url: ph.url?.startsWith('data:')?null:ph.url })).filter(ph=>ph.url) };
      await supabase.from('products').upsert({ id:p.id, data:updated, updated_at:new Date().toISOString() });
    }
    res.json({ ok:true, shopifyId, imagesUploaded: uploaded });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ══════════════════════════════════════
   MARKETING — Abonnes
══════════════════════════════════════ */
app.get('/api/marketing/subscribers', async (req, res) => {
  try {
    if (!supabase) return res.json({ subscribers: [] });
    const { data, error } = await supabase.from('subscribers').select('*').order('added_at', { ascending: false });
    if (error) throw error;
    res.json({ subscribers: data || [] });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/marketing/subscribers', async (req, res) => {
  try {
    const { email, name } = req.body;
    if (!email) return res.status(400).json({ error: 'Email requis' });
    if (!supabase) return res.json({ ok: true });
    const { error } = await supabase.from('subscribers').upsert({ email: email.toLowerCase().trim(), name: name||'', active: true }, { onConflict: 'email' });
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/marketing/subscribers/:email', async (req, res) => {
  try {
    if (!supabase) return res.json({ ok: true });
    const { error } = await supabase.from('subscribers').update({ active: false }).eq('email', decodeURIComponent(req.params.email));
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ══════════════════════════════════════
   MARKETING — Campagnes
══════════════════════════════════════ */
app.get('/api/marketing/campaigns', async (req, res) => {
  try {
    if (!supabase) return res.json({ campaigns: [] });
    const { data, error } = await supabase.from('campaigns').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ campaigns: data || [] });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/marketing/send', async (req, res) => {
  try {
    const { subject, content, campaignId, testEmail } = req.body;
    if (!subject || !content) return res.status(400).json({ error: 'Sujet et contenu requis' });

    // Mode test : envoyer a une seule adresse
    if (testEmail) {
      const html = buildEmailHtml(content, 'Test').replace('{{UNSUB}}', '#');
      await resendFetch('emails', { method:'POST', body: JSON.stringify({ from: RESEND_FROM, to: [testEmail], subject: '[TEST] ' + subject, html }) });
      return res.json({ ok: true, sent: 1, test: true });
    }

    // Envoi reel
    if (!supabase) return res.status(400).json({ error: 'Supabase non configure' });
    const { data: subs } = await supabase.from('subscribers').select('email,name').eq('active', true);
    if (!subs || subs.length === 0) return res.status(400).json({ error: 'Aucun abonne actif' });

    const emails = subs.map(s => ({
      from: RESEND_FROM,
      to: [s.email],
      subject,
      html: buildEmailHtml(content, s.name).replace('{{UNSUB}}', `${SITE_URL}/unsubscribe?email=${encodeURIComponent(s.email)}`),
    }));

    // Resend batch (max 100 par appel)
    const resendIds = [];
    for (let i = 0; i < emails.length; i += 100) {
      const batch = emails.slice(i, i + 100);
      const result = await resendFetch('emails/batch', { method:'POST', body: JSON.stringify(batch) });
      (result.data || []).forEach(r => resendIds.push(r.id));
    }

    // Sauvegarder la campagne
    await supabase.from('campaigns').upsert({
      id: campaignId, subject, content,
      sent_at: new Date().toISOString(),
      recipient_count: subs.length,
      resend_ids: resendIds,
    });

    res.json({ ok: true, sent: subs.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Stats d'une campagne (via Resend)
app.get('/api/marketing/stats/:campaignId', async (req, res) => {
  try {
    if (!supabase) return res.json({ stats: null });
    const { data } = await supabase.from('campaigns').select('resend_ids,recipient_count').eq('id', req.params.campaignId).single();
    if (!data) return res.json({ stats: null });
    const ids = data.resend_ids || [];
    // Sampler les 20 premiers IDs pour les stats (eviter trop d'appels API)
    let delivered = 0, opened = 0, clicked = 0;
    const sample = ids.slice(0, 20);
    for (const id of sample) {
      try {
        const email = await resendFetch(`emails/${id}`);
        if (['delivered','opened','clicked'].includes(email.last_event)) delivered++;
        if (['opened','clicked'].includes(email.last_event)) opened++;
        if (email.last_event === 'clicked') clicked++;
      } catch (e) { /* ignorer les erreurs individuelles */ }
    }
    const ratio = sample.length > 0 ? (ids.length / sample.length) : 1;
    res.json({ stats: {
      sent: data.recipient_count,
      delivered: Math.round(delivered * ratio),
      opened: Math.round(opened * ratio),
      clicked: Math.round(clicked * ratio),
      openRate: sample.length ? Math.round((opened / sample.length) * 100) : 0,
      clickRate: sample.length ? Math.round((clicked / sample.length) * 100) : 0,
    }});
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Desabonnement
app.get('/unsubscribe', async (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).send('Email manquant');
  if (supabase) await supabase.from('subscribers').update({ active: false }).eq('email', decodeURIComponent(email));
  res.send(`<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Desabonnement</title><style>body{font-family:Georgia,serif;background:#f0ebe4;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}.box{background:#fff;padding:48px;border-radius:4px;text-align:center;max-width:400px}h2{color:#1a1a1a;font-weight:400;letter-spacing:2px}p{color:#666;line-height:1.6}.gold{color:#c49b55;letter-spacing:4px;font-size:13px}</style></head><body><div class="box"><div class="gold">ARTELIER SAINT</div><h2>Desabonnement confirme</h2><p>Votre adresse <strong>${decodeURIComponent(email)}</strong> a ete retiree de notre liste.</p></div></body></html>`);
});

/* ══════════════════════════════════════
   SHOPIFY OAUTH
══════════════════════════════════════ */

// Etape 1 : rediriger vers Shopify pour autorisation
app.get('/shopify/auth', (req, res) => {
  if (!SHOPIFY_CLIENT_ID || !SHOPIFY_SECRET) {
    return res.status(500).send(`
      <html><body style="font-family:monospace;padding:40px;background:#1a1a1a;color:#e05555">
        <h2>❌ Configuration manquante</h2>
        <p>Ajoute ces variables dans Railway → Variables :</p>
        <ul style="color:#c49b55">
          <li>SHOPIFY_CLIENT_ID</li>
          <li>SHOPIFY_CLIENT_SECRET</li>
        </ul>
      </body></html>
    `);
  }
  if (!SHOPIFY_STORE) {
    return res.status(500).send(`
      <html><body style="font-family:monospace;padding:40px;background:#1a1a1a;color:#e05555">
        <h2>❌ SHOPIFY_STORE manquant</h2>
        <p>Ajoute <code>SHOPIFY_STORE=arteliersaint.myshopify.com</code> dans Railway Variables.</p>
      </body></html>
    `);
  }
  const nonce = crypto.randomBytes(16).toString('hex');
  const redirectUri = `${SITE_URL}/shopify/callback`;
  const scopes = 'read_products,write_products,read_inventory,write_inventory';
  const authUrl = `https://${SHOPIFY_STORE}/admin/oauth/authorize?client_id=${SHOPIFY_CLIENT_ID}&scope=${encodeURIComponent(scopes)}&redirect_uri=${encodeURIComponent(redirectUri)}&state=${nonce}`;
  console.log('🔐 OAuth redirect:', authUrl);
  res.redirect(authUrl);
});

// Etape 2 : Shopify rappelle ici avec le code → on echange contre le vrai token
app.get('/shopify/callback', async (req, res) => {
  const { code, shop, state } = req.query;
  if (!code) {
    return res.status(400).send(`
      <html><body style="font-family:monospace;padding:40px;background:#1a1a1a;color:#e05555">
        <h2>❌ Code OAuth manquant</h2>
        <p>Parametre 'code' absent dans la reponse Shopify.</p>
        <pre style="color:#888">${JSON.stringify(req.query, null, 2)}</pre>
      </body></html>
    `);
  }
  try {
    const r = await fetch(`https://${shop || SHOPIFY_STORE}/admin/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: SHOPIFY_CLIENT_ID,
        client_secret: SHOPIFY_SECRET,
        code,
      }),
    });
    const result = await r.json();
    if (!r.ok || !result.access_token) {
      throw new Error(JSON.stringify(result));
    }
    const token = result.access_token;
    console.log('✅ OAuth token obtenu:', token.slice(0,12) + '...');
    res.send(`
      <!DOCTYPE html>
      <html lang="fr">
      <head>
        <meta charset="UTF-8">
        <title>Gustav — Connexion Shopify réussie</title>
        <style>
          * { box-sizing: border-box; }
          body { margin:0; background:#0f0f0f; font-family: -apple-system, sans-serif; display:flex; align-items:center; justify-content:center; min-height:100vh; }
          .card { background:#1a1a1a; border:1px solid #2a2a2a; border-radius:8px; padding:48px; max-width:560px; width:100%; }
          h1 { color:#c49b55; font-weight:400; letter-spacing:3px; font-size:16px; text-transform:uppercase; margin:0 0 8px; }
          h2 { color:#fff; font-weight:400; font-size:22px; margin:0 0 24px; }
          .token-box { background:#111; border:1px solid #333; border-radius:6px; padding:16px; font-family:monospace; font-size:13px; color:#c49b55; word-break:break-all; margin:0 0 24px; user-select:all; cursor:text; }
          .steps { color:#aaa; font-size:14px; line-height:1.8; }
          .steps strong { color:#fff; }
          .steps code { background:#222; padding:2px 6px; border-radius:3px; font-size:12px; color:#c49b55; }
          .badge { display:inline-block; background:#1a3a1a; color:#4caf50; padding:4px 10px; border-radius:4px; font-size:12px; margin-bottom:20px; }
          .copy-btn { background:#c49b55; color:#000; border:none; padding:10px 20px; border-radius:4px; font-size:13px; cursor:pointer; font-weight:600; letter-spacing:1px; }
          .copy-btn:hover { background:#d4ab65; }
        </style>
      </head>
      <body>
        <div class="card">
          <h1>Artelier Saint</h1>
          <div class="badge">✅ Connexion Shopify autorisée</div>
          <h2>Copie ton token Admin :</h2>
          <div class="token-box" id="token">${token}</div>
          <button class="copy-btn" onclick="navigator.clipboard.writeText('${token}');this.textContent='✓ Copié !'">Copier le token</button>
          <br><br>
          <div class="steps">
            <strong>Étapes suivantes :</strong><br>
            1. Copie le token ci-dessus<br>
            2. Va sur <strong>Railway → Variables</strong><br>
            3. Ajoute ou modifie : <code>SHOPIFY_TOKEN</code> = (colle ici)<br>
            4. Railway redémarre automatiquement<br>
            5. Retourne sur Gustav → tout fonctionne ✓
          </div>
        </div>
      </body>
      </html>
    `);
  } catch (e) {
    console.error('OAuth error:', e.message);
    res.status(500).send(`
      <html><body style="font-family:monospace;padding:40px;background:#1a1a1a;color:#e05555">
        <h2>❌ Erreur OAuth</h2>
        <pre style="color:#aaa">${e.message}</pre>
        <p style="color:#888">Verifie SHOPIFY_CLIENT_ID et SHOPIFY_CLIENT_SECRET dans Railway.</p>
      </body></html>
    `);
  }
});

/* ══════════════════════════════════════
   FALLBACK SPA
══════════════════════════════════════ */
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`\n🔶 Gustav v2 — port ${PORT}`);
  console.log(`   Shopify  : ${SHOPIFY_STORE ? '✅ ' + SHOPIFY_STORE : '❌ non configure'}`);
  console.log(`   Supabase : ${supabase ? '✅' : '❌ non configure'}`);
  console.log(`   Resend   : ${RESEND_KEY ? '✅' : '❌ non configure'}\n`);
});
