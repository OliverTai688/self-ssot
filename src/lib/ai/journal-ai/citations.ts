/**
 * 引用驗證（RES-037 §4.4）。實作在共用套件 @yz-kit/citations（RES-046 ECO-3）；這裡只轉出，呼叫端不變。
 *
 * 模型在答案裡寫 ⟦cite⟧。只承認「這個對話裡工具真的回傳過、或使用者自己釘選的」cite；
 * 對不上的一律拿掉，原處留一個「未驗證」記號。
 */
export { nativeCiteMarkers, parseCite, UNVERIFIED_MARK, verifyCitations, type Citation, type CiteInfo } from "@yz-kit/citations"
