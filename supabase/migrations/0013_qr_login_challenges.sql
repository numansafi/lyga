-- Ensure qr_login_challenges exists in fresh databases built from migrations

CREATE TABLE IF NOT EXISTS public.qr_login_challenges (
  id TEXT PRIMARY KEY,
  secret TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved')),
  pair_code TEXT NULL,
  encrypted_wmk TEXT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_qr_login_challenges_expires_at
  ON public.qr_login_challenges (expires_at);

ALTER TABLE public.qr_login_challenges ENABLE ROW LEVEL SECURITY;
