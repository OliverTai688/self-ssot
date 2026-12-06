-- 第 40 輪（Owner #57）：全面軟刪除與 30 天還原。
-- 只新增可空欄位，不刪不改舊欄；既有列全部維持 deleted_at = NULL（在用）。
-- 讀取排除已刪列、delete 改寫成設 deleted_at，都在 src/lib/db.ts 集中處理。
-- 41 張表的鎖與建索引在同一個交易：拿不到鎖 5 秒就放棄（整個回滾，下次部署重試），不在正式站排隊卡住流量。
SET lock_timeout = '5s';

ALTER TABLE "occasions" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "rhythms" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "rhythm_sessions" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "project_tasks" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_goals" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_decisions" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_journal_entries" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "project_phase_nodes" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "project_milestones" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "project_objectives" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_documents" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_commitments" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_threads" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_evidence_repos" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_capacity_plans" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_timesheets" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_transactions" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_reimbursements" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_bank_entries" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_invoices" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_payroll_drafts" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_requests" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_library_files" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_doc_objects" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_day_logs" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_today_issues" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_intake_items" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_finance_rhythms" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_finance_rhythm_runs" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_reminders" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_contracts" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_contract_terms" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_cash_accounts" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "project_notes" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "project_deliverables" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "project_phase_cycles" ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "operating_comments" ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "project_folders" ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "project_chat_channels" ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;
ALTER TABLE "project_chat_messages" ADD COLUMN IF NOT EXISTS "deleted_by_id" UUID;

-- 30 天清除排程只掃已刪列。

CREATE INDEX IF NOT EXISTS "occasions_deleted_at_idx" ON "occasions"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "rhythms_deleted_at_idx" ON "rhythms"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "rhythm_sessions_deleted_at_idx" ON "rhythm_sessions"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "projects_deleted_at_idx" ON "projects"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "project_tasks_deleted_at_idx" ON "project_tasks"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_goals_deleted_at_idx" ON "operating_goals"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_decisions_deleted_at_idx" ON "operating_decisions"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_journal_entries_deleted_at_idx" ON "operating_journal_entries"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "project_phase_nodes_deleted_at_idx" ON "project_phase_nodes"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "project_milestones_deleted_at_idx" ON "project_milestones"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "project_objectives_deleted_at_idx" ON "project_objectives"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_documents_deleted_at_idx" ON "operating_documents"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_commitments_deleted_at_idx" ON "operating_commitments"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_threads_deleted_at_idx" ON "operating_threads"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_evidence_repos_deleted_at_idx" ON "operating_evidence_repos"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_capacity_plans_deleted_at_idx" ON "operating_capacity_plans"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_timesheets_deleted_at_idx" ON "operating_timesheets"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_transactions_deleted_at_idx" ON "operating_transactions"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_reimbursements_deleted_at_idx" ON "operating_reimbursements"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_bank_entries_deleted_at_idx" ON "operating_bank_entries"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_invoices_deleted_at_idx" ON "operating_invoices"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_payroll_drafts_deleted_at_idx" ON "operating_payroll_drafts"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_requests_deleted_at_idx" ON "operating_requests"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_library_files_deleted_at_idx" ON "operating_library_files"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_doc_objects_deleted_at_idx" ON "operating_doc_objects"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_day_logs_deleted_at_idx" ON "operating_day_logs"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_today_issues_deleted_at_idx" ON "operating_today_issues"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_intake_items_deleted_at_idx" ON "operating_intake_items"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_finance_rhythms_deleted_at_idx" ON "operating_finance_rhythms"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_finance_rhythm_runs_deleted_at_idx" ON "operating_finance_rhythm_runs"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_reminders_deleted_at_idx" ON "operating_reminders"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_contracts_deleted_at_idx" ON "operating_contracts"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_contract_terms_deleted_at_idx" ON "operating_contract_terms"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "operating_cash_accounts_deleted_at_idx" ON "operating_cash_accounts"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "project_notes_deleted_at_idx" ON "project_notes"("deleted_at") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "project_deliverables_deleted_at_idx" ON "project_deliverables"("deleted_at") WHERE "deleted_at" IS NOT NULL;

-- 次要唯一鍵改成只約束「在用」的列：軟刪的列不該佔住期數、發票號碼、週期、會議資料夾。
-- 這四個鍵都不是任何 upsert 的 where（upsert 一律用 id），所以 Prisma 不會對它們下 ON CONFLICT。
-- schema.prisma 保留 @@unique／@unique 宣告（Prisma 不支援 partial index 宣告），在 DB 層是 partial。
-- 還原時若同一個鍵已被在用的列佔住，會被這個索引擋下並回報「已有同一個」。
DROP INDEX IF EXISTS "project_phase_cycles_project_ordinal_unique";
CREATE UNIQUE INDEX "project_phase_cycles_project_ordinal_unique" ON "project_phase_cycles"("project_id", "ordinal") WHERE "deleted_at" IS NULL;
DROP INDEX IF EXISTS "occasions_folder_id_key";
CREATE UNIQUE INDEX "occasions_folder_id_key" ON "occasions"("folder_id") WHERE "deleted_at" IS NULL;
DROP INDEX IF EXISTS "operating_finance_rhythm_runs_period_key";
CREATE UNIQUE INDEX "operating_finance_rhythm_runs_period_key" ON "operating_finance_rhythm_runs"("workspace_id", "rhythm_ref", "period_key") WHERE "deleted_at" IS NULL;
DROP INDEX IF EXISTS "operating_invoices_workspace_dir_no_key";
CREATE UNIQUE INDEX "operating_invoices_workspace_dir_no_key" ON "operating_invoices"("workspace_id", "direction", "invoice_no") WHERE "deleted_at" IS NULL;
