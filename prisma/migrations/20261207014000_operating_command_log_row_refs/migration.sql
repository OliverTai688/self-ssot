-- 新版介面第 33 輪 G-13：命令紀錄記下碰到的列（「集合:列 id」），
-- 存檔衝突時只對檢視者看得到的列寫出最後是誰改的。只新增欄位，有預設值；既有紀錄為空陣列。
SET lock_timeout = '5s';
ALTER TABLE "operating_command_logs" ADD COLUMN IF NOT EXISTS "row_refs" TEXT[] DEFAULT ARRAY[]::TEXT[];
