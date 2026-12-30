import { describe, expect, it } from 'vitest'
import { DEFAULT_STYLE } from './style'
import type { ProjectSummary, SurahInfo } from './types'
import {
  DEFAULT_PROJECT_LIST_PREFS,
  NO_COLLECTION,
  allCollectionNames,
  filterProjects,
  groupProjects,
  listCollections,
  matchesProjectFilter,
  normalizeCollection,
  parseProjectListPrefs,
  sortProjects,
  type GroupLabels
} from './projectList'

const SURAHS: SurahInfo[] = [
  { id: 18, nameLatin: 'Al-Kahf', nameArabic: 'الكهف', meaning: 'Gua', ayahCount: 110 },
  { id: 36, nameLatin: 'Yasin', nameArabic: 'يس', meaning: 'Yasin', ayahCount: 83 },
  { id: 67, nameLatin: 'Al-Mulk', nameArabic: 'الملك', meaning: 'Kerajaan', ayahCount: 30 }
]

const LABELS: GroupLabels = {
  noCollection: 'Tanpa koleksi',
  noReciter: 'Qari belum diisi',
  noSurah: 'Surah belum dipilih',
  standalone: 'Proyek mandiri',
  dua: 'Doa',
  statusLabel: (s) => `status:${s}`,
  aspectLabel: (a) => `aspect:${a}`
}

function proj(over: Partial<ProjectSummary> & { id: string }): ProjectSummary {
  return {
    title: over.id,
    step: 1,
    status: 'draft',
    aspect: '16:9',
    surah: null,
    ayahFrom: null,
    ayahTo: null,
    surahTo: null,
    surahCount: 0,
    reciter: '',
    durationMs: null,
    segmentCount: 0,
    style: DEFAULT_STYLE,
    backgroundColor: '#101114',
    createdAt: 1000,
    updatedAt: 1000,
    ...over
  }
}

describe('normalizeCollection and collection lists', () => {
  it('trims names and turns blanks into null', () => {
    expect(normalizeCollection('  Live Streaming  ')).toBe('Live Streaming')
    expect(normalizeCollection('   ')).toBeNull()
    expect(normalizeCollection(null)).toBeNull()
    expect(normalizeCollection(undefined)).toBeNull()
  })

  it('counts and sorts collections case-insensitively', () => {
    const items = [
      proj({ id: 'a', collection: 'Ramadhan' }),
      proj({ id: 'b', collection: ' live ' }),
      proj({ id: 'c', collection: 'Ramadhan' }),
      proj({ id: 'd', collection: null })
    ]
    expect(listCollections(items)).toEqual([
      { name: 'live', count: 1 },
      { name: 'Ramadhan', count: 2 }
    ])
    expect(allCollectionNames(items)).toEqual(['live', 'Ramadhan'])
  })
})

