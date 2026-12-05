import { NextResponse, type NextRequest } from "next/server"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { ownedPerformance } from "@/lib/ticket/admin"
import { contentDisposition } from "@/lib/ticket/paper-ticket/filename"
import type { PaperScope } from "@/lib/ticket/paper-ticket/load"
import { PAPER_MAX_TICKETS } from "@/lib/ticket/paper-ticket"
import { createPaperPdf } from "@/lib/ticket/paper-ticket/service"

/** 確保席の紙のチケット(PDF)を、サーバーで作る。管理者だけ。表示(inline)とダウンロード(attachment)。一度に 500 席まで */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const text = (status: number, msg: string) => new NextResponse(msg, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } })

export async function POST(req: NextRequest, { params }: { params: Promise<{ eventId: string; performanceId: string }> }) {
  const { org, user } = await requireTicketAdmin()
  const { eventId, performanceId } = await params

  // 別のサイトからの送信を拒否する(Origin が付いていて、このサイトと違うとき)
  const origin = req.headers.get("origin")
  if (origin && origin !== req.nextUrl.origin) return text(403, "このリクエストは受け付けられません")

  const own = await ownedPerformance(db, org.id, performanceId)
  if (!own || own.event.id !== eventId) return text(404, "公演が見つかりません")

  const form = await req.formData()
  const kind = String(form.get("scope") ?? "")
  const labelParam = String(form.get("label") ?? "")
  const scope: PaperScope | null =
    kind === "selected" ? { kind, ticketIds: form.getAll("ticketId").map(String).slice(0, 2000) } : kind === "label" ? { kind, labelId: labelParam === "none" ? null : labelParam } : kind === "all" ? { kind } : null
  if (!scope) return text(400, "範囲を選んでください")
  const disposition = form.get("disposition") === "attachment" ? "attachment" : "inline"

  const res = await createPaperPdf(db, { orgId: org.id, actorUserId: user.id, performanceId, scope, includeCancelled: form.get("includeCancelled") === "1", disposition, templateId: String(form.get("template") ?? "") || undefined })
  if (!res.ok) {
    if (res.reason === "too_many") return text(413, `一度に作れるのは ${PAPER_MAX_TICKETS} 席までです(いまの範囲は ${res.count} 席です)。ラベルや選んだ席で、範囲を小さくしてください`)
    if (res.reason === "empty") return text(404, "PDF にできる確保席がありません(有効な確保席がない、または、範囲に席がありません)")
    return text(404, "見つかりません")
  }
  // 背景つきの PDF は大きくなるため、分けて送る(サーバーレスの、まとめて返すときの大きさの上限を避ける)
  const bytes = new Uint8Array(res.bytes)
  const CHUNK = 256 * 1024
  let at = 0
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (at >= bytes.length) return c.close()
      c.enqueue(bytes.subarray(at, (at += CHUNK)))
    },
  })
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition(disposition, res.file),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
