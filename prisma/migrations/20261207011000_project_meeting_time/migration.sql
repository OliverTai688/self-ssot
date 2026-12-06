-- 會議時間（新版介面第 11 輪 P-15）：檢查器就地改的「10:00–11:00」以前沒有欄位，重新整理後消失。
-- 只新增一個可空欄位，不動既有資料。
ALTER TABLE "occasions" ADD COLUMN "time_text" TEXT;
