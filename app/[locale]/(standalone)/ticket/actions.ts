"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { db } from "@/db"
import { clientIp } from "@/lib/ticket/request"
import { attemptKey, consumeAttempt, isBlocked, recordAttempt } from "@/lib/ticket/attempts"
import { holdSeats, listMyHolds, releaseHolds } from "@/lib/ticket/holds"
import { enterQueue, leaveQueue, queueStatus } from "@/lib/ticket/queue"
import { deliver } from "@/lib/ticket/deliver"
import { reservationMail, verificationMail } from "@/lib/ticket/mail"
import { entryGate, findOpenLinkType, findPassphraseOwners, getTypeEntry, typePeriodInfo } from "@/lib/ticket/entry"
import { cancelTickets, checkInTicket, confirmOrder } from "@/lib/ticket/reservations"
import { getGateViewer, listGatePerformances } from "@/lib/ticket/gate-auth"
import { ensureSessionId, readEntry, readSessionId, setEntryCookie } from "@/lib/ticket/session"
import { findAdminTicketsByNumber, findTicketsByReservationCode, getSeatStatuses, getTicketView } from "@/lib/ticket/queries"
import { isEmailVerified, issueEmailVerification, verifyEmailCode } from "@/lib/ticket/verification"
import { ownedTickets, verifiedEmail } from "@/lib/ticket/limits"
import { cleanApplicantName, REASON_TEXT, seatLabel } from "@/lib/ticket/labels"
import { submitPaymentNotice } from "@/lib/ticket/inquiry"
import { sha256Hex } from "@/lib/ticket/tokens"
import { revalidatePath } from "next/cache"
import { ticketEvents, ticketPerformances, ticketPhaseTypes, ticketSeats } from "@/db/schemas/ticket";
import { bankFromRow } from "@/lib/ticket/payment-info"
import { asc, eq, inArray, sql } from "drizzle-orm"

// --- 入口(パスワード、または公開リンク) ---

export type EntryState = { error: "empty" | "wrong" | "blocked" | "closed"; message?: string } | null

/** 入室の Cookie を発行し、待合室へ入って、次の画面(空いていれば公演の選択、混んでいれば待合室)へ進む */
async function admit(sid: string, entry: { eventId: string; typeId: string }): Promise<never> {
  // 同じイベント、同じ受付種別へ入り直したときは、選んでいた区分を引き継ぐ(入り直すたびに区分が消え、席を確保している間は、区分を選び直せなくなるため)
  const prev = await readEntry()
  await setEntryCookie(entry.eventId, entry.typeId, prev && prev.eventId === entry.eventId && prev.typeId === entry.typeId ? prev.categoryId : null)
  const key = attemptKey(clientIp(await headers()), sid)
  let admitted = false
  // 回数の確認と記録は 1 回の問い合わせ、入室も 1 回の問い合わせ(本番の関数と DB の間は往復が遅いため、問い合わせの数を減らす)
  if (!(await consumeAttempt("queue_join", key, 30, 600))) {
    await enterQueue(db, { eventId: entry.eventId, sessionId: sid })
    // 空いていれば、待合室を通さず、その場で次の画面へ進める
    admitted = (await queueStatus(db, { eventId: entry.eventId, sessionId: sid })).state === "admitted"
  }
  redirect(admitted ? "/ticket/select" : "/ticket/wait")
}

/**
 * パスワードの入口。パスワードで、開いているイベントの受付種別が 1 つ決まる(種別は画面で選ばせない)。
 * - 失敗の制限は、IP 単位(Cookie を捨てても回避できない)。上限に達したら、照合せずに blocked を返す。
 * - 照合は、対象のすべての種別に対して行い、早期終了しない。間違い方から、どの種別があるかを推測できる情報は出さない。
 * - 一致しても、その種別の受付期間内でなければ入れない(期間外のメッセージだけを返し、入室の Cookie は発行しない)。
 * パスワードは、URL に含めない。
 */
