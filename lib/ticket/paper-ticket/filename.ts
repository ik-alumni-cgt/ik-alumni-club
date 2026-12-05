/** ファイル名に使えない文字(パスの区切り、予約文字、制御文字)を除く。スペースは「-」にする */
export function safeFilePart(s: string, max = 40) {
  return [...s.normalize("NFKC").replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, " ").trim().replace(/\s+/g, "-")].slice(0, max).join("").replace(/^[.-]+|[.-]+$/g, "");
}

const jstYmd = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" });

/**
 * PDF のファイル名。日本語の名前(チケット-公演名-ラベル-作成日.pdf)と、ASCII だけの代わりの名前(tickets-作成日.pdf)。
 * 作成日は、日本時間の YYYYMMDD。
 */
export function paperFileName(parts: { performanceTitle: string; labelName: string | null; now?: Date }) {
  const ymd = jstYmd.format(parts.now ?? new Date()).replaceAll("-", "");
  const name = ["チケット", safeFilePart(parts.performanceTitle), parts.labelName ? safeFilePart(parts.labelName, 20) : "", ymd].filter(Boolean).join("-");
  return { utf8: `${name}.pdf`, ascii: `tickets-${ymd}.pdf` };
}

/** Content-Disposition の値(日本語名は RFC 5987 の filename*。ASCII の代わりの名前つき) */
export function contentDisposition(disposition: "inline" | "attachment", file: { utf8: string; ascii: string }) {
  const enc = encodeURIComponent(file.utf8).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${disposition}; filename="${file.ascii}"; filename*=UTF-8''${enc}`;
}
