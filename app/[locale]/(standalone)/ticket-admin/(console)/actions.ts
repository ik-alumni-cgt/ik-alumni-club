"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { ticketEvents, ticketOrders } from "@/db/schemas/ticket";
import { requireTicketAdmin } from "@/lib/ticket/auth"
import * as admin from "@/lib/ticket/admin"
import { BULK_MAX_ROWS, reviewBulk, runBulk, type BulkFailure, type BulkReview } from "@/lib/ticket/bulk-seats"
import * as seatLabels from "@/lib/ticket/seat-labels"
import { CONTACT_GUIDE_MAX, ORDER_NOTE_MAX, PAYMENT_GUIDE_MAX, SEAT_NOTE_MAX, parseLimit, parseLocalInput } from "@/lib/ticket/labels"

const BASE = "/ticket-admin"
// 操作のあとに戻る画面(タブ)。イベントは、概要、/types、/staff、/close。公演は、概要、/phases、/seats、/reservations、/mail
const evUrl = (eventId: string, tab = "") => `${BASE}/${eventId}${tab}`
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim()

/** 管理者の団体と ID を取り出す。以降の処理は、必ずこの団体(org.id)で絞る */
async function who() {
  const v = await requireTicketAdmin()
  return { orgId: v.org.id, userId: v.user.id }
}

function back(url: string, msg: string): never {
  const sep = url.includes("?") ? "&" : "?"
  // 同じ画面へ戻るとき、毎回違う URL にして、画面の内容を確実に取り直す(同じ URL だと、操作の結果が表示に反映されないことがある)
  redirect(`${url}${sep}msg=${encodeURIComponent(msg)}&t=${Date.now()}`)
}

export async function createEventAction(formData: FormData) {
  const { orgId, userId } = await who()
  const name = str(formData, "name")
  if (!name) back(BASE, "イベント名を入力してください")
  const id = await admin.createEvent(db, orgId, name, userId)
  redirect(`${BASE}/${id}?msg=${encodeURIComponent("イベントを作成しました。公演を追加してください")}`)
}

export async function updateEventAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const status = str(formData, "status") === "open" ? "open" : "draft"
  const res = await admin.updateEvent(db, orgId, eventId, { name: str(formData, "name"), status }, userId)
  back(evUrl(eventId), res.ok ? "保存しました" : "保存できませんでした")
}

export async function createPerformanceAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const title = str(formData, "title")
  if (!title) back(evUrl(eventId), "公演名を入力してください")
  const res = await admin.createPerformance(
    db, orgId, eventId,
    { title, doorsAt: parseLocalInput(formData.get("doorsAt")), startsAt: parseLocalInput(formData.get("startsAt")), endsAt: parseLocalInput(formData.get("endsAt")) },
    userId,
  )
  if (!res.ok) back(evUrl(eventId), "公演を作成できませんでした")
  redirect(`${BASE}/${eventId}/performances/${res.performanceId}/phases?msg=${encodeURIComponent("公演を作成しました。受付の開始日時と上限を設定してください(「公演の設定」で公開にするまで、予約はできません)")}`)
}

// --- 受付種別(先行受付の区分) ---

const TYPE_MSG: Record<string, string> = {
  invalid_name: "名前は 1 から 30 文字で入力してください",
  duplicate: "同じ名前の受付種別がすでにあります",
  too_many: `受付種別は ${admin.MAX_PHASE_TYPES} 個までです`,
  in_use: "すでに予約に使われているため、削除できません。名前を変えるか、公演ごとの開始日時を空欄にして、受付を止めてください",
  last_one: "最後の 1 つは削除できません",
  not_found: "見つかりませんでした",
}

export async function addPhaseTypeAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const res = await admin.addPhaseType(db, orgId, eventId, str(formData, "name"), userId)
  back(evUrl(eventId, "/types"), res.ok ? "受付種別を追加しました。各公演の「受付の設定」で、開始日時を入れると受付できます" : TYPE_MSG[res.reason])
}

