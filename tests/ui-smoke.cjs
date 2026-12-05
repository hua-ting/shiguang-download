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
    { uid: 'sample2', sequence: 2, status: 'ready', kind: 'images', title: '相册里的温柔时刻', author: '示例作者', videoId: 'sample2', url: 'https://www.douyin.com/', files: [], stats: { likes: 86, favorites: 15, comments: 7, shares: 4 } }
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
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(base);
    await page.waitForFunction(() => document.querySelector('#total-count').textContent === '2');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert(await page.locator('#export-xlsx').isVisible());
    assert(await page.locator('.brand-mark img').evaluate(e => e.complete && e.naturalWidth > 0));
    const select = async (id, label) => {
      await page.locator('#' + id).locator('..').locator('.manga-select-trigger').click();
      await page.locator('#' + id).locator('..').getByRole('option', { name: label, exact: true }).click();
    };
    await page.locator('details').filter({ has: page.locator('#directory') }).locator('summary').click();
    assert((await page.locator('#resize-preset').locator('..').locator('.manga-select-label').textContent()).includes('720'));
    await select('resize-preset', '方形 1080 × 1080（1:1）');
    await select('resize-mode', '完整保留画面，空白处补黑边');
    await page.click('#save-settings');
    await page.waitForFunction(() => document.querySelector('#settings-notice').textContent.includes('已保存'));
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
    await page.waitForFunction(() => document.querySelector('#theme-color').value === '#ef5b85');
    await page.locator('#theme-panel summary').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    // Mask only visible path labels; hidden inputs otherwise create floating masks.
    if (process.env.SHIGUANG_SCREENSHOT) await page.screenshot({ path: path.resolve(process.env.SHIGUANG_SCREENSHOT), mask: [page.locator('#location:visible'), page.locator('#directory:visible')] });
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1050 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Overflow at ' + width);
    }
    assert.equal((await api('delete-records', { uids: ['sample2'] })).status, 200);
    assert.equal((await (await fetch(base + '/api/state')).json()).jobs.length, 1);
    assert.equal((await api('numbering', { action: 'renumber', start: 1 })).status, 200);
    assert.equal((await (await api('delete-records', { uids: ['sample1'] })).json()).nextSequence, 1);
    assert.deepEqual(errors, []);
    console.log('PASS: UI, responsive layout, settings, theme, selected Excel export, deletion, numbering, local API protections. No live Douyin requests.');
  } finally {
    if (browser) await browser.close();
    if (token) await fetch(base + '/api/shutdown', { method: 'POST', headers: { 'X-App-Token': token }, body: '{}' }).catch(() => {});
    await delay(350);
    if (child.exitCode === null) child.kill();
    // Only delete the unique temporary folder created by this test.
    if (path.dirname(home) === path.resolve(os.tmpdir()) && path.basename(home).startsWith('shiguang-ui-')) fs.rmSync(home, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
