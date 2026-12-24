// work.js — Full 3D animated showcase: sliding pill filters, search,
// interactive 3D tilt grid, 3D coverflow deck mode, & live preview modal.
import { boot, $, $$, esc, safeUrl } from './common.js?v=12';
import { getProjectsPage, sb } from './supabase-client.js';
import { skeleton, initReveal, initImages } from './lazy.js';

boot({ waMessage: 'Hi! I want to see more sample websites.' });

const PAGE_SIZE = 6;
let category = 'all';
let viewMode = 'grid';
let searchQ = '';
let offset = 0;
let total = 0;
let currentItems = [];

const grid = $('#workGrid');
const deckHost = $('#workDeckHost');
const loadWrap = $('#loadMoreWrap');
const loadBtn = $('#loadMoreBtn');
const countNum = $('#wkCountNum');
const searchInput = $('#wkSearch');
const searchWrap = $('#wkSearchWrap');
const searchClear = $('#wkSearchClear');

const LOCAL_DEMOS = {
  'khan bakery - business site': 'demos/khan-bakery.html',
  'ananya - student cv site': 'demos/ananya-cv.html',
  'dev mehta - freelance dev': 'demos/dev-mehta.html',
  'studio pixels - agency': 'demos/studio-pixels.html',
};

const LOCAL_THUMBS = {
  'mohammad sahil shaikh': 'assets/demos/sahil-portfolio.jpg?v=1',
  'priya designs - ui/ux portfolio': 'assets/demos/priya-designs.jpg?v=1',
  'khan bakery - business site': 'assets/demos/khan-bakery.jpg?v=1',
  'ananya - student cv site': 'assets/demos/ananya-cv.jpg?v=1',
  'dev mehta - freelance dev': 'assets/demos/dev-mehta.jpg?v=1',
  'studio pixels - agency': 'assets/demos/studio-pixels.jpg?v=1',
};

const RESUME_DEMOS = [
  {
    title: 'Software Engineer Resume (ATS 100%)',
    category: 'resume',
    description: 'Single-column Full-Stack Engineer resume with quantified impact & 1-click PDF print.',
    thumbnail_url: 'assets/demos/resume-software-engineer.svg?v=1',
    demo_url: 'demos/resume-software-engineer.html',
  },
  {
    title: 'Data Analyst Resume (ATS 100%)',
    category: 'resume',
    description: 'Clean executive Data Analyst CV built for SQL, BI dashboards, and KPI metrics.',
    thumbnail_url: 'assets/demos/resume-data-analyst.svg?v=1',
    demo_url: 'demos/resume-data-analyst.html',
  },
  {
    title: 'UI/UX Product Designer Resume (ATS 100%)',
    category: 'resume',
    description: 'Minimalist ATS-parsed Product Designer CV highlighting UX research & conversion lifts.',
    thumbnail_url: 'assets/demos/resume-product-designer.svg?v=1',
    demo_url: 'demos/resume-product-designer.html',
  },
  {
    title: 'Digital Marketing Manager Resume (ATS 100%)',
    category: 'resume',
    description: 'Growth-focused SEO & paid acquisition resume with ROAS and revenue results.',
    thumbnail_url: 'assets/demos/resume-digital-marketer.svg?v=1',
    demo_url: 'demos/resume-digital-marketer.html',
  },
  {
    title: 'B.Tech Fresher / Graduate Resume (ATS 100%)',
    category: 'resume',
    description: 'Entry-level graduate resume featuring internships, hackathons, and core projects.',
    thumbnail_url: 'assets/demos/resume-fresher-graduate.svg?v=1',
    demo_url: 'demos/resume-fresher-graduate.html',
  },
];

const isReduced = () =>
  matchMedia('(prefers-reduced-motion: reduce)').matches ||
  document.documentElement.dataset.motion === 'reduced';

function resolveThumbUrl(p) {
  const key = String(p.title || '').trim().toLowerCase();
  if (LOCAL_THUMBS[key]) return LOCAL_THUMBS[key];
  return safeUrl(p.thumbnail_url);
}

function resolveDemoUrl(p) {
  const raw = String(p.demo_url || '').trim();
  if (raw && raw !== '#') {
    const safe = safeUrl(raw);
    if (safe && !safe.endsWith('#')) return safe;
  }
  return LOCAL_DEMOS[String(p.title || '').trim().toLowerCase()] || '';
}

/* ---------------- Normalize removed categories (designer -> student, developer -> business) ---------------- */
function normalizeCategory(p) {
  const c = String(p.category || '').trim().toLowerCase();
  if (c === 'designer') return 'student';
  if (c === 'developer') return 'business';
  if (c === 'resume') return 'resume';
  if (c === 'student') return 'student';
  return 'business';
}

