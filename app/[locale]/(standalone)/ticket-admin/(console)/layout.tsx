import type { Metadata } from "next"
import Link from "next/link"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { AdminHeader } from "@/components/admin-dashboard/admin-header"
import { AdminSidebar } from "@/components/admin-dashboard/admin-sidebar"
import { requireTicketAdmin } from "@/lib/ticket/auth"

export const metadata: Metadata = { title: "チケット管理" }
export const dynamic = "force-dynamic"

/** チケット管理の画面。サイトの管理画面と同じ枠(サイドバーとヘッダー)を使う。ログインは、IK の管理者のアカウント */
export default async function TicketAdminLayout({ children }: { children: React.ReactNode }) {
  await requireTicketAdmin()
  return (
    <div className="bg-[#fafafa] font-sans">
      <SidebarProvider>
        <div className="contents print:hidden"><AdminSidebar /></div>
        <SidebarInset>
          <div className="contents print:hidden"><AdminHeader /></div>
          <main className="min-w-0 flex-1 p-4">
            <div className="mx-auto max-w-screen-2xl space-y-4">
              <div className="flex justify-end print:hidden">
                <Link href="/ticket/gate" target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center text-sm underline underline-offset-4">受付の画面を開く</Link>
              </div>
              {children}
            </div>
          </main>
        </SidebarInset>
      </SidebarProvider>
    </div>
  )
}
