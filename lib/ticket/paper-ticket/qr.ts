import { createHash } from "node:crypto";
import QRCode from "qrcode";

/** QR コードの余白(モジュール数)。紙は白なので、画像の内側の余白は 2 モジュール(周りの白地と合わせて、十分な余白になる) */
export const QR_MARGIN = 2;

/**
 * QR コードを、1 つの塗りつぶしの図形(SVG のパス)にする。単位は、1 モジュール = 1。横に並んだ黒を 1 つの長方形にまとめる。
 * QR の行列は、導入済みの qrcode(誤り訂正 M)で作る。紙の QR も、チケット画面の URL と同じ形式(受付で、同じ仕組みで読める)。
 * 画像(PNG)ではなく、図形にした理由: 印刷で輪郭がにじまず、500 席でも速く(画像の埋め込みは、500 席で約 9 秒かかった)、ファイルも小さいため。
 */
export function qrPath(url: string): { path: string; modules: number } {
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  let path = "";
  for (let y = 0; y < n; y++) {
    let x = 0;
    while (x < n) {
      if (!qr.modules.get(y, x)) {
        x++;
        continue;
      }
      let len = 1;
      while (x + len < n && qr.modules.get(y, x + len)) len++;
      path += `M${x + QR_MARGIN} ${y + QR_MARGIN}h${len}v1h-${len}z`;
      x += len;
    }
  }
  return { path, modules: n + QR_MARGIN * 2 };
}

/**
 * 確保席の予約番号(数字 8 桁)。紙に印字し、QR が読めないときは、受付で、この番号から席を探す。
 * トークンの SHA-256 から計算する(DB に持たない)。トークンそのものは、この番号から復元できない。
 * まれに他の番号と重なっても、受付では、当てはまる席をすべて出して、スタッフが席を見て選ぶ。
 */
export function ticketNumber(token: string): string {
  const n = parseInt(createHash("sha256").update(token).digest("hex").slice(0, 12), 16) % 100_000_000;
  return String(n).padStart(8, "0");
}
