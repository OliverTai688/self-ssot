-- 新版介面第 43 輪（PLN-077 · Owner #64、#65、#67；RES-048 ART-2 carry）：只新增可空欄位，舊列不動。
--   item_ref：確認文件與確認值的「對象細項」。驗收單＝里程碑代號（MS-…）；獎金單、預算單、報價單為 null。
--             鑰匙＝工作區＋類型＋專案＋席位＋細項＋期間（獎金單的席位仍在 seat_key，不混用）。
--   artifact_extractions.asset_id：每一版定稿原檔在 R2 保險庫的 OperatingAsset（爭議時能重現原文件）。
ALTER TABLE "artifacts" ADD COLUMN IF NOT EXISTS "item_ref" TEXT;
ALTER TABLE "confirmed_facts" ADD COLUMN IF NOT EXISTS "item_ref" TEXT;
ALTER TABLE "artifact_extractions" ADD COLUMN IF NOT EXISTS "asset_id" UUID;
