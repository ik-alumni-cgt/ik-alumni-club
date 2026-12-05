export const SECTION_LABEL = { "1-2F": "1・2階", "3F": "3階", "4F": "4階" } as const;

export function seatLabel(s: { section: keyof typeof SECTION_LABEL; rowNo: number; seatNo: number }) {
  return `${SECTION_LABEL[s.section]} ${s.rowNo}列 ${s.seatNo}番`;
}

export const KIND_LABEL = { patron: "後援会員", club: "部員", alumni: "卒業生", general: "一般" } as const;

const jst = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
})

const jstDate = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric", weekday: "short" })

const jstShortDate = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", weekday: "short" })
const jstShortTime = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })

/** 短い日付(例: 12/6(日))。メールの件名や、画面の見出しに使う。未設定は「未定」 */
export function fmtShortDate(d: Date | string | null | undefined) {
  return d ? jstShortDate.format(new Date(d)) : "未定"
}

/** 時刻だけ(例: 13:30)。未設定は「未定」 */
export function fmtTime(d: Date | string | null | undefined) {
  return d ? jstShortTime.format(new Date(d)) : "未定"
}

/** 短い日時(例: 12/6(日) 19:44)。未設定は「未定」 */
export function fmtShortDateTime(d: Date | string | null | undefined) {
  return d ? `${jstShortDate.format(new Date(d))} ${jstShortTime.format(new Date(d))}` : "未定"
}

/** 日付だけを日本時間で表示する(未設定は「未定」) */
export function fmtDate(d: Date | string | null | undefined) {
  return d ? jstDate.format(new Date(d)) : "未定"
}

/** 日本時間で表示する（サーバーの場所に左右されない） */
export function fmtDateTime(d: Date | string | null | undefined) {
  return d ? jst.format(new Date(d)) : "未定"
}

/** お振込みのご連絡(メモ)の文字数の上限 */
export const PAYMENT_NOTICE_MEMO_MAX = 200

/** 失敗の理由を、利用者向けの文言にする */
export const REASON_TEXT: Record<string, string> = {
  no_session: "ご利用の有効時間が、過ぎました。お手数ですが、入口から、もう一度、お入りください(選んだ席は、解放されています)。",
  no_seats: "席を選んでください",
  unavailable: "選んだ席は、いま、他の方が確保しました。申し訳ありません。別の席を、お選びください。",
  limit: "一度に確保できる席数の上限を超えています。",
  not_open: "この受付は、まだ始まっていません",
  reservation_closed: "予約の受付は終了しました",
  phase_ended: "この受付は、終了しました",
  event_closed: "このイベントの受付は終了しました",
  performance_unavailable: "この公演は、いま予約できません",
  not_found: "見つかりませんでした",
  invalid_email: "メールアドレスの形式を確認してください",
  too_many: "確認の数字の送信回数が上限に達しました。しばらくしてからお試しください。",
  no_verification: "確認の数字を送ってから、入力してください。",
  code_expired: "確認の数字の有効期限が切れました。もう一度送ってください。",
  code_locked: "確認の数字の入力に失敗した回数が上限に達しました。もう一度送ってください。",
  invalid_code: "確認の数字が違います。メールの 6 桁を、もう一度ご確認ください。",
  hold_lost: "席の確保の時間が、過ぎました。席は、いったん、解放されました。お手数ですが、もう一度、席をお選びください。",
  verification_required: "メールアドレスの確認の有効期限が切れました。もう一度、確認の数字を送って、確認してください。",
  per_order_limit: "1 回の予約で取れる枚数の上限を超えています",
  total_limit: "この公演で予約できる枚数の上限を超えています",
  wrong_passphrase: "パスワードが違います",
  blocked: "失敗が続いたため、しばらく入力できません。時間をおいてお試しください",
  invalid_name: "お名前を、カタカナで入力してください(姓と名の間は、スペースを入れてください)",
  not_agreed: "注意事項への同意にチェックを入れてください",
  not_unpaid: "この申込は、すでにご入金を確認しているため、ご連絡は不要です",
  invalid_paid_on: "お振込みの日を、確認してください(申込の日から、今日までの日付を選んでください)",
  memo_too_long: `メモは ${PAYMENT_NOTICE_MEMO_MAX} 文字までです`,
}

/** 購入の制限に引っかかったときの、利用者向けの文言 */
export function limitMessage(reason: string, d?: { limit?: number; count?: number; existing?: { title: string; startsAt: string | null; count: number }[] }) {
  const have = (d?.existing ?? []).map((e) => `${fmtDate(e.startsAt)}の「${e.title}」(${e.count} 枚)`).join("、");
  switch (reason) {
    case "limit_performances":
      return `この区分では、お申し込みは ${d?.limit ?? ""} 公演までです。${have ? `すでに、${have}のチケット(確保中の席を含みます)をお持ちです。` : ""}別の公演を選ぶ場合は、確保中の席を解除してください`;
    case "limit_per_performance":
      return `この区分では、1 公演あたり ${d?.limit ?? ""} 枚までです。${d?.count ? `この公演では、すでに ${d.count} 枚(確保中の席を含みます)をお持ちです。` : ""}`;
    case "limit_total":
      return `この区分では、全公演の合計で ${d?.limit ?? ""} 枚までです。${d?.count ? `すでに合計 ${d.count} 枚(確保中の席を含みます)をお持ちです。` : ""}`;
    case "category_required":
      return "区分を選んでください";
    case "invalid_category":
      return "区分を選び直してください";
    default:
      return REASON_TEXT[reason] ?? reason;
  }
}

