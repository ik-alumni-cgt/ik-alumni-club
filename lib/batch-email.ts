import { Resend } from "resend";

const FROM_EMAIL = process.env.FROM_EMAIL || "noreply@example.com";
const FROM_NAME = process.env.FROM_NAME || "IK ALUMNI CLUB";
const BATCH_SIZE = 100;

// サイトで公開している問い合わせ窓口。返信と配信停止の依頼の受け先
const CONTACT_EMAIL = "cgt.ik.est2022@gmail.com";
const UNSUBSCRIBE_URL = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("配信停止の希望")}`;

const FOOTER_HTML = `
<hr style="border: none; border-top: 1px solid #e0e0e0; margin: 30px 0 16px;">
<p style="font-size: 12px; color: #666666; line-height: 1.6;">
  IK ALUMNI CLUB から会員の皆さまへお送りしています。<br>
  このようなお知らせの配信停止をご希望の方は、<a href="${UNSUBSCRIBE_URL}" style="color: #666666;">こちらからメールでご連絡ください</a>。
</p>`;

const FOOTER_TEXT = [
  "----------",
  "IK ALUMNI CLUB から会員の皆さまへお送りしています。",
  `このようなお知らせの配信停止をご希望の方は、件名を「配信停止の希望」として ${CONTACT_EMAIL} までご連絡ください。`,
].join("\n");

const HTML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": " ",
};

const decodeEntities = (value: string) =>
  value.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (entity) => HTML_ENTITIES[entity]);

// エディタ（Tiptap StarterKit）が出力する HTML から、テキスト版の本文を作る
function htmlToText(html: string): string {
  // 開いているリスト。ol は次の番号、ul は null
  const lists: (number | null)[] = [];
  let link: { href: string; start: number } | null = null;
  let text = "";

  for (const token of html.split(/(<[^>]+>)/)) {
    const tag = /^<(\/?)([a-z0-9]+)/i.exec(token);
    if (!tag) {
      text += token;
      continue;
    }

    const isClosing = tag[1] === "/";
    const name = tag[2].toLowerCase();

    if (name === "a") {
      if (!isClosing) {
        const href = /\shref="([^"]*)"/i.exec(token)?.[1];
        link = href ? { href, start: text.length } : null;
      } else if (link) {
        const label = text.slice(link.start);
        if (label !== link.href && `mailto:${label}` !== link.href) {
          text += ` (${link.href})`;
        }
        link = null;
      }
    } else if (name === "ul" || name === "ol") {
      if (isClosing) {
        lists.pop();
        text += "\n";
      } else {
        if (lists.length > 0) text += "\n";
        lists.push(name === "ol" ? Number(/\sstart="(\d+)"/i.exec(token)?.[1] ?? 1) : null);
      }
    } else if (name === "li" && !isClosing) {
      const number = lists[lists.length - 1];
      text += "  ".repeat(Math.max(lists.length - 1, 0));
      if (typeof number === "number") {
        text += `${number}. `;
        lists[lists.length - 1] = number + 1;
      } else {
        text += "- ";
      }
    } else if (name === "br") {
      text += "\n";
    } else if (name === "hr") {
      text += "----------\n\n";
    } else if (isClosing && /^(p|h[1-6])$/.test(name)) {
      text += lists.length > 0 ? "\n" : "\n\n";
    }
  }

  return decodeEntities(text)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function getResendClient() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn("RESEND_API_KEY is not set. Batch email sending will be disabled.");
    return null;
  }
  return new Resend(apiKey);
}

type BatchEmailRecipient = {
  memberId: string;
  email: string;
};

type BatchEmailResult = {
  email: string;
  memberId: string;
  status: "success" | "failed";
  errorMessage?: string;
};

export async function sendBatchEmails(params: {
  recipients: BatchEmailRecipient[];
  subject: string;
  html: string;
}): Promise<BatchEmailResult[]> {
  const { recipients, subject, html } = params;
  const resend = getResendClient();

  if (!resend) {
    console.log("=".repeat(50));
    console.log("Batch Email (Development Mode)");
    console.log("=".repeat(50));
    console.log(`Subject: ${subject}`);
    console.log(`Recipients: ${recipients.length}`);
    recipients.forEach((r) => console.log(`  - ${r.email} (${r.memberId})`));
    console.log("=".repeat(50));

    return recipients.map((r) => ({
      email: r.email,
      memberId: r.memberId,
      status: "success" as const,
    }));
  }

  const results: BatchEmailResult[] = [];
  const htmlWithFooter = `${html}${FOOTER_HTML}`;
  const text = `${htmlToText(html)}\n\n${FOOTER_TEXT}`;

  // 100件ずつチャンクに分割
  for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
    const chunk = recipients.slice(i, i + BATCH_SIZE);
    const emails = chunk.map((r) => ({
      from: `${FROM_NAME} <${FROM_EMAIL}>`,
      to: r.email,
      replyTo: CONTACT_EMAIL,
      subject,
      html: htmlWithFooter,
      text,
      headers: { "List-Unsubscribe": `<${UNSUBSCRIBE_URL}>` },
    }));

    try {
      const { data, error } = await resend.batch.send(emails);

      if (error) {
        // バッチ全体がエラーの場合、チャンク内全員を失敗に
        for (const r of chunk) {
          results.push({
            email: r.email,
            memberId: r.memberId,
            status: "failed",
            errorMessage: error.message,
          });
        }
        continue;
      }

      // 各メールの結果をマッピング
      if (data?.data) {
        for (let j = 0; j < chunk.length; j++) {
          const recipient = chunk[j];
          const emailResult = data.data[j];

          if (emailResult?.id) {
            results.push({
              email: recipient.email,
              memberId: recipient.memberId,
              status: "success",
            });
          } else {
            results.push({
              email: recipient.email,
              memberId: recipient.memberId,
              status: "failed",
              errorMessage: "No email ID returned",
            });
          }
        }
      }
    } catch (err) {
      // 予期しないエラーの場合、チャンク内全員を失敗に
      const message = err instanceof Error ? err.message : "Unknown error";
      for (const r of chunk) {
        results.push({
          email: r.email,
          memberId: r.memberId,
          status: "failed",
          errorMessage: message,
        });
      }
    }
  }

  return results;
}
