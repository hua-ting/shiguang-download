const fs = require('node:fs');
const path = require('node:path');

function parseLink(raw) {
  let u;
  try { u = new URL(String(raw).replace(/\\([:/])/g, '$1').replace(/\\+$/, '')); } catch { return null; }
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  if (!['douyin.com', 'www.douyin.com', 'v.douyin.com', 'www.iesdouyin.com', 'iesdouyin.com'].includes(host)) return null;
  if (host === 'v.douyin.com') {
    const match = u.pathname.match(/^\/([A-Za-z0-9_-]+)\/?$/);
    return match ? { key: 'short:' + match[1], url: 'https://v.douyin.com/' + match[1] + '/', type: 'unknown' } : null;
  }
  const match = u.pathname.match(/\/(video|note)\/(\d{10,25})(?:\/|$)/);
  const id = match?.[2] || (/^\d{10,25}$/.test(u.searchParams.get('modal_id') || '') ? u.searchParams.get('modal_id') : null);
  if (!id) return null;
  const type = match?.[1] === 'note' ? 'note' : 'video';
  return { key: id, id, type, url: `https://www.douyin.com/${type}/${id}` };
}

function parseLinks(text) {
  const found = String(text).replace(/\\([:/])/g, '$1').match(/https?:\/\/[^\s<>"'\u3000\u4e00-\u9fff]+/g) || [];
  const links = [], seen = new Set();
  let duplicate = 0, invalid = 0;
  for (const raw of found) {
    const link = parseLink(raw.replace(/[\\，。；、！？：）】》」』)\]},;.!?]+$/g, ''));
    if (!link) { invalid++; continue; }
    if (seen.has(link.key)) { duplicate++; continue; }
    seen.add(link.key); links.push(link);
  }
  return { links, duplicate, invalid };
}

function safeName(value) {
  return String(value || '未命名').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\s+/g, ' ').slice(0, 55).replace(/[ .]+$/g, '') || '未命名';
}

function chooseVideo(video = {}) {
  const list = (video.bit_rate || []).filter(b => b.play_addr && !/bytevc2|h266/.test(b.play_addr.url_key || '')).map(b => ({
    ...b.play_addr, bitrate: b.bit_rate || 0, codec: (b.is_h265 || b.is_bytevc1) ? 'H.265' : 'H.264'
  }));
  for (const key of ['play_addr', 'play_addr_h264', 'play_addr_265']) {
    if (video[key]?.url_list?.length && !/bytevc2|h266/.test(video[key].url_key || '')) list.push({
      ...video[key], width: video[key].width || video.width, height: video[key].height || video.height,
      bitrate: 0, codec: /265|bytevc1/.test(video[key].url_key || key) ? 'H.265' : 'H.264'
    });
  }
  return list.filter(a => a.url_list?.length).sort((a, b) =>
    (Number(b.width || 0) * Number(b.height || 0) - Number(a.width || 0) * Number(a.height || 0)) ||
    (Number(b.codec === 'H.264') - Number(a.codec === 'H.264')) || b.bitrate - a.bitrate
  )[0];
}

function validFiles(job, root) {
  root = job.saveRoot || root;
  return job.files?.length > 0 && job.files.every(file => {
    const full = path.resolve(root, file.path);
    return full.startsWith(path.resolve(root) + path.sep) && fs.existsSync(full) && fs.statSync(full).size === file.size && file.size > 0;
  });
}

function extractEmbeddedImages(html, expectedId) {
  function find(value) {
    if (!value || typeof value !== 'object') return null;
    if (String(value.awemeId || value.aweme_id) === expectedId && Array.isArray(value.images) && value.images.length) {
      return { aweme_id: expectedId, desc: value.desc, create_time: value.createTime || value.create_time, author: value.authorInfo || value.author, stats: value.stats, statistics: value.statistics,
        images: value.images.map(i => ({ width: i.width, height: i.height, url_list: i.urlList || i.url_list || [] })) };
    }
    for (const v of Object.values(value)) { const found = find(v); if (found) return found; }
    return null;
  }
  for (const match of html.matchAll(/self\.__pace_f\.push\((\[[\s\S]*?\])\)\s*<\/script>/g)) {
    try {
      const chunk = JSON.parse(match[1])[1];
      if (typeof chunk !== 'string') continue;
      for (const line of chunk.split('\n')) {
        try { const found = find(JSON.parse(line.slice(line.indexOf(':') + 1))); if (found) return found; } catch {}
      }
    } catch {}
  }
  return null;
}

module.exports = { parseLink, parseLinks, safeName, chooseVideo, validFiles, extractEmbeddedImages };
