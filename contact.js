// contact.js
import { boot, $, $$, esc, safeUrl, isEmail, isPhone, toast, icon } from './common.js?v=12';
import { CONFIG, waLink } from './config.js';
import { attachBotGuard } from './antibot.js';
import { insertMessage, getSettings } from './supabase-client.js';

boot({ waMessage: 'Hi! I wanted to ask something.' });

/* ---------------- Smooth Spotlight Sheen & Focus State (rock-solid, zero shake) ---------------- */
(function initContactCards3D() {
  const isReduced = () =>
    matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.motion === 'reduced';
  $$('.ct-card').forEach(card => {
    card.addEventListener('focusin', () => card.classList.add('is-focused'));
    card.addEventListener('focusout', (e) => {
      if (!card.contains(e.relatedTarget)) card.classList.remove('is-focused');
    });
    if (!matchMedia('(hover: hover)').matches) return;
    let raf = 0;
    card.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || isReduced()) return;
      const r = card.getBoundingClientRect();
      const px = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const py = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        card.style.setProperty('--cgx', `${(px * 100).toFixed(1)}%`);
        card.style.setProperty('--cgy', `${(py * 100).toFixed(1)}%`);
      });
    }, { passive: true });
    card.addEventListener('pointerleave', () => {
      cancelAnimationFrame(raf);
      card.style.removeProperty('--cgx');
      card.style.removeProperty('--cgy');
    }, { passive: true });
  });
})();

$('#waBtn').href = waLink('Hi! I want to talk about a website.');
$('#infoEmail').textContent = CONFIG.EMAIL;
$('#infoHours').textContent = CONFIG.HOURS;

getSettings().then(s => {
  if (s.business) {
    if (s.business.email) $('#infoEmail').textContent = s.business.email;
    if (s.business.hours) $('#infoHours').textContent = s.business.hours;
    if (s.business.whatsapp) $('#waBtn').href = 'https://wa.me/' + encodeURIComponent(String(s.business.whatsapp).replace(/\D/g, '')) + '?text=' + encodeURIComponent('Hi! I want to talk about a website.');
  }
  const socials = { ...CONFIG.SOCIALS, ...(s.socials || {}) };
  const box = $('#socialsCard');
  box.innerHTML = Object.entries(socials)
    .filter(([k, v]) => safeUrl(v) && ['instagram', 'facebook', 'github', 'linkedin'].includes(k))
    .map(([k, v]) => `<a class="soc2" href="${esc(safeUrl(v))}" target="_blank" rel="noopener noreferrer" aria-label="${esc(k)}">${icon(k, 18)}</a>`)
    .join('');
}).catch(() => {});

const form = $('#contactForm');
const btn = $('#sendBtn');
const contactGuard = attachBotGuard(form, { key: 'contact', minMs: 2000, cooldownMs: 25000 });

function setErr(name, on) {
  const f = form.querySelector(`[data-f="${name}"]`);
  f?.classList.toggle('err', on);
}

function validate(data) {
  let ok = true;
  const checks = {
    name: data.name.trim().length > 1,
    email: isEmail(data.email),
    whatsapp: isPhone(data.whatsapp),
    subject: !!data.subject,
    message: data.message.trim().length > 4,
  };
  for (const [k, v] of Object.entries(checks)) { setErr(k, !v); if (!v) ok = false; }
  return ok;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();

  const guardRes = contactGuard.check();
  if (!guardRes.ok) {
    toast(guardRes.silent ? 'Message sent' : guardRes.reason, guardRes.silent ? 'ok' : 'err');
    if (guardRes.silent) form.reset();
    return;
  }

  const data = Object.fromEntries(new FormData(form).entries());
  if (!validate(data)) { toast('Please check highlighted fields', 'err'); return; }

  btn.disabled = true;
  btn.textContent = 'Sending...';

  const row = await insertMessage({
    name: data.name.trim(),
    email: data.email.trim(),
    whatsapp: data.whatsapp.replace(/\D/g, '').slice(-10),
    subject: data.subject,
    message: data.message.trim(),
  });

  btn.disabled = false;
  btn.textContent = 'Send Message';

  if (!row) {
    toast('Error sending message - please try WhatsApp', 'err');
    return;
  }

  contactGuard.markSent();
  toast('Message received! We will reply soon.', 'ok');
  form.reset();
});

$$('#contactForm input, #contactForm select, #contactForm textarea').forEach(el =>
  el.addEventListener('input', () => setErr(el.name, false)));
