import { notFound } from "next/navigation"
import { TableCard } from "@/components/ticket/table-card"
import { StatusBadge } from "@/components/ticket/status-badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { listCategories, listPhaseTypes, MAX_CATEGORIES, MAX_PHASE_TYPES, ownedEvent } from "@/lib/ticket/admin"
import { describeLimits, fmtYen } from "@/lib/ticket/labels"
import { addCategoryAction, deleteCategoryAction, moveCategoryAction, setTypeLimitsAction, updateCategoryAction, addPhaseTypeAction, deletePhaseTypeAction, movePhaseTypeAction, renamePhaseTypeAction, setPassphraseAction, setPriceAction, setTypeTextsAction } from "@/app/[locale]/(standalone)/ticket-admin/(console)/actions"
import { Flash } from "@/app/[locale]/(standalone)/ticket-admin/(console)/Flash"
import { CopyUrl } from "../CopyUrl"
import { defaultTypeHeading, DEFAULT_CLOSED_MESSAGE, ENTRY_HEADING_MAX, ENTRY_TEXT_MAX } from "@/lib/ticket/entry"

export default async function PhaseTypesPage({ params, searchParams }: { params: Promise<{ eventId: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { org } = await requireTicketAdmin()
  const { eventId } = await params
  const { msg } = await searchParams
  const event = await ownedEvent(db, org.id, eventId)
  const types = await listPhaseTypes(db, org.id, eventId)
  const categories = (await listCategories(db, org.id, eventId)) ?? []
  if (!event || !types) notFound()
  const closed = event.status === "closed"

  return (
    <div className="space-y-6">
      <Flash msg={msg} />
      <TableCard title="適用される購入の制限(一覧)">
        <p className="mb-3 text-sm text-muted-foreground">
          同じメールアドレスの有効なチケット(キャンセル済みは数えません。過去の申込を含みます)を、全公演で通算して数えます。数える対象は、同じ受付種別で買ったチケットです(区分をまたいで通算します)。
          別のメールアドレスは、別の枠です。この制限に加えて、公演ごとの「受付の設定」にある上限(1 回の上限、公演の合計上限)も、そのまま適用されます。公演ごとの「同時に押さえられる席数」も、そのままです。
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="limits-table">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">受付種別(区分)</th><th>1 公演あたり</th><th>選べる公演数</th><th>全公演の合計</th></tr></thead>
            <tbody>
              {types.flatMap((t) => {
                const cs = categories.filter((c) => c.typeId === t.id)
                const fmt = (n: number | null) => (n === null ? "制限なし" : n)
                return cs.length === 0
                  ? [<tr key={t.id} className="border-t"><td className="py-1">{t.name}</td><td>{fmt(t.limitPerPerformance)}</td><td>{fmt(t.limitPerformances)}</td><td>{fmt(t.limitTotal)}</td></tr>]
                  : cs.map((c) => <tr key={c.id} className="border-t"><td className="py-1">{t.name} {c.name}</td><td>{fmt(c.limitPerPerformance)}</td><td>{fmt(c.limitPerformances)}</td><td>{fmt(c.limitTotal)}</td></tr>)
              })}
            </tbody>
          </table>
        </div>
      </TableCard>
      <TableCard title="受付種別(先行受付の区分)">
        <p className="mb-3 text-sm text-muted-foreground">
          予約画面に表示される区分です(例: 一般、関係者)。追加、名前の変更、並べ替え、削除ができます(最大 {MAX_PHASE_TYPES} 個)。
          受付の開始日時と枚数の上限は、公演ごとの「受付の設定」で決めます。合言葉は、種別ごとに共通です(全公演で同じ)。
          価格は、種別ごとに 1 枚あたりの円(0 は無料。無料の種別は、振込の案内を出しません)を設定します。後から変えても、予約済みの人の金額は変わりません。
          合言葉は、入口(/ticket)で入力されると、その合言葉の種別が決まります。そのため、他の種別(他のイベントを含む)と同じ合言葉は設定できません。
          合言葉なしにした種別は、専用の公開リンクから入ります。入室後の画面の見出し、案内文、期間外のメッセージも、種別ごとに設定できます(すぐ反映されます)。
          会員名簿との照合は行わないため、合言葉が共有されると、対象外の人も予約できます。後から変更しても、予約済みの人には影響しません。
        </p>
        <ul className="space-y-3">
          {types.map((t, i) => (
            <li key={t.id} className="rounded-lg border p-3" data-testid={`type-${t.name}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-6 text-center text-xs text-muted-foreground">{i + 1}</span>
                {!closed && (
                  <>
                    <form action={movePhaseTypeAction}><input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="typeId" value={t.id} /><input type="hidden" name="direction" value="up" /><Button type="submit" size="xs" variant="outline" disabled={i === 0} aria-label={`${t.name} を上へ`}>上へ</Button></form>
                    <form action={movePhaseTypeAction}><input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="typeId" value={t.id} /><input type="hidden" name="direction" value="down" /><Button type="submit" size="xs" variant="outline" disabled={i === types.length - 1} aria-label={`${t.name} を下へ`}>下へ</Button></form>
                    <form action={renamePhaseTypeAction} className="flex items-center gap-2">
                      <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="typeId" value={t.id} />
                      <Input name="name" defaultValue={t.name} maxLength={30} aria-label={`${t.name} の名前`} className="h-8 w-44" />
                      <Button type="submit" size="xs" variant="outline">名前を保存</Button>
                    </form>
                  </>
                )}
                {closed && <span className="font-medium">{t.name}</span>}
                <StatusBadge tone={t.hasPassphrase ? "green" : "slate"}>{t.hasPassphrase ? "合言葉あり" : "合言葉なし"}</StatusBadge>
                <StatusBadge tone={t.priceYen > 0 ? "amber" : "slate"}>{fmtYen(t.priceYen)}</StatusBadge>
                <span className="text-xs text-muted-foreground">予約 {t.used} 件</span>
              </div>
              {!closed && (
                <div className="mt-3 space-y-3 rounded border bg-muted/30 p-3" data-testid={`limits-${t.name}`}>
                  <p className="text-xs font-semibold">購入の制限(同じメールアドレス、全公演を通算。空欄は制限なし)</p>
                  {categories.filter((c) => c.typeId === t.id).length === 0 ? (
                    <form action={setTypeLimitsAction} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="typeId" value={t.id} />
                      <div className="space-y-1"><Label htmlFor={`${t.id}-lpp`}>1 公演あたり(枚)</Label><Input id={`${t.id}-lpp`} name="limitPerPerformance" type="number" min={1} defaultValue={t.limitPerPerformance ?? ""} className="h-8 w-28" /></div>
                      <div className="space-y-1"><Label htmlFor={`${t.id}-lps`}>選べる公演数</Label><Input id={`${t.id}-lps`} name="limitPerformances" type="number" min={1} defaultValue={t.limitPerformances ?? ""} className="h-8 w-28" /></div>
                      <div className="space-y-1"><Label htmlFor={`${t.id}-ltt`}>全公演の合計(枚)</Label><Input id={`${t.id}-ltt`} name="limitTotal" type="number" min={1} defaultValue={t.limitTotal ?? ""} className="h-8 w-28" /></div>
                      <Button type="submit" size="xs">制限を保存</Button>
                    </form>
                  ) : (
                    <p className="text-xs text-muted-foreground">この種別は、区分があるため、区分ごとの制限が使われます(下の区分で設定します)。</p>
                  )}
                  <p className="text-xs font-semibold">区分(自己申告。入室後に、選択が必須になります。区分ごとの制限を持ちます)</p>
                  {categories.filter((c) => c.typeId === t.id).map((c, ci, arr) => (
                    <div key={c.id} className="flex flex-wrap items-end gap-2 rounded border bg-background p-2" data-testid={`category-${t.name}-${c.name}`}>
                      <form action={updateCategoryAction} className="flex flex-wrap items-end gap-2">
                        <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="categoryId" value={c.id} />
                        <div className="space-y-1"><Label htmlFor={`${c.id}-n`}>区分の名前</Label><Input id={`${c.id}-n`} name="name" defaultValue={c.name} maxLength={30} className="h-8 w-36" /></div>
                        <div className="space-y-1"><Label htmlFor={`${c.id}-a`}>1 公演あたり</Label><Input id={`${c.id}-a`} name="limitPerPerformance" type="number" min={1} defaultValue={c.limitPerPerformance ?? ""} className="h-8 w-24" /></div>
                        <div className="space-y-1"><Label htmlFor={`${c.id}-b`}>選べる公演数</Label><Input id={`${c.id}-b`} name="limitPerformances" type="number" min={1} defaultValue={c.limitPerformances ?? ""} className="h-8 w-24" /></div>
                        <div className="space-y-1"><Label htmlFor={`${c.id}-c`}>全公演の合計</Label><Input id={`${c.id}-c`} name="limitTotal" type="number" min={1} defaultValue={c.limitTotal ?? ""} className="h-8 w-24" /></div>
                        <Button type="submit" size="xs">保存</Button>
                      </form>
                      <form action={moveCategoryAction}><input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="categoryId" value={c.id} /><input type="hidden" name="direction" value="up" /><Button type="submit" size="xs" variant="outline" disabled={ci === 0} aria-label={`${c.name} を上へ`}>上へ</Button></form>
                      <form action={moveCategoryAction}><input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="categoryId" value={c.id} /><input type="hidden" name="direction" value="down" /><Button type="submit" size="xs" variant="outline" disabled={ci === arr.length - 1} aria-label={`${c.name} を下へ`}>下へ</Button></form>
                      <form action={deleteCategoryAction}><input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="categoryId" value={c.id} /><Button type="submit" size="xs" variant="destructive" aria-label={`${c.name} を削除`}>削除</Button></form>
                      <span className="text-xs text-muted-foreground">申込 {c.used} 件({describeLimits({ perPerformance: c.limitPerPerformance, performances: c.limitPerformances, total: c.limitTotal }).join(" / ")})</span>
                    </div>
                  ))}
                  {categories.filter((c) => c.typeId === t.id).length < MAX_CATEGORIES && (
                    <form action={addCategoryAction} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="typeId" value={t.id} />
                      <div className="space-y-1"><Label htmlFor={`${t.id}-cn`}>新しい区分の名前</Label><Input id={`${t.id}-cn`} name="name" maxLength={30} placeholder="例: 個人会員" className="h-8 w-36" /></div>
                      <div className="space-y-1"><Label htmlFor={`${t.id}-ca`}>1 公演あたり</Label><Input id={`${t.id}-ca`} name="limitPerPerformance" type="number" min={1} className="h-8 w-24" /></div>
                      <div className="space-y-1"><Label htmlFor={`${t.id}-cb`}>選べる公演数</Label><Input id={`${t.id}-cb`} name="limitPerformances" type="number" min={1} className="h-8 w-24" /></div>
                      <div className="space-y-1"><Label htmlFor={`${t.id}-cc`}>全公演の合計</Label><Input id={`${t.id}-cc`} name="limitTotal" type="number" min={1} className="h-8 w-24" /></div>
                      <Button type="submit" size="xs" variant="outline">区分を追加</Button>
                    </form>
                  )}
                </div>
              )}
              {!closed && (
                <form action={setTypeTextsAction} className="mt-3 grid gap-2 rounded border bg-muted/30 p-3 sm:grid-cols-2" data-testid={`texts-${t.name}`}>
                  <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="typeId" value={t.id} />
                  <div className="space-y-1"><Label htmlFor={`${t.id}-heading`}>入室後の見出し(空欄は「{defaultTypeHeading(t.name)}」)</Label><Input id={`${t.id}-heading`} name="heading" maxLength={ENTRY_HEADING_MAX} defaultValue={t.heading ?? ""} /></div>
                  <div className="space-y-1"><Label htmlFor={`${t.id}-linkKey`}>公開リンクのキー(半角英数字とハイフン。合言葉なしの種別だけで有効)</Label><Input id={`${t.id}-linkKey`} name="linkKey" maxLength={40} defaultValue={t.linkKey ?? ""} /></div>
                  <div className="space-y-1 sm:col-span-2"><Label htmlFor={`${t.id}-guide`}>入室後の案内文(最大 {ENTRY_TEXT_MAX} 文字。空欄は出さない)</Label><textarea id={`${t.id}-guide`} name="guide" rows={2} maxLength={ENTRY_TEXT_MAX} defaultValue={t.guide ?? ""} className="w-full rounded-md border bg-background px-3 py-2 text-sm" /></div>
                  <div className="space-y-1 sm:col-span-2"><Label htmlFor={`${t.id}-closed`}>期間外のメッセージ(空欄は「{DEFAULT_CLOSED_MESSAGE}」。日付は、書いたときだけ出ます)</Label><textarea id={`${t.id}-closed`} name="closedMessage" rows={2} maxLength={ENTRY_TEXT_MAX} defaultValue={t.closedMessage ?? ""} className="w-full rounded-md border bg-background px-3 py-2 text-sm" /></div>
                  {!t.hasPassphrase && t.linkKey && (
                    <div className="space-y-1 sm:col-span-2"><p className="text-xs font-semibold">公開リンク(受付期間内だけ入れます)</p><CopyUrl path={`/ticket/open/${t.linkKey}`} /></div>
                  )}
                  <div className="sm:col-span-2"><Button type="submit" size="xs">画面の文言とリンクを保存</Button></div>
                </form>
              )}
              {!closed && (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <form action={setPassphraseAction} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="typeId" value={t.id} />
                    <Input name="passphrase" autoComplete="off" placeholder="新しい合言葉" aria-label={`${t.name} の合言葉`} className="h-8 w-44" />
                    <Button type="submit" size="xs">合言葉を設定</Button>
                    <Button type="submit" size="xs" variant="outline" name="clear" value="1">なしにする</Button>
                  </form>
                  <form action={setPriceAction} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="typeId" value={t.id} />
                    <Input name="priceYen" type="number" inputMode="numeric" min={0} step={1} required defaultValue={t.priceYen} aria-label={`${t.name} の価格(円)`} className="h-8 w-28" />
                    <span className="text-xs text-muted-foreground">円 / 1 枚</span>
                    <Button type="submit" size="xs" variant="outline">価格を保存</Button>
                  </form>
                  <form action={deletePhaseTypeAction} className="ml-auto">
                    <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="typeId" value={t.id} />
                    <Button type="submit" size="xs" variant="destructive" aria-label={`${t.name} を削除`}>削除</Button>
                  </form>
                </div>
              )}
            </li>
          ))}
        </ul>
        {!closed && (
          <form action={addPhaseTypeAction} className="mt-4 flex flex-wrap items-end gap-3 border-t pt-4">
            <input type="hidden" name="eventId" value={eventId} />
            <div className="space-y-2"><Label htmlFor="newtype">新しい受付種別の名前</Label><Input id="newtype" name="name" required maxLength={30} placeholder="例: 協賛企業" className="w-56" /></div>
            <Button type="submit">受付種別を追加</Button>
          </form>
        )}
      </TableCard>
    </div>
  )
}
