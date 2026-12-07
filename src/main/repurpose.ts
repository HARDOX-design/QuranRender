import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, linkSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { backgroundAssetIds } from '@shared/background'
import { duaTexts } from '@shared/dua'
import { getLang, t } from '@shared/i18n'
import { adaptProjectForRepurpose } from '@shared/reframe'
import {
  buildSegmentUnits,
  chunkUnitWindows,
  parseAiClipResponse,
  pickRuleBasedClips,
  sanitizeAndRankCandidates,
  sortedSegments,
  type RawAiClip,
  type RepurposeAnalyzeOptions,
  type RepurposeAnalyzeResult,
  type RepurposeCreateOptions,
  type RepurposeCreateResult,
  type RepurposeReframeOptions,
  type RepurposeTheme
} from '@shared/repurpose'
import { KEMENAG } from '@shared/translation'
import type { Aspect, Job, Project, ProjectSummary, Segment } from '@shared/types'
import { aiReady, chat } from './ai'
import { getDb } from './db'
import { batchStart, ensureFolder } from './exporter'
import { handle } from './ipc'
import { startJob } from './jobs'
import { ffmpeg, probe } from './media'
import { assetAbsPath, projectDir, projectsRoot } from './paths'
import { getAsset, getAssetOrNull, getProject, projectSummary, putProject } from './repo'
import { getSettings } from './settings'
import { editionVerses } from './translations'

const MAX_CACHED_RESULTS = 30
const analyzeResults = new Map<string, RepurposeAnalyzeResult>()
const createResults = new Map<string, RepurposeCreateResult>()

function rememberResult<T>(store: Map<string, T>, key: string, value: T): void {
  if (store.size >= MAX_CACHED_RESULTS) {
    const oldest = store.keys().next().value
    if (oldest !== undefined) store.delete(oldest)
  }
  store.set(key, value)
}

interface AssetRow {
  id: string
  project_id: string
  kind: string
  path: string
  name: string
  duration_ms: number | null
  width: number | null
  height: number | null
  source: string
  meta_json: string
  created_at: number
}

interface PreparedAssetCopy {
  idMap: Map<string, string>
  rows: {
    id: string
    kind: string
    path: string
    name: string
    durationMs: number | null
    width: number | null
    height: number | null
    source: string
    metaJson: string
    createdAt: number
  }[]
}

/**
 * Prepares selective asset cloning from `src` to `childId`, using hardlinks when possible to avoid duplicating
 * large media files on disk.
 */
function cloneReferencedAssets(src: Project, childId: string, opts: { excludeSource: boolean }): PreparedAssetCopy {
  const neededIds = new Set<string>([
    ...backgroundAssetIds(src.background),
    ...src.overlays.map((o) => o.assetId).filter((id): id is string => !!id)
  ])
  if (!opts.excludeSource && src.sourceAssetId) neededIds.add(src.sourceAssetId)

  const db = getDb()
  const allRows = db.prepare('SELECT * FROM assets WHERE project_id = ?').all(src.id) as AssetRow[]
  const idMap = new Map<string, string>()
  const rows: PreparedAssetCopy['rows'] = []

  for (const r of allRows) {
    if (!neededIds.has(r.id)) continue
    const newId = randomUUID()
    idMap.set(r.id, newId)
    const srcAbs = assetAbsPath(src.id, r.path)
    const destAbs = assetAbsPath(childId, r.path)
    if (existsSync(srcAbs)) {
      mkdirSync(dirname(destAbs), { recursive: true })
      try {
        linkSync(srcAbs, destAbs)
      } catch {
        cpSync(srcAbs, destAbs)
      }
    }
    rows.push({
      id: newId,
      kind: r.kind,
      path: r.path,
      name: r.name,
      durationMs: r.duration_ms,
      width: r.width,
      height: r.height,
      source: r.source,
      metaJson: r.meta_json,
      createdAt: r.created_at
    })
  }
  return { idMap, rows }
}

function remapProjectAssetIds(src: Project, idMap: Map<string, string>): Project {
  if (idMap.size === 0) return src
  let json = JSON.stringify(src)
  for (const [from, to] of idMap) json = json.replaceAll(from, to)
  return JSON.parse(json) as Project
}

