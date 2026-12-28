import { msg } from './i18n'

/**
 * The divider drawn between the ayah and its translation. All styles are pure vector geometry so they render sharply
 * at any resolution with no font or image dependency.
 *
 * The segment layout reserves its height (`separatorMetrics`) between the two blocks, so it cannot overlap either of them.
 */

export type SeparatorStyle = 'ornament' | 'star' | 'minimal' | 'double'

export const SEPARATOR_STYLES: ReadonlyArray<{ id: SeparatorStyle; label: string }> = [
  { id: 'ornament', label: msg('Ornamen') },
  { id: 'star', label: msg('Bintang Islami') },
  { id: 'minimal', label: msg('Garis halus') },
  { id: 'double', label: msg('Garis ganda') }
]

/** Height of the ornament as a share of the canvas short side. */
export const SEPARATOR_HEIGHT = 0.022
export const SEPARATOR_DEFAULT_WIDTH = 0.6
export const SEPARATOR_MIN_WIDTH = 0.2

/** Clear space kept above and below the ornament, as a share of the translation size. */
const CLEAR = 0.55

/** Vertical room the separator takes between the blocks (at scale 1), and the ornament's own height inside it. */
export function separatorMetrics(unit: number, translationSize: number): { height: number; gap: number } {
  const height = unit * SEPARATOR_HEIGHT
  return { height, gap: height + translationSize * CLEAR * 2 }
}

export interface SeparatorLine {
  x0: number
  x1: number
  y: number
  thickness: number
}

export interface SeparatorPath {
  d: string
  fill?: boolean
  strokeWidth?: number
  opacity?: number
}

export interface SeparatorCircle {
  cx: number
  cy: number
  r: number
  opacity?: number
}

export interface SeparatorGeometry {
  lines: SeparatorLine[]
  paths: SeparatorPath[]
  circles: SeparatorCircle[]
}

const f = (n: number): string => n.toFixed(2)

const diamondPath = (cx: number, cy: number, rx: number, ry: number): string =>
  `M ${f(cx - rx)} ${f(cy)} L ${f(cx)} ${f(cy - ry)} L ${f(cx + rx)} ${f(cy)} L ${f(cx)} ${f(cy + ry)} Z`

const squarePath = (cx: number, cy: number, r: number, rotated: boolean): string => {
  if (!rotated) {
    return `M ${f(cx - r)} ${f(cy - r)} L ${f(cx + r)} ${f(cy - r)} L ${f(cx + r)} ${f(cy + r)} L ${f(cx - r)} ${f(cy + r)} Z`
  }
  const d = r * Math.SQRT2
  return `M ${f(cx)} ${f(cy - d)} L ${f(cx + d)} ${f(cy)} L ${f(cx)} ${f(cy + d)} L ${f(cx - d)} ${f(cy)} Z`
}

/** Graceful tapered petal pointing outward from `inner` to `outer`. */
const petalPath = (cx: number, cy: number, side: -1 | 1, inner: number, outer: number, halfH: number): string => {
  const x0 = cx + side * inner
  const x1 = cx + side * outer
  const xm = cx + side * (inner + (outer - inner) * 0.4)
  return `M ${f(x0)} ${f(cy)} Q ${f(xm)} ${f(cy - halfH)} ${f(x1)} ${f(cy)} Q ${f(xm)} ${f(cy + halfH)} ${f(x0)} ${f(cy)} Z`
}

const BREATHING = 1.15

/** Shapes for a `width` x `height` box. Every style shrinks proportionally when the line is narrower than the ornament. */
export function separatorShapes(variant: SeparatorStyle, width: number, height: number): SeparatorGeometry {
  const cx = width / 2
  const cy = height / 2

  if (variant === 'star') {
    const half = 1.22
    const s = Math.min(height, width / (2 * half * BREATHING))
    const thickness = Math.max(1.2, s * 0.065)
    const sqR = 0.255 * s // rotated square tip reaches 0.36 * s
    const flankX = 0.78 * s
    return {
      lines: [
        { x0: 0, x1: Math.max(0, cx - half * s), y: cy, thickness },
        { x0: Math.min(width, cx + half * s), x1: width, y: cy, thickness }
      ],
      paths: [
        { d: squarePath(cx, cy, sqR, false), strokeWidth: Math.max(1, s * 0.06), opacity: 0.92 },
        { d: squarePath(cx, cy, sqR, true), strokeWidth: Math.max(1, s * 0.06), opacity: 0.92 },
        { d: diamondPath(cx - flankX, cy, 0.13 * s, 0.11 * s), fill: true, opacity: 0.85 },
        { d: diamondPath(cx + flankX, cy, 0.13 * s, 0.11 * s), fill: true, opacity: 0.85 }
      ],
      circles: [{ cx, cy, r: 0.08 * s, opacity: 0.95 }]
    }
  }

  if (variant === 'minimal') {
    const half = 0.42
    const s = Math.min(height, width / (2 * half * BREATHING))
    const thickness = Math.max(1.2, s * 0.06)
    return {
      lines: [
        { x0: 0, x1: Math.max(0, cx - half * s), y: cy, thickness },
        { x0: Math.min(width, cx + half * s), x1: width, y: cy, thickness }
      ],
      paths: [{ d: diamondPath(cx, cy, 0.19 * s, 0.15 * s), fill: true, opacity: 0.95 }],
      circles: []
    }
  }

  if (variant === 'double') {
    const half = 0.62
    const s = Math.min(height, width / (2 * half * BREATHING))
    const thickness = Math.max(1, s * 0.055)
    const dy = 0.13 * s
    const leftEnd = Math.max(0, cx - half * s)
    const rightStart = Math.min(width, cx + half * s)
    return {
      lines: [
        { x0: 0, x1: leftEnd, y: cy - dy, thickness },
        { x0: 0, x1: leftEnd, y: cy + dy, thickness },
        { x0: rightStart, x1: width, y: cy - dy, thickness },
        { x0: rightStart, x1: width, y: cy + dy, thickness }
      ],
      paths: [
        { d: diamondPath(cx, cy, 0.44 * s, 0.3 * s), strokeWidth: Math.max(1, s * 0.06), opacity: 0.9 },
        { d: diamondPath(cx, cy, 0.16 * s, 0.11 * s), fill: true, opacity: 0.98 }
      ],
      circles: []
    }
  }

  // Default: 'ornament' — slender calligraphic petals, pearl dots, and a layered central diamond.
  const half = 2.92
  const s = Math.min(height, width / (2 * half * BREATHING))
  const thickness = Math.max(1.2, s * 0.065)
  return {
    lines: [
      { x0: 0, x1: Math.max(0, cx - half * s), y: cy, thickness },
      { x0: Math.min(width, cx + half * s), x1: width, y: cy, thickness }
    ],
    paths: [
      { d: petalPath(cx, cy, -1, 0.88 * s, 2.92 * s, 0.15 * s), fill: true, opacity: 0.88 },
      { d: petalPath(cx, cy, 1, 0.88 * s, 2.92 * s, 0.15 * s), fill: true, opacity: 0.88 },
      { d: diamondPath(cx, cy, 0.38 * s, 0.28 * s), strokeWidth: Math.max(1, s * 0.06), opacity: 0.92 },
      { d: diamondPath(cx, cy, 0.16 * s, 0.12 * s), fill: true, opacity: 0.98 }
    ],
    circles: [
      { cx: cx - 0.62 * s, cy, r: 0.075 * s, opacity: 0.88 },
      { cx: cx + 0.62 * s, cy, r: 0.075 * s, opacity: 0.88 }
    ]
  }
}
