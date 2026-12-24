// index.js - home page. Plans, work, reviews lazy load hote hain; FAQ content-driven hai.
import { boot, $, esc, safeUrl } from './common.js?v=12';
import { money, waLink } from './config.js';
import { getPlans, getProjects, getReviews, getContent, getSettings, sb } from './supabase-client.js';
import { lazySection, skeleton, initReveal, initImages } from './lazy.js';

boot({ waMessage: 'Hi! I would like to get a portfolio website built.' });

/* ---------------- 3D Interactive Pointer Tilt (Hero Stage + Cards) ---------------- */
(function init3DMotion() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const stage = $('#hero3dStage');
  const rig = $('#hero3dRig');
  if (stage && rig) {
    let raf = 0;
    stage.addEventListener('pointermove', (e) => {
      if (document.documentElement.dataset.motion === 'reduced') return;
      const r = stage.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        rig.classList.add('is-tilting');
        rig.style.transform = `rotateY(${x * 20 - 6}deg) rotateX(${-y * 16 + 4}deg) translateY(-4px)`;
      });
    }, { passive: true });
    stage.addEventListener('pointerleave', () => {
      rig.classList.remove('is-tilting');
      rig.style.transform = '';
    });
  }

  // Subtle 3D tilt on portfolio & review cards (desktop pointers only, outside 3D decks)
  if (!matchMedia('(hover: hover)').matches) return;
  document.addEventListener('pointermove', (e) => {
    if (document.documentElement.dataset.motion === 'reduced') return;
    const card = e.target.closest('.card.work, .card.rev');
    if (!card || card.closest('.pf-deck')) return;
    const r = card.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    card.style.transform = `perspective(800px) rotateY(${x * 9}deg) rotateX(${-y * 9}deg) translateY(-5px)`;
  }, { passive: true });
  document.addEventListener('pointerout', (e) => {
    const card = e.target.closest('.card.work, .card.rev');
    if (card && !card.closest('.pf-deck') && !card.contains(e.relatedTarget)) {
      card.style.transform = '';
    }
  }, { passive: true });
})();

/* Canvas - sirf desktop pe, aur admin Settings toggle ON ho tabhi. */
if (window.matchMedia('(min-width: 768px)').matches) {
  const load = async () => {
    const s = await getSettings().catch(() => ({}));
    if (s && s.theme && s.theme.canvas === false) return;
    const { initCanvas } = await import('./canvas-bg.js');
    initCanvas('network');
  };
  if (window.requestIdleCallback) requestIdleCallback(load, { timeout: 1500 });
  else setTimeout(load, 600);
}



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

