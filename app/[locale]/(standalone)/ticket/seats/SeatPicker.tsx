"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { AlertCircle, Check, ChevronLeft, CircleCheck, Loader2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { confirmAction, holdAction, issueCodeAction, releaseAction, seatStatusAction, verifyCodeAction } from "@/app/[locale]/(standalone)/ticket/actions"
import { APPLICANT_NAME_MAX, cleanApplicantName, toKatakanaName, describeLimits, fmtDate, fmtShortDate, fmtTime, fmtYen, limitMessage, AGREEMENT_SUPPLEMENT_NOTE, PAYMENT_AGREEMENT_TEXT, REASON_TEXT, SECTION_LABEL } from "@/lib/ticket/labels"
import type { SeatStatusCode } from "@/lib/ticket/queries"
import { HoldTimer } from "./HoldTimer"
import { computeBounds, RowLabels, rowLabelsOf, SEAT_STYLE, SEAT_W, SeatIcon, SeatMap, sectionRanges, type Seat, type SeatState } from "./SeatMap"

/** サーバーから届く、圧縮した座席の配列を、描画用の形に戻す(行: [ID の後ろ半分, 区画, 列, 番号, x, y, 回転, 車椅子席, 区域]) */
export type PackedLayout = { idPrefix: string; sections: string[]; areas: string[]; rows: (string | number)[][] }
function unpack(p: PackedLayout): Seat[] {
  return p.rows.map((r) => ({
    id: p.idPrefix + r[0],
    section: p.sections[r[1] as number] as Seat["section"],
    row: r[2] as number,
    no: r[3] as number,
    x: r[4] as number,
    y: r[5] as number,
    r: r[6] as number,
    w: r[7] === 1,
    area: p.areas[r[8] as number],
  }))
}

export type PerfTab = { id: string; title: string; doorsAt: string | null; startsAt: string | null; maxSeats: number; holdMinutes: number }
type Hold = { performanceId: string; seatId: string; expiresAt: string }
type SheetStep = "review" | "email" | "name"

/** 席が、この大きさ(px)以上に見えるときだけ、席を選べる(誤タップを防ぐ) */
const SELECTABLE_SEAT_PX = 24
const SECTION_ORDER = { "1-2F": 0, "3F": 1, "4F": 2 } as const

const desktopQuery = "(min-width:1024px)"
function useIsDesktop() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(desktopQuery)
      m.addEventListener("change", cb)
      return () => m.removeEventListener("change", cb)
    },
    () => window.matchMedia(desktopQuery).matches,
    () => false,
  )
}

