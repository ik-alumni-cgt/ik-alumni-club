"use client"

import { useActionState, useState } from "react"
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react"
import { enterAction, type EntryState } from "@/app/[locale]/(standalone)/ticket/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

const MESSAGES = {
  empty: "パスワードを入力してください。",
  wrong: "パスワードが違います。ご案内の文面を、もう一度ご確認ください(大文字と小文字、全角と半角は、区別します)。",
  blocked: "入力の失敗が続いたため、いったん、お休みします。約 10 分後に、もう一度お試しください。",
} as const

/** パスワードの入力。結果は画面に返す(パスワードを URL に含めない) */
export function EntryForm() {
  const [state, action, pending] = useActionState<EntryState, FormData>(enterAction, null)
  const [show, setShow] = useState(false)
  const err = state && state.error !== "closed" ? MESSAGES[state.error as keyof typeof MESSAGES] : null
  return (
    <form action={action} className="space-y-4 rounded-xl border bg-white p-4">
      {state?.error === "closed" && (
        <p className="whitespace-pre-wrap rounded-lg border border-amber-600 bg-amber-50 p-4 text-lg font-bold leading-relaxed text-amber-950" role="alert" data-testid="closed-message">{state.message}</p>
      )}
      <div className="space-y-1.5">
        <label htmlFor="passphrase" className="text-base font-bold">パスワード</label>
        <p id="passphrase-hint" className="text-sm text-muted-foreground">ご案内に書かれたパスワードを、入力してください。</p>
        <div className="flex gap-2">
          <Input
            id="passphrase"
            name="passphrase"
            type={show ? "text" : "password"}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            required
            className="h-12 flex-1 text-base"
            aria-describedby={err ? "passphrase-error" : "passphrase-hint"}
            aria-invalid={!!err}
          />
          <Button type="button" variant="outline" size="touch" className="shrink-0 border-2 border-foreground px-3" aria-pressed={show} onClick={() => setShow((v) => !v)}>
            {show ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            {show ? "隠す" : "表示"}
          </Button>
        </div>
        {err && (
          <p id="passphrase-error" className="flex items-start gap-1.5 text-sm font-medium text-red-800" role="alert" data-testid="entry-error">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{err}</span>
          </p>
        )}
      </div>
      <Button type="submit" size="touch" className="w-full" disabled={pending} aria-busy={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        {pending ? "確認しています..." : "進む"}
      </Button>
    </form>
  )
}
