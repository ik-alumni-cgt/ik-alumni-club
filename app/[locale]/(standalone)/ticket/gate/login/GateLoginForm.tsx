"use client"

import { useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { Label } from "@/components/ui/label"
import { ticketAuthClient } from "@/lib/ticket/auth-client"

export function GateLoginForm() {
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    const f = new FormData(e.currentTarget)
    const { error: err } = await ticketAuthClient.signIn.email({ email: String(f.get("email")), password: String(f.get("password")) })
    if (err) {
      setLoading(false)
      setError(err.status === 429 ? "ログインの失敗が続いたため、しばらくロックしています。時間をおいてお試しください。" : "メールアドレスまたはパスワードが正しくありません。")
      return
    }
    // 受付の権限があるかは、遷移先のサーバー側で確かめる
    window.location.assign("/ticket/gate")
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border bg-white p-5">
      <h1 className="text-lg font-bold">受付スタッフ ログイン</h1>
      <p className="text-sm text-muted-foreground">IK のサイトのメールアドレスとパスワードを入力してください。</p>
      {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-base text-red-900">{error}</p>}
      <div className="space-y-1"><Label htmlFor="email">メールアドレス</Label><Input id="email" name="email" type="email" autoComplete="username" className="h-12" required /></div>
      <div className="space-y-1"><Label htmlFor="password">パスワード</Label><PasswordInput id="password" name="password" autoComplete="current-password" className="h-12" required /></div>
      <Button type="submit" size="touch" className="w-full" disabled={loading}>{loading ? "ログイン中..." : "ログイン"}</Button>
    </form>
  )
}
