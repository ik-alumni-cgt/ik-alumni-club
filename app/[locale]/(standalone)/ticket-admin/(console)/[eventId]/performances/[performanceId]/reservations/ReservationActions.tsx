"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { adminCancelAction, resendOrderMailAction, setPaymentStatusAction, updateOrderEmailAction } from "@/app/[locale]/(standalone)/ticket-admin/(console)/actions"

export type SeatRow = { id: string; label: string; cancellable: boolean; state: string }

type Props = {
  eventId: string
  performanceId: string
  q: string
  s: string
  orderId: string
  code: string
  name: string
  amount: string
  email: string
  paymentStatus: "unpaid" | "paid" | "not_required"
  multi: { performances: number; seats: number } | null
  seats: SeatRow[]
}

/**
 * 1 件の申込の操作。入金の確認、入金の確認の取り消し、座席の取り消しは、すべて確認のダイアログを挟んでから実行する。
 * 実行は、ダイアログの中のボタン(form 属性で、隠しフォームに結びつく)だけ。
 */
export function ReservationActions(p: Props) {
  const [dlg, setDlg] = useState<null | "pay" | "revert" | "cancel" | "resend" | "email">(null)
  const [resendKind, setResendKind] = useState<"confirmation" | "payment_confirmed">("confirmation")
  const [phase, setPhase] = useState<"pick" | "confirm">("pick")
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  // 問い合わせ対応(メールの再送、メールアドレスの修正)は、常に使える
  const menu = true
  const close = () => { if (!busy) { setDlg(null); setPhase("pick") } }
  const pickedRows = p.seats.filter((x) => picked.includes(x.id))
  const hidden = (
    <>
      <input type="hidden" name="eventId" value={p.eventId} />
      <input type="hidden" name="performanceId" value={p.performanceId} />
      <input type="hidden" name="q" value={p.q} />
      <input type="hidden" name="s" value={p.s} />
    </>
  )
  const summary = (
    <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-1 rounded-lg border bg-muted p-3">
      <dt className="text-sm text-muted-foreground">予約番号</dt><dd className="font-mono text-2xl font-bold tracking-widest">{p.code}</dd>
      <dt className="text-sm text-muted-foreground">お名前</dt><dd className="text-lg font-bold">{p.name}</dd>
      <dt className="text-sm text-muted-foreground">金額</dt><dd className="text-2xl font-bold">{p.amount}</dd>
    </dl>
  )
  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        {p.paymentStatus === "unpaid" && (
          <Button type="button" size="lg" className="h-12 w-full text-base sm:w-auto" onClick={() => setDlg("pay")} data-testid="pay-open">入金を確認する</Button>
        )}
        {menu && (
          <details className="group relative sm:ml-auto">
            <summary className="flex h-12 cursor-pointer list-none items-center justify-center rounded-md border px-4 text-base font-medium sm:h-11">その他の操作</summary>
            <div className="mt-2 flex flex-col gap-1 rounded-lg border bg-white p-2 shadow-sm sm:absolute sm:right-0 sm:z-10 sm:w-72">
              {p.paymentStatus !== "paid" && (
                <button type="button" className="min-h-11 rounded px-3 text-left text-base hover:bg-muted" onClick={() => { setResendKind("confirmation"); setDlg("resend") }} data-testid="resend-confirmation-open">申込受付、振込案内のメールを再送</button>
              )}
              {p.paymentStatus === "paid" && (
                <button type="button" className="min-h-11 rounded px-3 text-left text-base hover:bg-muted" onClick={() => { setResendKind("payment_confirmed"); setDlg("resend") }} data-testid="resend-issue-open">チケット発行のメールを再送</button>
              )}
              <button type="button" className="min-h-11 rounded px-3 text-left text-base hover:bg-muted" onClick={() => setDlg("email")} data-testid="email-open">メールアドレスを修正</button>
              {p.paymentStatus === "paid" && (
                <button type="button" className="min-h-11 rounded px-3 text-left text-base hover:bg-muted" onClick={() => setDlg("revert")} data-testid="revert-open">入金の確認を取り消す</button>
              )}
              {p.seats.some((x) => x.cancellable) && (
                <button type="button" className="min-h-11 rounded px-3 text-left text-base text-red-800 hover:bg-red-50" onClick={() => { setPicked([]); setPhase("pick"); setDlg("cancel") }} data-testid="cancel-open">座席を取り消す</button>
              )}
            </div>
          </details>
        )}
      </div>

      {/* 隠しフォーム(入れ子にしない。ダイアログの実行ボタンが form 属性で結びつく) */}
      <form id={`pay-${p.orderId}`} action={setPaymentStatusAction} onSubmit={() => setBusy(true)}>
        {hidden}
        <input type="hidden" name="payment" value={`${p.paymentStatus === "paid" ? "unpaid" : "paid"}:${p.orderId}`} />
      </form>
      <form id={`cancel-${p.orderId}`} action={adminCancelAction} onSubmit={() => setBusy(true)}>
        {hidden}
        <input type="hidden" name="returnTo" value="reservations" />
        {picked.map((id) => <input key={id} type="hidden" name="ticketId" value={id} />)}
      </form>

      <form id={`resend-${p.orderId}`} action={resendOrderMailAction} onSubmit={() => setBusy(true)}>
        {hidden}
        <input type="hidden" name="orderId" value={p.orderId} />
        <input type="hidden" name="kind" value={resendKind} />
      </form>

      <Dialog open={dlg === "resend"} onOpenChange={(o) => !o && close()}>
        <DialogContent aria-describedby="resend-desc">
          <DialogTitle className="text-xl">{resendKind === "payment_confirmed" ? "チケット発行のメールを再送しますか" : "申込受付、振込案内のメールを再送しますか"}</DialogTitle>
          <DialogDescription id="resend-desc" className="sr-only">お客様のメールアドレスへ、メールを送ります</DialogDescription>
          {summary}
          <p className="break-all text-base">送り先: <b data-testid="resend-to">{p.email}</b></p>
          {resendKind === "payment_confirmed" ? (
            <p className="text-base">座席ごとのチケット(QR コード)のリンクを、もう一度送ります。チケットの内容は、変わりません。</p>
          ) : (
            <p className="text-base">振込先、金額、期限、予約番号を、もう一度送ります。<b>予約管理ページのリンクが、新しくなり、以前のメールのリンクは、使えなくなります。</b></p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button type="submit" form={`resend-${p.orderId}`} size="lg" className="h-12 text-base" disabled={busy} data-testid="resend-confirm">{busy ? "送っています..." : "メールを再送する"}</Button>
            <Button type="button" variant="outline" size="lg" className="h-12 border-2 border-foreground text-base" disabled={busy} onClick={close}>やめる</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={dlg === "email"} onOpenChange={(o) => !o && close()}>
        <DialogContent aria-describedby="email-desc">
          <DialogTitle className="text-xl">メールアドレスを修正しますか</DialogTitle>
          <DialogDescription id="email-desc" className="sr-only">申込のメールアドレスを、新しいアドレスに変えます</DialogDescription>
          {summary}
          <form id={`email-${p.orderId}`} action={updateOrderEmailAction} onSubmit={() => setBusy(true)} className="space-y-2">
            {hidden}
            <input type="hidden" name="orderId" value={p.orderId} />
            <p className="break-all text-sm text-muted-foreground">いまのアドレス: {p.email}</p>
            <label htmlFor={`email-input-${p.orderId}`} className="text-base font-bold">新しいメールアドレス</label>
            <Input id={`email-input-${p.orderId}`} name="email" type="email" required autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={254} defaultValue={p.email} className="h-12 text-base" data-testid="email-input" />
          </form>
          <p className="text-base">修正のあと、お客様へ届け直すときは、メールの再送を使ってください。同じイベントの、他の申込で使われているアドレスには、変えられません。メールの認証済みの扱いは、そのままです。</p>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button type="submit" form={`email-${p.orderId}`} size="lg" className="h-12 text-base" disabled={busy} data-testid="email-confirm">{busy ? "処理しています..." : "修正する"}</Button>
            <Button type="button" variant="outline" size="lg" className="h-12 border-2 border-foreground text-base" disabled={busy} onClick={close}>やめる</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={dlg === "pay"} onOpenChange={(o) => !o && close()}>
        <DialogContent aria-describedby="pay-desc">
          <DialogTitle className="text-xl">入金を確認しますか</DialogTitle>
          <DialogDescription id="pay-desc" className="sr-only">この操作で、チケットが発行され、お客様へメールが送られます</DialogDescription>
          {summary}
          <p className="text-base font-semibold text-amber-900">金額は、銀行の入金表と、同じか、ご確認ください。</p>
          <p className="text-base">この操作で、チケットが発行され、お客様へメールが送られます。{p.multi && `(この申込は、${p.multi.performances} 公演、合計 ${p.multi.seats} 席です。申込全体に効きます)`}</p>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button type="submit" form={`pay-${p.orderId}`} size="lg" className="h-12 text-base" disabled={busy} data-testid="pay-confirm">{busy ? "処理しています..." : "入金を確認して、メールを送る"}</Button>
            <Button type="button" variant="outline" size="lg" className="h-12 border-2 border-foreground text-base" disabled={busy} onClick={close}>やめる</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={dlg === "revert"} onOpenChange={(o) => !o && close()}>
        <DialogContent aria-describedby="revert-desc">
          <DialogTitle className="text-xl">入金の確認を取り消しますか</DialogTitle>
          <DialogDescription id="revert-desc" className="sr-only">チケットの発行が取り消され、未入金に戻ります</DialogDescription>
          {summary}
          <p className="text-base">この申込は、未入金に戻り、<b>発行したチケットは、使えなくなります</b>(申込全体)。すでに送った、チケット発行のメールは、取り消せません。お客様への通知メールは、送られません。入場済みのチケットがあるときは、できません。</p>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button type="submit" form={`pay-${p.orderId}`} variant="destructive" size="lg" className="h-12 text-base" disabled={busy} data-testid="revert-confirm">{busy ? "処理しています..." : "入金の確認を取り消す"}</Button>
            <Button type="button" variant="outline" size="lg" className="h-12 border-2 border-foreground text-base" disabled={busy} onClick={close}>やめる</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={dlg === "cancel"} onOpenChange={(o) => !o && close()}>
        <DialogContent aria-describedby="cancel-desc">
          <DialogTitle className="text-xl">{phase === "pick" ? "取り消す座席を選んでください" : "次の座席を取り消しますか"}</DialogTitle>
          <DialogDescription id="cancel-desc" className="sr-only">取り消した座席は、空きに戻り、予約者へ通知メールが送られます</DialogDescription>
          {summary}
          {phase === "pick" ? (
            <>
              <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto">
                {p.seats.map((t) => (
                  <li key={t.id}>
                    <label className={`flex min-h-11 items-center gap-3 rounded-lg px-1 text-base ${t.cancellable ? "cursor-pointer" : "opacity-60"}`}>
                      <input type="checkbox" className="size-6 shrink-0 accent-foreground" disabled={!t.cancellable} checked={picked.includes(t.id)} onChange={(e) => setPicked((x) => (e.target.checked ? [...x, t.id] : x.filter((i) => i !== t.id)))} aria-label={`${t.label} を取り消す対象にする`} />
                      <span>{t.label}</span><span className="text-sm text-muted-foreground">{t.state}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="flex flex-col gap-2 sm:flex-row-reverse">
                <Button type="button" size="lg" className="h-12 text-base" disabled={picked.length === 0} onClick={() => setPhase("confirm")}>次へ(確認)</Button>
                <Button type="button" variant="outline" size="lg" className="h-12 border-2 border-foreground text-base" onClick={close}>やめる</Button>
              </div>
            </>
          ) : (
            <>
              <ul className="list-disc space-y-1 rounded-lg border bg-muted p-3 pl-8 text-base">{pickedRows.map((t) => <li key={t.id}>{t.label}</li>)}</ul>
              <p className="text-base">取り消した座席は、空きに戻ります。<b>予約者へ、取り消しの通知メールが送られます</b>(取り消された座席、入場に使えないこと、お問い合わせ先)。</p>
              <div className="flex flex-col gap-2 sm:flex-row-reverse">
                <Button type="submit" form={`cancel-${p.orderId}`} variant="destructive" size="lg" className="h-12 text-base" disabled={busy} data-testid="cancel-confirm">{busy ? "処理しています..." : "取り消して、通知する"}</Button>
                <Button type="button" variant="outline" size="lg" className="h-12 border-2 border-foreground text-base" disabled={busy} onClick={() => setPhase("pick")}>戻る</Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