export async function enterAction(_prev: EntryState, formData: FormData): Promise<EntryState> {
  const passphrase = String(formData.get("passphrase") ?? "")
  if (!passphrase.trim()) return { error: "empty" }
  const sid = await ensureSessionId()
  const key = attemptKey(clientIp(await headers()), null)
  if (await isBlocked("passphrase", key)) return { error: "blocked" }

  const owners = await findPassphraseOwners(db, passphrase, "open")
  if (owners.length === 0) {
    await recordAttempt("passphrase", key, false)
    return { error: "wrong" }
  }
  const info = await typePeriodInfo(db, owners[0])
  if (!info) {
    await recordAttempt("passphrase", key, false)
    return { error: "wrong" }
  }
  if (!info.inPeriod) return { error: "closed", message: info.closedMessage }
  return admit(sid, owners[0])
}

/** 公開リンク(合言葉なしの種別)から入る。受付期間内だけ入れる */
export async function enterOpenAction(formData: FormData) {
  const key = String(formData.get("linkKey") ?? "")
  const target = await findOpenLinkType(db, key)
  if (!target) redirect("/ticket")
  const info = await typePeriodInfo(db, target)
  if (!info?.inPeriod) redirect(`/ticket/open/${encodeURIComponent(key)}`)
  const sid = await ensureSessionId()
  return admit(sid, target)
}

export async function queueStatusAction() {
  const sid = await readSessionId()
  const entry = await readEntry()
  if (!sid || !entry) return { state: "none" as const }
  const s = await queueStatus(db, { eventId: entry.eventId, sessionId: sid })
  if (s.state === "admitted") return { state: "admitted" as const }
  return s
}

/** 待合室に入り直す(待合室の有効期限が切れたとき) */
export async function rejoinAction() {
  const sid = await ensureSessionId()
  const entry = await readEntry()
  if (!entry) redirect("/ticket")
  return admit(sid, entry)
}

type Ctx = { sid: string; eventId: string; typeId: string; categoryId: string | null }
type CtxFail = "no_session" | "phase_ended"
/**
 * 入室後の操作の前の確認。入室の Cookie、待合室の入室許可(期限切れを含む)、種別の受付期間内かを、毎回サーバー側で確かめる
 * (入室してから期間が終わった場合は、拒否する)。
 */
async function context(): Promise<{ ok: true; ctx: Ctx } | { ok: false; reason: CtxFail }> {
  const sid = await readSessionId()
  const entry = await readEntry()
  if (!sid || !entry) return { ok: false, reason: "no_session" }
  const g = await entryGate(db, { ...entry, sessionId: sid })
  if (!g.admitted) return { ok: false, reason: "no_session" }
  if (!g.inPeriod) return { ok: false, reason: "phase_ended" }
  return { ok: true, ctx: { sid, eventId: entry.eventId, typeId: entry.typeId, categoryId: entry.categoryId } }
}

/** 座席の状態の定期更新。使っている人の入室許可の期限を延ばし、全公演の自分の仮押さえ(期限つき)も返す */
export async function seatStatusAction(performanceId: string) {
  const sid = await readSessionId()
  const entry = await readEntry()
  if (!sid || !entry) return { taken: {} as Record<string, string>, hidden: [] as string[], holds: [] as { performanceId: string; seatId: string; expiresAt: string }[], admitted: false, verified: false }
  const [queue, { statuses, hidden }, holds, verified] = await Promise.all([
    queueStatus(db, { eventId: entry.eventId, sessionId: sid }),
    getSeatStatuses(performanceId, sid),
    listMyHolds(db, { eventId: entry.eventId, sessionId: sid }),
    isEmailVerified(db, { eventId: entry.eventId, sessionId: sid }),
  ])
  // 空き(a)が大半なので、空きでない席だけを返す(通信量を減らす。空きの席は、画面側で補う)
  const taken: Record<string, string> = {}
  for (const [id, code] of Object.entries(statuses)) if (code !== "a") taken[id] = code
  return { taken, hidden, holds, admitted: queue.state === "admitted", verified }
}