export async function renamePhaseTypeAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const res = await admin.renamePhaseType(db, orgId, str(formData, "typeId"), str(formData, "name"), userId)
  back(evUrl(eventId, "/types"), res.ok ? "名前を変更しました" : TYPE_MSG[res.reason])
}

export async function movePhaseTypeAction(formData: FormData) {
  const { orgId } = await who()
  const eventId = str(formData, "eventId")
  await admin.movePhaseType(db, orgId, str(formData, "typeId"), str(formData, "direction") === "up" ? "up" : "down")
  back(evUrl(eventId, "/types"), "並べ替えました")
}

export async function deletePhaseTypeAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const res = await admin.deletePhaseType(db, orgId, str(formData, "typeId"), userId)
  back(evUrl(eventId, "/types"), res.ok ? "受付種別を削除しました" : TYPE_MSG[res.reason])
}

export async function setPassphraseAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const clear = formData.get("clear") === "1"
  const value = str(formData, "passphrase")
  if (!clear && !value) back(evUrl(eventId, "/types"), "合言葉を入力してください(なしにする場合は「なしにする」を押してください)")
  const res = await admin.setPassphrase(db, orgId, str(formData, "typeId"), clear ? null : value, userId)
  back(
    evUrl(eventId, "/types"),
    res.ok ? (clear ? "合言葉をなしにしました(公開リンクから入れる種別になります)" : "合言葉を設定しました") : res.reason === "duplicate" ? "同じ合言葉が、他の受付種別(他のイベントを含む)で使われています。別の合言葉にしてください" : "設定できませんでした",
  )
}

const TEXT_MSG: Record<string, string> = {
  too_long: "文章が長すぎます。短くしてください",
  invalid_link_key: "リンクキーは、半角英数字とハイフンで、40 文字以内にしてください",
  duplicate_link_key: "同じリンクキーが、このイベントの他の種別で使われています",
  not_found: "保存できませんでした",
}

// --- 購入の制限と、区分 ---

const LIMIT_MSG = "制限は、1 以上の整数、または空欄(制限なし)で入力してください"
function readLimits(f: FormData) {
  const a = parseLimit(f.get("limitPerPerformance")), b = parseLimit(f.get("limitPerformances")), c = parseLimit(f.get("limitTotal"))
  return a === undefined || b === undefined || c === undefined ? null : { perPerformance: a, performances: b, total: c }
}
const CAT_MSG: Record<string, string> = {
  invalid_name: "区分の名前は 1 から 30 文字で入力してください",
  duplicate: "同じ名前の区分がすでにあります",
  too_many: `区分は 1 つの種別に ${admin.MAX_CATEGORIES} 個までです`,
  invalid_limit: LIMIT_MSG,
  in_use: "すでに申込に使われているため、削除できません。名前や制限を変えてください",
  not_found: "見つかりませんでした",
}

/** 受付種別の購入の制限(区分がない種別で使う。区分がある種別は、区分ごとの制限) */
export async function setTypeLimitsAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const limits = readLimits(formData)
  if (!limits) back(evUrl(eventId, "/types"), LIMIT_MSG)
  const res = await admin.setTypeLimits(db, orgId, str(formData, "typeId"), limits!, userId)
  back(evUrl(eventId, "/types"), res.ok ? "購入の制限を保存しました(すぐ反映されます)" : res.reason === "invalid_limit" ? LIMIT_MSG : "保存できませんでした")
}

export async function addCategoryAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const limits = readLimits(formData)
  if (!limits) back(evUrl(eventId, "/types"), LIMIT_MSG)
  const res = await admin.addCategory(db, orgId, str(formData, "typeId"), { name: str(formData, "name"), limits: limits! }, userId)
  back(evUrl(eventId, "/types"), res.ok ? "区分を追加しました(入室後に、区分の選択が必須になります)" : CAT_MSG[res.reason] ?? "追加できませんでした")
}

export async function updateCategoryAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const limits = readLimits(formData)
  if (!limits) back(evUrl(eventId, "/types"), LIMIT_MSG)
  const res = await admin.updateCategory(db, orgId, str(formData, "categoryId"), { name: str(formData, "name"), limits: limits! }, userId)
  back(evUrl(eventId, "/types"), res.ok ? "区分を保存しました(すぐ反映されます)" : CAT_MSG[res.reason] ?? "保存できませんでした")
}

