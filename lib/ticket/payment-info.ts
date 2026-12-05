/**
 * 振込先の口座の項目(イベントの設定)。お客様の画面(コピーボタン付き)とメールに、項目ごとに載せる。
 * 補足(自由な文章)は、イベントの paymentGuide に入る(既存の案内文の後方互換)。
 */
export const ACCOUNT_TYPE_LABEL = { ordinary: "普通", current: "当座" } as const

export type BankAccountType = keyof typeof ACCOUNT_TYPE_LABEL

export type BankInfo = {
  bankName: string
  branchName: string
  accountType: BankAccountType
  accountNumber: string
  accountHolder: string
}

/** 各項目の文字数の上限(トリム後) */
export const BANK_TEXT_MAX = 50

/** イベントの行から、口座の項目を取り出す。1 つでも欠けているときは null(口座の項目は出さない) */
export function bankFromRow(r: {
  bankName: string | null
  bankBranch: string | null
  bankAccountType: BankAccountType | null
  bankAccountNumber: string | null
  bankAccountHolder: string | null
}): BankInfo | null {
  if (!r.bankName || !r.bankBranch || !r.bankAccountType || !r.bankAccountNumber || !r.bankAccountHolder) return null
  return { bankName: r.bankName, branchName: r.bankBranch, accountType: r.bankAccountType, accountNumber: r.bankAccountNumber, accountHolder: r.bankAccountHolder }
}

/** 入力の検証。すべて空なら { ok: true, bank: null }(未設定)。一部だけ入力、または不正は、理由を返す */
export function cleanBankInput(raw: { bankName: string; branchName: string; accountType: string; accountNumber: string; accountHolder: string }):
  | { ok: true; bank: BankInfo | null }
  | { ok: false; reason: "incomplete" | "invalid_type" | "invalid_number" | "too_long" } {
  const s = (v: string) => v.normalize("NFKC").replace(/\s+/g, " ").trim()
  const bankName = s(raw.bankName)
  const branchName = s(raw.branchName)
  const accountNumber = s(raw.accountNumber).replace(/[-\s]/g, "")
  // 口座名義は、半角カナと全角カナの違いを保つため、NFKC にしない(空白だけ整える)
  const accountHolder = raw.accountHolder.replace(/\s+/g, " ").trim()
  const type = raw.accountType.trim()
  if (!bankName && !branchName && !accountNumber && !accountHolder && !type) return { ok: true, bank: null }
  if (!bankName || !branchName || !accountNumber || !accountHolder || !type) return { ok: false, reason: "incomplete" }
  if (type !== "ordinary" && type !== "current") return { ok: false, reason: "invalid_type" }
  if (!/^\d{1,8}$/.test(accountNumber)) return { ok: false, reason: "invalid_number" }
  if ([bankName, branchName, accountHolder].some((x) => [...x].length > BANK_TEXT_MAX)) return { ok: false, reason: "too_long" }
  return { ok: true, bank: { bankName, branchName, accountType: type, accountNumber, accountHolder } }
}

/** プレーンテキスト(メール)用の、口座の項目の行 */
export function bankTextLines(b: BankInfo): string[] {
  return [`銀行名: ${b.bankName}`, `支店名: ${b.branchName}`, `口座の種類: ${ACCOUNT_TYPE_LABEL[b.accountType]}`, `口座番号: ${b.accountNumber}`, `口座名義: ${b.accountHolder}`]
}