/* ---------------- Sliding Active Filter Pill ---------------- */
function moveSlider() {
  const slider = $('#wkPillSlider');
  const active = $('#filters .fchip.is-on');
  if (!slider || !active) return;
  slider.style.width = `${active.offsetWidth}px`;
  slider.style.transform = `translateX(${active.offsetLeft - 4}px)`;
}
window.addEventListener('resize', moveSlider, { passive: true });
document.fonts?.ready?.then(moveSlider);

/* ---------------- Calm Cursor Spotlight Sheen (steady cards, zero wobble) ---------------- */
function bindCardTilt(root) {
  if (!matchMedia('(hover: hover)').matches) return;
  root.querySelectorAll('.card.work').forEach(card => {
    if (card.dataset.tiltBound) return;
    card.dataset.tiltBound = '1';
    let raf = 0;
    card.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || isReduced()) return;
      const r = card.getBoundingClientRect();
      const px = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const py = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        card.style.setProperty('--wgx', `${(px * 100).toFixed(1)}%`);
        card.style.setProperty('--wgy', `${(py * 100).toFixed(1)}%`);
      });
    }, { passive: true });
    card.addEventListener('pointerleave', () => {
      cancelAnimationFrame(raf);
      card.style.removeProperty('--wgx');
      card.style.removeProperty('--wgy');
    }, { passive: true });
  });
}

/* ---------------- Interactive Live Preview Modal ---------------- */
const modal = $('#wkModal');
const modalTitle = $('#wkModalTitle');
const modalOpen = $('#wkModalOpen');
const modalFrame = $('#wkModalFrame');

function openPreview(title, rawUrl) {
  const safe = safeUrl(rawUrl);
  if (!safe || !modal) return;
  modalTitle.textContent = title || 'Live Preview';
  modalOpen.href = safe;
  modalFrame.src = safe;
  modal.classList.remove('is-mobile');
  $$('.wk-dev-toggle').forEach(b => b.classList.toggle('is-on', b.dataset.dev === 'desktop'));
  modal.classList.add('is-open');
  document.body.style.overflow = 'hidden';
}

function closePreview() {
  if (!modal) return;
  modal.classList.remove('is-open');
  modalFrame.src = 'about:blank';
  document.body.style.overflow = '';
}

$('#wkModalClose')?.addEventListener('click', closePreview);
modal?.addEventListener('click', (e) => { if (e.target === modal) closePreview(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modal?.classList.contains('is-open')) closePreview(); });
$$('.wk-dev-toggle').forEach(btn => {
  btn.addEventListener('click', () => {
    const mob = btn.dataset.dev === 'mobile';
    modal.classList.toggle('is-mobile', mob);
    $$('.wk-dev-toggle').forEach(b => b.classList.toggle('is-on', b === btn));
  });
});

function bindPreviewBtns(root) {
  root.querySelectorAll('.wk-preview-btn').forEach(btn => {
    if (btn.dataset.pvBound) return;
    btn.dataset.pvBound = '1';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openPreview(btn.dataset.title, btn.dataset.url);
    });
  });
}

/* ---------------- Card HTML (zero private tech-stack badges) ---------------- */
function cardHtml(p, i = 0, forDeck = false) {
  const thumb = resolveThumbUrl(p);
  const demo = resolveDemoUrl(p);
  const catLabel = normalizeCategory(p);
  const enterCls = forDeck ? '' : ' wk-enter';
  return `
    <article class="card work${enterCls}" style="--ci:${i % 6}">
      <span class="wk-glare" aria-hidden="true"></span>
      <div class="work-thumb">
        <span class="work-cat">${esc(catLabel)}</span>
        ${demo
          ? `<button type="button" class="wk-preview-btn" data-title="${esc(p.title)}" data-url="${esc(demo)}" aria-label="Quick preview ${esc(p.title)}">Preview</button>`
          : ''}
        ${thumb
          ? `<img data-src="${esc(thumb)}" alt="${esc(p.title)} website preview"
               loading="lazy" decoding="async" width="480" height="300">` : ''}
      </div>
      <div class="work-body">
        <h3>${esc(p.title)}</h3>
        <p>${esc((p.description || '').slice(0, 90))}</p>
        <div class="actions">
          ${demo
            ? `<a class="proj-btn" href="${esc(demo)}" target="_blank" rel="noopener noreferrer"><span>View Project</span><span class="proj-arr" aria-hidden="true">&rarr;</span></a>`
            : `<span class="tag">Coming soon</span>`}
        </div>
      </div>
    </article>`;
}