/* ---------------- Reusable 3D Stacked Coverflow Deck ---------------- */
function build3DDeck(host, itemsHtml, { variant = 'work', label = 'Showcase' } = {}) {
  const count = itemsHtml.length;
  if (!count) return null;

  const arrowHtml = count > 1 ? `
    <button type="button" class="pf-deck-arrow pf-deck-arrow--prev" aria-label="Previous ${esc(label)}">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
    </button>
    <button type="button" class="pf-deck-arrow pf-deck-arrow--next" aria-label="Next ${esc(label)}">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
    </button>` : '';

  const stackHintHtml = count > 1 ? `
    <div class="pf-deck-footer">
      <div class="pf-deck-hint" aria-hidden="true">
        <span class="pf-hint-arr pf-hint-l">←</span>
        <span>Swipe to explore ${esc(label)}s</span>
        <span class="pf-hint-arr pf-hint-r">→</span>
      </div>
    </div>` : '';

  host.innerHTML = `
    <div class="pf-deck pf-deck--${variant}" tabindex="0" aria-roledescription="carousel" aria-label="${esc(label)}">
      <div class="pf-deck-stage">
        ${arrowHtml}
        <div class="pf-deck-track">
          ${itemsHtml.map((html, i) => `
            <div class="pf-deck-item" data-idx="${i}">
              <div class="pf-deck-inner">
                ${html}
                <span class="pf-deck-glare" aria-hidden="true"></span>
              </div>
            </div>`).join('')}
        </div>
      </div>
      ${stackHintHtml}
    </div>`;

  const deck = host.querySelector('.pf-deck');
  const track = host.querySelector('.pf-deck-track');
  const items = [...host.querySelectorAll('.pf-deck-item')];
  let active = 0;
  let paused = false;
  let autoTimer = 0;
  const AUTO_MS = 4600;
  const reduceMotion = () =>
    matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.motion === 'reduced';

  const fitHeight = () => {
    if (!deck.isConnected) { window.removeEventListener('resize', fitHeight); return; }
    let maxH = variant === 'work' ? 370 : 250;
    items.forEach(el => {
      const h = el.offsetHeight;
      if (h > maxH) maxH = h;
    });
    track.style.height = `${maxH + 46}px`;
  };

  const posFor = (i) => {
    let d = (i - active) % count;
    if (d > count / 2) d -= count;
    if (d < -count / 2) d += count;
    if (count === 2 && d === -1) return '1';
    if (d === 0) return '0';
    if (d === 1) return '1';
    if (d === -1) return '-1';
    if (d === 2) return '2';
    if (d === -2) return '-2';
    return 'out';
  };

  const scheduleAuto = () => {
    clearInterval(autoTimer);
    deck.classList.toggle('is-paused', paused);
    if (count <= 1 || paused || reduceMotion()) return;
    autoTimer = setInterval(() => {
      if (!deck.isConnected) { clearInterval(autoTimer); return; }
      if (document.hidden) return;
      active = (active + 1) % count;
      render();
    }, AUTO_MS);
  };

  const render = () => {
    items.forEach((el, i) => {
      el.dataset.pos = posFor(i);
      el.setAttribute('aria-hidden', i === active ? 'false' : 'true');
      if (i !== active) {
        el.style.removeProperty('--tilt-x');
        el.style.removeProperty('--tilt-y');
        el.style.removeProperty('--glare-x');
        el.style.removeProperty('--glare-y');
      }
    });
  };

  const go = (next, manual = true) => {
    if (count <= 1) return;
    active = ((next % count) + count) % count;
    render();
    if (manual) scheduleAuto();
  };

  render();
  requestAnimationFrame(fitHeight);
  setTimeout(fitHeight, 260);
  window.addEventListener('resize', fitHeight, { passive: true });

  if (count > 1) {
    host.querySelector('.pf-deck-arrow--prev')?.addEventListener('click', () => go(active - 1));
    host.querySelector('.pf-deck-arrow--next')?.addEventListener('click', () => go(active + 1));

    // Click peeking side card to pull it to front
    items.forEach((el, i) => {
      el.addEventListener('click', (e) => {
        if (i === active) return;
        e.preventDefault();
        go(i);
      });
    });

    // Keyboard navigation when deck focused
    deck.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(active - 1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); go(active + 1); }
    });

    // Pause autoplay while hovering or focusing the deck
    deck.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') { paused = true; scheduleAuto(); }
    });
    deck.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') { paused = false; scheduleAuto(); }
      const act = items[active];
      if (act) {
        act.style.removeProperty('--tilt-x');
        act.style.removeProperty('--tilt-y');
        act.style.removeProperty('--glare-x');
        act.style.removeProperty('--glare-y');
      }
    });
    deck.addEventListener('focusin', () => { paused = true; scheduleAuto(); });
    deck.addEventListener('focusout', (e) => {
      if (!deck.contains(e.relatedTarget)) { paused = false; scheduleAuto(); }
    });

    // Live interactive 3D tilt + glossy glare reflection on desktop active card
    if (matchMedia('(hover: hover)').matches) {
      let tiltRaf = 0;
      track.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse' || reduceMotion() || track.classList.contains('is-dragging')) return;
        const act = items[active];
        if (!act) return;
        const r = act.getBoundingClientRect();
        const px = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
        const py = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
        cancelAnimationFrame(tiltRaf);
        tiltRaf = requestAnimationFrame(() => {
          act.style.setProperty('--tilt-x', `${((0.5 - py) * 14).toFixed(2)}deg`);
          act.style.setProperty('--tilt-y', `${((px - 0.5) * 16).toFixed(2)}deg`);
          act.style.setProperty('--glare-x', `${(px * 100).toFixed(1)}%`);
          act.style.setProperty('--glare-y', `${(py * 100).toFixed(1)}%`);
        });
      }, { passive: true });
    }

    // Smooth finger swipe (touch + drag) with live 3D rotation — preserves vertical scroll
    let startX = 0, startY = 0, dx = 0, dragging = false, horiz = null, moved = false;

    track.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      startX = e.clientX;
      startY = e.clientY;
      dx = 0;
      horiz = null;
      moved = false;
      dragging = true;
      paused = true;
      scheduleAuto();
    }, { passive: true });

    track.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const curX = e.clientX - startX;
      const curY = e.clientY - startY;
      if (horiz === null) {
        if (Math.abs(curX) < 8 && Math.abs(curY) < 8) return;
        horiz = Math.abs(curX) > Math.abs(curY);
        if (!horiz) { dragging = false; paused = false; scheduleAuto(); return; }
        track.classList.add('is-dragging');
        track.setPointerCapture?.(e.pointerId);
      }
      dx = curX;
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
      const swiped = horiz && Math.abs(dx) > 40;
      const dir = dx < 0 ? 1 : -1;
      dx = 0;
      horiz = null;
      paused = false;
      if (swiped) go(active + dir, true);
      else scheduleAuto();
    };

    track.addEventListener('pointerup', endDrag);
    track.addEventListener('pointercancel', endDrag);
    track.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') endDrag();
    });

    // Prevent accidental link click right after a horizontal swipe
    track.addEventListener('click', (e) => {
      if (moved) {
        e.preventDefault();
        e.stopPropagation();
        moved = false;
      }
    }, true);

    // Start gentle auto-rotation once visible in viewport
    scheduleAuto();
  }

  return deck;
}

