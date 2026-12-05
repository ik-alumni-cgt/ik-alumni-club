import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * 同梱の日本語フォント(Noto Sans JP。SIL Open Font License 1.1。JIS X 0208 の範囲と ASCII に絞ったサブセット)。
 * 場所: lib/ticket/paper-ticket/fonts/(OFL.txt に、ライセンスの全文)。サーバーレス環境でも読めるよう、next.config.ts の outputFileTracingIncludes で同梱する。
 * PDF には、このフォントを、そのまま埋め込む(pdf-lib の実行時のサブセットは、このフォントで文字が欠けるため使えない。render.ts を参照)。
 * 事前のサブセットの作り方: fontTools.subset で、cp932 の全文字 + ASCII + 半角カナ + 記号を指定し、GSUB/GPOS/hinting を落とした(約 2.3 MB x 2)。
 */
const DIR = ["lib", "ticket", "paper-ticket", "fonts"];

let cache: Promise<{ regular: Uint8Array; bold: Uint8Array }> | null = null;

export function loadFontBytes() {
  cache ??= Promise.all([readFile(path.join(process.cwd(), ...DIR, "NotoSansJP-Regular-subset.ttf")), readFile(path.join(process.cwd(), ...DIR, "NotoSansJP-Bold-subset.ttf"))])
    .then(([regular, bold]) => ({ regular: new Uint8Array(regular), bold: new Uint8Array(bold) }))
    .catch((e) => {
      cache = null;
      throw new Error(`日本語フォントを読めません(${e instanceof Error ? e.message : String(e)})`);
    });
  return cache;
}
