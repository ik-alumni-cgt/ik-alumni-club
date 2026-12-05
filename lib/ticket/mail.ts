import { Resend } from "resend";
import { getBaseURL } from "@/lib/get-base-url";
import { ALL_RESERVED_TEXT, CONTACT_DEFAULT_TEXT, contactText, FEE_NOTE, fmtDateTime, fmtShortDate, fmtShortDateTime, fmtTime, fmtYen, TRANSFER_FALLBACK_NOTE, TRANSFER_NOTE_SHORT, TRANSFER_POLICY_TEXT, transferNameExample, NOT_ISSUED_NOTE } from "./labels";
import { btn, btn2, bigCode, codeBox, esc, h1, kv, layout, nl2br, p, sect, small, steps, warn } from "./mail-html";
import { ACCOUNT_TYPE_LABEL, bankTextLines, type BankInfo } from "./payment-info";

/**
 * チケット用のメール。RESEND_API_KEY が未設定のあいだは送信せず、内容をログに出す。
 * 送信元は、IK のサイトのメールと同じ FROM_EMAIL を使う。
 */
const FROM_EMAIL = process.env.FROM_EMAIL || "noreply@example.com";

/** 本番(NODE_ENV=production)かどうか。環境の値を引数で渡せる(検証のため) */
export const isProductionEnv = (env: Record<string, string | undefined> = process.env) => env.NODE_ENV === "production";

/**
 * RESEND_API_KEY が未設定のときの、ログの出力。
 * 本番では、認証コードを含む本文と宛先を、ログに出さない(件名の種類も出さない)。開発と検証では、認証コードを見られるよう、件名、宛先、本文を出す。
 */
export function missingKeyLogLines(input: { to: string; subject: string; text: string }, env: Record<string, string | undefined> = process.env): string[] {
  if (isProductionEnv(env)) return ["[ticket-mail] RESEND_API_KEY 未設定のため送信しませんでした"];
  return [`[ticket-mail] RESEND_API_KEY 未設定のため送信をスキップしました: ${input.subject} -> ${input.to}`, input.text];
}

/**
 * 送信の結果を、成功とみなすか。実際の送信の成功は成功。キー未設定は、開発と検証では成功扱い(ログに出す)、本番では失敗。
 * 本番でキーが未設定なのに、送信済みと記録して、管理画面に「送信しました」と出ることを防ぐ。
 */
export function isDeliveryOk(res: { sent: boolean }, env: Record<string, string | undefined> = process.env): boolean {
  return res.sent || (!env.RESEND_API_KEY && !isProductionEnv(env));
}

export function ticketOrigin() {
  return (process.env.TICKET_APP_URL ?? getBaseURL()).replace(/\/$/, "");
}

export const mailFrom = () => `IK ALUMNI CGT <${FROM_EMAIL}>`;

export async function sendMail(input: { to: string; subject: string; text: string; html?: string; preheader?: string }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    for (const line of missingKeyLogLines(input)) console.log(line);
    return { sent: false as const, error: isProductionEnv() ? "no_api_key" : undefined };
  }
  const res = await new Resend(apiKey).emails.send({
    from: mailFrom(),
    to: input.to,
    subject: input.subject,
    text: input.text,
    ...(input.html ? { html: input.html } : {}),
  });
  return { sent: !res.error, error: res.error?.message };
}

/**
 * メールの本文。text(プレーンテキスト)と html(HTML)の両方を、同じ情報で作る(Resend には両方を送る)。
 * preheader は、受信箱で件名の右に見える短い文(HTML の先頭に、非表示で入れる)。
 */
export type MailBody = { subject: string; text: string; html?: string; preheader?: string };

const SEP = "----------";

/** 件名の最大の文字数。受信箱で、重要な語(前)が読めるよう、短くする。長い公演名は、件名では省略し、本文に載せる */
export const SUBJECT_MAX = 40;
/** 件名を、最大の文字数に収める(超えたら、末尾を「…」にする) */
export function clipSubject(s: string, max = SUBJECT_MAX): string {
  const t = [...s.trim()];
  return t.length <= max ? t.join("") : `${t.slice(0, max - 1).join("")}…`;
}

