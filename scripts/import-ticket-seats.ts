/**
 * チケット管理サービス用の会場と座席（柏市民文化会館 大ホール、1,338 席）を取り込む。
 * 既定は確認のみ（DB に書かない）。--apply を付けたときだけ書き込む。
 * 実行例（確認のみ）: pnpm tsx scripts/import-ticket-seats.ts
 * 実行例（書き込み）: pnpm tsx --env-file=.env.dev.local scripts/import-ticket-seats.ts --apply
 * 同じデータを何度実行しても重複しない（ID が決定的で、既存の行は更新しない）。
 * localhost 以外に接続する場合は、接続先ホストを表示して `yes` の入力を求める。
 * 取り込む座席の位置は、予約が入った後に変えない（予約済みの席と食い違うため）。
 */
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { KCB_MAIN_HALL_ID, ticketSeatId, validateSeatData } from "@/lib/ticket-seat-data";

const DEFAULT_PATH = "db/seed-data/kcb-main-seats.json";

async function confirmHost() {
  let host: string;
  try {
    host = new URL(process.env.DATABASE_URL ?? "").hostname;
  } catch {
    console.error("DATABASE_URL が未設定、または不正な形式です");
    process.exit(1);
  }
  console.log(`接続先ホスト: ${host}`);
  if (host === "localhost" || host === "127.0.0.1") return;

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question("ローカル以外の DB です。続行するには yes と入力してください: ");
  rl.close();
  if (answer.trim() !== "yes") {
    console.log("中止しました");
    process.exit(1);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const path = args.find((a) => !a.startsWith("--")) ?? DEFAULT_PATH;

  const data = validateSeatData(JSON.parse(readFileSync(path, "utf8")));
  const bySection = new Map<string, number>();
  for (const s of data.seats) bySection.set(s.section, (bySection.get(s.section) ?? 0) + 1);
  console.log(`検証 OK: ${data.hall}、${data.seats.length} 席、可動席 ${data.seats.filter((s) => s.movable).length}`);
  console.log([...bySection].map(([k, v]) => `${k}: ${v}`).join(" / "));

  if (!apply) {
    console.log("確認のみです。書き込むには --apply を付けてください");
    return;
  }

  await confirmHost();
  const { db } = await import("@/db");
  const { ticketHalls, ticketSeats } = await import("@/db/schemas/ticket");

  await db.transaction(async (tx) => {
    await tx
      .insert(ticketHalls)
      .values({
        id: KCB_MAIN_HALL_ID,
        name: data.hall,
        layoutWidth: data.page.width,
        layoutHeight: data.page.height,
        sourceNote: data.source,
      })
      .onConflictDoNothing();

    const rows = data.seats.map((s) => ({
      id: ticketSeatId(s.row, s.number),
      hallId: KCB_MAIN_HALL_ID,
      section: s.section,
      rowNo: s.row,
      seatNo: s.number,
      area: s.area,
      x: s.x,
      y: s.y,
      rotation: s.rotation,
      isMovable: s.movable,
    }));
    let inserted = 0;
    for (let i = 0; i < rows.length; i += 200) {
      const res = await tx
        .insert(ticketSeats)
        .values(rows.slice(i, i + 200))
        .onConflictDoNothing()
        .returning({ id: ticketSeats.id });
      inserted += res.length;
    }
    console.log(`書き込み: 新規 ${inserted} 席、既存のためスキップ ${rows.length - inserted} 席`);
  });
  process.exit(0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
