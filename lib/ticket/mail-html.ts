import { getBaseURL } from "@/lib/get-base-url";

/**
 * HTML メールの共通の部品(文字列を返す関数)。
 * - 1 カラム、最大幅 600px、テーブルレイアウト、インライン CSS、システムフォント、本文 16px 以上、外部の画像なし。
 * - ダークモードは、メールソフトが対応する範囲で(prefers-color-scheme)。ボタンは、反転しても読める色。
 * - ユーザーが入力した文字(お名前、案内文、一斉案内の本文など)は、必ず esc() / nl2br() を通す。URL は href() で、http(s) だけを属性に出す。
 */

const F = "'Helvetica Neue',Arial,'Hiragino Kaku Gothic ProN','Hiragino Sans',Meiryo,sans-serif";
/** サイトの差し色(赤) */
const RED = "#d7000f";
const MONO = "'SF Mono',Menlo,Consolas,monospace";

/** HTML の文字として安全にする(& < > " ')。属性の値にも使える */
export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** 改行を保って表示する(エスケープしてから、改行を <br> にする) */
export function nl2br(s: string): string {
  return esc(s.replace(/\r\n?/g, "\n")).replace(/\n/g, "<br>");
}

/** href に入れる URL。http(s) 以外は、リンクにしない(#)。属性として安全にして返す */
export function href(url: string): string {
  return /^https?:\/\//i.test(url) ? esc(url) : "#";
}

export const h1 = (t: string) => `<h1 class="t" style="margin:0 0 24px 0;font-size:20px;line-height:1.5;letter-spacing:0.08em;text-align:center;color:#111111;">${t}</h1>`;
export const p = (t: string, st = "") => `<p class="t" style="margin:0 0 16px 0;font-size:16px;line-height:1.7;color:#111111;${st}">${t}</p>`;
export const small = (t: string) => `<p class="m" style="margin:0 0 12px 0;font-size:14px;line-height:1.7;color:#555555;">${t}</p>`;
export const sect = (t: string) => `<h2 class="t" style="margin:32px 0 12px 0;padding-bottom:8px;font-size:15px;line-height:1.5;letter-spacing:0.15em;color:#111111;border-bottom:2px solid ${RED};">${t}</h2>`;

/** 主なボタン(52px 以上のリンク)。ボタンが表示されないときの URL も、下に併記する */
export function btn(label: string, url: string): string {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0;"><tr><td align="center" bgcolor="${RED}" style="background:${RED};border-radius:4px;">` +
    `<a href="${href(url)}" style="display:block;padding:16px 20px;font-size:18px;line-height:1.4;font-weight:bold;color:#ffffff;text-decoration:none;font-family:${F};">${label}</a></td></tr></table>` +
    urlNote(url)
  );
}

/** 副ボタン(白地に黒枠。48px 以上) */
export function btn2(label: string, url: string): string {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0;"><tr><td align="center" style="border:1px solid #111111;border-radius:4px;">` +
    `<a href="${href(url)}" class="t" style="display:block;padding:13px 20px;font-size:16px;line-height:1.4;font-weight:bold;color:#111111;text-decoration:none;font-family:${F};">${label}</a></td></tr></table>` +
    urlNote(url)
  );
}

const urlNote = (url: string) =>
  `<p class="m" style="margin:0 0 16px 0;font-size:12px;line-height:1.6;color:#888888;word-break:break-all;">ボタンが表示されないときは、次の URL をブラウザに貼り付けてください。<br>${esc(url)}</p>`;

/** 注意の帯(琥珀色。あなたの操作が必要、期限、制限など) */
export const warn = (html: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;"><tr><td class="warn" style="background:#fffbeb;border:1px solid #b45309;border-radius:8px;padding:14px 16px;font-size:16px;line-height:1.7;color:#78350f;">${html}</td></tr></table>`;

/** 項目名と値の表。値は、呼び出し側で esc() 済みの HTML を渡す。big は大きく太く表示する */
export function kv(rows: { k: string; v: string; big?: boolean; mono?: boolean }[]): string {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;border-top:1px solid #eeeeee;">` +
    rows
      .map(
        (r) =>
          `<tr><td class="m" valign="top" width="96" style="padding:10px 8px 10px 0;border-bottom:1px solid #eeeeee;font-size:14px;line-height:1.6;color:#555555;">${r.k}</td>` +
          `<td class="t" valign="top" style="padding:10px 0;border-bottom:1px solid #eeeeee;font-size:${r.big ? 20 : 16}px;line-height:1.6;color:#111111;${r.big ? "font-weight:bold;" : ""}${r.mono ? `font-family:${MONO};letter-spacing:1px;` : ""}">${r.v}</td></tr>`,
      )
      .join("") +
    `</table>`
  );
}