function insertChildProjectWithAssets(child: Project, rows: PreparedAssetCopy['rows']): void {
  const db = getDb()
  const insert = db.prepare(
    `INSERT INTO assets (id, project_id, kind, path, name, duration_ms, width, height, source, meta_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  db.transaction(() => {
    putProject(child)
    for (const r of rows) {
      insert.run(r.id, child.id, r.kind, r.path, r.name, r.durationMs, r.width, r.height, r.source, r.metaJson, r.createdAt)
    }
  })()
}

/**
 * Loads translation text per segment without modifying the project or passing Arabic text to AI.
 * Falls back to bundled offline Kemenag translation when a segment has no translation loaded yet.
 */
function loadSegmentTranslations(project: Project, segments: readonly Segment[]): Record<string, string> {
  const primary = project.editions[0]
  const out: Record<string, string> = {}
  const missingQuran: Segment[] = []

  for (const s of segments) {
    const existing = primary ? s.translations.find((tr) => tr.edition === primary)?.text?.trim() : s.translations[0]?.text?.trim()
    if (existing) {
      out[s.id] = existing
    } else if (s.kind === 'ayah' && s.surah > 0 && s.ayah > 0) {
      missingQuran.push(s)
    }
  }

  if (project.dua) {
    const dTexts = duaTexts(project.dua)
    for (const s of segments) {
      if (!out[s.id] && s.kind === 'dua' && s.duaId && dTexts[`dua:${s.duaId}`]) {
        out[s.id] = dTexts[`dua:${s.duaId}`]
      }
    }
  }

  if (missingQuran.length > 0) {
    const fallbackEdition = primary && primary !== 'opendua.en' ? primary : KEMENAG
    const bySurah = new Map<number, number[]>()
    for (const s of missingQuran) {
      const list = bySurah.get(s.surah) ?? []
      list.push(s.ayah)
      bySurah.set(s.surah, list)
    }
    const verseTexts: Record<string, string> = {}
    for (const [surah, ayahs] of bySurah) {
      const from = Math.min(...ayahs)
      const to = Math.max(...ayahs)
      try {
        Object.assign(verseTexts, editionVerses(fallbackEdition, surah, from, to))
      } catch {
        if (fallbackEdition !== KEMENAG) {
          try {
            Object.assign(verseTexts, editionVerses(KEMENAG, surah, from, to))
          } catch {
            // Keep empty if unavailable.
          }
        }
      }
    }
    for (const s of missingQuran) {
      const txt = verseTexts[`${s.surah}:${s.ayah}`]
      if (txt) out[s.id] = txt
    }
  }
  return out
}

const THEME_HINT: Record<RepurposeTheme, string> = {
  auto: 'any spiritually impactful, self-contained, or reflective moment',
  reflection: 'deep reflection (tadabbur), awe, or reminders about life and the hereafter',
  dua: 'supplications, mercy, forgiveness, hope, and reliance on Allah',
  story: 'narrative moments, lessons from past nations, or dramatic dialogue',
  calm: 'comforting, reassuring, peaceful, and soothing passages'
}

function buildSystemPrompt(opts: RepurposeAnalyzeOptions): string {
  const langName = getLang() === 'en' ? 'English' : 'Indonesian'
  return [
    `You select compelling short-form video moments from a Qur'an or Islamic supplication recitation, writing titles, themes, and reasons in warm, clear ${langName}.`,
    'Strict rules:',
    '- NEVER write, quote, transliterate, or alter Arabic wording.',
    '- NEVER invent virtues, rewards, or unverified claims; base everything strictly on the provided translations.',
    '- No clickbait or sensationalism.',
    '- Prefer moments that start and end at complete, coherent thoughts or complete verses.',
    `- Target clip duration: between ${opts.minSec} and ${opts.maxSec} seconds.`,
    `- Theme focus: ${THEME_HINT[opts.theme]}.`,
    `Return ONLY a JSON object shaped like {"clips": [{"fromIdx": number, "toIdx": number, "title": string, "theme": string, "reason": string, "score": number}]} using the exact unit index "i" values provided. Return up to ${Math.min(6, opts.count + 2)} strongest clips from this window.`
  ].join('\n')
}