/** 問い合わせ先(フッター)。設定があれば、その文章(改行を保つ)。なければ既定の文言 */
const contactFooter = (guide: string | null | undefined) =>
  guide ? `<div class="m"><b>お問い合わせ先</b><br>${nl2br(guide)}</div>` : `<div class="m">${esc(CONTACT_DEFAULT_TEXT)}</div>`;

/** 座席のラベルから、区画を除いた短い表記(例: 「1・2階 13列 13番」を「13列 13番」に) */
const shortSeat = (label: string) => label.replace(/^\S+\s+/, "");

export function verificationMail(code: string, opts?: { eventName?: string }): MailBody {
  const preheader = `確認の数字は ${code} です。10 分以内に、予約画面へ入力してください。`;
  return {
    subject: clipSubject(`【IK ALUMNI CGT】確認の数字 ${code}`),
    preheader,
    text: [
      "予約画面に、次の 6 桁の数字(確認の数字)を入力してください。",
      "",
      code,
      "",
      "有効期限は 10 分です。時間が過ぎたときは、予約画面で「もう一度送る」を押してください。",
      "",
      "この数字は、他の人に教えないでください。心当たりがないときは、このメールをそのまま削除してください(何も起こりません)。",
    ].join("\n"),
    html: layout({
      title: `確認の数字 ${code}`,
      preheader,
      eventName: opts?.eventName ? esc(opts.eventName) : undefined,
      body:
        h1("確認の数字をお知らせします") +
        p("予約画面に、次の 6 桁の数字を入力してください。") +
        bigCode(code) +
        warn("<b>有効期限は 10 分です。</b><br>時間が過ぎたときは、予約画面で「もう一度送る」を押してください。") +
        small("この数字は、他の人に教えないでください。心当たりがないときは、このメールをそのまま削除してください(何も起こりません)。"),
      footerHtml: "",
    }),
  };
}

/** 申込に含まれる公演の、メール用の 1 ブロック(公演名、日時、座席) */
export type MailPerformance = {
  title: string;
  doorsAt: Date | null;
  startsAt: Date | null;
  seatLabels: string[];
};

/** 件名と本文の見出しに使う名前。公演が 1 つならその公演名、複数ならイベント名 */
const orderTitle = (eventName: string, performances: { title: string }[]) => (performances.length === 1 ? performances[0].title : eventName);

/**
 * 予約完了メール(申込で 1 通)。冒頭に「まだチケットは発行されていません」と、次にすること(お振込み)を置く。
 * 全公演の日時と座席、合計金額、入金期限、予約番号(1 つ)、振込先(項目ごと)、振込名義の例、注記、譲渡自由、手数料、管理リンク(1 つ)を載せる。
 * このメールには、チケット(QR)のリンクを入れない。
 */