export async function moveCategoryAction(formData: FormData) {
  const { orgId } = await who()
  const eventId = str(formData, "eventId")
  await admin.moveCategory(db, orgId, str(formData, "categoryId"), str(formData, "direction") === "up" ? "up" : "down")
  back(evUrl(eventId, "/types"), "並べ替えました")
}

export async function deleteCategoryAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const res = await admin.deleteCategory(db, orgId, str(formData, "categoryId"), userId)
  back(evUrl(eventId, "/types"), res.ok ? "区分を削除しました" : CAT_MSG[res.reason] ?? "削除できませんでした")
}

/** 受付種別の画面の文言(見出し、案内文、期間外のメッセージ)と、公開リンクのキー */
export async function setTypeTextsAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const res = await admin.setTypeTexts(
    db, orgId, str(formData, "typeId"),
    { heading: String(formData.get("heading") ?? ""), guide: String(formData.get("guide") ?? ""), closedMessage: String(formData.get("closedMessage") ?? ""), linkKey: String(formData.get("linkKey") ?? "") },
    userId,
  )
  back(evUrl(eventId, "/types"), res.ok ? "画面の文言を保存しました(すぐ反映されます)" : TEXT_MSG[res.reason] ?? "保存できませんでした")
}

/** 入口(/ticket)の見出しとお知らせ文 */
export async function setEntryTextsAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const res = await admin.setEntryTexts(db, orgId, eventId, { heading: String(formData.get("entryHeading") ?? ""), notice: String(formData.get("entryNotice") ?? "") }, userId)
  back(evUrl(eventId), res.ok ? "入口の表示を保存しました(すぐ反映されます)" : res.reason === "too_long" ? "文章が長すぎます。短くしてください" : "保存できませんでした")
}

/** 待合室の設定(イベント単位) */
export async function setQueueSettingsAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const res = await admin.setQueueSettings(db, orgId, eventId, { queueMaxActive: Number(str(formData, "queueMaxActive")), queueAdmitTtlSeconds: Number(str(formData, "queueAdmitTtlSeconds")) }, userId)
  back(evUrl(eventId), res.ok ? "待合室の設定を保存しました" : res.reason === "invalid" ? "人数と秒数は、1 以上の整数で入力してください" : "保存できませんでした")
}

export async function setPriceAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  // 0 以上の整数だけを受け付ける(空欄、小数、負数、桁区切りは不可。全角数字は半角にする)
  const raw = str(formData, "priceYen").normalize("NFKC")
  if (!/^\d{1,7}$/.test(raw)) back(evUrl(eventId, "/types"), `価格は 0 以上 ${admin.MAX_PRICE_YEN.toLocaleString("ja-JP")} 以下の整数(円)で入力してください(無料は 0)`)
  const res = await admin.setPhaseTypePrice(db, orgId, str(formData, "typeId"), Number(raw), userId)
  back(evUrl(eventId, "/types"), res.ok ? "価格を設定しました(予約済みの人の金額は変わりません)" : res.reason === "invalid_price" ? "価格は 0 以上の整数(円)で入力してください" : "設定できませんでした")
}

export async function setPaymentGuideAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  // 口座の項目(銀行名、支店名、口座の種類、口座番号、口座名義)と、補足(自由な文章)を、まとめて保存する
  const bank = await admin.setBankAccount(
    db, orgId, eventId,
    { bankName: str(formData, "bankName"), branchName: str(formData, "bankBranch"), accountType: str(formData, "bankAccountType"), accountNumber: str(formData, "bankAccountNumber"), accountHolder: str(formData, "bankAccountHolder") },
    userId,
  )
  if (!bank.ok) {
    const m: Record<string, string> = {
      incomplete: "口座の項目は、すべて入力するか、すべて空欄にしてください(銀行名、支店名、口座の種類、口座番号、口座名義)",
      invalid_type: "口座の種類は、普通か当座を選んでください",
      invalid_number: "口座番号は、半角の数字(8 桁以内)で入力してください",
      too_long: "銀行名、支店名、口座名義は、それぞれ 50 文字以内で入力してください",
    }
    back(evUrl(eventId), m[bank.reason] ?? "保存できませんでした")
  }
  const res = await admin.setPaymentGuide(db, orgId, eventId, String(formData.get("paymentGuide") ?? ""), userId)
  back(evUrl(eventId), res.ok ? "振込先を保存しました" : res.reason === "too_long" ? `補足は ${PAYMENT_GUIDE_MAX} 文字以内で入力してください` : "保存できませんでした")
}

