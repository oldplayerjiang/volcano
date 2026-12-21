/**
 * 全球火山 × 人类地标 真实比例尺高程天际线生成器（SVG）
 * 让抽象的海拔数字转化为直观的空间尺度震撼，支持点击任意火山剪影直接飞越。
 */

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const BENCHMARKS = [
  {
    id: '334050',
    name: '东太平洋海隆',
    sub: '洋中脊深海裂隙',
    el: -2500,
    shape: 'submarine'
  },
  {
    id: '243040',
    name: '洪阿汤加',
    sub: '水下基座约 1.8km',
    el: 114,
    baseEl: -1800,
    shape: 'caldera'
  },
  {
    id: null,
    name: '哈利法塔',
    sub: '人类最高建筑',
    el: 828,
    shape: 'tower'
  },
  {
    id: '211020',
    name: '维苏威',
    sub: '意大利那不勒斯',
    el: 1281,
    shape: 'stratovolcano'
  },
  {
    id: '305060',
    name: '长白山',
    sub: '天池破火山口',
    el: 2744,
    shape: 'caldera'
  },
  {
    id: '283030',
    name: '富士山',
    sub: '经典对称层状锥',
    el: 3776,
    shape: 'stratovolcano'
  },
  {
    id: '332020',
    name: '冒纳罗亚',
    sub: '自海底总高 ~9170m',
    el: 4170,
    baseEl: -5000,
    shape: 'shield'
  },
  {
    id: '355130',
    name: '萨拉多山',
    sub: '全球最高火山',
    el: 6879,
    shape: 'stratovolcano'
  }
];

