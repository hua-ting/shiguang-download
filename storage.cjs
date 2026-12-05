const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { powershell } = require('./windows.cjs');

// Never follow junctions/symlinks: cleaning is limited to these app-owned caches.
function safePath(root, target) {
  root = path.resolve(root); target = path.resolve(target);
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return false;
  let current = path.parse(target).root;
  for (const part of target.slice(current.length).split(path.sep)) {
    current = path.join(current, part);
    try { if (fs.lstatSync(current).isSymbolicLink()) return false; } catch (e) { if (e.code === 'ENOENT') return true; return false; }
  }
  return true;
}
function cacheRoots(data) {
  return ['download-temp', 'browser-profile/Default/Cache', 'browser-profile/Default/Code Cache', 'browser-profile/Default/GPUCache', 'browser-profile/Default/Media Cache', 'browser-profile/ShaderCache', 'browser-profile/GrShaderCache', 'browser-profile/GraphiteDawnCache', 'browser-profile/DawnGraphiteCache', 'browser-profile/DawnWebGPUCache'].map(p => path.join(data, p));
}
function listCache(data) {
  const files = [];
  function walk(directory) {
    if (!safePath(data, directory) || !fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (!safePath(data, full)) continue;
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) { const stat = fs.lstatSync(full); files.push({ full, size: stat.size }); }
    }
  }
  for (const directory of cacheRoots(data)) { try { walk(directory); } catch {} }
  return files;
}
function trackedMedia(jobs) {
  const seen = new Set(), files = [];
  for (const job of jobs) {
    if (!job.saveRoot) continue;
    for (const file of job.files || []) {
      const full = path.resolve(job.saveRoot, file.path), key = full.toLowerCase();
      if (seen.has(key) || !safePath(job.saveRoot, full) || !/\.(mp4|jpg|jpeg|png|webp|avif)$/i.test(full)) continue;
      try { const s = fs.lstatSync(full); if (!s.isFile() || s.size !== file.size) continue; seen.add(key); files.push({ full, root: job.saveRoot, size: s.size, mtime: s.mtimeMs, ino: s.ino }); } catch {}
    }
  }
  return files;
}
function storageState(data, jobs) {
  const cache = listCache(data), media = trackedMedia(jobs);
  return { cacheBytes: cache.reduce((n, f) => n + f.size, 0), cacheFiles: cache.length, mediaBytes: media.reduce((n, f) => n + f.size, 0), mediaFiles: media.length };
}
function clearCache(data) {
  let bytes = 0, files = 0, skipped = 0;
  for (const entry of listCache(data)) {
    try { if (!safePath(data, entry.full) || !fs.lstatSync(entry.full).isFile()) { skipped++; continue; } const size = fs.statSync(entry.full).size; fs.unlinkSync(entry.full); bytes += size; files++; } catch { skipped++; }
  }
  return { bytes, files, skipped };
}
async function recycleMedia(data, files) {
  const targets = files.filter(f => {
    try { const s = fs.lstatSync(f.full); return !f.full.startsWith('\\\\') && safePath(f.root, f.full) && s.isFile() && s.size === f.size && s.mtimeMs === f.mtime && s.ino === f.ino; } catch { return false; }
  });
  if (!targets.length) return { files: 0, bytes: 0, skipped: files.length, paths: [] };
  const manifest = path.join(data, 'recycle-' + crypto.randomUUID() + '.json');
  fs.writeFileSync(manifest, '\ufeff' + JSON.stringify(targets), 'utf8');
  try {
    const script = `Add-Type -AssemblyName Microsoft.VisualBasic; $items = @(Get-Content -LiteralPath $env:DOUYIN_RECYCLE_LIST -Raw -Encoding UTF8 | ConvertFrom-Json); $done = @(); foreach ($item in $items) { try { $drive = New-Object System.IO.DriveInfo([IO.Path]::GetPathRoot($item.full)); if ($drive.DriveType -ne [IO.DriveType]::Fixed) { continue }; $file = Get-Item -LiteralPath $item.full -ErrorAction Stop; if ($file.Length -ne $item.size -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) { continue }; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($item.full, [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs, [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin); if (-not (Test-Path -LiteralPath $item.full)) { $done += $item.full } } catch {} }; ConvertTo-Json -InputObject @($done) -Compress`;
    const result = await powershell(script, { DOUYIN_RECYCLE_LIST: manifest }, 120000);
    const paths = JSON.parse(result || '[]');
    return { files: paths.length, bytes: targets.filter(f => paths.includes(f.full)).reduce((n, f) => n + f.size, 0), skipped: files.length - paths.length, paths };
  } finally { fs.unlinkSync(manifest); }
}
module.exports = { safePath, listCache, trackedMedia, storageState, clearCache, recycleMedia };
