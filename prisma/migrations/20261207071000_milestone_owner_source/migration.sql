-- 新版介面第 42 輪（Owner #63、#73）：里程碑自己的負責人與需求書出處。只新增可空欄位，既有列不動。
--   owner_key  ：席位代號（yz、lily…）；NULL＝沿用專案帶領人（畫面顯示帶領人）。只有專案帶領人或負責人能改（伺服器守門）。
--   source_ref ：{ asset: 檔案 refCode, para: 第幾段（0＝整份）, h: 該段文字的雜湊 }，由伺服器從檔案抽出的文字讀回算出，
--                只能對應同一個專案的檔案；看不到那份檔案的人讀取時拿不到這一欄。
ALTER TABLE "project_milestones" ADD COLUMN "owner_key" TEXT;
ALTER TABLE "project_milestones" ADD COLUMN "source_ref" JSONB;
