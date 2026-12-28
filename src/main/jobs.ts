import { t } from '@shared/i18n'
import type { Job, JobKind } from '@shared/types'
import { emit } from './events'
import { getJob, insertJob, updateJob } from './repo'

/** net: downloads and API calls; cpu: ffmpeg / Remotion (each uses most cores); align: the shared cloud GPU, one at a time. */
export type QueueName = 'net' | 'cpu' | 'align'

export interface TaskCtx {
  jobId: string
  signal: AbortSignal
  /** True when this run continues a paused job: the task must pick up what the earlier run left, not start over. */
  resumed: boolean
  progress(p: number, message?: string): void
}

/** A task may return a message kept on the finished job (e.g. the output path). */
export type Task = (ctx: TaskCtx) => Promise<string | void>

interface Entry {
  ctrl: AbortController
  /** Set by `pauseJob`: the abort that follows ends the run as paused instead of canceled. */
  pausing: boolean
  paused: boolean
  run(resumed: boolean): void
}

const LIMITS: Record<QueueName, number> = { net: 3, cpu: 1, align: 1 }
const running: Record<QueueName, number> = { net: 0, cpu: 0, align: 0 }
const waiting: Record<QueueName, (() => void)[]> = { net: [], cpu: [], align: [] }
const entries = new Map<string, Entry>()

function acquire(q: QueueName): Promise<void> {
  if (running[q] < LIMITS[q]) {
    running[q]++
    return Promise.resolve()
  }
  return new Promise((resolve) =>
    waiting[q].push(() => {
      running[q]++
      resolve()
    })
  )
}

function release(q: QueueName): void {
  running[q]--
  waiting[q].shift()?.()
}

/**
 * Creates the job row, returns it at once, and runs `task` when the queue has room. Errors become the job's error.
 * A `pausable` task must be safe to run again with `ctx.resumed`: pausing aborts it like a cancel, and resuming starts
 * it once more, so only work it keeps on disk between runs is saved.
 */
export function startJob(projectId: string | null, kind: JobKind, queue: QueueName, task: Task, opts: { pausable?: boolean } = {}): Job {
  const job = insertJob(projectId, kind, !!opts.pausable)
  let lastEmit = 0
  const progress = (p: number, message?: string): void => {
    const j = updateJob(job.id, { progress: Math.min(0.99, Math.max(0, p)), ...(message !== undefined ? { message } : {}) })
    const now = Date.now()
    if (now - lastEmit > 200) {
      lastEmit = now
      emit.job(j)
    }
  }
  const entry: Entry = {
    ctrl: new AbortController(),
    pausing: false,
    paused: false,
    run: (resumed) =>
      void (async () => {
        await acquire(queue)
        const { signal } = entry.ctrl
        try {
          if (signal.aborted) throw new Error('canceled')
          emit.job(updateJob(job.id, { status: 'running', ...(resumed ? {} : { progress: 0.01 }) }))
          const message = await task({ jobId: job.id, signal, resumed, progress })
          entries.delete(job.id)
          emit.job(updateJob(job.id, { status: 'done', progress: 1, message: message ?? null }))
        } catch (e) {
          if (entry.pausing) {
            // A fresh controller for the next run; the aborted one stays aborted.
            entry.pausing = false
            entry.paused = true
            entry.ctrl = new AbortController()
            emit.job(updateJob(job.id, { status: 'paused', message: t('Dijeda. Potongan yang sudah jadi tetap tersimpan; potongan yang sedang dirender diulang saat dilanjutkan.') }))
          } else {
            entries.delete(job.id)
            const canceled = signal.aborted
            emit.job(updateJob(job.id, { status: canceled ? 'canceled' : 'failed', error: canceled ? null : ((e as Error)?.message ?? String(e)) }))
            if (!canceled) console.error(`[job ${kind}]`, e)
          }
        } finally {
          release(queue)
        }
      })()
  }
  entries.set(job.id, entry)
  emit.job(job)
  entry.run(false)
  return job
}

/**
 * Jobs running, waiting for a slot, or paused. Cleaning the cache or deleting assets waits for zero: a paused export's
 * pieces are in the cache it would clear.
 */
export function activeJobs(): number {
  return entries.size
}

/** Jobs that are doing or about to do work; paused ones are not. */
export function busyJobs(): number {
  let n = 0
  for (const e of entries.values()) if (!e.paused) n++
  return n
}

export function cancelJob(id: string): void {
  const entry = entries.get(id)
  if (!entry) return
  if (entry.paused) {
    entries.delete(id)
    emit.job(updateJob(id, { status: 'canceled', error: null }))
    return
  }
  entry.pausing = false
  entry.ctrl.abort()
}

/** Only a pausable job that is running can be paused; a queued one can simply be canceled. */
export function pauseJob(id: string): void {
  const entry = entries.get(id)
  if (!entry || entry.paused || entry.ctrl.signal.aborted) return
  const job = getJob(id)
  if (!job.pausable || job.status !== 'running') return
  entry.pausing = true
  entry.ctrl.abort()
}

/** Puts a paused job back in its queue; it waits there like a new one if another job holds the slot. */
export function resumeJob(id: string): void {
  const entry = entries.get(id)
  if (!entry?.paused) return
  entry.paused = false
  emit.job(updateJob(id, { status: 'queued', message: t('Menunggu giliran untuk melanjutkan…') }))
  entry.run(true)
}