/** 管理画面の日時入力(datetime-local)の値。日本時間の "YYYY-MM-DDTHH:mm"。空は null */
export function parseLocalInput(v: FormDataEntryValue | null): Date | null {
  const s = typeof v === "string" ? v.trim() : ""
  if (!s) return null
  const d = new Date(`${s.length === 16 ? s + ":00" : s}+09:00`)
  return Number.isNaN(d.getTime()) ? null : d
}

export function toLocalInput(d: Date | string | null | undefined): string {
  if (!d) return ""
  const p = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Tokyo",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(d))
  return p.replace(" ", "T")
}

/** 空欄は null、数字は整数(1 以上)。不正な値は undefined */
export function parseLimit(v: FormDataEntryValue | null): number | null | undefined {
  const s = typeof v === "string" ? v.trim() : ""
  if (!s) return null
  const n = Number(s)
  return Number.isInteger(n) && n > 0 ? n : undefined
}

/** 金額の表示。0 円は「無料」 */
export function fmtYen(n: number) {
  return n === 0 ? "無料" : `${n.toLocaleString("ja-JP")}円`
}

export const PAYMENT_STATUS_LABEL = { unpaid: "未入金", paid: "入金済み", not_required: "支払い不要" } as const

/** 振込名義の例。お申し込みのお名前(カタカナ)の末尾に、予約番号(数字 8 桁)を付けてもらう(銀行の明細と、後援会の名簿のふりがなと、突き合わせるため) */
export function transferNameExample(name: string, code: string) {
  return `${name} ${code}`
}

/** お名前の文字数の範囲(トリム後) */
export const APPLICANT_NAME_MAX = 50

/**
 * お名前(振込名義と、後援会の会員の確認に使う)を、カタカナにそろえる。
 * 半角カタカナは全角に、ひらがなはカタカナに変え、空白(全角を含む)は 1 つの半角スペースにする。漢字や英数字は、そのまま残る(検証で弾く)。
 */
export function toKatakanaName(raw: string) {
  return raw
    .normalize("NFKC")
    .replace(/[\u3041-\u3096\u309D\u309E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60))
    .replace(/[\s\u3000]+/g, " ")
    .trim()
}

/** カタカナ(ァからヶ、長音、中点)と、半角スペースだけで、カタカナの文字を 1 つ以上含む */
const KATAKANA_NAME = /^(?=.*[\u30A1-\u30F6])[\u30A1-\u30F6\u30FD\u30FE\u30FC\u30FB ]+$/

/** お名前の検証。カタカナにそろえて、カタカナだけで、1 から 50 文字(コードポイント単位)なら、整形した値を返す。不正は null */
export function cleanApplicantName(raw: string) {
  const name = toKatakanaName(raw)
  const n = [...name].length
  return n >= 1 && n <= APPLICANT_NAME_MAX && KATAKANA_NAME.test(name) ? name : null
}

/** 振込先の案内文の文字数の上限 */
export const PAYMENT_GUIDE_MAX = 1000

/**
 * 同意の文面の版。同意の記録(ticket_orders.agreement_version)に残す。
 * PAYMENT_AGREEMENT_TEXT の文面を変えたら、必ずこの値を変更日(YYYY-MM-DD)に更新すること。
 */
export const AGREEMENT_VERSION = "2026-11-29"

/** 未入金のチケットの注記(予約管理画面、座席ごとのチケット画面、予約完了メールで、同じ言い回しにそろえる) */
export const UNPAID_ENTRY_NOTE = "入金の確認が取れるまで、入場にはご利用いただけません。"
/** お申し込み(席の仮押さえ)の時点では、チケットは発行しない。入金の確認の処理で発行し、メールでお送りする */
export const NOT_ISSUED_NOTE = "チケットは、ご入金の確認後に発行し、メールでお送りします。この時点では、まだ発行されていません。"
export const NOT_ISSUED_TICKET_NOTE = "このチケットは、まだ発行されていません。ご入金の確認後に、チケットを発行して、メールでお送りします。"

/** 全席指定の表記 */
export const ALL_RESERVED_TEXT = "全席指定"

/** 振込手数料の注記(予約完了メール、予約管理画面、同意文) */
export const FEE_NOTE = "振込手数料はお客様のご負担となります。"

