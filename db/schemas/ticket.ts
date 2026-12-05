/**
 * チケット機能のテーブル。YOURFLAG のチケット機能から移植した。
 * IK は 1 団体のため、org_id は固定値(lib/ticket/org.ts)で、団体テーブルへの参照は持たない。
 */
import { sql } from "drizzle-orm";
import { bigint, boolean, check, date, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { users } from "./auth";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// --- チケット ---
// 正本: projects/koenkai/specs/ticket-db-design.md（2026-11-11）。既存テーブルは変更せず、追加のみ。
// 予約者のメールアドレスは ticket_orders / ticket_email_verifications / ticket_mail_logs にだけ置き、
// イベント終了操作でまとめて削除する。新規テーブルは、マイグレーション側で RLS を有効にする（ポリシーなし）。

/** 会場。初回は柏市民文化会館 大ホールのみ */
export const ticketHalls = pgTable("ticket_halls", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /** 座席表の描画領域（座席データの page 幅と高さ） */
  layoutWidth: integer("layout_width").notNull(),
  layoutHeight: integer("layout_height").notNull(),
  /** 座席図の出典と版 */
  sourceNote: text("source_note"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

/** 座席の原本。会場に 1 回だけ取り込む。座席の位置は途中で変えない（予約済みの席と食い違うため） */
export const ticketSeats = pgTable(
  "ticket_seats",
  {
    /** 決定的な ID（例: tse_kcb-main_12_5）。取り込みを何度実行しても重複しない */
    id: text("id").primaryKey(),
    hallId: text("hall_id")
      .notNull()
      .references(() => ticketHalls.id),
    section: text("section").$type<"1-2F" | "3F" | "4F">().notNull(),
    rowNo: integer("row_no").notNull(),
    seatNo: integer("seat_no").notNull(),
    /** center / main / stage-left / stage-right / stage-left-side / stage-right-side / side-left / side-right */
    area: text("area").notNull(),
    /** 描画位置（pt、左上が原点） */
    x: numeric("x", { precision: 7, scale: 2, mode: "number" }).notNull(),
    y: numeric("y", { precision: 7, scale: 2, mode: "number" }).notNull(),
    rotation: numeric("rotation", { precision: 5, scale: 1, mode: "number" }).notNull().default(0),
    /** 図で可動席の印がある席。今回は取り外さないため通常席と同じ扱い（情報として保持） */
    isMovable: boolean("is_movable").notNull().default(false),
    /** 車椅子席の指定。位置が決まり次第設定する */
    isWheelchair: boolean("is_wheelchair").notNull().default(false),
  },
  (t) => [
    uniqueIndex("ticket_seats_hall_row_seat_uq").on(t.hallId, t.rowNo, t.seatNo),
    check("ticket_seats_section_check", sql`${t.section} IN ('1-2F','3F','4F')`),
  ],
).enableRLS();

/** イベント。団体スコープは org_id */
export const ticketEvents = pgTable(
  "ticket_events",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id")
      .notNull(),
    hallId: text("hall_id")
      .notNull()
      .references(() => ticketHalls.id),
    name: text("name").notNull(),
    /** closed はイベント終了操作の後（予約者の識別情報は削除済み） */
    status: text("status").$type<"draft" | "open" | "closed">().notNull().default("draft"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: text("closed_by").references(() => users.id, { onDelete: "set null" }),
    /** 振込先の案内の「補足」(自由な文章。任意)。口座の項目(下の bank_*)とは別に、予約完了メールと予約の画面に載せる(既存の案内文の後方互換) */
    paymentGuide: text("payment_guide"),
    /** 振込先の口座の項目。管理画面のイベント概要で入力する。すべて空(NULL)なら、口座の項目は表示しない */
    bankName: text("bank_name"),
    bankBranch: text("bank_branch"),
    /** 口座の種類。ordinary = 普通、current = 当座 */
    bankAccountType: text("bank_account_type").$type<"ordinary" | "current">(),
    bankAccountNumber: text("bank_account_number"),
    bankAccountHolder: text("bank_account_holder"),
    /** 問い合わせ先(事務局)の案内文(メールアドレスなど)。管理画面で入力する。メールと予約の画面の末尾に載せる。未設定は NULL */
    contactGuide: text("contact_guide"),
    /** 入口(/ticket)の見出し。NULL は既定の「チケット予約」 */
    entryHeading: text("entry_heading"),
    /** 入口のお知らせ文。NULL は表示しない */
    entryNotice: text("entry_notice"),
    /** 待合室から同時に予約画面へ入れる人数(イベント単位) */
    queueMaxActive: integer("queue_max_active").notNull().default(200),
    /** 入室許可の有効時間(秒)。超えると枠を次の人へ回す */
    queueAdmitTtlSeconds: integer("queue_admit_ttl_seconds").notNull().default(300),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ticket_events_org_idx").on(t.orgId),
    check("ticket_events_status_check", sql`${t.status} IN ('draft','open','closed')`),
    check("ticket_events_bank_account_type_check", sql`${t.bankAccountType} IS NULL OR ${t.bankAccountType} IN ('ordinary','current')`),
    check("ticket_events_queue_max_active_check", sql`${t.queueMaxActive} > 0`),
    check("ticket_events_queue_admit_ttl_check", sql`${t.queueAdmitTtlSeconds} > 0`),
  ],
).enableRLS();

/** 公演。日時や締切は固定値にせず、管理画面から設定する */
export const ticketPerformances = pgTable(
  "ticket_performances",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => ticketEvents.id),
    title: text("title").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    doorsAt: timestamp("doors_at", { withTimezone: true }),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    description: text("description"),
    /** 予約受付の締切。NULL は未設定 */
    reservationClosesAt: timestamp("reservation_closes_at", { withTimezone: true }),
    /** キャンセル締切。NULL は未設定 */
    cancelClosesAt: timestamp("cancel_closes_at", { withTimezone: true }),
    /** cancelled は公演の中止 */
    status: text("status").$type<"draft" | "published" | "cancelled">().notNull().default("draft"),
    /** 仮押さえの時間（秒）。10 分 */
    holdSeconds: integer("hold_seconds").notNull().default(600),
    /** 1 セッションが同時に仮押さえできる席数の上限。種別の合計上限を超えては押さえられない */
    holdSeatLimit: integer("hold_seat_limit").notNull().default(8),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ticket_performances_event_idx").on(t.eventId, t.sortOrder),
    check("ticket_performances_status_check", sql`${t.status} IN ('draft','published','cancelled')`),
    check("ticket_performances_hold_seconds_check", sql`${t.holdSeconds} > 0`),
    check("ticket_performances_hold_seat_limit_check", sql`${t.holdSeatLimit} > 0`),
  ],
).enableRLS();

/**
 * 受付種別(後援会員、部員、卒業生、一般など。先行受付の区分)。イベントごとに、管理画面から追加、名前の変更、並べ替え、削除ができる。
 * 合言葉は、種別ごとに共通(イベントの全公演で同じ)。passphrase_hash が NULL の種別は、合言葉なしで受け付ける。
 * 開始日時と枚数上限は、公演ごと(ticket_phases)に持つ。
 */
export const ticketPhaseTypes = pgTable(
  "ticket_phase_types",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => ticketEvents.id),
    /** 予約画面に表示する名前(1 から 30 文字) */
    name: text("name").notNull(),
    /** 表示順(小さい順。先行受付の優先度を表すものではない。開始日時で決まる) */
    sortOrder: integer("sort_order").notNull().default(0),
    /** 合言葉の scrypt ハッシュ。NULL は合言葉なし */
    passphraseHash: text("passphrase_hash"),
    /** 1 枚あたりの価格(円)。0 は無料(振込の案内を出さない)。予約時点の値は予約側(unit_price_yen)に残す */
    priceYen: integer("price_yen").notNull().default(0),
    /** 入室後の画面の見出し。NULL は既定の「{種別名}の方のお申し込み」 */
    heading: text("heading"),
    /** 入室後の画面の案内文。NULL は表示しない */
    guide: text("guide"),
    /** 受付期間外のときに表示するメッセージ。NULL は既定の「ただいま受付期間外です。」 */
    closedMessage: text("closed_message"),
    /** 合言葉なしの種別の公開リンクのキー(/ticket/open/<キー>)。半角英数字とハイフン。イベント内で一意 */
    linkKey: text("link_key"),
    /** 購入の制限(区分がない種別で使う。区分がある種別は、区分ごとの制限を使う)。同じメールアドレスの有効なチケットで、全公演を通算して数える。NULL は制限なし */
    limitPerPerformance: integer("limit_per_performance"),
    limitPerformances: integer("limit_performances"),
    limitTotal: integer("limit_total"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ticket_phase_types_event_idx").on(t.eventId, t.sortOrder),
    uniqueIndex("ticket_phase_types_link_key_uq").on(t.eventId, t.linkKey).where(sql`${t.linkKey} IS NOT NULL`),
    check("ticket_phase_types_price_check", sql`${t.priceYen} >= 0`),
    check("ticket_phase_types_limits_check", sql`(${t.limitPerPerformance} IS NULL OR ${t.limitPerPerformance} > 0) AND (${t.limitPerformances} IS NULL OR ${t.limitPerformances} > 0) AND (${t.limitTotal} IS NULL OR ${t.limitTotal} > 0)`),
    check("ticket_phase_types_link_key_check", sql`${t.linkKey} IS NULL OR ${t.linkKey} ~ '^[A-Za-z0-9-]{1,40}$'`),
    check("ticket_phase_types_name_check", sql`char_length(${t.name}) BETWEEN 1 AND 30`),
  ],
).enableRLS();

