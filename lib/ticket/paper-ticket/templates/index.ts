import type { PaperTemplate, PaperTemplateTarget } from "../types";
import { defaultV1 } from "./default-v1";

/** テンプレートの登録。デザインを差し替えるときは、ここに足す */
export const PAPER_TEMPLATES: Record<string, PaperTemplate> = {
  [defaultV1.id]: defaultV1,
};
export const DEFAULT_TEMPLATE_ID = defaultV1.id;

/** その公演で選べるテンプレート。専用のもの(appliesTo が真)を先に、標準を最後に並べる。先頭が既定 */
export function templatesFor(target: PaperTemplateTarget): PaperTemplate[] {
  return [...Object.values(PAPER_TEMPLATES).filter((t) => t.appliesTo?.(target)), defaultV1];
}