export async function setContactGuideAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const res = await admin.setContactGuide(db, orgId, eventId, String(formData.get("contactGuide") ?? ""), userId)
  back(evUrl(eventId), res.ok ? "問い合わせ先の案内文を保存しました" : res.reason === "too_long" ? `問い合わせ先の案内文は ${CONTACT_GUIDE_MAX} 文字以内で入力してください` : "保存できませんでした")
}

export async function createGateStaffAction(_prev: { message?: string } | null, formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const res = await admin.createGateStaff(db, orgId, eventId, { email: str(formData, "email") }, userId)
  if (!res.ok) {
    const text = { invalid_email: "メールアドレスの形式を確認してください", no_account: "このメールアドレスのアカウントがありません。先に IK のサイトで登録してもらってください", already_added: "すでに受付スタッフに登録されています", not_found: "追加できませんでした" }[res.reason]
    return { message: text }
  }
  revalidatePath(evUrl(eventId, "/staff"))
  return { message: `受付スタッフに追加しました(${res.email})` }
}

export async function closeEventAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  if (str(formData, "confirm") !== "終了") back(evUrl(eventId, "/close"), "確認のため「終了」と入力してください")
  const res = await admin.closeEvent(db, orgId, eventId, userId)
  if (!res.ok) {
    back(evUrl(eventId, "/close"), res.reason === "performances_pending" ? "終了していない公演があります" : res.reason === "already_closed" ? "すでに終了しています" : "終了できませんでした")
  }
  back(evUrl(eventId, "/close"), `イベントを終了しました(申込 ${res.deleted.orders} 件、予約 ${res.deleted.reservations} 件、チケット ${res.deleted.tickets} 枚の個人情報を削除し、集計を残しました)`)
}

// --- 公演 ---

function perfUrl(eventId: string, performanceId: string, tab = "") {
  return `${BASE}/${eventId}/performances/${performanceId}${tab}`
}

export async function updatePerformanceAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const performanceId = str(formData, "performanceId")
  const url = perfUrl(eventId, performanceId)
  const hold = Number(str(formData, "holdSeatLimit"))
  if (!Number.isInteger(hold) || hold <= 0) back(url, "席数は、1 以上の整数で入力してください")
  const status = (["draft", "published", "cancelled"] as const).find((s) => s === str(formData, "status")) ?? "draft"
  const res = await admin.updatePerformance(
    db, orgId, performanceId,
    {
      title: str(formData, "title"),
      description: str(formData, "description"),
      doorsAt: parseLocalInput(formData.get("doorsAt")),
      startsAt: parseLocalInput(formData.get("startsAt")),
      endsAt: parseLocalInput(formData.get("endsAt")),
      reservationClosesAt: parseLocalInput(formData.get("reservationClosesAt")),
      cancelClosesAt: parseLocalInput(formData.get("cancelClosesAt")),
      status, holdSeatLimit: hold,
    },
    userId,
  )
  back(url, res.ok ? "公演の設定を保存しました" : "保存できませんでした")
}

