// order.js - 3-step wizard: plan → details+uploads → confirm.
import { boot, $, $$, esc, isEmail, isPhone, toast } from './common.js?v=13';
import { CONFIG, money, halfSplit, waLink } from './config.js';
import { attachBotGuard } from './antibot.js';
import {
  getPlans, getAddons, getPlanServiceType, uploadFile, insertLead, hasRecentLead, makeTrackingId,
} from './supabase-client.js';

boot({ waMessage: 'Hi! I need help with the order form.' });

/* ============================================================
   STATE
   ============================================================ */
const DEFAULT_RESUME_PLANS = [
  {
    id: null,
    slug: 'resume-basic',
    service_type: 'resume',
    name: 'Basic Resume',
    price: 49,
    pages: 1,
    pages_label: '1',
    delivery_label: '24 hrs',
    is_popular: false,
    features: [
      '1-page ATS-friendly resume',
      'Clean single-column professional layout',
      'Print-ready PDF file',
      '1 free revision',
      'Delivery in 24 hours',
    ],
  },
  {
    id: null,
    slug: 'resume-recommended',
    service_type: 'resume',
    name: 'Recommended Resume',
    price: 99,
    pages: 2,
    pages_label: '1–2',
    delivery_label: '24 hrs',
    is_popular: true,
    badge: 'Recommended',
    features: [
      'Everything in Basic',
      '100% ATS keyword optimization',
      'Impact-focused role phrasing & metrics',
      'Tailored format for Fresher or Experienced',
      'Editable Word (.docx) + Print-ready PDF',
      '3 free revisions',
    ],
  },
  {
    id: null,
    slug: 'resume-advance',
    service_type: 'resume',
    name: 'Advance Resume',
    price: 149,
    pages: 2,
    pages_label: '1–2',
    delivery_label: '12–24 hrs',
    is_popular: false,
    features: [
      'Everything in Recommended',
      'Full content rewrite & achievement polish',
      'Matching ATS Cover Letter included',
      'LinkedIn headline & About optimization',
      'Priority express delivery (12–24 hrs)',
      'Unlimited revisions for 7 days',
    ],
  },
];

let websitePlans = [];
let resumePlans = DEFAULT_RESUME_PLANS;
let addons = [];
let serviceType = 'website'; // 'website' (default) | 'resume'
let chosenPlanSlug = null;
let lastWebsiteSlug = null;
let lastResumeSlug = 'resume-recommended';
const chosenAddons = new Set();
let resumeFile = null;
let avatarBlob = null;      // compressed
let avatarPreviewUrl = null;
let step = 1;
const TOTAL_STEPS = 3;

const AUTOSAVE_KEY = 'pf-order-draft';

function activePlans() {
  return serviceType === 'resume' ? resumePlans : websitePlans;
}

function moveServiceSlider() {
  const slider = $('#serviceSlider');
  const active = $('#serviceSwitch .svc-tab.is-on');
  if (!slider || !active) return;
  slider.style.width = `${active.offsetWidth}px`;
  slider.style.transform = `translateX(${active.offsetLeft - 4}px)`;
}
window.addEventListener('resize', moveServiceSlider, { passive: true });
document.fonts?.ready?.then(moveServiceSlider);

