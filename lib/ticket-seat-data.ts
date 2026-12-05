import { z } from "zod";

/**
 * 座席データ（会場の座席の原本）の検証。取り込み前に、公式の席数と食い違っていないかを確かめる。
 * 正本: projects/koenkai/specs/ticket-seat-data.json（客席案内図 2023-02-21 版・取り外し配分無し）
 */

export const KCB_MAIN_HALL_ID = "thl_kcb-main";

/** 決定的な座席 ID。取り込みを何度実行しても重複しない */
export function ticketSeatId(rowNo: number, seatNo: number) {
  return `tse_kcb-main_${rowNo}_${seatNo}`;
}

/** 公式の席数（柏市民文化会館 大ホール）。1,338 席、可動席 50 席 */
export const KCB_MAIN_EXPECTED = {
  total: 1338,
  bySection: { "1-2F": 988, "3F": 178, "4F": 172 },
  movable: 50,
} as const;

const seatSchema = z.object({
  id: z.string(),
  section: z.enum(["1-2F", "3F", "4F"]),
  row: z.number().int().positive(),
  number: z.number().int().positive(),
  area: z.string().min(1),
  x: z.number(),
  y: z.number(),
  rotation: z.number(),
  movable: z.boolean(),
});

const seatDataSchema = z.object({
  hall: z.string(),
  source: z.string(),
  page: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }),
  seats: z.array(seatSchema),
});

export type TicketSeatData = z.infer<typeof seatDataSchema>;

/** 形式と席数を検証して返す。食い違いがあれば、理由を日本語で投げる */
export function validateSeatData(raw: unknown): TicketSeatData {
  const data = seatDataSchema.parse(raw);
  const errors: string[] = [];

  if (data.seats.length !== KCB_MAIN_EXPECTED.total) {
    errors.push(`席数が ${data.seats.length} です（期待: ${KCB_MAIN_EXPECTED.total}）`);
  }
  for (const [section, expected] of Object.entries(KCB_MAIN_EXPECTED.bySection)) {
    const actual = data.seats.filter((s) => s.section === section).length;
    if (actual !== expected) errors.push(`${section} の席数が ${actual} です（期待: ${expected}）`);
  }
  const movable = data.seats.filter((s) => s.movable).length;
  if (movable !== KCB_MAIN_EXPECTED.movable) {
    errors.push(`可動席が ${movable} です（期待: ${KCB_MAIN_EXPECTED.movable}）`);
  }
  const keys = new Set(data.seats.map((s) => `${s.row}-${s.number}`));
  if (keys.size !== data.seats.length) errors.push("列と番号の組が重複しています");

  if (errors.length > 0) throw new Error(`座席データの検証に失敗しました:\n- ${errors.join("\n- ")}`);
  return data;
}