export async function updatePhasesAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const performanceId = str(formData, "performanceId")
  const url = perfUrl(eventId, performanceId, "/phases")
  // 画面に出ていた受付種別の設定(phaseId)を、1 件ずつ保存する。団体と公演の一致は、保存の処理で確かめる
  for (const phaseId of formData.getAll("phaseId").map(String)) {
    const per = parseLimit(formData.get(`${phaseId}-perOrder`))
    const total = parseLimit(formData.get(`${phaseId}-total`))
    if (per === undefined || total === undefined) back(url, "枚数の上限は、1 以上の整数、または空欄(制限なし)で入力してください")
    const res = await admin.updatePhase(db, orgId, performanceId, phaseId, { startsAt: parseLocalInput(formData.get(`${phaseId}-startsAt`)), endsAt: parseLocalInput(formData.get(`${phaseId}-endsAt`)), perOrderLimit: per, totalLimit: total }, userId)
    if (!res.ok) back(url, res.reason === "invalid_period" ? "終了日時は、開始日時より後にしてください" : "保存できませんでした")
  }
  back(url, "受付の設定を保存しました")
}

export async function blockSeatsAction(performanceId: string, seatIds: string[], blocked: boolean) {
  const { orgId, userId } = await who()
  const res = await admin.setSeatsBlocked(db, orgId, performanceId, seatIds, blocked, userId)
  return res.ok ? { ok: true as const, changed: res.changed, skipped: res.skipped.length } : { ok: false as const }
}

/** 座席表で選んだ席を、確保席として発券する。labelId は、確保席のラベル(任意。未指定は空)、note は、事務局用のメモ(任意。全席に共通) */
export async function issueAdminTicketsAction(performanceId: string, seatIds: string[], labelId?: string, note?: string) {
  const { orgId, userId } = await who()
  const res = await admin.issueAdminTickets(db, orgId, performanceId, seatIds, userId, labelId || null, { common: typeof note === "string" ? note : null })
  if (!res.ok) return { ok: false as const, message: res.reason === "invalid_note" ? `メモは ${SEAT_NOTE_MAX} 字以内にしてください` : undefined }
  return { ok: true as const, issued: res.tickets.length, skipped: res.skipped.length }
}

/** 確保席のメモを設定する(1 席ずつ、または、選んだ席にまとめて)。空にすると消える。管理者だけ。メモの本文は、監査ログに入れない */
export async function setTicketNoteAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const performanceId = str(formData, "performanceId")
  const url = perfUrl(eventId, performanceId, "/seats")
  const ticketIds = formData.getAll("ticketId").map(String).filter(Boolean)
  const res = await admin.setTicketNotes(db, orgId, performanceId, ticketIds, String(formData.get("note") ?? ""), userId)
  if (!res.ok) back(url, res.reason === "invalid_note" ? `メモは ${SEAT_NOTE_MAX} 字以内にしてください` : res.reason === "nothing_selected" ? "席を選んでください" : "見つかりませんでした")
  back(url, `${res.changed} 席のメモを保存しました`)
}

// --- 確保席のラベル ---

const RES_URL = (eventId: string) => evUrl(eventId, "/reserved")
const LABEL_MSG: Record<string, string> = {
  invalid_name: `ラベルの名前は 1 から ${seatLabels.SEAT_LABEL_NAME_MAX} 文字で入力してください`,
  duplicate: "同じ名前のラベルがすでにあります",
  too_many: `ラベルは ${seatLabels.MAX_SEAT_LABELS} 個までです`,
  in_use: "チケットに使われているラベルは、削除できません。名前を変えて、お使いください",
  not_found: "見つかりませんでした(終了したイベントは、変更できません)",
}

export async function addSeatLabelAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const res = await seatLabels.addSeatLabel(db, orgId, eventId, str(formData, "name"), userId)
  back(RES_URL(eventId), res.ok ? "ラベルを追加しました" : LABEL_MSG[res.reason])
}

export async function renameSeatLabelAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const res = await seatLabels.renameSeatLabel(db, orgId, str(formData, "labelId"), str(formData, "name"), userId)
  back(RES_URL(eventId), res.ok ? "名前を保存しました(発券済みのチケットにも、新しい名前が表示されます)" : LABEL_MSG[res.reason])
}

export async function moveSeatLabelAction(formData: FormData) {
  const { orgId } = await who()
  const eventId = str(formData, "eventId")
  const res = await seatLabels.moveSeatLabel(db, orgId, str(formData, "labelId"), str(formData, "direction") === "up" ? "up" : "down")
  back(RES_URL(eventId), res.ok ? "並び順を変えました" : LABEL_MSG[res.reason])
}

