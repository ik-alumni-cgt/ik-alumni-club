"use client"

import { useEffect, useRef } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"

type Item = { href: string; label: string; exact?: boolean }

/** 画面を分けるタブ(現在のページを強調する)。狭い画面では、横にスクロールでき、右端のフェードで、続きがあることを示す。現在のタブは、見える位置へ寄せる */
export function TicketTabs({ items, label }: { items: Item[]; label: string }) {
  const path = usePathname()
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-current="page"]')
    el?.scrollIntoView({ inline: "center", block: "nearest" })
  }, [path])
  return (
    <div className="relative min-w-0">
      <nav ref={ref} aria-label={label} className="-mb-px flex gap-1 overflow-x-auto border-b">
        {items.map((i) => {
          const active = i.exact ? path === i.href : path === i.href || path.startsWith(`${i.href}/`)
          return (
            <Link
              key={i.href}
              href={i.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm font-medium transition-colors",
                active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
              )}
            >
              {i.label}
            </Link>
          )
        })}
      </nav>
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background to-transparent md:hidden" />
    </div>
  )
}
