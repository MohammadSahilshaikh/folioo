// common.js - shared chrome.
// Mobile: neeche fixed tab bar (thumb ke paas, hamesha dikhta hai). Desktop/tablet: simple top nav.
// Koi hamburger nahi, koi custom cursor nahi - jitna simple ho sake.
import { CONFIG, waLink } from './config.js';
import { getSettings } from './supabase-client.js';
import { initReveal, initCounters, initPrefetch, initImages } from './lazy.js';

/* ================= Utils ================= */
export const $  = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** XSS guard - user ka data kabhi raw innerHTML me na jaye. */
export function esc(str = '') {
  return String(str).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** URL protocol guard - blocks javascript:, data:, vbscript: in href/src. */
export function safeUrl(url = '') {
  const s = String(url).trim();
  if (!s) return '';
  if (s.startsWith('/') || s.startsWith('./') || s.startsWith('#')) return s;
  try {
    const u = new URL(s, location.origin);
    return ['https:', 'http:', 'mailto:', 'tel:'].includes(u.protocol) ? u.href : '';
  } catch {
    return '';
  }
}

export const isEmail = v => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(String(v).trim());
export const isPhone = v => /^[0-9]{10}$/.test(String(v).replace(/\D/g, '').slice(-10));

export function debounce(fn, ms = 300) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export async function copy(text, msg = 'Copied successfully') {
  try { await navigator.clipboard.writeText(text); toast(msg, 'ok'); }
  catch { toast('Copy failed', 'err'); }
}

/* ================= Toast ================= */
export function toast(message, type = 'info', ms = 3600) {
  let box = $('#pf-toasts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'pf-toasts';
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    document.body.appendChild(box);
  }
  const el = document.createElement('div');
  el.className = `pf-toast pf-toast--${type}`;
  el.textContent = message;
  box.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 300); }, ms);
}

/* ================= Theme ================= */
export function initTheme() {
  document.documentElement.dataset.theme = 'light';
  localStorage.setItem('pf-theme', 'light');
}
function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('pf-theme', next);
}

