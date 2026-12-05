/**
 * 紙のチケット(PDF)のサンプルを、ダミーのデータで作る(DB を使わない。見た目の確認用)。
 * 使い方: pnpm tsx scripts/make-sample-paper-ticket.ts [出力先の PDF のパス] [--count 4] [--cancelled]
 * 既定の出力先: ./sample-reserved-ticket.pdf。ページ数、ページの大きさ(210 x 74 mm = 595.28 x 209.76 pt)、ファイルの大きさ、作成時間を表示する。
 */
import { writeFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { PAPER_HEIGHT_PT, PAPER_WIDTH_PT, renderPaperTicketPdf, ticketNumber, type PaperTicketData } from "@/lib/ticket/paper-ticket";

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(n);
const val = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const out = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--count") ?? "sample-reserved-ticket.pdf";
const count = Number(val("--count") ?? 4);

const SEATS = [
  ["1・2階 10列 5番", "VIP"],
  ["1・2階 10列 6番", "VIP"],
  ["3階 2列 12番", "関係者"],
  ["4階 1列 1番", null],
] as const;

async function main() {
  const tickets: PaperTicketData[] = Array.from({ length: count }, (_, i) => {
    const [seatText, labelName] = SEATS[i % SEATS.length];
    const token = `dummy-token-${i}-0123456789abcdefghijklmnopqrstuvwxyz`;
    return {
      eventName: "IK ALUMNI CGT 公演(サンプル)",
      performanceTitle: "2/3(水) 公演",
      doorsAt: "2027-02-03T18:00:00+09:00",
      startsAt: "2027-02-03T18:30:00+09:00",
      venueName: "柏市民文化会館 大ホール",
      seatText,
      labelName,
      ticketNumber: ticketNumber(token),
      url: `https://ticket.example.invalid/ticket/t/${token}`,
      cancelled: flag("--cancelled") && i === count - 1,
    };
  });
  const t0 = Date.now();
  const bytes = await renderPaperTicketPdf(tickets, { title: "チケット(サンプル)" });
  const ms = Date.now() - t0;
  writeFileSync(out, bytes);
  const doc = await PDFDocument.load(bytes);
  const sizes = new Set(doc.getPages().map((p) => `${p.getWidth().toFixed(2)} x ${p.getHeight().toFixed(2)}`));
  console.log(`出力: ${out}`);
  console.log(`ページ数: ${doc.getPageCount()}(席数 ${count})`);
  console.log(`ページの大きさ(pt): ${[...sizes].join(", ")}(期待値 ${PAPER_WIDTH_PT.toFixed(2)} x ${PAPER_HEIGHT_PT.toFixed(2)})`);
  console.log(`ファイルの大きさ: ${(bytes.length / 1024).toFixed(0)} KB / 作成時間: ${ms} ms`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack : e);
  process.exit(1);
});
