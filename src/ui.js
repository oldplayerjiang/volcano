import {
  ACTIVITY_CLASSES,
  activityClass,
  formatCoords,
  formatElevation,
  formatYear,
  tCountry,
  tEvidence,
  tLandform,
  tRegion,
  tRock,
  tSubregion,
  tType,
  translateTectonic
} from './i18n.js';
import { amapUrl } from './coords.js';
import { platformLinks, satelliteLinks, curatedLinks } from './links.js';

const BASE = import.meta.env.BASE_URL;
const PAGE_SIZE = 80;

// 媒体地址既可能是绝对 URL（外部托管），也可能是相对文件名（仓库内旧布局）
const isAbsoluteUrl = (value) => /^https?:\/\//i.test(value || '');
const resolveMediaUrl = (value, dir = 'videos/') =>
  value ? (isAbsoluteUrl(value) ? value : `${BASE}${dir}${value}`) : null;
// 加载失败时回退到旧的仓库内路径 /videos/<文件名>，保证迁移期平滑切换
const legacyVideoUrl = (src) => {
  if (!src) return null;
  let name;
  try {
    name = new URL(src, location.href).pathname.split('/').pop() || '';
  } catch {
    name = String(src).split('/').pop() || '';
  }
  if (!name) return null;
  try { name = decodeURIComponent(name); } catch { /* 保留原始文件名 */ }
  return `${BASE}videos/${name}`;
};

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export class UI {
  /**
   * @param {object} options
   * @param {Array<object>} options.list 火山基础数据
   * @param {Promise<object>} [options.detailsPromise] 详情数据
   * @param {(v: object) => void} options.onSelect
   * @param {() => void} options.onClose
   * @param {(v: object) => void} options.onLocate
   * @param {() => void} options.onLayoutChange
   * @param {() => Promise<object>} [options.loadSummaries]
   * @param {(v: object) => void} [options.onTerrain]
   * @param {() => void} [options.onTerrainClose]
   */
  constructor({ list, detailsPromise, onSelect, onClose, onLocate, onLayoutChange, loadSummaries, onTerrain, onTerrainClose }) {
    this.list = list;
    this.onSelect = onSelect;
    this.onClose = onClose;
    this.onLocate = onLocate;
    this.onLayoutChange = onLayoutChange;
    this.onTerrain = onTerrain || null;
    this.onTerrainClose = onTerrainClose || null;
    this.loadSummaries = loadSummaries || null;
    this.detailsPromise = detailsPromise || Promise.resolve({});
    this.details = null;
    this.summaries = null;

    this.tab = 'featured';
    this.query = '';
    this.filters = { country: '', activity: '' };
    this.filtered = [];
    this.rendered = 0;
    this.selectedId = null;
    this.currentV = null;
    this.detailOpen = false;
    this.clips = [];
    this.currentClip = null;
    this.renderToken = 0;

    for (const v of list) {
      v._s = [v.n, v.zh, v.py, v.c, tCountry(v.c), v.r, tRegion(v.r), v.sr, tSubregion(v.sr)]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
    }

    this.el = {
      sidebar: document.getElementById('sidebar'),
      search: document.getElementById('search'),
      tabs: [...document.querySelectorAll('.tab')],
      country: document.getElementById('filter-country'),
      activity: document.getElementById('filter-activity'),
      filterReset: document.getElementById('filter-reset'),
      list: document.getElementById('list'),
      legend: document.getElementById('legend'),
      detail: document.getElementById('detail'),
      tooltip: document.getElementById('tooltip'),
      label: document.getElementById('marker-label'),
      stats: document.getElementById('stats'),
      rotate: document.getElementById('toggle-rotate'),
      modal: document.getElementById('video-modal'),
      dataModal: document.getElementById('data-modal'),
      dataBody: document.getElementById('data-body'),
      player: document.getElementById('video-player'),
      videoEmpty: document.getElementById('video-empty'),
      videoTabs: document.getElementById('video-tabs'),
      videoTitle: document.getElementById('video-title'),
      videoDesc: document.getElementById('video-desc'),
      videoCredit: document.getElementById('video-credit')
    };

    const countries = [...new Set(this.list.map((v) => v.c).filter(Boolean))]
      .map((c) => [c, tCountry(c)])
      .sort((a, b) => a[1].localeCompare(b[1], 'zh-CN'));
    this.el.country.innerHTML =
      '<option value="">全部国家</option>' +
      countries.map(([c, zh]) => `<option value="${esc(c)}">${esc(zh)}</option>`).join('');

    this._bind();
    this._renderLegend();
    this.renderList();
    this._loadVideos();
  }

  _bind() {
    const { el } = this;

    let searchTimer = 0;
    el.search.addEventListener('input', () => {
      this.query = el.search.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => this.renderList(), 120);
    });

    for (const tab of el.tabs) {
      tab.addEventListener('click', () => {
        this.tab = tab.dataset.tab;
        for (const t of el.tabs) t.classList.toggle('is-active', t === tab);
        this.renderList();
      });
    }

    el.country.addEventListener('change', () => {
      this.filters.country = el.country.value;
      this.renderList();
    });
    el.activity.addEventListener('change', () => {
      this.filters.activity = el.activity.value;
      this.renderList();
    });
    el.filterReset.addEventListener('click', () => {
      this.query = '';
      el.search.value = '';
      this.filters = { country: '', activity: '' };
      el.country.value = '';
      el.activity.value = '';
      this.tab = 'featured';
      for (const t of el.tabs) t.classList.toggle('is-active', t.dataset.tab === 'featured');
      this.renderList();
    });

    el.list.addEventListener('click', (e) => {
      const more = e.target.closest('.list-more');
      if (more) {
        more.remove();
        this._appendItems();
        return;
      }
      const item = e.target.closest('.item');
      if (item) this.onSelect(this.list.find((v) => v.id === item.dataset.id));
    });

    el.detail.addEventListener('click', (e) => {
      if (e.target.closest('[data-action="close"]')) {
        this.onClose();
        return;
      }
      if (e.target.closest('[data-action="locate"]')) {
        const v = this.list.find((x) => x.id === this.selectedId);
        if (v) this.onLocate(v);
      }
      if (e.target.closest('[data-action="terrain"]')) {
        const v = this.list.find((x) => x.id === this.selectedId);
        if (v) this.onTerrain?.(v);
      }
      if (e.target.closest('[data-action="copy-link"]')) {
        const btn = e.target.closest('[data-action="copy-link"]');
        this._copyShareLink(btn);
      }
    });

    el.detail.addEventListener(
      'error',
      (e) => {
        if (e.target.tagName === 'IMG') {
          const fig = e.target.closest('.photo');
          if (fig) fig.outerHTML = '<div class="video-placeholder">照片加载失败，可前往 GVP 页面查看。</div>';
        }
        if (e.target.tagName === 'VIDEO') {
          const video = e.target;
          const current = video.getAttribute('src');
          if (!video.dataset.fallbackDone) {
            const legacy = legacyVideoUrl(current);
            if (legacy && legacy !== current) {
              video.dataset.fallbackDone = '1';
              video.src = legacy;
              video.load();
              return;
            }
          }
          const card = video.closest('.video-card');
          if (card) card.outerHTML = '<div class="video-placeholder">视频暂时无法加载，请稍后重试。</div>';
        }
      },
      true
    );

    document.getElementById('btn-sidebar').addEventListener('click', () => {
      el.sidebar.classList.toggle('is-open');
    });

    document.getElementById('btn-video').addEventListener('click', () => this.openVideoModal());
    document.getElementById('video-close').addEventListener('click', () => this.closeVideoModal());
    document.getElementById('btn-insights').addEventListener('click', () => this.openDataModal());
    document.getElementById('data-close').addEventListener('click', () => { el.dataModal.hidden = true; });
    el.dataModal.addEventListener('click', (e) => {
      if (e.target === el.dataModal) el.dataModal.hidden = true;
    });
    el.modal.addEventListener('click', (e) => {
      if (e.target === el.modal) this.closeVideoModal();
    });
    el.videoTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-clip]');
      if (btn) this._playClip(this.clips.find((c) => c.id === btn.dataset.clip));
    });
    el.player.addEventListener('error', () => {
      const player = el.player;
      const current = player.getAttribute('src');
      if (!player.dataset.fallbackDone) {
        const legacy = legacyVideoUrl(current);
        if (legacy && legacy !== current) {
          player.dataset.fallbackDone = '1';
          player.src = legacy;
          player.load();
          player.play().catch(() => {});
          return;
        }
      }
      player.hidden = true;
      el.videoEmpty.hidden = false;
      el.videoEmpty.textContent = '视频暂时无法加载，请稍后重试。';
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const terrainModal = document.getElementById('terrain-modal');
        if (terrainModal && !terrainModal.hidden) this.onTerrainClose?.();
        else if (!el.dataModal.hidden) el.dataModal.hidden = true;
        else if (!el.modal.hidden) this.closeVideoModal();
        else if (this.detailOpen) this.onClose();
        return;
      }
      // 弹窗打开时把 Tab 焦点限制在弹窗内
      if (e.key === 'Tab' && !el.modal.hidden) {
        const focusables = [...el.modal.querySelectorAll(
          'button, video[controls], a[href], [tabindex]:not([tabindex="-1"])'
        )].filter((node) => !node.disabled && node.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
  }

  _renderLegend() {
    this.el.legend.innerHTML = ACTIVITY_CLASSES.map(
      (c) => `<div class="legend-item"><span class="dot" style="background:${c.color};color:${c.color}"></span>${c.label}</div>`
    ).join('');
  }

  /** 设置统计文字，数字带滚动入场动画 */
  setStats(text) {
    const el = this.el.stats;
    // 拆出数字与文字，逐帧插值让数字滚动到目标值
    const parts = String(text).split(/(\d+)/);
    const numbers = parts.filter((p) => /^\d+$/.test(p)).map(Number);
    if (!numbers.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.textContent = text;
      return;
    }
    const start = performance.now();
    const dur = 1100;
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    const frame = (now) => {
      const t = Math.min((now - start) / dur, 1);
      const e = ease(t);
      let idx = 0;
      el.innerHTML = parts.map((p) => {
        if (/^\d+$/.test(p)) {
          const target = numbers[idx++];
          return `<b class="stat-num">${Math.round(target * e)}</b>`;
        }
        return p;
      }).join('');
      if (t < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  setAutoRotate(on) {
    this.el.rotate.classList.toggle('is-on', on);
    this.el.rotate.setAttribute('aria-pressed', String(on));
  }

  /* ---------- 列表 ---------- */

  renderList() {
    const q = this.query.trim().toLowerCase();
    // 搜索优先于标签页（保持原有语义），筛选条件与两者叠加
    let items = this.list;
    if (q) {
      items = items.filter((v) => v._s.includes(q));
    } else if (this.tab === 'featured') {
      items = items.filter((v) => v.ft);
    } else if (this.tab === 'recent') {
      items = items.filter((v) => v.y !== null && v.y >= 2000);
    }
    if (this.filters.country) items = items.filter((v) => v.c === this.filters.country);
    if (this.filters.activity) items = items.filter((v) => activityClass(v.y).key === this.filters.activity);
    this.filtered = items;
    this.rendered = 0;
    this.el.list.innerHTML = '';
    this.el.list.scrollTop = 0;
    this._appendItems();
  }

  _appendItems() {
    const { list } = this.el;
    const slice = this.filtered.slice(this.rendered, this.rendered + PAGE_SIZE);
    const frag = document.createDocumentFragment();
    for (const v of slice) {
      const cls = activityClass(v.y);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'item';
      btn.dataset.id = v.id;
      btn.setAttribute('role', 'listitem');
      btn.innerHTML = `
        <span class="dot" style="background:${cls.color};color:${cls.color}"></span>
        <span class="item-main">
          <span class="item-name">${esc(v.zh || v.n)}${v.zh ? `<small>${esc(v.n)}</small>` : ''}</span>
          <span class="item-sub">${esc(tCountry(v.c))} · 最近喷发 ${esc(formatYear(v.y))}</span>
        </span>`;
      if (v.id === this.selectedId) btn.classList.add('is-active');
      frag.appendChild(btn);
    }
    this.rendered += slice.length;
    list.appendChild(frag);

    if (this.rendered < this.filtered.length) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'list-more';
      more.textContent = `加载更多（还有 ${this.filtered.length - this.rendered} 座）`;
      list.appendChild(more);
    } else if (this.filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'list-empty';
      empty.textContent = '没有找到匹配的火山';
      list.appendChild(empty);
    }
  }

  _highlightSelected(scroll) {
    for (const item of this.el.list.querySelectorAll('.item')) {
      const active = item.dataset.id === this.selectedId;
      item.classList.toggle('is-active', active);
      if (active && scroll) item.scrollIntoView({ block: 'nearest' });
    }
  }

  /* ---------- 详情面板 ---------- */

  select(v, { scroll = true } = {}) {
    this.selectedId = v ? v.id : null;
    this.currentV = v || null;
    this._highlightSelected(scroll);
    this.el.sidebar.classList.remove('is-open');

    if (!v) {
      this.detailOpen = false;
      this.el.detail.classList.remove('is-open');
      this.el.detail.setAttribute('aria-hidden', 'true');
      this.el.label.hidden = true;
      return;
    }

    const token = ++this.renderToken;
    this.detailOpen = true;
    this.el.detail.innerHTML = this._detailHtml(v);
    this.el.detail.classList.add('is-open');
    this.el.detail.setAttribute('aria-hidden', 'false');
    this.el.detail.querySelector('.detail-body').scrollTop = 0;
    this.el.label.innerHTML = `${esc(v.zh || v.n)}${v.zh ? `<small>${esc(v.n)}</small>` : ''}`;
    this.onLayoutChange?.();

    this.detailsPromise
      .then((details) => {
        this.details = details;
        const d = details[v.id];
        if (token !== this.renderToken) return;
        this._fillDetail(v, d);
      })
      .catch((err) => {
        console.warn('详情数据加载失败：', err);
      });
  }

  _detailHtml(v) {
    const cls = activityClass(v.y);
    const osm = `https://www.openstreetmap.org/?mlat=${v.la}&mlon=${v.lo}#map=11/${v.la}/${v.lo}`;
    const gmaps = `https://www.google.com/maps/search/?api=1&query=${v.la},${v.lo}`;
    const amap = amapUrl(v.la, v.lo, v.zh || v.n);
    const gvp = `https://volcano.si.edu/volcano.cfm?vn=${v.id}`;
    const facts = [
      ['海拔', formatElevation(v.el)],
      ['最近喷发', formatYear(v.y)],
      ['火山类型', tType(v.t)],
      ['经纬度', formatCoords(v.la, v.lo)],
      ['构造背景', translateTectonic(v.ts), true],
      ['主要岩石', tRock(v.rock)],
      ['地貌类型', tLandform(v.lf)],
      ['活动证据', tEvidence(v.ev)],
      ['所属火山区', `${tRegion(v.r)}${v.sr ? ` · ${tSubregion(v.sr)}` : ''}`, true]
    ];

    return `
      <header class="detail-head">
        <div>
          <p class="detail-kicker">${esc(tCountry(v.c))} · ${esc(tRegion(v.r))}</p>
          <h2>${esc(v.zh || v.n)}</h2>
          ${v.zh ? `<p class="detail-en">${esc(v.n)}</p>` : ''}
        </div>
        <button class="icon-btn" type="button" data-action="close" aria-label="关闭详情">×</button>
      </header>
      <div class="detail-body">
        <div data-slot="photo"></div>
        <div class="actions">
          <button class="btn btn-primary" type="button" data-action="locate">定位到此处</button>
          <button class="btn btn-terrain" type="button" data-action="terrain">看 3D 地形</button>
          <button class="btn btn-ghost" type="button" data-action="copy-link">复制链接</button>
          <a class="btn btn-ghost" href="${amap}" target="_blank" rel="noopener noreferrer">高德地图</a>
          <a class="btn btn-ghost" href="${osm}" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>
          <a class="btn btn-ghost" href="${gmaps}" target="_blank" rel="noopener noreferrer">Google 地图</a>
          <a class="btn btn-ghost" href="${gvp}" target="_blank" rel="noopener noreferrer">GVP 页面</a>
        </div>
        ${this._chinaLinksHtml(v)}
        <dl class="facts">
          ${facts
            .map(([k, val, wide]) => `<div${wide ? ' class="wide"' : ''}><dt>${k}</dt><dd>${esc(val)}</dd></div>`)
            .join('')}
        </dl>
        <div data-slot="intro"></div>
        <div data-slot="media"></div>
        <div data-slot="summary"></div>
        <p class="note">
          数据来源：史密森尼全球火山计划（GVP）全新世火山数据库。标记颜色表示最近一次喷发的时间：<span style="color:${cls.color}">${cls.label}</span>。
        </p>
      </div>`;
  }

  /** 打开数据洞察弹窗（首次打开时生成图表） */
  openDataModal() {
    const el = this.el;
    if (!el.dataBody.dataset.ready) {
      el.dataBody.innerHTML = this._buildDataCharts();
      el.dataBody.dataset.ready = '1';
    }
    el.dataModal.hidden = false;
    document.getElementById('data-close').focus();
  }

  /** 生成统计图表 HTML：年代分布 / 类型占比 / 地区分布 */
  _buildDataCharts() {
    const list = this.list;
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

    // 1) 年代分布（近现代 1800+）
    const decades = {};
    list.forEach((v) => {
      if (typeof v.y !== 'number' || v.y < 1800) return;
      const d = Math.floor(v.y / 10) * 10;
      decades[d] = (decades[d] || 0) + 1;
    });
    const decEntries = Object.entries(decades).map(([y, n]) => [Number(y), n]).sort((a, b) => a[0] - b[0]);
    const decMax = Math.max(1, ...decEntries.map((e) => e[1]));

    // 2) 类型占比（合并归一）
    const typeRaw = {};
    list.forEach((v) => {
      let t = v.t || '未知';
      if (/^Stratovolcano/.test(t)) t = '成层火山';
      else if (/^Shield/.test(t)) t = '盾状火山';
      else if (/^Caldera/.test(t)) t = '破火山口';
      else if (/^Complex|^Compound/.test(t)) t = '复合火山';
      else if (/volcanic field/i.test(t)) t = '火山区';
      else if (/Lava dome/.test(t)) t = '熔岩穹丘';
      else if (/Cone|cone/.test(t)) t = '火山锥';
      else if (/Fissure|Crater|Maar/.test(t)) t = '裂隙/火口';
      else if (t === '未知' || t === 'null') t = '其他/不明';
      else t = '其他';
      typeRaw[t] = (typeRaw[t] || 0) + 1;
    });
    const typeEntries = Object.entries(typeRaw).sort((a, b) => b[1] - a[1]);
    const typeTotal = list.length;
    const palette = ['#ff6a3d', '#ffb37a', '#ff8f5e', '#5b8fff', '#8fc0ff', '#c9a24b', '#7f8a9c', '#9aa8bd'];

    // 环形图
    let acc = 0;
    const R = 54, C = 2 * Math.PI * R;
    const donutSegments = typeEntries.map(([, n], i) => {
      const frac = n / typeTotal;
      const dash = `${frac * C} ${C - frac * C}`;
      const offset = -acc * C;
      acc += frac;
      return `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${palette[i % palette.length]}" stroke-width="16" stroke-dasharray="${dash}" stroke-dashoffset="${offset}" transform="rotate(-90 70 70)"><title>${n} 座</title></circle>`;
    }).join('');

    // 3) 地区分布 Top 6
    const regionRaw = {};
    list.forEach((v) => { if (v.r) regionRaw[v.r] = (regionRaw[v.r] || 0) + 1; });
    const regionEntries = Object.entries(regionRaw).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const regionShort = (s) => {
      const zh = tRegion(s);
      return zh.replace(/火山地区?$/i, '').replace(/火山群$/, '');
    };
    const regionMax = Math.max(1, ...regionEntries.map((e) => e[1]));

    return `
      <div class="data-grid">
        <section class="data-card data-card-wide">
          <h3>近现代喷发活动 <small>1800 年至今，按十年统计</small></h3>
          <div class="bar-chart">
            ${decEntries.map(([y, n]) => `
              <div class="bar-item" title="${y}s：${n} 座">
                <div class="bar-track"><div class="bar-fill" style="height:${Math.max(4, (n / decMax) * 100)}%"></div></div>
                <span class="bar-label">${String(y).slice(2)}</span>
              </div>`).join('')}
          </div>
        </section>
        <section class="data-card">
          <h3>火山类型占比</h3>
          <div class="donut-wrap">
            <svg viewBox="0 0 140 140" class="donut" aria-label="火山类型占比环形图">
              ${donutSegments}
              <text x="70" y="66" text-anchor="middle" class="donut-num">${typeTotal}</text>
              <text x="70" y="84" text-anchor="middle" class="donut-cap">座火山</text>
            </svg>
            <ul class="donut-legend">
              ${typeEntries.map(([t, n], i) => `<li><i style="background:${palette[i % palette.length]}"></i><span>${esc(t)}</span><b>${n}</b></li>`).join('')}
            </ul>
          </div>
        </section>
        <section class="data-card">
          <h3>主要火山分布区</h3>
          <div class="region-chart">
            ${regionEntries.map(([r, n]) => `
              <div class="region-row">
                <span class="region-name" title="${esc(r)}">${esc(regionShort(r))}</span>
                <div class="region-track"><div class="region-fill" style="width:${(n / regionMax) * 100}%"></div></div>
                <b>${n}</b>
              </div>`).join('')}
          </div>
        </section>
      </div>`;
  }

  /** 复制当前火山深链到剪贴板，带降级方案与按钮反馈 */
  async _copyShareLink(btn) {
    const url = location.href;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        ok = true;
      }
    } catch { /* 降级到 execCommand */ }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch { ok = false; }
    }
    const original = btn.textContent;
    btn.textContent = ok ? '已复制 ✓' : '复制失败';
    btn.classList.toggle('is-copied', ok);
    clearTimeout(this._copyTimer);
    this._copyTimer = setTimeout(() => {
      btn.textContent = original;
      btn.classList.remove('is-copied');
    }, 1600);
  }

  /** 生成国内平台搜索、卫星图与精选直链区块 */
  _chinaLinksHtml(v) {
    const groups = [
      { title: '图片 / 视频 / 百科', links: platformLinks(v) },
      { title: '卫星影像', links: satelliteLinks(v) },
      { title: '精选资料', links: curatedLinks(v) }
    ].filter((g) => g.links.length);

    return `
      <section class="block china-links">
        <h3>在国内查看更多</h3>
        ${groups.map((g) => `
          <div class="link-group">
            <p class="link-group-title">${esc(g.title)}</p>
            <div class="link-row">
              ${g.links.map((l) => `<a class="link-chip" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a>`).join('')}
            </div>
          </div>`).join('')}
      </section>`;
  }

  _fillDetail(v, d) {
    const body = this.el.detail.querySelector('.detail-body');
    if (!body) return;

    const photoSlot = body.querySelector('[data-slot="photo"]');
    if (d?.p) {
      const credit = (d.pcr || '').replace(/^Photo by\s+/i, '').trim();
      photoSlot.innerHTML = `
        <section class="block">
          <h3>实拍照片</h3>
          <figure class="photo">
            <img src="${esc(d.p)}" alt="${esc(v.zh || v.n)}" loading="lazy" referrerpolicy="no-referrer" />
            ${credit ? `<figcaption><span>摄影：${esc(credit)}</span></figcaption>` : ''}
          </figure>
          <p class="note">照片来源：史密森尼全球火山计划（GVP）。</p>
        </section>`;
    } else {
      photoSlot.innerHTML = '<div class="video-placeholder">暂无本火山的实拍照片。</div>';
    }

    const intro = d?.d || d?.o;
    if (intro) {
      const tags = (d?.tg || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
      body.querySelector('[data-slot="intro"]').innerHTML = `
        <section class="block">
          <h3>简介</h3>
          <p>${esc(intro)}</p>
          ${tags ? `<div class="tags">${tags}</div>` : ''}
        </section>`;
    }

    if (d?.s || d?.hs) {
      body.querySelector('[data-slot="summary"]').innerHTML = `
        <section class="block">
          <h3>地质摘要</h3>
          <details class="summary-toggle">
            <summary>查看英文原文（来自史密森尼全球火山计划 GVP）</summary>
            <p class="summary" data-role="summary-text">${d?.s ? esc(d.s) : '展开后加载…'}</p>
          </details>
        </section>`;
      const toggle = body.querySelector('.summary-toggle');
      toggle.addEventListener('toggle', () => {
        if (toggle.open && !d?.s) this._ensureSummary(v.id, toggle.querySelector('[data-role="summary-text"]'));
      });
    }

    this._refreshMedia();
  }

  async _ensureSummary(id, target) {
    if (!this.loadSummaries) {
      target.textContent = '暂无英文摘要';
      return;
    }
    if (!this.summaries) {
      target.textContent = '正在加载英文摘要…';
      const token = this.renderToken;
      try {
        this.summaries = await this.loadSummaries();
      } catch (err) {
        console.warn(err);
        target.textContent = '英文摘要加载失败';
        return;
      }
      if (token !== this.renderToken || !target.isConnected) return;
    }
    target.textContent = this.summaries[id]?.s || '暂无英文摘要';
  }

  /* ---------- 影像 ---------- */

  /** 只返回属于本火山自身的实拍视频，不使用其他火山的影像 */
  clipsFor(v) {
    if (!v) return [];
    return this.clips.filter((c) => Array.isArray(c.volcanoIds) && c.volcanoIds.includes(v.id));
  }

  _refreshMedia() {
    if (!this.detailOpen || !this.currentV) return;
    const slot = this.el.detail.querySelector('[data-slot="media"]');
    if (slot) slot.innerHTML = this._mediaHtml(this.currentV);
  }

  _mediaHtml(v) {
    const clips = this.clipsFor(v);
    if (!clips.length) return '';
    return `
      <section class="block">
        <h3>本火山实拍视频</h3>
        ${clips.map((clip) => this._videoHtml(clip)).join('')}
      </section>`;
  }

  /* ---------- 视频 ---------- */

  async _loadVideos() {
    try {
      const res = await fetch(`${BASE}videos/manifest.json`);
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      this.clips = (data.clips || []).map((c) => ({
        ...c,
        url: resolveMediaUrl(c.src, 'videos/'),
        posterUrl: resolveMediaUrl(c.poster, 'videos/')
      }));
    } catch {
      this.clips = [];
    }
    this._renderVideoTabs();
    this._refreshMedia();
  }

  _videoHtml(clip) {
    const license = clip.licenseUrl
      ? `<a href="${esc(clip.licenseUrl)}" target="_blank" rel="noopener noreferrer">${esc(clip.license)}</a>`
      : esc(clip.license);
    return `
      <div class="video-card">
        <video src="${esc(clip.url)}" ${clip.posterUrl ? `poster="${esc(clip.posterUrl)}"` : ''} controls playsinline preload="metadata"></video>
        <div class="video-info">${esc(clip.title)}</div>
      </div>
      ${clip.desc ? `<p class="note">${esc(clip.desc)}</p>` : ''}
      <p class="note">来源：${esc(clip.credit || '未知')}（${license}）${
        clip.source ? ` · <a href="${esc(clip.source)}" target="_blank" rel="noopener noreferrer">维基共享资源</a>` : ''
      }</p>`;
  }

  _renderVideoTabs() {
    this.el.videoTabs.innerHTML = this.clips
      .map((c) => `<button class="chip" type="button" data-clip="${esc(c.id)}">${esc(c.title)}</button>`)
      .join('');
  }

  openVideoModal(clip) {
    this._returnFocus = document.activeElement;
    this.el.modal.hidden = false;
    this._playClip(clip || this.currentClip || this.clips[0] || null);
    document.getElementById('video-close').focus();
  }

  closeVideoModal() {
    this.el.player.pause();
    this.el.modal.hidden = true;
    if (this._returnFocus && typeof this._returnFocus.focus === 'function') {
      this._returnFocus.focus();
    }
    this._returnFocus = null;
  }

  _playClip(clip) {
    const { player, videoEmpty, videoTitle, videoDesc, videoCredit, videoTabs } = this.el;
    this.currentClip = clip;
    for (const btn of videoTabs.querySelectorAll('[data-clip]')) {
      btn.classList.toggle('is-on', Boolean(clip && btn.dataset.clip === clip.id));
    }
    if (!clip) {
      player.pause();
      player.hidden = true;
      player.removeAttribute('src');
      videoEmpty.hidden = false;
      videoEmpty.textContent = '暂无视频。可在 manifest.json 中登记公开可访问的视频地址。';
      videoTitle.textContent = '';
      videoDesc.textContent = '';
      videoCredit.textContent = '';
      return;
    }
    videoEmpty.hidden = true;
    player.hidden = false;
    if (player.getAttribute('src') !== clip.url) {
      delete player.dataset.fallbackDone;
      player.src = clip.url;
      player.load();
    }
    if (clip.posterUrl) player.poster = clip.posterUrl;
    else player.removeAttribute('poster');
    player.play().catch(() => {});
    videoTitle.textContent = clip.title || '';
    videoDesc.textContent = clip.desc || '';
    const license = clip.licenseUrl
      ? `<a href="${esc(clip.licenseUrl)}" target="_blank" rel="noopener noreferrer">${esc(clip.license)}</a>`
      : esc(clip.license);
    videoCredit.innerHTML = [
      clip.credit ? `来源：${esc(clip.credit)}` : '',
      clip.license ? `许可：${license}` : '',
      clip.source ? `<a href="${esc(clip.source)}" target="_blank" rel="noopener noreferrer">在维基共享资源查看</a>` : ''
    ]
      .filter(Boolean)
      .join(' · ');
  }

  /* ---------- 悬浮提示与标签 ---------- */

  showTooltip(v, x, y) {
    const t = this.el.tooltip;
    if (this._tooltipId !== v.id) {
      this._tooltipId = v.id;
      t.innerHTML = `${esc(v.zh || v.n)}${v.zh ? `<small>${esc(v.n)}</small>` : ''}<small>${esc(tCountry(v.c))}</small>`;
    }
    t.style.left = `${x}px`;
    t.style.top = `${y}px`;
    t.hidden = false;
  }

  hideTooltip() {
    this.el.tooltip.hidden = true;
    this._tooltipId = null;
  }

  updateLabel(pos, visible) {
    const l = this.el.label;
    if (!visible) {
      l.hidden = true;
      return;
    }
    l.hidden = false;
    l.style.left = `${pos.x}px`;
    l.style.top = `${pos.y}px`;
  }
}