function applyServiceUI() {
  const isResume = serviceType === 'resume';
  $$('#serviceSwitch .svc-tab').forEach(btn => {
    const on = btn.dataset.svc === serviceType;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  const addonsSec = $('#addonsSection');
  if (addonsSec) addonsSec.style.display = isResume ? 'none' : '';
  requestAnimationFrame(moveServiceSlider);
}

/* ============================================================
   BOOT: load plans + addons, restore draft
   ============================================================ */
(async function init() {
  const allPlans = await getPlans();
  websitePlans = allPlans.filter(p => getPlanServiceType(p) === 'website');
  const dbResumePlans = allPlans.filter(p => getPlanServiceType(p) === 'resume');
  resumePlans = dbResumePlans.length ? dbResumePlans : DEFAULT_RESUME_PLANS;
  addons = await getAddons();

  const params = new URLSearchParams(location.search);
  const urlPlan = params.get('plan');
  const urlSvc = (params.get('service') || '').toLowerCase();

  lastWebsiteSlug = websitePlans.find(p => p.is_popular)?.slug || websitePlans[0]?.slug;
  lastResumeSlug = resumePlans.find(p => p.is_popular)?.slug || resumePlans[0]?.slug || 'resume-recommended';
  if (urlSvc === 'resume' || (urlPlan && urlPlan.startsWith('resume-'))) {
    serviceType = 'resume';
    if (urlPlan && resumePlans.some(r => r.slug === urlPlan)) lastResumeSlug = urlPlan;
    chosenPlanSlug = lastResumeSlug;
  } else {
    serviceType = 'website';
    if (urlPlan && websitePlans.some(p => p.slug === urlPlan)) lastWebsiteSlug = urlPlan;
    chosenPlanSlug = lastWebsiteSlug;
  }
  (params.get('addons') || '').split(',').filter(Boolean).forEach(id => chosenAddons.add(id));

  restoreDraft();
  applyServiceUI();
  renderPlans();
  renderAddons();
  updateSplit();
  goToStep(1, true);
})();

$$('#serviceSwitch .svc-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    const next = btn.dataset.svc;
    if (next === serviceType) return;
    if (serviceType === 'resume') lastResumeSlug = chosenPlanSlug || lastResumeSlug;
    else lastWebsiteSlug = chosenPlanSlug || lastWebsiteSlug;

    serviceType = next;
    chosenPlanSlug = serviceType === 'resume'
      ? (lastResumeSlug || resumePlans.find(p => p.is_popular)?.slug || resumePlans[0]?.slug)
      : (lastWebsiteSlug || websitePlans.find(p => p.is_popular)?.slug || websitePlans[0]?.slug);

    applyServiceUI();
    renderPlans();
    updateSplit();
    saveDraft();
  });
});

/* ============================================================
   STEP 1 - PLAN + ADDONS
   ============================================================ */
function renderPlans() {
  const box = $('#planList');
  const list = activePlans();
  if (!list.length) {
    box.innerHTML = `<p style="color:var(--muted)">Plans unavailable. Please refresh the page.</p>`;
    return;
  }
  if (!list.some(p => p.slug === chosenPlanSlug)) {
    chosenPlanSlug = list.find(p => p.is_popular)?.slug || list[0]?.slug;
  }
  box.innerHTML = list.map(p => {
    const on = p.slug === chosenPlanSlug;
    const pageVal = p.pages_label || p.pages;
    const pageTxt = pageVal ? `${esc(pageVal)} ${String(pageVal) === '1' ? 'page' : 'pages'}` : '';
    const timeTxt = p.delivery_label ? esc(p.delivery_label) : (p.delivery_days ? `${esc(p.delivery_days)} days` : '');
    const meta = [pageTxt, timeTxt].filter(Boolean).join(' · ');
    const badgeLabel = p.badge || (serviceType === 'resume' && p.is_popular ? 'Recommended' : '');
    const badgeHtml = badgeLabel ? `<span class="plan-badge">${esc(badgeLabel)}</span>` : '';
    return `<label class="plan-pick${on ? ' is-chosen' : ''}">
      <input type="radio" name="planPick" value="${esc(p.slug)}" ${on ? 'checked' : ''}>
      <div style="width:100%">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:10px">
          <div>
            <div class="pname">${esc(p.name)}${badgeHtml}</div>
            <div class="pmeta">${meta}</div>
          </div>
          <div class="pprice">${money(p.price)}</div>
        </div>
        <div class="pfeatures" style="display: ${on ? 'block' : 'none'}; margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--border)">
          <ul style="list-style:none; padding:0; margin:0; display:grid; gap:8px;">
            ${(p.features || []).map(f => `<li style="color:var(--muted); font-size:0.85rem; padding-left:18px; position:relative">
              <span style="position:absolute; left:0; top:1px; color:var(--accent); font-weight:bold;">✓</span>
              ${esc(f)}
            </li>`).join('')}
          </ul>
        </div>
      </div>
    </label>`;
  }).join('');

  $$('input[name="planPick"]').forEach(r => r.addEventListener('change', () => {
    chosenPlanSlug = r.value;
    if (serviceType === 'resume') lastResumeSlug = r.value;
    else lastWebsiteSlug = r.value;
    $$('.plan-pick').forEach(el => {
      el.classList.remove('is-chosen');
      el.querySelector('.pfeatures').style.display = 'none';
    });
    r.closest('.plan-pick').classList.add('is-chosen');
    r.closest('.plan-pick').querySelector('.pfeatures').style.display = 'block';
    
    updateSplit();
    saveDraft();
  }));
}

