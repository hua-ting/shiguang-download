const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict'), { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const root = path.resolve(__dirname, '..');

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-ui-'));
  const data = path.join(home, 'data'), downloads = path.join(home, 'downloads');
  fs.mkdirSync(data); fs.mkdirSync(downloads);
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ directory: downloads, autoDownload: false, videoOutput: { enabled: true, width: 720, height: 1280, mode: 'crop' } }));
  fs.writeFileSync(path.join(data, 'jobs.json'), JSON.stringify({ version: 2, jobs: [
    { uid: 'sample1', sequence: 1, status: 'ready', kind: 'video', title: '午后散步，记录日常里的小美好', author: '示例作者', videoId: 'sample1', url: 'https://www.douyin.com/', resolution: '1080x1920', files: [], stats: { likes: 128, favorites: 36, comments: 12, shares: 8 } },
    { uid: 'sample2', sequence: 2, status: 'failed', message: '不是有效的抖音作品链接。', kind: 'images', title: '相册里的温柔时刻', author: '示例作者', videoId: 'sample2', url: 'https://www.douyin.com/', files: [], stats: { likes: 86, favorites: 15, comments: 7, shares: 4 } }
  ] }));
  const port = Number(process.env.SHIGUANG_TEST_PORT || 17961), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(root, 'server.cjs')], { env: { ...process.env, DOUYIN_BATCH_DATA: data, DOUYIN_BATCH_PORT: String(port) }, windowsHide: true, stdio: 'ignore' });
  let browser, token;
  try {
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error('Test server exited');
      try { token = (await (await fetch(base)).text()).match(/name="app-token" content="([^"]+)/)[1]; break; } catch { await delay(100); }
    }
    assert(token, 'Test server failed to start');
    const api = (endpoint, body) => fetch(`${base}/api/${endpoint}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App-Token': token }, body: JSON.stringify(body) });
    assert.equal((await fetch(base + '/api/delete-records', { method: 'POST', body: '{}' })).status, 403);
    assert.equal((await fetch(base + '/api/pause', { method: 'POST', headers: { 'X-App-Token': token, Origin: 'https://example.com' }, body: '{}' })).status, 403);
    browser = await chromium.launch({ channel: process.env.SHIGUANG_TEST_BROWSER || 'msedge', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [];
    const shot = async (name, fullPage = false) => {
      if (process.env.SHIGUANG_SCREENSHOT) await page.screenshot({ path: path.resolve(process.env.SHIGUANG_SCREENSHOT).replace(/\.png$/, `-${name}.png`), fullPage, mask: [page.locator('#directory:visible')] });
    };
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(base);
    await page.waitForFunction(() => document.querySelector('#total-count').textContent === '2');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const expectedStyle = process.env.DOUYIN_UI_STYLE === 'comic' ? 'comic' : 'simple';
    assert.equal(await page.locator('body').getAttribute('data-ui-style'), expectedStyle);
    assert.equal((await (await fetch(base + '/api/state')).json()).uiStyle, expectedStyle);
    const layout = () => page.evaluate(() => [...document.querySelectorAll('header,.overview-card,.composer,.preferences,.queue,.job,#add')].map(e => { const r = e.getBoundingClientRect(); return [r.x,r.y,r.width,r.height]; }));
    const originalLayout = await layout();
    await page.locator('body').evaluate((e, style) => { e.dataset.uiStyle = style; }, expectedStyle === 'comic' ? 'simple' : 'comic');
    assert.deepEqual(await layout(), originalLayout, 'Themes must have identical component layout');
    await page.locator('body').evaluate((e, style) => { e.dataset.uiStyle = style; }, expectedStyle);
    assert(await page.locator('#export-xlsx').isVisible());
    assert(await page.locator('#batch-actions').isHidden());
    assert(await page.locator('#queue-toggle').isDisabled());
    assert.equal(await page.locator('#failed-count').textContent(), '1');
    await shot('default-1440');
    await page.setViewportSize({ width: 1280, height: 800 });
    await shot('default-1280');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.equal(await page.locator('#queue-help-open').count(), 0);
    await page.locator('#export-xlsx').hover();
    await page.waitForFunction(() => !document.querySelector('#ui-tooltip').hidden);
    assert((await page.locator('#ui-tooltip').textContent()).includes('当前筛选结果'));
    const tooltipBox = await page.locator('#ui-tooltip').boundingBox(), exportBox = await page.locator('#export-xlsx').boundingBox();
    assert(tooltipBox.y + tooltipBox.height < exportBox.y, 'Export tooltip must appear above the button');
    await shot('tooltip-top');
    await page.keyboard.press('Escape');
    assert(await page.locator('#ui-tooltip').isHidden());
    await page.locator('#links').focus();
    await page.waitForFunction(() => !document.querySelector('#ui-tooltip').hidden);
    assert((await page.locator('#ui-tooltip').textContent()).includes('多条链接'));
    await page.keyboard.press('Escape');
    const header = await page.locator('header').boundingBox();
    assert(header.height >= 56 && header.height <= 64, 'Compact header height');
    assert(await page.locator('h1').evaluate(e => parseFloat(getComputedStyle(e).fontSize) <= 22));
    assert(await page.locator('.brand-mark img').evaluate(e => e.complete && e.naturalWidth > 0));
    await page.locator('#header-more summary').click();
    assert(await page.locator('#verify').isVisible());
    assert(await page.locator('#shutdown').isVisible());
    await page.keyboard.press('Escape');
    assert(await page.locator('#verify').isHidden());
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => 'https://v.douyin.com/example/' } }));
    await page.locator('#paste-links').click();
    await page.waitForFunction(() => document.querySelector('#links').value.includes('example'));
    await page.locator('#clear-links').click(); assert.equal(await page.locator('#links').inputValue(), '');
    await page.locator('[data-status-filter="failed"]').click();
    assert.equal(await page.locator('.job').count(), 1);
    assert.equal(await page.locator('.job').getAttribute('data-uid'), 'sample2');
    const exportRequest = page.waitForRequest(r => r.url().endsWith('/api/export-xlsx'));
    await page.locator('#export-xlsx').click();
    assert.deepEqual((await exportRequest).postDataJSON().uids, ['sample2'], 'Status filter must constrain exported records');
    await page.waitForFunction(() => document.querySelector('#export-result').textContent.includes('已导出'));
    await page.locator('[data-status-filter="done"]').click();
    assert.equal(await page.locator('.job').count(), 0); assert(await page.locator('#export-xlsx').isDisabled());
    await page.locator('[data-status-filter="all"]').click();
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#total-count').textContent === '2');
    await page.locator('.job[data-uid="sample1"] .job-check').check();
    assert(await page.locator('#batch-actions').isVisible());
    await page.mouse.move(0, 0); await page.keyboard.press('Escape');
    await shot('batch-selection');
    await page.locator('#delete-selected').click(); assert(await page.locator('#delete-dialog').isVisible());
    await page.locator('#delete-cancel').click();
    await page.locator('#clear-selection').click(); assert(await page.locator('#batch-actions').isHidden());
    await page.locator('.job[data-uid="sample2"]').hover();
    await page.locator('.job[data-uid="sample2"] .row-delete').click();
    assert((await page.locator('#delete-description').textContent()).includes('1 条'));
    await page.locator('#delete-cancel').click();
    await page.mouse.move(0, 0); await page.keyboard.press('Escape');
    await shot('failed-and-ready');
    const select = async (id, label) => {
      await page.locator('#' + id).locator('..').locator('.manga-select-trigger').click();
      await page.locator('#' + id).locator('..').getByRole('option', { name: label, exact: true }).click();
    };
    await page.locator('details').filter({ has: page.locator('#directory') }).locator('summary').click();
    await page.locator('#theme-panel summary').click();
    await page.mouse.move(0, 0); await page.keyboard.press('Escape');
    await shot('settings-open', true);
    await page.locator('#theme-panel summary').click();
    await page.locator('details').filter({ has: page.locator('#directory') }).locator('summary').scrollIntoViewIfNeeded();
    await shot('save-settings-open', true);
    assert((await page.locator('#resize-enabled').getAttribute('data-tooltip')).includes('H.264'));
    assert((await page.locator('#resize-preset').locator('..').locator('.manga-select-label').textContent()).includes('720'));
    await select('resize-preset', '方形 1080 × 1080（1:1）');
    await select('resize-mode', '完整保留画面，空白处补黑边');
    await page.click('#save-settings');
    await page.waitForFunction(() => document.querySelector('#settings-notice').textContent.includes('已保存'));
    assert((await page.locator('#toast-region').textContent()).includes('设置已保存'));
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#resize-preset').parentElement.querySelector('.manga-select-label').textContent.includes('1080 × 1080'));
    await select('filter', '仅视频');
    assert.equal(await page.locator('.job').count(), 1);
    const trigger = page.locator('#filter').locator('..').locator('.manga-select-trigger');
    await trigger.focus(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Home'); await page.keyboard.press('Enter');
    assert.equal(await page.locator('#filter').inputValue(), 'all');
    assert.equal(await page.locator('.job').count(), 2);
    const report = await (await api('export-xlsx', { uids: ['sample1'] })).json();
    assert.equal(report.count, 1);
    assert(fs.readFileSync(report.file).subarray(0, 2).equals(Buffer.from('PK')));
    await page.locator('#theme-panel summary').click();
    await select('theme-font', '书卷宋体'); await page.locator('#theme-color').fill('#587767'); await select('theme-background', '清爽纯色'); await page.click('#theme-save');
    await page.waitForFunction(() => document.querySelector('#theme-notice').textContent.includes('已保存'));
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#theme-font').parentElement.querySelector('.manga-select-label').textContent === '书卷宋体');
    await page.locator('#theme-panel summary').click();
    await page.locator('#theme-image').setInputFiles(path.join(root, 'public/bow-background.jpg'));
    await page.waitForFunction(() => document.querySelector('#theme-background').parentElement.querySelector('.manga-select-label').textContent === '自己的图片');
    await page.click('#theme-save');
    await page.waitForFunction(() => document.querySelector('#theme-notice').textContent.includes('已保存'));
    await page.click('#theme-reset');
    await page.waitForFunction(() => document.querySelector('#theme-color').value === '#ffe1e1');
    await page.locator('#theme-panel summary').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    // Mask only visible path labels; hidden inputs otherwise create floating masks.
    if (process.env.SHIGUANG_SCREENSHOT) await page.screenshot({ path: path.resolve(process.env.SHIGUANG_SCREENSHOT), mask: [page.locator('#location:visible'), page.locator('#directory:visible')] });
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1050 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Overflow at ' + width);
    }
    // Exercise feedback through the same state polling used in production, without live downloads.
    assert(await page.locator('#download-status').isHidden());
    const feedbackState = await (await fetch(base + '/api/state')).json();
    feedbackState.busy = true; feedbackState.paused = false; feedbackState.mode = 'identify';
    const active = feedbackState.jobs.find(j => j.uid === 'sample1');
    active.status = 'resolving';
    await page.route('**/api/state', route => route.fulfill({ json: feedbackState }));
    const waitStage = text => page.waitForFunction(value => document.querySelector('#download-status-stage').textContent.includes(value), text);
    await waitStage('正在识别链接');
    assert.equal(await page.locator('#download-status [role="progressbar"]').getAttribute('aria-valuenow'), null);
    feedbackState.mode = 'download'; active.status = 'downloading'; active.progress = 0;
    active.message = '正在下载视频…'; active.processingStage = 'downloading';
    await waitStage('正在下载视频');
    await page.route('**/api/pause', async route => { feedbackState.paused = true; feedbackState.userPaused = true; await route.fulfill({ json: { ok: true } }); });
    await page.route('**/api/resume', async route => { feedbackState.paused = false; feedbackState.userPaused = false; await route.fulfill({ json: { ok: true } }); });
    await page.click('#queue-toggle');
    await page.waitForFunction(() => document.querySelector('#queue-label').textContent === '继续队列');
    await page.click('#queue-toggle');
    await page.waitForFunction(() => document.querySelector('#queue-label').textContent === '暂停队列');
    await page.unroute('**/api/pause'); await page.unroute('**/api/resume');
    assert.equal(await page.locator('#download-status-percent').textContent(), '');
    active.progress = 36;
    await page.waitForFunction(() => document.querySelector('#download-status-percent').textContent === '36%');
    assert.equal(await page.locator('#download-status [role="progressbar"]').getAttribute('aria-valuenow'), '36');
    active.processingStage = 'checking'; active.progress = 50; active.message = '下载完成，正在检查实际视频尺寸…';
    await waitStage('检查实际视频尺寸');
    active.processingStage = 'converting'; active.progress = 72; active.message = '下载完成，正在转换为 1080 × 1920…';
    await waitStage('转换为 1080 × 1920');
    if (process.env.SHIGUANG_SCREENSHOT) {
      const shot = path.resolve(process.env.SHIGUANG_SCREENSHOT);
      await page.screenshot({ path: shot.replace(/\.png$/, '-active.png'), mask: [page.locator('#location:visible')] });
    }
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1050 });
      const box = await page.locator('#download-status').boundingBox();
      assert(box && box.x >= 0 && box.x + box.width <= width && box.y + box.height <= 1050, 'Feedback outside viewport at ' + width);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Feedback overflow at ' + width);
      if (width === 390 && process.env.SHIGUANG_SCREENSHOT) await page.screenshot({ path: path.resolve(process.env.SHIGUANG_SCREENSHOT).replace(/\.png$/, '-mobile.png'), mask: [page.locator('#location:visible')] });
    }
    await page.click('#download-status-dismiss');
    active.progress = 80; active.processingStage = 'copying'; active.message = '尺寸已符合，直接保存原视频…';
    await page.waitForFunction(() => document.querySelector('.job[data-uid="sample1"] .message').textContent.includes('直接保存'));
    assert(await page.locator('#download-status').isVisible(), 'Collapsed progress remains visible');
    assert.equal(await page.locator('#download-status-dismiss').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#download-status-percent').textContent(), '80%', 'Collapsed progress keeps updating');
    assert(await page.locator('#download-status-title').isHidden());
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1050 });
      const compact = await page.locator('#download-status').boundingBox();
      assert(compact.height < 85 && compact.width <= 260 && compact.x >= 0 && compact.x + compact.width <= width, 'Compact status must stay small and in view');
      if (process.env.SHIGUANG_SCREENSHOT) await page.screenshot({ path: path.resolve(process.env.SHIGUANG_SCREENSHOT).replace(/\.png$/, `-compact-${width}.png`), mask: [page.locator('#location:visible')] });
    }
    await page.locator('#download-status-dismiss').focus(); await page.keyboard.press('Enter');
    assert(await page.locator('#download-status-title').isVisible());
    assert.equal(await page.locator('#download-status-dismiss').getAttribute('aria-expanded'), 'true');
    await page.click('#download-status-dismiss');
    active.status = 'done'; feedbackState.busy = false; feedbackState.paused = true;
    await page.waitForFunction(() => document.querySelector('#toast-region').textContent.includes('已保存 1 项'));
    await page.locator('#toast-region .toast-close').last().click();
    await page.waitForTimeout(1700);
    assert.equal(await page.locator('#toast-region .app-toast').count(), 0, 'Repeated polling must not duplicate completion notifications');
    const album = feedbackState.jobs.find(j => j.uid === 'sample2');
    feedbackState.busy = true; feedbackState.paused = false;
    album.status = 'downloading'; album.progress = 25; album.message = '正在保存第 1 / 4 张';
    await waitStage('保存图集中');
    assert.equal(await page.locator('#download-status-dismiss').getAttribute('aria-expanded'), 'false', 'Next task preserves the compact view');
    await page.click('#download-status-dismiss');
    await waitStage('正在保存第 1 / 4 张');
    await select('filter', '仅视频');
    await page.click('#download-status-focus');
    assert.equal(await page.locator('#filter').inputValue(), 'all');
    assert(await page.locator('.job[data-uid="sample2"]').evaluate(e => e === document.activeElement));
    album.status = 'failed'; album.message = '示例网络错误'; feedbackState.busy = false;
    await page.waitForFunction(() => document.querySelector('#toast-region .error')?.textContent.includes('下载未完成'));
    assert(await page.locator('#download-status').isHidden());
    feedbackState.busy = true; feedbackState.mode = 'stats'; active.statsState = 'loading';
    await waitStage('正在采集互动数据');
    assert.equal(await page.locator('#download-status [role="progressbar"]').getAttribute('aria-valuenow'), null);
    await page.unroute('**/api/state');
    await page.waitForFunction(() => document.querySelector('#download-status').hidden);
    assert.equal((await api('delete-records', { uids: ['sample2'] })).status, 200);
    assert.equal((await (await fetch(base + '/api/state')).json()).jobs.length, 1);
    assert.equal((await api('numbering', { action: 'renumber', start: 1 })).status, 200);
    assert.equal((await (await api('delete-records', { uids: ['sample1'] })).json()).nextSequence, 1);
    assert.deepEqual(errors, []);
    console.log('PASS: UI, responsive layout, settings, theme, download stages, feedback dismissal/focus, completion/error toasts, selected Excel export, deletion, numbering, local API protections. No live Douyin requests.');
  } finally {
    if (browser) await browser.close();
    if (token) await fetch(base + '/api/shutdown', { method: 'POST', headers: { 'X-App-Token': token }, body: '{}' }).catch(() => {});
    await delay(350);
    if (child.exitCode === null) child.kill();
    // Only delete the unique temporary folder created by this test.
    if (path.dirname(home) === path.resolve(os.tmpdir()) && path.basename(home).startsWith('shiguang-ui-')) fs.rmSync(home, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
