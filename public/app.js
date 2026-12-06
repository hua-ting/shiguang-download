const $ = id => document.getElementById(id);
const token = document.querySelector('meta[name="app-token"]').content;
let current, stopped = false, settingsLoaded = false, settingsDirty = false, previewTimer, previewVersion = 0;
const checkedJobs = new Set();
let numberingBusy = false, numberingDirty = false, renumberStart = 1;
let listSignature = '', exporting = false, deleting = false, deleteIds = [], togglingAuto = false, requestingDownload = false;
let statusFilter = 'all', queueActionPending = false;
function notice(text, error = false) { $('notice').textContent = text; $('notice').className = error ? 'error' : ''; }
async function api(action, data = {}) {
  const response = await fetch('/api/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App-Token': token }, body: JSON.stringify(data) });
  const result = await response.json(); if (!response.ok) throw new Error(result.error || '操作失败'); return result;
}
const labels = { queued: '等待识别', resolving: '识别中', ready: '待下载', downloading: '下载中', done: '已保存', failed: '失败' };
function stageLabel(job) { return job.status === 'downloading' ? ({ checking: '检查尺寸', converting: '转换中', copying: '保存中' }[job.processingStage] || '下载中') : labels[job.status]; }
function element(tag, text, className) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; }
function uiIcon(name) {
  const paths = {
    likes: ['M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z'],
    favorites: ['m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z'],
    comments: ['M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 21l2.1-5.4A8.5 8.5 0 1 1 21 11.5Z'],
    shares: ['M7 17 17 7M7 7h10v10'],
    delete: ['M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6']
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', width: '14', height: '14', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(key, value);
  for (const d of paths[name]) { const path = document.createElementNS(svg.namespaceURI, 'path'); path.setAttribute('d', d); svg.append(path); }
  return svg;
}
function showToast(text, type = 'success') {
  const region = $('toast-region');
  const toast = element('div', undefined, 'app-toast ' + type);
  const message = element('span', text);
  const close = element('button', '×', 'toast-close');
  close.type = 'button'; close.setAttribute('aria-label', '关闭提示');
  let timer;
  const remove = () => { clearTimeout(timer); toast.remove(); };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(remove, type === 'error' ? 7000 : 4000); };
  close.onclick = remove;
  toast.onmouseenter = toast.onfocusin = () => clearTimeout(timer);
  toast.onmouseleave = toast.onfocusout = schedule;
  toast.append(message, close);
  while (region.children.length >= 3) region.firstElementChild.remove();
  region.append(toast); schedule();
}
let downloadStatusCollapsed = false, downloadStatusFocusUid = '';
let observedDownloads = new Set();
function updateDownloadStatus(state) {
  const finished = state.jobs.filter(j => observedDownloads.has(j.uid) && j.status === 'done');
  const failed = state.jobs.filter(j => observedDownloads.has(j.uid) && j.status === 'failed');
  if (finished.length) showToast(`已保存 ${finished.length} 项作品，可在列表中查看`);
  if (failed.length) showToast(`${failed.length} 项下载未完成，请查看作品列表中的原因`, 'error');
  observedDownloads = new Set(state.jobs.filter(j => j.status === 'downloading').map(j => j.uid));
  const job = state.jobs.find(j => j.status === 'downloading')
    || (state.busy && state.jobs.find(j => state.mode === 'stats' ? j.statsState === 'loading' : j.status === 'resolving'));
  const show = !!job;
  $('download-status').hidden = !show;
  $('download-status').classList.toggle('is-collapsed', downloadStatusCollapsed);
  document.body.classList.toggle('has-download-status', show);
  document.body.classList.toggle('has-compact-status', show && downloadStatusCollapsed);
  if (!show) return;
  downloadStatusFocusUid = job.uid;
  // The engine reports overall task progress, including resize work, not just transferred bytes.
  const progress = job.status === 'downloading' && Number.isFinite(job.progress) && job.progress > 0
    && !state.verifying ? Math.min(100, Math.max(0, Math.round(job.progress))) : null;
  const stage = state.verifying ? '请在浏览器中完成验证，再继续队列'
    : state.mode === 'stats' ? '正在采集互动数据'
    : job.status === 'resolving' ? '正在识别链接'
    : job.processingStage === 'copying' ? '尺寸符合，直接保存'
    : job.message || stageLabel(job);
  const setText = (id, value) => { if ($(id).textContent !== value) $(id).textContent = value; };
  setText('download-status-title', job.title || '正在读取作品信息');
  $('download-status-title').title = job.title || job.url;
  const shortStage = state.verifying ? '等待浏览器验证' : state.mode === 'stats' ? '采集数据中'
    : job.status === 'downloading' && job.kind === 'images' ? '保存图集中' : stageLabel(job);
  setText('download-status-stage', downloadStatusCollapsed ? shortStage : stage);
  $('download-status-stage').title = stage;
  setText('download-status-percent', progress === null ? '' : `${progress}%`);
  const bar = $('download-status-fill').parentElement;
  bar.classList.toggle('indeterminate', progress === null);
  if (progress === null) bar.removeAttribute('aria-valuenow');
  else bar.setAttribute('aria-valuenow', String(progress));
  bar.setAttribute('aria-valuetext', stage + (progress === null ? '' : `，任务进度 ${progress}%`));
  $('download-status-fill').style.width = progress === null ? '' : progress + '%';
  const pending = state.jobs.filter(j => ['queued', 'resolving'].includes(j.status)
    || (j.status === 'ready' && (state.settings.autoDownload || j.downloadRequested)) || j.statsState === 'pending').length;
  setText('download-status-summary', state.userPaused ? '当前任务结束后暂停' : `队列待处理 ${pending} 项`);
}
$('download-status-dismiss').onclick = () => {
  downloadStatusCollapsed = !downloadStatusCollapsed;
  const button = $('download-status-dismiss');
  button.textContent = downloadStatusCollapsed ? '展开' : '收起';
  button.setAttribute('aria-label', downloadStatusCollapsed ? '展开下载状态' : '收起下载状态');
  button.setAttribute('aria-expanded', String(!downloadStatusCollapsed));
  if (current) updateDownloadStatus(current);
};
$('download-status-focus').onclick = () => {
  if (!current) return;
  if (!visibleJobs(current).some(j => j.uid === downloadStatusFocusUid)) {
    statusFilter = 'all'; $('filter').value = 'all'; $('search').value = ''; checkedJobs.clear(); render(current); window.syncMangaSelects?.();
  }
  const row = [...$('jobs').querySelectorAll('.job')].find(e => e.dataset.uid === downloadStatusFocusUid);
  if (row) { row.tabIndex = -1; row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); }
};
function mediaUrl(job, index = 0) { return '/media/' + encodeURIComponent(job.uid) + '/' + index; }
function matchesStatus(job) { return statusFilter === 'all' || (job.status === statusFilter && (statusFilter !== 'done' || !job.mediaRemoved)); }
function listOptions() {
  return { kind: $('filter').value, q: $('search').value.trim(), sort: $('sort').value,
    ...(statusFilter !== 'all' && current ? { uids: current.jobs.filter(matchesStatus).map(j => j.uid) } : {}) };
}
function visibleJobs(state) {
  const { kind, q, sort } = listOptions(), query = q.toLocaleLowerCase();
  return state.jobs.filter(j => matchesStatus(j) && (kind === 'all' || j.kind === kind) && (!query || [j.title, j.author, j.videoId, j.url].some(v => String(v || '').toLocaleLowerCase().includes(query))))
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
  $('batch-actions').hidden = checkedJobs.size === 0;
  $('visible-count').textContent = `当前 ${visible.length} 条`;
  $('clear-selection').disabled = !checkedJobs.size;
  $('export-selected').disabled = !checkedJobs.size || exporting;
  $('redownload').disabled = current.busy || !current.paused || current.maintenance || !visible.some(j => checkedJobs.has(j.uid) && j.status === 'done' && j.kind === 'video');
  $('delete-selected').disabled = !checkedJobs.size || deleting || current.busy || !current.paused || current.maintenance || current.verifying;
  const downloadable = visible.filter(j => checkedJobs.has(j.uid) && ['queued', 'resolving', 'ready'].includes(j.status) && !j.downloadRequested).length;
  $('download').hidden = !!current.settings.autoDownload;
  $('download').disabled = !downloadable || requestingDownload || current.maintenance;
  $('download').textContent = downloadable ? `下载所选 ${downloadable} 项 ↓` : '下载所选 ↓';
  for (const row of $('jobs').querySelectorAll('.job')) { const checked = checkedJobs.has(row.dataset.uid); row.classList.toggle('selected', checked); row.querySelector('.job-check').checked = checked; row.querySelector('.row-delete').disabled = deletionBlocked(); }
}
function timeText(value) { return value ? new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23' }).format(new Date(value)) : '未采集'; }
function metric(value) { return value === null || value === undefined ? '未提供' : Number(value).toLocaleString('zh-CN'); }
function render(state) {
  current = state;
  updateDownloadStatus(state);
  $('numbering-summary').textContent = '下一条：' + state.nextSequence;
  if (!numberingDirty) $('next-sequence').value = state.nextSequence;
  const numberingBlocked = numberingBusy || state.busy || !state.paused || state.maintenance || state.verifying;
  $('save-next-sequence').disabled = numberingBlocked;
  $('renumber').disabled = numberingBlocked || !state.jobs.length;
  const counts = {}; state.jobs.forEach(j => counts[j.status] = (counts[j.status] || 0) + 1);
  $('count').textContent = state.jobs.length;
  $('total-count').textContent = state.jobs.length;
  $('kind-count').textContent = '视频 ' + state.jobs.filter(j => j.kind === 'video').length + ' · 图集 ' + state.jobs.filter(j => j.kind === 'images').length;
  $('saved-count').textContent = state.jobs.filter(j => j.status === 'done' && !j.mediaRemoved).length;
  $('ready-count').textContent = counts.ready || 0;
  $('failed-count').textContent = counts.failed || 0;
  document.querySelectorAll('[data-status-filter]').forEach(button => { const selected = button.dataset.statusFilter === statusFilter; button.classList.toggle('is-active', selected); button.setAttribute('aria-pressed', String(selected)); });
  $('app-status').textContent = state.maintenance ? '正在清理' : state.busy ? '队列运行中' : '本地运行';
  for (const id of ['clear-cache', 'recycle-media']) $(id).disabled = storageBusy || state.maintenance || state.busy || !state.paused || state.verifying;
  $('recycle-media').disabled ||= !visibleJobs(state).some(j => j.files?.length && !j.mediaRemoved);
  $('summary').textContent = `${state.verifying ? '完成验证后点击继续队列' : state.busy ? (state.mode === 'stats' ? '正在采集数据' : state.mode === 'identify' ? '正在识别' : (stageLabel(state.jobs.find(j => j.status === 'downloading') || {status:'downloading'}))) : '等待操作'} · 视频 ${state.jobs.filter(j => j.kind === 'video').length} · 图集 ${state.jobs.filter(j => j.kind === 'images').length} · 待下载 ${counts.ready || 0} · 已保存 ${state.jobs.filter(j => j.status === 'done' && !j.mediaRemoved).length} · 失败 ${counts.failed || 0}`;
  const queueHasWork = state.verifying || state.busy || state.jobs.some(j => ['queued', 'resolving', 'downloading'].includes(j.status) || ['pending', 'loading'].includes(j.statsState) || (j.status === 'ready' && (state.settings.autoDownload || j.downloadRequested)));
  $('queue-toggle').disabled = queueActionPending || state.maintenance || !queueHasWork;
  $('queue-label').textContent = state.paused ? '继续队列' : '暂停队列';
  $('queue-icon').textContent = state.paused ? '▷' : 'Ⅱ';
  $('queue-toggle').dataset.tooltip = state.paused ? '继续队列；完成浏览器验证后也可点击这里恢复。' : '暂停后续任务，当前作品会继续处理完成。';
  $('retry').disabled = !state.jobs.some(j => j.status === 'failed' || (j.status === 'done' && j.mediaRemoved)) || state.maintenance;
  $('location').textContent = '保存位置：' + state.downloads;
  if (!togglingAuto) $('auto-download').checked = !!state.settings.autoDownload;
  $('auto-download').disabled = togglingAuto || state.maintenance;
  $('auto-label').textContent = state.settings.autoDownload ? '自动下载 · 开' : '自动下载 · 关';
  $('auto-help').textContent = state.settings.autoDownload ? '识别后自动下载，包含已有待下载作品。' : '只识别并采集数据；勾选后点击「下载所选」。';
  $('add-label').textContent = state.settings.autoDownload ? '添加并自动下载' : '添加并识别';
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
  $('data-summary').textContent = `当前 ${visible.length} 条 · 已采集 ${withStats} 条${missing ? ` · 数据不全 ${missing} 条` : ''}${state.mode === 'stats' && state.jobs.some(j => ['pending','loading'].includes(j.statsState)) ? ' · 正在更新' : ''}`;
  const signature = JSON.stringify(visible);
  if (signature === listSignature) return;
  listSignature = signature;
  const list = document.createDocumentFragment();
  visible.forEach((job) => {
    const row = element('article', undefined, 'job');
    row.dataset.uid = job.uid;
    row.classList.toggle('is-failed', job.status === 'failed');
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
    for (const [key, label] of [['likes','点赞'],['favorites','收藏'],['comments','评论'],['shares','分享']]) {
      const item = element('span', undefined, 'metric'); item.setAttribute('aria-label', `${label} ${metric(job.stats?.[key])}`);
      item.dataset.tooltip = `${label} ${metric(job.stats?.[key])}`;
      item.append(uiIcon(key), element('span', metric(job.stats?.[key]))); stats.append(item);
    }
    content.append(stats);
    const statsNote = job.statsState === 'failed' ? '刷新失败，' + (job.statsAt ? '保留上次数据：' : '') + (job.statsError || '') : job.statsState === 'pending' ? '等待采集' : job.statsState === 'loading' ? '正在采集…' : job.statsState === 'partial' ? '部分指标未提供' : job.statsState === 'unavailable' ? '平台未提供指标' : '';
    const dataInfo = `采集时间（北京时间）：${timeText(job.statsAt)}${statsNote ? ' · ' + statsNote : ''}。未提供的指标不等于 0。`;
    stats.dataset.tooltip = dataInfo; stats.tabIndex = 0;
    details.dataset.tooltip = dataInfo + (job.files?.length ? ` 文件：${job.files[0].path}` : '');
    if (['failed', 'pending', 'loading'].includes(job.statsState)) content.append(element('div', statsNote, 'stats-time' + (job.statsState === 'failed' ? ' error' : '')));
    if (job.status === 'downloading') { const bar = element('div', undefined, 'bar'); const fill = element('i'); fill.style.width = (job.progress || 0) + '%'; bar.append(fill); content.append(bar); }
    const status = element('div', undefined, 'status ' + (job.mediaRemoved ? 'removed' : job.status));
    status.append(element('span', (job.mediaRemoved && job.status === 'done' ? '文件已清理' : stageLabel(job)) + (job.status === 'downloading' && job.progress > 0 ? ` ${job.progress}%` : ''), 'status-pill'));
    if (job.status === 'failed' || (job.status === 'done' && job.mediaRemoved)) { const retry = element('button', job.mediaRemoved ? '重新下载' : '重试', 'secondary'); retry.onclick = () => runAction('retry', { uid: job.uid }); status.append(retry); }
    const remove = element('button', undefined, 'text-button row-delete'); remove.type = 'button'; remove.setAttribute('aria-label', '删除记录：' + (job.title || job.url)); remove.dataset.tooltip = '删除此记录，下载文件保留'; remove.append(uiIcon('delete')); remove.disabled = deletionBlocked(); remove.onclick = () => openDelete([job.uid]); status.append(remove);
    row.append(content, status); list.append(row);
  }); if (!list.childNodes.length) list.append(element('p', state.jobs.length ? '没有符合筛选条件的作品。' : '暂无作品，粘贴链接开始添加。', 'empty')); $('jobs').replaceChildren(list);
}
async function refresh() { if (stopped) return; try { const r = await fetch('/api/state'); if (!r.ok) throw new Error(); render(await r.json()); window.syncMangaSelects?.(); } catch { $('download-status').hidden = true; document.body.classList.remove('has-download-status'); notice('本地服务未连接。请重新打开“抖音批量下载.exe”，再刷新页面。', true); } }
async function runAction(action, data) { try { const r = await api(action, data); await refresh(); return r; } catch (e) { notice(e.message, true); showToast(e.message, 'error'); } }
$('add').onclick = async () => {
  if (!$('links').value.trim()) return notice('请先粘贴抖音链接。', true);
  if (settingsDirty && !(await saveSettings())) return;
  $('add').disabled = true;
  const result = await runAction('add', { text: $('links').value, start: true });
  if (result) showToast(result.added ? `已添加 ${result.added} 条作品` : '没有新增作品，请检查重复或无效链接', result.added ? 'success' : 'info');
  if (result) { notice(`新增 ${result.added} 条 · 已有或重复 ${result.duplicate} 条 · 非作品链接 ${result.invalid} 条。${current?.userPaused || current?.verifying ? '队列已暂停，请点击“继续队列”。' : current?.settings.autoDownload ? '识别完成后自动下载，无需再次点击。' : '可勾选需要的作品，点击“下载所选”。'}`); if (result.added) $('links').value = ''; }
  $('add').disabled = false;
};
$('import').onchange = async e => { const file = e.target.files[0]; if (!file) return; if (file.size > 1024 * 1024) return notice('文件超过 1 MB，请分批导入。', true); $('links').value += ($('links').value ? '\n' : '') + await file.text(); notice('已导入，点击添加按钮开始。'); e.target.value = ''; };
$('queue-toggle').onclick = async () => {
  if (!current || queueActionPending) return;
  const action = current.paused ? 'resume' : 'pause'; queueActionPending = true; render(current);
  try { await runAction(action); } finally { queueActionPending = false; if (current) render(current); }
};
$('retry').onclick = () => runAction('retry'); $('folder').onclick = () => showFolder();
$('paste-links').onclick = async () => {
  $('paste-links').disabled = true;
  try { const text = await navigator.clipboard.readText(); if (text.trim()) { $('links').value += ($('links').value.trim() ? '\n' : '') + text; $('links').focus(); } else showToast('剪贴板中没有文字', 'info'); }
  catch { notice('无法读取剪贴板，请在输入框中按 Ctrl+V 粘贴。', true); $('links').focus(); }
  finally { $('paste-links').disabled = false; }
};
$('clear-links').onclick = () => { $('links').value = ''; $('links').focus(); };
document.querySelectorAll('[data-status-filter]').forEach(button => { button.onclick = () => { statusFilter = button.dataset.statusFilter; checkedJobs.clear(); if (current) render(current); }; });
document.addEventListener('click', e => { if (!$('header-more').contains(e.target) || e.target.closest('.more-actions button, .more-actions a')) $('header-more').open = false; });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('header-more').open) { $('header-more').open = false; $('header-more').querySelector('summary').focus(); } });
$('verify').onclick = async () => { $('verify').disabled = true; notice('正在打开独立浏览器窗口，请手动完成页面要求的验证。完成后点击“重试失败”和“继续队列”。'); await runAction('verify'); $('verify').disabled = false; };
$('shutdown').onclick = async () => { if (!confirm('退出会中断当前任务，记录会保留。确定退出？')) return; try { await api('shutdown'); stopped = true; notice('工具已退出。下次双击“抖音批量下载.exe”即可继续。'); } catch (e) { notice(e.message, true); } };
async function showFolder(uid) { notice('正在打开文件夹…'); const r = await runAction('folder', { uid }); if (r) notice('已调用系统文件管理器：' + r.directory); }
function syncPreset() { queueMicrotask(() => window.syncMangaSelects?.()); $('preset').value = [...$('preset').options].some(o => o.value === $('video-template').value) ? $('video-template').value : 'custom'; }
function markDirty() { settingsDirty = true; $('settings-notice').textContent = '有未保存的设置。'; syncPreset(); }
async function previewName() { const version = ++previewVersion; try { const r = await api('name-preview', { template: $('video-template').value, videoOutput: videoOutput() }); if (version === previewVersion) $('name-preview').textContent = '示例：' + r.name; } catch (e) { if (version === previewVersion) $('name-preview').textContent = e.message; } }
for (const id of ['directory', 'video-template', 'album-template']) $(id).oninput = () => { markDirty(); if (id === 'video-template') { clearTimeout(previewTimer); previewTimer = setTimeout(previewName, 250); } };
$('preset').onchange = () => { if ($('preset').value !== 'custom') { $('video-template').value = $('preset').value; markDirty(); previewName(); } else $('video-template').focus(); };
$('browse').onclick = async () => { $('browse').disabled = true; $('settings-notice').textContent = '请选择文件夹；窗口可能位于任务栏中。'; try { const r = await api('select-folder'); if (r.directory) { $('directory').value = r.directory; markDirty(); } else $('settings-notice').textContent = '已取消选择。'; } catch (e) { $('settings-notice').textContent = e.message; } finally { $('browse').disabled = false; } };
async function saveSettings() { try { await api('settings', { directory: $('directory').value, videoTemplate: $('video-template').value, albumTemplate: $('album-template').value, saveInfoText: $('save-info').checked, videoOutput: videoOutput() }); settingsDirty = false; $('settings-notice').textContent = '设置已保存，将用于下一项开始下载的任务。'; showToast('设置已保存，将用于下一项下载任务'); await refresh(); return true; } catch (e) { $('settings-notice').textContent = e.message; showToast(e.message, 'error'); return false; } }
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
    showToast(enabled ? '自动下载已开启' : '自动下载已关闭', 'info');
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
  try { const r = await api('export-xlsx', options); $('export-result').textContent = `已导出${selectedOnly ? '所选' : '当前列表'} ${r.count} 条：${r.file}`; $('reports-folder').hidden = false; showToast(`已导出 ${r.count} 条数据到 Excel`); }
  catch (e) { $('export-result').textContent = '导出失败：' + e.message; showToast('导出失败：' + e.message, 'error'); }
  finally { exporting = false; if (current) render(current); }
}
$('export-xlsx').onclick = () => exportRecords(false);
$('export-selected').onclick = () => exportRecords(true);
function deletionBlocked() { return !current || deleting || current.busy || !current.paused || current.maintenance || current.verifying; }
function openDelete(ids) {
  if (deletionBlocked()) return;
  deleteIds = [...ids]; if (!deleteIds.length) return;
  $('delete-description').textContent = `将删除所选的 ${deleteIds.length} 条作品记录及其互动数据，未勾选的记录会保留。此操作不能撤销，请先导出需要的数据。`;
  $('delete-error').textContent = ''; $('delete-dialog').showModal();
}
$('delete-selected').onclick = () => openDelete([...checkedJobs]);
$('delete-cancel').onclick = () => $('delete-dialog').close();
$('delete-dialog').oncancel = e => { if (deleting) e.preventDefault(); };
$('delete-confirm').onclick = async () => {
  deleting = true; $('delete-confirm').disabled = true; $('delete-cancel').disabled = true; updateSelection();
  try { const r = await api('delete-records', { uids: deleteIds }); deleteIds.forEach(id => checkedJobs.delete(id)); $('delete-dialog').close(); $('selection-notice').textContent = `已删除 ${r.count} 条记录，下载文件和已导出的表格保留。${r.resetSequence ? '已清空全部记录，下一条序号从 1 开始。' : ''}`; showToast(`已删除 ${r.count} 条记录，下载文件保留`); if ($('storage-panel').open) scanStorage(); }
  catch (e) { $('delete-error').textContent = e.message; }
  finally { deleting = false; $('delete-confirm').disabled = false; $('delete-cancel').disabled = false; await refresh(); }
};
$('reports-folder').onclick = async () => { const r = await runAction('reports-folder'); if (r) $('export-result').textContent = '报表位置：' + r.directory; };
async function showDetails(uid) { try { const r = await fetch('/api/details?uid=' + encodeURIComponent(uid)); if (!r.ok) throw new Error('无法读取作品详情。'); $('details-content').textContent = await r.text(); $('details-dialog').showModal(); } catch (e) { notice(e.message, true); } }
$('details-close').onclick = () => $('details-dialog').close();
let storageBusy = false, recycleToken = null;
function sizeText(bytes) { if (bytes < 1024) return bytes + ' B'; if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB'; if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB'; return (bytes / 1073741824).toFixed(2) + ' GB'; }
function showStorage(s) { $('cache-size').textContent = sizeText(s.cacheBytes); $('media-size').textContent = sizeText(s.mediaBytes); $('media-count').textContent = s.mediaFiles + ' 个文件'; }
async function scanStorage() { $('scan-storage').disabled = true; try { const r = await fetch('/api/storage'); if (!r.ok) throw new Error('读取空间占用失败'); showStorage(await r.json()); } catch (e) { $('storage-notice').textContent = e.message; } finally { $('scan-storage').disabled = false; } }
$('storage-panel').ontoggle = () => { if ($('storage-panel').open) scanStorage(); };
$('scan-storage').onclick = scanStorage;
$('clear-cache').onclick = async () => {
  storageBusy = true; if (current) render(current); $('storage-notice').textContent = '正在清理临时缓存…';
  try { const r = await api('clear-cache'); showStorage(r.storage); $('storage-notice').textContent = '已清除 ' + r.files + ' 个缓存文件，释放 ' + sizeText(r.bytes) + '。下载文件和数据记录已保留。' + (r.skipped ? ' 有 ' + r.skipped + ' 个文件暂无法清理，请稍后重试。' : ''); showToast(`缓存清理完成，释放 ${sizeText(r.bytes)}` + (r.skipped ? '，部分文件已跳过' : ''), r.skipped ? 'info' : 'success'); }
  catch (e) { $('storage-notice').textContent = e.message; showToast(e.message, 'error'); } finally { storageBusy = false; await refresh(); }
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
  try { const r = await api('numbering', { action: 'next', start: sequenceInput('next-sequence') }); numberingDirty = false; $('numbering-notice').textContent = '已保存，下一条新作品从 ' + r.nextSequence + ' 开始。'; showToast('起始序号已保存'); }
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
  try { const r = await api('numbering', { action: 'renumber', start: renumberStart }); numberingDirty = false; $('numbering-dialog').close(); $('numbering-notice').textContent = '已重新编号 ' + r.count + ' 条记录，下一条序号为 ' + r.nextSequence + '。'; showToast(`已重新编号 ${r.count} 条记录`); await previewName(); }
  catch (e) { $('numbering-error').textContent = e.message; }
  finally { numberingBusy = false; $('numbering-confirm').disabled = false; $('numbering-cancel').disabled = false; await refresh(); }
};
// Shared contextual help: hover and keyboard focus, with a top-layer surface to avoid clipping.
(() => {
  const tip = $('ui-tooltip');
  let active = null, timer, hideTimer;
  const hasTip = e => e && (e.dataset.tooltip || e.dataset.tooltipSource);
  function targetFor(node) {
    if (!(node instanceof Element)) return null;
    const direct = node.closest('[data-tooltip], [data-tooltip-source]');
    if (direct) return { anchor: direct, source: direct };
    const select = node.closest('.manga-select')?.querySelector('select');
    if (hasTip(select)) return { anchor: select.parentElement.querySelector('.manga-select-trigger'), source: select };
    const label = node.closest('label'), control = label?.control;
    return hasTip(control) ? { anchor: label, source: control } : null;
  }
  function hide() {
    clearTimeout(timer); clearTimeout(hideTimer);
    if (active) {
      const ids = (active.anchor.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== tip.id);
      if (ids.length) active.anchor.setAttribute('aria-describedby', ids.join(' '));
      else active.anchor.removeAttribute('aria-describedby');
    }
    if (tip.matches(':popover-open')) tip.hidePopover();
    tip.hidden = true; active = null;
  }
  function show(target) {
    if (!target.anchor.isConnected) return;
    const text = [target.source.dataset.tooltip, $(target.source.dataset.tooltipSource)?.textContent].filter(Boolean).join('\n');
    if (!text) return;
    active = target; tip.textContent = text; tip.hidden = false;
    tip.style.left = '0px'; tip.style.top = '0px';
    if (tip.showPopover && !tip.matches(':popover-open')) tip.showPopover();
    const ids = new Set((target.anchor.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
    ids.add(tip.id); target.anchor.setAttribute('aria-describedby', [...ids].join(' '));
    const rect = target.anchor.getBoundingClientRect(), box = tip.getBoundingClientRect();
    const left = Math.max(8, Math.min(innerWidth - box.width - 8, rect.left + (rect.width - box.width) / 2));
    const above = rect.top - box.height - 10 >= 8;
    tip.dataset.placement = above ? 'top' : 'bottom';
    tip.style.left = left + 'px';
    tip.style.top = Math.max(8, Math.min(innerHeight - box.height - 8, above ? rect.top - box.height - 10 : rect.bottom + 10)) + 'px';
    tip.style.setProperty('--arrow-x', Math.max(14, Math.min(box.width - 14, rect.left + rect.width / 2 - left)) + 'px');
  }
  function schedule(node, delay) {
    const target = targetFor(node);
    if (!target || active?.anchor === target.anchor) return;
    hide(); timer = setTimeout(() => show(target), delay);
  }
  document.addEventListener('pointerover', e => { if (e.pointerType !== 'touch' && !tip.contains(e.target)) schedule(e.target, 350); });
  document.addEventListener('pointerout', e => {
    const from = targetFor(e.target), to = targetFor(e.relatedTarget);
    if (tip.contains(e.relatedTarget) || (from && to && from.anchor === to.anchor)) return;
    clearTimeout(timer); hideTimer = setTimeout(hide, 100);
  });
  tip.addEventListener('pointerenter', () => clearTimeout(hideTimer));
  tip.addEventListener('pointerleave', hide);
  document.addEventListener('focusin', e => schedule(e.target, 150));
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  window.addEventListener('scroll', () => {
    // Focusing a lower setting can scroll it into view before the tooltip's delay expires.
    const focused = targetFor(document.activeElement);
    hide();
    if (focused) {
      const rect = focused.anchor.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < innerHeight) timer = setTimeout(() => show(focused), 200);
    }
  }, true);
  window.addEventListener('resize', hide);
  document.querySelector('.file-button').addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('import').click(); }
  });
})();
refresh(); setInterval(refresh, 1500);