/** 振込名義への予約番号の記載は、先方の案内文にはない、システム上のお願い(同意文の注記) */
export const TRANSFER_NOTE =
  "振込名義への予約番号の記載は、お送りした案内文には記載のない、システム上のお願いです。案内文と異なる点ですが、入金の確認を確実に行うため、ご協力をお願いします。"

/** 予約の画面と予約完了メールの、振込名義の説明に添える短い注記(同意文の TRANSFER_NOTE とは別の文。同意文は、変えない) */
export const TRANSFER_NOTE_SHORT = "振込名義の末尾の予約番号は、入金の確認を確実に行うためのお願いです(案内文には記載がありませんが、ご協力をお願いします)。"

/**
 * 予約番号を振込名義に入れられない場合の案内(申込後の画面、振込案内のメール、同意文の周辺で、同じ文言にそろえる。同意文の本文ではない)。
 * 名義が合わないときは、事務局が、お客様の申告(お振込みのご連絡)と、金額、日付で、入金を確認する。
 */
export const TRANSFER_FALLBACK_NOTE =
  "予約番号を振込名義に入れられない場合は、お申し込みのお名前(カタカナ)のままで、お振込みいただいて構いません。別のお名前の名義で、お振込みになる場合は、予約管理ページの「お振込みのご連絡」から、お知らせください。いずれの場合も、お振込みの金額は、変えないでください。"

/** 同意文の周辺(同意のダイアログの下)に添える、補足。同意文の本文(PAYMENT_AGREEMENT_TEXT)は変えない */
export const AGREEMENT_SUPPLEMENT_NOTE =
  "補足: 予約番号を振込名義に入れられないときは、お名前(カタカナ)のままで、お振込みください。別の名義で、お振込みになるときは、お申し込み後の予約管理ページの「お振込みのご連絡」から、お知らせください。金額は、変えないでください。"

/** 内部メモ(管理画面。お客様には見せない)の文字数の上限 */
export const ORDER_NOTE_MAX = 1000

/** 確保席のメモ(事務局用。配布先の呼び名など)の文字数の上限。管理画面だけに表示し、紙チケット、お客様の画面、メールには出さない */
export const SEAT_NOTE_MAX = 200

/**
 * 確保席のメモを整える。改行とタブは空白 1 つにし、前後の空白を除く。空は null(メモなし)。
 * 200 字(サロゲートペアは 1 字)を超えるときは "too_long"。
 */
export function cleanSeatNote(raw: string | null | undefined): string | null | "too_long" {
  const t = String(raw ?? "").replace(/[\r\n\t]+/g, " ").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!t) return null;
  return [...t].length > SEAT_NOTE_MAX ? "too_long" : t;
}

/** 譲渡は自由、という表記(先方の要望)。予約完了メール、入金確認メール、予約管理画面に載せる */
export const TRANSFER_POLICY_TEXT =
  "チケットの譲渡は自由です(同行の方に、お渡しいただけます)。座席ごとの電子チケット(QR コード)のリンクを、お渡しください。お申し込み内容の確認ページのリンクは、キャンセルができるため、他の人に教えないでください。"

/** 問い合わせ先の案内文の文字数の上限 */
export const CONTACT_GUIDE_MAX = 500

/** 問い合わせ先が未設定のときの文言 */
export const CONTACT_DEFAULT_TEXT = "ご不明な点は、IK ALUMNI CGT のサイトのお問い合わせフォームからご連絡ください。"

/** 問い合わせ先の案内(設定があれば、その文章。なければ既定の文言) */
export function contactText(guide: string | null | undefined) {
  return guide ? `お問い合わせ先:\n${guide}` : CONTACT_DEFAULT_TEXT
}

/** 同意の文面(予約の確定前に、モーダルで全文を表示し、「同意して予約を確定する」を押した人だけ確定できる) */
export const PAYMENT_AGREEMENT_TEXT =
  "お名前は、後援会にご登録のお名前を、カタカナで入力してください。会員であることが確認できない場合は、予約を取り消すことがあります。振込名義は、お申し込みのお名前(カタカナ)の末尾に、予約番号(数字 8 桁。お申し込み後にお知らせします)を付けてください。" + TRANSFER_NOTE + "名義に予約番号がない場合は、入金の確認のため、お問い合わせをお願いすることがあります。" + FEE_NOTE + "入金期限までに入金を確認できない場合は、予約を取り消します。"

/** 画面に出す、適用される購入の制限の説明(区分の名前は、呼び出し側で添える)。空(null)は、制限なし */
export function describeLimits(l: { perPerformance: number | null; performances: number | null; total: number | null }) {
  return [
    `1 公演あたり ${l.perPerformance === null ? "制限なし" : `${l.perPerformance} 枚まで`}`,
    `選べる公演は ${l.performances === null ? "制限なし" : `${l.performances} 公演まで`}`,
    `全公演の合計は ${l.total === null ? "制限なし" : `${l.total} 枚まで`}`,
  ];
}