/* ---------------- Work ---------------- */
let renderHomeProjects = null;
lazySection($('#workSection'), async (sec) => {
  renderHomeProjects = async () => {
    const grid = sec.querySelector('#workGrid');
    grid.innerHTML = skeleton(1, 320);

    let list = await getProjects({ limit: 6, featuredOnly: true });
    if (list.length < 3) list = await getProjects({ limit: 6 });

    if (!list.length) {
      grid.innerHTML = `<div class="card">
        <h3>Demos coming soon</h3>
        <p style="color:var(--muted);font-size:.9rem">Request sample websites on WhatsApp in the meantime.</p>
        <a class="btn btn-sm" href="${waLink('Kuch sample websites dikhaiye')}" target="_blank" rel="noopener">Request samples</a>
      </div>`;
      return;
    }

    const cards = list.map((p) => {
      const thumb = resolveThumbUrl(p);
      const demo = resolveDemoUrl(p);
      return `
      <article class="card work">
        <div class="work-thumb">${thumb
          ? `<img data-src="${esc(thumb)}" alt="${esc(p.title)} website preview"
               loading="lazy" decoding="async" width="480" height="300">` : ''}</div>
        <div class="work-body">
          <h3>${esc(p.title)}</h3>
          <p>${esc((p.description || '').slice(0, 80))}</p>
          ${demo
            ? `<a class="proj-btn" href="${esc(demo)}" target="_blank" rel="noopener noreferrer"><span>View Project</span><span class="proj-arr" aria-hidden="true">&rarr;</span></a>`
            : ''}
        </div>
      </article>`;
    });

    build3DDeck(grid, cards, { variant: 'work', label: 'project' });
    initImages(grid);
  };
  await renderHomeProjects();
});

// Realtime updates for projects
sb.channel('public-projects-home')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, payload => {
    if (renderHomeProjects) renderHomeProjects();
  })
  .subscribe();

/* ---------------- Reviews ---------------- */
let renderHomeReviews = null;
lazySection($('#revSection'), async (sec) => {
  renderHomeReviews = async () => {
    const rail = sec.querySelector('#revRail');
    rail.innerHTML = skeleton(1, 220);
    const list = await getReviews({ limit: 6 });

    if (!list.length) {
      rail.innerHTML = `<div class="card">
        <h3>Your review could be first</h3>
        <p style="color:var(--muted);font-size:.9rem;margin:0">
          We'll ask for your feedback after your site goes live.</p></div>`;
      return;
    }

    const cards = list.map(r => {
      const rating = Math.max(1, Math.min(5, Number(r.rating) || 5));
      return `
      <article class="card rev">
        <span class="rev-quote-mark" aria-hidden="true">“</span>
        <div class="rev-top">
          <div class="stars" aria-label="${rating} out of 5">${'★'.repeat(rating)}<span class="stars-dim">${'★'.repeat(5 - rating)}</span></div>
          <span class="rev-score">${rating}.0</span>
        </div>
        <p>${esc(r.comment)}</p>
        <div class="rev-who">
          <span class="avatar" aria-hidden="true">${esc((r.name || '?').trim()[0].toUpperCase())}</span>
          <div class="rev-meta">
            <b>${esc(r.name)}</b>
            <small>${esc(r.plan_name || 'Portfolio website')} <span class="rev-verified">✓ Verified</span></small>
          </div>
        </div>
      </article>`;
    });

    build3DDeck(rail, cards, { variant: 'reviews', label: 'review' });
  };
  await renderHomeReviews();
});

