import Link from "next/link"

/** チケット画面の 404(トークンが不正、または期限切れ)。利用者向けに、日本語で短く案内する */
export default function TicketNotFound() {
  return (
    <div className="mx-auto max-w-md space-y-3 py-10 text-center">
      <h1 className="text-lg font-bold">ページが見つかりません</h1>
      <p className="text-sm text-muted-foreground">メールのリンクをご確認ください。</p>
      <Link href="/ticket" className="text-sm underline">チケットのトップへ</Link>
    </div>
  )
}
