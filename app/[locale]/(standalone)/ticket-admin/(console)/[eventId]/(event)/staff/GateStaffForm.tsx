"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { createGateStaffAction } from "@/app/[locale]/(standalone)/ticket-admin/(console)/actions"

/** 受付スタッフの追加。IK のサイトに登録済みのメールアドレスを指定する */
export function GateStaffForm({ eventId }: { eventId: string }) {
  const [state, action, pending] = useActionState(createGateStaffAction, null)
  return (
    <div className="space-y-3">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="eventId" value={eventId} />
        <div className="space-y-2"><Label htmlFor="gemail">IK のサイトに登録済みのメールアドレス</Label><Input id="gemail" name="email" type="email" required className="w-72" /></div>
        <Button type="submit" disabled={pending}>受付スタッフを追加</Button>
      </form>
      {state?.message && <p className="text-sm" role="status">{state.message}</p>}
    </div>
  )
}
