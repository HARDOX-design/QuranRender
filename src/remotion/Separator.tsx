import { useId } from 'react'
import { separatorShapes, type SeparatorStyle } from '../shared/separator'

/** The hairline-and-ornament divider between ayah and translation; `width` x `height` is exactly the room it was given. */
export function Separator({
  width,
  height,
  color,
  variant = 'ornament'
}: {
  width: number
  height: number
  color: string
  variant?: SeparatorStyle
}) {
  const rawId = useId()
  const fadeId = `qr-sep-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const { lines, paths, circles } = separatorShapes(variant, width, height)
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: 'block', flex: 'none' }} aria-hidden>
      <defs>
        {/* The line thins out toward both ends, so it does not stop with a hard edge at the text margins. */}
        <linearGradient id={fadeId} gradientUnits="userSpaceOnUse" x1={0} x2={width} y1={0} y2={0}>
          <stop offset="0" stopColor={color} stopOpacity={0} />
          <stop offset="0.14" stopColor={color} stopOpacity={1} />
          <stop offset="0.86" stopColor={color} stopOpacity={1} />
          <stop offset="1" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      {lines.map((line, i) => (
        <rect
          key={i}
          x={line.x0}
          y={line.y - line.thickness / 2}
          width={Math.max(0, line.x1 - line.x0)}
          height={line.thickness}
          rx={line.thickness / 2}
          fill={`url(#${fadeId})`}
        />
      ))}
      {paths.map((p, i) => (
        <path
          key={i}
          d={p.d}
          fill={p.fill ? color : 'none'}
          stroke={p.strokeWidth ? color : 'none'}
          strokeWidth={p.strokeWidth}
          strokeLinejoin="round"
          opacity={p.opacity}
        />
      ))}
      {circles.map((c, i) => (
        <circle key={i} cx={c.cx} cy={c.cy} r={c.r} fill={color} opacity={c.opacity} />
      ))}
    </svg>
  )
}
