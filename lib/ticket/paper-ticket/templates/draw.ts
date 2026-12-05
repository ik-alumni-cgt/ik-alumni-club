import { rgb, type PDFFont, type PDFPage } from "pdf-lib";

type Color = { r: number; g: number; b: number };
export const gray = (v: number): Color => ({ r: v, g: v, b: v });
const col = (c: Color) => rgb(c.r, c.g, c.b);

export function drawText(page: PDFPage, font: PDFFont, text: string, x: number, y: number, size: number, o: { color: Color; opacity?: number }) {
  page.drawText(text, { x, y, size, font, color: col(o.color), opacity: o.opacity });
}

export function drawRect(page: PDFPage, x: number, y: number, w: number, h: number, o: { fill?: Color; border?: Color; borderWidth?: number }) {
  page.drawRectangle({ x, y, width: w, height: h, color: o.fill ? col(o.fill) : undefined, borderColor: o.border ? col(o.border) : undefined, borderWidth: o.border ? (o.borderWidth ?? 1) : 0 });
}

export function line(page: PDFPage, x1: number, y1: number, x2: number, y2: number, o: { color: Color; thickness?: number; opacity?: number }) {
  page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, color: col(o.color), thickness: o.thickness ?? 1, opacity: o.opacity });
}

export function dashedLine(page: PDFPage, x1: number, y1: number, x2: number, y2: number, color: Color) {
  page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, color: col(color), thickness: 0.75, dashArray: [4, 3] });
}