function startAnalyze(projectId: string, options: RepurposeAnalyzeOptions): Job {
  const project = getProject(projectId)
  if (!project.sourceAssetId || project.segments.length === 0) {
    throw new Error(t('Proyek harus memiliki rekaman dan segmen yang sudah disinkronkan terlebih dahulu.'))
  }
  const source = getAssetOrNull(project.sourceAssetId)
  const durationMs = source?.durationMs ?? Math.max(0, ...project.segments.map((s) => s.endMs))

  return startJob(projectId, 'repurpose', 'net', async (ctx) => {
    const latest = getProject(projectId)
    const sorted = sortedSegments(latest.segments)
    if (sorted.length === 0) throw new Error(t('Belum ada segmen pada proyek ini.'))

    if (options.mode === 'rule') {
      ctx.progress(0.4, t('Memilih momen berdasarkan batas ayat dan jeda alami…'))
      const candidates = pickRuleBasedClips(sorted, durationMs, options, latest.dua?.title)
      rememberResult(analyzeResults, ctx.jobId, { candidates, usedMode: 'rule' })
      return t('{n} momen klip ditemukan.', { n: candidates.length })
    }

    const ready = await aiReady()
    if (!ready.ready) throw new Error(ready.hint || t('AI belum siap.'))

    const translations = loadSegmentTranslations(latest, sorted)
    const units = buildSegmentUnits(sorted, translations, latest.dua?.title)
    const viaCli = getSettings().aiProvider === 'cli'
    const windowSize = viaCli ? 90 : 50
    const overlap = 5
    const windows = chunkUnitWindows(units, windowSize, overlap)
    const systemPrompt = buildSystemPrompt(options)

    const rawClips: RawAiClip[] = []
    for (let w = 0; w < windows.length; w++) {
      if (ctx.signal.aborted) throw new Error('canceled')
      const vars = { from: w + 1, total: windows.length }
      ctx.progress(
        0.05 + (w / Math.max(1, windows.length)) * 0.85,
        viaCli
          ? t('Menganalisis bagian {from} dari {total}… (AI CLI butuh sekitar satu menit per bagian)', vars)
          : t('Menganalisis bagian {from} dari {total}…', vars)
      )
      const payload = {
        reciter: latest.reciter || undefined,
        target_seconds: { min: options.minSec, max: options.maxSec },
        units: windows[w].map((u) => ({ i: u.i, ref: u.ref, sec: u.durSec, pauseAfterSec: Math.round((u.gapAfterMs / 1000) * 10) / 10, tr: u.text }))
      }
      const reply = await chat(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: JSON.stringify(payload) }
        ],
        { json: true, signal: ctx.signal, maxTokens: 2048 }
      )
      rawClips.push(...parseAiClipResponse(reply))
    }

    ctx.progress(0.95, t('Memvalidasi batas ayat…'))
    const candidates = sanitizeAndRankCandidates(rawClips, sorted, durationMs, options, latest.dua?.title)
    if (candidates.length === 0) {
      const fallback = pickRuleBasedClips(sorted, durationMs, options, latest.dua?.title)
      rememberResult(analyzeResults, ctx.jobId, {
        candidates: fallback,
        usedMode: 'rule',
        note: t('AI tidak menemukan klip yang pas dengan durasi target; menampilkan hasil otomatis berdasarkan batas ayat.')
      })
      return t('{n} momen klip ditemukan.', { n: fallback.length })
    }

    rememberResult(analyzeResults, ctx.jobId, { candidates, usedMode: 'ai' })
    return t('{n} momen klip ditemukan.', { n: candidates.length })
  })
}

function reframeProject(projectId: string, options: RepurposeReframeOptions): ProjectSummary {
  const src = getProject(projectId)
  const source = src.sourceAssetId ? getAssetOrNull(src.sourceAssetId) : null
  const durationMs = source?.durationMs ?? Math.max(0, ...src.segments.map((s) => s.endMs))
  const childId = randomUUID()
  const title = options.title?.trim() || `${src.title} (${options.targetAspect})`

  try {
    const cloned = cloneReferencedAssets(src, childId, { excludeSource: false })
    const remapped = remapProjectAssetIds(src, cloned.idMap)
    const child = adaptProjectForRepurpose(remapped, {
      id: childId,
      title,
      targetAspect: options.targetAspect,
      durationMs,
      range: null
    })
    projectDir(childId)
    insertChildProjectWithAssets(child, cloned.rows)
    return projectSummary(child)
  } catch (e) {
    rmSync(join(projectsRoot(), childId), { recursive: true, force: true })
    throw e
  }
}