export function reservationMail(d: {
  eventName: string;
  performances: MailPerformance[];
  reservationCode: string;
  manageToken: string;
  /** 予約者が入力した、後援会に登録しているお名前 */
  applicantName: string;
  /** 申込に使った受付種別の名前 */
  phaseName: string;
  /** 申込時点の 1 枚あたりの単価(円)。0 は無料で、振込の案内を載せない */
  unitPriceYen: number;
  /** 入金期限(含まれる公演ごとの期限の最小)。支払い不要は null */
  paymentDueAt: Date | null;
  /** 振込先の口座の項目(イベントの設定)。未設定は null */
  bank?: BankInfo | null;
  /** 振込先の補足(イベントの設定。自由な文章)。未設定は null */
  paymentGuide: string | null;
  /** 問い合わせ先の案内文(イベントの設定)。未設定は null */
  contactGuide: string | null;
}): MailBody {
  const url = `${ticketOrigin()}/ticket/r/${d.manageToken}`;
  const seatCount = d.performances.reduce((n, x) => n + x.seatLabels.length, 0);
  const total = d.unitPriceYen * seatCount;
  const title = orderTitle(d.eventName, d.performances);
  const pay = d.unitPriceYen > 0;
  const example = transferNameExample(d.applicantName, d.reservationCode);
  const bank = d.bank ?? null;
  const dueShort = d.paymentDueAt ? fmtShortDateTime(d.paymentDueAt) : "";
  const subject = clipSubject(
    pay ? (d.paymentDueAt ? `【要お振込み】${fmtShortDate(d.paymentDueAt)}まで ${fmtYen(total)}` : "【IK ALUMNI CGT】お申し込みを受け付けました") : "【IK ALUMNI CGT】チケットのご予約が完了しました",
  );
  const preheader = pay
    ? `まだ、チケットは発行されていません。${fmtYen(total)}を、${dueShort ? `${dueShort} までに、` : ""}お振込みください。`
    : `ご予約が完了しました。予約番号は ${d.reservationCode} です。`;

  const text = [
    `${d.applicantName} 様`,
    "",
    pay ? `${title} のお申し込みを受け付けました。` : `ご予約ありがとうございます。${title} のご予約が完了しました。`,
    ...(pay ? ["", `【まだ、チケットは発行されていません】`, NOT_ISSUED_NOTE, "席は、それまで確保しています。"] : []),
    "",
    SEP,
    `予約番号: ${d.reservationCode}`,
    SEP,
    ...(pay
      ? [
          "",
          "【お振込みのご案内】(申込全体で、1 回のお振込みです)",
          `金額: ${fmtYen(total)}(${fmtYen(d.unitPriceYen)} x ${seatCount} 枚)`,
          `入金期限: ${fmtDateTime(d.paymentDueAt)}(日本時間)`,
          ...(bank ? ["振込先:", ...bankTextLines(bank)] : d.paymentGuide ? [] : ["振込先: 主催者からの案内をご確認ください。"]),
          ...(d.paymentGuide ? [bank ? "補足:" : "振込先:", d.paymentGuide] : []),
          `振込名義: ${example}`,
          `ご登録のお名前の最後に、予約番号 ${d.reservationCode} を付けてください。`,
          TRANSFER_NOTE_SHORT,
          TRANSFER_FALLBACK_NOTE,
          FEE_NOTE,
          "入金期限までに入金を確認できない場合は、お申し込み(申込全体)を取り消します。",
        ]
      : []),
    "",
    "【ご予約の内容】",
    `お名前: ${d.applicantName}`,
    `ご利用区分: ${d.phaseName}(${ALL_RESERVED_TEXT})`,
    ...d.performances.flatMap((x) => [`■ ${x.title}`, `開場 ${fmtDateTime(x.doorsAt)} / 開演 ${fmtDateTime(x.startsAt)}`, `座席: ${x.seatLabels.join("、")}`]),
    `合計: ${seatCount} 席`,
    ...(pay ? ["", "【このあとの流れ】", "1. 期限までに、上の振込先へお振込みください。", "2. 事務局が入金を確認します(数日かかることがあります)。", "3. チケットが、メールで届きます。当日は、スマートフォンで見せてください。"] : []),
    "",
    pay
      ? "お申し込み内容の確認と、キャンセルは、次のリンクから行えます(全公演まとめて 1 つのリンクです)。このリンクは他の人に教えないでください。"
      : "チケットの表示、共有、キャンセルは、次のリンクから行えます(全公演まとめて 1 つのリンクです)。このリンクは他の人に教えないでください。",
    url,
    "",
    TRANSFER_POLICY_TEXT,
    "",
    contactText(d.contactGuide),
    "",
    "このメールには返信できません。",
  ].join("\n");

  const bankRows = bank
    ? [
        { k: "銀行名", v: esc(bank.bankName) },
        { k: "支店名", v: esc(bank.branchName) },
        { k: "口座の種類", v: esc(ACCOUNT_TYPE_LABEL[bank.accountType]) },
        { k: "口座番号", v: esc(bank.accountNumber), big: true, mono: true },
        { k: "口座名義", v: esc(bank.accountHolder), big: true },
      ]
    : [];
  const payHtml = pay
    ? sect("お振込みのご案内") +
      small("申込全体で、1 回のお振込みです。") +
      kv([
        { k: "金額", v: `${esc(fmtYen(total))}<br><span class="m" style="font-size:14px;font-weight:normal;color:#555555;">(${esc(fmtYen(d.unitPriceYen))} x ${seatCount} 枚)</span>`, big: true },
        { k: "入金期限", v: `${esc(fmtDateTime(d.paymentDueAt))} まで<br><span class="m" style="font-size:14px;font-weight:normal;color:#555555;">(日本時間)</span>`, big: true },
        ...bankRows,
        ...(!bank && !d.paymentGuide ? [{ k: "振込先", v: "主催者からの案内をご確認ください。" }] : []),
        ...(d.paymentGuide ? [{ k: bank ? "補足" : "振込先", v: nl2br(d.paymentGuide) }] : []),
        {
          k: "振込名義",
          v: `<b>${esc(example)}</b><br><span class="m" style="font-size:14px;color:#555555;">ご登録のお名前の最後に、予約番号を付けてください。${esc(TRANSFER_NOTE_SHORT)}</span>`,
        },
      ]) +
      small(esc(TRANSFER_FALLBACK_NOTE)) +
      small(`${esc(FEE_NOTE)}入金期限までに入金を確認できないときは、お申し込み全体を取り消します。`)
    : "";
  const html = layout({
    title: pay ? "お申し込みを受け付けました" : "ご予約が完了しました",
    preheader,
    eventName: esc(d.eventName),
    body:
      h1(pay ? "お申し込みを受け付けました" : "ご予約が完了しました") +
      p(`${esc(d.applicantName)} 様`) +
      (pay ? "" : p("ご予約ありがとうございます。以下の内容で受け付けました。")) +
      (pay ? warn("<b>まだ、チケットは発行されていません。</b><br>期限までにお振込みいただき、入金を確認できたら、チケットをメールでお送りします。席は、それまで確保しています。") : "") +
      codeBox("予約番号", d.reservationCode) +
      payHtml +
      sect("ご予約の内容") +
      kv([
        ...d.performances.flatMap((x) => [
          { k: "公演", v: esc(x.title) },
          { k: "開場・開演", v: `${esc(fmtDateTime(x.doorsAt))} 開場<br>${esc(fmtDateTime(x.startsAt))} 開演` },
          { k: "座席", v: x.seatLabels.map(esc).join("<br>") },
        ]),
        { k: "お名前", v: `${esc(d.applicantName)}<br><span class="m" style="font-size:14px;color:#555555;">${esc(d.phaseName)}(${esc(ALL_RESERVED_TEXT)})</span>` },
      ]) +
      (pay ? sect("このあとの流れ") + steps(["期限までに、上の振込先へお振込みください。", "事務局が入金を確認します(数日かかることがあります)。", "チケットが、メールで届きます。当日は、スマートフォンで見せてください。"]) : "") +
      btn2(pay ? "お申し込み内容の確認・キャンセル" : "チケットの表示・キャンセル", url) +
      small("上のリンクは、キャンセルができます。他の人に教えないでください。") +
      small(esc(TRANSFER_POLICY_TEXT)),
    footerHtml: contactFooter(d.contactGuide),
  });
  return { subject, text, html, preheader };
}

