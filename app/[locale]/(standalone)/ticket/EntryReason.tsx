const REASONS: Record<string, string> = {
  session: "入室の情報が確認できませんでした(有効期限が切れた可能性があります)。お手数ですが、もう一度、入口からお入りください。",
  expired: "受付期間が終了したか、入室の有効期限が切れました。もう一度、入口からお入りください。",
}

/** 入口に戻された理由(URL の ?e=)。決まった値のときだけ、決まった文言を出す */
export function EntryReason({ e }: { e?: string }) {
  if (e !== "session" && e !== "expired") return null
  return <p className="rounded-lg border border-amber-600 bg-amber-50 p-3 text-base text-amber-950" role="status">{REASONS[e]}</p>
}
