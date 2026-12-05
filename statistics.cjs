const METRICS = { likes: ['digg_count', 'diggCount'], favorites: ['collect_count', 'collectCount'], comments: ['comment_count', 'commentCount'], shares: ['share_count', 'shareCount'] };
function count(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  if (typeof value === 'string' && !/^\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}
function extractStatistics(detail, now = new Date().toISOString()) {
  const raw = detail.statistics || detail.stats || {};
  const stats = Object.fromEntries(Object.entries(METRICS).map(([key, aliases]) => {
    const value = aliases.map(alias => raw[alias]).find(v => v !== undefined && v !== null);
    return [key, count(value)];
  }));
  const available = Object.values(stats).filter(v => v !== null).length;
  return { stats, statsAt: now, statsAttemptedAt: now, statsState: available === 4 ? 'ok' : available ? 'partial' : 'unavailable', statsError: '', statsSource: '抖音公开作品页', durationSeconds: detail.images?.length ? null : (Number.isFinite(detail.video?.duration) && detail.video.duration > 0 ? Math.round(detail.video.duration / 100) / 10 : null) };
}
function statsStatus(job) {
  return ({ ok: '已采集', partial: '部分指标未提供', unavailable: '指标未提供', failed: job.statsAt ? '刷新失败（保留旧数据）' : '采集失败', pending: job.statsAt ? '待刷新（显示旧数据）' : '待采集', loading: job.statsAt ? '刷新中（显示旧数据）' : '采集中' })[job.statsState] || '未采集';
}
function filterJobs(jobs, { kind = 'all', q = '', sort = 'newest', uids } = {}) {
  if (!['all', 'video', 'images'].includes(kind)) throw new Error('未知内容类型。');
  if (!['newest', 'sequence', 'likes', 'favorites', 'comments', 'shares'].includes(sort)) throw new Error('未知排序字段。');
  if (uids !== undefined && (!Array.isArray(uids) || uids.some(id => typeof id !== 'string'))) throw new Error('所选记录格式不正确。');
  const selected = uids === undefined ? null : new Set(uids);
  q = String(q).trim().toLocaleLowerCase();
  return jobs.filter(j => (!selected || selected.has(j.uid)) && (kind === 'all' || j.kind === kind) && (!q || [j.title, j.author, j.videoId, j.url].some(v => String(v || '').toLocaleLowerCase().includes(q))))
    .sort((a, b) => (sort === 'newest' ? (b.sequence || 0) - (a.sequence || 0) : sort === 'sequence' ? (a.sequence || 0) - (b.sequence || 0) : (b.stats?.[sort] ?? -1) - (a.stats?.[sort] ?? -1)) || (b.sequence || 0) - (a.sequence || 0));
}
function timeText(value) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return '未采集';
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(value));
}
function infoText(job) {
  const n = key => job.stats?.[key] ?? '未提供';
  return ['作品信息', '', `标题：${job.title || '未识别'}`, `作者：${job.author || '未提供'}`, `类型：${job.kind === 'video' ? '视频' : job.kind === 'images' ? '图集' : '未识别'}`, `作品 ID：${job.videoId || '未识别'}`, `原链接：${job.url}`, `发布日期：${job.publishDate || '未提供'}`, `画质 / 图片数量：${job.quality || '未提供'}`, '', `点赞：${n('likes')}`, `收藏：${n('favorites')}`, `评论：${n('comments')}`, `分享：${n('shares')}`, `采集时间（北京时间）：${timeText(job.statsAt)}`, `采集状态：${statsStatus(job)}`, job.statsError ? `最近失败原因：${job.statsError}` : '', '', '指标为采集时的累计快照，未提供不等于 0。', '播放量通常无法从公开页面可靠取得，本工具不将接口中的占位 0 作为真实播放量。', '', '本地文件：', ...(job.files || []).map(f => f.path)].filter(v => v !== undefined).join('\r\n');
}
module.exports = { count, extractStatistics, filterJobs, statsStatus, timeText, infoText };