/** 予約番号の枠(大きな等幅の文字) */
export const codeBox = (label: string, c: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;"><tr><td class="card" align="center" style="border:2px solid #111111;border-radius:8px;padding:16px 8px;"><div class="m" style="font-size:14px;color:#555555;">${esc(label)}</div><div class="code t" style="font-family:${MONO};font-size:36px;line-height:1.3;letter-spacing:6px;font-weight:bold;color:#111111;">${esc(c)}</div></td></tr></table>`;

/** 確認の数字の枠(さらに大きく) */
export const bigCode = (c: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;"><tr><td class="card" align="center" style="border:2px solid #111111;border-radius:8px;padding:20px 8px;"><div class="code t" style="font-family:${MONO};font-size:44px;line-height:1.3;letter-spacing:8px;font-weight:bold;color:#111111;">${esc(c)}</div></td></tr></table>`;

/** 番号つきの手順 */
export function steps(items: string[]): string {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;">` +
    items
      .map(
        (t, i) =>
          `<tr><td valign="top" width="32" style="padding:6px 0;"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="${RED}" width="26" height="26" style="background:${RED};border-radius:13px;color:#ffffff;font-size:14px;font-weight:bold;line-height:26px;">${i + 1}</td></tr></table></td>` +
          `<td class="t" style="padding:6px 0;font-size:16px;line-height:1.7;color:#111111;">${t}</td></tr>`,
      )
      .join("") +
    `</table>`
  );
}

/** メール全体の枠。IK のサイトのメール(白地、ロゴ、赤の区切り線)に合わせる。eventName と footerHtml は、呼び出し側で esc() 済みの HTML。preheader は生の文字列(ここでエスケープする) */
export function layout(d: { title: string; preheader: string; eventName?: string; body: string; footerHtml: string }): string {
  const pre = esc(d.preheader);
  const site = getBaseURL().replace(/\/$/, "");
  const assets = (process.env.TICKET_APP_URL ?? site).replace(/\/$/, "");
  return `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(d.title)}</title>
<style>
body{margin:0;padding:0;background:#f4f4f4}
a{color:${RED}}
@media (max-width:620px){.wrap{width:100%!important}.pad{padding-left:16px!important;padding-right:16px!important}.code{font-size:32px!important;letter-spacing:4px!important}}
</style></head>
<body style="margin:0;padding:0;background:#f4f4f4;font-family:${F};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px;">${pre}&#8199;&zwnj;&nbsp;&#8199;&zwnj;&nbsp;&#8199;&zwnj;&nbsp;&#8199;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f4;"><tr><td align="center" style="padding:16px 8px;">
<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:#ffffff;font-family:${F};">
<tr><td class="pad" align="center" style="padding:28px 24px 20px 24px;border-bottom:2px solid ${RED};">
<img src="${esc(assets)}/email/ticket-logo.png" alt="IK ALUMNI CGT" width="320" style="display:block;width:320px;max-width:100%;height:auto;border:0;">${d.eventName ? `\n<div style="margin-top:14px;font-size:15px;line-height:1.5;color:#111111;font-weight:bold;">${d.eventName}</div>` : ""}</td></tr>
<tr><td class="pad" style="padding:28px 24px 8px 24px;font-size:16px;line-height:1.7;color:#111111;">
${d.body}
</td></tr>
<tr><td class="pad" style="padding:16px 24px 28px 24px;border-top:1px solid #eeeeee;font-size:14px;line-height:1.7;color:#555555;">
${d.footerHtml}
<div style="margin-top:12px;font-size:12px;color:#999999;text-align:center;">このメールに心当たりがない場合は、お手数ですが破棄してください。<br>このメールは自動送信されています。返信いただいてもお答えできませんのでご了承ください。<br><a href="${href(`${site}/contact`)}" style="color:${RED};">お問い合わせフォーム</a></div></td></tr>
</table></td></tr></table></body></html>`;
}
