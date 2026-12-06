-- 新版介面第 25 輪（G-15 ⌘Z 復原、G-07／G-08 個人設定變更紀錄）。只新增欄位與表，不動既有資料。
SET lock_timeout = '5s';

-- G-15：復原命令指向被復原的那一筆。唯一：同一筆只能被復原一次（並行的第二個復原在寫入時撞唯一鍵，整個交易退回）。
ALTER TABLE "operating_command_logs" ADD COLUMN IF NOT EXISTS "undo_of_id" UUID;
CREATE UNIQUE INDEX IF NOT EXISTS "operating_command_logs_undo_of_key" ON "operating_command_logs"("undo_of_id");

-- G-07／G-08：個人設定的變更紀錄，只給本人看（讀取一律以 profile_id 過濾）。
CREATE TABLE IF NOT EXISTS "operating_personal_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "profile_id" UUID NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "section" TEXT NOT NULL,
    "setting_key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "request_ref" TEXT NOT NULL,
    CONSTRAINT "operating_personal_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "operating_personal_events_profile_occurred_idx" ON "operating_personal_events"("profile_id", "occurred_at");

-- 變更紀錄只能新增：改、刪、TRUNCATE 一律擋下。
CREATE OR REPLACE FUNCTION "operating_personal_events_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'operating_personal_events is append-only';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS "operating_personal_events_no_update_delete" ON "operating_personal_events";
CREATE TRIGGER "operating_personal_events_no_update_delete"
  BEFORE UPDATE OR DELETE ON "operating_personal_events"
  FOR EACH ROW EXECUTE FUNCTION "operating_personal_events_append_only"();
DROP TRIGGER IF EXISTS "operating_personal_events_no_truncate" ON "operating_personal_events";
CREATE TRIGGER "operating_personal_events_no_truncate"
  BEFORE TRUNCATE ON "operating_personal_events"
  FOR EACH STATEMENT EXECUTE FUNCTION "operating_personal_events_append_only"();
