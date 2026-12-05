const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require('playwright');
const { parseLink, safeName, chooseVideo, extractEmbeddedImages } = require('./lib.cjs');
const { renderName, dateText, uniquePath } = require('./settings.cjs');
const { extractStatistics, infoText } = require('./statistics.cjs');
const { validateVideoOutput, outputKey, convertVideo } = require('./video-output.cjs');

class Engine {
  constructor(root, data) { this.root = root; this.data = data || path.join(root, 'data'); this.context = null; this.verifying = false; this.cache = new Map(); }
  async start(visible = false) {
    if (this.context) return this.context;
    let last;
    for (const channel of ['msedge', 'chrome']) {
      try {
        this.context = await chromium.launchPersistentContext(path.join(this.data, 'browser-profile'), {
          channel, headless: !visible, viewport: { width: 1280, height: 800 }, acceptDownloads: false,
          args: ['--mute-audio'],
        });
        this.context.on('close', () => { this.context = null; this.verifying = false; });
        return this.context;
      } catch (error) { last = error; }
    }
    throw new Error('无法启动 Edge / Chrome。请安装其中一个浏览器后重试。' + (last ? '（浏览器启动失败）' : ''));
  }
  async close() { if (this.context) await this.context.close().catch(() => {}); this.context = null; }
  async verify(url) {
    await this.close(); this.verifying = true;
    const context = await this.start(true);
    const page = context.pages()[0] || await context.newPage();
    await page.goto(parseLink(url)?.url || 'https://www.douyin.com/', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  }
  async endVerify() { await this.close(); this.verifying = false; }
  async resolve(url) {
    let resolved = parseLink(url);
    if (!resolved) throw new Error('不是有效的抖音作品链接。');
    // Resolve official short links before navigation so ID matching survives share-page redirects.
    if (!resolved.id) {
      try {
        const response = await fetch(resolved.url, { redirect: 'manual', signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'Mozilla/5.0' } });
        const location = response.headers.get('location');
        const direct = location && parseLink(new URL(location, resolved.url).href);
        if (direct?.id) resolved = direct;
        await response.body?.cancel();
      } catch {}
    }
    const context = await this.start();
    const page = await context.newPage();
    let detail = null, timer, poll, reading = false;
    let finish;
    const ready = new Promise(resolve => { finish = resolve; });
    const handler = async response => {
      if (!/\/aweme\/v\d+\/web\/aweme\/detail\//.test(response.url())) return;
      try {
        const body = await response.json();
        const candidate = body.aweme_detail;
        const current = parseLink(page.url());
        const expected = resolved?.id || current?.id;
        if (candidate?.aweme_id && expected && String(candidate.aweme_id) === expected) {
          detail = candidate; resolved = current?.id ? current : resolved; finish();
        }
      } catch {}
    };
    page.on('response', handler);
    try {
      timer = setTimeout(finish, 50000);
      const navigation = page.goto(resolved.url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      poll = setInterval(async () => {
        if (reading || detail) return;
        const expected = resolved?.id || parseLink(page.url())?.id;
        if (!expected) return;
        reading = true;
        try {
          const embedded = extractEmbeddedImages(await page.content(), expected);
          if (embedded) { detail = embedded; finish(); }
        } catch {} finally { reading = false; }
      }, 2000);
      await ready;
      if (!detail) {
        const text = await page.locator('body').innerText({ timeout: 2000 }).catch(() => '');
        if (resolved?.id && !parseLink(page.url())?.id) throw new Error('作品页已跳转离开，未取得该作品数据；可能暂不可访问，请打开原链接确认。');
        if (/请完成验证|拖动滑块|安全验证|安全检测/.test(text)) throw new Error('需要浏览器验证。点击“浏览器验证”，手动完成后再重试。');
        if (/作品不存在|视频不存在|已删除|私密作品|暂时无法查看/.test(text)) throw new Error('作品已删除、设为私密或暂不可访问。');
        throw new Error('未取得作品信息。可点击“浏览器验证”确认页面能正常播放，再重试。');
      }
      await navigation;
      return detail;
    } finally { clearTimeout(timer); clearInterval(poll); page.off('response', handler); await page.close().catch(() => {}); }
  }

  async download(urls, target, kind, expected, progress, signal, outputRoot) {
    let last;
    for (const source of [...new Set(urls)].slice(0, 3)) {
      if (signal.aborted) throw new Error('下载已中断，下次可重试。');
      let handle;
      const tempDirectory = path.join(this.data, 'download-temp');
      await fsp.mkdir(tempDirectory, { recursive: true });
      const temp = path.join(tempDirectory, crypto.randomUUID() + '.part');
      const timeout = AbortSignal.timeout(10 * 60 * 1000);
      const combined = AbortSignal.any([signal, timeout]);
      try {
        const u = new URL(source);
        if (!['https:', 'http:'].includes(u.protocol)) continue;
        const response = await fetch(u, { headers: { Referer: 'https://www.douyin.com/', 'User-Agent': 'Mozilla/5.0' }, signal: combined });
        if (!response.ok) throw new Error('资源下载返回 HTTP ' + response.status);
        const type = response.headers.get('content-type') || '';
        if (/text\/|json/.test(type)) throw new Error('服务器返回的不是媒体文件。');
        const declared = Number(response.headers.get('content-length')) || 0;
        const total = declared || expected || 0;
        handle = await fsp.open(temp, 'w');
        let received = 0, header = Buffer.alloc(0);
        for await (const chunk of response.body) {
          if (header.length < 32) header = Buffer.concat([header, Buffer.from(chunk)]).subarray(0, 32);
          let offset = 0;
          while (offset < chunk.length) { const result = await handle.write(chunk, offset, chunk.length - offset); offset += result.bytesWritten; }
          received += chunk.length; progress(received, total);
        }
        await handle.close(); handle = null;
        if (!received || (declared && received !== declared)) throw new Error('文件不完整，请重试。');
        if (kind === 'video' && !header.includes(Buffer.from('ftyp'))) throw new Error('未取得有效 MP4 文件。');
        let extension = '';
        if (kind === 'image') {
          if (header[0] === 0xff && header[1] === 0xd8) extension = '.jpg';
          else if (header.subarray(1, 4).toString() === 'PNG') extension = '.png';
          else if (header.subarray(8, 12).toString() === 'WEBP') extension = '.webp';
          else if (header.includes(Buffer.from('avif'))) extension = '.avif';
          else throw new Error('未取得支持的图片文件。');
        }
        const finalPath = target + extension;
        await fsp.copyFile(temp, finalPath, fs.constants.COPYFILE_EXCL);
        await fsp.unlink(temp);
        return { path: path.relative(outputRoot || path.join(this.root, 'downloads'), finalPath), size: received };
      } catch (error) {
        last = error;
        if (handle) await handle.close().catch(() => {});
        await fsp.unlink(temp).catch(() => {});
      }
    }
    throw new Error(last?.message || '没有可下载的资源地址。');
  }

  async identify(job, update, signal) {
    update({ status: 'resolving', message: '正在识别作品类型与画质…', progress: 0 });
    const detail = await this.resolve(job.url);
    if (signal.aborted) throw new Error('任务已中断。');
    const id = String(detail.aweme_id);
    const title = detail.desc || id;
    const isAlbum = Array.isArray(detail.images) && detail.images.length > 0;
    const video = isAlbum ? null : chooseVideo(detail.video);
    if (!isAlbum && !video) throw new Error('未识别到可下载的视频或图集。');
    this.cache.set(job.uid, { detail, at: Date.now() });
    while (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value);
    update({ videoId: id, title, author: detail.author?.nickname || '', kind: isAlbum ? 'images' : 'video',
      ...extractStatistics(detail),
      imageCount: isAlbum ? detail.images.length : 0, resolution: video ? `${video.width || '?'}x${video.height || '?'}` : '',
      publishDate: detail.create_time ? dateText(detail.create_time * 1000) : (job.publishDate || '未知日期'),
      quality: isAlbum ? `${detail.images.length} 张图片` : `${video.width || '?'} × ${video.height || '?'} · ${video.codec}`,
      status: 'ready', message: '识别完成，等待下载', progress: 0 });
    return detail;
  }

  async refreshStatistics(job, update, signal) {
    update({ statsState: 'loading', statsAttemptedAt: new Date().toISOString(), statsError: '' });
    const detail = await this.resolve(job.url);
    if (signal.aborted) throw new Error('采集已中断。');
    const isAlbum = Array.isArray(detail.images) && detail.images.length > 0;
    const video = isAlbum ? null : chooseVideo(detail.video);
    const metrics = extractStatistics(detail);
    this.cache.set(job.uid, { detail, at: Date.now() });
    while (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value);
    update({ ...metrics, videoId: String(detail.aweme_id), title: detail.desc || job.title, author: detail.author?.nickname || job.author,
      kind: isAlbum ? 'images' : (video ? 'video' : job.kind),
      imageCount: isAlbum ? detail.images.length : 0,
      publishDate: detail.create_time ? dateText(detail.create_time * 1000) : job.publishDate,
      quality: isAlbum ? `${detail.images.length} 张图片` : (job.outputResolution ? `${job.outputResolution.replace('x', ' × ')} · ${job.outputCodec || 'H.264'}（${job.outputConverted === false ? '原尺寸直存' : '已调整尺寸'}）` : video ? `${video.width || '?'} × ${video.height || '?'} · ${video.codec}` : job.quality),
      resolution: video ? `${video.width || '?'}x${video.height || '?'}` : job.resolution,
    });
  }

  async run(job, update, signal, duplicateCheck, settings) {
    const output = validateVideoOutput(settings.videoOutput);
    const cached = this.cache.get(job.uid);
    const detail = cached && Date.now() - cached.at < 5 * 60 * 1000 ? cached.detail : await this.identify(job, update, signal);
    if (signal.aborted) throw new Error('任务已中断。');
    const id = String(detail.aweme_id), title = detail.desc || id;
    const previous = duplicateCheck(id);
    const duplicate = previous && (job.kind === 'images' || (previous.outputKey || 'original') === outputKey(output)) ? previous : null;
    if (duplicate) { update({ status: 'done', mediaRemoved: false, message: '此前已下载，复用已有文件', files: duplicate.files, saveRoot: duplicate.saveRoot, progress: 100, kind: duplicate.kind, quality: duplicate.quality, outputKey: duplicate.outputKey || 'original', outputResolution: duplicate.outputResolution || '', outputCodec: duplicate.outputCodec, outputConverted: duplicate.outputConverted, processingStage: '' }); return; }
    const folder = settings.directory;
    const base = renderName(job.kind === 'images' ? settings.albumTemplate : settings.videoTemplate, { ...job, resolution: job.kind !== 'images' && output.enabled ? `${output.width}x${output.height}` : job.resolution, downloadDate: Date.now() });
    update({ saveRoot: folder, filename: base, appliedTemplate: job.kind === 'images' ? settings.albumTemplate : settings.videoTemplate });
    await fsp.mkdir(folder, { recursive: true });
    let files = [];
    if (Array.isArray(detail.images) && detail.images.length) {
      const directory = uniquePath(path.join(folder, '图片'), base);
      await fsp.mkdir(directory, { recursive: true });
      update({ status: 'downloading', kind: 'images', quality: `${detail.images.length} 张图片`, message: '正在保存图集…' });
      for (let index = 0; index < detail.images.length; index++) {
        const image = detail.images[index];
        const urls = image.url_list || image.display_image?.url_list || [];
        const file = await this.download(urls, path.join(directory, String(index + 1).padStart(3, '0')), 'image', 0,
          (bytes, total) => update({ progress: Math.round((index + (total ? bytes / total : 0)) / detail.images.length * 100), message: `正在保存第 ${index + 1} / ${detail.images.length} 张` }), signal, folder);
        files.push(file);
      }
    } else {
      const video = chooseVideo(detail.video);
      if (!video) throw new Error('没有可用的普通视频播放资源；未回退到带水印下载版本。');
      await fsp.mkdir(path.join(folder, '视频'), { recursive: true });
      update({ status: 'downloading', kind: 'video', quality: `${video.width || '?'} × ${video.height || '?'} · ${video.codec}`, processingStage: 'downloading', message: '正在下载视频…' });
      const target = uniquePath(path.join(folder, '视频'), base, '.mp4');
      if (output.enabled) {
        const source = path.join(this.data, 'download-temp', crypto.randomUUID() + '-source.mp4');
        try {
          await this.download(video.url_list, source, 'video', video.data_size,
            (bytes, total) => update({ progress: total ? Math.min(49, Math.round(bytes / total * 50)) : 0, message: '正在下载原视频，尺寸已符合时将直接保存…' }), signal, this.data);
          update({ progress: 50, processingStage: 'checking', message: '下载完成，正在检查实际视频尺寸…' });
          const result = await convertVideo(this.root, this.data, source, target, output, signal,
            p => update({ progress: 50 + Math.round(p / 2), message: `正在转换为 ${output.width} × ${output.height} · H.264…` }), detail.video?.duration / 1000, stage => update({ processingStage: stage, message: stage === 'converting' ? `下载完成，正在转换为 ${output.width} × ${output.height}…` : stage === 'copying' ? '尺寸已符合，直接保存原视频…' : '下载完成，正在检查实际视频尺寸…' }));
          files.push({ path: path.relative(folder, target), size: result.size });
          update({ outputResolution: `${output.width}x${output.height}`, outputKey: outputKey(output), outputCodec: result.codec, outputConverted: result.converted, quality: `${output.width} × ${output.height} · ${result.codec}（${result.converted ? '已调整尺寸' : '原尺寸直存'}）` });
        } finally { await fsp.unlink(source).catch(() => {}); }
      } else {
        files.push(await this.download(video.url_list, target, 'video', video.data_size,
          (bytes, total) => update({ progress: total ? Math.min(99, Math.round(bytes / total * 100)) : 0, bytes, total, message: '正在下载视频…' }), signal, folder));
        update({ outputKey: 'original', outputResolution: '', outputCodec: video.codec, outputConverted: false });
      }
    }
    let infoWarning = '';
    if (settings.saveInfoText) {
      try {
        await fsp.mkdir(path.join(folder, '作品信息'), { recursive: true });
        await fsp.writeFile(uniquePath(path.join(folder, '作品信息'), base, '.txt'), '\ufeff' + infoText({ ...job, files }), 'utf8');
      } catch { infoWarning = '（视频/图片已保存，文字说明保存失败）'; }
    }
    this.cache.delete(job.uid);
    update({ status: 'done', mediaRemoved: false, files, progress: 100, processingStage: '', message: (job.outputConverted === false && output.enabled && job.kind === 'video' ? '尺寸已符合，原视频直接保存' : '已保存') + infoWarning, completedAt: new Date().toISOString() });
  }
}
module.exports = { Engine };
