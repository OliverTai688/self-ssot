-- 金流收單與帳務（新版介面第 13 輪 F-07、F-10）。只新增兩個可空欄位，不動既有資料。
-- 交易的加註串：只新增、留時間與作者（舊的 note 欄照舊保留）。
ALTER TABLE "operating_transactions" ADD COLUMN "notes" JSONB;
-- 報帳的狀態軸：每一步誰、何時；退回補件的原因。
ALTER TABLE "operating_reimbursements" ADD COLUMN "steps" JSONB;