/* ---------------- 3D Coverflow Deck Mode on Work Page ---------------- */
function renderDeckMode(list) {
  grid.style.display = 'none';
  deckHost.style.display = 'block';
  loadWrap.style.display = 'none';

  if (!list.length) {
    deckHost.innerHTML = `<div class="empty"><h3>No demos found</h3><p>Try a different category or search keyword.</p></div>`;
    return;
  }

  const cards = list.map((p, i) => cardHtml(p, i, true));
  const count = cards.length;
  const arrowHtml = count > 1 ? `
    <button type="button" class="pf-deck-arrow pf-deck-arrow--prev" aria-label="Previous project">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
    </button>
    <button type="button" class="pf-deck-arrow pf-deck-arrow--next" aria-label="Next project">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
    </button>` : '';

  const hintHtml = count > 1 ? `
    <div class="pf-deck-footer">
      <div class="pf-deck-hint" aria-hidden="true">
        <span class="pf-hint-arr pf-hint-l">←</span>
        <span>Swipe to explore projects</span>
        <span class="pf-hint-arr pf-hint-r">→</span>
      </div>
    </div>` : '';

  deckHost.innerHTML = `
    <div class="pf-deck pf-deck--work" tabindex="0" aria-roledescription="carousel" aria-label="Projects 3D deck">
      <div class="pf-deck-stage">
        ${arrowHtml}
        <div class="pf-deck-track">
          ${cards.map((html, i) => `
            <div class="pf-deck-item" data-idx="${i}">
              <div class="pf-deck-inner">
                ${html}
                <span class="pf-deck-glare" aria-hidden="true"></span>
              </div>
            </div>`).join('')}
        </div>
      </div>
      ${hintHtml}
    </div>`;

  initImages(deckHost);
  bindPreviewBtns(deckHost);

  const deck = deckHost.querySelector('.pf-deck');
  const track = deckHost.querySelector('.pf-deck-track');
  const items = [...deckHost.querySelectorAll('.pf-deck-item')];
  let active = 0;

  const fitHeight = () => {
    if (!deck.isConnected) { window.removeEventListener('resize', fitHeight); return; }
    let maxH = 380;
    items.forEach(el => { if (el.offsetHeight > maxH) maxH = el.offsetHeight; });
    track.style.height = `${maxH + 46}px`;
  };
  const posFor = (i) => {
    let d = (i - active) % count;
    if (d > count / 2) d -= count;
    if (d < -count / 2) d += count;
    if (count === 2 && d === -1) return '1';
    return (d >= -2 && d <= 2) ? String(d) : 'out';
  };
  const render = () => {
    items.forEach((el, i) => {
      el.dataset.pos = posFor(i);
      el.setAttribute('aria-hidden', i === active ? 'false' : 'true');
    });
  };
  const go = (next) => {
    if (count <= 1) return;
    active = ((next % count) + count) % count;
    render();
  };

  render();
  requestAnimationFrame(fitHeight);
  setTimeout(fitHeight, 260);
  window.addEventListener('resize', fitHeight, { passive: true });

  if (count > 1) {
    deckHost.querySelector('.pf-deck-arrow--prev')?.addEventListener('click', () => go(active - 1));
    deckHost.querySelector('.pf-deck-arrow--next')?.addEventListener('click', () => go(active + 1));
    items.forEach((el, i) => el.addEventListener('click', (e) => {
      if (i === active) return;
      e.preventDefault();
      go(i);
    }));
    deck.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(active - 1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); go(active + 1); }
    });

    let sx = 0, sy = 0, dx = 0, dragging = false, horiz = null, moved = false;
    track.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      sx = e.clientX; sy = e.clientY; dx = 0; horiz = null; moved = false; dragging = true;
    }, { passive: true });
    track.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const cx = e.clientX - sx, cy = e.clientY - sy;
      if (horiz === null) {
        if (Math.abs(cx) < 8 && Math.abs(cy) < 8) return;
        horiz = Math.abs(cx) > Math.abs(cy);
        if (!horiz) { dragging = false; return; }
        track.classList.add('is-dragging');
        track.setPointerCapture?.(e.pointerId);
      }
      dx = cx;
      if (Math.abs(dx) > 10) moved = true;
      const clamped = Math.max(-140, Math.min(140, dx));
      track.style.setProperty('--drag-x', `${clamped}px`);
      track.style.setProperty('--drag-r', `${(clamped * 0.055).toFixed(2)}deg`);
      track.style.setProperty('--drag-ry', `${(clamped * 0.16).toFixed(2)}deg`);
    }, { passive: true });
    const endDrag = () => {
      if (!dragging && !track.classList.contains('is-dragging')) return;
      dragging = false;
      track.classList.remove('is-dragging');
      track.style.removeProperty('--drag-x');
      track.style.removeProperty('--drag-r');
      track.style.removeProperty('--drag-ry');
      if (horiz && Math.abs(dx) > 40) go(dx < 0 ? active + 1 : active - 1);
      dx = 0; horiz = null;
    };
    track.addEventListener('pointerup', endDrag);
    track.addEventListener('pointercancel', endDrag);
    track.addEventListener('click', (e) => {
      if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; }
    }, true);
  }
}

