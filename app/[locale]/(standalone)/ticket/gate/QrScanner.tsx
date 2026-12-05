"use client"

import { useEffect, useRef, useState } from "react"
import jsQR from "jsqr"
import { Button } from "@/components/ui/button"

/**
 * カメラで QR コードを読み取る(スマートフォンのカメラ。HTTPS または localhost で動く)。
 * 読み取った内容(チケットの URL)を onDetect に渡す。同じ内容は、数秒間は続けて渡さない。
 */
export function QrScanner({ onDetect }: { onDetect: (text: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [active, setActive] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const last = useRef<{ text: string; at: number }>({ text: "", at: 0 })
  const onDetectRef = useRef(onDetect)
  onDetectRef.current = onDetect

  useEffect(() => {
    if (!active) return
    let stream: MediaStream | null = null
    let raf = 0
    let stopped = false

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false })
      } catch {
        setError("カメラを使えませんでした。ブラウザのカメラの許可を確認するか、下の入力欄に貼り付けてください")
        setActive(false)
        return
      }
      const video = videoRef.current!
      video.srcObject = stream
      await video.play().catch(() => {})
      const canvas = canvasRef.current!
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!
      const tick = () => {
        if (stopped) return
        if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
          canvas.width = video.videoWidth
          canvas.height = video.videoHeight
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const code = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })
          const now = Date.now()
          if (code?.data && (code.data !== last.current.text || now - last.current.at > 4000)) {
            last.current = { text: code.data, at: now }
            onDetectRef.current(code.data)
          }
        }
        raf = requestAnimationFrame(tick)
      }
      tick()
    }
    void start()
    return () => {
      stopped = true
      cancelAnimationFrame(raf)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [active])

  return (
    <div className="space-y-2">
      {active ? (
        <>
          <video ref={videoRef} playsInline muted className="aspect-square w-full rounded-lg bg-black object-cover" aria-label="カメラの映像" />
          <canvas ref={canvasRef} className="hidden" />
          <Button type="button" variant="outline" size="touch" className="w-full border-2 border-foreground" onClick={() => setActive(false)}>カメラを止める</Button>
        </>
      ) : (
        <Button type="button" size="touch" className="w-full" onClick={() => { setError(null); setActive(true) }}>カメラで QR コードを読み取る</Button>
      )}
      {error && <p className="text-base font-medium text-red-800" role="alert">{error}</p>}
    </div>
  )
}
