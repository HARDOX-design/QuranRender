import { readFile, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { t } from '@shared/i18n'
import type { Project, Verse } from '@shared/types'
import { alignWhisperToVerses, detectSurahFromWords, extractTimedTokens, type WhisperTranscript } from '@shared/whisperAlign'
import { ffmpeg, probe } from './media'
import { tmpDir } from './paths'
import { getVerses, surahList } from './quran'
import { getAiKey, getSettings, getWhisperKey, isLocalEndpoint } from './settings'

const MAX_CHUNK_BYTES = 22 * 1024 * 1024
const CHUNK_SECONDS = 15 * 60

async function transcribeChunk(
  filePath: string,
  baseUrl: string,
  model: string,
  apiKey: string | null,
  signal: AbortSignal
): Promise<WhisperTranscript> {
  const bytes = await readFile(filePath)
  const form = new FormData()
  form.append('file', new Blob([bytes], { type: 'audio/mpeg' }), basename(filePath))
  form.append('model', model)
  form.append('language', 'ar')
  form.append('response_format', 'verbose_json')
  form.append('timestamp_granularities[]', 'word')
  form.append('timestamp_granularities[]', 'segment')

  const headers: Record<string, string> = {}
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`
  let res: Response
  try {
    res = await fetch(`${baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers,
      body: form,
      signal: AbortSignal.any([signal, AbortSignal.timeout(5 * 60_000)])
    })
  } catch (e) {
    if (signal.aborted) throw e
    throw new Error(t('Tidak dapat terhubung ke layanan Whisper API ({url}). Periksa koneksi dan alamat server.', { url: baseUrl }))
  }
  const body = await res.text().catch(() => '')
  if (!res.ok) {
    throw new Error(t('Whisper API menolak permintaan (HTTP {status}). {detail}', { status: res.status, detail: body.slice(0, 200) }).trim())
  }
  try {
    return JSON.parse(body) as WhisperTranscript
  } catch {
    throw new Error(t('Balasan Whisper API tidak dapat dibaca sebagai JSON.'))
  }
}

/**
 * Transcribes `sourcePath` via an OpenAI-compatible Whisper endpoint (Groq, OpenAI, etc.) and aligns the returned
 * word/segment timestamps locally against canonical Quran verses from `quran.db`.
 */
export async function alignWithWhisper(
  project: Project,
  sourcePath: string,
  jobId: string,
  signal: AbortSignal,
  onProgress: (p: number, message: string) => void
): Promise<ReturnType<typeof alignWhisperToVerses>> {
  const settings = getSettings()
  const baseUrl = (settings.whisperBaseUrl?.trim() || settings.aiBaseUrl).replace(/\/+$/, '')
  const model = settings.whisperModel?.trim() || 'whisper-large-v3-turbo'
  const apiKey = getWhisperKey() || getAiKey()
  if (!apiKey && !isLocalEndpoint(baseUrl)) {
    throw new Error(t('Kunci API Whisper belum diatur. Buka Pengaturan > Penyelaras AI untuk menambahkannya.'))
  }

  onProgress(0.05, t('Menyiapkan audio untuk Whisper…'))
  const mp3 = join(tmpDir(), `${jobId}.mp3`)
  const createdFiles: string[] = [mp3]
  try {
    await ffmpeg(['-nostdin', '-v', 'error', '-i', sourcePath, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '64k', mp3], { signal })
    const info = await stat(mp3)
    const meta = await probe(mp3)
    const durationSec = meta.durationMs ? meta.durationMs / 1000 : 0

    const merged: WhisperTranscript = { words: [], segments: [] }
    if (info.size <= MAX_CHUNK_BYTES || durationSec <= CHUNK_SECONDS) {
      onProgress(0.25, t('Mentranskripsi audio lewat Whisper ({model})…', { model }))
      const tr = await transcribeChunk(mp3, baseUrl, model, apiKey, signal)
      merged.words = tr.words ?? []
      merged.segments = tr.segments ?? []
    } else {
      const count = Math.ceil(durationSec / CHUNK_SECONDS)
      for (let i = 0; i < count; i++) {
        const offsetSec = i * CHUNK_SECONDS
        const part = join(tmpDir(), `${jobId}-part-${i + 1}.mp3`)
        createdFiles.push(part)
        await ffmpeg(['-nostdin', '-v', 'error', '-ss', String(offsetSec), '-t', String(CHUNK_SECONDS), '-i', mp3, '-c', 'copy', part], { signal })
        onProgress(0.15 + (0.65 * i) / count, t('Mentranskripsi bagian {i} dari {n}…', { i: i + 1, n: count }))
        const tr = await transcribeChunk(part, baseUrl, model, apiKey, signal)
        for (const w of tr.words ?? []) merged.words!.push({ ...w, start: w.start + offsetSec, end: w.end + offsetSec })
        for (const s of tr.segments ?? []) merged.segments!.push({ ...s, start: s.start + offsetSec, end: s.end + offsetSec })
      }
    }

    onProgress(0.86, t('Mencocokkan transkrip ke ayat…'))
    let targetSurah = project.surah
    let warnings: string[] = []
    if (!targetSurah) {
      const tokens = extractTimedTokens(merged)
      const openings: { surah: number; words: string[] }[] = []
      for (const s of surahList()) {
        const vs = await getVerses(s.id, 1, Math.min(3, s.ayahCount), 'kemenag')
        openings.push({ surah: s.id, words: vs.flatMap((v) => v.words).slice(0, 14) })
      }
      targetSurah = detectSurahFromWords(tokens, openings)
      if (!targetSurah) {
        throw new Error(t('Surah belum terdeteksi otomatis oleh Whisper. Pilih surah pada informasi proyek lalu coba lagi.'))
      }
      warnings.push(t('Surah terdeteksi otomatis: {name}.', { name: surahList()[targetSurah - 1]?.nameLatin ?? String(targetSurah) }))
    }

    const sInfo = surahList().find((s) => s.id === targetSurah)
    if (!sInfo) throw new Error(t('Surah {id} tidak ditemukan.', { id: targetSurah }))
    const from = project.surah === targetSurah && project.ayahFrom ? Math.max(1, project.ayahFrom) : 1
    const to = project.surah === targetSurah && project.ayahTo ? Math.min(sInfo.ayahCount, project.ayahTo) : sInfo.ayahCount
    const verses: Verse[] = await getVerses(targetSurah, from, to, 'kemenag')
    return alignWhisperToVerses(merged, verses, { warnings })
  } finally {
    await Promise.all(createdFiles.map((f) => rm(f, { force: true })))
  }
}
