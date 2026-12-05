import type { db as appDb } from "@/db";

/**
 * チケット機能の関数は、DB を引数で受け取る。
 * アプリでは既定の db を渡し、検証スクリプトでは接続数を増やした別の db を渡して、同時実行を試せるようにする。
 */
export type TicketDb = typeof appDb;
export type TicketTx = Parameters<Parameters<TicketDb["transaction"]>[0]>[0];

/** 失敗の戻り値。commit が true のときだけ、失敗でもトランザクションを確定する（試行回数の記録など） */
export type Failure<R extends string> = {
  ok: false;
  reason: R;
  commit?: boolean;
  detail?: Record<string, unknown>;
};

class Rollback extends Error {
  constructor(public readonly result: unknown) {
    super("rollback");
  }
}

/** 失敗（ok: false）で返したら、トランザクション全体を巻き戻す。commit: true のときは確定する */
export async function inTx<T extends { ok: boolean; commit?: boolean }>(
  d: TicketDb,
  fn: (tx: TicketTx) => Promise<T>,
): Promise<T> {
  try {
    return await d.transaction(async (tx) => {
      const result = await fn(tx);
      if (!result.ok && !result.commit) throw new Rollback(result);
      return result;
    });
  } catch (e) {
    if (e instanceof Rollback) return e.result as T;
    throw e;
  }
}