function renderAddons() {
  const box = $('#addonList');
  if (!addons.length) { box.innerHTML = ''; return; }
  box.innerHTML = addons.map(a => `
    <div class="addon-row">
      <label for="oad-${a.id}">
        <input type="checkbox" id="oad-${a.id}" value="${a.id}" ${chosenAddons.has(a.id) ? 'checked' : ''}>
        ${esc(a.name)}
      </label>
      <span>+${money(a.price)}</span>
    </div>`).join('');

  $$('#addonList input[type="checkbox"]').forEach(cb =>
    cb.addEventListener('change', () => {
      cb.checked ? chosenAddons.add(cb.value) : chosenAddons.delete(cb.value);
      updateSplit();
      saveDraft();
    }));
}

function currentPlan() { return activePlans().find(p => p.slug === chosenPlanSlug); }
function currentTotal() {
  const p = currentPlan();
  if (!p) return 0;
  if (serviceType === 'resume') return Number(p.price || 0);
  const addonTotal = addons.filter(a => chosenAddons.has(a.id)).reduce((s, a) => s + (a.price || 0), 0);
  return (p.price || 0) + addonTotal;
}
function updateSplit() {
  const total = currentTotal();
  const split = halfSplit(total);
  const finalLabel = serviceType === 'resume' ? 'on delivery' : 'at hosting';
  const box = $('#splitBox');
  box.innerHTML = total
    ? `<span>Total <b>${money(total)}</b></span><span>${money(split.first)} after demo · ${money(split.second)} ${finalLabel}</span>`
    : `<span>Choose a plan to see total</span>`;
  box.classList.remove('is-flash');
  void box.offsetWidth;
  if (total) box.classList.add('is-flash');
}

/* ============================================================
   STEP 2 - STYLE SWATCHES
   ============================================================ */
$$('#styleSwatches .swatch').forEach(btn => btn.addEventListener('click', () => {
  $$('#styleSwatches .swatch').forEach(b => b.classList.remove('is-on'));
  btn.classList.add('is-on');
  $('#stylePref').value = btn.dataset.v;
  saveDraft();
}));

/* ============================================================
   STEP 2 - UPLOADS
   ============================================================ */
const MAX_RESUME = CONFIG.MAX_RESUME_MB * 1024 * 1024;
const MAX_IMAGE  = CONFIG.MAX_IMAGE_MB * 1024 * 1024;

function fmtSize(b) { return b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB'; }

/* -- resume -- */
function wireDrop(dropEl, inputEl, onFile) {
  dropEl.addEventListener('click', () => inputEl.click());
  dropEl.addEventListener('dragover', e => { e.preventDefault(); dropEl.classList.add('drag'); });
  dropEl.addEventListener('dragleave', () => dropEl.classList.remove('drag'));
  dropEl.addEventListener('drop', e => {
    e.preventDefault(); dropEl.classList.remove('drag');
    if (e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]);
  });
  inputEl.addEventListener('change', () => { if (inputEl.files[0]) onFile(inputEl.files[0]); });
}

const ALLOWED_RESUME_MIME = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];
wireDrop($('#resumeDrop'), $('#resumeInput'), (file) => {
  const extOk = /\.(pdf|docx?)$/i.test(file.name);
  const mimeOk = !file.type || ALLOWED_RESUME_MIME.includes(file.type);
  if (!extOk || !mimeOk) { toast('Only PDF, DOC, or DOCX files are allowed', 'err'); return; }
  if (file.size > MAX_RESUME) { toast(`File is larger than ${CONFIG.MAX_RESUME_MB}MB`, 'err'); return; }
  resumeFile = file;
  renderResumeChip();
});

