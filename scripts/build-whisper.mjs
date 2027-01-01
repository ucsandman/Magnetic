/**
 * build-whisper.mjs — compile the whisper-cli.exe that goes into the installer.
 *
 * The prebuilt whisper.cpp that fetch-binaries downloads needs Microsoft's
 * Visual C++ runtime, which a clean Windows does not have: the program fails to
 * start and transcription never works. This builds the same release from source
 * with MinGW-w64 GCC as one static program that needs only Windows itself, and
 * puts it in resources/bin/ in place of the prebuilt files.
 *
 * Needs git, cmake, ninja and MinGW-w64 GCC in PATH. GitHub's Windows machines
 * have all four. Development works with the prebuilt files too; packaging does
 * not (scripts/check-whisper.mjs).
 */
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BIN_DIR = join(ROOT, 'resources', 'bin')
const SOURCE_DIR = join(BIN_DIR, '.cache', 'whisper-source')
const BUILD_DIR = join(SOURCE_DIR, 'build')

const WHISPER = {
  name: 'whisper.cpp v1.8.6',
  repository: 'https://github.com/ggml-org/whisper.cpp',
  commit: '23ee03506a91ac3d3f0071b40e66a430eebdfa1d'
}

const CMAKE_OPTIONS = [
  '-DCMAKE_BUILD_TYPE=Release',
  '-DCMAKE_C_COMPILER=gcc',
  '-DCMAKE_CXX_COMPILER=g++',
  '-DCMAKE_EXE_LINKER_FLAGS=-static',
  '-DBUILD_SHARED_LIBS=OFF',
  '-DWHISPER_BUILD_TESTS=OFF',
  // Off: use the same instructions (AVX2) on every machine, not the builder's own.
  '-DGGML_NATIVE=OFF',
  // Off: ggml has its own threads (see WAIT_FIX), and OpenMP would bring in another library.
  '-DGGML_OPENMP=OFF'
]

/**
 * ggml's own threads wait for each other without ever giving up the processor.
 * With more threads than free cores, such as two transcriptions at once, a clip
 * that takes seconds then takes minutes. This lets another thread run after a
 * short wait, which brings the speed back to that of the prebuilt program.
 */
const WAIT_FIX = {
  file: join('ggml', 'src', 'ggml-cpu', 'ggml-cpu.c'),
  before: `static inline void ggml_thread_cpu_relax(void) {
    _mm_pause();
}`,
  after: `static inline void ggml_thread_cpu_relax(void) {
    static _Thread_local unsigned spins = 0;
    if (++spins % 1024 == 0) { SwitchToThread(); } else { _mm_pause(); }
}`
}

/** Libraries that are part of every Windows 10 and 11. */
const WINDOWS_LIBRARY = /^(kernel32|advapi32|ucrtbase|api-ms-win-crt-[a-z0-9-]+)\.dll$/i

function run(command, args, options = {}) {
  return execFileSync(command, args, { stdio: 'inherit', ...options })
}

function read(command, args) {
  return execFileSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

try {
  console.log(`[1/3] Get the source of ${WHISPER.name}`)
  rmSync(SOURCE_DIR, { recursive: true, force: true })
  mkdirSync(SOURCE_DIR, { recursive: true })
  run('git', ['init', '--quiet', SOURCE_DIR])
  run('git', ['-C', SOURCE_DIR, 'config', 'core.autocrlf', 'false'])
  run('git', ['-C', SOURCE_DIR, 'fetch', '--quiet', '--depth', '1', WHISPER.repository, WHISPER.commit]) // prettier-ignore
  run('git', ['-C', SOURCE_DIR, 'checkout', '--quiet', '--detach', WHISPER.commit])
  const fixedFile = join(SOURCE_DIR, WAIT_FIX.file)
  const original = readFileSync(fixedFile, 'utf8')
  if (original.split(WAIT_FIX.before).length !== 2) {
    throw new Error(`${WAIT_FIX.file} has changed, so WAIT_FIX no longer fits`)
  }
  writeFileSync(fixedFile, original.replace(WAIT_FIX.before, WAIT_FIX.after))

  console.log(`[2/3] Compile it with ${read('gcc', ['--version']).split(/\r?\n/)[0]}`)
  run('cmake', ['-S', SOURCE_DIR, '-B', BUILD_DIR, '-G', 'Ninja', ...CMAKE_OPTIONS])
  run('cmake', ['--build', BUILD_DIR, '--target', 'whisper-cli'])

  const built = join(BUILD_DIR, 'bin', 'whisper-cli.exe')
  const libraries = [...read('objdump', ['-p', built]).matchAll(/DLL Name: (\S+)/g)].map(
    (match) => match[1]
  )
  const foreign = libraries.filter((library) => !WINDOWS_LIBRARY.test(library))
  if (libraries.length === 0) throw new Error('could not read which libraries the program needs')
  if (foreign.length > 0) {
    throw new Error(`the program needs files that Windows may not have: ${foreign.join(', ')}`)
  }

  console.log('[3/3] Put it in resources/bin')
  for (const file of readdirSync(BIN_DIR)) {
    if (/\.(exe|dll)$/i.test(file) && !/^(ffmpeg|ffprobe)\.exe$/i.test(file)) {
      rmSync(join(BIN_DIR, file))
    }
  }
  const target = join(BIN_DIR, 'whisper-cli.exe')
  copyFileSync(built, target)
  run(target, ['--help'], { stdio: 'ignore' })
  rmSync(SOURCE_DIR, { recursive: true, force: true })
  console.log(`Built whisper-cli.exe (${(statSync(target).size / 1024 / 1024).toFixed(1)} MB)`)
} catch (error) {
  console.error('build-whisper FAILED:', error.message ?? error)
  process.exit(1)
}