export async function deleteSeatLabelAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const res = await seatLabels.deleteSeatLabel(db, orgId, str(formData, "labelId"), userId)
  back(RES_URL(eventId), res.ok ? "ラベルを削除しました" : LABEL_MSG[res.reason])
}

// --- 確保席の一括登録(確認と実行の 2 段階。結果は、画面に返す) ---

const BULK_MSG: Record<BulkFailure, string> = {
  not_found: "イベントが見つかりません(終了したイベントは、登録できません)",
  no_performance: "公演を選んでください",
  empty: "席の一覧を入力してください",
  too_large: `一覧が大きすぎます(${BULK_MAX_ROWS} 行までです)`,
  label_required: "ラベルを選んでください",
  invalid_label: "ラベルを選び直してください",
  invalid_note: `メモは ${SEAT_NOTE_MAX} 字以内にしてください(行ごとのメモは、読み取りの結果に、理由が出ます)`,
}

export type BulkActionResult =
  | { ok: true; review: BulkReview; results?: { performanceId: string; title: string; done: number; skipped: number }[] }
  | { ok: false; message: string }

/** 画面から来た入力は信用せず、形を確かめる */
function parseBulkInput(raw: unknown) {
  const r = (raw ?? {}) as Record<string, unknown>
  const performanceIds = r.performanceIds === "all" ? ("all" as const) : Array.isArray(r.performanceIds) ? r.performanceIds.filter((x): x is string => typeof x === "string").slice(0, 100) : []
  return {
    eventId: typeof r.eventId === "string" ? r.eventId : "",
    performanceIds,
    text: typeof r.text === "string" ? r.text : "",
    mode: r.mode === "block" ? ("block" as const) : ("hold" as const),
    labelId: typeof r.labelId === "string" && r.labelId ? r.labelId : undefined,
    note: typeof r.note === "string" && r.note.trim() ? r.note.slice(0, 1000) : undefined,
  }
}

/** 確認: 何も作らない。登録できる席の数、できない行と理由、スキップされる席を返す */
export async function reviewBulkAction(raw: unknown): Promise<BulkActionResult> {
  const { orgId } = await who()
  const res = await reviewBulk(db, orgId, parseBulkInput(raw))
  return res.ok ? { ok: true, review: res.review } : { ok: false, message: BULK_MSG[res.reason] }
}

/** 登録: 確認と同じ判定を、サーバーで、もう一度してから実行する */
export async function runBulkAction(raw: unknown): Promise<BulkActionResult> {
  const { orgId, userId } = await who()
  try {
    const res = await runBulk(db, orgId, userId, parseBulkInput(raw))
    return res.ok ? { ok: true, review: res.review, results: res.results } : { ok: false, message: BULK_MSG[res.reason] }
  } catch {
    return { ok: false, message: "登録できませんでした。画面を開き直して、もう一度、確認してください" }
  }
}

export async function adminCancelAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const performanceId = str(formData, "performanceId")
  const q = str(formData, "q")
  const s = str(formData, "s")
  const keep = new URLSearchParams()
  if (q) keep.set("q", q)
  if (s) keep.set("s", s)
  const url = perfUrl(eventId, performanceId, str(formData, "returnTo") === "seats" ? "/seats" : "/reservations") + (keep.size ? `?${keep}` : "")
  const ticketIds = formData.getAll("ticketId").map(String)
  if (ticketIds.length === 0) back(url, "取り消す座席を選んでください")
  const res = await admin.adminCancelTickets(db, orgId, performanceId, ticketIds, userId)
  back(url, res.ok ? `${res.cancelled} 席を取り消しました(予約者へ通知 ${res.notified} 件)` : "取り消せる座席がありません(入場済みは取り消せません)")
}

