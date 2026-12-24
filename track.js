// track.js — Tracking ID + email lookup via secure RPC (get_lead_status)
// + Direct PhonePe / UPI Dynamic QR (exact 50% auto-filled) + 12-digit UTR submission.
import { boot, $, esc, safeUrl, isEmail, toast, copy, buddySvgMarkup } from './common.js?v=14';
import { CONFIG, money, halfSplit, upiLink, waLink } from './config.js';
import { openPaymentReceipt } from './receipt.js';
import { attachBotGuard } from './antibot.js';
import { getLeadStatus, submitUpiUtr, getLeadServiceType } from './supabase-client.js';

boot({ waMessage: 'Hi! I want to check my order status.' });

/* ---------------- Smooth Spotlight Sheen & Focus State (rock-solid, zero shake) ---------------- */
(function initTrackCard3D() {
  const isReduced = () =>
    matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.motion === 'reduced';
  const formCard = $('#trackForm');
  if (!formCard) return;

  formCard.addEventListener('focusin', () => formCard.classList.add('is-focused'));
  formCard.addEventListener('focusout', (e) => {
    if (!formCard.contains(e.relatedTarget)) formCard.classList.remove('is-focused');
  });

  if (!matchMedia('(hover: hover)').matches) return;
  let raf = 0;
  formCard.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || isReduced()) return;
    const r = formCard.getBoundingClientRect();
    const px = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const py = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      formCard.style.setProperty('--tc-gx', `${(px * 100).toFixed(1)}%`);
      formCard.style.setProperty('--tc-gy', `${(py * 100).toFixed(1)}%`);
    });
  }, { passive: true });
  formCard.addEventListener('pointerleave', () => {
    cancelAnimationFrame(raf);
    formCard.style.removeProperty('--tc-gx');
    formCard.style.removeProperty('--tc-gy');
  }, { passive: true });
})();

function getStages(isResume) {
  return [
    { key: 'new',          label: 'Order received',   desc: 'We have received your details' },
    { key: 'in_progress',  label: isResume ? 'Crafting resume' : 'Designing', desc: isResume ? 'We are building your ATS-optimized resume' : 'We are building your website' },
    { key: 'demo_sent',    label: 'Demo ready',       desc: isResume ? 'Draft preview sent for review' : 'Live demo link sent' },
    { key: 'advance_paid', label: '50% Advance Paid', desc: 'Half payment received & verified' },
    { key: 'revisions',    label: 'Revisions',        desc: 'Making your requested changes' },
    { key: 'approved',     label: 'Approved',         desc: isResume ? 'Final resume approved' : 'Final design approved' },
    { key: 'final_paid',   label: '50% Final Paid',   desc: 'Final payment verified — complete' },
    { key: 'live',         label: isResume ? 'Delivered' : 'Live', desc: isResume ? 'Final PDF / Word resume delivered' : 'Website is live on your domain' },
  ];
}

function stageIndex(status) {
  const map = {
    new: 0,
    in_progress: 1,
    demo_sent: 2,
    advance_paid: 3,
    revisions: 4,
    approved: 5,
    final_paid: 6,
    live: 7,
  };
  return map[status] ?? 0;
}

function statusLabel(status, isResume = false) {
  const map = {
    new: 'Order received', contacted: 'Contacted',
    in_progress: isResume ? 'Crafting resume' : 'Designing', demo_sent: 'Demo ready',
    advance_paid: '50% Advance Paid', revisions: 'Making revisions',
    approved: 'Approved — Final 50% Due', final_paid: 'Complete (100% Paid)',
    live: isResume ? 'Delivered & Complete' : 'Live & Complete', cancelled: 'Cancelled',
  };
  return map[status] || status;
}

const form = $('#trackForm');
const btn = $('#trackBtn');
const result = $('#result');
const trackGuard = attachBotGuard(form, { key: 'track', minMs: 800, cooldownMs: 4000 });

