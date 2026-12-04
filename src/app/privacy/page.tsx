import type { Metadata } from "next"
import type { ReactNode } from "react"

/**
 * 公開的隱私權政策（RES-043 GD-0）。Google OAuth 應用程式「Personal OS 雲端連線」發布成正式版需要它。
 *
 * 不需要登入（`/privacy` 不在 PROTECTED_APP_PATH_PREFIXES 裡），也不讀任何資料 —— 純靜態。
 * 文字由 Owner 2026-12-04 審閱同意（草稿：docs/2_agent-input/generated/drive-vault/privacy-policy-draft.md）。
 * 系統的資料用途改變時（例如開放外部客戶），要先改這一頁。
 */

export const metadata: Metadata = {
  title: "隱私權政策 · Personal OS",
  description: "圓展教育科技有限公司內部營運系統 Personal OS 的隱私權政策。",
}

export const dynamic = "force-static"

const USER_DATA_POLICY = "https://developers.google.com/terms/api-services-user-data-policy"
const GOOGLE_CONNECTIONS = "https://myaccount.google.com/connections"
const CONTACT = "taioliver688@gmail.com"

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="space-y-3 text-[15px] leading-7 text-muted-foreground">{children}</div>
    </section>
  )
}

function A({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="text-foreground underline underline-offset-4" target="_blank" rel="noreferrer">
      {children}
    </a>
  )
}

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <article className="mx-auto w-full max-w-3xl space-y-10 px-5 py-12">
        <header className="space-y-2 border-b pb-6">
          <h1 className="text-2xl font-semibold">圓展內部營運系統（Personal OS）隱私權政策</h1>
          <p className="text-sm text-muted-foreground">最後更新：2026 年 12 月 4 日 · English version below</p>
        </header>

        <Section title="一、這是什麼服務">
          <p>
            Personal OS 是圓展教育科技有限公司（以下稱「本公司」）<strong className="text-foreground">內部使用</strong>
            的營運系統，用來管理公司專案、文件、日誌與工作紀錄。只有本公司成員和受邀的合作夥伴可以登入，不對一般大眾提供服務。
          </p>
        </Section>

        <Section title="二、我們會取得哪些 Google 資料">
          <p>
            <strong className="text-foreground">1. 使用 Google 帳號登入時</strong>
            ，我們會取得你的電子郵件地址、姓名與大頭貼，只用來確認你是不是本公司允許登入的成員，以及在系統裡顯示你是誰。不在允許名單上的帳號會被直接登出，我們不會留下它的資料。
          </p>
          <p>
            <strong className="text-foreground">2. 連線公司雲端硬碟時</strong>
            ，只由本公司的團隊帳號授權一次，一般成員不需要、也無法授權。授權後，系統會讀取公司指定資料夾（目前是「2_2026 Projects」）裡的資料夾與檔案：
          </p>
          <ul className="list-disc space-y-1 pl-6">
            <li>檔案的名稱、類型、大小、修改時間、擁有者與所在資料夾；</li>
            <li>檔案內容。Google 文件、試算表、簡報會轉存成 Word、Excel、PowerPoint 格式。</li>
          </ul>
          <p>指定資料夾以外的檔案，系統不會讀取或保存。</p>
        </Section>

        <Section title="三、我們怎麼使用這些資料">
          <ol className="list-decimal space-y-2 pl-6">
            <li>
              <strong className="text-foreground">備份與還原</strong>
              ：每個檔案的每個版本保存一份副本，讓公司在誤刪、覆蓋或帳號出問題時可以還原。
            </li>
            <li>
              <strong className="text-foreground">整理與搜尋</strong>
              ：建立公司文件清單，依專案整理資料夾和檔名。系統對雲端的改名、搬移，都要經本公司人員確認後才執行。系統不會刪除雲端檔案，也不會更改共用權限。
            </li>
            <li>
              <strong className="text-foreground">內部 AI 助理</strong>
              ：本公司成員向系統內建的 AI 助理提問時，系統可能把相關文件內容交給 AI 模型服務處理，以產生回答，並附上來源。成員只能讓 AI 讀取自己有權限看的檔案。這項功能尚未開放；開放前會依本政策第五點的限制運作。
            </li>
          </ol>
          <p>我們不會把 Google 使用者資料用在：</p>
          <ul className="list-disc space-y-1 pl-6">
            <li>廣告，或任何個人化廣告；</li>
            <li>出售或出租給任何人；</li>
            <li>訓練、改進通用的 AI 或機器學習模型；</li>
            <li>判斷信用、資格或其他與上述用途無關的目的。</li>
          </ul>
        </Section>

        <Section title="四、資料存放在哪裡">
          <ul className="list-disc space-y-1 pl-6">
            <li>檔案副本：Cloudflare R2 物件儲存，非公開，只有系統伺服器能存取。</li>
            <li>檔案清單、名稱、版本紀錄：系統資料庫（Supabase 託管的 PostgreSQL）。</li>
            <li>Google 授權憑證：系統資料庫，以 AES-256-GCM 加密保存；解密金鑰另外存放，不在資料庫裡。</li>
          </ul>
          <p>系統部署在 Vercel。所有傳輸都經過 HTTPS 加密。</p>
        </Section>

        <Section title="五、資料分享">
          <p>我們只把資料交給替本系統提供服務的廠商，而且只用在提供本系統功能所必要的範圍：</p>
          <ul className="list-disc space-y-1 pl-6">
            <li>Vercel：網站主機；</li>
            <li>Supabase：資料庫；</li>
            <li>Cloudflare：檔案儲存；</li>
            <li>Anthropic：AI 模型服務，只在成員使用 AI 助理時處理相關內容。</li>
          </ul>
          <p>除此之外，我們不會分享資料，除非是法律要求，或是為了處理資安事件。</p>
          <p>
            本系統使用與傳輸從 Google API 取得的資料，遵守{" "}
            <A href={USER_DATA_POLICY}>Google API 服務使用者資料政策</A>
            ，包括其中的「有限使用」（Limited Use）規定。
          </p>
        </Section>

        <Section title="六、誰可以看到資料">
          <ul className="list-disc space-y-1 pl-6">
            <li>系統管理者可以看到全部公司文件。</li>
            <li>其他成員只看得到自己有權限的專案檔案。</li>
            <li>機密等級的檔案（例如財務、人事）只有管理者看得到。</li>
            <li>本公司人員只會為了提供功能、處理資安問題或遵守法律而查看資料。</li>
          </ul>
        </Section>

        <Section title="七、保存期間與刪除">
          <ul className="list-disc space-y-1 pl-6">
            <li>檔案副本採「只新增、不覆寫」的方式保存。為了防止誤刪或惡意刪除，每個版本至少保存 365 天，期間內任何人都無法刪除。</li>
            <li>雲端上的檔案被刪除後，系統裡的副本仍依上述期間保存，供還原使用。</li>
            <li>保存期滿後，可以由本公司申請刪除。</li>
            <li>本公司停止使用本系統時，會刪除所有 Google 使用者資料。</li>
          </ul>
        </Section>

        <Section title="八、撤銷授權">
          <ul className="list-disc space-y-1 pl-6">
            <li>
              團隊帳號可以隨時到 <A href={GOOGLE_CONNECTIONS}>Google 帳戶的第三方存取權頁面</A>
              移除「Personal OS 雲端連線」的存取權。移除後，系統就無法再讀取雲端硬碟。
            </li>
            <li>已經保存的副本依第七點處理。</li>
          </ul>
        </Section>

        <Section title="九、聯絡我們">
          <p>
            對本政策或你的資料有疑問，請聯絡：<a className="text-foreground underline underline-offset-4" href={`mailto:${CONTACT}`}>{CONTACT}</a>
          </p>
        </Section>

        <Section title="十、政策變更">
          <p>本政策如有修改，會更新本頁的「最後更新」日期。重大變更會在系統內通知成員。</p>
        </Section>

        <div className="space-y-8 border-t pt-10" lang="en">
          <header className="space-y-2">
            <h2 className="text-2xl font-semibold">Personal OS Privacy Policy</h2>
            <p className="text-sm text-muted-foreground">Last updated: December 4, 2026</p>
          </header>

          <Section title="What this service is">
            <p>
              Personal OS is an internal operations system used only by 圓展教育科技有限公司 (Yuanzhan Education Technology
              Co., Ltd., &quot;we&quot;) and invited partners. It is not offered to the public.
            </p>
          </Section>

          <Section title="Google data we access">
            <ul className="list-disc space-y-1 pl-6">
              <li>
                <strong className="text-foreground">Google Sign-In</strong> gives us your email address, name and profile
                picture. We use them only to check that you are an allowed member and to show who you are. We discard
                sign-ins from accounts that are not on our allowlist.
              </li>
              <li>
                <strong className="text-foreground">Company Google Drive</strong> is authorized once, by our team account
                only. The system reads the folders and files inside the company folder we designate: names, types, sizes,
                modified times, owners and parent folders, plus file content. Google Docs, Sheets and Slides are exported to
                Office formats. The system does not read anything outside that folder.
              </li>
            </ul>
          </Section>

          <Section title="How we use it">
            <ol className="list-decimal space-y-1 pl-6">
              <li>Backup and restore: we keep a copy of every version of each file.</li>
              <li>
                Organization and search: we keep an index of company documents and reorganize names and folders by project.
                Every rename or move is approved by a person on our team. The system never deletes Drive files and never
                changes sharing settings.
              </li>
              <li>
                Internal AI assistant: when a member asks a question, relevant document content may be sent to an AI model
                provider to produce an answer with citations. Members can only make the assistant read files they are
                allowed to see. Not yet enabled.
              </li>
            </ol>
            <p>
              We do not use Google user data for advertising. We do not sell it, and we do not use it to train or improve
              generalized AI or machine-learning models.
            </p>
          </Section>

          <Section title="Where it is stored">
            <ul className="list-disc space-y-1 pl-6">
              <li>File copies: private Cloudflare R2 storage.</li>
              <li>Index and version history: a Supabase-hosted PostgreSQL database.</li>
              <li>The Google refresh token: encrypted with AES-256-GCM; the key is stored separately from the database.</li>
            </ul>
            <p>The app runs on Vercel, and all traffic uses HTTPS.</p>
          </Section>

          <Section title="Sharing">
            <p>
              We share data only with service providers, and only as needed to run the system: Vercel, Supabase, Cloudflare
              and Anthropic for the AI assistant. We also share data when the law requires it or to handle a security
              incident.
            </p>
            <p>
              Our use and transfer of information received from Google APIs adheres to the{" "}
              <A href={USER_DATA_POLICY}>Google API Services User Data Policy</A>, including the Limited Use requirements.
            </p>
          </Section>

          <Section title="Retention and deletion">
            <ul className="list-disc space-y-1 pl-6">
              <li>File copies are append-only. Each version is kept for at least 365 days and cannot be deleted during that period.</li>
              <li>After that, we can delete copies on request.</li>
              <li>When we stop using the system, we delete all Google user data.</li>
            </ul>
          </Section>

          <Section title="Revoking access">
            <p>
              The team account can remove &quot;Personal OS 雲端連線&quot; at any time at{" "}
              <A href={GOOGLE_CONNECTIONS}>myaccount.google.com/connections</A>.
            </p>
          </Section>

          <Section title="Contact">
            <p>
              <a className="text-foreground underline underline-offset-4" href={`mailto:${CONTACT}`}>{CONTACT}</a>
            </p>
          </Section>
        </div>
      </article>
    </main>
  )
}
