-- 第 26l 輪（Owner #90 同時多位有效成員、#91 舊共用 lily 資料歸給目前的成員；設計見
-- docs/02_architecture-and-rules/AUT-011_member-identity-split-and-peer-access.md §2、§5、§6）
--
-- 只新增一個可空欄位、一個唯一索引與可重跑的回填，不動任何工作資料表：
--   operating_seats.member_key：成員的工作台身分。資料上的 who／owner／memberAccess／出勤與配置的 key
--   本來就是這個字串（以前所有成員都是 'lily'），所以每位成員有自己的代號，報帳、薪資、出勤、週配置、
--   今日脈絡、私人連結與私人日誌物件、議題作者、專案參與、提醒、AI 對話作者就自然分開，不需要逐表搬資料。
--
-- 回填：
--   1. 還沒有人持有 'lily'、而且「有效（ACTIVE）、actor=lily、非共用帳號」的成員席位恰好一位 → 他拿 'lily'
--      （舊的 lily 資料全部是他的，與 26j 的回填同一位；Owner #91）。
--   2. 其他成員席位（已停用的、或有效成員 0 位／2 位以上時的全部）→ 'm'＋席位 id 前 10 碼（撞號時 'm'＋前 31 碼）：沒有人接手舊的 lily 資料，
--      之後第一位新增的成員才拿 'lily'（yuanzhan-seat.service.ts addMemberSeat）。
--   負責人（actor yz）與共用帳號留空。只更新 member_key 為 NULL 的列，可重跑。
--
-- 舊程式同時在跑時：舊 Prisma client 不選這一欄；它只允許一位有效成員、而且所有成員都是 'lily'，
-- 跟新程式對現任成員的判斷相同（現任成員拿的就是 'lily'）。表只有幾列，建索引不長鎖。

ALTER TABLE "operating_seats" ADD COLUMN IF NOT EXISTS "member_key" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "operating_seats_org_member_key" ON "operating_seats" ("org_key", "member_key");

DO $$
DECLARE
  org RECORD;
  seat RECORD;
  candidate TEXT;
  member_count INTEGER;
BEGIN
  FOR org IN SELECT DISTINCT "org_key" FROM "operating_seats" LOOP
    IF NOT EXISTS (SELECT 1 FROM "operating_seats" WHERE "org_key" = org."org_key" AND "member_key" = 'lily') THEN
      SELECT count(*) INTO member_count
        FROM "operating_seats"
       WHERE "org_key" = org."org_key" AND "actor" = 'lily' AND "can_switch_actor" = false AND "status" = 'ACTIVE';
      IF member_count = 1 THEN
        UPDATE "operating_seats" SET "member_key" = 'lily'
         WHERE "org_key" = org."org_key" AND "actor" = 'lily' AND "can_switch_actor" = false AND "status" = 'ACTIVE'
           AND "member_key" IS NULL;
      ELSE
        RAISE NOTICE 'member_person_keys: org % has % active member seats; nobody inherits the legacy lily key', org."org_key", member_count;
      END IF;
    END IF;
    -- 逐列給代號：'m'＋id 前 10 碼；萬一同一個 org 裡已經有人用了這個代號（id 前 10 碼相同），改用 'm'＋前 31 碼
    -- （32 字元＝工作台身分格式的上限；與 yuanzhan-actor.ts 的 MEMBER_KEY_SHORT_HEX／MEMBER_KEY_LONG_HEX 同一組數字），
    -- 不讓唯一索引把整個 migration 擋下來。
    FOR seat IN SELECT "id" FROM "operating_seats"
                 WHERE "org_key" = org."org_key" AND "actor" = 'lily' AND "can_switch_actor" = false AND "member_key" IS NULL
                 ORDER BY "position", "created_at" LOOP
      candidate := 'm' || substr(replace(seat."id"::text, '-', ''), 1, 10);
      IF EXISTS (SELECT 1 FROM "operating_seats" WHERE "org_key" = org."org_key" AND "member_key" = candidate) THEN
        candidate := 'm' || substr(replace(seat."id"::text, '-', ''), 1, 31);
      END IF;
      UPDATE "operating_seats" SET "member_key" = candidate WHERE "id" = seat."id" AND "member_key" IS NULL;
    END LOOP;
  END LOOP;
END $$;
