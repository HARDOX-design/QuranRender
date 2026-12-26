import type { CSSProperties } from 'react'
import { LIVE_DEFAULT_TEXT, overlayPhase, readableOn } from '../shared/overlay'
import { anchorOf, anchorTranslate, roomFor } from '../shared/placement'
import type { Overlay } from '../shared/types'
import type { VideoProps } from '../shared/video'
import { SAFE_AREA, q, rgba } from './common'
import { FAMILY } from './fonts'

const easeOut = (v: number): number => 1 - (1 - v) ** 3

/**
 * Pure time-driven "LIVE STREAM NOW" badge with a blinking dot and expanding pulse ring.
 * Deterministic for any frame number so preview and export match identically.
 */
export function LiveBadgeOverlay({ o, t: now, end, props }: { o: Overlay; t: number; end: number; props: VideoProps }) {
  const { width, height, project } = props
  const { enter, exit } = overlayPhase(now, o.startMs, end)
  const e = easeOut(enter)
  const sec = Math.max(0, (now - o.startMs) / 1000)

  // Smooth blinking cycle (~1.2s) and concentric pulse halo (~1.4s).
  const blink = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin((sec * Math.PI * 2) / 1.2))
  const pulse = (sec % 1.4) / 1.4
  const font = o.size * width
  const unit = Math.min(width, height)
  const solid = o.variant === 'solid'
  const dotSize = font * 0.68
  const dotColor = solid ? readableOn(o.color) : o.color
  const textColor = solid ? readableOn(o.color) : '#FFFFFF'
  const a = anchorOf(o)

  const style: CSSProperties = {
    position: 'absolute',
    left: o.x * width,
    top: o.y * height,
    transform: `translate(${anchorTranslate(o)}) scale(${0.92 + 0.08 * e})`,
    transformOrigin: `${a.x * 100}% ${a.y * 100}%`,
    opacity: o.opacity * e * (1 - exit),
    display: 'inline-flex',
    alignItems: 'center',
    gap: font * 0.55,
    maxWidth: Math.min(width * 0.84, roomFor(o, width, SAFE_AREA[project.aspect].side)),
    padding: `${font * 0.42}px ${font * 0.9}px`,
    borderRadius: font * 3,
    background: solid ? o.color : 'rgba(10, 12, 16, 0.72)',
    border: solid ? 'none' : `${Math.max(1, unit * 0.0018)}px solid rgba(255, 255, 255, 0.16)`,
    boxShadow: `0 ${unit * 0.006}px ${unit * 0.02}px rgba(0, 0, 0, 0.35)`,
    fontFamily: q(FAMILY.inter),
    fontWeight: 700,
    fontSize: font,
    lineHeight: 1.15,
    letterSpacing: '0.06em',
    color: textColor,
    whiteSpace: 'nowrap'
  }

  return (
    <div dir="auto" style={style}>
      <span
        aria-hidden
        style={{
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: dotSize,
          height: dotSize,
          flex: 'none'
        }}
      >
        <span
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: '50%',
            background: rgba(dotColor, 0.55 * (1 - pulse)),
            transform: `scale(${1 + pulse * 1.4})`
          }}
        />
        <span
          style={{
            position: 'relative',
            width: dotSize,
            height: dotSize,
            borderRadius: '50%',
            background: dotColor,
            opacity: blink,
            boxShadow: solid ? undefined : `0 0 ${font * 0.4}px ${rgba(dotColor, 0.85 * blink)}`
          }}
        />
      </span>
      <span>{o.text.trim() || LIVE_DEFAULT_TEXT}</span>
    </div>
  )
}
