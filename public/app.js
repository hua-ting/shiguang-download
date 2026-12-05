const $ = id => document.getElementById(id);
const token = document.querySelector('meta[name="app-token"]').content;
let current, stopped = false, settingsLoaded = false, settingsDirty = false, previewTimer, previewVersion = 0;
const checkedJobs = new Set();
let numberingBusy = false, numberingDirty = false, renumberStart = 1;
let listSignature = '', exporting = false, deleting = false, deleteIds = [], togglingAuto = false, requestingDownload = false;
function notice(text, error = false) { $('notice').textContent = text; $('notice').className = error ? 'error' : ''; }
async function api(action, data = {}) {
  const response = await fetch('/api/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App-Token': token }, body: JSON.stringify(data) });
  const result = await response.json(); if (!response.ok) throw new Error(result.error || '操作失败'); return result;
}
const labels = { queued: '等待识别', resolving: '识别中', ready: '待下载', downloading: '下载中', done: '已保存', failed: '失败' };
function stageLabel(job) { return job.status === 'downloading' ? ({ checking: '检查尺寸', converting: '转换中', copying: '保存中' }[job.processingStage] || '下载中') : labels[job.status]; }
function element(tag, text, className) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; }
function mediaUrl(job, index = 0) { return '/media/' + encodeURIComponent(job.uid) + '/' + index; }
function listOptions() { return { kind: $('filter').value, q: $('search').value.trim(), sort: $('sort').value }; }
function visibleJobs(state) {
  const { kind, q, sort } = listOptions(), query = q.toLocaleLowerCase();
  return state.jobs.filter(j => (kind === 'all' || j.kind === kind) && (!query || [j.title, j.author, j.videoId, j.url].some(v => String(v || '').toLocaleLowerCase().includes(query))))
    .sort((a, b) => (sort === 'newest' ? (b.sequence || 0) - (a.sequence || 0) : sort === 'sequence' ? (a.sequence || 0) - (b.sequence || 0) : (b.stats?.[sort] ?? -1) - (a.stats?.[sort] ?? -1)) || (b.sequence || 0) - (a.sequence || 0));
}
function updateSelection() {
  if (!current) return;
  const visible = visibleJobs(current), ids = new Set(visible.map(j => j.uid));
  for (const id of checkedJobs) if (!ids.has(id)) checkedJobs.delete(id);
  $('select-all').checked = visible.length > 0 && checkedJobs.size === visible.length;
  $('select-all').indeterminate = checkedJobs.size > 0 && checkedJobs.size < visible.length;
  $('select-all').disabled = !visible.length;
  $('selection-count').textContent = `已选 ${checkedJobs.size} / 当前 ${visible.length} 条`;
  $('clear-selection').disabled = !checkedJobs.size;
  $('export-selected').disabled = !checkedJobs.size || exporting;
  $('redownload').disabled = current.busy || !current.paused || current.maintenance || !visible.some(j => checkedJobs.has(j.uid) && j.status === 'done' && j.kind === 'video');
  $('delete-selected').disabled = !checkedJobs.size || deleting || current.busy || !current.paused || current.maintenance || current.verifying;
  const downloadable = visible.filter(j => checkedJobs.has(j.uid) && ['queued', 'resolving', 'ready'].includes(j.status) && !j.downloadRequested).length;
  $('download').hidden = !!current.settings.autoDownload;
  $('download').disabled = !downloadable || requestingDownload || current.maintenance;
  $('download').textContent = downloadable ? `下载所选 ${downloadable} 项 ↓` : '下载所选 ↓';
  for (const row of $('jobs').querySelectorAll('.job')) { const checked = checkedJobs.has(row.dataset.uid); row.classList.toggle('selected', checked); row.querySelector('.job-check').checked = checked; }
}
function timeText(value) { return value ? new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23' }).format(new Date(value)) : '未采集'; }
function metric(value) { return value === null || value === undefined ? '未提供' : Number(value).toLocaleString('zh-CN'); }
function render(state) {
  current = state;
  $('numbering-summary').textContent = '下一条：' + state.nextSequence;
  if (!numberingDirty) $('next-sequence').value = state.nextSequence;
  const numberingBlocked = numberingBusy || state.busy || !state.paused || state.maintenance || state.verifying;
  $('save-next-sequence').disabled = numberingBlocked;
  $('renumber').disabled = numberingBlocked || !state.jobs.length;
  const counts = {}; state.jobs.forEach(j => counts[j.status] = (counts[j.status] || 0) + 1);
  $('count').textContent = state.jobs.length;
  $('total-count').textContent = state.jobs.length;
  $('kind-count').textContent = state.jobs.filter(j => j.kind === 'video').length + ' / ' + state.jobs.filter(j => j.kind === 'images').length;
  $('saved-count').textContent = state.jobs.filter(j => j.status === 'done' && !j.mediaRemoved).length;
  $('ready-count').textContent = counts.ready || 0;
  $('app-status').textContent = state.maintenance ? '正在清理' : state.busy ? '队列运行中' : '本地运行';
  for (const id of ['clear-cache', 'recycle-media']) $(id).disabled = storageBusy || state.maintenance || state.busy || !state.paused || state.verifying;
  $('recycle-media').disabled ||= !visibleJobs(state).some(j => j.files?.length && !j.mediaRemoved);
  $('summary').textContent = `${state.verifying ? '完成验证后点击继续队列' : state.busy ? (state.mode === 'stats' ? '正在采集数据' : state.mode === 'identify' ? '正在识别' : (stageLabel(state.jobs.find(j => j.status === 'downloading') || {status:'downloading'}))) : '等待操作'} · 视频 ${state.jobs.filter(j => j.kind === 'video').length} · 图集 ${state.jobs.filter(j => j.kind === 'images').length} · 待下载 ${counts.ready || 0} · 已保存 ${state.jobs.filter(j => j.status === 'done' && !j.mediaRemoved).length} · 失败 ${counts.failed || 0}`;
  $('pause').disabled = state.paused; $('resume').disabled = !state.paused;
  $('location').textContent = '保存位置：' + state.downloads;
  if (!togglingAuto) $('auto-download').checked = !!state.settings.autoDownload;
  $('auto-download').disabled = togglingAuto || state.maintenance;
  $('auto-label').textContent = state.settings.autoDownload ? '自动下载 · 开' : '自动下载 · 关';
  $('auto-help').textContent = state.settings.autoDownload ? '识别一条，下载一条；包含已有待下载作品，不受列表筛选影响。' : '只识别并采集数据，勾选作品后点击「下载所选」；识别中也可提前勾选。';
  $('add').textContent = state.settings.autoDownload ? '添加并自动下载 →' : '添加并识别 →';
  if (!settingsLoaded) {
    $('directory').value = state.settings.directory; $('video-template').value = state.settings.videoTemplate; $('album-template').value = state.settings.albumTemplate;
    $('save-info').checked = state.settings.saveInfoText === true;
    const output = state.settings.videoOutput || {}; $('resize-enabled').checked = output.enabled === true; $('resize-width').value = output.width || 1080; $('resize-height').value = output.height || 1920; $('resize-mode').value = output.mode || 'pad'; syncVideoOutput();
    for (const token of state.tokens) { const button = element('button', '{' + token + '}'); button.type = 'button'; button.onclick = () => { const field = $('video-template'); field.setRangeText('{' + token + '}', field.selectionStart, field.selectionEnd, 'end'); field.focus(); markDirty(); previewName(); }; $('tokens').append(button); }
    settingsLoaded = true; syncPreset(); previewName();
  }
  const visible = visibleJobs(state);
  $('refresh-stats').disabled = state.busy || !visible.length;
  $('export-xlsx').disabled = !visible.length || exporting;
  updateSelection();
  const withStats = visible.filter(j => j.statsAt).length;
  const missing = visible.filter(j => !j.stats || Object.values(j.stats).some(v => v === null)).length;
  $('data-summary').textContent = `当前 ${visible.length} 条 · 有采集记录 ${withStats} 条 · 指标缺失或未采集 ${missing} 条${state.mode === 'stats' && state.jobs.some(j => ['pending','loading'].includes(j.statsState)) ? ' · 采集中，导出会使用当前已保存的数据' : ''}`;
  const signature = JSON.stringify(visible);
  if (signature === listSignature) return;
  listSignature = signature;
  const list = document.createDocumentFragment();
  visible.forEach((job) => {
    const row = element('article', undefined, 'job');
    row.dataset.uid = job.uid;
    const select = element('label', undefined, 'number job-select');
    const checkbox = element('input', undefined, 'job-check'); checkbox.type = 'checkbox'; checkbox.checked = checkedJobs.has(job.uid); checkbox.setAttribute('aria-label', '选择作品：' + (job.title || job.url));
    checkbox.onchange = () => { if (checkbox.checked) checkedJobs.add(job.uid); else checkedJobs.delete(job.uid); updateSelection(); };
    select.append(checkbox, element('span', String(job.sequence || 0).padStart(2, '0'))); row.append(select); row.classList.toggle('selected', checkedJobs.has(job.uid));
    const content = element('div');
    const title = element('div', job.title || job.url, 'title'); title.title = job.title || job.url; content.append(title);
    const meta = element('div', undefined, 'meta');
    meta.append(element('span', job.kind === 'video' ? '视频' : job.kind === 'images' ? '图集' : '类型待识别', 'kind ' + (job.kind || 'unknown')));
    if (job.author) meta.append(element('span', job.author));
    if (job.quality) meta.append(element('span', job.quality));
    if (job.files?.length && !job.mediaRemoved) meta.append(element('span', (job.files.reduce((n, f) => n + f.size, 0) / 1048576).toFixed(1) + ' MB'));
    const original = element('a', '原作品 ↗'); original.href = job.url; original.target = '_blank'; original.rel = 'noreferrer'; meta.append(original);
    const details = element('button', '作品详情', 'text-button'); details.onclick = () => showDetails(job.uid); meta.append(details);
    if (job.status === 'done' && !job.mediaRemoved && job.files?.length) {
      const preview = element('a', job.kind === 'images' ? '查看第一张 ↗' : '播放文件 ↗'); preview.href = mediaUrl(job); preview.target = '_blank'; meta.append(preview);
      const folder = element('button', '所在文件夹 ↗', 'text-button'); folder.onclick = () => showFolder(job.uid); meta.append(folder);
    }
    content.append(meta, element('div', (job.message || '') + (job.downloadRequested && ['queued', 'resolving', 'ready'].includes(job.status) ? ' · 已加入下载队列' : ''), 'message'));
    const stats = element('div', undefined, 'stats-line');
    for (const [key, label] of [['likes','点赞'],['favorites','收藏'],['comments','评论'],['shares','分享']]) stats.append(element('span', `${label} ${metric(job.stats?.[key])}`));
    content.append(stats);
    const statsNote = job.statsState === 'failed' ? '刷新失败，' + (job.statsAt ? '保留上次数据：' : '') + (job.statsError || '') : job.statsState === 'pending' ? '等待采集' : job.statsState === 'loading' ? '正在采集…' : job.statsState === 'partial' ? '部分指标未提供' : job.statsState === 'unavailable' ? '平台未提供指标' : '';
    content.append(element('div', `采集时间（北京时间）：${timeText(job.statsAt)}${statsNote ? ' · ' + statsNote : ''}`, 'stats-time' + (job.statsState === 'failed' ? ' error' : '')));
    if (job.files?.length) content.append(element('div', job.files[0].path + (job.kind === 'images' ? ` 等 ${job.files.length} 张` : ''), 'filename'));
    if (job.status === 'downloading') { const bar = element('div', undefined, 'bar'); const fill = element('i'); fill.style.width = (job.progress || 0) + '%'; bar.append(fill); content.append(bar); }
    const status = element('div', (job.mediaRemoved && job.status === 'done' ? '文件已清理' : stageLabel(job)) + (job.status === 'downloading' ? ` ${job.progress || 0}%` : ''), 'status ' + (job.mediaRemoved ? 'removed' : job.status));
    if (job.status === 'failed' || (job.status === 'done' && job.mediaRemoved)) { const retry = element('button', job.mediaRemoved ? '重新下载' : '重试', 'secondary'); retry.onclick = () => runAction('retry', { uid: job.uid }); status.append(retry); }
    row.append(content, status); list.append(row);
  }); if (!list.childNodes.length) list.append(element('p', state.jobs.length ? '没有符合筛选条件的作品。' : '暂无作品，粘贴链接开始添加。', 'empty')); $('jobs').replaceChildren(list);
}
async function refresh() { if (stopped) return; try { const r = await fetch('/api/state'); if (!r.ok) throw new Error(); render(await r.json()); window.syncMangaSelects?.(); } catch { notice('本地服务未连接。请重新打开“抖音批量下载.exe”，再刷新页面。', true); } }
async function runAction(action, data) { try { const r = await api(action, data); await refresh(); return r; } catch (e) { notice(e.message, true); } }
$('add').onclick = async () => {
  if (!$('links').value.trim()) return notice('请先粘贴抖音链接。', true);
  if (settingsDirty && !(await saveSettings())) return;
  $('add').disabled = true;
  const result = await runAction('add', { text: $('links').value, start: true });
  if (result) { notice(`新增 ${result.added} 条 · 已有或重复 ${result.duplicate} 条 · 非作品链接 ${result.invalid} 条。${current?.userPaused || current?.verifying ? '队列已暂停，请点击“继续队列”。' : current?.settings.autoDownload ? '识别完成后自动下载，无需再次点击。' : '可勾选需要的作品，点击“下载所选”。'}`); if (result.added) $('links').value = ''; }
  $('add').disabled = false;
};
$('import').onchange = async e => { const file = e.target.files[0]; if (!file) return; if (file.size > 1024 * 1024) return notice('文件超过 1 MB，请分批导入。', true); $('links').value += ($('links').value ? '\n' : '') + await file.text(); notice('已导入，点击添加按钮开始。'); e.target.value = ''; };
$('pause').onclick = () => runAction('pause'); $('resume').onclick = () => runAction('resume'); $('retry').onclick = () => runAction('retry'); $('folder').onclick = () => showFolder();
$('verify').onclick = async () => { $('verify').disabled = true; notice('正在打开独立浏览器窗口，请手动完成页面要求的验证。完成后点击“重试失败”和“继续队列”。'); await runAction('verify'); $('verify').disabled = false; };
$('shutdown').onclick = async () => { if (!confirm('退出会中断当前任务，记录会保留。确定退出？')) return; try { await api('shutdown'); stopped = true; notice('工具已退出。下次双击“抖音批量下载.exe”即可继续。'); } catch (e) { notice(e.message, true); } };
async function showFolder(uid) { notice('正在打开文件夹…'); const r = await runAction('folder', { uid }); if (r) notice('已调用系统文件管理器：' + r.directory); }
function syncPreset() { queueMicrotask(() => window.syncMangaSelects?.()); $('preset').value = [...$('preset').options].some(o => o.value === $('video-template').value) ? $('video-template').value : 'custom'; }
function markDirty() { settingsDirty = true; $('settings-notice').textContent = '有未保存的设置。'; syncPreset(); }
async function previewName() { const version = ++previewVersion; try { const r = await api('name-preview', { template: $('video-template').value, videoOutput: videoOutput() }); if (version === previewVersion) $('name-preview').textContent = '示例：' + r.name; } catch (e) { if (version === previewVersion) $('name-preview').textContent = e.message; } }
for (const id of ['directory', 'video-template', 'album-template']) $(id).oninput = () => { markDirty(); if (id === 'video-template') { clearTimeout(previewTimer); previewTimer = setTimeout(previewName, 250); } };
$('preset').onchange = () => { if ($('preset').value !== 'custom') { $('video-template').value = $('preset').value; markDirty(); previewName(); } else $('video-template').focus(); };
$('browse').onclick = async () => { $('browse').disabled = true; $('settings-notice').textContent = '请选择文件夹；窗口可能位于任务栏中。'; try { const r = await api('select-folder'); if (r.directory) { $('directory').value = r.directory; markDirty(); } else $('settings-notice').textContent = '已取消选择。'; } catch (e) { $('settings-notice').textContent = e.message; } finally { $('browse').disabled = false; } };
async function saveSettings() { try { await api('settings', { directory: $('directory').value, videoTemplate: $('video-template').value, albumTemplate: $('album-template').value, saveInfoText: $('save-info').checked, videoOutput: videoOutput() }); settingsDirty = false; $('settings-notice').textContent = '设置已保存，将用于下一项开始下载的任务。'; await refresh(); return true; } catch (e) { $('settings-notice').textContent = e.message; return false; } }
function videoOutput() { return { enabled: $('resize-enabled').checked, width: Number($('resize-width').value), height: Number($('resize-height').value), mode: $('resize-mode').value }; }
function syncVideoOutput() { queueMicrotask(() => window.syncMangaSelects?.()); const v = videoOutput(); const size = v.width + 'x' + v.height; $('resize-preset').value = [...$('resize-preset').options].some(o => o.value === size) ? size : 'custom'; for (const id of ['resize-preset','resize-width','resize-height','resize-mode']) $(id).disabled = !v.enabled; $('resize-preview').textContent = v.enabled ? '输出：' + v.width + ' × ' + v.height + ' 像素 · 相同尺寸直存，否则转换' : '输出：原始尺寸与编码'; }
for (const id of ['resize-enabled','resize-width','resize-height','resize-mode']) $(id).onchange = () => { markDirty(); syncVideoOutput(); previewName(); };
for (const id of ['resize-width','resize-height']) $(id).oninput = () => { markDirty(); syncVideoOutput(); };
$('resize-preset').onchange = () => { if ($('resize-preset').value !== 'custom') { const [w,h] = $('resize-preset').value.split('x'); $('resize-width').value = w; $('resize-height').value = h; markDirty(); syncVideoOutput(); previewName(); } else $('resize-width').focus(); };
$('redownload').onclick = async () => { const options = { ...listOptions(), uids: [...checkedJobs] }; if (settingsDirty && !(await saveSettings())) return; const r = await runAction('redownload', options); if (r) notice('已将 ' + r.count + ' 个视频加入重新下载队列，将使用当前输出设置，原文件保留。'); };
$('save-settings').onclick = saveSettings;
$('download').onclick = async () => {
  const options = { ...listOptions(), uids: [...checkedJobs] };
  if (!options.uids.length || requestingDownload) return;
  if (settingsDirty && !(await saveSettings())) return;
  requestingDownload = true; updateSelection();
  try { const r = await api('start-download', options); notice(`已将 ${r.count} 项加入下载队列。${current?.userPaused || current?.verifying ? '请点击“继续队列”开始。' : '识别完成后会自动保存所选作品。'}`); }
  catch (e) { notice(e.message, true); }
  finally { requestingDownload = false; await refresh(); }
};
$('auto-download').onchange = async () => {
  const enabled = $('auto-download').checked;
  togglingAuto = true; $('auto-download').disabled = true;
  try {
    if (enabled && settingsDirty && !(await saveSettings())) return;
    await api('auto-download', { enabled });
    notice(enabled ? '自动下载已开启，设置已保存。手动暂停的队列需点击“继续队列”。' : '自动下载已关闭。正在下载的作品会完成，已手动加入的任务会继续，其余作品只识别。');
  } catch (e) { notice(e.message, true); }
  finally { togglingAuto = false; await refresh(); }
};
$('filter').onchange = $('search').oninput = () => { checkedJobs.clear(); if (current) render(current); };
$('sort').onchange = () => { if (current) render(current); };
$('select-all').onchange = () => { if (!current) return; if ($('select-all').checked) visibleJobs(current).forEach(j => checkedJobs.add(j.uid)); else checkedJobs.clear(); updateSelection(); };
$('clear-selection').onclick = () => { checkedJobs.clear(); updateSelection(); };
$('save-info').onchange = markDirty;
$('refresh-stats').onclick = async () => { const r = await runAction('refresh-stats', listOptions()); if (r) notice(`已加入 ${r.count} 条数据采集任务。只刷新数据，不重新下载文件。`); };
async function exportRecords(selectedOnly) {
  const options = { ...listOptions(), ...(selectedOnly ? { uids: [...checkedJobs] } : {}) };
  if (selectedOnly && !options.uids.length) return;
  if (settingsDirty && !(await saveSettings())) return;
  exporting = true; $('export-xlsx').disabled = true; updateSelection(); $('export-result').textContent = '正在导出…';
  try { const r = await api('export-xlsx', options); $('export-result').textContent = `已导出${selectedOnly ? '所选' : '当前列表'} ${r.count} 条：${r.file}`; $('reports-folder').hidden = false; }
  catch (e) { $('export-result').textContent = '导出失败：' + e.message; }
  finally { exporting = false; if (current) render(current); }
}
$('export-xlsx').onclick = () => exportRecords(false);
$('export-selected').onclick = () => exportRecords(true);
$('delete-selected').onclick = () => {
  deleteIds = [...checkedJobs]; if (!deleteIds.length) return;
  $('delete-description').textContent = `将删除所选的 ${deleteIds.length} 条作品记录及其互动数据，未勾选的记录会保留。此操作不能撤销，请先导出需要的数据。`;
  $('delete-error').textContent = ''; $('delete-dialog').showModal();
};
$('delete-cancel').onclick = () => $('delete-dialog').close();
$('delete-dialog').oncancel = e => { if (deleting) e.preventDefault(); };
$('delete-confirm').onclick = async () => {
  deleting = true; $('delete-confirm').disabled = true; $('delete-cancel').disabled = true; updateSelection();
  try { const r = await api('delete-records', { uids: deleteIds }); deleteIds.forEach(id => checkedJobs.delete(id)); $('delete-dialog').close(); $('selection-notice').textContent = `已删除 ${r.count} 条记录，下载文件和已导出的表格保留。${r.resetSequence ? '已清空全部记录，下一条序号从 1 开始。' : ''}`; if ($('storage-panel').open) scanStorage(); }
  catch (e) { $('delete-error').textContent = e.message; }
  finally { deleting = false; $('delete-confirm').disabled = false; $('delete-cancel').disabled = false; await refresh(); }
};
$('reports-folder').onclick = async () => { const r = await runAction('reports-folder'); if (r) $('export-result').textContent = '报表位置：' + r.directory; };
async function showDetails(uid) { try { const r = await fetch('/api/details?uid=' + encodeURIComponent(uid)); if (!r.ok) throw new Error('无法读取作品详情。'); $('details-content').textContent = await r.text(); $('details-dialog').showModal(); } catch (e) { notice(e.message, true); } }
$('details-close').onclick = () => $('details-dialog').close();
let storageBusy = false, recycleToken = null;
function sizeText(bytes) { if (bytes < 1024) return bytes + ' B'; if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB'; if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB'; return (bytes / 1073741824).toFixed(2) + ' GB'; }
function showStorage(s) { $('cache-size').textContent = sizeText(s.cacheBytes); $('media-size').textContent = sizeText(s.mediaBytes); $('media-count').textContent = '共 ' + s.mediaFiles + ' 个文件。清理范围跟随下方列表的搜索与类型筛选。'; }
async function scanStorage() { $('scan-storage').disabled = true; try { const r = await fetch('/api/storage'); if (!r.ok) throw new Error('读取空间占用失败'); showStorage(await r.json()); } catch (e) { $('storage-notice').textContent = e.message; } finally { $('scan-storage').disabled = false; } }
$('storage-panel').ontoggle = () => { if ($('storage-panel').open) scanStorage(); };
$('scan-storage').onclick = scanStorage;
$('clear-cache').onclick = async () => {
  storageBusy = true; if (current) render(current); $('storage-notice').textContent = '正在清理临时缓存…';
  try { const r = await api('clear-cache'); showStorage(r.storage); $('storage-notice').textContent = '已清除 ' + r.files + ' 个缓存文件，释放 ' + sizeText(r.bytes) + '。下载文件和数据记录已保留。' + (r.skipped ? ' 有 ' + r.skipped + ' 个文件暂无法清理，请稍后重试。' : ''); }
  catch (e) { $('storage-notice').textContent = e.message; } finally { storageBusy = false; await refresh(); }
};
$('recycle-media').onclick = async () => {
  try { const r = await api('recycle-preview', listOptions()); if (!r.files) { $('storage-notice').textContent = '当前列表没有可清理的下载文件。'; return; } recycleToken = r.token; $('recycle-description').textContent = '即将移入回收站：' + r.files + ' 个文件，共 ' + sizeText(r.bytes) + '。'; $('recycle-roots').textContent = r.roots.join('\n'); $('recycle-error').textContent = ''; $('recycle-dialog').showModal(); }
  catch (e) { $('storage-notice').textContent = e.message; }
};
$('recycle-cancel').onclick = () => $('recycle-dialog').close();
$('recycle-dialog').onclose = () => { recycleToken = null; };
$('recycle-dialog').oncancel = e => { if (storageBusy) e.preventDefault(); };
$('recycle-confirm').onclick = async () => {
  storageBusy = true; $('recycle-confirm').disabled = true; $('recycle-cancel').disabled = true; $('recycle-error').textContent = ''; if (current) render(current);
  try { const r = await api('recycle-media', { token: recycleToken }); showStorage(r.storage); $('storage-notice').textContent = '已将 ' + r.files + ' 个文件（' + sizeText(r.bytes) + '）移入回收站，作品数据已保留。' + (r.skipped ? ' 跳过 ' + r.skipped + ' 个文件（文件已变动、被占用或位置不支持回收站）。' : ''); $('recycle-dialog').close(); }
  catch (e) { $('recycle-error').textContent = e.message; }
  finally { storageBusy = false; $('recycle-confirm').disabled = false; $('recycle-cancel').disabled = false; await refresh(); }
};
$('next-sequence').oninput = () => { numberingDirty = true; };
function sequenceInput(id) { const value = Number($(id).value); if (!Number.isSafeInteger(value) || value < 1 || value > 999999999) throw new Error('请输入 1～999999999 的整数。'); return value; }
$('save-next-sequence').onclick = async () => {
  numberingBusy = true; if (current) render(current);
  try { const r = await api('numbering', { action: 'next', start: sequenceInput('next-sequence') }); numberingDirty = false; $('numbering-notice').textContent = '已保存，下一条新作品从 ' + r.nextSequence + ' 开始。'; }
  catch (e) { $('numbering-notice').textContent = e.message; }
  finally { numberingBusy = false; await refresh(); }
};
$('renumber').onclick = () => {
  try { renumberStart = sequenceInput('renumber-start'); $('numbering-description').textContent = '将全部 ' + current.jobs.length + ' 条记录从 ' + renumberStart + ' 开始连续编号。'; $('numbering-error').textContent = ''; $('numbering-dialog').showModal(); }
  catch (e) { $('numbering-notice').textContent = e.message; }
};
$('numbering-cancel').onclick = () => $('numbering-dialog').close();
$('numbering-dialog').oncancel = e => { if (numberingBusy) e.preventDefault(); };
$('numbering-confirm').onclick = async () => {
  numberingBusy = true; $('numbering-confirm').disabled = true; $('numbering-cancel').disabled = true;
  try { const r = await api('numbering', { action: 'renumber', start: renumberStart }); numberingDirty = false; $('numbering-dialog').close(); $('numbering-notice').textContent = '已重新编号 ' + r.count + ' 条记录，下一条序号为 ' + r.nextSequence + '。'; await previewName(); }
  catch (e) { $('numbering-error').textContent = e.message; }
  finally { numberingBusy = false; $('numbering-confirm').disabled = false; $('numbering-cancel').disabled = false; await refresh(); }
};
refresh(); setInterval(refresh, 1500);
