"use client"

import { useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"

/**
 * 確認のダイアログを挟んでから、サーバーアクションを実行するボタン(取り消し、削除など、元に戻しにくい操作用)。
 * children には、隠し入力(hidden)を渡す。実行は、ダイアログの中のボタンだけ(form 属性で、隠しフォームに結びつく)。
 */
export function ConfirmForm({
  action,
  triggerLabel,
  triggerAriaLabel,
  title,
  description,
  confirmLabel,
  destructive = false,
  disabled = false,
  triggerVariant = "outline",
  children,
}: {
  action: (formData: FormData) => void | Promise<void>
  triggerLabel: string
  triggerAriaLabel?: string
  title: string
  description: string
  confirmLabel: string
  destructive?: boolean
  disabled?: boolean
  triggerVariant?: "outline" | "destructive" | "default" | "secondary"
  children?: React.ReactNode
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Button type="button" size="touch-sm" variant={triggerVariant} disabled={disabled} aria-label={triggerAriaLabel} onClick={() => setOpen(true)}>{triggerLabel}</Button>
      <form id={id} action={action} onSubmit={() => setBusy(true)}>{children}</form>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent aria-describedby={`${id}-d`}>
          <DialogTitle className="text-xl">{title}</DialogTitle>
          <DialogDescription id={`${id}-d`} className="text-base text-foreground">{description}</DialogDescription>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button type="submit" form={id} size="touch" variant={destructive ? "destructive" : "default"} disabled={busy}>{busy ? "処理しています..." : confirmLabel}</Button>
            <Button type="button" size="touch" variant="outline" className="border-2 border-foreground" disabled={busy} onClick={() => setOpen(false)}>やめる</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
