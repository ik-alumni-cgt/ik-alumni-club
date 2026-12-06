"use client"

import { memo, useMemo } from "react"
import { SECTION_LABEL } from "@/lib/ticket/labels"
import type { SeatStatusCode } from "@/lib/ticket/queries"

export type Seat = { id: string; section: keyof typeof SECTION_LABEL; row: number; no: number; x: number; y: number; r: number; w: boolean; area: string }
export type Bounds = { minX: number; maxX: number; minY: number; maxY: number }
export type SeatState = SeatStatusCode | "s"

/** 席の大きさ(座標の単位) */
export const SEAT_W = 6.6
export const SEAT_H = 8.9

/**
 * 席の状態の見た目。色だけに頼らず、枠の太さと印(チェック、鍵、斜線、バツ、横線)でも区別する。
 * 非テキストのコントラスト(枠と背景)は 3:1 以上。
 */
export const SEAT_STYLE: Record<SeatState, { fill: string; stroke: string; sw: number; label: string }> = {
  a: { fill: "#ffffff", stroke: "#334155", sw: 0.55, label: "空き" },
  s: { fill: "#bbf7d0", stroke: "#166534", sw: 1.1, label: "選択中" },
  m: { fill: "#fecaca", stroke: "#d7000f", sw: 1.1, label: "確保中(あなた)" },
  h: { fill: "#fde68a", stroke: "#92400e", sw: 0.5, label: "確保中(他の人)" },
  r: { fill: "#e2e8f0", stroke: "#64748b", sw: 0.45, label: "予約済み" },
  x: { fill: "#94a3b8", stroke: "#334155", sw: 0.55, label: "予約不可" },
}

export function computeBounds(layout: Seat[]): Bounds {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const s of layout) {
    if (s.x < minX) minX = s.x
    if (s.x > maxX) maxX = s.x
    if (s.y < minY) minY = s.y
    if (s.y > maxY) maxY = s.y
  }
  return { minX: minX - 14, maxX: maxX + 14, minY: minY - 30, maxY: maxY + 12 }
}

/** 区画ごとの y の範囲(いま見ている区画の判定に使う) */
export function sectionRanges(layout: Seat[]) {
  return (["1-2F", "3F", "4F"] as const).map((sec) => {
    const ys = layout.filter((s) => s.section === sec).map((s) => s.y)
    return { sec, minY: Math.min(...ys), maxY: Math.max(...ys) }
  })
}

/** 状態の印(図形)。座標は、席の中心が原点 */
function Mark({ state }: { state: SeatState }) {
  if (state === "s") return <path d="M-1.9 -2.6 L-0.5 -1.2 L2 -4" fill="none" stroke="#166534" strokeWidth="0.9" strokeLinecap="round" strokeLinejoin="round" />
  if (state === "m") return (
    <g fill="none" stroke="#d7000f" strokeWidth="0.6">
      <rect x="-1.5" y="-2.9" width="3" height="2.2" fill="#d7000f" />
      <path d="M-0.9 -2.9 V-3.9 a0.9 0.9 0 0 1 1.8 0 V-2.9" />
    </g>
  )
  if (state === "h") return <path d="M-3 4 L3 -4" stroke="#92400e" strokeWidth="0.7" />
  if (state === "r") return <path d="M-2.4 -3 L2.4 3 M2.4 -3 L-2.4 3" stroke="#475569" strokeWidth="0.8" strokeLinecap="round" />
  if (state === "x") return <path d="M-2.4 0 H2.4" stroke="#0f172a" strokeWidth="1" strokeLinecap="round" />
  return null
}

/** 凡例などで使う、小さな席の絵(状態の見た目と同じ) */
export function SeatIcon({ state, size = 22 }: { state: SeatState; size?: number }) {
  const c = SEAT_STYLE[state]
  return (
    <svg width={size} height={size * 1.3} viewBox="-5 -6.5 10 13" aria-hidden="true" className="shrink-0">
      <rect x={-SEAT_W / 2} y={-SEAT_H / 2} width={SEAT_W} height={SEAT_H} rx="0.8" fill={c.fill} stroke={c.stroke} strokeWidth={Math.max(c.sw, 0.7)} />
      <Mark state={state} />
    </svg>
  )
}

/**
 * 座席表(1,338 席)の描画。状態、拡大率が変わったときだけ再描画する(React.memo)。
 * 席のクリックは、svg 全体で 1 つのハンドラが受ける(席ごとの関数を作らない)。
 * scale は、座標 1 単位あたりの画面の px。席が十分に大きいとき(detail)だけ、番号と印を描く。
 */
