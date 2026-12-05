"use client"

import { useEffect, useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Input } from "@/components/ui/input"

/** 検索欄。入力のたびに(0.4 秒の間をあけて)絞り込む。「絞り込む」ボタンは、なし。 */
export function SearchBox({ initial }: { initial: string }) {
  const router = useRouter()
  const path = usePathname()
  const sp = useSearchParams()
  const [v, setV] = useState(initial)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    const t = setTimeout(() => {
      const n = new URLSearchParams(sp.toString())
      if (v.trim()) n.set("q", v.trim()); else n.delete("q")
      n.delete("msg"); n.delete("t"); n.delete("hl")
      router.replace(n.size ? `${path}?${n}` : path, { scroll: false })
    }, 400)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v])
  return <Input type="search" value={v} onChange={(e) => setV(e.target.value)} placeholder="予約番号、お名前、メールアドレス" aria-label="予約番号、お名前、メールアドレスで絞り込む(入力すると、自動で絞り込みます)" className="h-12 w-full text-base md:h-11 md:max-w-sm" maxLength={100} />
}
