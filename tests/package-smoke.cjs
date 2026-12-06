// Windows release verification. All profiles and reports live in one unique temporary directory.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict'), { spawn } = require('node:child_process');
const version = require('../package.json').version;
const root = path.resolve(__dirname, '..'), delay = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-package-'));
  const instances = [], children = [];
  function start(style, home) {
    const exe = path.join(root, 'release', `shiguang-download-v${version}-${style}-windows-x64.exe`);
    assert(fs.existsSync(exe), 'Build both packages first');
    const child = spawn(exe, ['--no-open'], { windowsHide: true, stdio: 'ignore', env: {
      ...process.env, DOUYIN_DESKTOP_HOME: home,
      // A usable system Node.js must not be needed by the packaged launcher.
      PATH: path.join(process.env.SystemRoot, 'System32')
    } });
    children.push(child); return child;
  }
  async function waitReady(child, home, style) {
    for (let i = 0; i < 300; i++) {
      if (child.exitCode !== null) throw Error(`Launcher exited: ${style}, ${child.exitCode}`);
      try {
        const url = fs.readFileSync(path.join(home, 'address.txt'), 'utf8').trim();
        const state = await (await fetch(url + '/api/state')).json();
        if (state.version === version && state.uiStyle === style) {
          const html = await (await fetch(url)).text();
          const token = html.match(/name="app-token" content="([^"]+)/)[1];
          assert(html.includes(`data-ui-style="${style}"`));
          const instance = { child, url, token, state, html }; instances.push(instance); return instance;
        }
      } catch {}
      await delay(200);
    }
    throw Error(`Packaged service did not start: ${style}`);
  }
  const post = async (app, endpoint, data = {}) => {
    const r = await fetch(app.url + '/api/' + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App-Token': app.token }, body: JSON.stringify(data) });
    const result = await r.json(); assert(r.ok, result.error); return result;
  };
  try {
    const homes = {};
    for (const style of ['simple', 'comic']) {
      const home = homes[style] = path.join(scratch, style), data = path.join(home, 'data');
      fs.mkdirSync(data, { recursive: true });
      fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ autoDownload: false, directory: path.join(scratch, 'downloads', style) }));
      fs.writeFileSync(path.join(data, 'jobs.json'), JSON.stringify({ version: 2, jobs: [{ uid: 'sample', sequence: 1, status: 'ready', title: '安装包测试记录', kind: 'video', url: 'https://www.douyin.com/', files: [], stats: { likes: 1 } }] }));
      const app = await waitReady(start(style, home), home, style);
      assert.equal(app.state.jobs.length, 1);
      const report = await post(app, 'export-xlsx', { uids: ['sample'] });
      assert(fs.readFileSync(report.file).subarray(0, 2).equals(Buffer.from('PK')));
      await post(app, 'theme', { theme: { color: '#587767', font: 'sans', background: 'plain', image: '' } });
      assert.equal((await (await fetch(app.url + '/api/state')).json()).settings.theme.color, '#587767');
      assert.equal((await fetch(app.url + '/comic.css')).status, 200);
      console.log(`PASS: ${style} EXE, embedded runtime, isolated data, Excel and theme save`);
    }
    assert.notEqual(instances[0].url, instances[1].url, 'Both editions must run independently');
    assert.equal(await (await fetch(instances[0].url + '/app.js')).text(), await (await fetch(instances[1].url + '/app.js')).text());
    const repeat = start('simple', homes.simple);
    for (let i = 0; i < 100 && repeat.exitCode === null; i++) await delay(100);
    assert.equal(repeat.exitCode, 0, 'Same edition should reuse its running instance');
    const switched = await waitReady(start('comic', homes.simple), homes.simple, 'comic');
    assert.equal(switched.state.settings.theme.color, '#587767');
    assert.equal(switched.state.jobs.length, 1, 'Same-version edition switch must preserve records');
    console.log('PASS: simultaneous editions, duplicate launch and same-version style identity. No live Douyin requests.');
  } finally {
    for (const app of instances) if (app.child.exitCode === null) await post(app, 'shutdown').catch(() => {});
    for (let i = 0; i < 100 && children.some(c => c.exitCode === null); i++) await delay(100);
    for (const child of children) if (child.exitCode === null) child.kill();
    await delay(500);
    if (path.dirname(scratch) === path.resolve(os.tmpdir()) && path.basename(scratch).startsWith('shiguang-package-')) fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