const SUN = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
  stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/>
  <path d="M12 3.2V1.6M12 22.4v-1.6M20.8 12h1.6M1.6 12h1.6M18.2 5.8l1.1-1.1M4.7 19.3l1.1-1.1M18.2 18.2l1.1 1.1M4.7 4.7l1.1 1.1"/></svg>`;

/* ================= Icons ================= */
const ICON = {
  home:  '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z"/>',
  work:  '<rect x="3" y="4" width="8" height="7" rx="1.6"/><rect x="13" y="4" width="8" height="7" rx="1.6"/><rect x="3" y="13" width="8" height="7" rx="1.6"/><rect x="13" y="13" width="8" height="7" rx="1.6"/>',
    track: '<path d="M21 21l-4.35-4.35m-5.65 1.35a7 7 0 1 0 0-14 7 7 0 0 0 0 14z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',

  price: '<path d="M11.4 3H20a1 1 0 0 1 1 1v8.6a1 1 0 0 1-.3.7l-8 8a1 1 0 0 1-1.4 0l-8.6-8.6a1 1 0 0 1 0-1.4l8-8a1 1 0 0 1 .7-.3Z"/><circle cx="16.4" cy="7.6" r="1.5" fill="#0A0A0F"/>',
  start: '<path d="M12 4.5v15M4.5 12h15" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" fill="none"/>',
  whatsapp: '<path d="M12.04 2a9.9 9.9 0 0 0-8.5 15l-1.3 4.8 4.93-1.3A9.9 9.9 0 1 0 12.04 2Zm5.77 14.1c-.24.68-1.4 1.3-1.94 1.35-.5.05-1.13.07-1.82-.11a16.5 16.5 0 0 1-6.6-5.05c-.5-.68-1.16-1.8-1.16-3s.63-1.8.86-2.05a.9.9 0 0 1 .65-.3h.47c.15 0 .35-.06.55.42l.75 1.83c.06.13.1.28 0 .45l-.3.46-.44.48c-.14.14-.29.3-.12.58.16.28.73 1.2 1.56 1.95 1.08.96 1.98 1.26 2.26 1.4.28.15.45.12.61-.07l.88-1.02c.2-.24.37-.18.62-.09l1.76.83c.25.12.42.18.48.28.06.1.06.6-.18 1.28Z"/>',
  instagram: '<path d="M12 2.2c3.2 0 3.6 0 4.85.07 1.17.05 1.8.25 2.23.42.56.22.96.48 1.38.9.42.42.68.82.9 1.38.17.42.37 1.06.42 2.23.06 1.25.07 1.63.07 4.8s0 3.55-.07 4.8c-.05 1.17-.25 1.8-.42 2.23-.22.56-.48.96-.9 1.38-.42.42-.82.68-1.38.9-.42.17-1.06.37-2.23.42-1.25.06-1.63.07-4.85.07s-3.6 0-4.85-.07c-1.17-.05-1.8-.25-2.23-.42a3.8 3.8 0 0 1-1.38-.9 3.8 3.8 0 0 1-.9-1.38c-.17-.42-.37-1.06-.42-2.23C2.2 15.55 2.2 15.17 2.2 12s0-3.55.07-4.8c.05-1.17.25-1.8.42-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68 1.38-.9.42-.17 1.06-.37 2.23-.42C8.45 2.2 8.83 2.2 12 2.2Zm0 5.1a4.7 4.7 0 1 0 0 9.4 4.7 4.7 0 0 0 0-9.4Zm0 7.75a3.05 3.05 0 1 1 0-6.1 3.05 3.05 0 0 1 0 6.1Zm5.99-7.94a1.1 1.1 0 1 1-2.2 0 1.1 1.1 0 0 1 2.2 0Z"/>',
  facebook: '<path d="M13.5 22v-8h2.7l.4-3.1h-3.1V8.9c0-.9.25-1.5 1.55-1.5h1.65V4.63c-.29-.04-1.27-.13-2.41-.13-2.39 0-4.03 1.46-4.03 4.14v2.26H7.5V14h2.76v8h3.24Z"/>',
  github: '<path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.9 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.5 9.5 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85v2.74c0 .27.18.58.69.48A10 10 0 0 0 12 2Z"/>',
  linkedin: '<path d="M6.94 8.5H3.56V21h3.38V8.5ZM5.25 3a1.96 1.96 0 1 0 0 3.92 1.96 1.96 0 0 0 0-3.92ZM20.44 21h-3.37v-6.1c0-1.45-.03-3.32-2.02-3.32-2.03 0-2.34 1.58-2.34 3.21V21H9.34V8.5h3.24v1.71h.05a3.55 3.55 0 0 1 3.2-1.76c3.42 0 4.05 2.25 4.05 5.18V21Z"/>',
};
export function icon(name, size = 20) {
  if (!ICON[name]) return '';
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${ICON[name]}</svg>`;
}

/* ================= Nav model - sirf 4 core pages ================= */
const PAGES = [
    { href: 'index.html',   label: 'Home',    icon: 'home'     },
    { href: 'work.html',    label: 'Work',    icon: 'work'     },
    { href: 'track.html', label: 'Track', icon: 'track' },
    { href: 'contact.html', label: 'Contact', icon: 'whatsapp' }
  ];

function currentPage() {
  const f = location.pathname.split('/').pop();
  return !f ? 'index.html' : f;
}

/* ================= Top bar (tablet + desktop) ================= */
function buildTopBar() {
  const here = currentPage();
  const links = PAGES.map(p =>
    `<a href="${p.href}" class="nav-link${p.href === here ? ' is-active' : ''}">${p.label}</a>`
  ).join('');

  const header = document.createElement('header');
  header.className = 'pf-nav';
  header.innerHTML = `
    <div class="nav-inner">
      <a class="brand" href="index.html" aria-label="${CONFIG.BRAND} home">
        <span class="brand-mark" aria-hidden="true"></span>
        <span class="brand-text">${CONFIG.BRAND}</span>
      </a>
      <nav class="nav-links" aria-label="Main">${links}</nav>
      <div class="nav-actions">
        <a class="btn btn-primary btn-sm" href="order.html">Start your site</a>
      </div>
    </div>`;
  document.body.prepend(header);

  addEventListener('scroll', () => {
    header.classList.toggle('scrolled', scrollY > 20);
  }, { passive: true });
}