/**
 * チケット発行のメール(管理者が入金を確認したときに、申込で 1 通)。
 * 全公演の座席ごとの電子チケット(QR)を、大きなボタンのリンクで載せる(QR の画像は入れない)。
 * 予約の管理リンク(キャンセルができる)は、誤操作と漏えいを避けるため載せない(予約完了メールだけ)。
 */
export function paymentConfirmedMail(d: {
  eventName: string;
  hallName: string;
  reservationCode: string;
  phaseName: string;
  performances: {
    title: string;
    description: string | null;
    doorsAt: Date | null;
    startsAt: Date | null;
    endsAt: Date | null;
    tickets: { label: string; token: string }[];
  }[];
  contactGuide: string | null;
}): MailBody {
  const title = orderTitle(d.eventName, d.performances);
  const only = d.performances[0];
  const sub =
    d.performances.length === 1
      ? only.startsAt ?? only.doorsAt
        ? `${fmtShortDateTime(only.startsAt ?? only.doorsAt)} 公演`
        : only.title
      : `(全 ${d.performances.length} 公演)`;
  const subject = clipSubject(`【IK ALUMNI CGT】チケット発行 ${sub}`);
  const preheader = "入場に使う QR コードのチケットです。当日は、下のボタンから開いてください。";
  const ticketUrl = (token: string) => `${ticketOrigin()}/ticket/t/${token}`;
  const text = [
    `${title} のご入金を確認し、チケットを発行しました。ありがとうございます。`,
    "当日は、座席ごとのチケット(QR コード)を、入口でお見せください。",
    "",
    `予約番号: ${d.reservationCode}`,
    `ご利用区分: ${d.phaseName}`,
    `イベント: ${d.eventName}`,
    `会場: ${d.hallName}`,
    ...d.performances.flatMap((x) => [
      "",
      SEP,
      `■ ${x.title}`,
      `日付: ${fmtShortDate(x.startsAt ?? x.doorsAt)}`,
      `開場: ${fmtDateTime(x.doorsAt)}`,
      `開演: ${fmtDateTime(x.startsAt)}`,
      `終演予定: ${fmtDateTime(x.endsAt)}`,
      ...(x.description ? [x.description] : []),
      "",
      "【チケット(座席ごと)】",
      ...x.tickets.flatMap((t) => [t.label, ticketUrl(t.token), ""]),
    ]),
    "当日の前に、1 度、チケットを開いてみてください。「ホーム画面に追加」するか、スクリーンショットを撮っておくと、電波が弱い会場でも安心です。",
    "",
    TRANSFER_POLICY_TEXT,
    "",
    contactText(d.contactGuide),
    "",
    "このメールには返信できません。",
  ].join("\n");
  const html = layout({
    title: "チケットを発行しました",
    preheader,
    eventName: esc(d.eventName),
    body:
      h1("チケットを発行しました") +
      p("ご入金を確認しました。ありがとうございます。当日は、<b>座席ごとのチケット(QR コード)</b>を、入口でお見せください。") +
      codeBox("予約番号", d.reservationCode) +
      d.performances
        .map(
          (x) =>
            sect(esc(x.title)) +
            kv([
              { k: "日時", v: `${esc(fmtShortDate(x.startsAt ?? x.doorsAt))}<br>${esc(fmtTime(x.doorsAt))} 開場 / ${esc(fmtTime(x.startsAt))} 開演` },
              { k: "会場", v: esc(d.hallName) },
              ...(x.description ? [{ k: "案内", v: nl2br(x.description) }] : []),
            ]) +
            x.tickets
              .map((t) => `<p class="t" style="margin:16px 0 0 0;font-size:16px;font-weight:bold;">${esc(t.label)}</p>` + btn(`チケットを開く(${esc(shortSeat(t.label))})`, ticketUrl(t.token)))
              .join(""),
        )
        .join("") +
      warn("<b>当日の前に、1 度開いてみてください。</b><br>画面を「ホーム画面に追加」するか、スクリーンショットを撮っておくと、電波が弱い会場でも安心です。") +
      small(esc(TRANSFER_POLICY_TEXT)) +
      small("このメールには、お申し込みのキャンセルができるリンクは入っていません。"),
    footerHtml: contactFooter(d.contactGuide),
  });
  return { subject, text, html, preheader };
}

