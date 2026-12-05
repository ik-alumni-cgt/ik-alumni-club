"use client"

import { useState } from "react"

export type DonutTarget = {
  id: string
  name: string
  /** 申込の席 */
  sold: number
  /** 売れる席(円の全体) */
  base: number
  /** 円の区切り(空席を含む。合計は base) */
  slices: { label: string; color: string; value: number }[]
}

const R = 70
const C = 2 * Math.PI * R
const percent = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0)

/** 売れ具合の円グラフ。全公演のまとめと、公演ごとを、ボタンで切り替える */
export function SellDonut({ targets }: { targets: DonutTarget[] }) {
  const [id, setId] = useState(targets[0]?.id)
  const t = targets.find((x) => x.id === id) ?? targets[0]
  if (!t) return null
  const shown = t.slices.filter((s) => s.value > 0)
  const starts = shown.map((_, i) => shown.slice(0, i).reduce((a, s) => a + s.value, 0))
  return (
    <div className="space-y-4">
      <div role="group" aria-label="円グラフの対象" className="flex flex-wrap gap-2">
        {targets.map((x) => (
          <button
            key={x.id}
            type="button"
            aria-pressed={t.id === x.id}
            onClick={() => setId(x.id)}
            className={`min-h-11 rounded-full border-2 px-4 text-sm font-medium ${t.id === x.id ? "border-foreground bg-foreground text-white" : "border-border bg-white"}`}
          >
            {x.name}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-6 sm:justify-start" data-testid="sell-donut">
        <svg viewBox="0 0 180 180" className="size-52 shrink-0" role="img" aria-label={`${t.name}: 売れた割合 ${percent(t.sold, t.base)}%。${t.slices.map((s) => `${s.label} ${s.value}`).join("、")}`}>
          {t.base === 0 && <circle cx="90" cy="90" r={R} fill="none" stroke="#e2e8f0" strokeWidth="28" />}
          <g transform="rotate(-90 90 90)">
            {shown.map((s, i) => {
              const len = (s.value / t.base) * C
              return (
                <circle key={s.label} cx="90" cy="90" r={R} fill="none" stroke={s.color} strokeWidth="28" strokeDasharray={`${Math.max(len - (shown.length > 1 ? 2 : 0), 0.5)} ${C}`} strokeDashoffset={-(starts[i] / t.base) * C}>
                  <title>{`${s.label} ${s.value}(${percent(s.value, t.base)}%)`}</title>
                </circle>
              )
            })}
          </g>
          <text x="90" y="90" textAnchor="middle" className="fill-slate-900 text-3xl font-semibold">{percent(t.sold, t.base)}%</text>
          <text x="90" y="110" textAnchor="middle" className="fill-slate-500 text-xs">{t.sold} / {t.base}席</text>
        </svg>
        <table className="text-sm tabular-nums">
          <tbody>
            {t.slices.map((s) => (
              <tr key={s.label}>
                <td className="py-1 pr-4"><span aria-hidden="true" className="mr-2 inline-block size-3 rounded-sm" style={{ background: s.color }} />{s.label}</td>
                <td className="px-2 text-right">{s.value}</td>
                <td className="px-2 text-right text-muted-foreground">{percent(s.value, t.base)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