/* ================= Mobile: mini header + bottom tab bar ================= */
function buildMobileHeader() {
  const h = document.createElement('div');
  h.className = 'pf-mhead';
  h.innerHTML = `
    <a class="brand" href="index.html">
      <span class="brand-mark" aria-hidden="true"></span>
      <span class="brand-text">${CONFIG.BRAND}</span>
    </a>`;
  document.body.prepend(h);
}

function activeBuddyTab() {
  const f = currentPage();
  if (f === 'work.html') return 'work';
  if (f === 'order.html' || f === 'thank-you.html') return 'start';
  if (f === 'track.html') return 'track';
  if (f === 'contact.html') return 'contact';
  return 'home';
}

export function buddySvgMarkup() {
  return `
        <svg viewBox="0 0 64 80" fill="none" xmlns="http://www.w3.org/2000/svg">
          <g class="b-body">
            <!-- Celebration rays (Start / Track success) -->
            <g class="b-rays" stroke="#F59E0B" stroke-width="2.4" stroke-linecap="round">
              <line x1="12" y1="16" x2="6" y2="10"/>
              <line x1="52" y1="16" x2="58" y2="10"/>
              <line x1="18" y1="8" x2="15" y2="2"/>
              <line x1="46" y1="8" x2="49" y2="2"/>
            </g>

            <!-- Sitting dangling legs (Home, Work, Start, Contact) -->
            <g class="b-legs-sit">
              <g class="b-leg-l">
                <path d="M27 52 L24 67" stroke="#1E3A5F" stroke-width="7" stroke-linecap="round"/>
                <ellipse cx="23" cy="69" rx="5.6" ry="3.4" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.2"/>
                <path d="M18.5 69.5h8" stroke="#2563EB" stroke-width="1.4" stroke-linecap="round"/>
              </g>
              <g class="b-leg-r">
                <path d="M37 52 L40 67" stroke="#1E3A5F" stroke-width="7" stroke-linecap="round"/>
                <ellipse cx="41" cy="69" rx="5.6" ry="3.4" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.2"/>
                <path d="M36.5 69.5h8" stroke="#2563EB" stroke-width="1.4" stroke-linecap="round"/>
              </g>
            </g>

            <!-- Walking legs (Track nav) -->
            <g class="b-legs-walk">
              <g class="b-walk-l">
                <path d="M30 52 L27 65" stroke="#1E3A5F" stroke-width="6.5" stroke-linecap="round"/>
                <ellipse cx="29" cy="66.5" rx="5.4" ry="3.1" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.2"/>
              </g>
              <g class="b-walk-r">
                <path d="M34 52 L37 65" stroke="#1E3A5F" stroke-width="6.5" stroke-linecap="round"/>
                <ellipse cx="39" cy="66.5" rx="5.4" ry="3.1" fill="#FFFFFF" stroke="#0F172A" stroke-width="1.2"/>
              </g>
            </g>

            <!-- Left Arm -->
            <g class="b-arm-l">
              <path d="M22 41 L14 48" stroke="#2563EB" stroke-width="6" stroke-linecap="round"/>
              <circle cx="13" cy="49" r="3.4" fill="#FBD3B3" stroke="#7C2D12" stroke-width="0.9"/>
            </g>

            <!-- Right Arm -->
            <g class="b-arm-r">
              <path d="M42 41 L50 48" stroke="#1D4ED8" stroke-width="6" stroke-linecap="round"/>
              <circle cx="51" cy="49" r="3.4" fill="#FBD3B3" stroke="#7C2D12" stroke-width="0.9"/>
            </g>

            <!-- Hoodie Torso -->
            <rect x="21" y="37" width="22" height="19" rx="7" fill="#2563EB"/>
            <rect x="28.5" y="38" width="7" height="17" rx="2" fill="#FFFFFF"/>
            <path d="M23 39 Q32 45 41 39" stroke="#1D4ED8" stroke-width="2" fill="none" stroke-linecap="round"/>

            <!-- Work: smartphone held in front -->
            <g class="b-phone-scroll">
              <rect x="27" y="42" width="10" height="14" rx="2.2" fill="#0F172A" stroke="#38BDF8" stroke-width="1"/>
              <rect x="29" y="44" width="6" height="9" rx="1" fill="#1E293B"/>
            </g>
            <g class="b-scroll-lines" stroke="#38BDF8" stroke-width="1.8" stroke-linecap="round">
              <line x1="41" y1="44" x2="41" y2="51"/>
              <line x1="44.5" y1="42" x2="44.5" y2="48"/>
            </g>

            <!-- Head -->
            <g class="b-head">
              <!-- Ears -->
              <circle cx="19" cy="24" r="3.3" fill="#FBD3B3"/>
              <circle cx="45" cy="24" r="3.3" fill="#FBD3B3"/>
              <!-- Face -->
              <circle cx="32" cy="23" r="13.5" fill="#FBD3B3" stroke="#7C2D12" stroke-width="0.8"/>
              <!-- Cute messy dark hair -->
              <path d="M18 22 C17 11, 25 6, 33 7 C42 6, 47 12, 46 22 C44 17, 40 15, 36 16 C32 13, 27 14, 23 17 C21 17, 19 19, 18 22 Z" fill="#2A1C15"/>
              <path d="M26 9 Q32 4 38 9" stroke="#3F2A1F" stroke-width="2.2" fill="none" stroke-linecap="round"/>
              <!-- Eyebrows -->
              <path class="b-brow-l" d="M24 18.5 Q26.5 17 29 18.5" stroke="#2A1C15" stroke-width="1.4" fill="none" stroke-linecap="round"/>
              <path class="b-brow-r" d="M35 18.5 Q37.5 17 40 18.5" stroke="#2A1C15" stroke-width="1.4" fill="none" stroke-linecap="round"/>
              <!-- Eyes (blinking) -->
              <g class="b-eyes">
                <g class="b-eye-l">
                  <circle cx="27" cy="23.2" r="2.6" fill="#0F172A"/>
                  <circle cx="27.8" cy="22.3" r="0.9" fill="#FFFFFF"/>
                </g>
                <g class="b-eye-r">
                  <circle cx="37" cy="23.2" r="2.6" fill="#0F172A"/>
                  <circle cx="37.8" cy="22.3" r="0.9" fill="#FFFFFF"/>
                </g>
              </g>
              <!-- Playful closed eyes (hidden unless Email focus on Track) -->
              <g class="b-eyes-closed" stroke="#0F172A" stroke-width="2" fill="none" stroke-linecap="round">
                <path d="M24.2 23.8 Q27 20.8 29.8 23.8"/>
                <path d="M34.2 23.8 Q37 20.8 39.8 23.8"/>
              </g>
              <!-- Rosy cheeks -->
              <ellipse class="b-cheek-l" cx="23.2" cy="27.2" rx="2.3" ry="1.3" fill="#F97316" opacity="0.28"/>
              <ellipse class="b-cheek-r" cx="40.8" cy="27.2" rx="2.3" ry="1.3" fill="#F97316" opacity="0.28"/>
              <!-- Mouth expressions -->
              <path class="b-mouth-smile" d="M28.5 29 Q32 32.5 35.5 29" stroke="#7C2D12" stroke-width="1.6" fill="none" stroke-linecap="round"/>
              <path class="b-mouth-happy" d="M27.5 28.5 Q32 34.5 36.5 28.5 Z" fill="#9A3412"/>
              <ellipse class="b-mouth-talk" cx="32" cy="30" rx="2.6" ry="1.9" fill="#9A3412"/>
              <path class="b-mouth-confused" d="M29 30.2 Q30.8 29 32.2 30.2 Q33.8 31.3 35.4 29.8" stroke="#7C2D12" stroke-width="1.5" fill="none" stroke-linecap="round"/>
              <path class="b-mouth-wait" d="M29.6 30 Q32 30.9 34.4 30" stroke="#7C2D12" stroke-width="1.6" fill="none" stroke-linecap="round"/>

              <!-- Contact: phone held near ear + sound waves -->
              <g class="b-phone-call">
                <rect x="43" y="20" width="6.5" height="12" rx="1.8" fill="#0F172A" stroke="#38BDF8" stroke-width="0.9" transform="rotate(-14 46 26)"/>
              </g>
              <g class="b-call-waves" stroke="#0EA5E9" stroke-width="1.8" stroke-linecap="round" fill="none">
                <path d="M51 20 Q54 24 51 28"/>
                <path d="M54.5 18 Q59 24 54.5 30"/>
              </g>

              <!-- Subtle confused question mark (hidden unless Track invalid) -->
              <text class="b-qmark" x="49" y="13" fill="#2563EB" font-family="Space Grotesk, system-ui, sans-serif" font-size="11" font-weight="800">?</text>
            </g>

            <!-- Attentive loading dots (hidden unless Track loading) -->
            <g class="b-wait-dots" fill="#2563EB">
              <circle cx="27" cy="2.5" r="1.6"/>
              <circle cx="32" cy="2.5" r="1.6"/>
              <circle cx="37" cy="2.5" r="1.6"/>
            </g>

            <!-- Home wave arcs -->
            <g class="b-wave-lines" stroke="#0EA5E9" stroke-width="1.8" stroke-linecap="round" fill="none">
              <path d="M5 31 Q2.5 26 5.5 21"/>
              <path d="M9 30 Q7.2 26 9.5 22.5"/>
            </g>
          </g>
        </svg>`;
}