/** 管理者による取り消しの通知(申込で 1 通。公演ごとの座席を載せる) */
export function adminCancelMail(d: {
  title: string;
  reservationCode: string;
  performances: { title: string; seatLabels: string[] }[];
  eventName?: string;
  contactGuide?: string | null;
}): MailBody {
  const preheader = "次の座席のご予約を、主催者が取り消しました。この座席のチケットは、入場に使えません。";
  const text = [
    `${d.title} の次の座席のご予約が、主催者により取り消されました。`,
    "",
    `予約番号: ${d.reservationCode}`,
    ...d.performances.map((x) => `取り消された座席(${x.title}): ${x.seatLabels.join("、")}`),
    "",
    "【この座席のチケットは、入場に使えません】",
    "ご不明な点は、下のお問い合わせ先まで、ご連絡ください。",
    "",
    contactText(d.contactGuide),
    "",
    "このメールには返信できません。",
  ].join("\n");
  const html = layout({
    title: "ご予約が取り消されました",
    preheader,
    eventName: d.eventName ? esc(d.eventName) : undefined,
    body:
      h1("ご予約が取り消されました") +
      p("主催者により、次の座席のご予約が取り消されました。") +
      kv([
        { k: "予約番号", v: esc(d.reservationCode), big: true, mono: true },
        ...d.performances.flatMap((x) => [
          { k: "公演", v: esc(x.title) },
          { k: "取り消された座席", v: x.seatLabels.map(esc).join("<br>") },
        ]),
      ]) +
      warn("<b>この座席のチケットは、入場に使えません。</b><br>") +
      p("ご不明な点は、下のお問い合わせ先まで、ご連絡ください。"),
    footerHtml: contactFooter(d.contactGuide),
  });
  return { subject: clipSubject("【IK ALUMNI CGT】ご予約が取り消されました"), text, html, preheader };
}

