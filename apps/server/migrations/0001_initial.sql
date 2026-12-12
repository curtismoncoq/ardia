CREATE TABLE IF NOT EXISTS "user" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "email" text NOT NULL UNIQUE,
  "email_verified" boolean NOT NULL DEFAULT false,
  "image" text,
  "role" text NOT NULL DEFAULT 'member',
  "banned" boolean NOT NULL DEFAULT false,
  "ban_reason" text,
  "ban_expires" timestamptz,
  "is_anonymous" boolean NOT NULL DEFAULT false,
  "analytics_opt_in" boolean NOT NULL DEFAULT true,
  "legacy_install_id" text UNIQUE,
  "migrated_from_legacy_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "anon_install_links" (
  "install_id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "platform" text NOT NULL DEFAULT 'desktop',
  "legacy_display_name" text NOT NULL,
  "migrated_from_legacy" boolean NOT NULL DEFAULT true,
  "pending_claim" boolean NOT NULL DEFAULT false,
  "linked_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "anon_install_links_user_id_idx" ON "anon_install_links" ("user_id");

CREATE TABLE IF NOT EXISTS "session" (
  "id" text PRIMARY KEY NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "token" text NOT NULL UNIQUE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "ip_address" text,
  "user_agent" text,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "impersonated_by" text
);
CREATE INDEX IF NOT EXISTS "session_user_id_idx" ON "session" ("user_id");

CREATE TABLE IF NOT EXISTS "account" (
  "id" text PRIMARY KEY NOT NULL,
  "account_id" text NOT NULL,
  "provider_id" text NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "access_token" text,
  "refresh_token" text,
  "id_token" text,
  "access_token_expires_at" timestamptz,
  "refresh_token_expires_at" timestamptz,
  "scope" text,
  "password" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "account_user_id_idx" ON "account" ("user_id");

CREATE TABLE IF NOT EXISTS "verification" (
  "id" text PRIMARY KEY NOT NULL,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "verification_identifier_idx" ON "verification" ("identifier");

CREATE TABLE IF NOT EXISTS "plugins" (
  "slug" text PRIMARY KEY NOT NULL,
  "tier" text NOT NULL DEFAULT 'community',
  "owner_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
  "title" text NOT NULL,
  "blurb" text NOT NULL DEFAULT '',
  "icon" text NOT NULL DEFAULT 'puzzlepiece',
  "homepage" text,
  "source_repo" text,
  "categories" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "keywords" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "preselected" boolean NOT NULL DEFAULT false,
  "reserved_programs" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "legacy_install" jsonb,
  "anchor_aliases" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "telemetry" jsonb,
  "example" text,
  "trusted_history" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "experiment" text,
  "coming_soon" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "plugins_tier_idx" ON "plugins" ("tier");
CREATE INDEX IF NOT EXISTS "plugins_owner_idx" ON "plugins" ("owner_user_id");
CREATE INDEX IF NOT EXISTS "plugins_repo_idx" ON "plugins" ("source_repo");

CREATE TABLE IF NOT EXISTS "plugin_releases" (
  "id" text PRIMARY KEY NOT NULL,
  "plugin_slug" text NOT NULL REFERENCES "plugins"("slug") ON DELETE CASCADE,
  "version" text NOT NULL,
  "manifest_version" integer NOT NULL DEFAULT 3,
  "requires" text,
  "max_ardia" text,
  "changelog" text NOT NULL DEFAULT '',
  "source_type" text NOT NULL DEFAULT 'github_release',
  "source_ref" text,
  "release_url" text,
  "status" text NOT NULL DEFAULT 'pending_review',
  "review_note" text,
  "reviewed_by" text REFERENCES "user"("id") ON DELETE SET NULL,
  "published_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "plugin_releases_slug_version_idx" ON "plugin_releases" ("plugin_slug", "version");
CREATE INDEX IF NOT EXISTS "plugin_releases_status_idx" ON "plugin_releases" ("status");

CREATE TABLE IF NOT EXISTS "plugin_artifacts" (
  "id" text PRIMARY KEY NOT NULL,
  "release_id" text NOT NULL REFERENCES "plugin_releases"("id") ON DELETE CASCADE,
  "platform" text NOT NULL,
  "file" text NOT NULL,
  "download_url" text NOT NULL,
  "mirror_key" text,
  "sha256" text NOT NULL,
  "size_bytes" bigint NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "plugin_artifacts_release_platform_idx" ON "plugin_artifacts" ("release_id", "platform");
CREATE INDEX IF NOT EXISTS "plugin_artifacts_sha256_idx" ON "plugin_artifacts" ("sha256");

CREATE TABLE IF NOT EXISTS "plugin_revocations" (
  "id" text PRIMARY KEY NOT NULL,
  "plugin_slug" text NOT NULL REFERENCES "plugins"("slug") ON DELETE CASCADE,
  "sha256" text NOT NULL,
  "severity" text NOT NULL,
  "reason" text NOT NULL,
  "created_by" text REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "plugin_revocations_slug_sha_idx" ON "plugin_revocations" ("plugin_slug", "sha256");

CREATE TABLE IF NOT EXISTS "catalog_snapshots" (
  "id" text PRIMARY KEY NOT NULL,
  "tier" text NOT NULL,
  "seq" integer NOT NULL,
  "key_id" text NOT NULL,
  "etag" text NOT NULL,
  "published_at" timestamptz NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "payload_json" text NOT NULL,
  "signature" text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "catalog_snapshots_tier_seq_idx" ON "catalog_snapshots" ("tier", "seq");

CREATE TABLE IF NOT EXISTS "audit_log" (
  "id" text PRIMARY KEY NOT NULL,
  "actor_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
  "action" text NOT NULL,
  "target_type" text NOT NULL,
  "target_id" text NOT NULL,
  "detail" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "audit_log_created_at_idx" ON "audit_log" ("created_at");
