import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

/**
 * 予約者の識別は、署名付き Cookie で行う（アカウントを作らない）。
 * - tk_sid: セッション ID。仮押さえと認証コードの所有者の識別に使う。
 * - tk_entry: 入口(パスワード、または公開リンク)を通った、イベントと受付種別(イベント単位。署名つき。"<イベント ID>|<種別 ID>|<区分 ID(なければ空)>")。
 *   Cookie は入室の証明にすぎず、受付期間は、操作のたびに、サーバーが DB の時刻で確かめる。
 * 署名の鍵は環境変数 TICKET_SESSION_SECRET。本番で未設定のときは、起動時ではなく利用時にエラーにする。
 */
const SID_COOKIE = "tk_sid";
const MAX_AGE = 60 * 60 * 6;

function secret() {
  const s = process.env.TICKET_SESSION_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") throw new Error("TICKET_SESSION_SECRET が未設定です");
  return "dev-only-ticket-session-secret";
}

function sign(value: string) {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

function pack(value: string) {
  return `${value}.${sign(value)}`;
}

function unpack(raw: string | undefined) {
  if (!raw) return null;
  const i = raw.lastIndexOf(".");
  if (i < 0) return null;
  const value = raw.slice(0, i);
  const given = Buffer.from(raw.slice(i + 1));
  const expected = Buffer.from(sign(value));
  return given.length === expected.length && timingSafeEqual(given, expected) ? value : null;
}

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/ticket",
  maxAge: MAX_AGE,
});

/** ページ（読み取りのみ）から呼ぶ。Cookie が無い、または署名が合わないときは null */
export async function readSessionId() {
  return unpack((await cookies()).get(SID_COOKIE)?.value);
}

/** Server Action から呼ぶ。Cookie が無ければ作る */
export async function ensureSessionId() {
  const jar = await cookies();
  const existing = unpack(jar.get(SID_COOKIE)?.value);
  if (existing) return existing;
  const sid = randomBytes(18).toString("base64url");
  jar.set(SID_COOKIE, pack(sid), cookieOptions());
  return sid;
}

const ENTRY_COOKIE = "tk_entry"

export async function setEntryCookie(eventId: string, typeId: string, categoryId?: string | null) {
  (await cookies()).set(ENTRY_COOKIE, pack(`${eventId}|${typeId}|${categoryId ?? ""}`), cookieOptions())
}

/** 入室の Cookie(署名つき)から、イベント、受付種別、選んだ区分(なければ null)を取り出す。無い、署名が合わない、形式が違うときは null */
export async function readEntry(): Promise<{ eventId: string; typeId: string; categoryId: string | null } | null> {
  const v = unpack((await cookies()).get(ENTRY_COOKIE)?.value)
  if (!v) return null
  const [eventId, typeId, categoryId = "", ...rest] = v.split("|")
  return eventId && typeId && rest.length === 0 ? { eventId, typeId, categoryId: categoryId || null } : null
}

export async function clearEntryCookie() {
  (await cookies()).delete({ name: ENTRY_COOKIE, path: "/ticket" })
}
