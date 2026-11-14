import { describe, expect, it, vi } from 'vitest'
import { reportImportErrors } from './import-feedback'

describe('shared import feedback', () => {
  it('keeps cancellation and success quiet', async () => {
    const report = vi.fn()
    await reportImportErrors(async () => ({ importedIds: [], errors: [] }), report)
    await reportImportErrors(async () => ({ importedIds: ['ok'], errors: [] }), report)
    expect(report).not.toHaveBeenCalled()
  })

  it('reports mixed results without discarding or retrying successful imports', async () => {
    const errors = [{ file: 'bad.mp4', reason: 'probe failed' }]
    const run = vi.fn(async () => ({ importedIds: ['ok'], errors }))
    const report = vi.fn()
    await reportImportErrors(run, report)
    expect(run).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledExactlyOnceWith(errors)
  })

  it.each([new Error('IPC unavailable'), 'unexpected failure'])(
    'reports a rejection: %s',
    async (error) => {
      const report = vi.fn()
      await reportImportErrors(async () => {
        throw error
      }, report)
      expect(report).toHaveBeenCalledExactlyOnceWith([
        { file: 'Import', reason: error instanceof Error ? error.message : error }
      ])
    }
  )
})
