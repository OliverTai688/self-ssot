-- 新版介面第 37 輪（G-18 稽核紀錄）：前後值、被拒的寫入、還原清單。只新增可空欄位與索引，不動既有資料。
-- status：NULL＝已套用（既有列全是），'rejected'＝被伺服器擋下的寫入（想改成什麼、為什麼沒改成）。
-- reason：被拒的原因（給人看的一句話）。
-- audit_values：每一列的前後值（伺服器在套用時算，不信任前端）；私人日誌、脈絡、個人 AI、訪談原文只存代號。
SET lock_timeout = '5s';

ALTER TABLE "operating_command_logs" ADD COLUMN IF NOT EXISTS "status" TEXT;
ALTER TABLE "operating_command_logs" ADD COLUMN IF NOT EXISTS "reason" TEXT;
ALTER TABLE "operating_command_logs" ADD COLUMN IF NOT EXISTS "audit_values" JSONB;

-- 「這一列之前是什麼」與物件的「紀錄」分頁都以列代號查：GIN 索引。
CREATE INDEX IF NOT EXISTS "operating_command_log_row_refs_idx" ON "operating_command_logs" USING GIN ("row_refs");