/** 文字の下に出す、入力欄のエラー(赤、アイコンつき)。aria-live で読み上げる */
function FieldError({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <p id={id} role="alert" className="flex items-start gap-1.5 text-sm font-medium text-red-800">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}

export function SeatPicker(props: {
  eventId: string
  eventName: string
  performances: PerfTab[]
  currentId: string
  packed: PackedLayout
  /** 現在の公演の予約不可席の ID(座席表に描画しない席) */
  hiddenIds: string[]
  /** 現在の公演の、空き以外の席の状態(空きの席は、含めない。通信量を減らすため) */
  initialTaken: Record<string, SeatStatusCode>
  /** 自分の有効な仮押さえ(全公演) */
  initialHolds: Hold[]
  /** コードを送信済みで、まだ有効なときのメールアドレス(画面を読み込み直しても、コード入力から再開する) */
  resumeEmail: string | null
  kindLabel: string
  /** この受付種別の 1 枚あたりの価格(円)。0 は無料 */
  priceYen: number
  /** 適用される購入の制限(区分がある種別は、選んだ区分の制限)と、区分の名前 */
  limits: { perPerformance: number | null; performances: number | null; total: number | null }
  categoryName: string | null
  /** コード送信済みのメールアドレスが、確認済みか(確認済みなら、確定のとき、コードの再入力は要らない) */
  initialVerified: boolean
  /** 確認済みのメールアドレスで、すでに持っているチケット(公演ごとの枚数) */
  initialOwned: { performanceId: string; title: string; startsAt: string | null; count: number }[]
}) {
  const router = useRouter()
  const isDesktop = useIsDesktop()
  const layout = useMemo(() => unpack(props.packed), [props.packed])
  const bounds = useMemo(() => computeBounds(layout), [layout])
  const rowLabels = useMemo(() => rowLabelsOf(layout), [layout])
  const ranges = useMemo(() => sectionRanges(layout), [layout])
  const [current, setCurrent] = useState(props.currentId)
  const [hiddenIds, setHiddenIds] = useState(props.hiddenIds)
  const [taken, setTaken] = useState(props.initialTaken)
  const [holds, setHolds] = useState<Hold[]>(props.initialHolds)
  const [switching, setSwitching] = useState(false)
  const perf = props.performances.find((p) => p.id === current) ?? props.performances[0]
  const visibleIds = useMemo(() => {
    const hidden = new Set(hiddenIds)
    return layout.map((s) => s.id).filter((id) => !hidden.has(id))
  }, [layout, hiddenIds])
  const statuses = useMemo(() => Object.fromEntries(visibleIds.map((id) => [id, taken[id] ?? "a"])) as Record<string, SeatStatusCode>, [visibleIds, taken])
  const [selectedBy, setSelectedBy] = useState<Record<string, string[]>>({})
  const selected = selectedBy[current] ?? []

  // --- 座席表の拡大(全体 = 画面に収まる大きさ。席が大きく見える倍率でだけ、席を選べる) ---
  const mapRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [zoom, setZoom] = useState(1)
  const [sectionNow, setSectionNow] = useState<keyof typeof SECTION_LABEL>("1-2F")
  const [legendOpen, setLegendOpen] = useState(false)
  const focusRef = useRef<{ x: number; y: number } | null>(null)
  const bw = bounds.maxX - bounds.minX
  const bh = bounds.maxY - bounds.minY
  const fit = Math.min((box.w || 320) / bw, (box.h || 480) / bh)
  const selZoom = Math.min(10, Math.max(2, Math.ceil((SELECTABLE_SEAT_PX / (SEAT_W * fit)) * 10) / 10))
  const levels = useMemo(() => [1, Math.round(Math.max(1.5, Math.sqrt(selZoom)) * 100) / 100, selZoom], [selZoom])
  const scale = fit * zoom
  const selectable = zoom >= selZoom - 0.01
  useEffect(() => {
    const el = mapRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setBox({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])
  useLayoutEffect(() => {
    const f = focusRef.current
    const el = mapRef.current
    if (!f || !el) return
    focusRef.current = null
    el.scrollLeft = (f.x - bounds.minX) * scale - el.clientWidth / 2
    el.scrollTop = (f.y - bounds.minY) * scale - el.clientHeight / 2
  }, [zoom, scale, bounds])
  const centerUnit = useCallback(() => {
    const el = mapRef.current
    if (!el) return { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 }
    const w = bw * scale
    const offX = Math.max(0, (el.clientWidth - w) / 2)
    return { x: bounds.minX + (el.scrollLeft + el.clientWidth / 2 - offX) / scale, y: bounds.minY + (el.scrollTop + el.clientHeight / 2) / scale }
  }, [bounds, bw, scale])
  function changeZoom(next: number) {
    focusRef.current = next <= 1 ? null : centerUnit()
    setZoom(next)
  }
  function stepZoom(dir: 1 | -1) {
    const i = levels.findIndex((l) => Math.abs(l - zoom) < 0.01)
    const at = i < 0 ? levels.findLastIndex((l) => l <= zoom) : i
    changeZoom(levels[Math.min(levels.length - 1, Math.max(0, at + dir))])
  }
  const scrollRaf = useRef(0)
  function onMapScroll() {
    if (scrollRaf.current) return
    scrollRaf.current = requestAnimationFrame(() => {
      scrollRaf.current = 0
      const y = centerUnit().y
      setSectionNow(y < ranges[1].minY - 30 ? "1-2F" : y < ranges[2].minY - 30 ? "3F" : "4F")
    })
  }

  const [message, setMessage] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [replaceOpen, setReplaceOpen] = useState(false)
  const [email, setEmail] = useState(props.resumeEmail ?? "")
  const [code, setCode] = useState("")
  const [codeSent, setCodeSent] = useState(props.resumeEmail !== null)
  const [verified, setVerified] = useState(props.initialVerified)
  const [justVerified, setJustVerified] = useState(false)
  const [emailError, setEmailError] = useState<string | null>(null)
  const [codeError, setCodeError] = useState<string | null>(null)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const [resendLeft, setResendLeft] = useState(0)
  const [owned, setOwned] = useState(props.initialOwned)
  // 同意のモーダル(有料の申込だけ)。「同意して申し込む」を押したときだけ、同意ありで確定する
  const [agreeOpen, setAgreeOpen] = useState(false)
  const [agreeChecked, setAgreeChecked] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const [sheetStep, setSheetStep] = useState<SheetStep | null>(null)
  const [vvh, setVvh] = useState<number | null>(null)
  const [name, setName] = useState("")
  // お名前は、画面を読み込み直しても消えないよう、このタブの sessionStorage に保存する(使えない環境でも動く)
  const nameKey = `ticket-name-${props.eventId}`
  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(nameKey)
      if (saved) setName(saved)
    } catch {}
  }, [nameKey])
  useEffect(() => {
    try {
      if (name) window.sessionStorage.setItem(nameKey, name)
    } catch {}
  }, [name, nameKey])
  // メールの再送は、60 秒あけて(押し続けを防ぐ)
  useEffect(() => {
    if (resendLeft <= 0) return
    const t = setTimeout(() => setResendLeft((n) => n - 1), 1000)
    return () => clearTimeout(t)
  }, [resendLeft])
  // キーボードが出たとき、シートが隠れないよう、見えている高さに合わせる(iOS)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv || sheetStep === null) return
    const upd = () => setVvh(vv.height)
    upd()
    vv.addEventListener("resize", upd)
    return () => vv.removeEventListener("resize", upd)
  }, [sheetStep])

  // 無料の種別は、振込の注意事項がないため、同意の欄を出さない(サーバー側も、単価 0 なら同意を求めない)
  const needsAgreement = props.priceYen > 0
  const [pending, start] = useTransition()
  // 申込を確定したら、座席状況の定期更新を止める(確定で待合室の枠を空けるため、更新が「許可切れ」と誤判定して待合室へ戻してしまう)
  const finished = useRef(false)
  const seatById = useMemo(() => new Map(layout.map((s) => [s.id, s])), [layout])
  const titleOf = useCallback((pid: string) => props.performances.find((p) => p.id === pid)?.title ?? "", [props.performances])

  const mineCurrent = useMemo(() => holds.filter((h) => h.performanceId === current).map((h) => h.seatId), [holds, current])
  const holding = holds.length > 0
  const earliest = useMemo(() => holds.reduce<string | null>((m, h) => (!m || h.expiresAt < m ? h.expiresAt : m), null), [holds])
  // 公演ごとの確保席(表示順は、公演の並び順)
  const holdGroups = useMemo(
    () => props.performances.map((p) => ({ perf: p, seatIds: holds.filter((h) => h.performanceId === p.id).map((h) => h.seatId) })).filter((g) => g.seatIds.length > 0),
    [holds, props.performances],
  )
  const heldTotal = holds.length
  // 1 公演しか取れない区分(選べる公演数の上限が 1)。別の公演の席を確保すると、いまの確保は解除される
  const singlePerf = props.limits.performances === 1
  const otherHolds = holds.filter((h) => h.performanceId !== current)
  // 選んだだけで、まだ確保していない席(公演ごと)。確保していない席は、申込に入らない
  const ownedOf = (p: string) => owned.find((o) => o.performanceId === p)?.count ?? 0
  const countFor = (p: string) => ownedOf(p) + (!singlePerf || p === current ? holds.filter((h) => h.performanceId === p).length + (selectedBy[p] ?? []).length : 0)
  const countAll = props.performances.reduce((a, p) => a + countFor(p.id), 0)
  const remainingCandidates = [
    props.limits.perPerformance !== null ? props.limits.perPerformance - countFor(current) : null,
    props.limits.total !== null ? props.limits.total - countAll : null,
  ].filter((x): x is number => x !== null)
  const remaining = remainingCandidates.length > 0 ? Math.max(0, Math.min(...remainingCandidates)) : null
  const unheld = props.performances.map((p) => ({ perf: p, count: (selectedBy[p.id] ?? []).length })).filter((x) => x.count > 0)

  // 解除と確定で、自分で外した席は「時間切れ」と数えない
  const prevHolds = useRef<Hold[]>(props.initialHolds)
  const released = useRef<Set<string>>(new Set())
  function applyHolds(next: Hold[]) {
    const nextKeys = new Set(next.map((h) => `${h.performanceId}:${h.seatId}`))
    const lostPerf = new Set<string>()
    for (const h of prevHolds.current) {
      const k = `${h.performanceId}:${h.seatId}`
      if (!nextKeys.has(k) && !released.current.has(k)) lostPerf.add(h.performanceId)
    }
    released.current = new Set()
    prevHolds.current = next
    if (lostPerf.size > 0) {
      const mins = props.performances.find((p) => lostPerf.has(p.id))?.holdMinutes ?? 10
      setNotice(null)
      setMessage(`${[...lostPerf].map(titleOf).join("、")} の確保の時間(${mins} 分)が、過ぎました。席は、いったん、解放されました。お手数ですが、もう一度、席をお選びください。`)
    }
    if (next.length === 0) {
      setAgreeOpen(false)
      setSheetStep(null)
    }
    setHolds(next)
  }

  // メールアドレスの確認の有効期限が切れたとき(サーバーが「確認済みでない」と答えたとき)は、「確認済み」の表示を残さず、確認の欄を出し直す。選んだ席、確保、お名前は、そのまま
  const verifiedRef = useRef(verified)
  verifiedRef.current = verified
  const lastVerifyAt = useRef(0)
  function markUnverified() {
    setVerified(false)
    setJustVerified(false)
    setCodeSent(false)
    setCode("")
    setCodeError(null)
    setAgreeOpen(false)
    setEmailError(REASON_TEXT.verification_required)
    setSheetStep((s) => (s === "name" ? "email" : s))
  }

  const refresh = useCallback(
    async (pid = current) => {
      if (finished.current) return
      const res = await seatStatusAction(pid)
      if (finished.current) return
      if (!res.admitted) return void router.replace("/ticket/wait")
      setHiddenIds(res.hidden)
      setTaken(res.taken as Record<string, SeatStatusCode>)
      applyHolds(res.holds)
      if (verifiedRef.current && !res.verified && Date.now() - lastVerifyAt.current > 8000) markUnverified()
      return res.taken as Record<string, SeatStatusCode>
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [current, router],
  )

  // 他の人の予約状況を、数秒おきに反映する(表示中の公演)
  useEffect(() => {
    const t = setInterval(() => void refresh(), 4000)
    return () => clearInterval(t)
  }, [refresh])

  function switchTo(pid: string) {
    if (pid === current || switching) return
    setMessage(null)
    setSwitching(true)
    void (async () => {
      try {
        const res = await seatStatusAction(pid)
        if (!res.admitted) return void router.replace("/ticket/wait")
        setHiddenIds(res.hidden)
        setTaken(res.taken as Record<string, SeatStatusCode>)
        applyHolds(res.holds)
        setCurrent(pid)
        try {
          window.history.replaceState(null, "", `/ticket/seats?p=${pid}`)
        } catch {}
      } finally {
        setSwitching(false)
      }
    })()
  }

  // 座席表の部品(React.memo)に渡す関数は、再描画のたびに作り直さない
  const capRef = useRef(0)
  capRef.current = perf.maxSeats - mineCurrent.length
  const currentRef = useRef(current)
  currentRef.current = current
  // 席を選ぶ関数(再描画のたびに作り直さない)から、最新の状態を読むための参照
  const singleRef = useRef(false)
  singleRef.current = singlePerf
  const selectedByRef = useRef<Record<string, string[]>>({})
  selectedByRef.current = selectedBy
  const holdsRef = useRef<Hold[]>([])
  holdsRef.current = holds
  const ownedRef = useRef(props.initialOwned)
  ownedRef.current = owned

  /**
   * 席を選ぶ時点での、購入の制限の確認(サーバーの判定を待たずに、先に弾く)。持っているチケット(メール確認済みのとき)、確保中の席、選択中の席を数える。
   * 1 公演しか取れない区分では、別の公演の確保と選択は、あとで解除、取り消しされるため数えない(持っているチケットだけ数える)。
   * 最終の判定は、席を確保する操作と確定で、サーバーが行う。
   */
  function selectionBlock(pid: string): string | null {
    const L = props.limits
    const single = L.performances === 1
    const sel = selectedByRef.current
    const countOf = (p: string) =>
      (ownedRef.current.find((o) => o.performanceId === p)?.count ?? 0) +
      (!single || p === pid ? holdsRef.current.filter((h) => h.performanceId === p).length + (sel[p] ?? []).length : 0)
    const ids = props.performances.map((p) => p.id)
    const who = props.categoryName ?? "この区分"
    if (L.performances !== null) {
      const touched = new Set(ids.filter((p) => countOf(p) > 0))
      touched.add(pid)
      if (touched.size > L.performances) {
        const ownedOther = ownedRef.current.filter((o) => o.performanceId !== pid && o.count > 0)
        return single && ownedOther.length > 0
          ? `${who}は、お申し込みは 1 公演までです。すでに ${ownedOther.map((o) => o.title).join("、")} のチケットをお持ちのため、別の公演は選べません。`
          : `${who}で選べる公演は、${L.performances} 公演までです。`
      }
    }
    if (L.perPerformance !== null && countOf(pid) + 1 > L.perPerformance) {
      return `${who}は、1 公演 ${L.perPerformance} 枚までです。この公演は、すでに ${countOf(pid)} 枚(お持ちの分を含む)です。`
    }
    if (L.total !== null) {
      const sum = ids.reduce((a, p) => a + countOf(p), 0)
      if (sum + 1 > L.total) return `${who}は、全公演の合計で ${L.total} 枚までです。すでに ${sum} 枚(お持ちの分を含む)です。`
    }
    return null
  }
  const perfMax = (pid: string) => props.performances.find((p) => p.id === pid)?.maxSeats ?? 0
  const toggle = useCallback((id: string) => {
    setMessage(null)
    const pid = currentRef.current
    // 購入の制限を超える席は、選べない(追加のときだけ。外すのは、いつでもできる)
    if (!(selectedByRef.current[pid] ?? []).includes(id)) {
      const block = selectionBlock(pid)
      if (block) {
        setNotice(null)
        setMessage(block)
        return
      }
    }
    // 1 公演しか取れない区分では、別の公演で選んでいた席の選択を、先に取り消してから、この公演の席を選ぶ(2 つの公演に、席を選べないようにする)
    if (singleRef.current) {
      const cur0 = selectedByRef.current[pid] ?? []
      const others = Object.entries(selectedByRef.current).filter(([k, v]) => k !== pid && v.length > 0)
      if (others.length > 0 && !cur0.includes(id)) {
        setNotice(`この区分では、お申し込みは 1 公演までです。${others.map(([k]) => titleOf(k)).join("、")} で選んでいた席の選択を、取り消しました。`)
        setSelectedBy({ [pid]: [id] })
        return
      }
    }
    setSelectedBy((all) => {
      const cur = all[pid] ?? []
      if (cur.includes(id)) return { ...all, [pid]: cur.filter((x) => x !== id) }
      if (cur.length >= capRef.current) {
        setMessage(`この公演で一度に選べるのは ${perfMax(pid)} 席までです。`)
        return all
      }
      return { ...all, [pid]: [...cur, id] }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 座席表のタップ。全体の表示では、席は選ばず、タップした場所を拡大する。拡大しているときだけ、席を選ぶ
  const onActivate = useCallback(
    (e: { seatId: string | null; x: number; y: number }) => {
      if (selectable) {
        if (e.seatId) toggle(e.seatId)
        return
      }
      focusRef.current = { x: e.x, y: e.y }
      setZoom(selZoom)
    },
    [selectable, selZoom, toggle],
  )

  function doHold(confirmed = false) {
    // 1 公演しか取れない区分で、別の公演の席を確保しているときは、確認してから、解除して確保する(解除は、サーバー側で同じ処理の中で行う)
    if (singlePerf && otherHolds.length > 0 && !confirmed) {
      setReplaceOpen(true)
      return
    }
    setReplaceOpen(false)
    start(async () => {
      const pid = current
      if (singlePerf) for (const h of holds) if (h.performanceId !== pid) released.current.add(`${h.performanceId}:${h.seatId}`)
      const res = await holdAction(pid, selected)
      if (!res.ok) {
        released.current = new Set()
        setNotice(null)
        setMessage(limitMessage(res.reason, (res as { detail?: Parameters<typeof limitMessage>[1] }).detail))
        // 再取得した状態で、選択を絞り込む(他の人に取られた席を、選択に残さない)
        const fresh = await refresh()
        if (fresh) setSelectedBy((all) => ({ ...all, [pid]: (all[pid] ?? []).filter((id) => (fresh[id] ?? "a") === "a") }))
        return
      }
      setMessage(null)
      const freed = (res as { releasedOthers?: number }).releasedOthers ?? 0
      const mins = perf.holdMinutes
      setNotice(`${freed > 0 ? `別の公演の席(${freed} 席)の確保をやめて、この公演の席を確保しました。` : ""}席を ${mins} 分間、確保しました。${mins} 分以内に、お申し込みを完了してください。`)
      // 1 公演しか取れない区分では、他の公演の、確保していない選択も取り消す
      setSelectedBy((all) => (singlePerf ? {} : { ...all, [pid]: [] }))
      await refresh()
    })
  }

  function doRelease(pid: string) {
    start(async () => {
      for (const h of holds) if (h.performanceId === pid) released.current.add(`${h.performanceId}:${h.seatId}`)
      await releaseAction(pid)
      setMessage(null)
      setNotice(null)
      await refresh()
    })
  }

  function doIssue() {
    start(async () => {
      const res = await issueCodeAction(email)
      if (!res.ok) return setEmailError(REASON_TEXT[res.reason] ?? res.reason)
      setEmailError(null)
      setCodeError(null)
      setCodeSent(true)
      setVerified(false)
      setJustVerified(false)
      setOwned([])
      setResendLeft(60)
    })
  }

  /** メールアドレスの確認(確認の数字の入力)。席を選ぶ前でもでき、確認すると、すでに持っているチケットが出る */
  function doVerify(value = code) {
    start(async () => {
      const res = await verifyCodeAction(value)
      if (!res.ok) return setCodeError(REASON_TEXT[res.reason] ?? res.reason)
      setCodeError(null)
      lastVerifyAt.current = Date.now()
      setVerified(true)
      setJustVerified(true)
      setOwned(res.owned)
      setEmail(res.email)
      setCode("")
      // 確保した席があるときは、そのまま、お名前の入力へ進む
      setSheetStep((s) => (s === "email" ? "name" : s))
    })
  }

  /** 「内容を確認する」。有料はモーダルで同意を取り、無料(同意不要)は直接確定する */
  function onConfirmClick() {
    if (needsAgreement) {
      setAgreeChecked(false)
      setAgreeOpen(true)
    } else doConfirm(false)
  }

  function doConfirm(agreed: boolean) {
    start(async () => {
      const items = holdGroups.map((g) => ({ performanceId: g.perf.id, seatIds: g.seatIds }))
      const res = await confirmAction(email, verified ? "" : code, items, agreed, name)
      if (!res.ok && res.reason === "verification_required") {
        // 確認の有効期限が切れている: 席の確保は、そのまま。確認の欄を出して、再認証してもらう
        markUnverified()
        setConfirmError(null)
        return
      }
      if (!res.ok) {
        setAgreeOpen(false)
        const pid = (res.detail as { performanceId?: string } | undefined)?.performanceId
        const text = limitMessage(res.reason, (res as { detail?: Parameters<typeof limitMessage>[1] }).detail)
        setConfirmError(pid ? `${titleOf(pid)}: ${text}` : text)
        if (res.reason === "hold_lost") {
          setMessage(pid ? `${titleOf(pid)}: ${text}` : text)
          setSheetStep(null)
          await refresh()
        }
        return
      }
      finished.current = true
      try {
        window.sessionStorage.removeItem(nameKey)
      } catch {}
      router.push(`/ticket/r/${res.manageToken}`)
    })
  }

  const label = (id: string) => {
    const s = seatById.get(id)
    return s ? `${SECTION_LABEL[s.section]} ${s.row}列 ${s.no}番` : id
  }
  /** 席の要約(例: 1・2階 13列 13番、14番) */
  const summarize = (ids: string[]) => {
    const rows = new Map<string, { s: Seat; nos: number[] }>()
    for (const id of ids) {
      const s = seatById.get(id)
      if (!s) continue
      const k = `${s.section}-${s.row}`
      const cur = rows.get(k) ?? { s, nos: [] }
      cur.nos.push(s.no)
      rows.set(k, cur)
    }
    return [...rows.values()]
      .sort((a, b) => SECTION_ORDER[a.s.section] - SECTION_ORDER[b.s.section] || a.s.row - b.s.row)
      .map(({ s, nos }) => `${SECTION_LABEL[s.section]} ${s.row}列 ${nos.sort((x, y) => x - y).join("、")}番`)
      .join(" / ")
  }

  const step = !holding ? 1 : !verified ? 2 : 3
  const canNext = holding && selected.length === 0
  const nextLabel = !verified ? "次へ(メールの確認)" : "次へ(お名前と申込)"
  function openNext() {
    setSheetStep(!verified ? "review" : "name")
  }
  const holdLabel = pending ? "確保しています..." : `この席を確保する(${perf.holdMinutes} 分間)`

  // ---------------------------------------------------------------- 表示の部品(関数。入力欄が作り直されないよう、部品にはしない)

  function renderMessages() {
    return (
      <>
        {message && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-base leading-relaxed text-red-900 shadow" data-testid="message">
            <AlertCircle className="mt-1 size-5 shrink-0" aria-hidden="true" />
            <p className="flex-1">{message}</p>
            <button type="button" aria-label="メッセージを閉じる" className="-m-1 grid size-11 shrink-0 place-items-center rounded-md" onClick={() => setMessage(null)}><X className="size-5" aria-hidden="true" /></button>
          </div>
        )}
        {notice && (
          <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-400 bg-emerald-50 p-3 text-base leading-relaxed text-emerald-900 shadow" data-testid="notice">
            <CircleCheck className="mt-1 size-5 shrink-0" aria-hidden="true" />
            <p className="flex-1">{notice}</p>
            <button type="button" aria-label="メッセージを閉じる" className="-m-1 grid size-11 shrink-0 place-items-center rounded-md" onClick={() => setNotice(null)}><X className="size-5" aria-hidden="true" /></button>
          </div>
        )}
      </>
    )
  }

  function renderUnheld() {
    if (unheld.length === 0) return null
    return (
      <div className="space-y-2 rounded-lg border border-amber-600 bg-amber-50 p-3 text-base text-amber-950" data-testid="unheld-warning">
        <p className="font-bold">まだ確保していない選択があります</p>
        <ul className="list-disc pl-5 text-sm">{unheld.map((x) => <li key={x.perf.id}>{x.perf.title}: {x.count} 席</li>)}</ul>
        <p className="text-sm">確保していない席は、申込に入りません。その公演を開いて「この席を確保する」を押してください。不要なときは、取り消してください。</p>
        <Button type="button" variant="outline" size="touch-sm" className="border-2 border-amber-900 bg-white" onClick={() => setSelectedBy({})}>確保していない選択を、すべて取り消す</Button>
      </div>
    )
  }

  /** お申し込みの条件(区分、料金、購入の制限、選べる席数) */
  function renderConditions() {
    return (
      <div className="space-y-3 text-base leading-relaxed">
        <p>ご利用区分: <span className="font-semibold">{props.kindLabel}{props.categoryName ? `(${props.categoryName})` : ""}</span>(この公演で一度に {perf.maxSeats} 席まで)</p>
        <p>料金: <span className="font-semibold">{props.priceYen > 0 ? `${fmtYen(props.priceYen)} / 1 席(銀行振込)` : "無料"}</span>(全席指定)</p>
        <p className="rounded-lg bg-muted p-3 text-sm" data-testid="limits-info">申込の制限: {describeLimits(props.limits).join(" / ")}(同じメールアドレスの有効なチケットを、全公演で通算)</p>
        {props.performances.length > 1 &&
          (singlePerf ? (
            <p className="text-sm text-foreground" data-testid="single-perf-hint">この区分では、お申し込みは 1 公演までです。別の公演の席を確保すると、いま確保している席の確保は、やめることになります。</p>
          ) : (
            <p className="text-sm text-foreground">別の公演も選べます(1 回の入力で、まとめて申し込めます)。席は、公演ごとに「この席を確保する」を押してください。</p>
          ))}
        {remaining !== null && <p className="text-sm font-semibold">あと {remaining} 席まで選べます(お持ちのチケット、確保中、選択中を含めて数えています)。</p>}
      </div>
    )
  }

  /** 確保した席(全公演)。座席、合計、残り時間、確保をやめる操作 */
  function renderReview() {
    return (
      <div className="space-y-3">
        <div className="space-y-2" data-testid="hold-summary">
          {holdGroups.map((g) => (
            <div key={g.perf.id} className="rounded-lg border-2 border-border p-3" data-testid={`hold-${g.perf.id}`}>
              <p className="text-base font-bold">{g.perf.title}<span className="ml-2 text-sm font-normal text-muted-foreground">開演 {fmtShortDate(g.perf.startsAt)} {fmtTime(g.perf.startsAt)}</span></p>
              <ul className="mt-1 list-disc pl-5 text-base">{g.seatIds.map((id) => <li key={id}>{label(id)}</li>)}</ul>
              <Button variant="outline" size="touch-sm" className="mt-2 border-2 border-foreground" disabled={pending} onClick={() => doRelease(g.perf.id)}>この公演の席を選び直す(確保をやめる)</Button>
            </div>
          ))}
        </div>
        <p className="text-lg font-bold" data-testid="hold-total">合計 {heldTotal} 席: {fmtYen(props.priceYen * heldTotal)}</p>
        {earliest && (
          <p className="rounded-lg border border-amber-600 bg-amber-50 p-3 text-base text-amber-950">
            確保の残り時間: <span data-testid="earliest-expiry" className="text-xl font-bold"><HoldTimer iso={earliest} /></span>
            <span className="block text-sm">時間内に、お申し込みを完了してください(席の確保は、公演ごとに {perf.holdMinutes} 分です)。</span>
          </p>
        )}
        {renderUnheld()}
      </div>
    )
  }

  /** メールアドレスの確認 */
  function renderEmail() {
    if (verified) {
      return (
        <div className="space-y-2" data-testid="email-verified">
          {justVerified && (
            <p role="status" className="flex items-center gap-2 rounded-lg border border-emerald-400 bg-emerald-50 p-3 text-base font-bold text-emerald-900"><CircleCheck className="size-5 shrink-0" aria-hidden="true" />確認できました</p>
          )}
          <p className="text-base">確認済み: <span className="font-semibold break-all">{email}</span></p>
          <p className="text-sm text-muted-foreground">すでにお持ちのチケット(有効なもの):</p>
          {owned.length === 0 ? <p className="text-sm" data-testid="owned-none">なし</p> : (
            <ul className="list-disc pl-5 text-sm" data-testid="owned-list">{owned.map((o) => <li key={o.performanceId}>{fmtDate(o.startsAt)} {o.title}: {o.count} 枚</li>)}</ul>
          )}
          <Button variant="outline" size="touch-sm" className="border-2 border-foreground" disabled={pending || holding} onClick={() => { setVerified(false); setJustVerified(false); setCodeSent(false); setOwned([]) }}>別のメールアドレスにする</Button>
          {holding && <p className="text-sm text-muted-foreground">席を確保している間は、メールアドレスを変えられません。</p>}
        </div>
      )
    }
    return (
      <div className="space-y-3">
        <div className="space-y-1.5">
          <label htmlFor="email-input" className="text-base font-bold">メールアドレス</label>
          <p id="email-hint" className="text-sm text-muted-foreground">ご連絡用のメールアドレスを、入力してください。確認のための 6 桁の数字を、お送りします。</p>
          <Input id="email-input" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="example@mail.com" className="h-12 text-base" value={email} onChange={(e) => { setEmail(e.target.value); setEmailError(null) }} disabled={pending} aria-describedby={emailError ? "email-error" : "email-hint"} aria-invalid={!!emailError} />
          {emailError && <FieldError id="email-error">{emailError}</FieldError>}
        </div>
        <Button variant={codeSent ? "outline" : "default"} size="touch" className={`w-full ${codeSent ? "border-2 border-foreground" : ""}`} disabled={!email || pending || resendLeft > 0} onClick={doIssue}>
          {pending && !codeSent ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          {codeSent ? (resendLeft > 0 ? `あと ${resendLeft} 秒で、もう一度送れます` : "もう一度送る") : "確認の数字(6 桁)を送る"}
        </Button>
        {codeSent && (
          <div className="space-y-3">
            <p className="text-base leading-relaxed text-foreground"><span className="break-all font-semibold">{email}</span> に、6 桁の数字を送りました。メールを開いて、数字を入力してください。届かないときは、迷惑メールのフォルダも、ご確認ください。</p>
            <div className="space-y-1.5">
              <label htmlFor="code-input" className="text-base font-bold">確認の数字(6 桁)</label>
              <Input id="code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" className="h-14 text-center font-mono text-2xl tracking-[0.4em]" value={code} onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 6); setCode(v); setCodeError(null); if (v.length === 6 && !pending) doVerify(v) }} disabled={pending} aria-describedby={codeError ? "code-error" : undefined} aria-invalid={!!codeError} />
              {codeError && <FieldError id="code-error">{codeError}</FieldError>}
            </div>
            <Button size="touch" className="w-full" disabled={code.length !== 6 || pending} onClick={() => doVerify()}>{pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}確認する</Button>
          </div>
        )}
      </div>
    )
  }

  /** お名前と、申し込み */
  function renderName() {
    return (
      <div className="space-y-3">
        {needsAgreement && (
          <p className="rounded-lg border border-border bg-muted p-3 text-base leading-relaxed text-foreground" data-testid="flow-note">お申し込みのあと、お振込みのご案内を、メールでお送りします。チケットは、ご入金の確認後に、メールでお届けします(この時点では、まだ発行されません)。</p>
        )}
        {!verified ? (
          <p className="rounded-lg bg-muted p-3 text-base" data-testid="need-verify">メールアドレスの確認が済むと、お申し込みに進めます。</p>
        ) : (
          <>
            <div className="space-y-1.5">
              <label htmlFor="applicant-name" className="text-base font-bold">お名前(カタカナ)</label>
              <p id="name-hint" className="text-sm text-muted-foreground">お名前を、カタカナで入力してください(姓と名の間は、スペースを入れてください)。ひらがなで入力しても、カタカナに直ります。</p>
              <Input id="applicant-name" name="applicantName" autoComplete="off" lang="ja" autoCapitalize="off" required maxLength={APPLICANT_NAME_MAX} placeholder="例: ヤマダ タロウ" className="h-12 text-base" value={name} onChange={(e) => { setName(e.target.value); setConfirmError(null) }} onBlur={() => setName(toKatakanaName(name))} disabled={pending} aria-describedby="name-hint" />
            </div>
            {confirmError && <FieldError id="confirm-error">{confirmError}</FieldError>}
            <Button size="touch" className="w-full" disabled={!cleanApplicantName(name) || pending || unheld.length > 0} onClick={onConfirmClick}>
              {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {needsAgreement ? "内容を確認する" : "申し込む"}
            </Button>
            {!cleanApplicantName(name) && (name.trim() ? (
              <p className="text-sm font-semibold text-red-700" role="alert" data-testid="name-error">カタカナで入力してください(漢字、英数字は使えません)。</p>
            ) : (
              <p className="text-sm text-muted-foreground">お名前を入力すると、押せます。</p>
            ))}
            {unheld.length > 0 && <p className="text-sm text-amber-900">確保していない選択があります。確保するか、取り消すと、押せます。</p>}
          </>
        )}
      </div>
    )
  }

  /** 選んだ席と、確保のボタン(パソコンの右パネル) */
  function renderSelect() {
    return (
      <div className="space-y-3">
        {selected.length === 0 ? (
          <p className="text-base text-foreground">座席表の席をタップして、選んでください。</p>
        ) : (
          <>
            <ul className="list-disc pl-5 text-base">{selected.map((id) => <li key={id}>{label(id)}</li>)}</ul>
            <p className="text-lg font-bold" data-testid="selected-total">この公演 {selected.length} 席: {fmtYen(props.priceYen * selected.length)}</p>
          </>
        )}
        <Button size="touch" className="w-full" disabled={selected.length === 0 || pending} onClick={() => doHold()}>{holdLabel}</Button>
        {selected.length === 0 && <p className="text-sm text-muted-foreground">席を選ぶと、押せます。</p>}
        {singlePerf && otherHolds.length > 0 && (
          <p className="text-sm text-amber-900" data-testid="replace-hint">この区分では 1 公演までです。この公演の席を確保すると、{[...new Set(otherHolds.map((h) => titleOf(h.performanceId)))].join("、")} の確保({otherHolds.length} 席)は、やめることになります。</p>
        )}
      </div>
    )
  }

  const sheetOpen = sheetStep !== null && !isDesktop
  const heading = (n: number, t: string) => <h2 className="text-lg font-bold"><span className="mr-2 inline-grid size-7 place-items-center rounded-full bg-foreground text-sm text-white">{n}</span>{t}</h2>
  const steps = [
    { n: 1, t: "席を選ぶ" },
    { n: 2, t: "申込者" },
    { n: 3, t: "確認と申込" },
  ]

  return (
    <div className="fixed inset-0 z-30 flex h-dvh flex-col bg-muted lg:static lg:z-auto lg:block lg:h-auto lg:bg-transparent" data-testid="seat-picker">
      {/* スマホの上部(戻る、見出し、残り時間) */}
      <header className="flex h-12 shrink-0 items-center gap-1 border-b bg-white px-1 lg:hidden">
        <Link href="/ticket/select" className="inline-flex h-11 items-center gap-0.5 rounded-md px-2 text-base font-medium"><ChevronLeft className="size-5" aria-hidden="true" />戻る</Link>
        <h1 className="text-base font-bold">座席を選ぶ</h1>
        {earliest && <span className="ml-auto mr-2 rounded-full bg-amber-100 px-3 py-1 text-base text-amber-950"><HoldTimer iso={earliest} withLabel /></span>}
      </header>

      {/* ステップの表示 */}
      <ol aria-label="お申し込みの手順" className="flex h-10 shrink-0 items-center gap-1 overflow-hidden border-b bg-white px-3 text-sm lg:mb-3 lg:rounded-lg lg:border">
        {steps.map((s, i) => (
          <li key={s.n} aria-current={step === s.n ? "step" : undefined} className="flex items-center gap-1">
            {i > 0 && <span aria-hidden="true" className="text-muted-foreground">&gt;</span>}
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold ${step === s.n ? "bg-foreground text-white" : step > s.n ? "bg-emerald-100 text-emerald-900" : "border border-border text-foreground"}`}>
              {step > s.n ? <Check className="size-3.5" aria-hidden="true" /> : <span aria-hidden="true">{s.n}</span>}
              {s.t}
            </span>
          </li>
        ))}
      </ol>

      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[1fr_380px] lg:items-start lg:gap-4">
        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
          {props.performances.length > 1 ? (
            <div role="tablist" aria-label="公演を選ぶ" className="flex shrink-0 gap-2 overflow-x-auto border-b bg-white p-2 lg:rounded-t-lg lg:border" onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return
              const i = props.performances.findIndex((p) => p.id === current)
              const n = props.performances[(i + (e.key === "ArrowRight" ? 1 : props.performances.length - 1)) % props.performances.length]
              switchTo(n.id)
              requestAnimationFrame(() => document.getElementById(`perf-tab-${n.id}`)?.focus())
            }}>
              {props.performances.map((p) => {
                const n = holds.filter((h) => h.performanceId === p.id).length
                const u = (selectedBy[p.id] ?? []).length
                const on = p.id === current
                return (
                  <button
                    key={p.id}
                    id={`perf-tab-${p.id}`}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    aria-controls="seat-map-panel"
                    tabIndex={on ? 0 : -1}
                    aria-disabled={switching}
                    data-testid={`perf-tab-${p.id}`}
                    onClick={() => switchTo(p.id)}
                    className={`min-h-14 min-w-36 shrink-0 rounded-lg border-2 px-3 py-1.5 text-left ${on ? "border-foreground bg-foreground text-white" : "border-border bg-white"}`}
                  >
                    <span className="block text-base font-bold leading-tight">{p.title}</span>
                    <span className="block text-sm leading-tight">{fmtShortDate(p.startsAt)} {fmtTime(p.startsAt)} 開演{n > 0 ? ` / 確保 ${n}` : ""}{u > 0 ? ` / 選択 ${u}` : ""}</span>
                  </button>
                )
              })}
            </div>
          ) : null}
          <p className="sr-only" data-testid="current-perf">{perf.title}</p>

          {/* 舞台の帯と、拡大の操作 */}
          <div className="flex shrink-0 items-center justify-center bg-foreground/80 py-1 text-sm font-bold tracking-widest text-white lg:border-x lg:border-foreground" aria-hidden="true">舞台(上)</div>
          <div className="flex shrink-0 items-center gap-1.5 border-b bg-white px-2 py-1 lg:border-x" role="group" aria-label="座席表の拡大">
            <Button type="button" variant="outline" size="icon-lg" className="size-11 border-2 border-foreground text-xl" aria-label="縮小" disabled={zoom <= 1.01} onClick={() => stepZoom(-1)}>−</Button>
            <Button type="button" variant="outline" size="touch-sm" className="border-2 border-foreground" disabled={zoom <= 1.01} onClick={() => changeZoom(1)}>全体</Button>
            <Button type="button" variant="outline" size="icon-lg" className="size-11 border-2 border-foreground text-xl" aria-label="拡大" disabled={zoom >= selZoom - 0.01} onClick={() => stepZoom(1)}>＋</Button>
            <Button type="button" variant="outline" size="touch-sm" className="ml-auto border-2 border-foreground px-3" aria-expanded={legendOpen} onClick={() => setLegendOpen((v) => !v)}>凡例</Button>
            {!isDesktop && <Button type="button" variant="outline" size="touch-sm" className="border-2 border-foreground px-3" onClick={() => setInfoOpen(true)}>条件</Button>}
          </div>

          {/* 座席表(この中だけがスクロールする) */}
          <div className="relative min-h-0 flex-1 lg:h-[calc(100dvh-17rem)] lg:min-h-[460px] lg:flex-none">
            <div
              id="seat-map-panel"
              role="tabpanel"
              ref={mapRef}
              onScroll={onMapScroll}
              className={`absolute inset-0 overflow-auto overscroll-contain border-b bg-white ${switching ? "opacity-50" : ""} lg:rounded-b-lg lg:border-x`}
              style={{ touchAction: "pan-x pan-y pinch-zoom" }}
              aria-busy={switching}
            >
              <div style={{ width: bw * scale, height: bh * scale, margin: "0 auto", position: "relative" }}>
                {selectable && <RowLabels labels={rowLabels} bounds={bounds} scale={scale} />}
                <SeatMap layout={layout} bounds={bounds} statuses={statuses} selected={selected} scale={scale} onActivate={onActivate} />
              </div>
            </div>
            {/* 地図の上に重ねる表示(メッセージ、凡例、案内) */}
            <div className="pointer-events-none absolute inset-x-2 top-2 z-10 space-y-2 [&>*]:pointer-events-auto">
              {!isDesktop && renderMessages()}
              {legendOpen && (
                <div className="rounded-lg border-2 border-border bg-white p-3 shadow" data-testid="legend">
                  <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
                    {(["a", "s", "m", "h", "r"] as const).map((k) => (
                      <li key={k} className="flex items-center gap-1.5"><SeatIcon state={k} size={18} />{SEAT_STYLE[k].label}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <div className="pointer-events-none absolute inset-x-0 bottom-2 z-10 flex justify-center">
              {selectable ? (
                <span className="rounded-full bg-foreground/85 px-3 py-1 text-sm font-semibold text-white">いま見ている区画: {SECTION_LABEL[sectionNow]}</span>
              ) : (
                <span className="rounded-full bg-foreground/85 px-3 py-1 text-sm font-semibold text-white">座席表をタップすると、その場所が拡大されます</span>
              )}
            </div>
          </div>
        </section>

        {/* パソコン: 右のパネル(すべての手順が見える) */}
        {isDesktop && (
          <aside className="sticky top-4 max-h-[calc(100dvh-2rem)] space-y-5 overflow-auto rounded-lg border bg-white p-4" aria-label="お申し込みの操作">
            {renderMessages()}
            <details open className="rounded-lg border p-3"><summary className="min-h-8 cursor-pointer text-base font-bold">お申し込みの条件</summary><div className="mt-2">{renderConditions()}</div></details>
            <section className="space-y-3">{heading(1, "席を選んで、確保する")}{renderSelect()}</section>
            {holding && <section className="space-y-3"><h2 className="text-lg font-bold">確保した席(全公演)</h2>{renderReview()}</section>}
            <section className="space-y-3">{heading(2, "メールアドレスの確認")}{renderEmail()}</section>
            {holding && <section className="space-y-3">{heading(3, "お名前と、お申し込み")}{renderName()}</section>}
          </aside>
        )}
      </div>

      {/* スマホ: 下の要約バー(座席表を隠さない。1 つの主な操作) */}
      {!isDesktop && (
        <div className="shrink-0 border-t bg-white px-3 pt-2 shadow-[0_-4px_12px_rgba(0,0,0,0.12)]" style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }} data-testid="summary-bar">
          {selected.length > 0 ? (
            <>
              <p className="line-clamp-2 text-base font-bold leading-snug">選択中: {summarize(selected)}</p>
              <p className="text-sm text-foreground"><span data-testid="selected-total">{selected.length} 席: {fmtYen(props.priceYen * selected.length)}</span>{remaining !== null ? <span data-testid="remaining">(あと {remaining} 席まで)</span> : null}</p>
            </>
          ) : holding ? (
            <>
              <p className="line-clamp-2 text-base font-bold leading-snug">確保中: {holdGroups.length === 1 ? summarize(holdGroups[0].seatIds) : `${heldTotal} 席(${holdGroups.length} 公演)`}</p>
              <p className="text-sm text-foreground">合計 {heldTotal} 席: {fmtYen(props.priceYen * heldTotal)}{earliest && <> / <HoldTimer iso={earliest} withLabel /></>}</p>
            </>
          ) : (
            <>
              <p className="text-base font-bold leading-snug">座席表をタップして、席を選んでください</p>
              <p className="text-sm text-foreground">{remaining !== null ? <span data-testid="remaining">あと {remaining} 席まで選べます</span> : "全席指定"}</p>
            </>
          )}
          <div className="mt-2 space-y-1">
            {selected.length > 0 || !holding ? (
              <Button size="touch" className="w-full" disabled={selected.length === 0 || pending} onClick={() => doHold()}>
                {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}{holdLabel}
              </Button>
            ) : (
              <Button size="touch" className="w-full" disabled={pending || !canNext} onClick={openNext}>{nextLabel}</Button>
            )}
            {selected.length > 0 && holding && (
              <button type="button" className="min-h-11 w-full text-base font-medium underline" onClick={() => setSheetStep("review")}>確保した席を見る・申し込みへ進む</button>
            )}
          </div>
        </div>
      )}

      {/* スマホ: 確保した席、メールの確認、お名前と申し込み(1 つの目的ずつ。下から出る) */}
      <Sheet open={sheetOpen} onOpenChange={(o) => { if (!o && !pending) setSheetStep(null) }}>
        <SheetContent side="bottom" hideCloseButton className="max-h-[85dvh] gap-0 overflow-y-auto rounded-t-2xl p-0" style={{ maxHeight: vvh ? `min(85dvh, ${vvh - 8}px)` : undefined, paddingBottom: "env(safe-area-inset-bottom)" }}>
          <div className="sticky top-0 z-10 flex items-center gap-2 border-b bg-white px-3 py-1">
            {sheetStep !== "review" ? (
              <Button type="button" variant="ghost" size="touch-sm" className="-ml-2" disabled={pending} onClick={() => setSheetStep(sheetStep === "name" && !verified ? "email" : "review")}><ChevronLeft className="size-5" aria-hidden="true" />戻る</Button>
            ) : <span className="w-2" />}
            <SheetTitle className="flex-1 text-lg">{sheetStep === "review" ? "確保した席" : sheetStep === "email" ? "メールアドレスの確認" : "お名前と申し込み"}</SheetTitle>
            <Button type="button" variant="ghost" size="touch-sm" disabled={pending} onClick={() => setSheetStep(null)}>閉じる</Button>
          </div>
          <SheetDescription className="sr-only">お申し込みの手順です。1 つずつ進めてください。</SheetDescription>
          <div className="space-y-4 p-4">
            {sheetStep === "review" && (
              <>
                {renderReview()}
                {holding && (
                  <Button size="touch" className="w-full" disabled={unheld.length > 0 || pending} onClick={() => setSheetStep(verified ? "name" : "email")}>{verified ? "次へ(お名前と申込)" : "次へ(メールの確認)"}</Button>
                )}
              </>
            )}
            {sheetStep === "email" && renderEmail()}
            {sheetStep === "name" && (
              <>
                <div className="rounded-lg border-2 border-border p-3 text-base">
                  {holdGroups.map((g) => <p key={g.perf.id}><span className="font-bold">{g.perf.title}</span>: {summarize(g.seatIds)}</p>)}
                  <p className="mt-1 font-bold">合計 {heldTotal} 席: {fmtYen(props.priceYen * heldTotal)}{earliest && <span className="ml-2 font-normal"><HoldTimer iso={earliest} withLabel /></span>}</p>
                </div>
                {renderName()}
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* お申し込みの条件(スマホ) */}
      <Dialog open={infoOpen} onOpenChange={setInfoOpen}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle className="text-lg">お申し込みの条件</DialogTitle>
          <div className="min-h-0 flex-1 overflow-y-auto">{renderConditions()}</div>
          <Button type="button" size="touch" onClick={() => setInfoOpen(false)}>閉じる</Button>
        </DialogContent>
      </Dialog>

      <Dialog open={replaceOpen} onOpenChange={(o) => { if (!pending) setReplaceOpen(o) }}>
        <DialogContent aria-describedby="replace-text">
          <DialogTitle className="text-lg">別の公演の席に切り替えます</DialogTitle>
          <DialogDescription className="sr-only">この区分では 1 公演までのため、いま確保している席の確保をやめます</DialogDescription>
          <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border bg-muted p-3 text-base leading-relaxed text-foreground">
            <p id="replace-text" data-testid="replace-text">
              {[...new Set(otherHolds.map((h) => titleOf(h.performanceId)))].join("、")} の席({otherHolds.length} 席)の確保を、やめて、{perf.title} の席を選びます。よろしいですか。
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button type="button" size="touch" disabled={pending} onClick={() => doHold(true)}>やめて、切り替える</Button>
            <Button type="button" size="touch" variant="outline" className="border-2 border-foreground" disabled={pending} onClick={() => setReplaceOpen(false)}>戻る</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={agreeOpen} onOpenChange={(o) => { if (!pending) setAgreeOpen(o) }}>
        <DialogContent aria-describedby="agreement-text">
          <DialogTitle className="text-lg">ご確認ください</DialogTitle>
          <DialogDescription className="sr-only">お申し込みの前に、次の内容への同意が必要です</DialogDescription>
          <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border bg-muted p-3 text-base leading-[1.8] text-foreground">
            {/* 同意の文面は、そのまま。文ごとに段落を分けて、読みやすくしている(文字は変えない) */}
            <div id="agreement-text" data-testid="agreement-text" className="space-y-3">
              {PAYMENT_AGREEMENT_TEXT.split(/(?<=。)/).filter(Boolean).map((sentence, i) => <p key={i}>{sentence}</p>)}
            </div>
            {/* 同意の文面ではない補足(同意文の本文と版は、変えない) */}
            <p className="mt-3 border-t pt-3 text-sm leading-[1.8] text-foreground" data-testid="agreement-supplement">{AGREEMENT_SUPPLEMENT_NOTE}</p>
          </div>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 text-base font-semibold">
            <input type="checkbox" className="mt-0.5 size-6 shrink-0 accent-foreground" checked={agreeChecked} onChange={(e) => setAgreeChecked(e.target.checked)} data-testid="agree-check" />
            <span>上の内容を、確認しました</span>
          </label>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button type="button" size="touch" disabled={pending || !agreeChecked} onClick={() => doConfirm(true)}>
              {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}同意して申し込む
            </Button>
            <Button type="button" size="touch" variant="outline" className="border-2 border-foreground" disabled={pending} onClick={() => setAgreeOpen(false)}>戻って、直す</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export type { SeatState }
