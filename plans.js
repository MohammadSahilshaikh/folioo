// plans.js (admin) — CRUD for plans and add-ons.
import { guard, $, $$, esc, toast, confirmModal } from './shell.js?v=6';
import { money } from './config.js';
import {
  adminListPlans, adminUpsertPlan, adminDeletePlan,
  adminListAddons, adminUpsertAddon, adminDeleteAddon, getPlanServiceType,
} from './supabase-client.js';

const profile = await guard('Plans');
if (!profile) throw new Error('not authorized');

let plans = [];
let addons = [];
let activePlanTab = 'website';
let editingPlanId = null;
let editingAddonId = null;

/* ---------- tabs ---------- */
$$('.tab-btn').forEach(btn => btn.addEventListener('click', () => {
  $$('.tab-btn').forEach(b => b.classList.remove('is-on'));
  btn.classList.add('is-on');
  $$('.tab-panel').forEach(p => p.classList.remove('is-on'));
  const t = btn.dataset.t;
  if (t === 'addons') {
    $('#panelAddons').classList.add('is-on');
  } else {
    activePlanTab = t;
    $('#panelPlans').classList.add('is-on');
    const hint = $('#plansHint');
    if (hint) {
      hint.textContent = t === 'resume'
        ? 'Resume plans shown under the Resume tab on Order page (add-ons are automatically hidden).'
        : 'Website plans shown under the default Website tab on Order & Pricing pages.';
    }
    renderPlansList();
  }
}));

/* ============================================================
   PLANS
   ============================================================ */
function renderPlansList() {
  const box = $('#plansList');
  const filtered = plans.filter(p => getPlanServiceType(p) === activePlanTab);
  box.innerHTML = filtered.length ? filtered.map(p => {
    const svc = getPlanServiceType(p);
    const pagesTxt = p.pages_label || p.pages || 0;
    const delivTxt = p.delivery_label || `${p.delivery_days || 0} din`;
    const badgeHtml = p.badge
      ? `<span class="badge badge-yes">${esc(p.badge)}</span>`
      : (p.is_popular ? '<span class="badge badge-yes">Popular</span>' : '');
    return `
    <div class="plan-row" data-id="${p.id}">
      <div>
        <div class="pname">${esc(p.name)} <span class="badge badge-${svc}">${svc === 'resume' ? 'Resume' : 'Website'}</span> ${badgeHtml} ${!p.is_active ? '<span class="badge badge-no">Inactive</span>' : ''}</div>
        <div class="pmeta">${esc(pagesTxt)} pages · ${esc(delivTxt)} · ${(p.features || []).length} features</div>
      </div>
      <div class="pprice">${money(p.price)}</div>
      <div class="plan-actions">
        <button class="adm-btn adm-btn-sm" data-act="edit">Edit</button>
        <button class="adm-btn adm-btn-sm adm-btn-danger" data-act="del">Delete</button>
      </div>
    </div>`;
  }).join('') : `<div class="adm-empty">No ${activePlanTab} plans found</div>`;

  $$('#plansList .plan-row').forEach(row => {
    const id = row.dataset.id;
    row.querySelector('[data-act="edit"]').addEventListener('click', () => openPlanDrawer(id));
    row.querySelector('[data-act="del"]').addEventListener('click', async () => {
      const ok = await confirmModal('Delete this plan?', 'Delete');
      if (!ok) return;
      const success = await adminDeletePlan(id);
      if (success) { toast('Deleted successfully', 'ok'); loadPlans(); } else toast('Action failed', 'err');
    });
  });
}

async function loadPlans() {
  const box = $('#plansList');
  box.innerHTML = `<div class="adm-card skel" style="height:70px;margin-bottom:10px"></div>`;
  plans = await adminListPlans();
  renderPlansList();
}

const planDrawerBack = $('#planDrawerBack');
function closePlanDrawer() { planDrawerBack.classList.remove('open'); }
$('#planDrawerClose').addEventListener('click', closePlanDrawer);
planDrawerBack.addEventListener('click', e => { if (e.target === planDrawerBack) closePlanDrawer(); });

