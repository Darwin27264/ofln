#!/usr/bin/env node
/**
 * Verify 16KB ELF PT_LOAD alignment and PT_GNU_RELRO page safety for 64-bit
 * Android shared libraries (arm64-v8a / x86_64) in llama.rn prebuilts and APKs.
 *
 * Also asserts FOSS APKs contain zero proprietary ML Kit native blobs.
 *
 * Usage:
 *   node scripts/verify-16kb-alignment.js [optional-apk-paths...]
 */

const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PAGE_16K = 0x4000; // 16384 bytes
const ROOT = path.resolve(__dirname, '..');

function findReadelf() {
  const exe = process.platform === 'win32' ? 'llvm-readelf.exe' : 'llvm-readelf';
  const candidates = [];

  const envNdks = [
    process.env.ANDROID_NDK_HOME,
    process.env.ANDROID_NDK_ROOT,
  ].filter(Boolean);

  const sdkRoots = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
  ].filter(Boolean);

  const localPropsPath = path.join(ROOT, 'android', 'local.properties');
  if (fs.existsSync(localPropsPath)) {
    const content = fs.readFileSync(localPropsPath, 'utf8');
    const m = content.match(/^sdk\.dir\s*=\s*(.+)$/m);
    if (m) {
      const sdkDir = m[1].trim().replace(/\\:/g, ':').replace(/\\\\/g, '\\');
      sdkRoots.push(sdkDir);
    }
  }

  for (const sdk of sdkRoots) {
    const ndkParent = path.join(sdk, 'ndk');
    if (fs.existsSync(ndkParent)) {
      const versions = fs.readdirSync(ndkParent).sort().reverse();
      for (const v of versions) {
        envNdks.push(path.join(ndkParent, v));
      }
    }
  }

  const hostTag =
    process.platform === 'win32'
      ? 'windows-x86_64'
      : process.platform === 'darwin'
        ? 'darwin-x86_64'
        : 'linux-x86_64';

  for (const ndk of envNdks) {
    candidates.push(
      path.join(ndk, 'toolchains', 'llvm', 'prebuilt', hostTag, 'bin', exe),
    );
    if (process.platform === 'darwin') {
      candidates.push(
        path.join(ndk, 'toolchains', 'llvm', 'prebuilt', 'darwin-arm64', 'bin', exe),
      );
    }
  }

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }

  try {
    const cmd = process.platform === 'win32' ? 'where llvm-readelf' : 'which llvm-readelf || which readelf';
    const out = execSync(cmd, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim().split(/\r?\n/)[0];
    if (out) return out.trim();
  } catch {
    /* ignore */
  }

  return null;
}

function walkSoFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSoFiles(full));
    } else if (entry.name.endsWith('.so')) {
      results.push(full);
    }
  }
  return results;
}

function is64BitTarget(filePath) {
  const norm = filePath.replace(/\\/g, '/');
  return norm.includes('arm64-v8a') || norm.includes('x86_64');
}

function ceil16k(addr) {
  return Math.ceil(addr / PAGE_16K) * PAGE_16K;
}

function floor16k(addr) {
  return Math.floor(addr / PAGE_16K) * PAGE_16K;
}

function parseProgramHeaders(readelfBin, soPath) {
  const out = execFileSync(readelfBin, ['-lW', soPath], {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });

  const loads = [];
  const relros = [];

  for (const rawLine of out.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/^LOAD\s+/.test(line)) {
      const cols = line.split(/\s+/);
      const offset = parseInt(cols[1], 16);
      const vaddr = parseInt(cols[2], 16);
      const memsz = parseInt(cols[5], 16);
      const align = parseInt(cols[cols.length - 1], 16);
      loads.push({ offset, vaddr, memsz, end: vaddr + memsz, align, alignRaw: cols[cols.length - 1] });
    } else if (/^GNU_RELRO\s+/.test(line)) {
      const cols = line.split(/\s+/);
      const offset = parseInt(cols[1], 16);
      const vaddr = parseInt(cols[2], 16);
      const filesz = parseInt(cols[4], 16);
      const memsz = parseInt(cols[5], 16);
      relros.push({ offset, vaddr, filesz, memsz, end: vaddr + memsz, fileEnd: vaddr + filesz });
    }
  }

  return { loads, relros };
}

function verifySoFile(readelfBin, soPath, label) {
  const { loads, relros } = parseProgramHeaders(readelfBin, soPath);
  const errors = [];

  if (loads.length === 0) {
    errors.push(`${label}: no PT_LOAD segments found`);
    return errors;
  }

  for (const load of loads) {
    if (!Number.isFinite(load.align) || load.align < PAGE_16K) {
      errors.push(`${label}: PT_LOAD align=${load.alignRaw} (< 0x4000)`);
    }
  }

  for (const relro of relros) {
    // Linkers (LLD) align PT_GNU_RELRO's MemSiz up to the 4KB common-page boundary while
    // FileSiz covers the actual initialized bytes inside the enclosing PT_LOAD.
    const enclosing = loads.find((l) => {
      const paddedLoadEnd = Math.ceil(l.end / 0x1000) * 0x1000;
      return relro.vaddr >= l.vaddr && relro.fileEnd <= l.end && relro.end <= paddedLoadEnd;
    });
    if (!enclosing) {
      errors.push(`${label}: PT_GNU_RELRO [0x${relro.vaddr.toString(16)}..0x${relro.end.toString(16)}] outside PT_LOAD`);
      continue;
    }
    const relroPageEnd = ceil16k(relro.end);
    const nextLoad = loads.find((l) => l.vaddr > enclosing.vaddr);
    if (nextLoad && relroPageEnd > floor16k(nextLoad.vaddr)) {
      errors.push(
        `${label}: PT_GNU_RELRO end 0x${relro.end.toString(16)} (16K page 0x${relroPageEnd.toString(16)}) overlaps next PT_LOAD at 0x${nextLoad.vaddr.toString(16)}`,
      );
    }
  }

  return errors;
}

