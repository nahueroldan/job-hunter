CREATE TABLE IF NOT EXISTS ofertas (
  id          text PRIMARY KEY,
  estado      text NOT NULL,
  data        jsonb NOT NULL,
  cv          bytea,
  actualizado timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  email      text NOT NULL,
  expires_at timestamptz NOT NULL
);
