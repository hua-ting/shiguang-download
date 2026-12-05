// Fill the bundled, authored XLSX template. No external runtime or Excel installation needed.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { statsStatus, timeText } = require('./statistics.cjs');
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(bytes) { let crc = 0xFFFFFFFF; for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8); return (crc ^ 0xFFFFFFFF) >>> 0; }
function readZip(bytes) {
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Excel 模板损坏。');
  const count = bytes.readUInt16LE(end + 10); let cursor = bytes.readUInt32LE(end + 16); const entries = [];
  for (let i = 0; i < count; i++) {
    if (bytes.readUInt32LE(cursor) !== 0x02014b50) throw new Error('Excel 模板目录损坏。');
    const method = bytes.readUInt16LE(cursor + 10), compressedSize = bytes.readUInt32LE(cursor + 20), nameLength = bytes.readUInt16LE(cursor + 28), extra = bytes.readUInt16LE(cursor + 30), comment = bytes.readUInt16LE(cursor + 32), offset = bytes.readUInt32LE(cursor + 42);
    const name = bytes.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8');
    const start = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28);
    const compressed = bytes.subarray(start, start + compressedSize);
    const data = method === 8 ? zlib.inflateRawSync(compressed) : method === 0 ? compressed : null;
    if (!data || crc32(data) !== bytes.readUInt32LE(cursor + 16)) throw new Error('Excel 模板校验失败。');
    entries.push({ name, data }); cursor += 46 + nameLength + extra + comment;
  }
  return entries;
}
function writeZip(entries) {
  const local = [], central = []; let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name), data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data), compressed = zlib.deflateRawSync(data), crc = crc32(data);
    const header = Buffer.alloc(30); header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6); header.writeUInt16LE(8, 8); header.writeUInt16LE(0x21, 12); header.writeUInt32LE(crc, 14); header.writeUInt32LE(compressed.length, 18); header.writeUInt32LE(data.length, 22); header.writeUInt16LE(name.length, 26);
    local.push(header, name, compressed);
    const directory = Buffer.alloc(46); directory.writeUInt32LE(0x02014b50); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6); directory.writeUInt16LE(0x800, 8); directory.writeUInt16LE(8, 10); directory.writeUInt16LE(0x21, 14); directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(compressed.length, 20); directory.writeUInt32LE(data.length, 24); directory.writeUInt16LE(name.length, 28); directory.writeUInt32LE(offset, 42);
    central.push(directory, name); offset += header.length + name.length + compressed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
function xml(value) { return String(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').slice(0, 32767).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]); }
function excelTime(iso, dateOnly = false) {
  if (!iso || iso === '未知日期') return '未提供';
  const value = Date.parse(dateOnly ? iso + 'T00:00:00Z' : iso);
  return Number.isFinite(value) ? (value + (dateOnly ? 0 : 8 * 3600000)) / 86400000 + 25569 : '未提供';
}
function rowValues(job) {
  const n = key => job.stats?.[key] ?? '未提供';
  return [job.sequence || '', job.kind === 'video' ? '视频' : job.kind === 'images' ? '图集' : '未识别', job.title || '', job.author || '', n('likes'), n('favorites'), n('comments'), n('shares'), excelTime(job.statsAt), statsStatus(job), excelTime(job.publishDate, true), job.durationSeconds ?? '未提供', job.quality || '', String(job.videoId || job.key || ''), job.url || '', (job.files || []).map(f => f.path).join('\n'), ({ done: '已保存', ready: '待下载', queued: '待识别', resolving: '识别中', downloading: '下载中', failed: '下载/识别失败' })[job.status] || job.status, job.statsError || (job.statsState === 'partial' || job.statsState === 'unavailable' ? '平台未返回部分或全部指标；未提供不等于 0。' : '')];
}
function exportXlsx(jobs) {
  if (!jobs.length) throw new Error('当前列表为空，没有可导出的记录。');
  if (jobs.length > 20000) throw new Error('一次最多导出 20000 条，请筛选后导出。');
  const entries = readZip(fs.readFileSync(path.join(__dirname, 'assets', 'stats-template.xlsx')));
  const sheet = entries.find(e => e.name === 'xl/worksheets/sheet1.xml');
  let source = sheet.data.toString('utf8').replace(/(<\/?)(?:x:)/g, '$1').replace('xmlns:x=', 'xmlns=');
  const sheetData = source.match(/<sheetData>([\s\S]*?)<\/sheetData>/)?.[1];
  const template = sheetData?.match(/<row\b[^>]*\br="6"[^>]*>[\s\S]*?<\/row>/)?.[0];
  if (!template) throw new Error('Excel 模板缺少数据行。');
  const styles = {};
  for (const match of template.matchAll(/<c\b([^>]*)(?:\/>|>[\s\S]*?<\/c>)/g)) { const col = match[1].match(/\br="([A-Z]+)6"/)?.[1]; if (col) styles[col] = match[1].match(/\bs="(\d+)"/)?.[1] || '0'; }
  const prefix = sheetData.replace(/<row\b[^>]*\br="(?:[6-9]|\d{2,})"[^>]*>[\s\S]*?<\/row>/g, '');
  const rows = jobs.map((job, index) => {
    const r = index + 6, values = rowValues(job);
    const titleLines = Math.ceil([...String(job.title || '')].length / 27), fileLines = Math.max(1, (job.files || []).length);
    const height = Math.min(220, Math.max(48, titleLines * 15, fileLines * 15));
    const cells = values.map((value, column) => { const letter = String.fromCharCode(65 + column); const start = `<c r="${letter}${r}" s="${styles[letter] || '0'}"`; return typeof value === 'number' && Number.isFinite(value) ? `${start}><v>${value}</v></c>` : `${start} t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`; }).join('');
    return `<row r="${r}" ht="${height}" customHeight="1">${cells}</row>`;
  }).join('');
  source = source.replace(/<sheetData>[\s\S]*?<\/sheetData>/, `<sheetData>${prefix}${rows}</sheetData>`).replace(/<dimension\b[^>]*\/>/, `<dimension ref="A1:R${jobs.length + 5}"/>`);
  sheet.data = Buffer.from(source);
  for (const entry of entries.filter(e => /^xl\/tables\/table\d+\.xml$/.test(e.name))) {
    let table = entry.data.toString('utf8').replace(/ref="A5:R6"/g, `ref="A5:R${jobs.length + 5}"`);
    if (!table.includes(':autoFilter')) table = table.replace('<x:tableColumns', `<x:autoFilter ref="A5:R${jobs.length + 5}"/><x:tableColumns`);
    entry.data = Buffer.from(table);
  }
  return writeZip(entries);
}
module.exports = { exportXlsx, rowValues, readZip, writeZip };
