-- 新版介面第 32 輪 G-09：席位從環境變數搬到資料表（Owner #30、#46），組織設定與席位的變更紀錄。只新增表，不動既有資料。
-- 表為空時由服務在第一次讀取時把 YUANZHAN_SEATS／PERSONAL_OS_TEAM_PROFILES 一次性寫入（可重入）。
SET lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS "operating_seats" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "org_key" TEXT NOT NULL DEFAULT 'yzedtech',
    "email" TEXT NOT NULL,
    "display_name" TEXT,
    "actor" TEXT,
    "can_switch_actor" BOOLEAN NOT NULL DEFAULT false,
    "profile_role" "user_role" NOT NULL DEFAULT 'PARTNER',
    "login_allowed" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "source" TEXT NOT NULL DEFAULT 'ui',
    "position" INTEGER NOT NULL DEFAULT 0,
    "last_seen_at" TIMESTAMP(3),
    "disabled_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "updated_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "operating_seats_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "operating_seats_org_email_key" ON "operating_seats"("org_key", "email");
CREATE INDEX IF NOT EXISTS "operating_seats_org_status_idx" ON "operating_seats"("org_key", "status");

-- 組織設定與席位的變更紀錄（只新增；G-09「誰改過」）。operating_audit_events 的約束只收 team-collab 動作，不動它。
CREATE TABLE IF NOT EXISTS "operating_org_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "org_key" TEXT NOT NULL DEFAULT 'yzedtech',
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" TEXT NOT NULL,
    "actor_type" TEXT NOT NULL,
    "actor_profile_id" UUID,
    "actor_email" TEXT,
    "target_type" TEXT NOT NULL,
    "target_ref" TEXT,
    "target_label" TEXT,
    "before" JSONB,
    "after" JSONB,
    "request_ref" TEXT NOT NULL,
    CONSTRAINT "operating_org_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "operating_org_events_org_occurred_idx" ON "operating_org_events"("org_key", "occurred_at");
CREATE INDEX IF NOT EXISTS "operating_org_events_target_occurred_idx" ON "operating_org_events"("target_type", "target_ref", "occurred_at");

-- 變更紀錄只能新增：改、刪、TRUNCATE 一律擋下。
CREATE OR REPLACE FUNCTION "operating_org_events_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'operating_org_events is append-only';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS "operating_org_events_no_update_delete" ON "operating_org_events";
CREATE TRIGGER "operating_org_events_no_update_delete"
  BEFORE UPDATE OR DELETE ON "operating_org_events"
  FOR EACH ROW EXECUTE FUNCTION "operating_org_events_append_only"();
DROP TRIGGER IF EXISTS "operating_org_events_no_truncate" ON "operating_org_events";
CREATE TRIGGER "operating_org_events_no_truncate"
  BEFORE TRUNCATE ON "operating_org_events"
  FOR EACH STATEMENT EXECUTE FUNCTION "operating_org_events_append_only"();
