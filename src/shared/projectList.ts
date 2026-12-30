import type { Aspect, ProjectStatus, ProjectSummary, SurahInfo } from './types'

export type ProjectFilter = 'all' | 'progress' | 'synced' | 'exported' | 'archived'
export type AspectFilter = 'all' | Aspect
export type ProjectSort = 'recent' | 'oldest' | 'surah' | 'name' | 'reciter' | 'duration_desc' | 'duration_asc'
export type ProjectGroupBy = 'none' | 'collection' | 'parent' | 'reciter' | 'surah' | 'aspect' | 'status'
export type ProjectViewDensity = 'comfortable' | 'compact'

export interface ProjectListPrefs {
  filter: ProjectFilter
  aspect: AspectFilter
  collection: string
  sort: ProjectSort
  groupBy: ProjectGroupBy
  density: ProjectViewDensity
}

export interface ProjectGroup {
  key: string
  label: string
  items: ProjectSummary[]
}

export const NO_COLLECTION = '__none__'

export const DEFAULT_PROJECT_LIST_PREFS: ProjectListPrefs = {
  filter: 'all',
  aspect: 'all',
  collection: '',
  sort: 'recent',
  groupBy: 'none',
  density: 'comfortable'
}

const FILTERS = new Set<ProjectFilter>(['all', 'progress', 'synced', 'exported', 'archived'])
const ASPECT_FILTERS = new Set<AspectFilter>(['all', '16:9', '9:16', '1:1'])
const SORTS = new Set<ProjectSort>(['recent', 'oldest', 'surah', 'name', 'reciter', 'duration_desc', 'duration_asc'])
const GROUP_BYS = new Set<ProjectGroupBy>(['none', 'collection', 'parent', 'reciter', 'surah', 'aspect', 'status'])
const DENSITIES = new Set<ProjectViewDensity>(['comfortable', 'compact'])

const ASPECT_ORDER: Aspect[] = ['16:9', '9:16', '1:1']
const STATUS_GROUP_ORDER: ProjectStatus[] = ['editing', 'synced', 'source', 'draft', 'exported']

export function normalizeCollection(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

export function listCollections(projects: readonly ProjectSummary[]): { name: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const p of projects) {
    const name = normalizeCollection(p.collection)
    if (!name) continue
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

export function allCollectionNames(projects: readonly ProjectSummary[]): string[] {
  return listCollections(projects).map((c) => c.name)
}

export function matchesProjectFilter(p: ProjectSummary, filter: ProjectFilter): boolean {
  if (filter === 'archived') return Boolean(p.archived)
  if (p.archived) return false
  if (filter === 'all') return true
  if (filter === 'progress') return p.status === 'draft' || p.status === 'source' || p.status === 'editing'
  return p.status === filter
}

export function filterProjects(
  projects: readonly ProjectSummary[],
  opts: { filter: ProjectFilter; aspect: AspectFilter; collection: string; query: string },
  surahs: readonly SurahInfo[]
): ProjectSummary[] {
  const q = opts.query.trim().toLowerCase()
  const surahNames = new Map(surahs.map((s) => [s.id, s.nameLatin]))
  return projects.filter((p) => {
    if (!matchesProjectFilter(p, opts.filter)) return false
    if (opts.aspect !== 'all' && p.aspect !== opts.aspect) return false
    const coll = normalizeCollection(p.collection)
    if (opts.collection === NO_COLLECTION) {
      if (coll !== null) return false
    } else if (opts.collection && coll !== opts.collection) {
      return false
    }
    if (!q) return true
    const haystack = [p.title, p.reciter, p.surah ? (surahNames.get(p.surah) ?? '') : '', p.duaTitle ?? '', coll ?? '', p.repurposeParentTitle ?? '']
      .join(' ')
      .toLowerCase()
    return haystack.includes(q)
  })
}

export function sortProjects(projects: readonly ProjectSummary[], sort: ProjectSort): ProjectSummary[] {
  return [...projects].sort((a, b) => {
    const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)
    if (pinDiff !== 0) return pinDiff
    if (sort === 'oldest') return a.updatedAt - b.updatedAt
    if (sort === 'surah') return (a.surah ?? 999) - (b.surah ?? 999) || (a.ayahFrom ?? 0) - (b.ayahFrom ?? 0) || b.updatedAt - a.updatedAt
    if (sort === 'name') return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })
    if (sort === 'reciter') {
      const ra = a.reciter.trim()
      const rb = b.reciter.trim()
      if (Boolean(ra) !== Boolean(rb)) return ra ? -1 : 1
      return ra.localeCompare(rb, undefined, { sensitivity: 'base' }) || b.updatedAt - a.updatedAt
    }
    if (sort === 'duration_desc') return (b.durationMs ?? -1) - (a.durationMs ?? -1) || b.updatedAt - a.updatedAt
    if (sort === 'duration_asc') {
      return (a.durationMs ?? Number.MAX_SAFE_INTEGER) - (b.durationMs ?? Number.MAX_SAFE_INTEGER) || b.updatedAt - a.updatedAt
    }
    return b.updatedAt - a.updatedAt
  })
}