export async function holdAction(performanceId: string, seatIds: string[]) {
  const c = await context()
  if (!c.ok) return { ok: false as const, reason: c.reason }
  const res = await holdSeats(db, { performanceId, typeId: c.ctx.typeId, categoryId: c.ctx.categoryId, sessionId: c.ctx.sid, seatIds })
  return res.ok ? { ok: true as const, expiresAt: res.expiresAt.toISOString(), releasedOthers: res.releasedOthers } : { ok: false as const, reason: res.reason, detail: res.detail }
}

export async function releaseAction(performanceId: string, seatIds?: string[]) {
  const sid = await readSessionId()
  if (!sid) return 0
  return releaseHolds(db, { performanceId, sessionId: sid, seatIds })
}

/** 認証コードを送る(イベント単位。1 回の認証で、選んだ全公演を申し込める) */
export async function issueCodeAction(email: string) {
  const c = await context()
  if (!c.ok) return { ok: false as const, reason: c.reason }
  const res = await issueEmailVerification(db, { eventId: c.ctx.eventId, sessionId: c.ctx.sid, email })
  if (!res.ok) return { ok: false as const, reason: res.reason }
  const [perf] = await db.select({ id: ticketPerformances.id }).from(ticketPerformances).where(eq(ticketPerformances.eventId, c.ctx.eventId)).limit(1)
  if (perf) await deliver(db, { performanceId: perf.id, kind: "verification", to: res.email, mail: verificationMail(res.code) })
  // デモ表示のときは、メールは送られず、デモ用の受信メール画面に表示される(認証コードを画面には返さない)
  return { ok: true as const }
}

/**
 * メールアドレスの確認(コードの入力)。席を選ぶ前でも確認でき、確認すると、すでに持っているチケットが数えられて画面に出る。
 * 確定のとき、確認済みなら、コードの再入力は要らない。
 */
export async function verifyCodeAction(code: string) {
  const c = await context()
  if (!c.ok) return { ok: false as const, reason: c.reason }
  const key = attemptKey(clientIp(await headers()), c.ctx.sid)
  if (await isBlocked("verify_code", key, 30, 600)) return { ok: false as const, reason: "code_locked" as const }
  const r = await verifyEmailCode(db, { eventId: c.ctx.eventId, sessionId: c.ctx.sid, code })
  if (!r.ok) {
    if (r.reason === "invalid_code") await recordAttempt("verify_code", key, false)
    return { ok: false as const, reason: r.reason }
  }
  const owned = await ownedTickets(db, { eventId: c.ctx.eventId, typeId: c.ctx.typeId, email: r.email })
  return { ok: true as const, email: r.email, owned }
}

/** 確認済みのメールアドレスの、すでに持っているチケット(公演ごとの枚数) */
export async function ownedAction() {
  const c = await context()
  if (!c.ok) return { ok: false as const, reason: c.reason }
  const email = await verifiedEmail(db, { eventId: c.ctx.eventId, sessionId: c.ctx.sid })
  return { ok: true as const, email, owned: email ? await ownedTickets(db, { eventId: c.ctx.eventId, typeId: c.ctx.typeId, email }) : [] }
}

/** 区分の選択(自己申告)。席を確保している間は変更できない(確保を解除してから変える) */
export async function setCategoryAction(formData: FormData) {
  const sid = await readSessionId()
  const entry = await readEntry()
  if (!sid || !entry) redirect("/ticket")
  const categoryId = String(formData.get("categoryId") ?? "")
  const view = await getTypeEntry(db, { eventId: entry.eventId, typeId: entry.typeId, sessionId: sid })
  if (!view || !view.inPeriod) redirect("/ticket?e=expired")
  if (!view.categories.some((x) => x.id === categoryId)) redirect("/ticket/category?e=none")
  if (categoryId !== entry.categoryId && (await listMyHolds(db, { eventId: entry.eventId, sessionId: sid })).length > 0) redirect("/ticket/category?e=holding")
  await setEntryCookie(entry.eventId, entry.typeId, categoryId)
  redirect("/ticket/select")
}

