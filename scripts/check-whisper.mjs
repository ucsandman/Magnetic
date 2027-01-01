/**
 * electron-builder's beforePack hook. Stops an installer from being made with
 * the prebuilt whisper.cpp, which doesn't start on a Windows without Microsoft's
 * Visual C++ runtime. Versions up to 0.2.1 shipped that way.
 */
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources', 'bin')

export default function checkWhisper(context) {
  if (context.electronPlatformName !== 'win32') return
  const built = existsSync(join(BIN_DIR, 'whisper-cli.exe'))
  const prebuilt = existsSync(join(BIN_DIR, 'whisper.dll'))
  if (!built || prebuilt) {
    throw new Error(
      'Run `npm run build-whisper` before packaging (see "Build & test" in README.md).'
    )
  }
}
