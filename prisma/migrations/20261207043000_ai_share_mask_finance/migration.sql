-- 新版介面 A-09（PLN-077 第 20 輪）：分享前「把金流數字從答案裡遮掉」的選擇。
-- 只新增可空欄位；null＝舊對話，讀取時一律當作遮（operating-ai.service.ts masksFinanceFor）。
ALTER TABLE "operating_ai_sessions" ADD COLUMN IF NOT EXISTS "share_mask_finance" BOOLEAN;