/** 前日のリマインド(申込ごとに 1 通。座席ごとのチケットのボタン) */
export function reminderMail(d: {
  performanceTitle: string;
  doorsAt: Date | null;
  startsAt: Date | null;
  tickets: { label: string; token: string }[];
  eventName?: string;
  hallName?: string;
  contactGuide?: string | null;
}): MailBody {
  const when = fmtShortDateTime(d.startsAt);
  const preheader = `明日、${when} 開演です。チケットは、下のボタンから、開けます。`;
  const ticketUrl = (token: string) => `${ticketOrigin()}/ticket/t/${token}`;
  const text = [
    `${d.performanceTitle} は、明日開催です。`,
    "",
    `開場: ${fmtDateTime(d.doorsAt)}`,
    `開演: ${fmtDateTime(d.startsAt)}`,
    ...(d.hallName ? [`会場: ${d.hallName}`] : []),
    "",
    "【チケット(座席ごとの QR コード)】",
    ...d.tickets.flatMap((t) => [t.label, ticketUrl(t.token), ""]),
    "入口で、QR コードをお見せください。",
    "キャンセルは、予約完了メールのリンクから行えます(締切までの間)。",
    "",
    contactText(d.contactGuide),
    "",
    "このメールには返信できません。",
  ].join("\n");
  const html = layout({
    title: "明日開催です",
    preheader,
    eventName: d.eventName ? esc(d.eventName) : undefined,
    body:
      h1("明日開催です") +
      p(`<b>${esc(d.performanceTitle)}</b>は、明日です。お待ちしております。`) +
      kv([
        { k: "開場", v: esc(fmtTime(d.doorsAt)), big: true },
        { k: "開演", v: esc(fmtTime(d.startsAt)), big: true },
        ...(d.hallName ? [{ k: "会場", v: esc(d.hallName) }] : []),
      ]) +
      sect("チケット(座席ごと)") +
      d.tickets.map((t) => `<p class="t" style="margin:16px 0 0 0;font-size:16px;font-weight:bold;">${esc(t.label)}</p>` + btn(`チケットを開く(${esc(shortSeat(t.label))})`, ticketUrl(t.token))).join("") +
      small("入口で、QR コードをお見せください。キャンセルは、予約完了のメールのリンクから、締切までお手続きできます。"),
    footerHtml: contactFooter(d.contactGuide),
  });
  return { subject: clipSubject(`【IK ALUMNI CGT】明日の公演のチケット ${when}`), text, html, preheader };
}

/** 管理者が書く一斉案内(件名と本文は、管理者の入力。本文は改行を保って表示する。HTML はエスケープする) */
export function announcementMail(d: { subject: string; body: string; eventName?: string; contactGuide?: string | null }): MailBody {
  const fullSubject = d.subject.trim();
  const subject = clipSubject(`【IK ALUMNI CGT】${fullSubject}`);
  const body = d.body.trim();
  const preheader = body.replace(/\s+/g, " ").slice(0, 60);
  const text = [`【主催者からのお知らせ】`, fullSubject, "", body, "", contactText(d.contactGuide), "", "このメールには返信できません。"].join("\n");
  const html = layout({
    title: fullSubject,
    preheader,
    eventName: d.eventName ? esc(d.eventName) : undefined,
    body:
      warn("<b>主催者からのお知らせです</b>") +
      h1(esc(fullSubject)) +
      `<div class="t" style="border-left:4px solid #d7000f;padding:4px 0 4px 12px;margin:0 0 16px 0;font-size:16px;line-height:1.8;">${nl2br(body)}</div>`,
    footerHtml: contactFooter(d.contactGuide),
  });
  return { subject, text, html, preheader };
}
