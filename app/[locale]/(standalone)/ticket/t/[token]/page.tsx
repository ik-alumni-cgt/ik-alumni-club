import { notFound } from "next/navigation"
import QRCode from "qrcode"
import { contactText, fmtDateTime, fmtTime, NOT_ISSUED_TICKET_NOTE, seatLabel } from "@/lib/ticket/labels"
import { ticketOrigin } from "@/lib/ticket/mail"
import { getTicketView } from "@/lib/ticket/queries"
import { TicketActions } from "./TicketActions"

/** 座席ごとのチケット。QR とこの画面にメールアドレスは含めない。共有リンクからは、この座席の表示だけができる */
export default async function TicketPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const t = await getTicketView(token)
  if (!t) notFound()

  // 入金の確認前(未発行)は、QR を出さない(チケットは、入金の確認の処理で発行する)
  if (t.paymentStatus === "unpaid" && t.status !== "cancelled") {
    return (
      <div className="mx-auto max-w-sm space-y-4">
        <div className="rounded-xl border bg-white p-5 text-center shadow-sm" data-testid="not-issued">
          <p className="text-sm text-muted-foreground">{t.eventName}</p>
          <h1 className="text-xl font-bold">{t.performanceTitle}</h1>
          <p className="mt-1 text-base text-foreground">開場 {fmtDateTime(t.doorsAt)} / 開演 {fmtDateTime(t.startsAt)}</p>
          <p className="my-3 text-3xl font-bold">{seatLabel(t)}</p>
          <p className="rounded-lg border border-amber-700 bg-amber-50 p-3 text-base text-amber-950" data-testid="unpaid-note">{NOT_ISSUED_TICKET_NOTE}</p>
        </div>
        <p className="whitespace-pre-wrap text-center text-base text-foreground" data-testid="contact">{contactText(t.contactGuide)}</p>
      </div>
    )
  }

  const url = `${ticketOrigin()}/ticket/t/${token}`
  const qr = await QRCode.toDataURL(url, { margin: 2, width: 560, errorCorrectionLevel: "M" })
  const invalid = t.status === "cancelled"
  const used = !!t.checkedInAt

  return (
    <div className="mx-auto max-w-sm space-y-4">
      <div className="rounded-xl border bg-white p-5 text-center shadow-sm">
        <p className="text-sm text-muted-foreground">{t.eventName}</p>
        <h1 className="text-xl font-bold">{t.performanceTitle}</h1>
        <p className="mt-1 text-base text-foreground">開場 {fmtDateTime(t.doorsAt)} / 開演 {fmtDateTime(t.startsAt)}</p>
        <p className="my-3 text-3xl font-bold">{seatLabel(t)}</p>
        {(invalid || used) && (
          <p className={`mb-3 rounded-lg px-3 py-2 text-xl font-bold text-white ${invalid ? "bg-red-800" : "bg-foreground/80"}`} role="status">
            {invalid ? "取り消し済み(入場に使えません)" : `入場済み(${fmtTime(t.checkedInAt)})`}
          </p>
        )}
        <div className="mx-auto w-fit rounded-xl border-2 border-border bg-white p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="入場用 QR コード" width={280} height={280} className={invalid || used ? "opacity-20" : ""} />
        </div>
        <p className="mt-3 text-base font-semibold">{invalid ? "このチケットは入場に使えません" : used ? `入場済み: ${fmtDateTime(t.checkedInAt)}` : "入口で、この画面を見せてください"}</p>
        {!invalid && !used && <p className="text-sm text-foreground">画面の明るさを上げると、読み取りやすくなります。</p>}
      </div>
      <p className="whitespace-pre-wrap text-center text-base text-foreground" data-testid="contact">{contactText(t.contactGuide)}</p>
      <TicketActions url={url} title={`${t.performanceTitle} ${seatLabel(t)}`} keepAwake={!invalid && !used} />
    </div>
  )
}