/**
 * 受付種別の区分(例: 後援会の、個人会員と法人会員)。任意。区分がある種別では、入室後に区分を選んでもらい、区分ごとの購入の制限を使う。
 * 区分は自己申告(会員かどうかの確認は、事務局が氏名で行う)。数える対象は、区分ではなく種別(区分をまたいで通算する)。
 */
export const ticketPhaseCategories = pgTable(
  "ticket_phase_categories",
  {
    id: text("id").primaryKey(),
    typeId: text("type_id")
      .notNull()
      .references(() => ticketPhaseTypes.id),
    /** 画面に表示する名前(1 から 30 文字) */
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    /** 1 公演あたりの枚数の上限、選べる公演数の上限、全公演の合計の上限。NULL は制限なし */
    limitPerPerformance: integer("limit_per_performance"),
    limitPerformances: integer("limit_performances"),
    limitTotal: integer("limit_total"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ticket_phase_categories_type_idx").on(t.typeId, t.sortOrder),
    check("ticket_phase_categories_name_check", sql`char_length(${t.name}) BETWEEN 1 AND 30`),
    check("ticket_phase_categories_limits_check", sql`(${t.limitPerPerformance} IS NULL OR ${t.limitPerPerformance} > 0) AND (${t.limitPerformances} IS NULL OR ${t.limitPerformances} > 0) AND (${t.limitTotal} IS NULL OR ${t.limitTotal} > 0)`),
  ],
).enableRLS();

/**
 * 公演ごとの受付種別の設定(開始日時、枚数上限)。公演を作るとき、イベントの全種別の行を作る。
 * 種別を追加したときは、既存の全公演に行を足す(開始日時は未設定=受付不可)。
 */
export const ticketPhases = pgTable(
  "ticket_phases",
  {
    id: text("id").primaryKey(),
    performanceId: text("performance_id")
      .notNull()
      .references(() => ticketPerformances.id),
    typeId: text("type_id")
      .notNull()
      .references(() => ticketPhaseTypes.id),
    /** 受付開始。NULL は未設定(受付不可) */
    startsAt: timestamp("starts_at", { withTimezone: true }),
    /** 受付終了。NULL は終了なし(公演の予約受付の締切まで)。この時刻以降は受付不可 */
    endsAt: timestamp("ends_at", { withTimezone: true }),
    /** 1 回の予約の上限。NULL は制限なし。合計上限と同時に適用する */
    perOrderLimit: integer("per_order_limit"),
    /** 公演ごとの合計上限。NULL は制限なし */
    totalLimit: integer("total_limit"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("ticket_phases_performance_type_uq").on(t.performanceId, t.typeId),
    check("ticket_phases_period_check", sql`${t.startsAt} IS NULL OR ${t.endsAt} IS NULL OR ${t.endsAt} > ${t.startsAt}`),
    check("ticket_phases_per_order_limit_check", sql`${t.perOrderLimit} IS NULL OR ${t.perOrderLimit} > 0`),
    check("ticket_phases_total_limit_check", sql`${t.totalLimit} IS NULL OR ${t.totalLimit} > 0`),
  ],
).enableRLS();

/**
 * 申込(まとめ)。1 回の入力で、同じイベントの複数の公演を申し込む単位。予約番号、メール、お名前、金額、入金、同意は、申込で 1 つ。
 * 予約者の個人情報(メールアドレス、お名前)は、ここと認証コード、配信履歴にだけ置き、イベント終了操作でまとめて削除する。
 */
export const ticketOrders = pgTable(
  "ticket_orders",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => ticketEvents.id),
    /** 小文字に正規化したメールアドレス。個人情報 */
    email: text("email").notNull(),
    /** 申込で選んだ区分(自己申告。区分のない種別は NULL)。購入の制限の判定と、事務局の確認に使う */
    categoryId: text("category_id").references(() => ticketPhaseCategories.id),
    /** 予約者が入力した、後援会に登録しているお名前(1〜50 字)。入金の照合に使う個人情報 */
    applicantName: text("applicant_name").notNull(),
    /** 予約番号(8 文字。紛らわしい文字を除く)。申込で 1 つ。受付での代替確認と、振込名義に使う */
    reservationCode: text("reservation_code").notNull().unique(),
    /** 予約の管理リンク(再表示とキャンセル)のトークンの SHA-256。申込で 1 つ */
    manageTokenHash: text("manage_token_hash").notNull().unique(),
    /** 申込時点の 1 枚あたりの単価(円)。請求額は 単価 x 全公演の有効な枚数 で計算し、保存しない */
    unitPriceYen: integer("unit_price_yen").notNull().default(0),
    /** 入金の状態(申込全体)。unpaid は未入金、paid は入金済み、not_required は支払い不要(単価 0) */
    paymentStatus: text("payment_status").$type<"unpaid" | "paid" | "not_required">().notNull().default("unpaid"),
    /** 注意事項に同意した日時(DB の now())。無料の申込は NULL */
    agreedAt: timestamp("agreed_at", { withTimezone: true }),
    /** 同意した文面の版(labels.ts の AGREEMENT_VERSION)。無料の申込は NULL */
    agreementVersion: text("agreement_version"),
    /** 入金期限(含まれる公演ごとの期限の最小)。支払い不要の申込は NULL */
    paymentDueAt: timestamp("payment_due_at", { withTimezone: true }),
    /** 入金済みにした日時。未入金に戻したら NULL */
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("ticket_orders_event_email_idx").on(t.eventId, t.email),
    check("ticket_orders_applicant_name_check", sql`char_length(${t.applicantName}) BETWEEN 1 AND 50`),
    check("ticket_orders_unit_price_check", sql`${t.unitPriceYen} >= 0`),
    check("ticket_orders_payment_status_check", sql`${t.paymentStatus} IN ('unpaid','paid','not_required')`),
  ],
).enableRLS();