function renderResumeChip() {
  const box = $('#resumeChip');
  if (!resumeFile) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="file-chip">
    <div><div class="fname">${esc(resumeFile.name)}</div><div class="fsize">${fmtSize(resumeFile.size)}</div></div>
    <button type="button" id="removeResume" aria-label="Remove">✕</button></div>`;
  $('#removeResume').addEventListener('click', () => { resumeFile = null; $('#resumeInput').value = ''; renderResumeChip(); });
}

/* -- avatar with client-side compression -- */
wireDrop($('#avatarDrop'), $('#avatarInput'), (file) => {
  if (!file.type.startsWith('image/')) { toast('Only image files are allowed', 'err'); return; }
  if (file.size > MAX_IMAGE) { toast(`Photo is larger than ${CONFIG.MAX_IMAGE_MB}MB`, 'err'); return; }
  compressImage(file, 1200).then(blob => {
    avatarBlob = blob;
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
    avatarPreviewUrl = URL.createObjectURL(blob);
    renderAvatarChip();
  }).catch(() => toast('Photo could not be processed', 'err'));
});

function compressImage(file, maxDim) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = () => { img.src = reader.result; };
    reader.onerror = reject;
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale); height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('compress fail')), 'image/jpeg', 0.85);
    };
    img.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function renderAvatarChip() {
  const box = $('#avatarChip');
  if (!avatarBlob) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="file-chip">
    <img class="avatar-preview" src="${avatarPreviewUrl}" alt="Preview">
    <div style="flex:1"><div class="fname">Photo ready</div><div class="fsize">${fmtSize(avatarBlob.size)} (compressed)</div></div>
    <button type="button" id="removeAvatar" aria-label="Remove">✕</button></div>`;
  $('#removeAvatar').addEventListener('click', () => {
    avatarBlob = null; $('#avatarInput').value = '';
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
    renderAvatarChip();
  });
}

/* ============================================================
   WIZARD NAVIGATION
   ============================================================ */
function fieldsFor(stepN) {
  return {
    1: [],
    2: ['full_name', 'email', 'whatsapp', 'profession_title', 'bio'],
    3: [],
  }[stepN];
}

function setErr(name, on) {
  const f = document.querySelector(`.step[data-step="${step}"] [data-f="${name}"]`);
  f?.classList.toggle('err', on);
}

function validateStep(stepN) {
  if (stepN === 1) {
    if (!chosenPlanSlug) { toast('Please select a plan first', 'err'); return false; }
    return true;
  }
  if (stepN === 2) {
    const form = $('#orderForm');
    const data = Object.fromEntries(new FormData(form).entries());
    const checks = {
      full_name: data.full_name?.trim().length > 1,
      email: isEmail(data.email || ''),
      whatsapp: isPhone(data.whatsapp || ''),
      profession_title: data.profession_title?.trim().length > 1,
      bio: data.bio?.trim().length > 4,
    };
    let ok = true;
    for (const [k, v] of Object.entries(checks)) { setErr(k, !v); if (!v) ok = false; }
    if (!ok) toast('Please check the highlighted fields', 'err');
    return ok;
  }
  return true;
}

