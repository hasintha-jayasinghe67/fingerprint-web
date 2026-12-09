-- ==========================================================================
-- Auth schema for House Prefect Affairs (fingerprint-web)
-- Run in the Supabase SQL editor against a fresh project (or once on an
-- existing project that does not yet have public.users).
--
-- Idempotent. Seeds a bootstrap superuser:
--   username: admin
--   password: password
--   email:    admin@hpa.local  (must match lib/emailMap.ts)
-- ==========================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. users — app accounts, linked to Supabase Auth
CREATE TABLE IF NOT EXISTS users (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'view-only'
    CHECK (role IN ('superuser', 'admin', 'view-only')),
  auth_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE,
  disabled BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE users ALTER COLUMN auth_id SET NOT NULL;
ALTER TABLE users ALTER COLUMN email SET NOT NULL;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS disabled BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_users_auth_id ON users (auth_id);

-- 2. RLS helpers (SECURITY DEFINER)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM users WHERE auth_id = auth.uid();
$$;

-- Leak-proof "is this row mine?" — avoid direct auth_id = auth.uid() in
-- policies (enumeration tricks via filter errors).
CREATE OR REPLACE FUNCTION public.is_current_user(uuid)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM users
    WHERE auth_id = $1 AND auth_id = auth.uid()
  );
$$;

-- 3. RLS on users
ALTER TABLE users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users_select" ON users;
CREATE POLICY "users_select" ON users FOR SELECT
  TO authenticated
  USING (
    public.is_current_user(auth_id)
    OR public.current_user_role() = 'superuser'
    OR (public.current_user_role() = 'admin' AND role <> 'superuser')
  );

DROP POLICY IF EXISTS "users_insert" ON users;
CREATE POLICY "users_insert" ON users FOR INSERT
  TO authenticated
  WITH CHECK (public.current_user_role() = 'superuser');

DROP POLICY IF EXISTS "users_update" ON users;
CREATE POLICY "users_update" ON users FOR UPDATE
  TO authenticated
  USING (public.current_user_role() = 'superuser')
  WITH CHECK (public.current_user_role() = 'superuser');

DROP POLICY IF EXISTS "users_delete" ON users;
CREATE POLICY "users_delete" ON users FOR DELETE
  TO authenticated
  USING (public.current_user_role() = 'superuser');

-- 4. Harden helpers + revoke anon table access
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;

REVOKE ALL ON FUNCTION public.is_current_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_current_user(uuid) TO authenticated;

REVOKE ALL ON TABLE public.users FROM anon;

-- 5. audit_logs — who wrote what through the web app, including sign-ins
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  actor_username TEXT,
  actor_role TEXT,
  category TEXT NOT NULL,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  method TEXT,
  path TEXT,
  status_code INT,
  success BOOLEAN NOT NULL DEFAULT true,
  ip TEXT,
  user_agent TEXT,
  request_body JSONB,
  response_body JSONB
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_category ON audit_logs (category);
CREATE INDEX IF NOT EXISTS idx_audit_logs_category_created_at ON audit_logs (category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs (action);

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_logs_select_superuser" ON audit_logs;
CREATE POLICY "audit_logs_select_superuser" ON audit_logs FOR SELECT
  TO authenticated
  USING (public.current_user_role() = 'superuser');

REVOKE ALL ON TABLE public.audit_logs FROM anon;
GRANT SELECT ON TABLE public.audit_logs TO authenticated;

-- 6. Bootstrap superuser (admin / password)
-- Creates auth.users + auth.identities, then links public.users.
-- Safe to re-run: updates the password and role if the account already exists.
DO $$
DECLARE
  v_user_id UUID;
  v_email TEXT := 'admin@hpa.local';
  v_username TEXT := 'admin';
  v_password TEXT := 'password';
  v_encrypted_pw TEXT := crypt(v_password, gen_salt('bf'));
BEGIN
  SELECT id INTO v_user_id
  FROM auth.users
  WHERE lower(email) = lower(v_email)
  LIMIT 1;

  IF v_user_id IS NULL THEN
    v_user_id := gen_random_uuid();

    INSERT INTO auth.users (
      instance_id,
      id,
      aud,
      role,
      email,
      encrypted_password,
      email_confirmed_at,
      raw_app_meta_data,
      raw_user_meta_data,
      created_at,
      updated_at,
      confirmation_token,
      email_change,
      email_change_token_new,
      recovery_token
    ) VALUES (
      '00000000-0000-0000-0000-000000000000',
      v_user_id,
      'authenticated',
      'authenticated',
      v_email,
      v_encrypted_pw,
      NOW(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{}'::jsonb,
      NOW(),
      NOW(),
      '',
      '',
      '',
      ''
    );

    INSERT INTO auth.identities (
      id,
      user_id,
      identity_data,
      provider,
      provider_id,
      last_sign_in_at,
      created_at,
      updated_at
    ) VALUES (
      gen_random_uuid(),
      v_user_id,
      jsonb_build_object('sub', v_user_id::text, 'email', v_email),
      'email',
      v_user_id::text,
      NOW(),
      NOW(),
      NOW()
    );
  ELSE
    UPDATE auth.users
    SET encrypted_password = v_encrypted_pw,
        email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
        updated_at = NOW()
    WHERE id = v_user_id;

    IF NOT EXISTS (
      SELECT 1 FROM auth.identities
      WHERE user_id = v_user_id AND provider = 'email'
    ) THEN
      INSERT INTO auth.identities (
        id,
        user_id,
        identity_data,
        provider,
        provider_id,
        last_sign_in_at,
        created_at,
        updated_at
      ) VALUES (
        gen_random_uuid(),
        v_user_id,
        jsonb_build_object('sub', v_user_id::text, 'email', v_email),
        'email',
        v_user_id::text,
        NOW(),
        NOW(),
        NOW()
      );
    END IF;
  END IF;

  INSERT INTO public.users (username, auth_id, email, role, disabled)
  VALUES (v_username, v_user_id, v_email, 'superuser', false)
  ON CONFLICT (username) DO UPDATE
    SET auth_id = EXCLUDED.auth_id,
        email = EXCLUDED.email,
        role = 'superuser',
        disabled = false;
END $$;