/**
 * お振込みのご連絡(予約者が、予約管理ページから送る申告)。申込につき最新の 1 件だけ保持する(再送信で上書き)。
 * 振込名義が予約番号つきでないとき、事務局が、この申告と金額、日付で、入金を確認するために使う。
 * 個人情報(振込人名)を含むため、イベント終了操作で、申込と一緒に削除する。
 */
export const ticketPaymentNotices = pgTable(
  "ticket_payment_notices",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .unique()
      .references(() => ticketOrders.id, { onDelete: "cascade" }),
    /** 振込人名(カタカナ。1〜50 字)。個人情報 */
    payerName: text("payer_name").notNull(),
    /** 振込日(日本時間の日付) */
    paidOn: date("paid_on").notNull(),
    /** メモ(任意。200 字まで) */
    memo: text("memo"),
    createdAt: createdAt(),
    /** 最後に送信(上書き)した日時 */
    updatedAt: updatedAt(),
  },
  (t) => [
    check("ticket_payment_notices_payer_name_check", sql`char_length(${t.payerName}) BETWEEN 1 AND 50`),
    check("ticket_payment_notices_memo_check", sql`${t.memo} IS NULL OR char_length(${t.memo}) <= 200`),
  ],
).enableRLS();

/**
 * 申込の内部メモ(管理画面だけ。お客様には見せない)。複数件を追記する(編集、削除はしない)。
 * 返金を銀行で行ったことなど、事務局の対応の記録に使う。個人情報を書かない運用とするが、イベント終了操作で、申込と一緒に削除する。
 */