/** 申込の確定。選んだ全公演を、1 つの予約番号で確定し、予約完了メールを 1 通送る */
export async function confirmAction(email: string, code: string, items: { performanceId: string; seatIds: string[] }[], agreed: boolean, applicantName: string) {
  const c = await context()
  if (!c.ok) return { ok: false as const, reason: c.reason }
  const cleanItems = (Array.isArray(items) ? items : []).map((i) => ({ performanceId: String(i.performanceId), seatIds: (i.seatIds ?? []).map(String) }))
  const res = await confirmOrder(db, {
    eventId: c.ctx.eventId,
    typeId: c.ctx.typeId,
    categoryId: c.ctx.categoryId,
    sessionId: c.ctx.sid,
    email,
    code,
    items: cleanItems,
    agreed: agreed === true,
    applicantName: String(applicantName ?? ""),
  })
  if (!res.ok) return { ok: false as const, reason: res.reason, detail: res.detail }

  // メールの材料の取得は、互いに依存しないため、同時に行う(往復を減らす)
  const perfIds = res.items.map((i) => i.performanceId)
  const allSeatIds = res.items.flatMap((i) => i.tickets.map((t) => t.seatId))
  const [[ev], [type], perfs, seats] = await Promise.all([
    db.select({ name: ticketEvents.name, paymentGuide: ticketEvents.paymentGuide, bankName: ticketEvents.bankName, bankBranch: ticketEvents.bankBranch, bankAccountType: ticketEvents.bankAccountType, bankAccountNumber: ticketEvents.bankAccountNumber, bankAccountHolder: ticketEvents.bankAccountHolder, contactGuide: ticketEvents.contactGuide }).from(ticketEvents).where(eq(ticketEvents.id, c.ctx.eventId)),
    db.select({ name: ticketPhaseTypes.name, category: sql<string | null>`(SELECT c.name FROM ticket_phase_categories c WHERE c.id = ${c.ctx.categoryId})` }).from(ticketPhaseTypes).where(eq(ticketPhaseTypes.id, c.ctx.typeId)),
    db
      .select({ id: ticketPerformances.id, title: ticketPerformances.title, doorsAt: ticketPerformances.doorsAt, startsAt: ticketPerformances.startsAt })
      .from(ticketPerformances)
      .where(inArray(ticketPerformances.id, perfIds))
      .orderBy(asc(ticketPerformances.sortOrder), asc(ticketPerformances.startsAt)),
    db
      .select({ id: ticketSeats.id, section: ticketSeats.section, rowNo: ticketSeats.rowNo, seatNo: ticketSeats.seatNo })
      .from(ticketSeats)
      .where(inArray(ticketSeats.id, allSeatIds)),
  ])
  const seatById = new Map(seats.map((s) => [s.id, s]))
  await deliver(db, {
    performanceId: perfs[0]?.id ?? perfIds[0],
    orderId: res.orderId,
    kind: "confirmation",
    to: email.trim().toLowerCase(),
    mail: reservationMail({
      eventName: ev?.name ?? "",
      performances: perfs.map((p) => ({
        title: p.title,
        doorsAt: p.doorsAt,
        startsAt: p.startsAt,
        seatLabels: (res.items.find((i) => i.performanceId === p.id)?.tickets ?? [])
          .map((t) => seatById.get(t.seatId)!)
          .sort((a, b) => a.rowNo - b.rowNo || a.seatNo - b.seatNo)
          .map(seatLabel),
      })),
      reservationCode: res.reservationCode,
      manageToken: res.manageToken,
      phaseName: `${type?.name ?? ""}${type?.category ? ` ${type.category}` : ""}`,
      applicantName: cleanApplicantName(String(applicantName ?? "")) ?? "",
      unitPriceYen: res.unitPriceYen,
      paymentDueAt: res.paymentDueAt,
      paymentGuide: ev?.paymentGuide ?? null,
      bank: ev ? bankFromRow(ev) : null,
      contactGuide: ev?.contactGuide ?? null,
    }),
  })
  await leaveQueue(db, { eventId: c.ctx.eventId, sessionId: c.ctx.sid })
  return { ok: true as const, manageToken: res.manageToken }
}