function goToStep(n, silent = false) {
  if (!silent && n > step && !validateStep(step)) return;
  const prevStep = step;
  step = Math.min(Math.max(n, 1), TOTAL_STEPS);
  const dir = step > prevStep ? 'dir-next' : (step < prevStep ? 'dir-prev' : '');

  $$('.step').forEach(s => {
    const on = Number(s.dataset.step) === step;
    s.classList.remove('dir-next', 'dir-prev');
    s.classList.toggle('is-on', on);
    if (on && dir) {
      void s.offsetWidth;
      s.classList.add(dir);
    }
  });
  $$('#stepper .sdot').forEach(d => {
    const s = Number(d.dataset.s);
    d.classList.toggle('now', s === step);
    d.classList.toggle('done', s < step);
  });

  $('#backBtn').style.display = step > 1 ? 'inline-flex' : 'none';
  $('#nextBtn').style.display = step < TOTAL_STEPS ? 'inline-flex' : 'none';
  $('#submitBtn').style.display = step === TOTAL_STEPS ? 'block' : 'none';

  if (step === TOTAL_STEPS) renderReview();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

$('#nextBtn').addEventListener('click', () => goToStep(step + 1));
$('#backBtn').addEventListener('click', () => goToStep(step - 1, true));

/* live-clear errors */
$$('#orderForm input, #orderForm textarea, #orderForm select').forEach(el =>
  el.addEventListener('input', () => setErr(el.name, false)));

/* ============================================================
   STEP 3 - REVIEW
   ============================================================ */
function renderReview() {
  const form = $('#orderForm');
  const d = Object.fromEntries(new FormData(form).entries());
  const p = currentPlan();
  const total = currentTotal();
  const split = halfSplit(total);

  const addonNames = serviceType === 'resume'
    ? ''
    : (addons.filter(a => chosenAddons.has(a.id)).map(a => a.name).join(', ') || '-');

  $('#reviewBox').innerHTML = `
    <div class="rev-block">
      <h3>${serviceType === 'resume' ? 'Resume Plan' : 'Plan'} <button type="button" data-goto="1">Edit</button></h3>
      <div class="rev-line"><b>Plan:</b> ${esc(p?.name || '-')} - ${money(p?.price || 0)}</div>
      ${serviceType === 'resume' ? '' : `<div class="rev-line"><b>Add-ons:</b> ${esc(addonNames)}</div>`}
      <div class="rev-line"><b>Total:</b> ${money(total)} (${money(split.first)} after demo, ${money(split.second)} ${serviceType === 'resume' ? 'on delivery' : 'at hosting'})</div>
    </div>
    <div class="rev-block">
      <h3>Details <button type="button" data-goto="2">Edit</button></h3>
      <div class="rev-line"><b>Name:</b> ${esc(d.full_name || '-')}</div>
      <div class="rev-line"><b>Email:</b> ${esc(d.email || '-')}</div>
      <div class="rev-line"><b>WhatsApp:</b> ${esc(d.whatsapp || '-')}</div>
      <div class="rev-line"><b>Title:</b> ${esc(d.profession_title || '-')}</div>
      <div class="rev-line"><b>Resume:</b> ${resumeFile ? esc(resumeFile.name) : (d.needs_content ? 'We will write the content' : 'Not provided')}</div>
      <div class="rev-line"><b>Photo:</b> ${avatarBlob ? 'Will be uploaded' : 'Not provided'}</div>
    </div>`;

  $$('#reviewBox [data-goto]').forEach(b => b.addEventListener('click', () => goToStep(Number(b.dataset.goto), true)));
}

/* ============================================================
   AUTOSAVE (form fields only - files kabhi localStorage me nahi jaate)
   ============================================================ */
function saveDraft() {
  try {
    const form = $('#orderForm');
    const data = Object.fromEntries(new FormData(form).entries());
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({
      data, serviceType, plan: chosenPlanSlug, addons: [...chosenAddons],
    }));
  } catch {}
}
$('#orderForm').addEventListener('input', debounceSave());
function debounceSave() { let t; return () => { clearTimeout(t); t = setTimeout(saveDraft, 500); }; }

function restoreDraft() {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return;
    const { data, serviceType: savedSvc, plan, addons: ad } = JSON.parse(raw);
    const params = new URLSearchParams(location.search);
    if (!params.get('service') && !params.get('plan')) {
      if (savedSvc === 'resume' || (plan && String(plan).startsWith('resume-'))) {
        serviceType = 'resume';
        if (resumePlans.some(r => r.slug === plan)) lastResumeSlug = plan;
        chosenPlanSlug = lastResumeSlug;
      } else if (plan && websitePlans.some(p => p.slug === plan)) {
        serviceType = 'website';
        lastWebsiteSlug = plan;
        chosenPlanSlug = plan;
      }
    }
    (ad || []).forEach(id => chosenAddons.add(id));
    Object.entries(data || {}).forEach(([k, v]) => {
      const el = $(`#orderForm [name="${k}"]`);
      if (el && el.type !== 'checkbox') el.value = v;
    });
    if (data?.style_pref) {
      $$('#styleSwatches .swatch').forEach(b => b.classList.toggle('is-on', b.dataset.v === data.style_pref));
    }
  } catch {}
}

/* ============================================================
   SUBMIT
   ============================================================ */