function extractApkLibs(apkPath, destDir) {
  if (process.platform === 'win32') {
    execFileSync('tar', ['-xf', apkPath, '-C', destDir, 'lib/'], { stdio: 'pipe' });
  } else {
    execFileSync('unzip', ['-q', apkPath, 'lib/*', '-d', destDir], { stdio: 'pipe' });
  }
}

function auditDirectory(readelfBin, label, dirPath, options = {}) {
  const allSos = walkSoFiles(dirPath);
  const sos64 = allSos.filter(is64BitTarget);
  const failures = [];
  const mlkitBlobs = [];

  for (const so of sos64) {
    const rel = path.relative(dirPath, so).replace(/\\/g, '/');
    if (/libmlkit/i.test(path.basename(so))) {
      mlkitBlobs.push(rel);
    }
    failures.push(...verifySoFile(readelfBin, so, rel));
  }

  if (options.forbidMlkit && mlkitBlobs.length > 0) {
    failures.push(`FOSS flavor leaked ML Kit libraries: ${mlkitBlobs.join(', ')}`);
  }

  console.log(
    `[verify-16kb] ${label}: checked ${sos64.length} 64-bit .so files -> ${
      failures.length === 0 ? 'PASS (16KB PT_LOAD & PT_GNU_RELRO OK)' : `FAIL (${failures.length} issue(s))`
    }`,
  );
  if (mlkitBlobs.length > 0 && !options.forbidMlkit) {
    console.log(`[verify-16kb]   ML Kit native libs verified in play flavor: ${mlkitBlobs.join(', ')}`);
  }
  for (const err of failures) {
    console.error(`[verify-16kb]   ERROR: ${err}`);
  }
  return failures.length === 0 && sos64.length > 0;
}

function main() {
  const readelfBin = findReadelf();
  if (!readelfBin) {
    console.error('[verify-16kb] ERROR: Could not locate llvm-readelf / readelf. Set ANDROID_NDK_HOME or install NDK.');
    process.exit(1);
  }
  console.log(`[verify-16kb] Using ELF inspector: ${readelfBin}`);

  let allOk = true;
  let checkedAny = false;

  // 1. Always verify llama.rn prebuilt jniLibs if installed
  const llamaJniLibs = path.join(ROOT, 'node_modules', 'llama.rn', 'android', 'src', 'main', 'jniLibs');
  if (fs.existsSync(llamaJniLibs)) {
    checkedAny = true;
    const ok = auditDirectory(readelfBin, 'llama.rn prebuilt jniLibs', llamaJniLibs);
    if (!ok) allOk = false;
  } else {
    console.warn('[verify-16kb] WARN: node_modules/llama.rn/android/src/main/jniLibs not found.');
  }

  // 1b. Verify compiled :llama.rn JNI outputs if built
  const llamaMergedLibs = path.join(
    ROOT,
    'node_modules',
    'llama.rn',
    'android',
    'build',
    'intermediates',
    'merged_native_libs',
    'release',
  );
  if (fs.existsSync(llamaMergedLibs)) {
    checkedAny = true;
    const ok = auditDirectory(readelfBin, 'llama.rn compiled JNI merged_native_libs', llamaMergedLibs);
    if (!ok) allOk = false;
  }

  // 2. Verify CLI-specified APKs/directories or default foss/play APKs if built
  const cliArgs = process.argv.slice(2);
  const apkTargets =
    cliArgs.length > 0
      ? cliArgs.map((p) => path.resolve(ROOT, p))
      : [
          path.join(ROOT, 'android/app/build/outputs/apk/foss/release/ofln-foss-release.apk'),
          path.join(ROOT, 'android/app/build/outputs/apk/play/release/ofln-play-release.apk'),
        ];

  for (const apk of apkTargets) {
    const relApk = path.relative(ROOT, apk).replace(/\\/g, '/');
    if (!fs.existsSync(apk)) {
      console.log(`[verify-16kb] Skipping ${relApk} (not built yet)`);
      continue;
    }
    checkedAny = true;
    if (fs.statSync(apk).isDirectory()) {
      const ok = auditDirectory(readelfBin, relApk, apk);
      if (!ok) allOk = false;
      continue;
    }
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ofln-16kb-'));
    try {
      extractApkLibs(apk, tmp);
      const libDir = path.join(tmp, 'lib');
      const isFoss = /foss/i.test(path.basename(apk)) || /foss/i.test(relApk);
      const ok = auditDirectory(readelfBin, relApk, libDir, { forbidMlkit: isFoss });
      if (!ok) allOk = false;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  if (!checkedAny) {
    console.error('[verify-16kb] ERROR: Neither llama.rn jniLibs nor APKs were found to inspect.');
    process.exit(1);
  }

  process.exit(allOk ? 0 : 1);
}

main();