export function buildScaleSkylineSvg(currentVolcano = null) {
  const items = BENCHMARKS.map((b) => ({ ...b, isCurrent: Boolean(currentVolcano && b.id === currentVolcano.id) }));

  if (currentVolcano && typeof currentVolcano.el === 'number' && !items.some((x) => x.isCurrent)) {
    const t = currentVolcano.t || '';
    const shape = currentVolcano.el < 0
      ? 'submarine'
      : /Shield/i.test(t)
        ? 'shield'
        : /Caldera/i.test(t)
          ? 'caldera'
          : 'stratovolcano';
    items.push({
      id: currentVolcano.id,
      name: (currentVolcano.zh || currentVolcano.n).replace(/火山$/, ''),
      sub: '当前观测目标',
      el: currentVolcano.el,
      shape,
      isCurrent: true
    });
    items.sort((a, b) => a.el - b.el);
  }

  const W = 860;
  const H = 264;
  const padL = 56;
  const padR = 24;
  const padT = 24;
  const padB = 46;
  const minEl = -5200;
  const maxEl = 9200;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const yOf = (m) => padT + (1 - (Math.max(minEl, Math.min(maxEl, m)) - minEl) / (maxEl - minEl)) * plotH;
  const seaY = yOf(0);
  const everestY = yOf(8849);

  const slotW = plotW / items.length;

  const silhouettes = items
    .map((item, idx) => {
      const cx = padL + slotW * (idx + 0.5);
      const peakY = yOf(item.el);
      const halfW = item.shape === 'shield' ? slotW * 0.48 : item.shape === 'tower' ? 4 : slotW * 0.36;
      const accent = item.isCurrent ? '#f5b971' : item.id ? '#ff6a3d' : '#7ad7ff';
      const fillId = item.isCurrent ? 'url(#skyGoldGrad)' : item.el < 0 ? 'url(#skySubGrad)' : 'url(#skyConeGrad)';

      let pathD = '';
      let extraSvg = '';

      if (item.shape === 'tower') {
        pathD = `M ${cx - 3.5} ${seaY} L ${cx - 1.8} ${peakY + 10} L ${cx} ${peakY} L ${cx + 1.8} ${peakY + 10} L ${cx + 3.5} ${seaY} Z`;
      } else if (item.shape === 'submarine') {
        const floorY = yOf(Math.min(-4600, item.el - 1500));
        pathD = `M ${cx - halfW} ${floorY} Q ${cx - halfW * 0.35} ${peakY + 8} ${cx - 4} ${peakY} L ${cx + 4} ${peakY} Q ${cx + halfW * 0.35} ${peakY + 8} ${cx + halfW} ${floorY} Z`;
      } else if (item.shape === 'shield') {
        pathD = `M ${cx - halfW} ${seaY} Q ${cx - halfW * 0.45} ${peakY + 4} ${cx} ${peakY} Q ${cx + halfW * 0.45} ${peakY + 4} ${cx + halfW} ${seaY} Z`;
        if (item.baseEl) {
          const baseY = yOf(item.baseEl);
          extraSvg = `<path d="M ${cx - halfW * 1.18} ${baseY} Q ${cx - halfW * 0.6} ${seaY + 8} ${cx - halfW} ${seaY} L ${cx + halfW} ${seaY} Q ${cx + halfW * 0.6} ${seaY + 8} ${cx + halfW * 1.18} ${baseY} Z"
            fill="rgba(60, 228, 255, 0.09)" stroke="rgba(60, 228, 255, 0.36)" stroke-width="1" stroke-dasharray="3,2" />`;
        }
      } else if (item.shape === 'caldera') {
        pathD = `M ${cx - halfW} ${seaY} L ${cx - 9} ${peakY} L ${cx - 4} ${peakY + 4} L ${cx + 4} ${peakY + 4} L ${cx + 9} ${peakY} L ${cx + halfW} ${seaY} Z`;
        if (item.baseEl) {
          const baseY = yOf(item.baseEl);
          extraSvg = `<path d="M ${cx - halfW * 1.15} ${baseY} L ${cx - halfW} ${seaY} L ${cx + halfW} ${seaY} L ${cx + halfW * 1.15} ${baseY} Z"
            fill="rgba(60, 228, 255, 0.1)" stroke="rgba(60, 228, 255, 0.36)" stroke-width="1" stroke-dasharray="3,2" />`;
        }
      } else {
        // 层状火山微凹侧坡
        pathD = `M ${cx - halfW} ${seaY} Q ${cx - halfW * 0.32} ${seaY - (seaY - peakY) * 0.45} ${cx - 3.2} ${peakY} L ${cx + 3.2} ${peakY} Q ${cx + halfW * 0.32} ${seaY - (seaY - peakY) * 0.45} ${cx + halfW} ${seaY} Z`;
      }

      const elevText = item.el < 0 ? `${item.el}m` : `+${item.el}m`;
      const labelY = Math.min(seaY - 6, peakY - 7);
      const attr = item.id ? `class="skyline-node ${item.isCurrent ? 'is-current' : ''}" data-jump-volcano="${esc(item.id)}"` : 'class="skyline-landmark"';

      return `
        <g ${attr}>
          <title>${esc(item.name)}（${elevText} · ${esc(item.sub)}）${item.id ? ' · 点击飞越' : ''}</title>
          ${extraSvg}
          <path d="${pathD}" fill="${item.shape === 'tower' ? '#7ad7ff' : fillId}" stroke="${accent}" stroke-width="${item.isCurrent ? '1.8' : '1.1'}" />
          <circle cx="${cx}" cy="${peakY}" r="${item.isCurrent ? 3.5 : 2.2}" fill="${accent}" />
          <text x="${cx}" y="${item.el < 0 ? peakY - 6 : labelY}" text-anchor="middle" fill="${item.isCurrent ? '#ffe4b5' : '#dce6f5'}" font-size="9.5" font-family="var(--font-mono)">${elevText}</text>
          <text x="${cx}" y="${H - 22}" text-anchor="middle" fill="${item.isCurrent ? '#f5b971' : '#eef3fb'}" font-size="10.5" font-weight="${item.isCurrent ? '700' : '500'}">${esc(item.name)}</text>
          <text x="${cx}" y="${H - 9}" text-anchor="middle" fill="#8293aa" font-size="8.5">${esc(item.sub)}</text>
        </g>`;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" class="skyline-svg" role="img" aria-label="全球火山与人类地标真实比例尺天际线对比">
      <defs>
        <linearGradient id="skyConeGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ff7a45" stop-opacity="0.72" />
          <stop offset="100%" stop-color="#233048" stop-opacity="0.32" />
        </linearGradient>
        <linearGradient id="skyGoldGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#f5b971" stop-opacity="0.9" />
          <stop offset="100%" stop-color="#ff5a28" stop-opacity="0.28" />
        </linearGradient>
        <linearGradient id="skySubGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#3ce4ff" stop-opacity="0.6" />
          <stop offset="100%" stop-color="#0b243d" stop-opacity="0.25" />
        </linearGradient>
      </defs>

      <!-- 深海层底色 -->
      <rect x="${padL}" y="${seaY}" width="${plotW}" height="${H - padB - seaY}" fill="rgba(22, 108, 180, 0.11)" />

      <!-- 珠峰参考线与高程网格 -->
      <line x1="${padL}" y1="${everestY}" x2="${W - padR}" y2="${everestY}" stroke="rgba(245, 185, 113, 0.32)" stroke-width="1" stroke-dasharray="4,4" />
      <text x="${W - padR - 4}" y="${everestY - 4}" text-anchor="end" fill="#d9aa6e" font-size="8.5">珠穆朗玛峰基准 8,849 m</text>

      ${[6000, 3000, 0, -3000].map((m) => {
        const y = yOf(m);
        return `
          <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="${m === 0 ? '#3ce4ff' : 'rgba(255,255,255,0.06)'}" stroke-width="${m === 0 ? '1.2' : '1'}" />
          <text x="${padL - 8}" y="${y + 3}" text-anchor="end" fill="${m === 0 ? '#6eeaff' : '#7f90a8'}" font-size="9" font-family="var(--font-mono)">${m === 0 ? '海平面 0m' : `${m}m`}</text>`;
      }).join('')}

      ${silhouettes}
    </svg>`;
}

