import type { PaperboardApi } from '@shared/types'
import { beginSave, endSave, showToast } from '../store/ui'

export const api: PaperboardApi = window.api

/** Turns "Error invoking remote method 'x': Error: message" into "message". */
export function errorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err)
  const m = /Error invoking remote method '[^']+': (?:\w*Error: )?(.*)$/s.exec(raw)
  return (m ? m[1] : raw).trim() || 'Something went wrong'
}

/**
 * Runs an IPC call. Shows an error toast on failure and returns undefined.
 * Writes (`save: true`) also drive the "Saved" indicator in the status bar.
 */
export async function call<T>(fn: () => Promise<T>, opts: { save?: boolean } = {}): Promise<T | undefined> {
  if (opts.save) beginSave()
  try {
    return await fn()
  } catch (err) {
    showToast(errorMessage(err), { kind: 'error', ms: 6000 })
    return undefined
  } finally {
    if (opts.save) endSave()
  }
}
