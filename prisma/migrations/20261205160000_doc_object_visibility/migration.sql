-- CAI-PRIV-2：文件物件存下自己的可見度（Owner 2026-12-05 核准）。
--
-- 新增可空欄位，不改既有欄位、不刪資料。空值＝讀取時照 CAI-PRIV-1 的規則推導
-- （src/lib/services/operating-private-objects.ts），所以這支 migration 只回填推得出來的 'private'：
-- 推不出來的列維持空值、讀取端照舊推導，不會被凍結成 'company'。
--
-- 回填規則（與 classifyPrivateDocObjects 的「私人誕生」同一條）：
--   1. 物件被嵌（obj 區塊）在某一本私人日誌裡，物件的日期 ＝ 那一本的日期，
--      物件的作者席位 ＝ 那一本作者的席位；
--   2. 這種物件的區段裡再嵌的子物件，作者與日期都跟父物件一樣，也算；
--   3. 但只要被嵌在任何團隊日誌、或任何「不是私人誕生」的物件裡，就是公司的，不回填。
-- 作者席位（author_key）與日誌作者（profile id）的對照取自同時記了兩者的表：
-- 命令紀錄、留言、今日議題。對不到的就不回填（讀取端仍會用席位設定推導）。
-- 連結物件（kind = 'link'）不碰，它們的可見度在 payload.space。

ALTER TABLE "operating_doc_objects" ADD COLUMN "visibility" TEXT;

WITH RECURSIVE
seat AS (
  SELECT "actor_profile_id" AS profile_id, "actor_key" AS seat_key FROM "operating_command_logs"
    WHERE "actor_profile_id" IS NOT NULL AND "actor_key" IS NOT NULL
  UNION
  SELECT "author_id", "author_key" FROM "operating_comments" WHERE "author_id" IS NOT NULL AND "author_key" IS NOT NULL
  UNION
  SELECT "author_id", "author_key" FROM "operating_today_issues" WHERE "author_id" IS NOT NULL AND "author_key" IS NOT NULL
),
docs AS (
  SELECT "id", "workspace_id", "workbench_ref", "author_key", "on_date", "payload" FROM "operating_doc_objects"
  WHERE "kind" <> 'link' AND "workbench_ref" IS NOT NULL
),
journal_embeds AS (
  SELECT j."workspace_id", j."author_id", j."on_date", j."visibility", b -> 'obj' ->> 'rid' AS rid
  FROM "operating_journal_entries" j
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(j."blocks") = 'array' THEN j."blocks" ELSE '[]'::jsonb END) b
  WHERE b ->> 't' = 'obj' AND jsonb_typeof(b -> 'obj') = 'object'
    AND COALESCE(b -> 'obj' ->> 'ty', 'doc_object') = 'doc_object' AND b -> 'obj' ->> 'rid' IS NOT NULL
),
doc_embeds AS (
  SELECT d."id" AS parent_id, d."workspace_id", blk -> 'obj' ->> 'rid' AS rid
  FROM docs d
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."payload" -> 'secs') = 'array' THEN d."payload" -> 'secs' ELSE '[]'::jsonb END) sec
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(sec -> 'blocks') = 'array' THEN sec -> 'blocks' ELSE '[]'::jsonb END) blk
  WHERE blk ->> 't' = 'obj' AND jsonb_typeof(blk -> 'obj') = 'object'
    AND COALESCE(blk -> 'obj' ->> 'ty', 'doc_object') = 'doc_object' AND blk -> 'obj' ->> 'rid' IS NOT NULL
),
candidate(id) AS (
  SELECT d."id"
  FROM journal_embeds e
  JOIN docs d ON d."workspace_id" = e."workspace_id" AND d."workbench_ref" = e.rid AND d."on_date" = e."on_date"
  JOIN seat s ON s.profile_id = e."author_id" AND s.seat_key = d."author_key"
  WHERE e."visibility" = 'private'
  UNION
  SELECT c."id"
  FROM candidate p
  JOIN docs pd ON pd."id" = p.id
  JOIN doc_embeds e ON e.parent_id = pd."id"
  JOIN docs c ON c."workspace_id" = e."workspace_id" AND c."workbench_ref" = e.rid
    AND c."author_key" = pd."author_key" AND c."on_date" = pd."on_date"
),
company(id) AS (
  SELECT d."id"
  FROM journal_embeds e
  JOIN docs d ON d."workspace_id" = e."workspace_id" AND d."workbench_ref" = e.rid
  WHERE e."visibility" <> 'private'
  UNION
  SELECT d."id" FROM docs d WHERE d."id" NOT IN (SELECT id FROM candidate)
  UNION
  SELECT c."id"
  FROM company p
  JOIN doc_embeds e ON e.parent_id = p.id
  JOIN docs c ON c."workspace_id" = e."workspace_id" AND c."workbench_ref" = e.rid
)
UPDATE "operating_doc_objects" o
SET "visibility" = 'private'
WHERE o."id" IN (SELECT id FROM candidate EXCEPT SELECT id FROM company);