export const SeatMap = memo(function SeatMap(props: {
  layout: Seat[]
  bounds: Bounds
  statuses: Record<string, SeatStatusCode>
  selected: string[]
  scale: number
  onActivate: (e: { seatId: string | null; x: number; y: number }) => void
}) {
  const { layout, bounds, statuses, scale, onActivate } = props
  const selected = useMemo(() => new Set(props.selected), [props.selected])
  const w = (bounds.maxX - bounds.minX) * scale
  const h = (bounds.maxY - bounds.minY) * scale
  const seatPx = SEAT_W * scale
  const detail = seatPx >= 14
  const numbers = seatPx >= 18

  const sectionLabels = useMemo(
    () => (["1-2F", "3F", "4F"] as const).map((sec) => ({ sec, y: Math.min(...layout.filter((s) => s.section === sec).map((s) => s.y)) - 12 })),
    [layout],
  )

  return (
    <svg
      viewBox={`${bounds.minX} ${bounds.minY} ${bounds.maxX - bounds.minX} ${bounds.maxY - bounds.minY}`}
      width={w}
      height={h}
      role="img"
      aria-label="座席表"
      style={{ display: "block", maxWidth: "none" }}
      onClick={(e) => {
        const g = (e.target as Element).closest("[data-seat]")
        const rect = e.currentTarget.getBoundingClientRect()
        onActivate({
          seatId: g && g.getAttribute("data-ok") === "1" ? g.getAttribute("data-seat") : null,
          x: bounds.minX + (e.clientX - rect.left) / scale,
          y: bounds.minY + (e.clientY - rect.top) / scale,
        })
      }}
    >
      <text x={(bounds.minX + bounds.maxX) / 2} y={bounds.minY + 14} textAnchor="middle" fontSize="11" fontWeight="700" fill="#334155">舞台</text>
      {sectionLabels.map((l) => (
        <text key={l.sec} x={bounds.minX + 2} y={l.y} fontSize="9" fontWeight="700" fill="#334155">{SECTION_LABEL[l.sec]}</text>
      ))}
      {layout.map((s) => {
        const code = statuses[s.id]
        if (!code) return null
        const state: SeatState = selected.has(s.id) && code === "a" ? "s" : code
        const c = SEAT_STYLE[state]
        const marked = detail && state !== "a"
        return (
          <g key={s.id} data-seat={s.id} data-ok={code === "a" ? "1" : "0"} transform={`translate(${s.x} ${s.y}) rotate(${s.r})`} style={{ cursor: code === "a" ? "pointer" : "default" }}>
            <title>{`${SECTION_LABEL[s.section]} ${s.row}列 ${s.no}番(${c.label})`}</title>
            <rect x={-SEAT_W / 2} y={-SEAT_H / 2} width={SEAT_W} height={SEAT_H} fill={c.fill} stroke={c.stroke} strokeWidth={c.sw} rx="0.8" />
            {marked && <Mark state={state} />}
            {numbers && (state === "a" || state === "s" || state === "m") && (
              <text y={state === "a" ? 1.6 : 3.3} fontSize="3.6" fontWeight="700" textAnchor="middle" fill="#0f172a" pointerEvents="none">{s.no}</text>
            )}
          </g>
        )
      })}
    </svg>
  )
})

/** 列の番号(拡大したとき、スクロールしても、画面の左端に固定して見える) */
export function rowLabelsOf(layout: Seat[]) {
  const acc = new Map<string, { section: Seat["section"]; row: number; sum: number; n: number }>()
  for (const s of layout) {
    if (s.row < 10 && s.area !== "center") continue
    const k = `${s.section}-${s.row}`
    const cur = acc.get(k) ?? { section: s.section, row: s.row, sum: 0, n: 0 }
    cur.sum += s.y
    cur.n++
    acc.set(k, cur)
  }
  return [...acc.entries()].map(([key, v]) => ({ key, row: v.row, y: v.sum / v.n }))
}

export function RowLabels({ labels, bounds, scale }: { labels: { key: string; row: number; y: number }[]; bounds: Bounds; scale: number }) {
  if (SEAT_H * scale < 14) return null
  return (
    <div aria-hidden="true" style={{ position: "sticky", left: 0, width: 0, height: 0, zIndex: 2 }}>
      {labels.map((l) => (
        <span
          key={l.key}
          className="absolute -translate-y-1/2 rounded-r bg-foreground/80 px-1.5 text-xs font-bold leading-5 text-white"
          style={{ top: (l.y - bounds.minY) * scale, left: 0 }}
        >
          {l.row}列
        </span>
      ))}
    </div>
  )
}
