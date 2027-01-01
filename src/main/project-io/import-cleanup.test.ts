import { execFile } from 'child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImportActivity } from '../../shared/types'
import { importPaths } from './import'
import { LibraryStore } from './library'
import { probeMedia } from './probe'

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => tmpdir() } }))
vi.mock('./probe', () => ({ probeMedia: vi.fn() }))
vi.mock('child_process', () => ({ execFile: vi.fn() }))

type ExecCallback = (error: Error | null, stdout: string, stderr: string) => void

let dir: string
let store: LibraryStore
let source: string

/** Stand in for ffmpeg: write `content` to the output path, then succeed or fail. */
function fakeRemux(content: string, error: Error | null): void {
  vi.mocked(execFile).mockImplementation(((
    _file: string,
    args: string[],
    _options: unknown,
    callback: ExecCallback
  ) => {
    writeFileSync(args[args.length - 1], content)
    callback(error, '', '')
  }) as never)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'magnetic-import-'))
  store = LibraryStore.open(join(dir, 'Test.mglib'))
  source = join(dir, 'C0025.MP4')
  writeFileSync(source, 'original camera bytes')
  vi.mocked(probeMedia).mockReset().mockResolvedValue({ durationFlicks: 705_600_000 })
})

afterEach(() => {
  store.saveNow()
  rmSync(dir, { recursive: true, force: true })
})

describe('importPaths', () => {
  it('links the original when the remux fails partway, instead of copying every byte', async () => {
    fakeRemux('half a file', new Error('No space left on device'))
    const result = await importPaths(store, [source])
    expect(result.errors).toEqual([])
    expect(result.importedIds).toHaveLength(1)
    expect(statSync(join(store.mediaDir(), 'C0025.MP4')).ino).toBe(statSync(source).ino)
  })

  it('leaves nothing behind in the library when an import fails', async () => {
    fakeRemux('whole file', null)
    vi.spyOn(store, 'addAsset').mockImplementation(() => {
      throw new Error('boom')
    })
    const result = await importPaths(store, [source])
    expect(result.errors).toEqual([{ file: 'C0025.MP4', reason: 'boom' }])
    expect(readdirSync(store.mediaDir())).toEqual([])
    expect(existsSync(source)).toBe(true)
  })

  it('announces each file before working on it', async () => {
    fakeRemux('whole file', null)
    const seen: ImportActivity[] = []
    vi.mocked(probeMedia).mockImplementation(async () => {
      expect(seen.length).toBeGreaterThan(0)
      throw new Error('not a media file')
    })
    await importPaths(store, [source, source], (activity) => seen.push(activity))
    expect(seen).toEqual([
      { file: 'C0025.MP4', position: 1, total: 2 },
      { file: 'C0025.MP4', position: 2, total: 2 }
    ])
  })
})
