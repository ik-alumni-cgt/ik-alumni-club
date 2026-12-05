import fontkit from "@pdf-lib/fontkit";
import { PDFDocument } from "pdf-lib";
import { loadFontBytes } from "./fonts";
import { rgb } from "pdf-lib";
import { qrPath } from "./qr";
import { DEFAULT_TEMPLATE_ID, PAPER_TEMPLATES } from "./templates";
import { PAPER_HEIGHT_PT, PAPER_WIDTH_PT, type PaperTicketData } from "./types";

export const PAPER_MAX_TICKETS = 500;

/** 制御文字を除き、フォントにない文字は「?」に置き換える(PDF の作成が、特殊な文字で止まらないようにする) */
export function makeTextCleaner(supported: Set<number>) {
  return (text: string) =>
    [...text]
      .map((ch) => {
        const cp = ch.codePointAt(0)!;
        if (cp < 0x20 || cp === 0x7f) return "";
        if (cp === 0x20 || supported.has(cp)) return ch;
        return supported.has(0x3f) ? "?" : "";
      })
      .join("");
}

/**
 * 紙のチケットの PDF を作る。1 ページ = 1 席。大きさはテンプレートで決まる(標準は 210 x 74 mm)。DB を使わない純粋な関数(中身はデータで受け取る)。
 * フォントは 1 回だけ埋め込み(ページ数に関わらず、約 2.7 MB)、QR は席ごとに図形で描く。500 席まで。
 */
export async function renderPaperTicketPdf(tickets: PaperTicketData[], opts: { templateId?: string; title?: string } = {}): Promise<Uint8Array> {
  if (tickets.length > PAPER_MAX_TICKETS) throw new Error(`一度に作れるのは ${PAPER_MAX_TICKETS} 席までです`);
  const template = PAPER_TEMPLATES[opts.templateId ?? DEFAULT_TEMPLATE_ID];
  if (!template) throw new Error(`テンプレートがありません: ${opts.templateId}`);

  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(opts.title ?? "チケット");
  doc.setCreator("IK ALUMNI CGT チケット");
  doc.setProducer("IK ALUMNI CGT チケット");
  const bytes = await loadFontBytes();
  // pdf-lib の実行時のサブセット(subset: true)は、Noto Sans JP で文字が欠ける(検証済み)ため使わない。
  // 代わりに、同梱のフォント自体を、JIS X 0208 + ASCII に絞った(事前のサブセット)ものにして、そのまま埋め込む。フォントの埋め込みは、PDF ごとに 1 回(2 書体)
  const bold = await doc.embedFont(bytes.bold, { subset: false });
  const regular = template.boldOnly ? bold : await doc.embedFont(bytes.regular, { subset: false });
  const fonts = { regular, bold, clean: makeTextCleaner(new Set(regular.getCharacterSet())) };

  const width = template.size?.width ?? PAPER_WIDTH_PT;
  const height = template.size?.height ?? PAPER_HEIGHT_PT;
  // 背景は、1 回だけ埋め込み、全ページで使い回す

  // QR の図形は、席ごとに作る(同じ URL は 1 回だけ)
  const paths = new Map<string, ReturnType<typeof qrPath>>();

  for (const t of tickets) {
    const page = doc.addPage([width, height]);
    if (!paths.has(t.url)) paths.set(t.url, qrPath(t.url));
    const qr = paths.get(t.url)!;
    const drawQr = (x: number, y: number, size: number, opacity?: number) =>
      page.drawSvgPath(qr.path, { x, y: y + size, scale: size / qr.modules, color: rgb(0, 0, 0), borderWidth: 0, opacity });
    template.draw({ page, fonts, drawQr, width, height }, t);
  }
  return doc.save();
}
