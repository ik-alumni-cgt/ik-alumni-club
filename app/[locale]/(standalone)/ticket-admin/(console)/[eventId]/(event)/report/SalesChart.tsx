"use client"

import { useEffect, useRef, useState } from "react"
import type { SalesDay } from "@/lib/ticket/report"

/** 色は、色覚の違いでも見分けられる組み合わせ(明るい背景で検証済み)。凡例と下の表を併記する */
const SERIES = [
  { key: "paid", label: "ご入金確認済み", color: "#2a78d6" },
  { key: "unpaid", label: "ご入金確認待ち", color: "#eb6834" },
  { key: "free", label: "お支払い不要", color: "#1baf7a" },
] as const

const H = 180
const total = (d: SalesDay) => d.paid + d.unpaid + d.free
const dayLabel = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`

/** 縦軸の上限と目盛りの間隔(きりのよい数) */
function scale(max: number) {
  const raw = Math.max(max, 1) / 4
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw)!)
  return { step, top: Math.ceil(Math.max(max, 1) / step) * step }
}

/** 日ごとの申込の枚数(積み上げの棒)。棒に重ねる、または選ぶと、その日の数と累計が出る */
export function SalesChart({ all, performances }: { all: SalesDay[]; performances: { id: string; name: string; days: SalesDay[] }[] }) {
  const [target, setTarget] = useState("all")
  const days = performances.find((p) => p.id === target)?.days ?? all
  const [active, setActive] = useState<number | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  // 日数が多いときは、最新の日が見える位置から始める
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth
  }, [days.length])

  if (all.length === 0) return <p className="text-sm text-muted-foreground">申込がまだありません。</p>

  const series = SERIES.filter((s) => s.key !== "free" || days.some((d) => d.free > 0))
  const max = Math.max(...days.map(total))
  const { step, top } = scale(max)
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step)
  const cumulative = days.reduce<number[]>((a, d) => [...a, (a.at(-1) ?? 0) + total(d)], [])
  const i = active ?? days.length - 1
  const sel = days[i]

  return (
    <div className="space-y-3">
      <div role="group" aria-label="公演で絞り込む" className="flex flex-wrap gap-2">
        {[{ id: "all", name: "全公演" }, ...performances].map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={target === p.id}
            onClick={() => setTarget(p.id)}
            className={`min-h-11 rounded-full border-2 px-4 text-sm font-medium ${target === p.id ? "border-foreground bg-foreground text-white" : "border-border bg-white"}`}
          >
            {p.name}
          </button>
        ))}
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-3 rounded-sm" style={{ background: s.color }} />
            {s.label}
          </li>
        ))}
      </ul>

      <p className="text-sm tabular-nums" aria-live="polite" data-testid="chart-readout">
        <span className="font-semibold">{dayLabel(sel.date)} の申込 {total(sel)}枚</span>
        <span className="ml-2 text-muted-foreground">
          {series.map((s) => `${s.label} ${sel[s.key]}`).join(" / ")}、累計 {cumulative[i]}枚
        </span>
      </p>

      <div className="flex gap-2">
        <div aria-hidden="true" className="relative w-8 shrink-0 text-right text-xs tabular-nums text-muted-foreground" style={{ height: H, marginTop: 16 }}>
          {ticks.map((t) => <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: (t / top) * H }}>{t}</span>)}
        </div>
        <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto pt-4">
          <div className="relative min-w-full" style={{ width: days.length * 36 }}>
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0" style={{ height: H }}>
              {ticks.map((t) => <div key={t} className="absolute inset-x-0 border-t border-slate-200" style={{ bottom: (t / top) * H }} />)}
            </div>
            <div className="relative flex" onMouseLeave={() => setActive(null)}>
              {days.map((d, n) => {
                const parts = series.filter((s) => d[s.key] > 0)
                return (
                  <button
                    key={d.date}
                    type="button"
                    onMouseEnter={() => setActive(n)}
                    onFocus={() => setActive(n)}
                    onClick={() => setActive(n)}
                    aria-label={`${dayLabel(d.date)} 申込 ${total(d)}枚`}
                    className={`flex min-w-9 flex-1 flex-col items-center ${active === n ? "bg-muted" : ""}`}
                  >
                    <span className="relative flex w-full flex-col-reverse items-center gap-0.5" style={{ height: H }}>
                      {parts.map((s, k) => (
                        <span
                          key={s.key}
                          className={`w-5 shrink-0 ${k === parts.length - 1 ? "rounded-t" : ""}`}
                          style={{ background: s.color, height: Math.max((d[s.key] / top) * H - (k > 0 ? 2 : 0), 1) }}
                        />
                      ))}
                      {total(d) > 0 && (total(d) === max || n === days.length - 1) && (
                        <span className="absolute text-xs font-semibold tabular-nums" style={{ bottom: (total(d) / top) * H + 2 }}>{total(d)}</span>
                      )}
                    </span>
                    <span className="pt-1 text-xs tabular-nums text-muted-foreground">{dayLabel(d.date)}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-2 text-sm">
        <h3 className="font-semibold">日ごと、公演ごとの申込の枚数</h3>
        <div className="max-h-96 overflow-auto">
          <table className="w-full whitespace-nowrap tabular-nums" data-testid="daily-table">
            <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
              <tr>
                <th className="py-1 pr-4 text-left">申込日</th>
                {performances.map((p) => <th key={p.id} className="px-2 text-right">{p.name}</th>)}
                <th className="px-2 text-right">合計</th>
                <th className="px-2 text-right">累計</th>
              </tr>
            </thead>
            <tbody>
              {all.map((d, n) => (
                <tr key={d.date} className="border-t">
                  <td className="py-1 pr-4">{dayLabel(d.date)}</td>
                  {performances.map((p) => <td key={p.id} className="px-2 text-right">{p.days[n] ? total(p.days[n]) : 0}</td>)}
                  <td className="px-2 text-right font-semibold">{total(d)}</td>
                  <td className="px-2 text-right">{all.slice(0, n + 1).reduce((a, x) => a + total(x), 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
