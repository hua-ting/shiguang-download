const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { parseLinks, validFiles } = require('./lib.cjs');
const { Engine } = require('./engine.cjs');
const { loadSettings, validateDirectory, validateTemplate, renderName, TOKENS } = require('./settings.cjs');
const { openFolder, selectFolder } = require('./windows.cjs');
const { filterJobs, infoText } = require('./statistics.cjs');
const { exportXlsx } = require('./xlsx-export.cjs');
const { storageState, clearCache, trackedMedia, recycleMedia } = require('./storage.cjs');
const { validateVideoOutput } = require('./video-output.cjs');
const APP_VERSION = '2.10.0';
const UI_STYLE = process.env.DOUYIN_UI_STYLE === 'comic' ? 'comic' : 'simple';
const ROOT = __dirname, DATA = process.env.DOUYIN_BATCH_DATA || path.join(ROOT, 'data'), DOWNLOADS = path.join(ROOT, 'downloads');
fs.mkdirSync(DATA, { recursive: true });
let settings = loadSettings(DATA, process.env.DOUYIN_BATCH_DATA ? undefined : DOWNLOADS);
const PORT = Number(process.env.DOUYIN_BATCH_PORT || 17863);
const origin = `http://127.0.0.1:${PORT}`;
const token = crypto.randomBytes(24).toString('hex');
const engine = new Engine(ROOT, DATA);
let jobs = [], paused = true, userPaused = false, mode = 'identify', busy = false, stopping = false, lastSave = 0, abort;
let maintenance = false, recyclePreview = null, nextSequence = 1;
const db = path.join(DATA, 'jobs.json');
if (fs.existsSync(db)) {
  try { const stored = JSON.parse(fs.readFileSync(db, 'utf8')); jobs = stored.jobs || []; nextSequence = Number.isSafeInteger(stored.nextSequence) && stored.nextSequence > 0 ? stored.nextSequence : 1; if (!jobs.length && stored.version !== 2) nextSequence = 1; }
  catch { fs.copyFileSync(db, db + '.corrupt-' + Date.now()); }
}
for (const [index, job] of jobs.entries()) {
  job.sequence ||= index + 1;
  nextSequence = Math.max(nextSequence, job.sequence + 1);
  if (job.files?.length && !job.saveRoot) job.saveRoot = DOWNLOADS;
  if (['pending', 'loading'].includes(job.statsState)) { job.statsState = 'failed'; job.statsError = '上次采集被中断，请刷新数据。'; }
  if (['resolving', 'downloading'].includes(job.status)) { job.status = job.kind ? 'ready' : 'queued'; job.message = '上次中断，等待继续'; job.progress = 0; }
}
function save() {
  fs.writeFileSync(db + '.tmp', JSON.stringify({ version: 2, nextSequence, jobs }, null, 2));
  fs.renameSync(db + '.tmp', db); lastSave = Date.now();
}
function update(job, changes) {
  const statusChanged = changes.status && changes.status !== job.status;
  Object.assign(job, changes);
  if (statusChanged || Date.now() - lastSave > 1500) save();
}
function saveSettings(next) {
  fs.writeFileSync(path.join(DATA, 'settings.json.tmp'), JSON.stringify(next, null, 2));
  fs.renameSync(path.join(DATA, 'settings.json.tmp'), path.join(DATA, 'settings.json'));
  settings = next;
}
async function pump() {
  if (busy || paused || stopping || engine.verifying || maintenance) return;
  // One queue: finish a work's download after identification, including links added while busy.
  let stage = 'stats', job = jobs.find(j => j.statsState === 'pending');
  if (!job) { stage = 'download'; job = jobs.find(j => j.status === 'ready' && (settings.autoDownload || j.downloadRequested)); }
  if (!job) { stage = 'identify'; job = jobs.find(j => j.status === 'queued'); }
  if (!job) { paused = true; busy = true; try { await engine.close(); } finally { busy = false; } return; }
  busy = true; abort = new AbortController(); job.attempts = (job.attempts || 0) + 1;
  mode = stage;
  try {
    if (stage === 'stats') await engine.refreshStatistics(job, changes => update(job, changes), abort.signal);
    else if (stage === 'identify') await engine.identify(job, changes => update(job, changes), abort.signal);
    else { await engine.run(job, changes => update(job, changes), abort.signal, id => jobs.find(j => j !== job && j.videoId === id && j.status === 'done' && validFiles(j, DOWNLOADS)), { ...settings }); job.downloadRequested = false; }
  } catch (error) {
    const message = String(error.message).replace(/https?:\/\/\S+/g, '[资源地址]').slice(0, 450);
    if (stage === 'stats') update(job, { statsState: 'failed', statsError: message });
    else update(job, { status: 'failed', failedStage: stage, message, progress: 0 });
  } finally { if (paused && !engine.verifying) await engine.close(); busy = false; save(); if (!stopping) setTimeout(pump, 1200); }
}
function state() { return { app: 'douyin-batch-local', version: APP_VERSION, uiStyle: UI_STYLE, nextSequence, jobs, paused, userPaused, busy, maintenance, mode, verifying: engine.verifying, downloads: settings.directory, settings, tokens: TOKENS }; }
function json(res, status, value) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); }
async function body(req) {
  let bytes = 0, chunks = [];
  for await (const chunk of req) { bytes += chunk.length; if (bytes > 1024 * 1024) throw new Error('内容过长，请分批提交。'); chunks.push(chunk); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
const server = http.createServer(async (req, res) => {
  try {
    if (req.headers.host !== `127.0.0.1:${PORT}` && req.headers.host !== `localhost:${PORT}`) return json(res, 403, { error: '仅限本机访问' });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    const url = new URL(req.url, origin);
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; frame-ancestors 'none'" });
      return res.end(fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8').replace('__TOKEN__', token).replaceAll('__VERSION__', APP_VERSION).replaceAll('__UI_STYLE__', UI_STYLE));
    }
    if (req.method === 'GET' && ['/app.js', '/style.css', '/comic.css', '/manga-select.js', '/theme.js'].includes(url.pathname)) {
      res.writeHead(200, { 'Content-Type': url.pathname.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(path.join(ROOT, 'public', url.pathname.slice(1))));
    }
    if (req.method === 'GET' && ['/bow-background.jpg', '/kitty-mascot.jpg'].includes(url.pathname)) {
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' });
      return res.end(fs.readFileSync(path.join(ROOT, 'public', url.pathname.slice(1))));
    }
    if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, state());
    if (req.method === 'GET' && url.pathname === '/api/storage') return json(res, 200, storageState(DATA, jobs));
    if (req.method === 'GET' && url.pathname === '/api/report') {
      const text = ['状态\t作品ID\t标题\t来源\t结果', ...jobs.map(j => [j.status, j.videoId || j.key, j.title || '', j.url, j.message].map(s => String(s).replace(/[\t\r\n]/g, ' ')).join('\t'))].join('\r\n');
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': 'attachment; filename="download-report.txt"' }); return res.end('\ufeff' + text);
    }
    if (req.method === 'GET' && url.pathname === '/api/details') {
      const job = jobs.find(j => j.uid === url.searchParams.get('uid'));
      if (!job) return json(res, 404, { error: '任务不存在' });
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(infoText(job));
    }
    if (req.method === 'GET' && url.pathname.startsWith('/media/')) {
      const [, , uid, index] = url.pathname.split('/');
      const job = jobs.find(j => j.uid === uid), file = job?.files?.[Number(index)];
      if (!job || !file || !/^\d+$/.test(index || '')) return json(res, 404, { error: '文件不存在' });
      const base = path.resolve(job.saveRoot || DOWNLOADS), target = path.resolve(base, file.path);
      if (!target.startsWith(base + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) return json(res, 404, { error: '文件不存在' });
      const size = fs.statSync(target).size;
      const type = ({ '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif' })[path.extname(target)] || 'application/octet-stream';
      const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
      let start = range ? Number(range[1]) : 0, end = range?.[2] ? Number(range[2]) : size - 1;
      end = Math.min(end, size - 1);
      if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
      res.writeHead(range ? 206 : 200, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) });
      const stream = fs.createReadStream(target, { start, end }); stream.on('error', () => res.destroy()); res.on('close', () => stream.destroy()); return stream.pipe(res);
    }
    if (req.method !== 'POST' || !url.pathname.startsWith('/api/')) return json(res, 404, { error: '不存在' });
    if (req.headers['x-app-token'] !== token || (req.headers.origin && req.headers.origin !== origin && req.headers.origin !== `http://localhost:${PORT}`)) return json(res, 403, { error: '请刷新本地页面后重试' });
    const input = await body(req);
    if (maintenance) return json(res, 409, { error: '正在进行空间清理，请稍后再操作。' });
    if (url.pathname === '/api/numbering') {
      if (busy || !paused || engine.verifying) return json(res, 409, { error: '请先暂停队列，等待当前任务完成并关闭验证窗口后再调整序号。' });
      if (!['next', 'renumber'].includes(input.action)) throw new Error('未知序号操作。');
      const start = input.start;
      if (!Number.isSafeInteger(start) || start < 1 || start > 999999999) throw new Error('起始序号需为 1～999999999 的整数。');
      const max = jobs.reduce((n, j) => Math.max(n, j.sequence || 0), 0);
      if (input.action === 'next' && start <= max) throw new Error(`下一条序号必须大于现有最大序号 ${max}；如需从较小数字开始，请使用“重新连续编号”。`);
      const previous = jobs, previousNext = nextSequence;
      if (input.action === 'renumber') jobs = jobs.map((j, i) => ({ ...j, sequence: start + i }));
      nextSequence = input.action === 'renumber' ? start + jobs.length : start;
      try { save(); } catch (error) { jobs = previous; nextSequence = previousNext; throw error; }
      return json(res, 200, { count: jobs.length, nextSequence });
    }
    if (url.pathname === '/api/delete-records') {
      if (busy || !paused || engine.verifying) return json(res, 409, { error: '请先暂停队列，等待当前任务结束并关闭验证窗口后再删除记录。' });
      if (!Array.isArray(input.uids) || !input.uids.length || input.uids.some(id => typeof id !== 'string')) throw new Error('请先勾选要删除的记录。');
      const ids = new Set(input.uids), removed = jobs.filter(j => ids.has(j.uid));
      if (removed.length !== ids.size) throw new Error('部分记录已不存在，请刷新列表后重新选择。');
      const previous = jobs, previousNext = nextSequence;
      jobs = jobs.filter(j => !ids.has(j.uid));
      if (!jobs.length) nextSequence = 1;
      try { save(); } catch (error) { jobs = previous; nextSequence = previousNext; throw error; }
      for (const id of ids) engine.cache.delete(id);
      recyclePreview = null;
      return json(res, 200, { count: removed.length, nextSequence, resetSequence: !jobs.length });
    }
    if (['/api/clear-cache', '/api/recycle-preview', '/api/recycle-media'].includes(url.pathname)) {
      if (busy || !paused || engine.verifying) return json(res, 409, { error: '请先暂停队列并等待当前任务完成；关闭验证窗口后再清理。' });
      if (url.pathname === '/api/recycle-preview') {
        const files = trackedMedia(filterJobs(jobs, input));
        recyclePreview = { token: crypto.randomBytes(24).toString('hex'), expires: Date.now() + 120000, files };
        return json(res, 200, { token: recyclePreview.token, files: files.length, bytes: files.reduce((n, f) => n + f.size, 0), roots: [...new Set(files.map(f => f.root))] });
      }
      maintenance = true;
      try {
        if (url.pathname === '/api/clear-cache') {
          await engine.close(); engine.cache.clear();
          const result = clearCache(DATA); return json(res, 200, { ...result, storage: storageState(DATA, jobs) });
        }
        const preview = recyclePreview; recyclePreview = null;
        if (!preview || preview.token !== input.token || Date.now() > preview.expires) throw new Error('清理清单已失效，请重新打开确认。');
        const result = await recycleMedia(DATA, preview.files);
        for (const job of jobs) if (job.files?.some(f => result.paths.includes(path.resolve(job.saveRoot || DOWNLOADS, f.path)))) {
          job.mediaRemoved = true; job.message = '文件已移至回收站；数据记录保留。重新添加链接可再次下载。';
        }
        save(); return json(res, 200, { ...result, storage: storageState(DATA, jobs) });
      } finally { maintenance = false; }
    }
    if (url.pathname === '/api/theme') {
      const t = input.theme;
      if (!t || !/^#[0-9a-f]{6}$/i.test(t.color || '') || !['sans','serif','round'].includes(t.font) || !['bow','plain','image'].includes(t.background)) throw new Error('外观设置格式不正确。');
      let image = '';
      if (t.background === 'image') {
        if (typeof t.image !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(t.image) || t.image.length > 800000) throw new Error('请选择有效背景图片（处理后不超过 600KB）。');
        const bytes = Buffer.from(t.image.split(',')[1], 'base64');
        if (bytes[0] !== 255 || bytes[1] !== 216) throw new Error('背景图片格式不正确。');
        image = t.image;
      }
      saveSettings({ ...settings, theme: { color: t.color, font: t.font, background: t.background, image } });
      return json(res, 200, { theme: settings.theme });
    }
    if (url.pathname === '/api/settings') {
      const videoTemplate = validateTemplate(input.videoTemplate), albumTemplate = validateTemplate(input.albumTemplate);
      const directory = validateDirectory(input.directory);
      const videoOutput = validateVideoOutput(input.videoOutput ?? settings.videoOutput);
      saveSettings({ ...settings, directory, videoTemplate, albumTemplate, videoOutput, saveInfoText: input.saveInfoText === true });
      return json(res, 200, { settings });
    }
    if (url.pathname === '/api/auto-download') {
      if (typeof input.enabled !== 'boolean') throw new Error('自动下载开关值不正确。');
      saveSettings({ ...settings, autoDownload: input.enabled });
      if (input.enabled && !userPaused && !engine.verifying) { paused = false; pump(); }
      return json(res, 200, { enabled: settings.autoDownload });
    }
    if (url.pathname === '/api/select-folder') return json(res, 200, { directory: await selectFolder(settings.directory) });
    if (url.pathname === '/api/refresh-stats') {
      if (busy || (!paused && jobs.some(j => j.statsState === 'pending'))) return json(res, 409, { error: '请等待当前任务完成，或先暂停队列。' });
      if (engine.verifying) await engine.endVerify();
      const selection = input.uid ? jobs.filter(j => j.uid === input.uid) : filterJobs(jobs, input);
      if (!selection.length) throw new Error('当前列表为空。');
      for (const job of jobs) if (job.statsState === 'pending') { job.statsState = 'failed'; job.statsError = '上次采集队列已取消，旧数据保留。'; }
      for (const job of selection) { job.statsState = 'pending'; job.statsError = ''; }
      userPaused = false; paused = false; save(); pump(); return json(res, 200, { count: selection.length });
    }
    if (url.pathname === '/api/export-xlsx') {
      const selected = filterJobs(jobs, input);
      const buffer = exportXlsx(selected);
      const directory = path.join(settings.directory, '数据报表'); fs.mkdirSync(directory, { recursive: true });
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
      const filename = `抖音作品数据-${stamp}-${crypto.randomBytes(3).toString('hex')}.xlsx`;
      const file = path.join(directory, filename); fs.writeFileSync(file, buffer, { flag: 'wx' });
      return json(res, 200, { file, directory, count: selected.length });
    }
    if (url.pathname === '/api/reports-folder') {
      const directory = path.join(settings.directory, '数据报表'); fs.mkdirSync(directory, { recursive: true }); await openFolder(directory); return json(res, 200, { directory });
    }
    if (url.pathname === '/api/name-preview') {
      const example = jobs.find(j => j.kind === 'video' && j.title) || { sequence: 1, author: '小明', title: '旅行的一天', videoId: '7700000000000000001', publishDate: '2026-11-19', resolution: '1080x1920' };
      const output = validateVideoOutput(input.videoOutput ?? settings.videoOutput);
      return json(res, 200, { name: renderName(input.template, { ...example, resolution: output.enabled ? `${output.width}x${output.height}` : example.resolution }) + '.mp4' });
    }
    if (url.pathname === '/api/add') {
      const parsed = parseLinks(input.text);
      if (parsed.links.length > 500) return json(res, 400, { error: '每次最多添加 500 条链接。' });
      let added = 0, duplicate = parsed.duplicate;
      for (const link of parsed.links) {
        const existing = jobs.find(j => j.key === link.key || (link.id && j.videoId === link.id));
        if (existing) {
          if (existing.status === 'done' && !validFiles(existing, DOWNLOADS)) { Object.assign(existing, { status: 'queued', progress: 0, message: '本地文件缺失，重新识别' }); added++; }
          else duplicate++;
          continue;
        }
        jobs.push({ ...link, uid: crypto.randomUUID(), sequence: nextSequence++, title: '', videoId: link.id || '', status: 'queued', progress: 0, message: '等待识别', createdAt: new Date().toISOString(), attempts: 0, files: [] }); added++;
      }
      if (input.start && !engine.verifying && !userPaused) paused = false;
      save(); pump(); return json(res, 200, { added, duplicate, invalid: parsed.invalid });
    }
    if (url.pathname === '/api/resume') {
      if (engine.verifying) await engine.endVerify();
      userPaused = false; paused = false; pump(); return json(res, 200, { ok: true });
    }
    if (url.pathname === '/api/start-download') {
      if (settings.autoDownload) throw new Error('请先关闭自动下载，再选择需要下载的作品。');
      if (!Array.isArray(input.uids) || !input.uids.length) throw new Error('请先勾选需要下载的作品。');
      const selection = filterJobs(jobs, input).filter(j => ['queued', 'resolving', 'ready'].includes(j.status) && !j.downloadRequested);
      if (!selection.length) throw new Error('所选作品没有可加入下载队列的任务。');
      for (const job of selection) job.downloadRequested = true;
      if (!userPaused && !engine.verifying) paused = false;
      save(); pump(); return json(res, 200, { count: selection.length });
    }
    if (url.pathname === '/api/redownload') {
      if (busy || !paused || engine.verifying) return json(res, 409, { error: '请先暂停队列并等待当前任务完成。' });
      if (!Array.isArray(input.uids) || !input.uids.length) throw new Error('请先勾选已下载的视频。');
      const selection = filterJobs(jobs, input).filter(j => j.kind === 'video' && j.status === 'done');
      if (!selection.length) throw new Error('所选内容没有已下载的视频。');
      for (const j of selection) Object.assign(j, { status: 'ready', downloadRequested: true, progress: 0, message: '等待按当前设置重新下载，原文件保留' });
      userPaused = false; paused = false; save(); pump(); return json(res, 200, { count: selection.length });
    }
    if (url.pathname === '/api/pause') { userPaused = true; paused = true; return json(res, 200, { ok: true }); }
    if (url.pathname === '/api/retry') {
      let count = 0;
      for (const j of jobs) if ((j.status === 'failed' || (j.status === 'done' && !validFiles(j, DOWNLOADS))) && (!input.uid || j.uid === input.uid)) { Object.assign(j, { status: 'queued', progress: 0, message: '等待重新识别' }); count++; }
      if (!engine.verifying && !userPaused) paused = false;
      save(); pump(); return json(res, 200, { count });
    }
    if (url.pathname === '/api/verify') {
      userPaused = true; paused = true;
      if (busy) return json(res, 409, { error: '已暂停后续任务，请等当前任务结束后再打开验证。' });
      await engine.verify(jobs.find(j => j.status === 'failed')?.url);
      return json(res, 200, { ok: true });
    }
    if (url.pathname === '/api/folder') {
      const job = input.uid ? jobs.find(j => j.uid === input.uid) : null;
      let folder = job?.saveRoot || settings.directory;
      if (job?.files?.length) folder = path.dirname(path.resolve(folder, job.files[0].path));
      fs.mkdirSync(folder, { recursive: true });
      await openFolder(folder);
      return json(res, 200, { ok: true, directory: folder });
    }
    if (url.pathname === '/api/shutdown') {
      paused = true; stopping = true; abort?.abort();
      json(res, 200, { ok: true });
      setTimeout(async () => { await engine.close(); save(); server.close(); process.exit(0); }, 250); return;
    }
    return json(res, 404, { error: '不存在' });
  } catch (error) { if (!res.headersSent) json(res, 400, { error: error.message }); else res.destroy(); }
});
server.listen(PORT, '127.0.0.1', () => console.log('Douyin batch ready: ' + origin));
server.on('error', error => { console.error(error.code === 'EADDRINUSE' ? '端口已被占用，请检查已运行的工具。' : error.message); process.exit(1); });
async function exit() { stopping = true; paused = true; abort?.abort(); save(); await engine.close(); process.exit(0); }
process.on('SIGINT', exit); process.on('SIGTERM', exit);
