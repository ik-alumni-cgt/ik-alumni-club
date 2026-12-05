/** リクエストの接続元 IP。プロキシ（Vercel など）が付ける転送ヘッダーから取る。取れないときは null */
export function clientIp(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip") || null;
}