function buddyMarkup(tabName) {
  return `
    <div class="pf-buddy-layer" data-tab="${tabName}" aria-hidden="true">
      <div class="pf-buddy-road"></div>
      <svg class="pf-buddy-road-tree t1" viewBox="0 0 18 22"><rect x="7.5" y="13" width="3" height="9" rx="1" fill="#78350F"/><circle cx="9" cy="9" r="7" fill="#16A34A"/><circle cx="6.5" cy="7" r="2.2" fill="#4ADE80" opacity="0.6"/></svg>
      <svg class="pf-buddy-road-tree t2" viewBox="0 0 18 22"><rect x="7.5" y="13" width="3" height="9" rx="1" fill="#78350F"/><circle cx="9" cy="9" r="7" fill="#15803D"/><circle cx="6.5" cy="7" r="2.2" fill="#4ADE80" opacity="0.55"/></svg>
      <div class="pf-buddy" data-tab="${tabName}">
        ${buddySvgMarkup()}
      </div>
    </div>`;
}

const BUDDY_LABELS = { home: 'Home', work: 'Work', start: 'Start', track: 'Track', contact: 'Contact' };

function ensureBuddyCss() {
  if (!$('#pf-buddy-css')) {
    const css = document.createElement('link');
    css.id = 'pf-buddy-css';
    css.rel = 'stylesheet';
    css.href = 'assets/buddy.css?v=4';
    document.head.appendChild(css);
  }
}

