import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";

/** 推測できないトークン（192 ビット）。チケット URL と予約の管理リンクに使う */
export function randomToken() {
  return randomBytes(24).toString("base64url");
}

export function sha256Hex(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

// 0 と O、1 と I と L など、読み間違えやすい文字を除く

/**
 * 予約番号(数字 8 桁)。振込名義の末尾に付けてもらい、受付での代替確認にも使う。
 * 認証コード(数字 6 桁)と取り違えないよう 8 桁にし、表計算ソフトで先頭の 0 が落ちないよう、先頭は 1 から 9 にする。
 */
export function newReservationCode() {
  let code = String(randomInt(1, 10));
  for (let i = 1; i < 8; i++) code += String(randomInt(0, 10));
  return code;
}

/** 認証コード（6 桁の数字） */
export function newVerificationCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** 認証コードの保存形式。認証の行 ID を混ぜて、同じコードでもハッシュが一致しないようにする */
export function hashVerificationCode(verificationId: string, code: string) {
  return sha256Hex(`${verificationId}:${code}`);
}

export function safeEqualHex(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** メールアドレスの正規化（前後の空白除去、小文字）。枚数の合算はこの値で行う */
export function normalizeEmail(raw: string) {
  const email = raw.trim().toLowerCase();
  // 厳密な検証は配信側に任せる。明らかに不正なものだけ弾く
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function scryptAsync(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 32, { N: 16384, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

/** 合言葉のハッシュ。形式: scrypt$<salt hex>$<hash hex> */
export async function hashPassphrase(passphrase: string) {
  const salt = randomBytes(16);
  const key = await scryptAsync(passphrase.normalize("NFKC").trim(), salt);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

export async function verifyPassphrase(passphrase: string, stored: string) {
  const [scheme, saltHex, keyHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !keyHex) return false;
  const key = await scryptAsync(passphrase.normalize("NFKC").trim(), Buffer.from(saltHex, "hex"));
  return safeEqualHex(key.toString("hex"), keyHex);
}
