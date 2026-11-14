import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

test('menu and toolbar report failures while cancellation stays quiet', async () => {
  const root = mkdtempSync(join(tmpdir(), 'magnetic-import-feedback-'))
  const app = await electron.launch({
    args: [join(__dirname, '..', 'out', 'main', 'index.js')],
    env: { ...process.env, MAGNETIC_TEST: '1', MAGNETIC_LIBRARY_PATH: join(root, 'Test.mglib') }
  })
  try {
    const page = await app.firstWindow()
    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
      dialog.showErrorBox = () => {
        throw new Error('Cancellation must not show an error')
      }
    })
    await page.getByTestId('browser-import').click()
    await expect(page.getByTestId('import-errors')).toHaveCount(0)
    await app.evaluate(({ Menu }) => {
      const item = Menu.getApplicationMenu()!
        .items.flatMap((entry) => entry.submenu?.items ?? [])
        .find((entry) => entry.label.startsWith('Import Media'))!
      item.click()
    })
    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => {
        throw new Error('Test dialog failure')
      }
    })
    await page.getByTestId('browser-import').click()
    await expect(page.getByTestId('import-errors')).toContainText('Test dialog failure')
    await page.getByRole('button', { name: 'Dismiss', exact: true }).click()
    await expect(page.getByTestId('import-errors')).toHaveCount(0)
    const error = await app.evaluate(async ({ dialog, Menu }) => {
      const result = new Promise<string>((resolve) => {
        dialog.showErrorBox = (_title, content) => resolve(content)
      })
      const item = Menu.getApplicationMenu()!
        .items.flatMap((entry) => entry.submenu?.items ?? [])
        .find((entry) => entry.label.startsWith('Import Media'))!
      item.click()
      return result
    })
    expect(error).toContain('Test dialog failure')
  } finally {
    await app.close()
  }
})