export const ticketOrderNotes = pgTable(
  "ticket_order_notes",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => ticketOrders.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    /** 記録した管理者 */
    actorUserId: text("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("ticket_order_notes_order_idx").on(t.orderId, t.createdAt),
    check("ticket_order_notes_body_check", sql`char_length(${t.body}) BETWEEN 1 AND 1000`),
  ],
).enableRLS();

/** 予約(申込の子)。公演ごとに 1 行。同じ申込で、同じ公演は 1 つだけ */
export const ticketReservations = pgTable(
  "ticket_reservations",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => ticketOrders.id),
    performanceId: text("performance_id")
      .notNull()
      .references(() => ticketPerformances.id),
    /** 予約に使った受付種別(公演ごとの設定の行) */
    phaseId: text("phase_id")
      .notNull()
      .references(() => ticketPhases.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("ticket_reservations_order_performance_uq").on(t.orderId, t.performanceId),
    index("ticket_reservations_performance_idx").on(t.performanceId),
  ],
).enableRLS();

/**
 * 確保席のラベル(VIP、関係者、紙申込分など)。イベントごとに、管理画面で、追加、名前の変更、並べ替え、削除ができる。
 * チケットには、名前ではなく label_id を持たせる(名前を変えても、表示のたびに引くため、チケットの側は変わらない)。
 */