/** 入金済みにする、または未入金に戻す(申込全体に効く。別のフォームの隠し入力 payment に、操作と申込の ID を「paid:ID」の形で入れる) */
export async function setPaymentStatusAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const performanceId = str(formData, "performanceId")
  const url = perfUrl(eventId, performanceId, "/reservations")
  const q = str(formData, "q")
  const s = str(formData, "s")
  const [op, orderId] = str(formData, "payment").split(":")
  // 操作した申込を、一覧で強調する(hl)。予約番号は、画面の入力ではなく、DB から引く
  let code = ""
  if (orderId) {
    const [o] = await db.select({ code: ticketOrders.reservationCode }).from(ticketOrders).innerJoin(ticketEvents, eq(ticketEvents.id, ticketOrders.eventId)).where(and(eq(ticketOrders.id, orderId), eq(ticketEvents.orgId, orgId)))
    code = o?.code ?? ""
  }
  const params = new URLSearchParams()
  if (q) params.set("q", q)
  if (s) params.set("s", s)
  if (code) params.set("hl", code)
  const returnUrl = params.size ? `${url}?${params}` : url
  if (!orderId || (op !== "paid" && op !== "unpaid")) back(returnUrl, "操作を確認できませんでした")
  const res = await admin.setPaymentStatus(db, orgId, orderId, op === "paid", userId)
  const tag = code ? `${code} を` : ""
  if (res.ok && op === "paid" && res.mail !== "none") {
    back(returnUrl, res.mail === "sent" ? `${tag}入金済みにしました。チケット発行のメールを送りました` : `${tag}入金済みにし、チケットを発行しましたが、発行のメールを送れませんでした(チケットは、お申し込み内容の確認ページで表示できます)`)
  }
  back(returnUrl, res.ok ? (op === "paid" ? `${tag}入金済みにし、チケットを発行しました(申込全体)` : `${tag}未入金に戻しました。チケットの発行を取り消しました(申込全体)`) : res.reason === "not_required" ? "支払い不要の申込は変更できません" : res.reason === "checked_in" ? "入場済みのチケットがあるため、未入金に戻せません" : "申込が見つかりません")
}

/** 申込への問い合わせ対応の操作のあとに戻る URL(予約一覧。操作した申込を強調する)。予約番号は、画面の入力ではなく、団体で絞って DB から引く */
async function inquiryReturn(orgId: string, formData: FormData) {
  const eventId = str(formData, "eventId")
  const performanceId = str(formData, "performanceId")
  const orderId = str(formData, "orderId")
  const url = perfUrl(eventId, performanceId, "/reservations")
  let code = ""
  if (orderId) {
    const [o] = await db.select({ code: ticketOrders.reservationCode }).from(ticketOrders).innerJoin(ticketEvents, eq(ticketEvents.id, ticketOrders.eventId)).where(and(eq(ticketOrders.id, orderId), eq(ticketEvents.orgId, orgId)))
    code = o?.code ?? ""
  }
  const params = new URLSearchParams()
  const q = str(formData, "q")
  const s = str(formData, "s")
  if (q) params.set("q", q)
  if (s) params.set("s", s)
  if (code) params.set("hl", code)
  return { orderId, code, returnUrl: params.size ? `${url}?${params}` : url }
}

/** お客様へのメールの再送(申込受付と振込案内、またはチケット発行)。発行のメールは、入金済みのときだけ */
export async function resendOrderMailAction(formData: FormData) {
  const { orgId, userId } = await who()
  const { orderId, code, returnUrl } = await inquiryReturn(orgId, formData)
  const kind = str(formData, "kind")
  if (!orderId || (kind !== "confirmation" && kind !== "payment_confirmed")) back(returnUrl, "操作を確認できませんでした")
  const res = await admin.resendOrderMail(db, orgId, orderId, kind, userId)
  const tag = code ? `${code} の` : ""
  if (res.ok) {
    if (res.mail === "failed") back(returnUrl, `${tag}メールを送れませんでした。しばらくしてから、もう一度お試しください(メールアドレスが正しいかも、ご確認ください)`)
    back(returnUrl, kind === "confirmation" ? `${tag}申込受付、振込案内のメールを再送しました(予約管理ページのリンクは、新しくなりました。以前のメールのリンクは、使えません)` : `${tag}チケット発行のメールを再送しました`)
  }
  back(returnUrl, res.reason === "not_paid" ? "チケット発行のメールは、入金済みの申込だけ再送できます" : res.reason === "already_paid" ? "入金済みの申込には、申込受付のメールは再送できません。チケット発行のメールを再送してください" : res.reason === "no_tickets" ? "有効な座席がないため、再送できません" : "申込が見つかりません")
}

