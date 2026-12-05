import type { PDFFont } from "pdf-lib";

/** 幅に収まる大きさ(最大 max から min まで縮める)。min でも収まらないときは min を返す(呼び出し側で折り返す) */
export function fitSize(font: PDFFont, text: string, max: number, min: number, width: number) {
  const w = font.widthOfTextAtSize(text, max);
  if (w <= width) return max;
  return Math.max(min, (max * width) / w);
}

/** 幅に収まるよう、文字単位で折り返す(日本語は、単語の区切りがないため)。最大 maxLines 行で、あふれた分は、末尾を「…」にする */
export function wrapText(font: PDFFont, text: string, size: number, width: number, maxLines: number) {
  const lines: string[] = [];
  let cur = "";
  for (const ch of [...text]) {
    if (font.widthOfTextAtSize(cur + ch, size) > width && cur) {
      lines.push(cur);
      cur = ch;
    } else cur += ch;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last && font.widthOfTextAtSize(`${last}…`, size) > width) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last}…`;
    return kept;
  }
  return lines;
}