export async function cancelAction(formData: FormData) {
  const manageToken = String(formData.get("manageToken") ?? "")
  const ticketIds = formData.getAll("ticketId").map(String)
  const back = `/ticket/r/${manageToken}`
  if (ticketIds.length === 0) redirect(`${back}?msg=none`)
  const res = await cancelTickets(db, { manageToken, ticketIds })
  redirect(`${back}?msg=${res.ok ? "cancelled" : res.reason}`)
}

// --- お振込みのご連絡(予約管理ページ。未入金のときだけ) ---

export type NoticeState = { ok: true; updated: boolean; nonce: number } | { ok: false; error: string } | null

/**
 * お振込みのご連絡。振込人名(カタカナ)、振込日、メモ(任意)を、申込につき最新の 1 件として保存する(再送信で上書き)。
 * 申込は、管理リンクのトークンで特定する。入金済みのあとは受け付けない。連続の送信は、IP と申込ごとに制限する(10 分に 10 回)。
 * 振込人名やメモは、ログに出さない。
 */
export async function paymentNoticeAction(_prev: NoticeState, formData: FormData): Promise<NoticeState> {
  const token = String(formData.get("manageToken") ?? "")
  if (!token || token.length > 200) return { ok: false, error: REASON_TEXT.not_found }
  const hash = sha256Hex(token)
  const key = attemptKey(clientIp(await headers()), hash.slice(0, 16))
  if (await consumeAttempt("payment_notice", key, 10, 600)) return { ok: false, error: "送信が続いたため、いったん、お休みします。約 10 分後に、もう一度お試しください。" }
  const res = await submitPaymentNotice(db, {
    manageTokenHash: hash,
    payerName: String(formData.get("payerName") ?? ""),
    paidOn: String(formData.get("paidOn") ?? ""),
    memo: String(formData.get("memo") ?? ""),
  })
  if (!res.ok) return { ok: false, error: res.reason === "invalid_name" ? "振込人名を、カタカナで入力してください(姓と名の間は、スペースを入れてください)" : (REASON_TEXT[res.reason] ?? REASON_TEXT.not_found) }
  revalidatePath(`/ticket/r/${token}`)
  return { ok: true, updated: res.updated, nonce: Date.now() }
}

// --- 受付(受付スタッフまたは団体の管理者だけ。入場の記録) ---

export type GateState =
  | { kind: "idle" }
  | { kind: "result"; ok: boolean; /** ok = 入場を記録、warn = 入場済み(再読み取り。入場はさせない)、ng = 入場できない */ level: "ok" | "warn" | "ng"; message: string; seat?: string; phase?: string; checkedInAt?: string; nonce: number }
  | { kind: "choose"; performanceId: string; tickets: { token: string; label: string; status: string; checkedIn: boolean; checkedInAt: string | null; phaseName: string }[] }

function tokenFrom(input: string) {
  const m = input.trim().match(/\/ticket\/t\/([A-Za-z0-9_-]+)/)
  return m ? m[1] : input.trim()
}

