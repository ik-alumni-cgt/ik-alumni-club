import { createAuthClient } from "better-auth/react"

/** 受付の画面のログイン。サブドメイン(ticket.)でも使えるよう、接続先は固定せず、開いているホストの /api/auth を使う */
export const ticketAuthClient = createAuthClient()