describe('matchesProjectFilter and filterProjects', () => {
  const sample = [
    proj({ id: 'p1', title: 'Kahfi Live', status: 'exported', aspect: '16:9', surah: 18, reciter: 'Ahmad Shalabi', collection: 'Live Streaming' }),
    proj({ id: 'p2', title: 'Yasin Short', status: 'editing', aspect: '9:16', surah: 36, reciter: 'Mishary', collection: null, repurposeParentTitle: 'Yasin Full' }),
    proj({ id: 'p3', title: 'Mulk Sync', status: 'synced', aspect: '1:1', surah: 67, reciter: 'Ahmad Shalabi', collection: 'Ramadhan' }),
    proj({ id: 'p4', title: 'Old Archive', status: 'exported', aspect: '16:9', surah: 18, archived: true, collection: 'Live Streaming' })
  ]

  it('keeps archived projects isolated in the archived filter', () => {
    expect(sample.filter((p) => matchesProjectFilter(p, 'all')).map((p) => p.id)).toEqual(['p1', 'p2', 'p3'])
    expect(sample.filter((p) => matchesProjectFilter(p, 'exported')).map((p) => p.id)).toEqual(['p1'])
    expect(sample.filter((p) => matchesProjectFilter(p, 'archived')).map((p) => p.id)).toEqual(['p4'])
    expect(sample.filter((p) => matchesProjectFilter(p, 'progress')).map((p) => p.id)).toEqual(['p2'])
    expect(sample.filter((p) => matchesProjectFilter(p, 'synced')).map((p) => p.id)).toEqual(['p3'])
  })

  it('filters by aspect, collection, unassigned collection, and search query', () => {
    expect(filterProjects(sample, { filter: 'all', aspect: '9:16', collection: '', query: '' }, SURAHS).map((p) => p.id)).toEqual(['p2'])
    expect(filterProjects(sample, { filter: 'all', aspect: 'all', collection: 'Ramadhan', query: '' }, SURAHS).map((p) => p.id)).toEqual(['p3'])
    expect(filterProjects(sample, { filter: 'all', aspect: 'all', collection: NO_COLLECTION, query: '' }, SURAHS).map((p) => p.id)).toEqual(['p2'])
    expect(filterProjects(sample, { filter: 'all', aspect: 'all', collection: '', query: 'live streaming' }, SURAHS).map((p) => p.id)).toEqual(['p1'])
    expect(filterProjects(sample, { filter: 'all', aspect: 'all', collection: '', query: 'yasin full' }, SURAHS).map((p) => p.id)).toEqual(['p2'])
    expect(filterProjects(sample, { filter: 'all', aspect: 'all', collection: '', query: 'al-mulk' }, SURAHS).map((p) => p.id)).toEqual(['p3'])
  })
})

describe('sortProjects', () => {
  const sample = [
    proj({ id: 'a', title: 'Zeta', reciter: 'Budi', surah: 36, ayahFrom: 1, durationMs: 2000, updatedAt: 200 }),
    proj({ id: 'b', title: 'Alpha', reciter: '', surah: 18, ayahFrom: 10, durationMs: 5000, updatedAt: 100 }),
    proj({ id: 'c', title: 'Beta', reciter: 'Ahmad', surah: 18, ayahFrom: 1, durationMs: null, updatedAt: 300, pinned: true })
  ]

  it('always floats pinned projects first across all sort modes', () => {
    const modes = ['recent', 'oldest', 'surah', 'name', 'reciter', 'duration_desc', 'duration_asc'] as const
    for (const mode of modes) {
      expect(sortProjects(sample, mode)[0].id).toBe('c')
    }
  })

  it('sorts remaining items according to each mode', () => {
    expect(sortProjects(sample, 'recent').map((p) => p.id)).toEqual(['c', 'a', 'b'])
    expect(sortProjects(sample, 'oldest').map((p) => p.id)).toEqual(['c', 'b', 'a'])
    expect(sortProjects(sample, 'surah').map((p) => p.id)).toEqual(['c', 'b', 'a'])
    expect(sortProjects(sample, 'name').map((p) => p.id)).toEqual(['c', 'b', 'a'])
    expect(sortProjects(sample, 'reciter').map((p) => p.id)).toEqual(['c', 'a', 'b'])
    expect(sortProjects(sample, 'duration_desc').map((p) => p.id)).toEqual(['c', 'b', 'a'])
    expect(sortProjects(sample, 'duration_asc').map((p) => p.id)).toEqual(['c', 'a', 'b'])
  })
})

