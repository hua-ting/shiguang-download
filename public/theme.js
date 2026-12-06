(() => {
  const defaults = { color: '#ffe1e1', font: 'sans', background: 'bow', image: '' };
  let saved = { ...defaults }, chosen = '', ready = false;
  const $ = id => document.getElementById(id);

  function apply(t) {
    const r = document.documentElement;
    r.style.setProperty('--theme-color', t.color);
    // Keep existing saved palettes. The original blush gets the new, stronger action color.
    const defaultBlush = t.color.toLowerCase() === '#ffe1e1';
    r.style.setProperty('--primary', defaultBlush ? '#c96a7b' : t.color);
    r.style.setProperty('--primary-hover', defaultBlush ? '#b7596a' : `color-mix(in srgb, ${t.color} 88%, #3f3135)`);
    const n = parseInt(t.color.slice(1), 16);
    const lum = ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
    r.style.setProperty('--theme-on', lum > 165 ? '#361d26' : '#ffffff');
    r.style.setProperty('--primary-on', defaultBlush ? '#ffffff' : lum > 165 ? '#3f3135' : '#ffffff');
    r.style.setProperty(
      '--theme-font',
      t.font === 'serif'
        ? '"Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", "SimSun", serif'
        : t.font === 'round'
          ? '"YouYuan", "Hiragino Maru Gothic ProN", "PingFang SC", "Microsoft YaHei", sans-serif'
          : '"PingFang SC", "Hiragino Maru Gothic ProN", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif'
    );
    document.body.dataset.backdrop = t.background;
    document.body.style.setProperty('--user-bg', t.background === 'image' && t.image ? 'url("' + t.image + '")' : 'none');
  }

  function read() {
    return {
      color: $('theme-color').value,
      font: $('theme-font').value,
      background: $('theme-background').value,
      image: chosen
    };
  }

  function fill(t) {
    $('theme-color').value = t.color;
    $('theme-font').value = t.font;
    $('theme-background').value = t.background;
    chosen = t.image || '';
    apply(t);
    window.syncMangaSelects?.();
  }

  function preview() {
    if (!ready) return;
    apply(read());
    $('theme-notice').textContent = '预览中，点击“保存外观”保留设置。';
  }

  for (const id of ['theme-color', 'theme-font', 'theme-background']) {
    $(id).addEventListener('input', preview);
  }

  $('theme-image').onchange = async () => {
    const f = $('theme-image').files[0];
    if (!f) return;
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type) || f.size > 10 * 1024 * 1024) {
        throw Error('请选择不超过 10MB 的 JPG、PNG 或 WebP 图片。');
      }
      const bmp = await createImageBitmap(f);
      const c = document.createElement('canvas');
      const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      c.width = Math.round(bmp.width * scale);
      c.height = Math.round(bmp.height * scale);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close();
      let q = 0.8;
      do {
        chosen = c.toDataURL('image/jpeg', q);
        q -= 0.15;
      } while (chosen.length > 800000 && q > 0.15);
      if (chosen.length > 800000) throw Error('图片太复杂，请选择更小的背景。');
      $('theme-background').value = 'image';
      window.syncMangaSelects?.();
      preview();
    } catch (e) {
      $('theme-notice').textContent = e.message;
    }
  };

  async function save(t) {
    $('theme-save').disabled = true;
    try {
      const r = await fetch('/api/theme', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-App-Token': document.querySelector('meta[name="app-token"]').content
        },
        body: JSON.stringify({ theme: t })
      });
      const v = await r.json();
      if (!r.ok) throw Error(v.error);
      saved = v.theme;
      fill(saved);
      $('theme-notice').textContent = '外观已保存，重启后仍然保留。';
    } catch (e) {
      $('theme-notice').textContent = e.message;
    } finally {
      $('theme-save').disabled = false;
    }
  }

  $('theme-save').onclick = () => save(read());
  $('theme-reset').onclick = () => save(defaults);

  fetch('/api/state')
    .then(r => r.json())
    .then(s => {
      saved = { ...defaults, ...(s.settings && s.settings.theme ? s.settings.theme : {}) };
      fill(saved);
      ready = true;
    })
    .catch(() => {
      $('theme-notice').textContent = '外观加载失败，请刷新页面。';
    });
})();
