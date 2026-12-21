/** 滚动叙事控制器：章节滚动只驱动状态切换，不另起渲染或相机状态机。 */
export class ScrollStory {
  constructor({ root, chapters, onChapter, onClose }) {
    this.root = root;
    this.chapters = chapters || [];
    this.onChapter = onChapter || null;
    this.onClose = onClose || null;
    this.active = false;
    this.index = -1;
    this.rafId = 0;
    this.lastFocus = null;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.content = root?.querySelector('[data-story-content]');
    this.progress = root?.querySelector('[data-story-progress]');
    this.closeBtn = root?.querySelector('[data-story-close]');
    this.prevBtn = root?.querySelector('[data-story-prev]');
    this.nextBtn = root?.querySelector('[data-story-next]');

    this._onScroll = () => {
      if (!this.active || this.reducedMotion || this.rafId) return;
      this.rafId = requestAnimationFrame(() => {
        this.rafId = 0;
        if (!this.active) return;
        const max = this.root.scrollHeight - this.root.clientHeight;
        const ratio = max > 0 ? this.root.scrollTop / max : 0;
        this.setProgress(ratio, false);
        const next = Math.round(ratio * Math.max(0, this.chapters.length - 1));
        // 滚动驱动只同步章节状态，不反向控制滚动位置，避免反馈回路抖动
        if (next !== this.index) this.go(next, true, false);
      });
    };

    root?.addEventListener('scroll', this._onScroll, { passive: true });
    this.closeBtn?.addEventListener('click', () => this.exit());
    this.prevBtn?.addEventListener('click', () => this.go(this.index - 1, true));
    this.nextBtn?.addEventListener('click', () => this.go(this.index + 1, true));
    root?.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.exit();
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') this.go(this.index + 1, true);
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') this.go(this.index - 1, true);
    });
  }

  start(index = 0) {
    if (!this.root || !this.chapters.length) return;
    this.active = true;
    this.lastFocus = document.activeElement;
    this.root.hidden = false;
    document.body.classList.add('story-scroll-active');
    this.root.scrollTop = 0;
    this.index = -1;
    this.go(index, true);
    this.closeBtn?.focus();
  }

  exit() {
    if (!this.active) return;
    this.active = false;
    if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = 0; }
    this.root.hidden = true;
    document.body.classList.remove('story-scroll-active');
    this.lastFocus?.focus?.();
    this.onClose?.();
  }

  go(index, notify = true, scroll = true) {
    if (!this.chapters.length) return;
    const next = Math.max(0, Math.min(this.chapters.length - 1, Number(index) || 0));
    this.index = next;
    const sections = this.root?.querySelectorAll('[data-story-chapter]') || [];
    sections.forEach((section, i) => section.classList.toggle('is-active', i === next));
    this.setProgress(next / Math.max(1, this.chapters.length - 1), true);
    // 状态通知与平滑动画解耦：减少动态效果时仍同步章节，只是不做平滑滚动
    if (notify) this.onChapter?.(next);
    if (!this.reducedMotion && scroll && this.root) {
      const target = sections[next];
      if (target) this.root.scrollTo({ top: target.offsetTop, behavior: 'smooth' });
    }
  }

  setProgress(value, fromGo = false) {
    const ratio = Math.max(0, Math.min(1, Number(value) || 0));
    if (this.progress) this.progress.style.transform = `scaleX(${ratio})`;
    if (!fromGo && !this.reducedMotion) {
      this.root?.style.setProperty('--story-progress', String(ratio));
    }
  }
}
