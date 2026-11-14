import type { ImportError, ImportResult } from './types'

/** Keep cancellation quiet and surface partial failures and unexpected rejections. */
export async function reportImportErrors(
  run: () => Promise<ImportResult>,
  report: (errors: ImportError[]) => void
): Promise<void> {
  let errors: ImportError[]
  try {
    errors = (await run()).errors
  } catch (error) {
    errors = [{ file: 'Import', reason: error instanceof Error ? error.message : String(error) }]
  }
  if (errors.length > 0) report(errors)
}
