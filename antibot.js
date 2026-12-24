// antibot.js — Lightweight multi-layer bot shield (honeypot + timing-trap + cooldown + optional Cloudflare Turnstile).
import { CONFIG } from './config.js';

let turnstileLoaded = false;

function loadTurnstileScript() {
  if (turnstileLoaded || !CONFIG.TURNSTILE_SITE_KEY) return;
  turnstileLoaded = true;
  const s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
  s.async = true;
  s.defer = true;
  document.head.appendChild(s);
}

/**
 * Attach bot guard to a form. Returns check() -> { ok: true } or { ok: false, reason }.
 * Automatically mounts Cloudflare Turnstile if CONFIG.TURNSTILE_SITE_KEY is configured.
 */
export function attachBotGuard(form, { key = 'form', minMs = 1500, cooldownMs = 20000 } = {}) {
  const loadedAt = Date.now();
  let widgetSlot = null;

  if (CONFIG.TURNSTILE_SITE_KEY && form) {
    loadTurnstileScript();
    widgetSlot = document.createElement('div');
    widgetSlot.className = 'cf-turnstile';
    widgetSlot.dataset.sitekey = CONFIG.TURNSTILE_SITE_KEY;
    widgetSlot.dataset.theme = 'light';
    widgetSlot.style.cssText = 'margin:12px 0;display:flex;justify-content:center;';
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.parentNode.insertBefore(widgetSlot, submitBtn);
    else form.appendChild(widgetSlot);
  }

  return {
    check() {
      // 1. Honeypot check
      const hp = form?.querySelector('input[name="website"], input.hp');
      if (hp && hp.value.trim()) {
        return { ok: false, silent: true, reason: 'Blocked' };
      }

      // 2. Timing trap — bots submit immediately after page load
      if (Date.now() - loadedAt < minMs) {
        return { ok: false, reason: 'Please take a moment and try again.' };
      }

      // 3. Burst cooldown (client-side complement to DB rate_limit)
      const lsKey = `pf:rl:${key}`;
      try {
        const last = Number(localStorage.getItem(lsKey) || 0);
        const wait = cooldownMs - (Date.now() - last);
        if (last && wait > 0) {
          const secs = Math.max(1, Math.ceil(wait / 1000));
          return { ok: false, reason: `Please wait ${secs}s before submitting again.` };
        }
      } catch {}

      // 4. Optional Cloudflare Turnstile verification token presence
      if (CONFIG.TURNSTILE_SITE_KEY) {
        const tokenEl = form?.querySelector('input[name="cf-turnstile-response"]');
        if (!tokenEl || !tokenEl.value) {
          return { ok: false, reason: 'Please complete the human verification check.' };
        }
      }

      return { ok: true };
    },
    markSent() {
      try { localStorage.setItem(`pf:rl:${key}`, String(Date.now())); } catch {}
    },
  };
}
