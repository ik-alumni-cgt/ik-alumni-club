"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { cancelAction } from "@/app/[locale]/(standalone)/ticket/actions"

export type CancelRow = { id: string; performanceTitle: string; label: string; disabled: boolean; status: string }

/**
 * お申し込みの取り消し(画面の最下部)。座席を選び、確認のダイアログを出してから、取り消す(確認なしでは実行しない)。
 * 赤い塗りのボタンは、確認のダイアログの中だけ。
 */
export function CancelSection({ token, rows, closed }: { token: string; rows: CancelRow[]; closed: boolean }) {
  const [picked, setPicked] = useState<string[]>([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const pickedRows = rows.filter((r) => picked.includes(r.id))
  if (closed) return <p className="text-base text-foreground">キャンセルの受付は終了しました。</p>
  const selectable = rows.filter((r) => !r.disabled)
  if (selectable.length === 0) return null
  return (
    <section className="space-y-3 rounded-xl border bg-white p-4" aria-label="お申し込みの取り消し">
      <h2 className="text-lg font-bold">お申し込みの取り消し</h2>
      <p className="text-base text-foreground">取り消す座席を、選んでください。</p>
      <ul className="space-y-1">
        {selectable.map((r) => (
          <li key={r.id}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1 text-base">
              <input type="checkbox" className="size-6 shrink-0 accent-foreground" checked={picked.includes(r.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, r.id] : p.filter((x) => x !== r.id)))} aria-label={`${r.performanceTitle} ${r.label} を取り消す対象にする`} />
              <span>{r.performanceTitle}: {r.label}</span>
            </label>
          </li>
        ))}
      </ul>
      <Button type="button" variant="outline" size="touch" className="w-full border-2 border-red-700 text-red-800" disabled={picked.length === 0} onClick={() => setOpen(true)}>選んだ座席の、お申し込みを取り消す</Button>
      {picked.length === 0 && <p className="text-sm text-muted-foreground">座席を選ぶと、押せます。</p>}
      <form id="cancel-form" action={cancelAction} onSubmit={() => setBusy(true)}>
        <input type="hidden" name="manageToken" value={token} />
        {picked.map((id) => <input key={id} type="hidden" name="ticketId" value={id} />)}
      </form>
      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o) }}>
        <DialogContent aria-describedby="cancel-desc">
          <DialogTitle className="text-lg">次の座席を、取り消します</DialogTitle>
          <DialogDescription id="cancel-desc" className="sr-only">取り消した席は、他の方が取れるようになります。元に戻せません。</DialogDescription>
          <ul className="min-h-0 flex-1 list-disc space-y-1 overflow-y-auto rounded-lg border bg-muted p-3 pl-8 text-base" data-testid="cancel-list">
            {pickedRows.map((r) => <li key={r.id}>{r.performanceTitle}: {r.label}</li>)}
          </ul>
          <p className="text-base font-semibold text-red-900">取り消した席は、他の方が取れるようになります。元に戻せません。</p>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button type="submit" form="cancel-form" size="touch" variant="destructive" disabled={busy} data-testid="cancel-confirm">{busy ? "取り消しています..." : "取り消す"}</Button>
            <Button type="button" size="touch" variant="outline" className="border-2 border-foreground" disabled={busy} onClick={() => setOpen(false)}>やめる</Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}
