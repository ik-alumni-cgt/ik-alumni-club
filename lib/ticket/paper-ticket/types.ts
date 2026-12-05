import type { PDFFont, PDFPage } from "pdf-lib";

/** 紙のチケットの大きさ: 横長の基本のチケットサイズ(210 x 74 mm。A4 を 4 等分した大きさ)。単位は pt(1 pt = 1/72 インチ) */
export const mmToPt = (mm: number) => (mm * 72) / 25.4;
export const PAPER_WIDTH_PT = mmToPt(210); // 595.28
export const PAPER_HEIGHT_PT = mmToPt(74); // 209.76

/**
 * 1 ページ(1 席)に載せる内容。見た目に関わらない「中身」だけ。
 * 宛名(お名前)は持たない(印字しない)。トークンそのものは載せず、QR の内容(url)と、確保席の予約番号(ticketNumber)だけを持つ。
 */
export type PaperTicketData = {
  eventName: string;
  performanceTitle: string;
  doorsAt: Date | string | null;
  startsAt: Date | string | null;
  venueName: string;
  /** 席の表記(例: 1・2階 10列 5番) */
  seatText: string;
  /** ラベル(VIP など)。未指定は null */
  labelName: string | null;
  /** 確保席の予約番号(数字 8 桁)。トークンから作る */
  ticketNumber: string;
  /** QR コードの内容(チケット画面の URL) */
  url: string;
  /** 取り消し済み(確認用に含めるときだけ true。斜線と「無効」を入れる) */
  cancelled?: boolean;
};

export type TemplateFonts = {
  regular: PDFFont;
  bold: PDFFont;
  /** フォントが持つ文字だけにそろえる(持たない文字は、描画でエラーにならないよう、置き換える) */
  clean: (text: string) => string;
};

export type TemplateContext = {
  page: PDFPage;
  fonts: TemplateFonts;
  /** QR コードを描く(左下の x, y と、一辺の大きさ size。余白を含む。opacity は、取り消し済みの薄い表示用) */
  drawQr: (x: number, y: number, size: number, opacity?: number) => void;
  width: number;
  height: number;
};

export type PaperTemplateTarget = { orgSlug: string; startsAt: Date | string | null };

/**
 * 紙のチケットのテンプレート(見た目)。デザインを差し替えるときは、テンプレートを足して、登録(index.ts の PAPER_TEMPLATES)を変えるだけでよい。
 * draw は、1 ページ(PAPER_WIDTH_PT x PAPER_HEIGHT_PT)に 1 席分を描く、DB を使わない純粋な関数。
 */
export type PaperTemplate = {
  id: string;
  label: string;
  /** ページの大きさ(pt)。省略時は、横長の 210 x 74 mm */
  size?: { width: number; height: number };
  /** 背景にする PDF(assets/ のファイル名。1 ページ目を、全ページの下に敷く) */
  background?: string;
  /** 太字だけを使う(通常の書体を埋め込まず、ファイルを小さくする。fonts.regular も太字になる) */
  boldOnly?: boolean;
  /** 専用のテンプレートが使える公演の条件 */
  appliesTo?: (target: PaperTemplateTarget) => boolean;
  draw: (ctx: TemplateContext, data: PaperTicketData) => void;
};