/* ---------------- Render active view ---------------- */
function filterBySearch(list) {
  const q = searchQ.trim().toLowerCase();
  if (!q) return list;
  return list.filter(p =>
    String(p.title || '').toLowerCase().includes(q) ||
    String(p.description || '').toLowerCase().includes(q) ||
    normalizeCategory(p).includes(q));
}

function renderCurrent() {
  const filtered = filterBySearch(currentItems);

  if (viewMode === 'deck') {
    renderDeckMode(filtered);
    return;
  }

  deckHost.style.display = 'none';
  grid.style.display = 'grid';

  if (!filtered.length) {
    grid.innerHTML = `<div class="empty" style="grid-column:1/-1">
      <h3>No demos match right now</h3>
      <p>Try another category or clear your search.</p></div>`;
    loadWrap.style.display = 'none';
    return;
  }

  grid.innerHTML = filtered.map((p, i) => cardHtml(p, i, false)).join('');
  initImages(grid);
  bindCardTilt(grid);
  bindPreviewBtns(grid);
  loadWrap.style.display = (!searchQ.trim() && category === 'all' && offset < total) ? 'block' : 'none';
}

/* ---------------- Load data (designer -> student, developer -> business) ---------------- */
async function loadPage(reset = false) {
  if (reset) {
    offset = 0;
    currentItems = [];
    if (viewMode === 'grid') grid.innerHTML = skeleton(6, 280);
  }
  loadBtn.disabled = true;
  loadBtn.textContent = 'Loading…';

  if (category === 'resume') {
    const { items: dbResumes } = await getProjectsPage({ category: 'resume', offset: 0, limit: 50 });
    currentItems = [
      ...dbResumes,
      ...RESUME_DEMOS.filter(r => !dbResumes.some(d => String(d.title || '').toLowerCase() === r.title.toLowerCase())),
    ];
    offset = currentItems.length;
    total = currentItems.length;
    loadBtn.disabled = false;
    loadBtn.textContent = 'Load more';
    renderCurrent();
    return;
  }

  // For Student / Business tabs, fetch all DB items so remapped Designer/Developer demos appear inside them
  if (category === 'student' || category === 'business') {
    const { items } = await getProjectsPage({ category: 'all', offset: 0, limit: 50 });
    currentItems = items.filter(p => normalizeCategory(p) === category);
    offset = currentItems.length;
    total = currentItems.length;
    loadBtn.disabled = false;
    loadBtn.textContent = 'Load more';
    renderCurrent();
    return;
  }

  const limit = (searchQ.trim() || viewMode === 'deck') ? 50 : PAGE_SIZE;
  const { items, total: t } = await getProjectsPage({ category: 'all', offset, limit });
  total = t;

  if (reset) currentItems = [];
  currentItems.push(...items);
  offset += items.length;

  // Under "All", append our 5 ATS resumes once all DB projects are displayed
  if (category === 'all' && offset >= total) {
    const existing = new Set(currentItems.map(d => String(d.title || '').toLowerCase()));
    RESUME_DEMOS.forEach(r => { if (!existing.has(r.title.toLowerCase())) currentItems.push(r); });
  }

  loadBtn.disabled = false;
  loadBtn.textContent = 'Load more';
  renderCurrent();
}

/* ---------------- Event wiring ---------------- */
$$('#filters .fchip').forEach(btn => {
  btn.addEventListener('click', () => {
    if (btn.classList.contains('is-on')) return;
    $$('#filters .fchip').forEach(b => b.classList.remove('is-on'));
    btn.classList.add('is-on');
    category = btn.dataset.cat;
    moveSlider();
    loadPage(true);
  });
});

$$('.wk-vbtn').forEach(btn => {
  btn.addEventListener('click', () => {
    if (btn.classList.contains('is-on')) return;
    viewMode = btn.dataset.view;
    $$('.wk-vbtn').forEach(b => {
      const on = b === btn;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (viewMode === 'deck' && offset < total && category !== 'resume') loadPage(true);
    else renderCurrent();
  });
});

let searchTimer = 0;
searchInput?.addEventListener('input', () => {
  searchQ = searchInput.value;
  searchWrap?.classList.toggle('has-val', Boolean(searchQ.trim()));
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (searchQ.trim() && offset < total && category !== 'resume') loadPage(true);
    else renderCurrent();
  }, 180);
});
searchClear?.addEventListener('click', () => {
  searchInput.value = '';
  searchQ = '';
  searchWrap?.classList.remove('has-val');
  renderCurrent();
  searchInput.focus();
});

loadBtn.addEventListener('click', () => loadPage(false));

initReveal('.reveal');
requestAnimationFrame(moveSlider);
loadPage(true);

// Realtime updates
sb.channel('public-work')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, () => {
    loadPage(true);
  })
  .subscribe();