/* ---------------- Reused Nav-Bar Character (7 reactive states) ---------------- */
const buddyWrap = $('#tkBuddyWrap');
const buddy = $('#tkBuddy');
if (buddy) buddy.innerHTML = buddySvgMarkup();

let isLoadingOrder = false;
let hasMatchedOrder = false;
let blurTimer = 0;

const isReducedMotion = () =>
  matchMedia('(prefers-reduced-motion: reduce)').matches ||
  document.documentElement.dataset.motion === 'reduced';

function setBuddyState(state) {
  if (!buddy) return;
  if (state === 'invalid' || state === 'loading' || state === 'success') {
    clearTimeout(blurTimer);
  }
  if (state === 'invalid') {
    buddy.dataset.state = '';
    void buddy.offsetWidth;
  }
  buddy.dataset.state = state;
  buddyWrap?.classList.toggle('is-front', state === 'success');
}

function bothFieldsValid() {
  return Boolean(form?.tid?.value.trim()) && isEmail(form?.temail?.value || '');
}

function updateTidLook() {
  if (!buddy || !form?.tid) return;
  const len = Math.min(14, form.tid.value.length);
  const ratio = len === 0 ? 0 : (len / 14) * 2 - 1; // -1 (left) -> +1 (right)
  const lookX = (ratio * 2.4).toFixed(2);
  const headRot = (ratio * 4.5).toFixed(2);
  buddy.style.setProperty('--tk-look-x', `${lookX}px`);
  buddy.style.setProperty('--tk-look-y', '1.4px');
  buddy.style.setProperty('--tk-head-rot', `${headRot}deg`);
}

function syncIdleOrReady() {
  if (isLoadingOrder) return;
  const active = document.activeElement;
  if (active === form?.temail) { setBuddyState('email'); return; }
  if (active === form?.tid) { updateTidLook(); setBuddyState('tid'); return; }
  if (hasMatchedOrder) { setBuddyState('success'); return; }
  setBuddyState(bothFieldsValid() ? 'ready' : 'idle');
}

// 07. Frequent use: remember last checked Tracking ID (non-sensitive convenience)
try {
  const lastTid = localStorage.getItem('pf:lastTid');
  if (lastTid && form?.tid && !form.tid.value) form.tid.value = lastTid;
} catch {}

if (form?.tid && form?.temail) {
  form.tid.addEventListener('focus', () => {
    if (isLoadingOrder) return;
    hasMatchedOrder = false;
    updateTidLook();
    setBuddyState('tid');
  });
  form.tid.addEventListener('input', () => {
    if (isLoadingOrder) return;
    hasMatchedOrder = false;
    updateTidLook();
    setBuddyState('tid');
  });
  form.tid.addEventListener('blur', () => { clearTimeout(blurTimer); blurTimer = setTimeout(syncIdleOrReady, 40); });

  form.temail.addEventListener('focus', () => {
    if (isLoadingOrder) return;
    hasMatchedOrder = false;
    setBuddyState('email');
  });
  form.temail.addEventListener('input', () => {
    if (isLoadingOrder) return;
    hasMatchedOrder = false;
    setBuddyState('email');
  });
  form.temail.addEventListener('blur', () => { clearTimeout(blurTimer); blurTimer = setTimeout(syncIdleOrReady, 40); });

  btn?.addEventListener('mouseenter', () => {
    if (!isLoadingOrder && !hasMatchedOrder && buddy?.dataset.state !== 'invalid' && bothFieldsValid()) setBuddyState('ready');
  });
  btn?.addEventListener('focus', () => {
    if (!isLoadingOrder && !hasMatchedOrder && buddy?.dataset.state !== 'invalid' && bothFieldsValid()) setBuddyState('ready');
  });
}

function setErr(name, on) { form.querySelector(`[data-f="${name}"]`)?.classList.toggle('err', on); }

