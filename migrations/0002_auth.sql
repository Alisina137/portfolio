-- Private singleton identity and Better Auth's pinned PostgreSQL adapter schema.
CREATE TABLE portfolio.ba_user(
 id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE, "emailVerified" boolean NOT NULL,
 image text, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
 singleton boolean NOT NULL DEFAULT true UNIQUE CHECK(singleton)
);
CREATE TABLE portfolio.ba_account(
 id text PRIMARY KEY, "accountId" text NOT NULL, "providerId" text NOT NULL CHECK("providerId"='credential'),
 "userId" text NOT NULL UNIQUE REFERENCES portfolio.ba_user(id) ON DELETE RESTRICT,
 "accessToken" text CHECK("accessToken" IS NULL), "refreshToken" text CHECK("refreshToken" IS NULL),
 "idToken" text CHECK("idToken" IS NULL), "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz,
 scope text, password text NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE portfolio.ba_session(
 id text PRIMARY KEY, token text NOT NULL UNIQUE, "expiresAt" timestamptz NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now(),
 "updatedAt" timestamptz NOT NULL DEFAULT now(), "ipAddress" text, "userAgent" text, "userId" text NOT NULL REFERENCES portfolio.ba_user(id)
);
CREATE TABLE portfolio.ba_verification(
 id text PRIMARY KEY, identifier text NOT NULL, value text NOT NULL, "expiresAt" timestamptz NOT NULL,
 "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE portfolio.owner_identity(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
 email text NOT NULL CHECK(email=lower(email) AND length(email)<=254), auth_user_id text UNIQUE REFERENCES portfolio.ba_user(id),
 status text NOT NULL DEFAULT 'invited' CHECK(status IN ('invited','active','repair')),
 epoch integer NOT NULL DEFAULT 1 CHECK(epoch>0), version integer NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL DEFAULT now(), CHECK(status='invited' OR auth_user_id IS NOT NULL)
);
CREATE TABLE portfolio.owner_profile(
 owner_id uuid PRIMARY KEY REFERENCES portfolio.owner_identity(id), display_name text NOT NULL DEFAULT 'Owner' CHECK(length(display_name) BETWEEN 1 AND 100),
 avatar_key text CHECK(avatar_key ~ '^owner-avatar-(development|test|production)/[0-9a-f-]{36}/[0-9a-f]{64}/full\.webp$'), avatar_sha256 text CHECK(avatar_sha256 ~ '^[0-9a-f]{64}$'), version integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((avatar_key IS NULL)=(avatar_sha256 IS NULL))
);
CREATE TABLE portfolio.owner_factor(
 owner_id uuid PRIMARY KEY REFERENCES portfolio.owner_identity(id), secret_cipher text NOT NULL,
 generation integer NOT NULL CHECK(generation>0), last_step bigint NOT NULL CHECK(last_step>=0), verified_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE portfolio.owner_session(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES portfolio.owner_identity(id),
 digest text UNIQUE NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'), scope text UNIQUE NOT NULL,
 epoch integer NOT NULL, issued_at timestamptz NOT NULL DEFAULT now(), last_activity timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL, remembered boolean NOT NULL, revoked_at timestamptz, device_label text NOT NULL CHECK(length(device_label)<=80),
 CHECK(expires_at>issued_at)
);
CREATE INDEX owner_session_live ON portfolio.owner_session(owner_id,expires_at) WHERE revoked_at IS NULL;
CREATE TABLE portfolio.owner_challenge(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES portfolio.owner_identity(id),
 digest text UNIQUE NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'), purpose text NOT NULL CHECK(purpose IN ('invitation','activation','password','repair','reset','reset-link','email-link','fresh','replace-factor','rotate-codes')),
 stage text NOT NULL CHECK(stage IN ('issued','password','factor','codes','ready')),
 epoch integer NOT NULL, expires_at timestamptz NOT NULL, attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 consumed_at timestamptz, session_id uuid REFERENCES portfolio.owner_session(id), exact_scope text CHECK(length(exact_scope) BETWEEN 1 AND 220),
 remembered boolean NOT NULL DEFAULT false, staged_hash text, factor_cipher text, verified_step bigint, pending_email_cipher text,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX owner_challenge_expiry ON portfolio.owner_challenge(expires_at);
CREATE TABLE portfolio.owner_recovery_code(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES portfolio.owner_identity(id),
 digest text UNIQUE NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'), generation integer NOT NULL CHECK(generation>0),
 pending_challenge uuid REFERENCES portfolio.owner_challenge(id), used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recovery_generation ON portfolio.owner_recovery_code(owner_id,generation) WHERE used_at IS NULL;
CREATE TABLE portfolio.owner_emergency(
 owner_id uuid PRIMARY KEY REFERENCES portfolio.owner_identity(id), digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
 generation integer NOT NULL CHECK(generation>0), issued_at timestamptz NOT NULL DEFAULT now(), acknowledged_at timestamptz
);
CREATE TABLE portfolio.email_outbox(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), purpose text NOT NULL CHECK(length(purpose)<=80),
 payload_cipher text NOT NULL, state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','accepted','failed','unknown')),
 due_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
REVOKE DELETE ON portfolio.owner_identity,portfolio.owner_profile,portfolio.owner_emergency FROM portfolio_runtime;