const form = $('#orderForm');
const orderGuard = attachBotGuard(form, { key: 'order', minMs: 2500, cooldownMs: 30000 });
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (step !== TOTAL_STEPS) return;

  const guardRes = orderGuard.check();
  if (!guardRes.ok) {
    toast(guardRes.silent ? 'Order received!' : guardRes.reason, guardRes.silent ? 'ok' : 'err');
    return;
  }
  if (!$('#agreeTerms').checked) { toast('Please accept the payment terms', 'err'); return; }

  const btn = $('#submitBtn');
  btn.disabled = true;
  btn.textContent = 'Submitting order…';

  const d = Object.fromEntries(new FormData(form).entries());
  const email = (d.email || '').trim();
  const whatsapp = (d.whatsapp || '').replace(/\D/g, '').slice(-10);

  const dup = await hasRecentLead(email, whatsapp);
  if (dup) {
    toast('We already received your order. We will contact you soon.', 'info');
    btn.disabled = false; btn.textContent = 'Confirm order';
    return;
  }

  const trackingId = makeTrackingId();
  const plan = currentPlan();
  const total = currentTotal();
  const split = halfSplit(total);

  let resumeUrl = null, avatarUrl = null;

  try {
    if (resumeFile) {
      const safeName = resumeFile.name.replace(/\.\.+/g, '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'resume.pdf';
      const path = `${trackingId}/${Date.now()}-${safeName}`;
      const res = await uploadFile(CONFIG.BUCKETS.resumes, path, resumeFile);
      if (res.ok) resumeUrl = res.path;
    }
    if (avatarBlob) {
      const path = `${trackingId}/${Date.now()}-avatar.jpg`;
      const res = await uploadFile(CONFIG.BUCKETS.avatars, path, avatarBlob);
      if (res.ok) avatarUrl = res.path;
    }
  } catch (err) {
    console.warn('upload error', err);
  }

  const payload = {
    tracking_id: trackingId,
    full_name: (d.full_name || '').trim(),
    email, whatsapp,
    city: (d.city || '').trim() || null,
    source: 'website',
    service_type: serviceType,

    plan_id: plan?.id || null,
    plan_snapshot: plan ? { ...plan, service_type: serviceType } : null,
    addons: serviceType === 'resume' ? [] : addons.filter(a => chosenAddons.has(a.id)),
    total_amount: total,
    advance_amount: split.first,
    final_amount: split.second,

    profession_title: (d.profession_title || '').trim(),
    bio: (d.bio || '').trim(),
    skills: (d.skills || '').split(',').map(s => s.trim()).filter(Boolean),
    projects: (d.projects || '').split('\n').map(s => s.trim()).filter(Boolean),
    social_links: {
      github: d.github || null, linkedin: d.linkedin || null, instagram: d.instagram || null,
    },
    style_pref: d.style_pref || 'Minimal',
    domain_pref: d.domain_pref || null,
    notes: (d.notes || '').trim() || null,
    needs_content: !!d.needs_content,

    resume_url: resumeUrl,
    avatar_url: avatarUrl,

    status: 'new',
  };

  const row = await insertLead(payload);
  btn.disabled = false;
  btn.textContent = 'Confirm order';

  if (!row) {
    // DB not configured - store locally and go to thank-you, WhatsApp fallback
    localStorage.removeItem(AUTOSAVE_KEY);
    const msg = `Hi! My order is ready.\nTracking: ${trackingId}\nPlan: ${plan?.name || chosenPlanSlug}\nTotal: ${money(total)}\nName: ${payload.full_name}\nEmail: ${payload.email}\nWhatsApp: ${payload.whatsapp}`;
    sendEmails(payload).catch(() => {});
    // open WhatsApp in background so order reaches the business
    setTimeout(() => window.open(waLink(msg), '_blank'), 300);
    location.href = `thank-you.html?id=${encodeURIComponent(trackingId)}`;
    return;
  }

  orderGuard.markSent();
  localStorage.removeItem(AUTOSAVE_KEY);
  sendEmails(payload).catch(() => {}); // non-blocking, submission fail nahi honi chahiye

  location.href = `thank-you.html?id=${encodeURIComponent(trackingId)}`;
});


/* -----------------------------------------------------------
   EMAILJS
   Backend webhook now handles email delivery (schema.sql trigger)
   ----------------------------------------------------------- */
async function sendEmails(lead) {
  // Emails are now sent automatically by Supabase pg_net trigger on insert
  return;
}
