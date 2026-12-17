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
   */
  constructor({ list, detailsPromise, onSelect, onClose, onLocate, onLayoutChange, loadSummaries }) {
    this.list = list;
    this.onSelect = onSelect;
    this.onClose = onClose;
    this.onLocate = onLocate;
    this.onLayoutChange = onLayoutChange;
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

    el.search.addEventListener('input', () => {
      this.query = el.search.value;
      this.renderList();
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
      if (e.key !== 'Escape') return;
      if (!el.modal.hidden) this.closeVideoModal();
      else if (this.detailOpen) this.onClose();
    });
  }

  _renderLegend() {
    this.el.legend.innerHTML = ACTIVITY_CLASSES.map(
      (c) => `<div class="legend-item"><span class="dot" style="background:${c.color};color:${c.color}"></span>${c.label}</div>`
    ).join('');
  }

  setStats(text) {
    this.el.stats.textContent = text;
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
          <a class="btn btn-ghost" href="${amap}" target="_blank" rel="noopener noreferrer">高德地图</a>
          <a class="btn btn-ghost" href="${osm}" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>
          <a class="btn btn-ghost" href="${gmaps}" target="_blank" rel="noopener noreferrer">Google 地图</a>
          <a class="btn btn-ghost" href="${gvp}" target="_blank" rel="noopener noreferrer">GVP 页面</a>
        </div>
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
    this.el.modal.hidden = false;
    this._playClip(clip || this.currentClip || this.clips[0] || null);
  }

  closeVideoModal() {
    this.el.player.pause();
    this.el.modal.hidden = true;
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
    t.innerHTML = `${esc(v.zh || v.n)}${v.zh ? `<small>${esc(v.n)}</small>` : ''}<small>${esc(tCountry(v.c))}</small>`;
    t.style.left = `${x}px`;
    t.style.top = `${y}px`;
    t.hidden = false;
  }

  hideTooltip() {
    this.el.tooltip.hidden = true;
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
