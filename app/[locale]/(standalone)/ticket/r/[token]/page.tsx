import Link from "next/link"
import { notFound } from "next/navigation"
import { CircleCheck, TriangleAlert } from "lucide-react"
import { CopyButton } from "@/app/[locale]/(standalone)/ticket/CopyButton"
import { ALL_RESERVED_TEXT, contactText, FEE_NOTE, fmtDateTime, fmtShortDate, fmtYen, PAYMENT_STATUS_LABEL, seatLabel, TRANSFER_FALLBACK_NOTE, TRANSFER_NOTE_SHORT, TRANSFER_POLICY_TEXT, transferNameExample, NOT_ISSUED_NOTE } from "@/lib/ticket/labels"
import { ACCOUNT_TYPE_LABEL } from "@/lib/ticket/payment-info"
import { getReservationView } from "@/lib/ticket/queries"
import { sha256Hex } from "@/lib/ticket/tokens"
import { CancelSection } from "./CancelSection"
import { PaymentNoticeForm } from "./PaymentNoticeForm"

const MSG: Record<string, string> = {
  cancelled: "取り消しました。取り消した席は、再び予約できる状態に戻りました。",
  none: "取り消す座席を選んでください。",
  closed: "取り消しの受付は終了しています。",
  checked_in: "入場済みの座席は取り消せません。",
  nothing_to_cancel: "取り消せる座席がありません。",
  not_found: "予約が見つかりません。",
}

const row = "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-amber-300 py-2 last:border-b-0"