function startCreateClips(projectId: string, options: RepurposeCreateOptions): Job {
  if (!options.clips || options.clips.length === 0) {
    throw new Error(t('Pilih minimal satu klip untuk dibuat.'))
  }
  const srcProject = getProject(projectId)
  if (!srcProject.sourceAssetId) throw new Error(t('Proyek belum memiliki sumber audio.'))
  const srcAsset = getAsset(srcProject.sourceAssetId)
  const srcAbs = assetAbsPath(projectId, srcAsset.path)
  if (!existsSync(srcAbs)) throw new Error(t('Berkas sumber rekaman sudah tidak ada di folder proyek.'))

  return startJob(projectId, 'repurpose', 'cpu', async (ctx) => {
    const latest = getProject(projectId)
    const total = options.clips.length
    const srcDurationMs = srcAsset.durationMs ?? Math.max(0, ...latest.segments.map((s) => s.endMs))
    const video = srcAsset.kind === 'video'
    const codecs = video
      ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k']
      : ['-vn', '-c:a', 'aac', '-b:a', '192k']

    const created: ProjectSummary[] = []
    for (let i = 0; i < total; i++) {
      if (ctx.signal.aborted) throw new Error('canceled')
      const clip = options.clips[i]
      const fromMs = Math.max(0, Math.round(clip.fromMs))
      const toMs = Math.min(srcDurationMs, Math.round(clip.toMs))
      if (toMs - fromMs < 500) continue

      const childId = randomUUID()
      const span = options.queueRender ? 0.9 : 1
      const baseProgress = (i / total) * span
      ctx.progress(baseProgress, t('Membuat klip {index} dari {total}: {title}', { index: i + 1, total, title: clip.title }))

      try {
        const rel = `audio/${randomUUID()}.${video ? 'mp4' : 'm4a'}`
        const dest = assetAbsPath(childId, rel)
        mkdirSync(join(projectDir(childId), 'audio'), { recursive: true })
        await ffmpeg(['-ss', String(fromMs / 1000), '-to', String(toMs / 1000), '-i', srcAbs, ...codecs, '-movflags', '+faststart', dest], {
          signal: ctx.signal,
          durationMs: toMs - fromMs,
          onProgress: (f) => ctx.progress(baseProgress + ((f * 0.9) / total) * span)
        })
        const pr = await probe(dest)
        const trimmedAssetId = randomUUID()
        const cloned = cloneReferencedAssets(latest, childId, { excludeSource: true })
        const remapped = remapProjectAssetIds(latest, cloned.idMap)
        const targetAspect: Aspect = clip.targetAspect ?? options.targetAspect
        const child = adaptProjectForRepurpose(remapped, {
          id: childId,
          title: clip.title.trim() || `${latest.title} (${i + 1})`,
          targetAspect,
          durationMs: srcDurationMs,
          range: { fromMs, toMs },
          sourceAssetId: trimmedAssetId,
          segments: clip.segments,
          reason: clip.reason
        })

        const now = Date.now()
        const trimmedRow: PreparedAssetCopy['rows'][number] = {
          id: trimmedAssetId,
          kind: srcAsset.kind,
          path: rel,
          name: `${srcAsset.name} (${child.title})`,
          durationMs: pr.durationMs,
          width: pr.width,
          height: pr.height,
          source: 'trim',
          metaJson: JSON.stringify({ from: srcAsset.id, inMs: fromMs, outMs: toMs }),
          createdAt: now
        }
        insertChildProjectWithAssets(child, [trimmedRow, ...cloned.rows])
        created.push(projectSummary(child))
      } catch (e) {
        rmSync(join(projectsRoot(), childId), { recursive: true, force: true })
        throw e
      }
    }

    let queuedJobs: Job[] = []
    let skippedRenders: RepurposeCreateResult['skippedRenders'] = []
    if (options.queueRender && created.length > 0) {
      ctx.progress(0.95, t('Memasukkan proyek ke antrean render…'))
      const res = await batchStart(
        created.map((p) => p.id),
        {
          height: 1080,
          fps: 30,
          mode: 'auto',
          after: 'none',
          folder: ensureFolder(getSettings().exportFolder),
          srt: false,
          vtt: false,
          chapters: false
        }
      )
      queuedJobs = res.queued
      skippedRenders = res.skipped
    }

    rememberResult(createResults, ctx.jobId, { projects: created, queuedJobs, skippedRenders })
    if (options.queueRender && queuedJobs.length > 0) {
      return t('{n} proyek Shorts dibuat dan {q} masuk antrean render.', { n: created.length, q: queuedJobs.length })
    }
    return t('{n} proyek Shorts berhasil dibuat.', { n: created.length })
  })
}

export function registerRepurposeIpc(): void {
  handle('repurpose', 'analyze', (projectId, options) => startAnalyze(projectId, options))
  handle('repurpose', 'analyzeResult', (jobId) => analyzeResults.get(jobId) ?? null)
  handle('repurpose', 'reframe', (projectId, options) => reframeProject(projectId, options))
  handle('repurpose', 'createClips', (projectId, options) => startCreateClips(projectId, options))
  handle('repurpose', 'createResult', (jobId) => createResults.get(jobId) ?? null)
}
