-- identity_db — sở hữu bởi identity-service (User & Authorization).
-- Cấu trúc giữ nguyên các bảng tương ứng của Supabase cũ (backend/sql/db.sql).

CREATE TABLE public.app_users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text UNIQUE,
  name text,
  role text NOT NULL DEFAULT 'employee',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz,
  open_id text
);

CREATE TABLE public.login_codes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed boolean NOT NULL DEFAULT false,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  open_id text
);
CREATE INDEX login_codes_email_idx ON public.login_codes (email) WHERE consumed = false;
CREATE INDEX login_codes_open_id_idx ON public.login_codes (open_id) WHERE consumed = false;

CREATE TABLE public.pic_members (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text UNIQUE,
  pic_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  dept text,
  is_leader boolean NOT NULL DEFAULT false,
  lead_depts text[] NOT NULL DEFAULT '{}'::text[],
  open_id text UNIQUE,
  phone text
);
