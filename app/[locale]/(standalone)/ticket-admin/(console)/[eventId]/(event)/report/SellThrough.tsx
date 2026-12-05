import { performanceName, soldSeats, type SalesCounts, type SalesPerformance } from "@/lib/ticket/report"
import { SellDonut, type DonutTarget } from "./SellDonut"

/** 色は、売れ行きグラフと同じ(入金の状態)。空席は薄い灰色 */
const SERIES = [
  { key: "paid", label: "ご入金確認済み", color: "#2a78d6" },
  { key: "unpaid", label: "ご入金確認待ち", color: "#eb6834" },
  { key: "free", label: "お支払い不要", color: "#1baf7a" },
] as const
const EMPTY = "#e2e8f0"

/** 売れる席(全座席から、確保席と予約不可を除く) */
const sellable = (p: SalesCounts) => p.total - p.adminHeld - p.blocked
const percent = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0)

/** 公演ごとの売れ具合: 円グラフ(全公演、公演ごとを切り替え)と、公演を比べる横の棒 */
export function SellThrough({ performances, totals }: { performances: SalesPerformance[]; totals: SalesCounts }) {
  if (performances.length === 0) return <p className="text-sm text-muted-foreground">公演がまだありません。</p>
  const series = SERIES.filter((s) => s.key !== "free" || performances.some((p) => p.free > 0))
  const target = (id: string, name: string, c: SalesCounts): DonutTarget => ({
    id,
    name,
    sold: soldSeats(c),
    base: sellable(c),
    // 手続き中(仮押さえ)は、まだ申込ではないので、空席に含める
    slices: [...series.map((s) => ({ label: s.label, color: s.color, value: c[s.key] })), { label: "空席", color: EMPTY, value: c.available + c.held }],
  })
  return (
    <div className="space-y-4">
      <SellDonut targets={[target("all", "全公演", totals), ...performances.map((p) => target(p.performanceId, performanceName(p), p))]} />
      <h3 className="border-t pt-4 font-semibold">公演の比較</h3>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {[...series, { key: "empty", label: "空席", color: EMPTY }].map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-3 rounded-sm" style={{ background: s.color }} />
            {s.label}
          </li>
        ))}
      </ul>
      <ul className="space-y-4">
        {performances.map((p) => {
          const sold = soldSeats(p)
          const base = sellable(p)
          const parts = series.filter((s) => p[s.key] > 0)
          const detail = [...series.map((s) => `${s.label} ${p[s.key]}枚`), `空席 ${p.available}`, ...(p.held ? [`手続き中 ${p.held}`] : [])].join(" / ")
          return (
            <li key={p.performanceId} className="space-y-1" data-testid={`sell-through-${p.performanceId}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-semibold">{performanceName(p)}</span>
                <span className="tabular-nums">
                  <span className="text-lg font-semibold">{percent(sold, base)}%</span>
                  <span className="ml-2 text-sm text-muted-foreground">{sold}枚 / {base}席</span>
                </span>
              </div>
              <div role="img" aria-label={`${performanceName(p)}: ${detail}`} title={detail} className="flex h-5 gap-0.5 overflow-hidden rounded" style={{ background: EMPTY }}>
                {parts.map((s) => <span key={s.key} className="h-full" style={{ background: s.color, width: `${(p[s.key] / base) * 100}%` }} />)}
              </div>
              <p className="text-xs tabular-nums text-muted-foreground">{detail}</p>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