export interface GroupLabels {
  noCollection: string
  noReciter: string
  noSurah: string
  standalone: string
  dua: string
  statusLabel: (s: ProjectStatus) => string
  aspectLabel: (a: Aspect) => string
}

export function groupProjects(
  sorted: readonly ProjectSummary[],
  groupBy: ProjectGroupBy,
  opts: { allProjects: readonly ProjectSummary[]; surahs: readonly SurahInfo[]; labels: GroupLabels }
): ProjectGroup[] {
  if (groupBy === 'none' || sorted.length === 0) {
    return [{ key: 'all', label: '', items: [...sorted] }]
  }

  const { allProjects, surahs, labels } = opts

  if (groupBy === 'collection') {
    const groups = new Map<string, ProjectGroup>()
    for (const p of sorted) {
      const coll = normalizeCollection(p.collection)
      const key = coll ?? NO_COLLECTION
      let g = groups.get(key)
      if (!g) {
        g = { key, label: coll ?? labels.noCollection, items: [] }
        groups.set(key, g)
      }
      g.items.push(p)
    }
    return [...groups.values()].sort((a, b) => {
      if (a.key === NO_COLLECTION) return 1
      if (b.key === NO_COLLECTION) return -1
      return a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })
    })
  }

  if (groupBy === 'parent') {
    const byId = new Map(allProjects.map((p) => [p.id, p]))
    const parentIdsInView = new Set<string>()
    for (const p of sorted) {
      if (p.repurposeParentId) parentIdsInView.add(p.repurposeParentId)
    }
    const families = new Map<string, ProjectGroup>()
    const standalone: ProjectSummary[] = []

    for (const p of sorted) {
      const isChild = Boolean(p.repurposeParentId)
      const isParent = parentIdsInView.has(p.id)
      if (!isChild && !isParent) {
        standalone.push(p)
        continue
      }
      const familyId = p.repurposeParentId ?? p.id
      let g = families.get(familyId)
      if (!g) {
        const parent = byId.get(familyId)
        const label = parent?.title ?? p.repurposeParentTitle ?? labels.standalone
        g = { key: `p:${familyId}`, label, items: [] }
        families.set(familyId, g)
      }
      g.items.push(p)
    }

    const orderedFamilies = [...families.entries()]
      .map(([familyId, g]) => {
        const parentFirst = [...g.items].sort((a, b) => {
          const ap = a.id === familyId ? 1 : 0
          const bp = b.id === familyId ? 1 : 0
          return bp - ap
        })
        const hasPin = parentFirst.some((x) => x.pinned) ? 1 : 0
        const maxUpdated = Math.max(...parentFirst.map((x) => x.updatedAt))
        return { group: { ...g, items: parentFirst }, hasPin, maxUpdated }
      })
      .sort((a, b) => b.hasPin - a.hasPin || b.maxUpdated - a.maxUpdated)
      .map((x) => x.group)

    if (standalone.length > 0) {
      orderedFamilies.push({ key: '__standalone__', label: labels.standalone, items: standalone })
    }
    return orderedFamilies
  }

  if (groupBy === 'reciter') {
    const groups = new Map<string, ProjectGroup>()
    for (const p of sorted) {
      const trimmed = p.reciter.trim()
      const key = trimmed ? `r:${trimmed.toLowerCase()}` : '__none__'
      let g = groups.get(key)
      if (!g) {
        g = { key, label: trimmed || labels.noReciter, items: [] }
        groups.set(key, g)
      }
      g.items.push(p)
    }
    return [...groups.values()].sort((a, b) => {
      if (a.key === '__none__') return 1
      if (b.key === '__none__') return -1
      return a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })
    })
  }

  if (groupBy === 'surah') {
    const surahNames = new Map(surahs.map((s) => [s.id, s.nameLatin]))
    const groups = new Map<string, { order: number; group: ProjectGroup }>()
    for (const p of sorted) {
      let key: string
      let label: string
      let order: number
      if (p.duaTitle) {
        key = '__dua__'
        label = labels.dua
        order = 200
      } else if (p.surah) {
        key = `s:${p.surah}`
        label = `${p.surah}. ${surahNames.get(p.surah) ?? p.surah}`
        order = p.surah
      } else {
        key = '__none__'
        label = labels.noSurah
        order = 999
      }
      let entry = groups.get(key)
      if (!entry) {
        entry = { order, group: { key, label, items: [] } }
        groups.set(key, entry)
      }
      entry.group.items.push(p)
    }
    return [...groups.values()].sort((a, b) => a.order - b.order).map((e) => e.group)
  }

  if (groupBy === 'aspect') {
    const buckets = new Map<Aspect, ProjectSummary[]>()
    for (const p of sorted) {
      const list = buckets.get(p.aspect) ?? []
      list.push(p)
      buckets.set(p.aspect, list)
    }
    return ASPECT_ORDER.filter((a) => buckets.has(a)).map((a) => ({
      key: `a:${a}`,
      label: labels.aspectLabel(a),
      items: buckets.get(a)!
    }))
  }

  // status
  const buckets = new Map<ProjectStatus, ProjectSummary[]>()
  for (const p of sorted) {
    const list = buckets.get(p.status) ?? []
    list.push(p)
    buckets.set(p.status, list)
  }
  return STATUS_GROUP_ORDER.filter((s) => buckets.has(s)).map((s) => ({
    key: `st:${s}`,
    label: labels.statusLabel(s),
    items: buckets.get(s)!
  }))
}

