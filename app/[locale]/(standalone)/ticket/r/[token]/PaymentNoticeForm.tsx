"use client"

import { useActionState } from "react"
import { AlertCircle, CircleCheck, Loader2 } from "lucide-react"
import { paymentNoticeAction, type NoticeState } from "@/app/[locale]/(standalone)/ticket/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { PAYMENT_NOTICE_MEMO_MAX } from "@/lib/ticket/labels"

export type SavedNotice = { payerName: string; paidOn: string; memo: string | null; updatedAtText: string }

/**
 * お振込みのご連絡(未入金のときだけ表示)。振込名義に予約番号を付けられないとき、別の名義で振り込むときに、お客様が申告する。
 * 1 つの申込につき、最新の 1 件だけを保持する(もう一度送ると、上書き)。スマホで押しやすいよう、入力欄と送信ボタンは 48px 以上。
 */
export function PaymentNoticeForm({ token, saved, orderedOn, today }: { token: string; saved: SavedNotice | null; orderedOn: string; today: string }) {
  const [state, action, pending] = useActionState<NoticeState, FormData>(paymentNoticeAction, null)
  const err = state && !state.ok ? state.error : null
  return (
    <section className="space-y-3 rounded-xl border bg-white p-4" aria-label="お振込みのご連絡" data-testid="notice-section">
      <h2 className="text-lg font-bold">お振込みのご連絡(任意)</h2>
      <p className="text-base leading-relaxed text-foreground">振込名義を、お名前(カタカナ)のままにした場合や、別のお名前で、お振込みになった場合は、こちらからお知らせください。事務局が、金額と日付で、入金を確認します。</p>
      {saved && (
        <div className="rounded-lg border border-emerald-600 bg-emerald-50 p-3 text-base text-emerald-950" data-testid="notice-saved">
          <p className="flex items-start gap-2 font-bold"><CircleCheck className="mt-1 size-5 shrink-0" aria-hidden="true" /><span>ご連絡を受け付けています({saved.updatedAtText})</span></p>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-base [overflow-wrap:anywhere]">
            <dt className="text-sm">振込人名</dt><dd>{saved.payerName}</dd>
            <dt className="text-sm">振込日</dt><dd>{saved.paidOn}</dd>
            {saved.memo && (<><dt className="text-sm">メモ</dt><dd className="whitespace-pre-wrap">{saved.memo}</dd></>)}
          </dl>
          <p className="mt-1 text-sm">内容を変えるときは、下のフォームを直して、もう一度送ってください(最新の 1 件に、置き換わります)。</p>
        </div>
      )}
      <form action={action} className="space-y-3" key={saved?.updatedAtText ?? "new"}>
        <input type="hidden" name="manageToken" value={token} />
        <div className="space-y-1.5">
          <label htmlFor="payerName" className="text-base font-bold">振込人名(カタカナ)</label>
          <p id="payerName-hint" className="text-sm text-muted-foreground">銀行の明細に出る、お名前です。ひらがなで入力しても、カタカナに直します。</p>
          <Input id="payerName" name="payerName" required autoComplete="off" enterKeyHint="next" maxLength={60} defaultValue={saved?.payerName ?? ""} className="h-12 text-base" aria-describedby="payerName-hint" />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="paidOn" className="text-base font-bold">お振込みの日</label>
          <Input id="paidOn" name="paidOn" type="date" required min={orderedOn} max={today} defaultValue={saved?.paidOn ?? today} className="h-12 text-base" />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="memo" className="text-base font-bold">メモ(任意)</label>
          <p id="memo-hint" className="text-sm text-muted-foreground">{PAYMENT_NOTICE_MEMO_MAX} 文字まで。例: 法人名義で、お振込みしました。</p>
          <Textarea id="memo" name="memo" rows={3} maxLength={PAYMENT_NOTICE_MEMO_MAX} defaultValue={saved?.memo ?? ""} className="text-base" aria-describedby="memo-hint" />
        </div>
        {err && (
          <p className="flex items-start gap-1.5 text-base font-medium text-red-800" role="alert" data-testid="notice-error">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span>{err}</span>
          </p>
        )}
        {state?.ok && (
          <p className="flex items-start gap-1.5 text-base font-bold text-emerald-900" role="status" data-testid="notice-ok">
            <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span>{state.updated ? "ご連絡を更新しました。" : "ご連絡を受け付けました。"}事務局が確認します(数日かかることがあります)。</span>
          </p>
        )}
        <Button type="submit" size="touch" className="w-full" disabled={pending} aria-busy={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {pending ? "送っています..." : saved ? "ご連絡を更新する" : "ご連絡を送る"}
        </Button>
        <p className="text-sm text-muted-foreground">金額は、変えずに、お振込みください。ご連絡は、入金の確認が済むと、表示されなくなります。</p>
      </form>
    </section>
  )
}
