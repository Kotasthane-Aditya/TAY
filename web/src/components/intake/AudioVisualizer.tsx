import { useEffect, useRef } from 'react'
import { cn } from '@/lib/format'

interface AudioVisualizerProps {
  /** Returns the latest analyser frequency data (0..255), or null when no audio is flowing. */
  getLevels: () => Uint8Array | null
  /** Animate from live data; otherwise draws a calm idle baseline. */
  active: boolean
  bars?: number
  className?: string
}

function cssVar(name: string, fallback: string) {
  if (typeof window === 'undefined') return fallback
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

function roundedBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const r = Math.min(w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
  ctx.fill()
}

/** Real-time bar visualiser driven by an AnalyserNode via requestAnimationFrame. */
export function AudioVisualizer({ getLevels, active, bars = 32, className }: AudioVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const smooth = useRef<number[]>([])
  const getRef = useRef(getLevels)
  getRef.current = getLevels

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let raf = 0
    let width = 0
    let height = 0
    const resize = () => {
      const dpr = window.devicePixelRatio || 1
      const rect = canvas.getBoundingClientRect()
      width = rect.width
      height = rect.height
      canvas.width = Math.max(1, Math.round(width * dpr))
      canvas.height = Math.max(1, Math.round(height * dpr))
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    ro?.observe(canvas)

    const brand = cssVar('--brand', '#4f46e5')
    const idle = cssVar('--border-strong', '#cdd2de')
    if (!active || smooth.current.length !== bars) smooth.current = new Array(bars).fill(0)

    const draw = () => {
      const data = active ? getRef.current() : null
      ctx.clearRect(0, 0, width, height)
      const gap = Math.max(2, width / bars / 3)
      const barW = Math.max(2, (width - gap * (bars - 1)) / bars)
      const minH = Math.max(3, barW * 0.8)
      // Voice energy lives in the lower ~70% of bins.
      const usable = data ? Math.max(bars, Math.floor(data.length * 0.7)) : 0
      ctx.fillStyle = active ? brand : idle
      for (let i = 0; i < bars; i++) {
        let level = 0
        if (data) {
          const from = Math.floor((i * usable) / bars)
          const to = Math.max(from + 1, Math.floor(((i + 1) * usable) / bars))
          let sum = 0
          for (let j = from; j < to && j < data.length; j++) sum += data[j]
          level = sum / (to - from) / 255
        }
        // Ease towards the target so bars fall gently.
        const prev = smooth.current[i] ?? 0
        const next = level > prev ? level : prev + (level - prev) * 0.18
        smooth.current[i] = next
        const h = Math.max(minH, next * height)
        const x = i * (barW + gap)
        roundedBar(ctx, x, (height - h) / 2, barW, h)
      }
      if (active) raf = requestAnimationFrame(draw)
    }
    draw()

    return () => {
      cancelAnimationFrame(raf)
      ro?.disconnect()
    }
  }, [active, bars])

  return <canvas ref={canvasRef} role="img" aria-label={active ? 'Live microphone level' : 'Microphone idle'} className={cn('block h-16 w-full', className)} />
}
