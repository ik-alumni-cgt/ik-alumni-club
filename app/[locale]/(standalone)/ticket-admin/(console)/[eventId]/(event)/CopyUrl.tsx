"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"

/** 完全な URL を表示し、コピーできるようにする(クリップボードが使えない環境では、選択して手動でコピーできる) */
export function CopyUrl({ path }: { path: string }) {
  const [copied, setCopied] = useState(false)
  const url = typeof window === "undefined" ? path : `${window.location.origin}${path}`
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="公開リンクの URL" data-testid="open-url" className="h-8 w-full max-w-md rounded-md border bg-muted px-2 text-xs" />
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url)
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
          } catch {}
        }}
      >
        {copied ? "コピーしました" : "コピー"}
      </Button>
    </span>
  )
}
