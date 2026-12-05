import Link from "next/link"
import { TableCard } from "@/components/ticket/table-card"
import { StatusBadge } from "@/components/ticket/status-badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { listEvents } from "@/lib/ticket/admin"
import { createEventAction } from "./actions"

const STATUS = { draft: ["amber", "準備中"], open: ["green", "公開中"], closed: ["slate", "終了"] } as const

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { org } = await requireTicketAdmin()
  const { msg } = await searchParams
  const events = await listEvents(db, org.id)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold">チケット管理</h1>
        <p className="mt-1 text-sm text-muted-foreground">指定席のチケット予約(柏市民文化会館 大ホール)を管理します。予約者の登録は不要で、メールアドレスだけで予約できます</p>
      </div>
      {msg && <p className="rounded-lg bg-muted px-4 py-3 text-sm text-foreground" role="status">{msg}</p>}

      <TableCard title="イベント">
        {events.length === 0 ? (
          <p className="text-sm text-muted-foreground">イベントはまだありません。下のフォームから作成してください。</p>
        ) : (
          <ul className="divide-y">
            {events.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <Link href={`/ticket-admin/${e.id}`} className="font-medium underline-offset-4 hover:underline">{e.name}</Link>
                  <p className="text-xs text-muted-foreground">公演 {e.performances} 件</p>
                </div>
                <StatusBadge tone={STATUS[e.status][0]}>{STATUS[e.status][1]}</StatusBadge>
              </li>
            ))}
          </ul>
        )}
      </TableCard>

      <TableCard title="イベントを作成">
        <form action={createEventAction} className="flex flex-wrap items-end gap-3">
          <div className="space-y-2">
            <Label htmlFor="name">イベント名</Label>
            <Input id="name" name="name" required placeholder="例: 第 30 回 定期演奏会" className="w-80" />
          </div>
          <Button type="submit">作成</Button>
        </form>
      </TableCard>
    </div>
  )
}
