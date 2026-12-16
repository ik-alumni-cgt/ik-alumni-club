import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";

export default async function MigrateLoginCallbackPage() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session?.user) {
    redirect("/migrate-login");
  }

  // LINE からメールアドレスを受け取れなかった場合、どの会員の本人かを確認できないため、
  // 既存の会員情報には紐付けず、他の手段を案内する
  if (session.user.email.endsWith("@line.me")) {
    redirect("/migrate-login?line=unavailable");
  }

  redirect("/mypage");
}
