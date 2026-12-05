const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { spawn } = require('node:child_process');
function validateVideoOutput(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('视频尺寸设置格式不正确。');
  const enabled = value.enabled === true;
  const width = value.width ?? 1080, height = value.height ?? 1920, mode = value.mode ?? 'pad';
  if (![width, height].every(n => Number.isInteger(n) && n >= 16 && n <= 4096 && n % 2 === 0) || width * height > 8847360) throw new Error('宽高需为 16～4096 的偶数，且总像素不超过 8847360。');
  if (!['pad', 'crop', 'stretch'].includes(mode)) throw new Error('未知的视频尺寸适配方式。');
  return { enabled, width, height, mode };
}
function outputKey(value) { const v = validateVideoOutput(value); return v.enabled ? `${v.width}x${v.height}:${v.mode}:smart-v2` : 'original'; }
function filterFor(v) {
  const box = `${v.width}:${v.height}`;
  // Normalize non-square pixels first. FFmpeg applies display rotation on input.
  const normalize = 'scale=trunc(iw*sar/2)*2:ih,setsar=1,';
  return normalize + (v.mode === 'stretch' ? `scale=${box}` : v.mode === 'crop' ? `scale=${box}:force_original_aspect_ratio=increase,crop=${box}` : `scale=${box}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${box}:(ow-iw)/2:(oh-ih)/2:color=black`) + ',setsar=1';
}
function runFfmpeg(root, args, signal, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('视频转换已取消。'));
    const executable = path.join(root, 'runtime', 'ffmpeg.exe');
    if (!fs.existsSync(executable)) return reject(new Error('缺少视频尺寸转换组件，请使用完整的新版 EXE。'));
    const child = spawn(executable, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '', stdout = '';
    const abort = () => child.kill(); signal?.addEventListener('abort', abort, { once: true });
    child.stderr.on('data', b => { stderr = (stderr + b).slice(-16000); });
    child.stdout.on('data', b => { stdout += b; const lines = stdout.split(/\r?\n/); stdout = lines.pop(); for (const line of lines) { const m = line.match(/^out_time_us=(\d+)/); if (m) onProgress(Number(m[1]) / 1000000); } });
    child.on('error', e => { signal?.removeEventListener('abort', abort); reject(new Error('无法启动视频转换组件：' + e.message)); });
    child.on('close', code => { signal?.removeEventListener('abort', abort); if (signal?.aborted) return reject(new Error('视频转换已取消。')); if (code !== 0) return reject(new Error('视频尺寸转换失败：' + stderr.slice(-900))); resolve(stderr); });
  });
}
async function inspectVideo(root, source, signal) {
  // Read the actual file, not API dimensions; stream-copy one packet without decoding.
  const log = await runFfmpeg(root, ['-hide_banner', '-nostdin', '-i', source, '-map', '0:v:0', '-c:v', 'copy', '-frames:v', '1', '-f', 'null', '-'], signal);
  const input = log.split('Output #')[0];
  const stream = input.split(/\r?\n/).find(line => /Stream #.*Video:/.test(line)) || '';
  const size = stream.match(/[, ](\d{2,5})x(\d{2,5})(?=[, \[])/);
  const sar = stream.match(/SAR (\d+):(\d+)/);
  const rotation = input.match(/rotation of\s+(-?[\d.]+)/i);
  const rotateTag = input.match(/rotate\s*:\s*(-?[\d.]+)/i);
  const codec = stream.match(/Video:\s*(\w+)/)?.[1];
  return { width: Number(size?.[1]), height: Number(size?.[2]), squarePixels: !sar || sar[1] === sar[2], rotated: Number(rotation?.[1] || rotateTag?.[1] || 0) % 360 !== 0, codec: codec === 'hevc' ? 'H.265' : codec === 'h264' ? 'H.264' : codec || '原编码' };
}
async function convertVideo(root, data, source, target, value, signal, progress = () => {}, duration = 0, onStage = () => {}) {
  const v = validateVideoOutput(value), tempDir = path.join(data, 'download-temp');
  fs.mkdirSync(tempDir, { recursive: true });
  const temp = path.join(tempDir, crypto.randomUUID() + '.mp4');
  try {
    onStage('checking');
    const actual = await inspectVideo(root, source, signal);
    if (actual.width === v.width && actual.height === v.height && actual.squarePixels && !actual.rotated) {
      if (signal?.aborted) throw new Error('视频处理已取消。');
      onStage('copying');
      await fs.promises.copyFile(source, target, fs.constants.COPYFILE_EXCL);
      return { size: fs.statSync(target).size, width: v.width, height: v.height, codec: actual.codec, converted: false };
    }
    onStage('converting');
    const threads = Math.max(2, Math.min(8, (os.availableParallelism?.() || os.cpus().length) - 2));
    await runFfmpeg(root, ['-hide_banner', '-nostdin', '-y', '-i', source, '-map', '0:v:0', '-map', '0:a:0?', '-filter_threads', '2', '-vf', filterFor(v), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-threads', String(threads), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-map_metadata', '-1', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', temp], signal, seconds => progress(duration ? Math.min(99, Math.round(seconds / duration * 100)) : 0));
    if (!fs.existsSync(temp) || fs.statSync(temp).size < 32) throw new Error('转换结果为空，请重试。');
    if (signal?.aborted) throw new Error('视频转换已取消。');
    await fs.promises.copyFile(temp, target, fs.constants.COPYFILE_EXCL);
    return { size: fs.statSync(target).size, width: v.width, height: v.height, codec: 'H.264', converted: true };
  } finally { await fs.promises.unlink(temp).catch(() => {}); }
}
module.exports = { validateVideoOutput, outputKey, filterFor, runFfmpeg, convertVideo, inspectVideo };
