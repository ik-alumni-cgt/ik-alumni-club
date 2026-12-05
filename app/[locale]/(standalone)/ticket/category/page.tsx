import { Check } from "lucide-react"
import { redirect } from "next/navigation"
import { setCategoryAction } from "@/app/[locale]/(standalone)/ticket/actions"
import { requireEntry } from "@/app/[locale]/(standalone)/ticket/guard"
import { SubmitButton } from "@/app/[locale]/(standalone)/ticket/SubmitButton"
import { db } from "@/db"
import { listMyHolds } from "@/lib/ticket/holds"
import { describeLimits } from "@/lib/ticket/labels"

const ERRORS: Record<string, string> = {
  none: "区分を選んでください。",
  holding: "席を確保している間は、区分を変えられません。座席の選択の画面で、確保を解除してから、変更してください",
}

/** 区分の選択(自己申告。必須)。区分ごとに、購入の制限が決まる。区分がない種別は、この画面を使わない */
export default async function CategoryPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams
  const { sid, entry, view } = await requireEntry({ allowNoCategory: true })
  if (view.categories.length === 0) redirect("/ticket/select")
  if (!view.admitted) redirect("/ticket/wait")
  const holding = (await listMyHolds(db, { eventId: entry.eventId, sessionId: sid })).length > 0
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div>
        <p className="text-sm text-muted-foreground">{view.event.name}</p>
        <h1 className="text-balance text-2xl font-bold leading-snug" data-testid="type-heading">{view.type.heading}</h1>
      </div>
      <form action={setCategoryAction} className="space-y-4 rounded-xl border bg-white p-4">
        <fieldset className="space-y-3">
          <legend className="mb-1 text-lg font-bold">ご利用区分を、お選びください</legend>
          <p className="text-sm text-muted-foreground">あてはまる区分を、お選びください。区分によって、買える枚数が違います。ご登録の内容と合わないときは、事務局から、ご連絡することがあります。</p>
          {view.categories.map((c) => (
            <label key={c.id} className="relative flex min-h-[72px] cursor-pointer items-start gap-3 rounded-xl border border-border p-3 has-[:checked]:border-2 has-[:checked]:border-foreground has-[:checked]:bg-muted has-[:disabled]:opacity-60" data-testid={`category-${c.name}`}>
              <input type="radio" name="categoryId" value={c.id} required defaultChecked={c.id === view.category?.id} disabled={holding && c.id !== view.category?.id} className="peer mt-1 size-6 shrink-0 accent-foreground" />
              <span className="flex-1">
                <span className="block text-lg font-bold">{c.name}</span>
                <span className="block text-sm text-foreground">{describeLimits(c.limits).join(" / ")}</span>
              </span>
              <span aria-hidden="true" className="hidden size-6 shrink-0 place-items-center rounded-full bg-foreground text-white peer-checked:grid"><Check className="size-4" /></span>
            </label>
          ))}
        </fieldset>
        {e && ERRORS[e] && <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-base text-red-900" role="alert">{ERRORS[e]}</p>}
        {holding && <p className="rounded-lg border border-amber-600 bg-amber-50 p-3 text-base text-amber-950">席を確保している間は、区分を変えられません。</p>}
        <SubmitButton size="touch" className="w-full" pendingLabel="確認しています...">次へ(公演を選ぶ)</SubmitButton>
      </form>
    </div>
  )
}
