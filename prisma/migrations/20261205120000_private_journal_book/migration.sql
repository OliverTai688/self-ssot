-- 工作台個人空間的日誌存進同一張表（visibility = 'private'）。
-- 原本 (workspace, author, on_date) 唯一：同一天只能有一本，團隊與私人會互相覆蓋。
-- 改成 (workspace, author, on_date, visibility)：放寬限制，既有資料全部符合，不需要搬資料。
DROP INDEX IF EXISTS "operating_journal_author_day_key";
CREATE UNIQUE INDEX "operating_journal_author_day_key" ON "operating_journal_entries"("workspace_id", "author_id", "on_date", "visibility");