function buddyTabFromHref(href = '') {
  const h = String(href).toLowerCase();
  if (h.includes('work')) return 'work';
  if (h.includes('order')) return 'start';
  if (h.includes('track')) return 'track';
  if (h.includes('contact')) return 'contact';
  return 'home';
}

function buildDesktopBuddy() {
  ensureBuddyCss();
  const tabName = activeBuddyTab();
  const dock = document.createElement('div');
  dock.className = 'pf-buddy-dock';
  dock.dataset.tab = tabName;
  dock.setAttribute('aria-hidden', 'true');
  dock.innerHTML =
    buddyMarkup(tabName) +
    `<div class="pf-buddy-dock-bar">
       <span class="pf-buddy-dock-fab">${icon('start', 15)}</span>
       <span class="pf-buddy-dock-label">${BUDDY_LABELS[tabName] || 'Home'}</span>
     </div>`;
  document.body.appendChild(dock);

  document.querySelectorAll('.pf-nav a').forEach(a => {
    a.addEventListener('pointerdown', () => {
      const next = buddyTabFromHref(a.getAttribute('href'));
      dock.dataset.tab = next;
      dock.querySelector('.pf-buddy-layer')?.setAttribute('data-tab', next);
      dock.querySelector('.pf-buddy')?.setAttribute('data-tab', next);
      const lbl = dock.querySelector('.pf-buddy-dock-label');
      if (lbl) lbl.textContent = BUDDY_LABELS[next] || 'Home';
    }, { passive: true });
  });
}