export const ticketSeatLabels = pgTable(
  "ticket_seat_labels",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => ticketEvents.id, { onDelete: "cascade" }),
    /** 画面と紙のチケットに表示する名前(1 から 20 文字) */
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ticket_seat_labels_event_idx").on(t.eventId, t.sortOrder),
    check("ticket_seat_labels_name_check", sql`char_length(${t.name}) BETWEEN 1 AND 20`),
  ],
).enableRLS();

/** 座席ごとのチケット。reservationId が NULL のものは、管理者の確保席 */
export const ticketTickets = pgTable(
  "ticket_tickets",
  {
    id: text("id").primaryKey(),
    performanceId: text("performance_id")
      .notNull()
      .references(() => ticketPerformances.id),
    seatId: text("seat_id")
      .notNull()
      .references(() => ticketSeats.id),
    reservationId: text("reservation_id").references(() => ticketReservations.id, {
      onDelete: "cascade",
    }),
    kind: text("kind").$type<"reservation" | "admin">().notNull(),
    /** 確保席のラベル(VIP など)。NULL は未指定。予約のチケットは常に NULL。使用済みのラベルは削除できない */
    labelId: text("label_id").references(() => ticketSeatLabels.id),
    /** 事務局用のメモ(配布先の呼び名など。最大 200 字はアプリで検証)。管理者だけが見る。紙チケット、お客様の画面、メールには出さない。NULL は未入力 */
    note: text("note"),
    /** QR とチケット URL のトークン。管理者が確保席を再印刷できるよう平文で保持する（2026-11-11 決定） */
    token: text("token").notNull().unique(),
    status: text("status").$type<"valid" | "cancelled">().notNull().default("valid"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: text("cancelled_by").$type<"customer" | "admin">(),
    /** 入場日時。NULL は未入場 */
    checkedInAt: timestamp("checked_in_at", { withTimezone: true }),
    checkedInBy: text("checked_in_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("ticket_tickets_reservation_idx").on(t.reservationId),
    index("ticket_tickets_label_idx").on(t.labelId),
    // 二重予約防止の 2 段目。在庫の更新がずれても、同じ座席の有効なチケットは 1 枚しか作れない
    uniqueIndex("ticket_tickets_valid_seat_uq")
      .on(t.performanceId, t.seatId)
      .where(sql`${t.status} = 'valid'`),
    check("ticket_tickets_kind_check", sql`${t.kind} IN ('reservation','admin')`),
    check("ticket_tickets_status_check", sql`${t.status} IN ('valid','cancelled')`),
    check("ticket_tickets_cancelled_by_check", sql`${t.cancelledBy} IS NULL OR ${t.cancelledBy} IN ('customer','admin')`),
    check(
      "ticket_tickets_kind_reservation_check",
      sql`(${t.kind} = 'reservation' AND ${t.reservationId} IS NOT NULL) OR (${t.kind} = 'admin' AND ${t.reservationId} IS NULL)`,
    ),
    check("ticket_tickets_cancelled_at_check", sql`(${t.status} = 'cancelled') = (${t.cancelledAt} IS NOT NULL)`),
  ],
).enableRLS();

/**
 * 公演ごとの座席の在庫。二重予約防止の本体。公演の作成時に、会場の全座席を available で作る。
 * 期限切れの仮押さえ（status = held かつ hold_expires_at < now()）は、空きと同じ扱いにする（遅延評価）。
 */
export const ticketPerformanceSeats = pgTable(
  "ticket_performance_seats",
  {
    id: text("id").primaryKey(),
    performanceId: text("performance_id")
      .notNull()
      .references(() => ticketPerformances.id),
    seatId: text("seat_id")
      .notNull()
      .references(() => ticketSeats.id),
    /** blocked は予約不可（関係者席など）。admin_held は管理者の確保席 */
    status: text("status")
      .$type<"available" | "blocked" | "held" | "reserved" | "admin_held">()
      .notNull()
      .default("available"),
    /** 仮押さえをした利用者の識別子（署名付き Cookie の ID） */
    holdSessionId: text("hold_session_id"),
    holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true }),
    /** reserved と admin_held のときの、有効なチケット */
    ticketId: text("ticket_id").references(() => ticketTickets.id, { onDelete: "set null" }),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("ticket_performance_seats_performance_seat_uq").on(t.performanceId, t.seatId),
    index("ticket_performance_seats_status_idx").on(t.performanceId, t.status),
    index("ticket_performance_seats_hold_expires_idx")
      .on(t.holdExpiresAt)
      .where(sql`${t.status} = 'held'`),
    check(
      "ticket_performance_seats_status_check",
      sql`${t.status} IN ('available','blocked','held','reserved','admin_held')`,
    ),
    check(
      "ticket_performance_seats_hold_check",
      sql`(${t.status} = 'held' AND ${t.holdSessionId} IS NOT NULL AND ${t.holdExpiresAt} IS NOT NULL) OR (${t.status} <> 'held' AND ${t.holdSessionId} IS NULL AND ${t.holdExpiresAt} IS NULL)`,
    ),
    check(
      "ticket_performance_seats_ticket_check",
      sql`(${t.status} IN ('reserved','admin_held')) = (${t.ticketId} IS NOT NULL)`,
    ),
  ],
).enableRLS();