function upiBoxHtml(lead, split, stage) {
  const isFinal = stage === 'final';
  const amount = isFinal ? split.second : split.first;
  const stageLabel = isFinal ? 'Final 50%' : '50% Advance';
  const note = `${lead.tracking_id}-${isFinal ? 'FINAL' : 'ADV'}`;
  const link = upiLink(amount, note);
  const accent = isFinal ? '#2563EB' : '#5F259F'; // PhonePe purple for advance, Royal Blue for final

  return `
    <div id="upiPayCard" style="margin-top:20px;padding:20px;border-radius:16px;background:var(--surface-2);border:1.5px solid ${accent}40;">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
        <b style="font-size:1rem;">Pay ${stageLabel} via PhonePe / UPI</b>
        <span style="padding:4px 10px;border-radius:999px;background:${accent};color:#fff;font-size:.82rem;font-weight:700;">${money(amount)}</span>
      </div>

      <div style="display:flex;flex-direction:column;align-items:center;gap:12px;background:#fff;padding:18px;border-radius:14px;border:1px solid var(--border);">
        <div id="upiQrBox" aria-label="Dynamic UPI QR Code for ${money(amount)}" style="width:184px;height:184px;display:grid;place-items:center;"></div>
        <div style="text-align:center;font-size:.82rem;color:#475569;">
          Scan with <b>PhonePe, GPay, Paytm or BHIM</b><br>
          Exact amount <b>${money(amount)}</b> auto-fills on scan
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:center;">
          <code style="background:#F1F5F9;color:#0F172A;padding:6px 12px;border-radius:8px;font-weight:700;">${esc(CONFIG.UPI_ID)}</code>
          <button type="button" class="btn btn-sm" id="copyUpiBtn" style="min-height:34px;padding:6px 14px;">Copy UPI ID</button>
        </div>
      </div>

      <a class="btn btn-primary btn-full" href="${esc(link)}"
        style="margin-top:14px;background:${accent};border:none;box-shadow:0 12px 24px -12px ${accent};">
        Open PhonePe / UPI App (${money(amount)})
      </a>

      <form id="utrForm" novalidate style="margin-top:16px;padding-top:16px;border-top:1px solid var(--border);">
        <label for="utrInput" style="display:block;font-size:.84rem;font-weight:700;margin-bottom:6px;">
          Paid? Enter 12-digit UTR / Transaction ID
        </label>
        <input id="utrInput" type="text" inputmode="numeric" maxlength="12" placeholder="e.g. 435812345678"
          style="width:100%;min-height:46px;padding:10px 14px;border-radius:10px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-family:monospace;font-size:1rem;letter-spacing:.08em;">
        <button class="btn btn-full" type="submit" id="utrSubmitBtn" style="margin-top:10px;background:#0F172A;color:#fff;border:none;">
          Submit UTR for Verification
        </button>
        <p style="font-size:.76rem;color:var(--muted);margin:8px 0 0;text-align:center;">
          Zero fake payment risk — status turns <b>Verified ✅</b> after admin confirms credit in PhonePe.
        </p>
      </form>
      <div id="payStatus"></div>
    </div>`;
}

