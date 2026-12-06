"use client"

import { useMemo, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { blockSeatsAction, issueAdminTicketsAction } from "@/app/[locale]/(standalone)/ticket-admin/(console)/actions"

type Seat = { id: string; section: "1-2F" | "3F" | "4F"; row: number; no: number; x: number; y: number; r: number }
const SECTION = { "1-2F": "1・2階", "3F": "3階", "4F": "4階" } as const
const W = 6.6, H = 8.9
const COLORS: Record<string, { fill: string; stroke: string; label: string }> = {
  available: { fill: "#ffffff", stroke: "#334155", label: "空き" },
  blocked: { fill: "#fecaca", stroke: "#b91c1c", label: "予約不可(関係者席など)" },
  admin_held: { fill: "#ddd6fe", stroke: "#6d28d9", label: "確保席(発券済み)" },
  held: { fill: "#fcd34d", stroke: "#b45309", label: "利用者が確保中" },
  reserved: { fill: "#cbd5e1", stroke: "#94a3b8", label: "予約済み" },
}

/** 管理者の座席表。席を選んで、予約不可の設定と解除、確保席の発券を行う。予約済みと確保中の席は変更できない */
export function AdminSeatMap({ performanceId, layout, statuses, labels }: { performanceId: string; layout: Seat[]; statuses: Record<string, string>; labels: { id: string; name: string }[] }) {
  const router = useRouter()
  const [selected, setSelected] = useState<string[]>([])
  const [zoom, setZoom] = useState(1)
  const [rowInput, setRowInput] = useState("")
  const [message, setMessage] = useState<string | null>(null)
  const [labelId, setLabelId] = useState("")
  const [note, setNote] = useState("")
  const [pending, start] = useTransition()

  const bounds = useMemo(() => {
    const xs = layout.map((s) => s.x), ys = layout.map((s) => s.y)
    return { minX: Math.min(...xs) - 14, maxX: Math.max(...xs) + 14, minY: Math.min(...ys) - 22, maxY: Math.max(...ys) + 12 }
  }, [layout])
  const byId = useMemo(() => new Map(layout.map((s) => [s.id, s])), [layout])
  const label = (id: string) => { const s = byId.get(id); return s ? `${SECTION[s.section]} ${s.row}列 ${s.no}番` : id }

  const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
  function selectRow() {
    const n = Number(rowInput)
    const ids = layout.filter((s) => s.row === n).map((s) => s.id)
    if (ids.length === 0) return setMessage("その列はありません(1 から 38)")
    setSelected((cur) => [...new Set([...cur, ...ids])])
    setMessage(null)
  }
  function run(kind: "block" | "unblock" | "issue") {
    start(async () => {
      const res = kind === "issue" ? await issueAdminTicketsAction(performanceId, selected, labelId || undefined, note || undefined) : await blockSeatsAction(performanceId, selected, kind === "block")
      if (!res.ok) return setMessage(("message" in res && res.message) || "操作できませんでした")
      const changed = "issued" in res ? res.issued : res.changed
      setMessage(`${changed} 席を${kind === "issue" ? `発券${labelId ? `(ラベル: ${labels.find((l) => l.id === labelId)?.name ?? ""})` : ""}` : kind === "block" ? "予約不可に設定" : "予約不可から解除"}しました${res.skipped ? `(${res.skipped} 席は、状態が合わないため変更していません)` : ""}`)
      setSelected([])
      router.refresh()
    })
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">拡大:</span>
          {[1, 2, 3].map((z) => <Button key={z} type="button" size="xs" variant={zoom === z ? "default" : "outline"} onClick={() => setZoom(z)}>{z}x</Button>)}
          <span className="ml-auto flex flex-wrap gap-x-3 gap-y-1">
            {Object.entries(COLORS).map(([k, c]) => (
              <span key={k} className="inline-flex items-center gap-1"><span className="inline-block size-3 rounded-[2px] border" style={{ background: c.fill, borderColor: c.stroke }} />{c.label}</span>
            ))}
            <span className="inline-flex items-center gap-1"><span className="inline-block size-3 rounded-[2px] border" style={{ background: "#34d399", borderColor: "#047857" }} />選択中</span>
          </span>
        </div>
        <div className="max-h-[70vh] overflow-auto rounded-md border bg-white">
          <svg viewBox={`${bounds.minX} ${bounds.minY} ${bounds.maxX - bounds.minX} ${bounds.maxY - bounds.minY}`} style={{ width: `${zoom * 100}%`, minWidth: 320 }} role="img" aria-label="座席表(管理)">
            <text x={(bounds.minX + bounds.maxX) / 2} y={bounds.minY + 12} textAnchor="middle" fontSize="9" fill="#475569">舞台</text>
            {layout.map((s) => {
              const st = statuses[s.id] ?? "available"
              const sel = selected.includes(s.id)
              const c = sel ? { fill: "#34d399", stroke: "#047857" } : COLORS[st] ?? COLORS.available
              const editable = st === "available" || st === "blocked"
              return (
                <g key={s.id} transform={`translate(${s.x} ${s.y}) rotate(${s.r})`} onClick={editable ? () => toggle(s.id) : undefined} style={{ cursor: editable ? "pointer" : "default" }}>
                  <title>{label(s.id)}</title>
                  <rect x={-W / 2} y={-H / 2} width={W} height={H} fill={c.fill} stroke={c.stroke} strokeWidth="0.5" rx="0.6" />
                  {zoom >= 2 && <text y="1.6" fontSize="4.4" textAnchor="middle" fill="#0f172a" pointerEvents="none">{s.no}</text>}
                </g>
              )
            })}
          </svg>
        </div>
      </div>
      <aside className="space-y-3 rounded-md border bg-white p-4 text-sm lg:self-start">
        <h3 className="font-semibold">選んだ席: {selected.length} 席</h3>
        <div className="flex items-center gap-2">
          <input value={rowInput} onChange={(e) => setRowInput(e.target.value)} inputMode="numeric" placeholder="列番号" aria-label="列番号" className="h-8 w-20 rounded-md border px-2 text-sm" />
          <Button type="button" size="sm" variant="outline" onClick={selectRow}>この列を選択</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setSelected([])}>解除</Button>
        </div>
        {selected.length > 0 && <p className="max-h-24 overflow-auto text-xs text-muted-foreground">{selected.slice(0, 12).map(label).join("、")}{selected.length > 12 ? ` ほか ${selected.length - 12} 席` : ""}</p>}
        <div className="space-y-1">
          <label htmlFor="issue-label" className="text-xs font-medium">確保席のラベル(発券のときに付けます。任意)</label>
          <select id="issue-label" value={labelId} onChange={(e) => setLabelId(e.target.value)} className="h-11 w-full rounded-md border bg-white px-2 text-base">
            <option value="">未指定</option>
            {labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="issue-note" className="text-xs font-medium">確保席のメモ(事務局用。発券のときに付けます。任意。200 字まで)</label>
          <input id="issue-note" type="text" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="例: 受け取り: 市役所 教育委員会" autoComplete="off" className="h-11 w-full rounded-md border bg-white px-2 text-base" />
          <p className="text-xs text-muted-foreground">配布先の呼び名までにしてください(個人名と電話番号は入れません)。紙のチケットとお客様の画面には出ません。</p>
        </div>
        <div className="grid gap-2">
          <Button type="button" size="sm" disabled={!selected.length || pending} onClick={() => run("block")}>予約不可にする(関係者席など)</Button>
          <Button type="button" size="sm" variant="outline" disabled={!selected.length || pending} onClick={() => run("unblock")}>予約不可を解除する</Button>
          <Button type="button" size="sm" variant="secondary" disabled={!selected.length || pending} onClick={() => run("issue")}>確保席として発券する(メールなし)</Button>
        </div>
        {message && <p className="rounded bg-muted p-2 text-foreground" role="status">{message}</p>}
        <p className="text-xs text-muted-foreground">予約不可席は、利用者の座席表に「予約不可」と表示され、選べません。確保席は、メールアドレスなしで QR チケットを発行します。紙のチケット(PDF)は、下の「確保席」の一覧から表示、ダウンロードできます。多くの席は、「確保席と紙チケット」のタブで、一覧の貼り付けでまとめて登録できます。</p>
      </aside>
    </div>
  )
}
