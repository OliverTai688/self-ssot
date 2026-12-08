-- 第 26j 輪（Owner #85 成員身分分開；設計見 docs/02_architecture-and-rules/AUT-011_member-identity-split-and-peer-access.md）
--
-- 只新增欄位與可重跑的回填，不刪、不改既有資料：
--   1. 以作者為界的三張表記上傳者／交件人的 Profile.id（nullable，沒有預設值 → PostgreSQL 只改目錄，大表也不重寫）。
--   2. operating_seats.peer_access：負責人替成員打開的「看其他成員的…」，預設空陣列（只看得到自己的）。
--   3. 舊資料回填（Owner #91：歸給目前的成員）：目前「有效（ACTIVE）、actor=lily、非共用帳號」的成員席位恰好一位、
--      而且對得到 Profile 時，把 author_key／actor_key = 'lily' 的舊列（含已停用成員留下的）全部歸給他。
--      有效成員 0 位、沒有 Profile、或 2 位以上（目前席位服務不允許）就不回填：舊列維持 NULL，
--      伺服器退回 author_key 比對＝與遷移前完全一樣。負責人（yz）的列不動。
--
-- 舊程式同時在跑時：舊 Prisma client 只選它認得的欄位，新欄位對它不可見；它新寫的列 author_profile_id 是 NULL，
-- 依上面第 3 點的退回規則處理。整段可重跑（IF NOT EXISTS、只更新 NULL 的列）。

ALTER TABLE "operating_assets" ADD COLUMN IF NOT EXISTS "author_profile_id" UUID;
ALTER TABLE "operating_intake_items" ADD COLUMN IF NOT EXISTS "actor_profile_id" UUID;
ALTER TABLE "operating_library_files" ADD COLUMN IF NOT EXISTS "author_profile_id" UUID;
ALTER TABLE "operating_seats" ADD COLUMN IF NOT EXISTS "peer_access" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

DO $$
DECLARE
  member_count INTEGER;
  member_profile UUID;
BEGIN
  SELECT count(*) INTO member_count
    FROM "operating_seats"
   WHERE "org_key" = 'yzedtech' AND "actor" = 'lily' AND "can_switch_actor" = false AND "status" = 'ACTIVE';
  IF member_count <> 1 THEN
    RAISE NOTICE 'member_identity_split: % active member seats; legacy lily rows stay unattributed (author_key fallback)', member_count;
    RETURN;
  END IF;
  SELECT p."id" INTO member_profile
    FROM "operating_seats" s
    JOIN "profiles" p ON lower(p."email") = lower(s."email")
   WHERE s."org_key" = 'yzedtech' AND s."actor" = 'lily' AND s."can_switch_actor" = false AND s."status" = 'ACTIVE'
   LIMIT 1;
  IF member_profile IS NULL THEN
    RAISE NOTICE 'member_identity_split: the active member seat has no profile yet; legacy lily rows stay unattributed';
    RETURN;
  END IF;
  UPDATE "operating_assets" SET "author_profile_id" = member_profile
   WHERE "author_key" = 'lily' AND "author_profile_id" IS NULL;
  UPDATE "operating_intake_items" SET "actor_profile_id" = member_profile
   WHERE "actor_key" = 'lily' AND "actor_profile_id" IS NULL;
  UPDATE "operating_library_files" SET "author_profile_id" = member_profile
   WHERE "author_key" = 'lily' AND "author_profile_id" IS NULL;
END $$;