function buildTabBar() {
  ensureBuddyCss();

  const here = currentPage();
  const startActive = ['order.html', 'track.html', 'thank-you.html'].includes(here);
  const tabName = activeBuddyTab();

  const tab = (p) => {
    const on = p.href === here;
    return `<a href="${p.href}" class="tab${on ? ' is-active' : ''}" ${on ? 'aria-current="page"' : ''}>
      ${icon(p.icon, 21)}<span>${p.label}</span></a>`;
  };

  const bar = document.createElement('nav');
  bar.className = 'pf-tabs';
  bar.setAttribute('aria-label', 'Main');
  bar.innerHTML =
    buddyMarkup(tabName) +
    tab(PAGES[0]) +
    tab(PAGES[1]) +
    `<a href="order.html" class="tab tab-start${startActive ? ' is-active' : ''}" aria-label="Start your site">
       <span class="tab-fab">${icon('start', 22)}</span><span>Start</span></a>` +
    tab(PAGES[2]) +
    tab(PAGES[3]);

  // Smooth preview glide when tapping a tab before page transition
  bar.querySelectorAll('a.tab').forEach(a => {
    a.addEventListener('pointerdown', () => {
      const next = buddyTabFromHref(a.getAttribute('href'));
      bar.querySelector('.pf-buddy-layer')?.setAttribute('data-tab', next);
      bar.querySelector('.pf-buddy')?.setAttribute('data-tab', next);
    }, { passive: true });
  });

  document.body.appendChild(bar);
  document.body.classList.add('has-tabs');
}

/* ================= Footer (only on desktop Home page) ================= */
function buildFooter(socials, business) {
  if (currentPage() !== 'index.html') return;
  const email = (business && business.email) ? business.email : CONFIG.EMAIL;
  const hours = (business && business.hours) ? business.hours : CONFIG.HOURS;
  const s = { ...CONFIG.SOCIALS, ...(socials || {}) };
  const socialHtml = [['whatsapp', waLink()], ...Object.entries(s)]
    .filter(([k, v]) => safeUrl(v) && ICON[k])
    .map(([k, v]) =>
      `<a class="soc" href="${esc(safeUrl(v))}" target="_blank" rel="noopener noreferrer" aria-label="${esc(k)}">${icon(k, 16)}</a>`)
    .join('');

  const f = document.createElement('footer');
  f.className = 'pf-footer';
  f.innerHTML = `
    <div class="foot-wrap">
      <div class="foot-grid">
        <a class="foot-logo" href="index.html" aria-label="${CONFIG.BRAND} home">
          <svg class="pf-logo-glyph" viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true">
            <rect x="9" y="2" width="6" height="6"/>
            <rect x="3" y="9" width="6" height="6"/>
            <rect x="15" y="9" width="6" height="6"/>
            <rect x="3" y="16" width="6" height="6"/>
          </svg>
          <span>${CONFIG.BRAND}</span>
        </a>

        <div class="foot-right">
          <nav class="foot-nav" aria-label="Footer">
            <a href="work.html">Work</a>
            <a href="pricing.html">Pricing</a>
            <a href="reviews.html">Reviews</a>
            <a href="track.html">Track</a>
            <a href="contact.html">Contact</a>
          </nav>

          <div class="foot-contact">
            <a href="mailto:${esc(email)}">${esc(email)}</a>
            <span class="foot-meta">${esc(hours)}</span>
            <div class="foot-socials">${socialHtml}</div>
          </div>
        </div>
      </div>

      <div class="foot-bottom">
        <span>© ${new Date().getFullYear()} ${CONFIG.BRAND}. All rights reserved.</span>
        <span class="foot-legal"><a href="privacy.html">Privacy</a> · <a href="terms.html">Terms</a></span>
      </div>
    </div>`;
  document.body.appendChild(f);
}

/* ================= Desktop WhatsApp bubble ================= */
function buildWhatsApp(msg) {
  const a = document.createElement('a');
  a.className = 'wa-float';
  a.href = waLink(msg);
  a.target = '_blank'; a.rel = 'noopener';
  a.setAttribute('aria-label', 'Chat on WhatsApp');
  a.innerHTML = icon('whatsapp', 25) + '<span class="wa-tip">Chat on WhatsApp</span>';
  document.body.appendChild(a);
}

/* ================= Offline banner ================= */
function initOffline() {
  const show = () => {
    if (navigator.onLine) { $('#pf-offline')?.remove(); return; }
    if ($('#pf-offline')) return;
    const d = document.createElement('div');
    d.id = 'pf-offline';
    d.textContent = 'No internet connection.';
    document.body.appendChild(d);
  };
  addEventListener('online', show);
  addEventListener('offline', show);
  show();
}

