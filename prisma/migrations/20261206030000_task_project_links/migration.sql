-- 任務↔專案關聯（新版介面 P-07，Owner 2026-12-06 決定 #7：加可空欄位）。
-- 只新增欄位、索引與外鍵；既有列一律是 NULL（不屬於任何專案），行為不變。
-- 專案刪除時留空（ON DELETE SET NULL），節奏、承諾、今日議題本身不受影響。
-- 活動（occasions）已經有 project_id；日誌的議題物件存在 operating_doc_objects.payload.agenda.projectId，不需要欄位。

ALTER TABLE "rhythms" ADD COLUMN "project_id" UUID;
ALTER TABLE "operating_commitments" ADD COLUMN "project_id" UUID;
ALTER TABLE "operating_today_issues" ADD COLUMN "project_id" UUID;

CREATE INDEX "rhythms_project_idx" ON "rhythms"("project_id");
CREATE INDEX "operating_commitments_project_idx" ON "operating_commitments"("project_id");
CREATE INDEX "operating_today_issues_project_idx" ON "operating_today_issues"("project_id");

ALTER TABLE "rhythms" ADD CONSTRAINT "rhythms_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "operating_commitments" ADD CONSTRAINT "operating_commitments_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "operating_today_issues" ADD CONSTRAINT "operating_today_issues_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;