/** 待合室。入室順（seq）で予約画面へ案内する。抽選は使わない */
export const ticketWaitingEntries = pgTable(
  "ticket_waiting_entries",
  {
    id: text("id").primaryKey(),
    /** 入室順の連番（全体で単調増加） */
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    /** 待合室はイベント単位(複数の公演を 1 回の入室で申し込めるようにするため) */
    eventId: text("event_id")
      .notNull()
      .references(() => ticketEvents.id),
    /** 署名付き Cookie の ID */
    sessionId: text("session_id").notNull(),
    status: text("status").$type<"waiting" | "admitted" | "expired" | "done">().notNull().default("waiting"),
    admittedAt: timestamp("admitted_at", { withTimezone: true }),
    admitExpiresAt: timestamp("admit_expires_at", { withTimezone: true }),
    /** 離脱の検知に使う */
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("ticket_waiting_entries_event_session_uq").on(t.eventId, t.sessionId),
    index("ticket_waiting_entries_queue_idx").on(t.eventId, t.status, t.seq),
    check(
      "ticket_waiting_entries_status_check",
      sql`${t.status} IN ('waiting','admitted','expired','done')`,
    ),
  ],
).enableRLS();

/** メール認証コード。メールアドレスは個人情報（削除対象）。有効期限は 10 分 */
export const ticketEmailVerifications = pgTable(
  "ticket_email_verifications",
  {
    id: text("id").primaryKey(),
    /** 認証コードはイベント単位(1 回の認証で、複数の公演を申し込めるようにするため) */
    eventId: text("event_id")
      .notNull()
      .references(() => ticketEvents.id),
    /** 仮押さえと同じ識別子 */
    sessionId: text("session_id").notNull(),
    email: text("email").notNull(),
    codeHash: text("code_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** 失敗回数。上限を超えたら無効 */
    attempts: integer("attempts").notNull().default(0),
    /** コードを入力して、メールアドレスを確認した日時(席を選ぶ前に確認できる。確定のときに、確認済みなら、コードの再入力は要らない) */
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("ticket_email_verifications_session_idx").on(t.sessionId, t.createdAt)],
).enableRLS();

/** 配信履歴。to_email はイベント終了時に NULL にする。本文は保存しない */
export const ticketMailLogs = pgTable(
  "ticket_mail_logs",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => ticketEvents.id),
    performanceId: text("performance_id").references(() => ticketPerformances.id),
    orderId: text("order_id").references(() => ticketOrders.id, {
      onDelete: "set null",
    }),
    kind: text("kind")
      .$type<"verification" | "confirmation" | "reminder" | "announcement" | "admin_cancel" | "customer_cancel" | "payment_confirmed">()
      .notNull(),
    /** 一斉メールのまとまり */
    batchId: text("batch_id"),
    toEmail: text("to_email"),
    status: text("status").$type<"queued" | "sent" | "failed">().notNull().default("queued"),
    providerMessageId: text("provider_message_id"),
    error: text("error"),
    createdAt: createdAt(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [
    index("ticket_mail_logs_event_status_idx").on(t.eventId, t.status),
    // Cron が 2 回動いても、リマインドが二重に送られない(申込と公演ごとに 1 回)
    uniqueIndex("ticket_mail_logs_reminder_uq")
      .on(t.orderId, t.performanceId, t.kind)
      .where(sql`${t.kind} = 'reminder'`),
    check(
      "ticket_mail_logs_kind_check",
      sql`${t.kind} IN ('verification','confirmation','reminder','announcement','admin_cancel','customer_cancel','payment_confirmed')`,
    ),
    check("ticket_mail_logs_status_check", sql`${t.status} IN ('queued','sent','failed')`),
  ],
).enableRLS();

/** 試行の制限（合言葉、認証コード、予約番号、待合室への入室）。login_attempts と同じ使い方 */
export const ticketAttempts = pgTable(
  "ticket_attempts",
  {
    id: text("id").primaryKey(),
    kind: text("kind").$type<"passphrase" | "verify_code" | "reservation_code" | "queue_join" | "payment_notice">().notNull(),
    /** 制限の単位（セッション ID または IP のハッシュ） */
    key: text("key").notNull(),
    success: boolean("success").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("ticket_attempts_kind_key_idx").on(t.kind, t.key, t.createdAt),
    check(
      "ticket_attempts_kind_check",
      sql`${t.kind} IN ('passphrase','verify_code','reservation_code','queue_join','payment_notice')`,
    ),
  ],
).enableRLS();

/** イベント終了後も残す集計。メールアドレスなど、個人を識別できる値は入れない */
export const ticketEventStats = pgTable("ticket_event_stats", {
  id: text("id").primaryKey(),
  eventId: text("event_id")
    .notNull()
    .references(() => ticketEvents.id),
  performanceId: text("performance_id")
    .notNull()
    .unique()
    .references(() => ticketPerformances.id),
  /** 予約で発券した枚数（キャンセルを含まない） */
  reservedCount: integer("reserved_count").notNull(),
  cancelledCount: integer("cancelled_count").notNull(),
  /** 管理者の確保席の枚数 */
  adminIssuedCount: integer("admin_issued_count").notNull(),
  checkedInCount: integer("checked_in_count").notNull(),
  reservationCount: integer("reservation_count").notNull(),
  /** 受付種別ごとの枚数 */
  byPhase: jsonb("by_phase").$type<Record<string, number>>().notNull(),
  snapshotAt: timestamp("snapshot_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

/**
 * 受付スタッフ。org_staff には役割を足さず別テーブルにする。
 * org_staff に入らないため、管理画面（requireOrgAdmin）には入れない。
 */
export const ticketGateStaff = pgTable("ticket_gate_staff", {
  id: text("id").primaryKey(),
  orgId: text("org_id")
    .notNull(),
  /** NULL はその団体の全イベント */
  eventId: text("event_id").references(() => ticketEvents.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  mustChangePassword: boolean("must_change_password").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

/** 管理の操作の記録(誰が、いつ、何をしたか) */
export const ticketAuditLogs = pgTable(
  "ticket_audit_logs",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    orgId: text("org_id"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
    ipAddress: text("ip_address"),
    createdAt: createdAt(),
  },
  (t) => [index("ticket_audit_logs_created_idx").on(t.createdAt)],
).enableRLS();
