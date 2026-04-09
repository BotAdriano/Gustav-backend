-- Coller ce SQL dans l'editeur SQL de Supabase → Run

-- ── Table produits (inventaire) ──────────────────────────
CREATE TABLE IF NOT EXISTS products (
  id          TEXT PRIMARY KEY,
  data        JSONB NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS products_updated_at ON products (updated_at DESC);

-- ── Table abonnes (marketing) ────────────────────────────
CREATE TABLE IF NOT EXISTS subscribers (
  email       TEXT PRIMARY KEY,
  name        TEXT DEFAULT '',
  active      BOOLEAN DEFAULT true,
  added_at    TIMESTAMPTZ DEFAULT NOW()
);

-- ── Table campagnes (marketing) ──────────────────────────
CREATE TABLE IF NOT EXISTS campaigns (
  id              TEXT PRIMARY KEY,
  subject         TEXT,
  content         TEXT,
  sent_at         TIMESTAMPTZ,
  recipient_count INTEGER DEFAULT 0,
  resend_ids      JSONB DEFAULT '[]',
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

-- ── Securite (acces complet pour Gustav) ─────────────────
ALTER TABLE products   ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaigns  ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Gustav products"    ON products    FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Gustav subscribers" ON subscribers FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Gustav campaigns"   ON campaigns   FOR ALL USING (true) WITH CHECK (true);