export function parseProjectListPrefs(raw: unknown): ProjectListPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PROJECT_LIST_PREFS }
  const obj = raw as Record<string, unknown>
  return {
    filter: typeof obj.filter === 'string' && FILTERS.has(obj.filter as ProjectFilter) ? (obj.filter as ProjectFilter) : DEFAULT_PROJECT_LIST_PREFS.filter,
    aspect: typeof obj.aspect === 'string' && ASPECT_FILTERS.has(obj.aspect as AspectFilter) ? (obj.aspect as AspectFilter) : DEFAULT_PROJECT_LIST_PREFS.aspect,
    collection: typeof obj.collection === 'string' ? obj.collection : DEFAULT_PROJECT_LIST_PREFS.collection,
    sort: typeof obj.sort === 'string' && SORTS.has(obj.sort as ProjectSort) ? (obj.sort as ProjectSort) : DEFAULT_PROJECT_LIST_PREFS.sort,
    groupBy:
      typeof obj.groupBy === 'string' && GROUP_BYS.has(obj.groupBy as ProjectGroupBy) ? (obj.groupBy as ProjectGroupBy) : DEFAULT_PROJECT_LIST_PREFS.groupBy,
    density:
      typeof obj.density === 'string' && DENSITIES.has(obj.density as ProjectViewDensity)
        ? (obj.density as ProjectViewDensity)
        : DEFAULT_PROJECT_LIST_PREFS.density
  }
}
