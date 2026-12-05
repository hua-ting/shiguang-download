const test = require('node:test');
const assert = require('node:assert/strict');
const { parseLinks, parseLink, chooseVideo } = require('../lib.cjs');
const { validateTemplate, renderName, cleanName } = require('../settings.cjs');
const { extractStatistics, filterJobs } = require('../statistics.cjs');
const { validateVideoOutput } = require('../video-output.cjs');

test('extract escaped share links, deduplicate and reject unrelated hosts', () => {
  const result = parseLinks('分享 https\\://v.douyin.com/ANDksri5jjc/\\\nhttps://v.douyin.com/ANDksri5jjc/ https://v.douyin.com/PClG-JMeR2g/ https://example.com/video/7701379003450234191');
  assert.equal(result.links.length, 2);
  assert.equal(result.duplicate, 1);
  assert.equal(result.invalid, 1);
  assert.equal(parseLink('https://www.douyin.com/note/7701379003450234191').type, 'note');
  assert.equal(parseLink('https://www.douyin.com.evil.test/video/7701379003450234191'), null);
  assert.equal(parseLink('https://user@www.douyin.com/video/7701379003450234191'), null);
});

test('prefer largest available playable video and H.264 for equal resolution', () => {
  const result = chooseVideo({ bit_rate: [
    { bit_rate: 900, is_h265: true, play_addr: { width: 1080, height: 1920, url_list: ['hevc'] } },
    { bit_rate: 800, play_addr: { width: 1080, height: 1920, url_list: ['h264'] } },
    { bit_rate: 1200, play_addr: { width: 720, height: 1280, url_list: ['small'] } }
  ] });
  assert.equal(result.url_list[0], 'h264');
});

test('file names prevent path traversal and retain meaningful naming fields', () => {
  assert.throws(() => validateTemplate('../{标题}'));
  assert.throws(() => validateTemplate('{unknown}'));
  assert.equal(renderName('{序号}_{作者}_{标题}', { sequence: 2, author: '示例', title: 'a/b' }), '002_示例_a_b');
  assert.equal(cleanName('CON'), '_CON');
});

test('missing metrics remain unknown rather than zero', () => {
  const result = extractStatistics({ statistics: { digg_count: 0, collect_count: '12', share_count: -1 } });
  assert.deepEqual(result.stats, { likes: 0, favorites: 12, comments: null, shares: null });
  assert.equal(result.statsState, 'partial');
});

test('newest first and explicit selection control the export list', () => {
  const jobs = [{ uid: 'a', sequence: 1, kind: 'video', stats: { likes: 0 } }, { uid: 'b', sequence: 3, kind: 'images', stats: { likes: null } }, { uid: 'c', sequence: 2, kind: 'video', stats: { likes: 12 } }];
  assert.deepEqual(filterJobs(jobs).map(x => x.uid), ['b','c','a']);
  assert.deepEqual(filterJobs(jobs, { uids: ['a','b'], kind: 'video' }).map(x => x.uid), ['a']);
  assert.deepEqual(filterJobs(jobs, { sort: 'likes' }).map(x => x.uid), ['c','a','b']);
  assert.deepEqual(jobs.map(x => x.uid), ['a','b','c']);
});

test('reject invalid video dimensions before invoking a converter', () => {
  assert.throws(() => validateVideoOutput({ enabled: true, width: 721, height: 1280 }));
  assert.throws(() => validateVideoOutput({ enabled: true, width: 4096, height: 4096 }));
  assert.equal(validateVideoOutput({ enabled: true, width: 720, height: 1280, mode: 'crop' }).mode, 'crop');
});