function openPlanDrawer(id) {
  editingPlanId = id || null;
  $('#planDeleteBtn').style.display = id ? 'inline-flex' : 'none';

  if (id) {
    const p = plans.find(x => String(x.id) === String(id));
    $('#planDrawerTitle').textContent = 'Edit plan';
    $('#plService').value = getPlanServiceType(p);
    $('#plBadge').value = p.badge || '';
    $('#plName').value = p.name || '';
    $('#plPrice').value = p.price ?? '';
    $('#plOldPrice').value = p.old_price ?? '';
    $('#plDays').value = p.delivery_days ?? 3;
    $('#plDeliveryLabel').value = p.delivery_label || '';
    $('#plPages').value = p.pages ?? 1;
    $('#plPagesLabel').value = p.pages_label || '';
    $('#plFeatures').value = (p.features || []).join('\n');
    $('#plOrder').value = p.sort_order ?? 0;
    $('#plPopular').checked = !!p.is_popular;
    $('#plActive').checked = !!p.is_active;
  } else {
    const isRes = activePlanTab === 'resume';
    $('#planDrawerTitle').textContent = isRes ? 'New Resume plan' : 'New Website plan';
    $('#plService').value = activePlanTab;
    $('#plBadge').value = '';
    $('#plName').value = ''; $('#plPrice').value = ''; $('#plOldPrice').value = '';
    $('#plDays').value = isRes ? 1 : 3;
    $('#plDeliveryLabel').value = isRes ? '24 hrs' : '';
    $('#plPages').value = 1;
    $('#plPagesLabel').value = isRes ? '1' : '';
    $('#plFeatures').value = '';
    $('#plOrder').value = isRes ? 40 : 0;
    $('#plPopular').checked = false;
    $('#plActive').checked = true;
  }
  planDrawerBack.classList.add('open');
}
$('#addPlanBtn').addEventListener('click', () => openPlanDrawer(null));

$('#planSaveBtn').addEventListener('click', async () => {
  const name = $('#plName').value.trim();
  if (!name) { toast('Plan name zaroori hai', 'err'); return; }

  const btn = $('#planSaveBtn');
  btn.disabled = true; btn.textContent = 'Saving…';

  const svc = $('#plService').value === 'resume' ? 'resume' : 'website';
  const existing = editingPlanId ? plans.find(x => String(x.id) === String(editingPlanId)) : null;
  let slug = existing?.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  if (!existing && svc === 'resume' && !slug.startsWith('resume-')) {
    slug = ('resume-' + slug).slice(0, 48);
  }

  const row = {
    name,
    slug,
    service_type: svc,
    badge: $('#plBadge').value.trim() || null,
    price: Number($('#plPrice').value) || 0,
    old_price: $('#plOldPrice').value ? Number($('#plOldPrice').value) : null,
    delivery_days: Number($('#plDays').value) || 1,
    delivery_label: $('#plDeliveryLabel').value.trim() || null,
    pages: Number($('#plPages').value) || 1,
    pages_label: $('#plPagesLabel').value.trim() || null,
    features: $('#plFeatures').value.split('\n').map(s => s.trim()).filter(Boolean),
    sort_order: Number($('#plOrder').value) || 0,
    is_popular: $('#plPopular').checked,
    is_active: $('#plActive').checked,
  };
  if (editingPlanId) row.id = editingPlanId;

  const saved = await adminUpsertPlan(row);
  btn.disabled = false; btn.textContent = 'Save';
  if (!saved) { toast('Save failed', 'err'); return; }
  if (saved._migrationNeeded) {
    toast('Saved basic fields. Run Supabase migration SQL to save Service Type / Badge / Labels.', 'info');
  } else {
    toast('Plan saved successfully', 'ok');
  }
  closePlanDrawer();
  loadPlans();
});

$('#planDeleteBtn').addEventListener('click', async () => {
  if (!editingPlanId) return;
  const ok = await confirmModal('Delete this plan?', 'Delete');
  if (!ok) return;
  const success = await adminDeletePlan(editingPlanId);
  if (success) { toast('Deleted successfully', 'ok'); closePlanDrawer(); loadPlans(); } else toast('Action failed', 'err');
});

