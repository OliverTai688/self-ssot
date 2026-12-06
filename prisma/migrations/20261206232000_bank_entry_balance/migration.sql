-- 金流對帳與匯入（新版介面第 14 輪 F-13、F-14）。只新增一個可空欄位，不動既有資料。
-- 對帳單上這一列之後的帳戶餘額：重複判斷（日期＋金額＋餘額）與調節表的銀行帳面餘額。
ALTER TABLE "operating_bank_entries" ADD COLUMN "balance" INTEGER;
