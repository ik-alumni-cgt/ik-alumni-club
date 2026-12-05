import Link from "next/link"
import { notFound } from "next/navigation"
import { TableCard } from "@/components/ticket/table-card"
import { StatusBadge } from "@/components/ticket/status-badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { getEventAdminView } from "@/lib/ticket/admin"
import { CONTACT_GUIDE_MAX, fmtDateTime, PAYMENT_GUIDE_MAX } from "@/lib/ticket/labels"
import { ACCOUNT_TYPE_LABEL } from "@/lib/ticket/payment-info"
import { DEFAULT_ENTRY_HEADING, ENTRY_HEADING_MAX, ENTRY_TEXT_MAX } from "@/lib/ticket/entry"
import { createPerformanceAction, setContactGuideAction, setEntryTextsAction, setPaymentGuideAction, setQueueSettingsAction, updateEventAction } from "@/app/[locale]/(standalone)/ticket-admin/(console)/actions"
import { Flash } from "@/app/[locale]/(standalone)/ticket-admin/(console)/Flash"

const PSTATUS = { draft: ["amber", "非公開"], published: ["green", "公開中"], cancelled: ["red", "中止"] } as const

export default async function EventOverviewPage({ params, searchParams }: { params: Promise<{ eventId: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { org } = await requireTicketAdmin()
  const { eventId } = await params
  const { msg } = await searchParams
  const view = await getEventAdminView(db, org.id, eventId)
  if (!view) notFound()
  const { event, performances } = view
  const closed = event.status === "closed"

  return (
    <div className="space-y-6">
      <Flash msg={msg} />
      {!closed && (
        <TableCard title="イベントの設定">
          <form action={updateEventAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="eventId" value={eventId} />
            <div className="space-y-2"><Label htmlFor="name">イベント名</Label><Input id="name" name="name" defaultValue={event.name} className="w-80" /></div>
            <div className="space-y-2">
              <Label htmlFor="status">状態</Label>
              <select id="status" name="status" defaultValue={event.status} className="h-9 rounded-md border bg-background px-3 text-sm">
                <option value="draft">準備中(予約不可)</option>
                <option value="open">公開中</option>
              </select>
            </div>
            <Button type="submit">保存</Button>
          </form>
        </TableCard>
      )}

      <TableCard title="入口(/ticket)の表示">
        <p className="mb-3 text-sm text-muted-foreground">
          購入サイトの入口(パスワードの入力画面)に出す見出しとお知らせ文です。公演の一覧と販売スケジュールは、入口には出ません。お知らせ文が空欄のときは、何も出しません。変更は、すぐ反映されます。
          入口には、公開中のイベントのうち、最後に作ったものの内容が出ます。
        </p>
        {closed ? (
          <p className="whitespace-pre-wrap text-sm">{event.entryHeading ?? DEFAULT_ENTRY_HEADING}{"\n"}{event.entryNotice ?? ""}</p>
        ) : (
          <form action={setEntryTextsAction} className="space-y-3">
            <input type="hidden" name="eventId" value={eventId} />
            <div className="space-y-2"><Label htmlFor="entryHeading">見出し(空欄は「{DEFAULT_ENTRY_HEADING}」。最大 {ENTRY_HEADING_MAX} 文字)</Label><Input id="entryHeading" name="entryHeading" maxLength={ENTRY_HEADING_MAX} defaultValue={event.entryHeading ?? ""} className="max-w-xl" /></div>
            <div className="space-y-2"><Label htmlFor="entryNotice">お知らせ文(最大 {ENTRY_TEXT_MAX} 文字)</Label><textarea id="entryNotice" name="entryNotice" rows={4} maxLength={ENTRY_TEXT_MAX} defaultValue={event.entryNotice ?? ""} className="w-full max-w-xl rounded-md border bg-background px-3 py-2 text-sm" /></div>
            <Button type="submit">入口の表示を保存</Button>
          </form>
        )}
      </TableCard>

      {!closed && (
        <TableCard title="待合室の設定">
          <p className="mb-3 text-sm text-muted-foreground">待合室はイベント単位です(複数の公演を、1 回の入室で申し込めます)。</p>
          <form action={setQueueSettingsAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="eventId" value={eventId} />
            <div className="space-y-2"><Label htmlFor="queueMaxActive">同時に案内する人数</Label><Input id="queueMaxActive" name="queueMaxActive" type="number" min={1} defaultValue={event.queueMaxActive} className="w-32" /></div>
            <div className="space-y-2"><Label htmlFor="queueAdmitTtlSeconds">案内後、操作がないときの有効時間(秒)</Label><Input id="queueAdmitTtlSeconds" name="queueAdmitTtlSeconds" type="number" min={1} defaultValue={event.queueAdmitTtlSeconds} className="w-32" /></div>
            <Button type="submit">待合室の設定を保存</Button>
          </form>
        </TableCard>
      )}

      <TableCard title="振込先">
        <p className="mb-3 text-sm text-muted-foreground">
          チケットは銀行振込でお支払いいただきます。口座の項目は、予約完了メールと、お客様の画面(コピーボタン付き)に、項目ごとに載ります。価格が 0 円の種別の予約には載りません。
          口座の項目は、すべて入力するか、すべて空欄にしてください。
        </p>
        {closed ? (
          <dl className="space-y-1 text-sm">
            <div>銀行名: {event.bankName ?? "未設定"}</div>
            <div>支店名: {event.bankBranch ?? "未設定"}</div>
            <div>口座の種類: {event.bankAccountType ? ACCOUNT_TYPE_LABEL[event.bankAccountType] : "未設定"}</div>
            <div>口座番号: {event.bankAccountNumber ?? "未設定"}</div>
            <div>口座名義: {event.bankAccountHolder ?? "未設定"}</div>
            <div className="whitespace-pre-wrap">補足: {event.paymentGuide ?? "なし"}</div>
          </dl>
        ) : (
          <form action={setPaymentGuideAction} className="space-y-4">
            <input type="hidden" name="eventId" value={eventId} />
            <div className="grid max-w-xl gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="bankName">銀行名</Label><Input id="bankName" name="bankName" maxLength={50} defaultValue={event.bankName ?? ""} placeholder="例: ○○銀行" /></div>
              <div className="space-y-2"><Label htmlFor="bankBranch">支店名</Label><Input id="bankBranch" name="bankBranch" maxLength={50} defaultValue={event.bankBranch ?? ""} placeholder="例: ○○支店" /></div>
              <div className="space-y-2">
                <Label htmlFor="bankAccountType">口座の種類</Label>
                <select id="bankAccountType" name="bankAccountType" defaultValue={event.bankAccountType ?? ""} className="h-9 w-full rounded-md border bg-background px-3 text-base md:text-sm">
                  <option value="">選んでください</option>
                  <option value="ordinary">普通</option>
                  <option value="current">当座</option>
                </select>
              </div>
              <div className="space-y-2"><Label htmlFor="bankAccountNumber">口座番号(半角数字)</Label><Input id="bankAccountNumber" name="bankAccountNumber" inputMode="numeric" maxLength={8} defaultValue={event.bankAccountNumber ?? ""} placeholder="例: 1234567" /></div>
              <div className="space-y-2 sm:col-span-2"><Label htmlFor="bankAccountHolder">口座名義</Label><Input id="bankAccountHolder" name="bankAccountHolder" maxLength={50} defaultValue={event.bankAccountHolder ?? ""} placeholder="例: ○○コウエンカイ(通帳の表記のとおり)" /></div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="paymentGuide">補足(任意。最大 {PAYMENT_GUIDE_MAX} 文字)</Label>
              <textarea id="paymentGuide" name="paymentGuide" rows={4} maxLength={PAYMENT_GUIDE_MAX} defaultValue={event.paymentGuide ?? ""} className="w-full max-w-xl rounded-md border bg-background px-3 py-2 text-base md:text-sm" />
              <p className="text-xs text-muted-foreground">口座の項目に収まらない案内(振込の注意など)を、自由に書けます。</p>
            </div>
            <Button type="submit">振込先を保存</Button>
          </form>
        )}
      </TableCard>

      <TableCard title="問い合わせ先(事務局)の案内文">
        <p className="mb-3 text-sm text-muted-foreground">
          予約完了メール、入金確認メール、予約の管理画面、チケットの表示画面の末尾に載ります(事務局のメールアドレスなど)。未設定のときは「ご不明な点は、主催者にお問い合わせください。」と表示されます。
        </p>
        {closed ? (
          <p className="whitespace-pre-wrap text-sm">{event.contactGuide ?? "未設定"}</p>
        ) : (
          <form action={setContactGuideAction} className="space-y-3">
            <input type="hidden" name="eventId" value={eventId} />
            <div className="space-y-2">
              <Label htmlFor="contactGuide">問い合わせ先の案内文(最大 {CONTACT_GUIDE_MAX} 文字)</Label>
              <textarea id="contactGuide" name="contactGuide" rows={4} maxLength={CONTACT_GUIDE_MAX} defaultValue={event.contactGuide ?? ""} className="w-full max-w-xl rounded-md border bg-background px-3 py-2 text-sm" />
            </div>
            <Button type="submit">案内文を保存</Button>
          </form>
        )}
      </TableCard>

      <TableCard title="公演">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2">公演</th><th>開演</th><th>状態</th><th>有効なチケット</th><th>入場済み</th></tr></thead>
            <tbody>
              {performances.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="py-2"><Link className="font-medium underline-offset-4 hover:underline" href={`/ticket-admin/${eventId}/performances/${p.id}`}>{p.title}</Link></td>
                  <td>{fmtDateTime(p.startsAt)}</td>
                  <td><StatusBadge tone={PSTATUS[p.status][0]}>{PSTATUS[p.status][1]}</StatusBadge></td>
                  <td>{p.reserved}</td><td>{p.checkedIn}</td>
                </tr>
              ))}
              {performances.length === 0 && <tr><td colSpan={5} className="py-3 text-muted-foreground">公演はまだありません</td></tr>}
            </tbody>
          </table>
        </div>
        {!closed && (
          <form action={createPerformanceAction} className="mt-4 flex flex-wrap items-end gap-3 border-t pt-4">
            <input type="hidden" name="eventId" value={eventId} />
            <div className="space-y-2"><Label htmlFor="ptitle">公演名</Label><Input id="ptitle" name="title" required placeholder="例: 昼公演" className="w-52" /></div>
            <div className="space-y-2"><Label htmlFor="pdoors">開場(日本時間)</Label><Input id="pdoors" name="doorsAt" type="datetime-local" /></div>
            <div className="space-y-2"><Label htmlFor="pstarts">開演</Label><Input id="pstarts" name="startsAt" type="datetime-local" /></div>
            <div className="space-y-2"><Label htmlFor="pends">終演予定</Label><Input id="pends" name="endsAt" type="datetime-local" /></div>
            <Button type="submit">公演を追加</Button>
          </form>
        )}
      </TableCard>
    </div>
  )
}