/** お申し込み内容の確認ページ(メールのリンクから)。次にすること(振込)を最上部に。チケットの再表示と、全部または一部の取り消し */
export default async function ReservationPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>
  searchParams: Promise<{ msg?: string }>
}) {
  const { token } = await params
  const { msg } = await searchParams
  const r = await getReservationView(sha256Hex(token))
  if (!r) notFound()

  const unpaid = r.paymentStatus === "unpaid"
  const paid = r.paymentStatus === "paid"
  const msLeft = r.paymentDueAt ? r.paymentDueAt.getTime() - Date.now() : null
  const daysLeft = msLeft === null ? null : Math.ceil(msLeft / 86400000)
  const urgent = unpaid && (r.overdue || (msLeft !== null && msLeft < 86400000))
  const example = transferNameExample(r.applicantName, r.code)
  const cancelRows = r.groups.flatMap((g) =>
    g.tickets.map((t) => ({ id: t.id, performanceTitle: g.title, label: seatLabel(t), status: t.status, disabled: t.status !== "valid" || !!t.checkedInAt || g.cancelClosed })),
  )

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div>
        <p className="text-sm text-muted-foreground">{r.eventName}</p>
        <h1 className="text-balance text-2xl font-bold leading-snug">
          {unpaid ? "お申し込みを受け付けました" : paid ? "ご入金を確認しました" : "ご予約が完了しました"}
        </h1>
        <p className="text-base text-foreground">{r.groups.length === 1 ? r.groups[0].title : `${r.groups.length} 公演`} / 合計 {r.validCount} 席(有効)</p>
      </div>
      {msg && <p className="rounded-lg border border-border bg-muted p-3 text-base text-foreground" role="status">{MSG[msg] ?? msg}</p>}

      {unpaid && (
        <section className={`rounded-xl border-2 p-4 ${urgent ? "border-red-700 bg-red-50 text-red-950" : "border-amber-700 bg-amber-50 text-amber-950"}`} data-testid="payment" aria-label="次にすること">
          <p className="flex items-start gap-2 text-lg font-bold" data-testid="application-received">
            <TriangleAlert className="mt-1 size-5 shrink-0" aria-hidden="true" />
            <span>まだ、チケットは発行されていません。<span className="block text-base font-normal">{NOT_ISSUED_NOTE.replace("この時点では、まだ発行されていません。", "")}</span></span>
          </p>
          <p className="mt-3 text-base font-bold">次にすること: 期限までに、お振込みください</p>
          <div className="mt-2">
            <div className={row}>
              <span className="text-sm">金額(申込全体で、1 回のお振込み)</span>
              <span className="text-3xl font-bold">{fmtYen(r.totalYen)}</span>
            </div>
            <div className={row}>
              <span className="text-sm">お振込みの期限</span>
              <span className="text-right text-xl font-bold">
                {fmtDateTime(r.paymentDueAt)} まで
                {daysLeft !== null && !r.overdue && <span className="block text-sm font-normal">(あと {daysLeft} 日。日本時間)</span>}
              </span>
            </div>
            {r.overdue && <p className="py-2 text-base font-bold text-red-800">入金の期限を過ぎています。まだ、お振込みがお済みでないときは、事務局へ、ご連絡ください。</p>}
            {r.bank ? (
              <>
                <div className={row}><span className="text-sm">銀行名</span><span className="text-lg font-bold">{r.bank.bankName}</span></div>
                <div className={row}><span className="text-sm">支店名</span><span className="text-lg font-bold">{r.bank.branchName}</span></div>
                <div className={row}><span className="text-sm">口座の種類</span><span className="text-lg font-bold">{ACCOUNT_TYPE_LABEL[r.bank.accountType]}</span></div>
                <div className={row}>
                  <span className="text-sm">口座番号</span>
                  <span className="flex items-center gap-2"><span className="font-mono text-xl font-bold tracking-wider" data-testid="bank-number">{r.bank.accountNumber}</span><CopyButton value={r.bank.accountNumber} label="口座番号" /></span>
                </div>
                <div className={row}>
                  <span className="text-sm">口座名義</span>
                  <span className="flex items-center gap-2"><span className="text-lg font-bold" data-testid="bank-holder">{r.bank.accountHolder}</span><CopyButton value={r.bank.accountHolder} label="口座名義" /></span>
                </div>
              </>
            ) : !r.paymentGuide ? (
              <div className={row}><span className="text-sm">振込先</span><span className="text-base">主催者からの案内をご確認ください。</span></div>
            ) : null}
            {r.paymentGuide && (
              <div className="border-b border-amber-300 py-2">
                <p className="text-sm">{r.bank ? "補足" : "振込先"}</p>
                <p className="whitespace-pre-wrap text-base [overflow-wrap:anywhere]">{r.paymentGuide}</p>
              </div>
            )}
            <div className="py-2">
              <p className="text-sm">振込名義(ご登録のお名前の最後に、予約番号を付けてください)</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-lg font-bold [overflow-wrap:anywhere]" data-testid="transfer-name">{example}</span>
                <CopyButton value={example} label="振込名義" />
              </div>
              <p className="mt-1 text-sm">{TRANSFER_NOTE_SHORT}</p>
              <p className="mt-2 rounded-lg bg-white/70 p-3 text-base leading-relaxed" data-testid="transfer-fallback">{TRANSFER_FALLBACK_NOTE}</p>
            </div>
          </div>
        </section>
      )}
      {paid && (
        <p className="flex items-start gap-2 rounded-xl border-2 border-emerald-600 bg-emerald-50 p-4 text-lg font-bold text-emerald-950" data-testid="payment">
          <CircleCheck className="mt-1 size-5 shrink-0" aria-hidden="true" />
          <span>ご入金を確認しました。チケットを、お使いいただけます。<span className="block text-base font-normal">メールでも、お送りしています。ありがとうございます。</span></span>
        </p>
      )}
      {r.paymentStatus === "not_required" && (
        <p className="flex items-start gap-2 rounded-xl border-2 border-emerald-600 bg-emerald-50 p-4 text-lg font-bold text-emerald-950" data-testid="payment">
          <CircleCheck className="mt-1 size-5 shrink-0" aria-hidden="true" />
          <span>この申込は無料です。お支払いは不要です。</span>
        </p>
      )}

      <section className="rounded-xl border-2 border-foreground bg-white p-4">
        <p className="text-sm text-muted-foreground">予約番号(QR を表示できないときは、受付で伝えてください)</p>
        <p className="font-mono text-4xl font-bold tracking-widest" data-testid="reservation-code">{r.code}</p>
        <p className="mt-2 text-base">お名前: <span className="font-bold" data-testid="applicant-name">{r.applicantName}</span></p>
        <p className="text-base">ご利用区分: <span className="font-bold" data-testid="phase-name">{r.phaseName}</span>({ALL_RESERVED_TEXT})</p>
        <p className="mt-1 text-sm">
          お支払い: <span className={`rounded-full px-2 py-0.5 font-bold ${unpaid ? (r.overdue ? "bg-red-100 text-red-900" : "bg-amber-100 text-amber-950") : "bg-emerald-100 text-emerald-950"}`}>{PAYMENT_STATUS_LABEL[r.paymentStatus]}</span>
        </p>
        {unpaid && (
          <p className="mt-2 text-base"><span className="text-sm text-muted-foreground">単価 {fmtYen(r.unitPriceYen)} x 全公演 {r.validCount} 枚。</span></p>
        )}
      </section>

      {unpaid && (
        <section>
          <h2 className="mb-1 text-lg font-bold">このあとの流れ</h2>
          <ol className="space-y-2 text-base">
            {["期限までに、お振込みください。", "事務局が、入金を確認します(数日かかることがあります)。", "チケットが、メールで届きます。"].map((t, i) => (
              <li key={t} className="flex items-start gap-3"><span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-foreground text-sm font-bold text-white">{i + 1}</span><span>{t}</span></li>
            ))}
          </ol>
        </section>
      )}

      {unpaid && (
        <PaymentNoticeForm
          token={token}
          orderedOn={r.orderedOn}
          today={r.today}
          saved={r.noticePayerName && r.noticePaidOn ? { payerName: r.noticePayerName, paidOn: r.noticePaidOn, memo: r.noticeMemo, updatedAtText: r.noticeUpdatedAt ? `${fmtDateTime(r.noticeUpdatedAt)} に送信` : "受付済み" } : null}
        />
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-bold">ご予約の座席</h2>
        {r.groups.map((g) => (
          <div key={g.performanceId} className="space-y-2" data-testid={`group-${g.performanceId}`}>
            <h3 className="text-base font-bold">{g.title}<span className="ml-2 text-sm font-normal text-muted-foreground">{fmtShortDate(g.startsAt)} 開演 {fmtDateTime(g.startsAt)}</span></h3>
            <ul className="space-y-2">
              {g.tickets.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-white p-3">
                  <div className="flex-1">
                    <p className="text-lg font-bold">{seatLabel(t)}</p>
                    <p className="text-sm text-foreground">{t.status === "cancelled" ? "取り消し済み" : t.checkedInAt ? "入場済み" : unpaid ? "確保中" : "発行済み"}</p>
                  </div>
                  {t.status === "valid" && !unpaid && (
                    <Link href={`/ticket/t/${t.token}`} className="flex h-12 w-full items-center justify-center rounded-lg bg-foreground px-4 text-base font-bold text-white sm:w-auto">チケットを開く</Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <details className="rounded-xl border bg-white p-4">
        <summary className="flex min-h-11 cursor-pointer items-center text-base font-bold">お支払い、チケットの受け渡しについて</summary>
        <div className="space-y-2 pt-2 text-base leading-relaxed">
          {unpaid && <p>{FEE_NOTE}入金期限までに入金を確認できない場合は、お申し込み(申込全体)を取り消します。</p>}
          <p data-testid="transfer-policy">{TRANSFER_POLICY_TEXT}</p>
          <p className="text-sm text-muted-foreground">このページのリンクは、他の人に教えないでください(取り消しができます)。</p>
        </div>
      </details>

      <CancelSection token={token} rows={cancelRows} closed={r.groups.every((g) => g.cancelClosed)} />
      <p className="whitespace-pre-wrap text-base text-foreground" data-testid="contact">{contactText(r.contactGuide)}</p>
    </div>
  )
}
