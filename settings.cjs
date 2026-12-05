const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const TOKENS = ['序号', '作者', '标题', '作品ID', '发布日期', '下载日期', '分辨率'];
function validateTemplate(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 180) throw new Error('命名规则需为 1～180 个字符。');
  if (/[<>:"/\\|?*\x00-\x1f]/.test(value)) throw new Error('命名规则不能包含路径分隔符或 Windows 文件名禁用字符。');
  for (const token of value.matchAll(/\{([^{}]*)\}/g)) if (!TOKENS.includes(token[1])) throw new Error('不支持的命名字段：' + token[0]);
  if (/[{}]/.test(value.replace(/\{([^{}]*)\}/g, ''))) throw new Error('命名字段的大括号不完整。');
  const normalized = value.trim().replace(/\.mp4$/i, '').trim();
  if (!normalized || /^[. ]+$/.test(normalized)) throw new Error('命名规则需要包含文件名，不能只有扩展名或句点。');
  return normalized;
}
function cleanName(value, max = 140) {
  let text = [...String(value || '')].map(c => /[<>:"/\\|?*\x00-\x1f]/.test(c) ? '_' : c).join('').replace(/\s+/g, ' ').trim().replace(/[ .]+$/g, '');
  text = [...text].slice(0, max).join('').replace(/[ .]+$/g, '') || '未命名';
  if (/^(CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³])(?:\.|$)/i.test(text)) text = '_' + text;
  return text;
}
function dateText(value) {
  const d = new Date(value); if (!Number.isFinite(d.getTime())) return '未知日期';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function renderName(template, item) {
  template = validateTemplate(template);
  const values = { '序号': String(item.sequence || 1).padStart(3, '0'), '作者': item.author || '未知作者', '标题': item.title || '未命名', '作品ID': item.videoId || '未知ID', '发布日期': item.publishDate || '未知日期', '下载日期': dateText(item.downloadDate || Date.now()), '分辨率': item.resolution || '未知分辨率' };
  return cleanName(template.replace(/\{([^{}]+)\}/g, (_, key) => key === '标题' ? cleanName(values[key], 55) : values[key]));
}
function uniquePath(directory, name, extension = '') {
  let full = path.join(directory, name + extension), number = 2;
  while (fs.existsSync(full) || fs.existsSync(full + '.part')) full = path.join(directory, `${name} (${number++})${extension}`);
  if (full.length > 245) throw new Error('保存路径过长，请选择更短的目录或缩短命名规则。');
  return full;
}
function validateDirectory(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value.trim()) || value.trim().length > 160 || /[\x00-\x1f]/.test(value)) throw new Error('请选择有效的绝对目录（路径不超过 160 个字符）。');
  const directory = path.resolve(value.trim());
  fs.mkdirSync(directory, { recursive: true });
  const probe = path.join(directory, '.douyin-write-' + require('node:crypto').randomUUID());
  try { fs.writeFileSync(probe, '', { flag: 'wx' }); fs.unlinkSync(probe); } catch { throw new Error('该目录无法写入，请选择其他文件夹。'); }
  return directory;
}
function loadSettings(data, fallback) {
  const defaults = { directory: fallback || path.join(os.homedir(), 'Downloads', '抖音批量下载'), videoTemplate: '{序号}_{作者}_{标题}_{作品ID}', albumTemplate: '{序号}_{作者}_{作品ID}', saveInfoText: false, autoDownload: true, videoOutput: { enabled: false, width: 1080, height: 1920, mode: 'pad' } };
  try { return { ...defaults, ...JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8')) }; } catch { return defaults; }
}
module.exports = { TOKENS, validateTemplate, cleanName, dateText, renderName, uniquePath, validateDirectory, loadSettings };
