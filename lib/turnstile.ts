import "server-only";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Cloudflare Turnstile のトークンをサーバー側で検証する
 * 本番でシークレットキーが未設定の場合は失敗扱い（Fail Fast）。
 * 開発環境のみ、未設定ならスキップする。
 */
export const verifyTurnstileToken = async (token: string): Promise<boolean> => {
  const secret = process.env.TURNSTILE_SECRET_KEY;

  if (!secret) {
    if (process.env.NODE_ENV !== "production") {
      console.warn("TURNSTILE_SECRET_KEY is not set. Skipping verification.");
      return true;
    }
    console.error("TURNSTILE_SECRET_KEY is not set.");
    return false;
  }

  try {
    const response = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token }),
    });
    const result = (await response.json()) as { success?: boolean };
    return result.success === true;
  } catch (error) {
    console.error("Turnstile verification failed:", error);
    return false;
  }
};
