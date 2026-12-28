import { describe, expect, it } from 'vitest'
import { SEPARATOR_STYLES, separatorMetrics, separatorShapes } from './separator'

const pathNums = (d: string): number[] => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)

describe('separatorShapes', () => {
  it('exposes four unique separator styles', () => {
    expect(SEPARATOR_STYLES).toHaveLength(4)
    expect(new Set(SEPARATOR_STYLES.map((s) => s.id)).size).toBe(4)
  })

  it('stays inside its box at any width for every style, including narrow boxes', () => {
    for (const { id } of SEPARATOR_STYLES) {
      for (const width of [900, 300, 120, 40]) {
        const height = 24
        const { lines, paths, circles } = separatorShapes(id, width, height)
        for (const line of lines) {
          expect(line.x0, `${id}@${width}`).toBeGreaterThanOrEqual(-1e-6)
          expect(line.x1, `${id}@${width}`).toBeLessThanOrEqual(width + 1e-6)
          expect(line.x0, `${id}@${width}`).toBeLessThanOrEqual(line.x1 + 1e-6)
          expect(line.y - line.thickness / 2, `${id}@${width}`).toBeGreaterThanOrEqual(-1e-6)
          expect(line.y + line.thickness / 2, `${id}@${width}`).toBeLessThanOrEqual(height + 1e-6)
        }
        for (const p of paths) {
          const nums = pathNums(p.d)
          for (let i = 0; i < nums.length; i += 2) {
            expect(nums[i], `${id}@${width} x`).toBeGreaterThanOrEqual(-1e-6)
            expect(nums[i], `${id}@${width} x`).toBeLessThanOrEqual(width + 1e-6)
            expect(nums[i + 1], `${id}@${width} y`).toBeGreaterThanOrEqual(-1e-6)
            expect(nums[i + 1], `${id}@${width} y`).toBeLessThanOrEqual(height + 1e-6)
          }
        }
        for (const c of circles) {
          expect(c.cx - c.r, `${id}@${width}`).toBeGreaterThanOrEqual(-1e-6)
          expect(c.cx + c.r, `${id}@${width}`).toBeLessThanOrEqual(width + 1e-6)
          expect(c.cy - c.r, `${id}@${width}`).toBeGreaterThanOrEqual(-1e-6)
          expect(c.cy + c.r, `${id}@${width}`).toBeLessThanOrEqual(height + 1e-6)
        }
      }
    }
  })

  it('runs the outer hairlines to the left and right edges for every style', () => {
    for (const { id } of SEPARATOR_STYLES) {
      const { lines } = separatorShapes(id, 900, 24)
      expect(lines.length, id).toBeGreaterThanOrEqual(2)
      expect(Math.min(...lines.map((l) => l.x0)), id).toBe(0)
      expect(Math.max(...lines.map((l) => l.x1)), id).toBe(900)
    }
  })

  it('shrinks the ornament proportionally rather than overflowing when narrow', () => {
    const span = (width: number): number => {
      const xs = separatorShapes('ornament', width, 24).paths.flatMap((p) => pathNums(p.d).filter((_, i) => i % 2 === 0))
      return Math.max(...xs) - Math.min(...xs)
    }
    expect(span(120)).toBeLessThan(span(900))
  })
})

describe('separatorMetrics', () => {
  it('reserves the ornament plus clear space above and below it', () => {
    const { height, gap } = separatorMetrics(1080, 41)
    expect(gap).toBeGreaterThan(height + 2 * 20)
  })
})
