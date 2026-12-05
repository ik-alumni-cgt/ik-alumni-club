import { notFound } from "next/navigation"
import { TableCard } from "@/components/ticket/table-card"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { fmtDateTime, fmtShortDateTime } from "@/lib/ticket/labels"
import { formatSalesReport, getSalesReport, performanceName, soldSeats, type SalesCounts } from "@/lib/ticket/report"
import { CopyButton } from "@/app/[locale]/(standalone)/ticket/CopyButton"
import { ReloadButton } from "./ReloadButton"
import { SalesChart } from "./SalesChart"
import { SellThrough } from "./SellThrough"

export const dynamic = "force-dynamic"

const COLUMNS: [string, (c: SalesCounts) => number][] = [
  ["申込", soldSeats],
  ["入金済み", (c) => c.paid],
  ["未入金", (c) => c.unpaid],
  ["支払い不要", (c) => c.free],
  ["直近24時間", (c) => c.recent],
  ["残り", (c) => c.available],
  ["手続き中", (c) => c.held],
  ["確保席", (c) => c.adminHeld],
  ["予約不可", (c) => c.blocked],
  ["全座席", (c) => c.total],
]

/** レポート: 共有用の文章と、公演ごとの席数。開くたびに、いまの数を集計する。読み取りだけ */
export default async function ReportPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { org } = await requireTicketAdmin()
  const { eventId } = await params
  const report = await getSalesReport(db, org.id, eventId)
  if (!report) notFound()
  if (report.closed) return <p className="text-base text-muted-foreground">終了したイベントの集計は、「概要と公演」で確認してください。</p>
  const text = formatSalesReport(report)

  return (
    <div className="space-y-6">
      <TableCard title="公演ごとの売れ具合">
        <p className="mb-3 text-sm text-muted-foreground">売れる席(全座席から、確保席と予約不可を除く)のうち、申し込まれた割合です。</p>
        <SellThrough performances={report.performances} totals={report.totals} />
      </TableCard>

      <TableCard title="売れ行きグラフ(申込日ごとの枚数)">
        <p className="mb-3 text-sm text-muted-foreground">画面からの申込の枚数です。取り消し済みは含みません。入金の色分けは、いまの状態です。</p>
        <SalesChart all={report.daily} performances={report.performances.map((p) => ({ id: p.performanceId, name: performanceName(p), days: p.daily }))} />
      </TableCard>

      <TableCard
        title="レポート"
        action={
          <div className="flex flex-wrap gap-2">
            <ReloadButton />
            <CopyButton value={text} label="レポート" />
          </div>
        }
      >
        <p className="mb-3 text-sm text-muted-foreground">
          {fmtDateTime(report.generatedAt)} 時点の数です。「再読み込み」で、最新の数にします。お名前やメールアドレスは入りません。コピーして、そのまま送れます。
        </p>
        <pre className="whitespace-pre-wrap rounded-md bg-muted p-3 font-sans text-base" data-testid="report-text">{text}</pre>
      </TableCard>

      <TableCard title="公演ごとの内訳(席数)">
        <p className="mb-3 text-sm text-muted-foreground">取り消し済みの席は含みません。</p>
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-1 pr-4 text-left">公演</th>
                {COLUMNS.map(([label]) => <th key={label} className="px-2 text-right">{label}</th>)}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {report.performances.map((p) => (
                <tr key={p.performanceId} className="border-t" data-testid={`report-row-${p.performanceId}`}>
                  <td className="py-1.5 pr-4">{p.title}<span className="ml-2 text-xs text-muted-foreground">{fmtShortDateTime(p.startsAt)}</span></td>
                  {COLUMNS.map(([label, get]) => <td key={label} className="px-2 text-right">{get(p)}</td>)}
                </tr>
              ))}
              {report.performances.length > 1 && (
                <tr className="border-t-2 font-semibold">
                  <td className="py-1.5 pr-4">合計</td>
                  {COLUMNS.map(([label, get]) => <td key={label} className="px-2 text-right">{get(report.totals)}</td>)}
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {report.performances.length === 0 && <p className="text-sm text-muted-foreground">公演がまだありません。</p>}
      </TableCard>
    </div>
  )
}