/* ================= Motion: tactile ripple + pulse-to-confirm feedback ================= */
function initMotion() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.btn, .proj-btn, .fchip, .tab-fab');
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 0.65;
    const dot = document.createElement('span');
    dot.className = 'pf-ripple';
    dot.style.width = dot.style.height = `${size}px`;
    dot.style.left = `${e.clientX - rect.left}px`;
    dot.style.top = `${e.clientY - rect.top}px`;
    el.appendChild(dot);
    setTimeout(() => dot.remove(), 380);

    // 01. Pulse to confirm (capped <= 360ms)
    el.classList.remove('pf-pulse-confirm');
    void el.offsetWidth;
    el.classList.add('pf-pulse-confirm');
    setTimeout(() => el.classList.remove('pf-pulse-confirm'), 380);
  }, { passive: true });
}

/* ================= Maintenance overlay (controlled from Admin Settings) ================= */
function applySiteSettings(s) {
  if (!s) return;
  if (s.theme && s.theme.animations === 'reduced') {
    document.documentElement.dataset.motion = 'reduced';
  } else {
    delete document.documentElement.dataset.motion;
  }

  const maint = s.maintenance;
  const existing = $('#pf-maint');
  if (maint && maint.enabled) {
    if (existing) return;
    const overlay = document.createElement('div');
    overlay.id = 'pf-maint';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:24px;background:#E2E8F0;color:#0F172A;text-align:center;';
    const msg = esc(maint.message || 'We are updating the site. Back in a bit.');
    const wa = (s.business && s.business.whatsapp)
      ? 'https://wa.me/' + encodeURIComponent(String(s.business.whatsapp).replace(/\D/g, ''))
      : waLink();
    overlay.innerHTML = `
      <div style="width:min(460px,100%);background:#FFFFFF;border:1px solid rgba(15,23,42,0.12);border-radius:20px;padding:36px 28px;box-shadow:0 20px 50px -24px rgba(15,23,42,0.35);">
        <h2 style="margin:0 0 10px;font-family:'Space Grotesk',sans-serif;font-size:1.6rem;">${esc(CONFIG.BRAND)} — Updating</h2>
        <p style="margin:0 0 22px;color:#475569;line-height:1.6;">${msg}</p>
        <a class="btn btn-primary" href="${esc(wa)}" target="_blank" rel="noopener noreferrer">Contact on WhatsApp</a>
      </div>`;
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';
  } else if (existing) {
    existing.remove();
    document.body.style.overflow = '';
  }
}

/* ================= Vercel Web Analytics (production only) ================= */
function initAnalytics() {
  if (/^(localhost|127\.0\.0\.1)$/i.test(location.hostname)) return;
  if (document.getElementById('pf-va-script')) return;
  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  const s = document.createElement('script');
  s.id = 'pf-va-script';
  s.defer = true;
  s.src = '/_vercel/insights/script.js';
  document.head.appendChild(s);
}

/* ================= Boot ================= */
export async function boot({ waMessage, chrome = true } = {}) {
  document.body.dataset.page = currentPage();
  initTheme();
  initMotion();
  initAnalytics();

  if (chrome) {
    const mq = matchMedia('(max-width: 767px)');
    const hideMobileFooter = mq.matches || currentPage() !== 'index.html';
    if (mq.matches) { buildMobileHeader(); buildTabBar(); }
    else { buildTopBar(); buildWhatsApp(waMessage); buildDesktopBuddy(); }

    // phone ko landscape/rotate karne pe layout switch
    mq.addEventListener?.('change', () => location.reload());

    getSettings().then(s => {
      if (s.business && s.business.whatsapp) {
        const floatBtn = $('.wa-float');
        if (floatBtn) floatBtn.href = 'https://wa.me/' + encodeURIComponent(String(s.business.whatsapp).replace(/\D/g, '')) + '?text=' + encodeURIComponent(waMessage);
      }
      applySiteSettings(s);
      if (!hideMobileFooter) buildFooter(s.socials, s.business);
    }).catch(() => { if (!hideMobileFooter) buildFooter(null, null); });
  }

  initOffline();
  initPrefetch();
  initImages();
  initReveal();
  initCounters();
}
