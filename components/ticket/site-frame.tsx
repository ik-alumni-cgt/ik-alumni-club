"use client"

import type { ReactNode } from "react"
import Image from "next/image"
import { usePathname } from "next/navigation"
import { Header } from "@/components/header/header"
import { Footer } from "@/components/footer/footer"
import logoRed from "@/components/header/logo_red.png"

/** チケットのお客様の画面は、サイトと同じヘッダーとフッターで囲む。受付と座席選びは、固定のメニューボタンが操作に重なるため、ロゴと本文だけにする */
export function SiteFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? ""
  const isCompact = pathname.includes("/ticket/gate") || pathname.includes("/ticket/seats")
  if (isCompact)
    return (
      <main className="mx-auto max-w-6xl px-4 py-4">
        <Image src={logoRed} alt="IK ALUMNI CGT" width={200} height={29} className="mx-auto mb-4 h-auto w-[200px]" />
        {children}
      </main>
    )
  return (
    <>
      <Header />
      <main className="container mx-auto max-w-6xl px-4 pt-6 pb-24">
        <p className="main-text mb-8">TICKET</p>
        {children}
      </main>
      <Footer />
    </>
  )
}