/** 申込のメールアドレスの修正 */
export async function updateOrderEmailAction(formData: FormData) {
  const { orgId, userId } = await who()
  const { orderId, code, returnUrl } = await inquiryReturn(orgId, formData)
  if (!orderId) back(returnUrl, "操作を確認できませんでした")
  const res = await admin.updateOrderEmail(db, orgId, orderId, str(formData, "email"), userId)
  const tag = code ? `${code} の` : ""
  if (res.ok) back(returnUrl, res.changed ? `${tag}メールアドレスを修正しました。お客様へ届け直すときは、メールを再送してください` : `${tag}メールアドレスは、変わっていません`)
  back(returnUrl, res.reason === "invalid_email" ? "メールアドレスの形式を確認してください" : res.reason === "duplicate" ? "同じイベントの、他の申込で使われているメールアドレスです。修正できません" : "申込が見つかりません")
}

/** 申込の内部メモの追記(お客様には見せない) */
export async function addOrderNoteAction(formData: FormData) {
  const { orgId, userId } = await who()
  const { orderId, code, returnUrl } = await inquiryReturn(orgId, formData)
  if (!orderId) back(returnUrl, "操作を確認できませんでした")
  const res = await admin.addOrderNote(db, orgId, orderId, String(formData.get("body") ?? ""), userId)
  const tag = code ? `${code} に` : ""
  if (res.ok) back(returnUrl, `${tag}内部メモを追記しました(お客様には、表示されません)`)
  back(returnUrl, res.reason === "empty" ? "メモの内容を入力してください" : res.reason === "too_long" ? `メモは ${ORDER_NOTE_MAX} 文字までです` : "申込が見つかりません")
}

export async function cancelOverdueAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const performanceId = str(formData, "performanceId")
  const url = perfUrl(eventId, performanceId, "/reservations")
  if (formData.get("confirm") !== "1") back(url, "確認のチェックを入れてください")
  const expected = Number(str(formData, "expected"))
  const res = await admin.cancelOverdueUnpaid(db, orgId, performanceId, userId, Number.isInteger(expected) ? expected : undefined)
  if (res.ok) back(url, `期限切れの未入金の申込を取り消しました(${res.orders} 件の申込、${res.cancelled} 席。予約者へ通知 ${res.notified} 件)`)
  back(url, res.reason === "nothing_to_cancel" ? "取り消す対象はありません" : res.reason === "count_changed" ? "件数が変わりました。件数を確認して、もう一度実行してください" : "取り消せませんでした")
}

export async function announceAction(formData: FormData) {
  const { orgId, userId } = await who()
  const eventId = str(formData, "eventId")
  const performanceId = str(formData, "performanceId")
  const url = perfUrl(eventId, performanceId, "/mail")
  const subject = str(formData, "subject")
  const body = str(formData, "body")
  if (!subject || !body) back(url, "件名と本文を入力してください")
  const res = await admin.sendAnnouncement(db, orgId, performanceId, { subject, body }, userId)
  back(url, res.ok ? `一斉メールを送信しました(宛先 ${res.recipients} 件、成功 ${res.sent} 件、失敗 ${res.failed} 件)` : "送信できませんでした")
}

/** 前日リマインドを今すぐ送る(通常は、前日の日本時間 10 時に自動で送られる) */
export async function remindNowAction(formData: FormData) {
  const { orgId } = await who()
  const eventId = str(formData, "eventId")
  const performanceId = str(formData, "performanceId")
  const url = perfUrl(eventId, performanceId, "/mail")
  const view = await admin.getPerformanceAdminView(db, orgId, performanceId)
  if (!view) back(url, "見つかりません")
  const res = await admin.sendRemindersForPerformance(db, performanceId)
  back(url, `リマインドを送信しました(送信 ${res.sent} 件、送信済みのためスキップ ${res.skipped} 件、失敗 ${res.failed} 件)`)
}