// Realtime updates
sb.channel('public-reviews-home')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'reviews' }, payload => {
    if (renderHomeReviews) renderHomeReviews();
  })
  .subscribe();

/* ---------------- FAQ ---------------- */
const FAQ_DEFAULT = [
  ['Do I need to pay anything to see the demo?',
   'No. Your total cost from ordering to seeing the demo is ₹0. First payment only after you see the demo and are satisfied.'],
  ['What if I don\'t like the demo?',
   'You pay nothing. We\'ll first make revisions; if it still doesn\'t work for you, we cancel the order - no charges at all.'],
  ['How many revisions can I request?',
   'Unlimited during the demo stage. After going live, minor text and photo changes are free for one year.'],
  ['What about domain and hosting costs?',
   'Domain at actual cost (~₹800/year). We add zero markup and set it up for free. Hosting is included in our plans.'],
  ['I don\'t have a CV - can you still build my site?',
   'Yes. The form has a "write content for me" option - we ask 2-3 questions and write it for you.'],
  ['Is my CV and photo safe with you?',
   'They are used only to build your website and never shared with anyone. Ask us and we\'ll delete them.'],
];

(async function faq() {
  const box = $('#faqList');
  if (!box) return;
  const c = await getContent('index');
  const items = Array.isArray(c.faq) && c.faq.length ? c.faq : FAQ_DEFAULT;

  box.innerHTML = items.map((it, i) => {
    const [q, a] = Array.isArray(it) ? it : [it.q, it.a];
    const num = String(i + 1).padStart(2, '0');
    return `
      <details class="faq-item" style="--faq-i:${i}">
        <summary class="faq-q">
          <span class="faq-num" aria-hidden="true">${num}</span>
          <span class="faq-title">${esc(q)}</span>
          <span class="faq-toggle" aria-hidden="true"><i></i><i></i></span>
        </summary>
        <div class="faq-ans-wrap">
          <div class="faq-ans-inner">
            <p class="ans">${esc(a)}</p>
          </div>
        </div>
      </details>`;
  }).join('');

  // Smooth single-open accordion with crisp expand/collapse feel
  const all = [...box.querySelectorAll('details.faq-item')];
  all.forEach(d => {
    d.addEventListener('toggle', () => {
      if (d.open) {
        all.forEach(other => { if (other !== d && other.open) other.open = false; });
      }
    });
  });

  // Live 3D mouse-tilt + glossy spotlight sheen on FAQ cards (desktop hover)
  if (matchMedia('(hover: hover)').matches) {
    all.forEach(card => {
      let raf = 0;
      card.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse' || document.documentElement.dataset.motion === 'reduced') return;
        const r = card.getBoundingClientRect();
        const px = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
        const py = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
          card.classList.add('is-tilting');
          card.style.setProperty('--fq-rx', `${((0.5 - py) * 5).toFixed(2)}deg`);
          card.style.setProperty('--fq-ry', `${((px - 0.5) * 5).toFixed(2)}deg`);
          card.style.setProperty('--fq-gx', `${(px * 100).toFixed(1)}%`);
          card.style.setProperty('--fq-gy', `${(py * 100).toFixed(1)}%`);
        });
      }, { passive: true });
      card.addEventListener('pointerleave', () => {
        cancelAnimationFrame(raf);
        card.classList.remove('is-tilting');
        card.style.removeProperty('--fq-rx');
        card.style.removeProperty('--fq-ry');
        card.style.removeProperty('--fq-gx');
        card.style.removeProperty('--fq-gy');
      }, { passive: true });
    });
  }

  const help = $('#faqHelp');
  if (help) {
    help.innerHTML = `
      <a class="faq-wa-pill" href="${waLink('Hi! I have a quick question about my website.')}" target="_blank" rel="noopener noreferrer">
        <span class="faq-wa-dot" aria-hidden="true"></span>
        <span>Still have a question? <b>Ask on WhatsApp</b></span>
        <span class="proj-arr" aria-hidden="true">&rarr;</span>
      </a>`;
  }

  const ld = document.createElement('script');
  ld.type = 'application/ld+json';
  ld.textContent = JSON.stringify({
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: items.map(it => {
      const [q, a] = Array.isArray(it) ? it : [it.q, it.a];
      return { '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } };
    }),
  });
  document.head.appendChild(ld);
})();