describe('groupProjects', () => {
  const sample = [
    proj({ id: 'parent', title: 'Kahfi Full', aspect: '16:9', status: 'exported', surah: 18, reciter: 'Ahmad', collection: 'Live', updatedAt: 500 }),
    proj({ id: 'child1', title: 'Kahfi Clip 1', aspect: '9:16', status: 'editing', surah: 18, reciter: 'Ahmad', collection: 'Live', repurposeParentId: 'parent', repurposeParentTitle: 'Kahfi Full', updatedAt: 400 }),
    proj({ id: 'orphan', title: 'Yasin Clip', aspect: '9:16', status: 'synced', surah: 36, reciter: 'ahmad', collection: 'Ramadhan', repurposeParentId: 'deleted-id', repurposeParentTitle: 'Old Parent', updatedAt: 300 }),
    proj({ id: 'solo', title: 'Doa Pagi', aspect: '1:1', status: 'draft', duaTitle: 'Doa Pagi', reciter: '', collection: null, updatedAt: 200 })
  ]

  it('returns one flat group for none', () => {
    const groups = groupProjects(sample, 'none', { allProjects: sample, surahs: SURAHS, labels: LABELS })
    expect(groups).toHaveLength(1)
    expect(groups[0].items.map((p) => p.id)).toEqual(['parent', 'child1', 'orphan', 'solo'])
  })

  it('groups by collection with unassigned last', () => {
    const groups = groupProjects(sample, 'collection', { allProjects: sample, surahs: SURAHS, labels: LABELS })
    expect(groups.map((g) => g.label)).toEqual(['Live', 'Ramadhan', 'Tanpa koleksi'])
  })

  it('clusters parent with children first, falls back to parentTitle, and trails standalone', () => {
    const childFirst = [sample[1], sample[0], sample[2], sample[3]]
    const groups = groupProjects(childFirst, 'parent', { allProjects: sample, surahs: SURAHS, labels: LABELS })
    expect(groups.map((g) => g.label)).toEqual(['Kahfi Full', 'Old Parent', 'Proyek mandiri'])
    expect(groups[0].items.map((p) => p.id)).toEqual(['parent', 'child1'])
    expect(groups[1].items.map((p) => p.id)).toEqual(['orphan'])
    expect(groups[2].items.map((p) => p.id)).toEqual(['solo'])
  })

  it('groups by reciter case-insensitively with empty last', () => {
    const groups = groupProjects(sample, 'reciter', { allProjects: sample, surahs: SURAHS, labels: LABELS })
    expect(groups.map((g) => [g.label, g.items.length])).toEqual([
      ['Ahmad', 3],
      ['Qari belum diisi', 1]
    ])
  })

  it('groups by surah in mushaf order, then dua, then unassigned', () => {
    const withUnassigned = [...sample, proj({ id: 'u' })]
    const groups = groupProjects(withUnassigned, 'surah', { allProjects: withUnassigned, surahs: SURAHS, labels: LABELS })
    expect(groups.map((g) => g.label)).toEqual(['18. Al-Kahf', '36. Yasin', 'Doa', 'Surah belum dipilih'])
  })

  it('groups by aspect and status in fixed order', () => {
    expect(groupProjects(sample, 'aspect', { allProjects: sample, surahs: SURAHS, labels: LABELS }).map((g) => g.label)).toEqual([
      'aspect:16:9',
      'aspect:9:16',
      'aspect:1:1'
    ])
    expect(groupProjects(sample, 'status', { allProjects: sample, surahs: SURAHS, labels: LABELS }).map((g) => g.label)).toEqual([
      'status:editing',
      'status:synced',
      'status:draft',
      'status:exported'
    ])
  })
})

describe('parseProjectListPrefs', () => {
  it('returns defaults for invalid input and keeps valid fields', () => {
    expect(parseProjectListPrefs(null)).toEqual(DEFAULT_PROJECT_LIST_PREFS)
    expect(parseProjectListPrefs({ filter: 'bogus', sort: 'duration_desc', density: 'compact', groupBy: 'parent', aspect: '9:16', collection: 'Live' })).toEqual({
      filter: 'all',
      aspect: '9:16',
      collection: 'Live',
      sort: 'duration_desc',
      groupBy: 'parent',
      density: 'compact'
    })
  })
})