/* ============================================================
   ADD-ONS
   ============================================================ */
async function loadAddons() {
  const box = $('#addonsList');
  box.innerHTML = `<div class="adm-card skel" style="height:70px;margin-bottom:10px"></div>`;
  addons = await adminListAddons();
  box.innerHTML = addons.length ? addons.map(a => `
    <div class="plan-row" data-id="${a.id}">
      <div>
        <div class="pname">${esc(a.name)} ${!a.is_active ? '<span class="badge badge-no">Inactive</span>' : ''}</div>
        <div class="pmeta">${esc(a.description || '')}</div>
      </div>
      <div class="pprice">${money(a.price)}</div>
      <div class="plan-actions">
        <button class="adm-btn adm-btn-sm" data-act="edit">Edit</button>
        <button class="adm-btn adm-btn-sm adm-btn-danger" data-act="del">Delete</button>
      </div>
    </div>`).join('') : `<div class="adm-empty">No add-ons</div>`;

  $$('#addonsList .plan-row').forEach(row => {
    const id = row.dataset.id;
    row.querySelector('[data-act="edit"]').addEventListener('click', () => openAddonDrawer(id));
    row.querySelector('[data-act="del"]').addEventListener('click', async () => {
      const ok = await confirmModal('Delete this add-on?', 'Delete');
      if (!ok) return;
      const success = await adminDeleteAddon(id);
      if (success) { toast('Deleted successfully', 'ok'); loadAddons(); } else toast('Action failed', 'err');
    });
  });
}

const addonDrawerBack = $('#addonDrawerBack');
function closeAddonDrawer() { addonDrawerBack.classList.remove('open'); }
$('#addonDrawerClose').addEventListener('click', closeAddonDrawer);
addonDrawerBack.addEventListener('click', e => { if (e.target === addonDrawerBack) closeAddonDrawer(); });

function openAddonDrawer(id) {
  editingAddonId = id || null;
  $('#addonDeleteBtn').style.display = id ? 'inline-flex' : 'none';

  if (id) {
    const a = addons.find(x => String(x.id) === String(id));
    $('#addonDrawerTitle').textContent = 'Edit add-on';
    $('#adName').value = a.name || '';
    $('#adPrice').value = a.price ?? '';
    $('#adDesc').value = a.description || '';
    $('#adOrder').value = a.sort_order ?? 0;
    $('#adActive').checked = !!a.is_active;
  } else {
    $('#addonDrawerTitle').textContent = 'New add-on';
    $('#adName').value = ''; $('#adPrice').value = ''; $('#adDesc').value = '';
    $('#adOrder').value = 0; $('#adActive').checked = true;
  }
  addonDrawerBack.classList.add('open');
}
$('#addAddonBtn').addEventListener('click', () => openAddonDrawer(null));

$('#addonSaveBtn').addEventListener('click', async () => {
  const name = $('#adName').value.trim();
  if (!name) { toast('Name is required', 'err'); return; }

  const btn = $('#addonSaveBtn');
  btn.disabled = true; btn.textContent = 'Saving…';

  const row = {
    name, price: Number($('#adPrice').value) || 0,
    description: $('#adDesc').value.trim(),
    sort_order: Number($('#adOrder').value) || 0,
    is_active: $('#adActive').checked,
  };
  if (editingAddonId) row.id = editingAddonId;

  const saved = await adminUpsertAddon(row);
  btn.disabled = false; btn.textContent = 'Save';
  if (!saved) { toast('Save failed', 'err'); return; }
  toast('Add-on saved successfully', 'ok');
  closeAddonDrawer();
  loadAddons();
});

$('#addonDeleteBtn').addEventListener('click', async () => {
  if (!editingAddonId) return;
  const ok = await confirmModal('Delete this add-on?', 'Delete');
  if (!ok) return;
  const success = await adminDeleteAddon(editingAddonId);
  if (success) { toast('Deleted successfully', 'ok'); closeAddonDrawer(); loadAddons(); } else toast('Action failed', 'err');
});

loadPlans();
loadAddons();