const reasonText: Record<string, string> = {
  not_found: "チケットが見つかりません。入力を、ご確認ください",
  cancelled: "取り消し済みのチケットです。入場できません",
  already_checked_in: "すでに入場済みです",
  wrong_performance: "別の公演のチケットです",
  unpaid: "入金が確認できていません。予約番号と入金の状況を、ご確認ください",
}

/** 認証と、受付できる公演かどうかの確認。受付の画面だけに頼らず、操作のたびにサーバー側で確かめる */
async function gateContext(performanceId: string) {
  const viewer = await getGateViewer()
  if (!viewer) return null
  const allowed = await listGatePerformances(viewer)
  return allowed.some((p) => p.id === performanceId) ? viewer : null
}

const DENIED: GateState = { kind: "result", ok: false, level: "ng", message: "この公演の受付を行う権限がありません。ログインし直してください", nonce: 0 }

export async function gateAction(_prev: GateState, formData: FormData): Promise<GateState> {
  const performanceId = String(formData.get("performanceId") ?? "")
  const viewer = await gateContext(performanceId)
  if (!viewer) return DENIED
  const input = String(formData.get("input") ?? "").trim()
  if (!input) return { kind: "idle" }

  // 予約番号(数字 8 桁)ならチケット一覧を出し、それ以外は QR の内容(URL またはトークン)として入場を記録する
  if (/^[0-9]{8}$/.test(input)) {
    const key = attemptKey(clientIp(await headers()), viewer.userId)
    if (await isBlocked("reservation_code", key, 30, 600)) {
      return { kind: "result", ok: false, level: "ng", message: "予約番号の入力が続けて失敗しています。しばらくしてからお試しください", nonce: Date.now() }
    }
    // 画面からの申込の予約番号と、紙のチケット(確保席)の予約番号の、両方を探す
    const rows = [...(await findTicketsByReservationCode(input, performanceId)), ...(await findAdminTicketsByNumber(input, performanceId))]
    await recordAttempt("reservation_code", key, rows.length > 0)
    if (rows.length === 0) return { kind: "result", ok: false, level: "ng", message: "予約番号が見つかりません。入力を、ご確認ください", nonce: Date.now() }
    return {
      kind: "choose",
      performanceId,
      tickets: rows.map((r) => ({ token: r.token, label: seatLabel(r), status: r.status === "valid" && r.paymentStatus === "unpaid" ? "unissued" : r.status, checkedIn: !!r.checkedInAt, checkedInAt: r.checkedInAt?.toISOString() ?? null, phaseName: r.phaseName })),
    }
  }
  return checkIn(performanceId, tokenFrom(input), viewer.userId)
}

export async function gateCheckInAction(_prev: GateState, formData: FormData): Promise<GateState> {
  const performanceId = String(formData.get("performanceId") ?? "")
  const viewer = await gateContext(performanceId)
  if (!viewer) return DENIED
  return checkIn(performanceId, String(formData.get("token") ?? ""), viewer.userId)
}

async function checkIn(performanceId: string, token: string, staffUserId: string): Promise<GateState> {
  const res = await checkInTicket(db, { token, performanceId, staffUserId })
  // 現場で、種別と実際の人が合っているかを確かめられるよう、受付種別の名前を添える(氏名とメールアドレスは出さない)
  const t = await getTicketView(token)
  const seat = t ? seatLabel(t) : undefined
  const phase = t ? (t.phaseName ? t.phaseName : "確保席") : undefined
  const nonce = Date.now()
  if (res.ok) return { kind: "result", ok: true, level: "ok", message: "入場しました", seat, phase, nonce }
  if (res.reason === "already_checked_in") {
    const at = (res.detail as { checkedInAt?: string } | undefined)?.checkedInAt || t?.checkedInAt?.toISOString()
    return { kind: "result", ok: false, level: "warn", message: reasonText.already_checked_in, seat, phase, checkedInAt: at, nonce }
  }
  return { kind: "result", ok: false, level: "ng", message: reasonText[res.reason] ?? res.reason, seat, phase, nonce }
}
