"use server";

import { db } from "@/db";
import { contacts } from "@/db/schemas/contacts";
import { contactFormSchema, type ContactFormData } from "@/zod/contact";
import {
  CONTACT_CATEGORY_LABELS,
  type ContactCategory,
} from "@/components/contact/constants";
import {
  sendContactNotificationEmail,
  sendContactConfirmationEmail,
} from "@/lib/email";
import { getRecentContactCountByEmail } from "@/data/contact";
import { verifyTurnstileToken } from "@/lib/turnstile";

// 同じメールアドレスから、直近 1 時間に受け付ける件数の上限
const MAX_CONTACTS_PER_EMAIL_PER_HOUR = 3;

type SubmitContactResult =
  | { success: true }
  | { success: false; error: string };

export async function submitContact(
  formData: ContactFormData,
  turnstileToken: string
): Promise<SubmitContactResult> {
  try {
    const parsed = contactFormSchema.safeParse(formData);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "入力内容を確認してください",
      };
    }
    const data = parsed.data;

    if (
      typeof turnstileToken !== "string" ||
      turnstileToken === "" ||
      !(await verifyTurnstileToken(turnstileToken))
    ) {
      return { success: false, error: "確認に失敗しました。もう一度お試しください" };
    }

    const recentCount = await getRecentContactCountByEmail(data.email);
    if (recentCount >= MAX_CONTACTS_PER_EMAIL_PER_HOUR) {
      return {
        success: false,
        error: "お問い合わせが続いています。しばらく時間をおいてから、もう一度お試しください",
      };
    }

    await db.insert(contacts).values({
      name: data.name,
      email: data.email,
      category: data.category,
      subject: data.subject,
      body: data.body,
    });

    const categoryLabel =
      CONTACT_CATEGORY_LABELS[data.category as ContactCategory];

    await sendContactNotificationEmail({
      name: data.name,
      email: data.email,
      category: categoryLabel,
      subject: data.subject,
      body: data.body,
    });

    await sendContactConfirmationEmail({
      email: data.email,
      category: categoryLabel,
    });

    return { success: true };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "予期しないエラーが発生しました";
    console.error("[submitContact] エラー:", error);
    return { success: false, error: message };
  }
}
