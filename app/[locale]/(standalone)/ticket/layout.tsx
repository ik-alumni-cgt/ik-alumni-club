import type { Metadata } from "next"
import { SiteFrame } from "@/components/ticket/site-frame"

export const metadata: Metadata = { title: "チケット", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

export default function TicketLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="ticket-ui min-h-screen bg-background text-foreground">
      <SiteFrame>{children}</SiteFrame>
    </div>
  )
}