async function loadAndRenderOrder(tid, email) {
  const lead = await getLeadStatus(tid, email);

  if (!lead) {
    hasMatchedOrder = false;
    setBuddyState('invalid');
    result.innerHTML = `<div class="card" style="margin-top:20px;text-align:center">
      <h3>Nothing found</h3>
      <p style="color:var(--muted);margin-top:8px">Please check both Tracking ID and email —
        must be the exact email used while ordering.</p>
      <a class="btn" href="${waLink('I cannot find my order, ID: ' + tid)}" target="_blank" rel="noopener noreferrer"
        style="margin-top:14px">Ask on WhatsApp</a>
    </div>`;
    return { matched: false };
  }

  // Only AFTER backend confirms Tracking ID + Email match:
  // bring character forward from behind the form with a happy expression FIRST.
  hasMatchedOrder = true;
  setBuddyState('success');
  if (!isReducedMotion()) {
    await new Promise(r => setTimeout(r, 620));
  }

  if (lead.status === 'cancelled') {
    result.innerHTML = `<div class="card" style="margin-top:20px">
      <span class="status-badge">Order cancelled</span>
      <p style="color:var(--muted);margin-top:14px">If this was a mistake, let us know on WhatsApp.</p>
      <a class="btn" href="${waLink('My order shows cancelled, ID: ' + lead.tracking_id)}" target="_blank" rel="noopener noreferrer">Ask on WhatsApp</a>
    </div>`;
    return { matched: true };
  }

  const isResume = getLeadServiceType(lead) === 'resume';
  const stages = getStages(isResume);
  const statusKey = String(lead.status || '').trim().toLowerCase();
  const idx = stageIndex(statusKey);
  const exactTotal = Number(lead.advance_amount || 0) + Number(lead.final_amount || 0);
  const split = halfSplit(exactTotal);
  const hasDemo = !!safeUrl(lead.demo_url);
  const fullyPaid = !!(lead.advance_paid && lead.final_paid);
  const payStage = (!lead.advance_paid && (idx >= 2 || hasDemo) && exactTotal > 0)
    ? 'advance'
    : (lead.advance_paid && !lead.final_paid && idx >= 5 && exactTotal > 0)
      ? 'final'
      : '';

  const stepsHtml = stages.map((s, i) => `
    <div class="pstep ${i < idx ? 'done' : i === idx ? 'now' : ''}">
      <span class="pdot">${i < idx ? '✓' : ''}</span>
      <div class="ptext"><b>${esc(s.label)}</b><span>${esc(s.desc)}</span></div>
    </div>`).join('');

  const pct = Math.round(((idx + 1) / stages.length) * 100);

  result.innerHTML = `
    <div class="card" style="margin-top:20px">
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <span class="status-badge">${esc(statusLabel(lead.status, isResume))}</span>
        ${fullyPaid ? `<span style="display:inline-flex;align-items:center;gap:5px;padding:6px 12px;border-radius:999px;background:#ECFDF5;border:1px solid #6EE7B7;color:#065F46;font-size:.78rem;font-weight:700;">✅ Payment Verified · Complete</span>` : ''}
      </div>
      <h3 style="margin-top:16px">${esc(lead.full_name)} — ${esc(lead.plan_name || (isResume ? 'ATS Resume' : 'Website'))}</h3>
      <p style="margin:4px 0 0;font-size:.82rem;color:var(--muted);">Tracking ID: <code>${esc(lead.tracking_id)}</code></p>

      <div class="tk-prog-bar-wrap">
        <div class="tk-prog-meta"><span>Overall progress</span><b>${pct}%</b></div>
        <div class="tk-prog-track"><div class="tk-prog-fill" style="width:${pct}%"></div></div>
      </div>

      <div class="progress-track">${stepsHtml}</div>

      ${safeUrl(lead.demo_url) ? `<a class="btn btn-primary btn-full" href="${esc(safeUrl(lead.demo_url))}" target="_blank" rel="noopener noreferrer" style="margin-top:20px">${isResume ? 'View resume draft' : 'View live demo'}</a>` : ''}

      <div style="margin-top:20px">
        <div class="money-row"><span>50% Advance (after demo)</span>
          <span class="${lead.advance_paid ? 'paid' : 'unpaid'}">${money(split.first)} ${lead.advance_paid ? '· Verified ✅' : '· Pending'}</span></div>
        <div class="money-row"><span>50% Final (${isResume ? 'on delivery' : 'at hosting'})</span>
          <span class="${lead.final_paid ? 'paid' : 'unpaid'}">${money(split.second)} ${lead.final_paid ? '· Verified ✅' : '· Pending'}</span></div>
      </div>

      ${(lead.advance_paid || lead.final_paid) ? `
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px;">
        ${lead.advance_paid ? `<button type="button" class="btn btn-sm" id="advReceiptBtn" style="min-height:38px;padding:7px 14px;font-size:.82rem;">📄 Advance Receipt</button>` : ''}
        ${lead.final_paid ? `<button type="button" class="btn btn-sm" id="finReceiptBtn" style="min-height:38px;padding:7px 14px;font-size:.82rem;">📄 Final Receipt</button>` : ''}
      </div>` : ''}

      ${payStage ? upiBoxHtml(lead, split, payStage) : (!lead.advance_paid && exactTotal === 0 ? `<div style="margin-top:16px;padding:12px 14px;border-radius:12px;background:#FFFBEB;border:1px solid #FCD34D;color:#92400E;font-size:.84rem;">Payment amount is not set on this order yet — please contact us on WhatsApp.</div>` : (lead.advance_paid && !lead.final_paid ? `<div style="margin-top:16px;padding:12px 14px;border-radius:12px;background:#EFF6FF;border:1px solid #BFDBFE;color:#1E40AF;font-size:.84rem;">✅ 50% Advance verified! Final 50% (<b>${money(split.second)}</b>) UPI QR will appear once status is set to <b>Approved</b>.</div>` : ''))}

      <div style="display:flex; flex-direction:column; gap:10px; margin-top:16px;">
        <a class="btn" href="${waLink('Need an update on order, ID: ' + lead.tracking_id)}" target="_blank" rel="noopener noreferrer" style="width:100%">Chat on WhatsApp</a>
        ${fullyPaid || idx >= 4 ? `<a class="btn btn-primary" href="${waLink('Hi! I want to leave a review for my ' + (isResume ? 'resume' : 'website') + ' (ID: ' + lead.tracking_id + '):\n\nMy Rating (out of 5): \nMy Review: ')}" target="_blank" rel="noopener noreferrer" style="width:100%; background: linear-gradient(120deg, #F59E0B, #FBBF24); box-shadow: 0 10px 26px -14px #F59E0B; border:none; color:#12121B !important;">🌟 Write a Review</a>` : ''}
      </div>
    </div>`;

  $('#advReceiptBtn')?.addEventListener('click', () => openPaymentReceipt({
    trackingId: lead.tracking_id,
    clientName: lead.full_name,
    clientEmail: email,
    planName: lead.plan_name || (isResume ? 'ATS Resume Plan' : 'Website Build'),
    stageLabel: '50% Advance',
    amount: split.first,
    paidAt: lead.advance_paid_at,
    status: 'Verified',
  }));
  $('#finReceiptBtn')?.addEventListener('click', () => openPaymentReceipt({
    trackingId: lead.tracking_id,
    clientName: lead.full_name,
    clientEmail: email,
    planName: lead.plan_name || (isResume ? 'ATS Resume Plan' : 'Website Build'),
    stageLabel: 'Final 50%',
    amount: split.second,
    paidAt: lead.final_paid_at,
    status: 'Verified',
  }));

  if (payStage) {
    const isFinal = payStage === 'final';
    const amount = isFinal ? split.second : split.first;
    const stageLabel = isFinal ? 'Final 50%' : '50% Advance';
    const note = `${lead.tracking_id}-${isFinal ? 'FINAL' : 'ADV'}`;
    const link = upiLink(amount, note);

    // Render crisp dynamic QR locally inside the browser (zero third-party data leak!)
    const qrBox = $('#upiQrBox');
    if (qrBox && typeof window.QRCode === 'function') {
      new window.QRCode(qrBox, {
        text: link,
        width: 176,
        height: 176,
        colorDark: '#0F172A',
        colorLight: '#FFFFFF',
        correctLevel: window.QRCode.CorrectLevel.M,
      });
    } else if (qrBox) {
      qrBox.innerHTML = `<span style="font-size:.82rem;color:#475569;">QR unavailable — use button below or copy UPI ID</span>`;
    }

    $('#copyUpiBtn')?.addEventListener('click', () => copy(CONFIG.UPI_ID, 'UPI ID copied: ' + CONFIG.UPI_ID));

    $('#utrForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const utr = ($('#utrInput').value || '').replace(/\D/g, '');
      if (!/^\d{12}$/.test(utr)) {
        toast('Please enter exact 12-digit UTR / Transaction ID', 'err');
        $('#utrInput').focus();
        return;
      }

      const sBtn = $('#utrSubmitBtn');
      sBtn.disabled = true;
      sBtn.textContent = 'Submitting UTR…';

      const res = await submitUpiUtr(lead.tracking_id, email, payStage, utr);
      const statusEl = $('#payStatus');

      if (res && res.ok) {
        $('#utrForm').style.display = 'none';
        if (statusEl) {
          statusEl.innerHTML = `
            <div style="margin-top:14px;padding:14px 16px;border-radius:12px;background:#FFFBEB;border:1px solid #FCD34D;color:#92400E;font-size:.88rem;">
              <b>⏳ UTR Submitted — Verification Pending</b><br>
              Amount: <b>${money(amount)}</b> (${stageLabel})<br>
              UTR: <code>${esc(utr)}</code><br>
              Admin will verify this credit in PhonePe and mark your order <b>Verified ✅</b> shortly.
              <div style="margin-top:10px">
                <a class="btn btn-sm" style="background:#5F259F;color:#fff;border:none;"
                  href="${waLink('Hi! I paid ' + stageLabel + ' (' + money(amount) + ') to ' + CONFIG.UPI_ID + '.\nTracking ID: ' + lead.tracking_id + '\nEmail: ' + email + '\nUTR: ' + utr)}"
                  target="_blank" rel="noopener noreferrer">Send UTR on WhatsApp</a>
              </div>
            </div>`;
        }
        toast('UTR submitted! Pending admin verification.', 'ok');
      } else {
        sBtn.disabled = false;
        sBtn.textContent = 'Submit UTR for Verification';
        const msg = (res && res.error) ? res.error : 'Could not save UTR — check Supabase SQL setup.';
        if (statusEl) {
          statusEl.innerHTML = `
            <div style="margin-top:14px;padding:12px 14px;border-radius:10px;background:#FEF2F2;border:1px solid #FECACA;color:#991B1B;font-size:.85rem;">
              <b>${esc(msg)}</b><br>
              You can also send UTR <code>${esc(utr)}</code> directly on WhatsApp:
              <div style="margin-top:8px">
                <a class="btn btn-sm" style="background:#5F259F;color:#fff;border:none;"
                  href="${waLink('Hi! I paid ' + stageLabel + ' (' + money(amount) + ') to ' + CONFIG.UPI_ID + '.\nTracking ID: ' + lead.tracking_id + '\nEmail: ' + email + '\nUTR: ' + utr)}"
                  target="_blank" rel="noopener noreferrer">Send UTR on WhatsApp</a>
              </div>
            </div>`;
        }
        toast(msg, 'err');
      }
    });
  }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const guardRes = trackGuard.check();
  if (!guardRes.ok) { if (!guardRes.silent) toast(guardRes.reason, 'err'); return; }
  const tid = form.tid.value.trim().toUpperCase();
  const email = form.temail.value.trim();

  let ok = true;
  if (!tid) { setErr('tid', true); ok = false; } else setErr('tid', false);
  if (!isEmail(email)) { setErr('temail', true); ok = false; } else setErr('temail', false);
  if (!ok) {
    hasMatchedOrder = false;
    setBuddyState('invalid');
    toast('Please check the details', 'err');
    return;
  }

  trackGuard.markSent();
  isLoadingOrder = true;
  hasMatchedOrder = false;
  setBuddyState('loading');
  btn.disabled = true;
  btn.textContent = 'Searching...';
  result.innerHTML = '';

  try { localStorage.setItem('pf:lastTid', tid); } catch {}
  await loadAndRenderOrder(tid, email);

  isLoadingOrder = false;
  btn.disabled = false;
  btn.textContent = 'Check status';

  // Auto-scroll smoothly to result card (especially helpful on mobile phones!)
  setTimeout(() => {
    result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 60);
});
