// supabase-client.js — shared client (self-hosted ESM, zero third-party CDN waterfall).
import { createClient } from './assets/vendor/supabase.esm.js';
import { CONFIG } from './config.js';

export const sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

/* ---------- localStorage cache (10 min) ---------- */
const TTL = 10 * 60 * 1000;

export function cacheGet(key) {
  try {
    const raw = localStorage.getItem('pf:' + key);
    if (!raw) return null;
    const { t, v } = JSON.parse(raw);
    if (Date.now() - t > TTL) { localStorage.removeItem('pf:' + key); return null; }
    return v;
  } catch { return null; }
}

export function cacheSet(key, value) {
  try { localStorage.setItem('pf:' + key, JSON.stringify({ t: Date.now(), v: value })); } catch {}
}

/* ---------- Safe query wrappers ---------- */
export async function safe(promise, fallback = null) {
  try {
    const { data, error } = await promise;
    if (error) { console.warn('[supabase]', error.message); return fallback; }
    return data ?? fallback;
  } catch (e) {
    console.warn('[supabase] network', e);
    return fallback;
  }
}

export async function safeCount(promise, fallback = 0) {
  try {
    const { count, error } = await promise;
    if (error) { console.warn('[supabase]', error.message); return fallback; }
    return count ?? fallback;
  } catch (e) {
    console.warn('[supabase] network', e);
    return fallback;
  }
}

/* ---------- Service type helpers (works before & after SQL migration) ---------- */
function isMissingColErr(error) {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return code === 'PGRST204' || code === '42703' || msg.includes('schema cache') || msg.includes('column');
}

export function getPlanServiceType(p) {
  if (!p) return 'website';
  if (p.service_type === 'resume' || p.service_type === 'website') return p.service_type;
  return String(p.slug || '').toLowerCase().startsWith('resume-') ? 'resume' : 'website';
}

export function getLeadServiceType(l) {
  if (!l) return 'website';
  if (l.service_type === 'resume' || l.service_type === 'website') return l.service_type;
  const snapSvc = l.plan_snapshot?.service_type;
  if (snapSvc === 'resume' || snapSvc === 'website') return snapSvc;
  const snapSlug = String(l.plan_snapshot?.slug || '').toLowerCase();
  if (snapSlug.startsWith('resume-')) return 'resume';
  const planName = String(l.plan_name || l.plan_snapshot?.name || '').toLowerCase();
  return planName.includes('resume') ? 'resume' : 'website';
}

/* ---------- Cached fetchers jo poori site use karti hai ---------- */

export async function getPlans({ serviceType = 'all' } = {}) {
  const rows = await safe(sb.from('plans').select('*').eq('is_active', true).order('sort_order'), []);
  if (serviceType === 'all') return rows;
  return rows.filter(p => getPlanServiceType(p) === serviceType);
}

export async function getAddons() {
  return await safe(sb.from('addons').select('*').eq('is_active', true).order('sort_order'), []);
}

export async function getProjects({ limit = 6, featuredOnly = false } = {}) {
  let q = sb.from('projects').select('*').eq('is_published', true).order('sort_order');
  if (featuredOnly) q = q.eq('is_featured', true);
  if (limit) q = q.limit(limit);
  return await safe(q, []);
}

export async function getReviews({ offset = 0, limit = 12 } = {}) {
  return await safe(
    sb.from('reviews').select('*').eq('status', 'approved')
      .order('created_at', { ascending: false }).range(offset, offset + limit - 1), []
  );
}

/** site_content: page-wise editable text/images. Admin panel isi table ko likhta hai. */
export async function getContent(pageKey) {
  const hit = cacheGet('content:' + pageKey);
  if (hit) return hit;
  const rows = await safe(
    sb.from('site_content').select('section_key, content').eq('page_key', pageKey), []
  );
  const map = {};
  rows.forEach(r => { map[r.section_key] = r.content; });
  if (rows.length) cacheSet('content:' + pageKey, map);
  return map;
}

export async function getSettings() {
  const hit = cacheGet('settings');
  if (hit) return hit;
  const rows = await safe(sb.from('settings').select('key, value'), []);
  const map = {};
  rows.forEach(r => { map[r.key] = r.value; });
  if (rows.length) cacheSet('settings', map);
  return map;
}

/* ---------- Paginated + filtered projects (work.html "Load more") ---------- */
export async function getProjectsPage({ category = 'all', offset = 0, limit = 6 } = {}) {
  try {
    let q = sb.from('projects').select('*', { count: 'exact' })
      .eq('is_published', true).order('sort_order');
    if (category !== 'all') q = q.eq('category', category);
    q = q.range(offset, offset + limit - 1);
    const { data, error, count } = await q;
    if (error) { console.warn('[supabase]', error.message); return { items: [], total: 0 }; }
    return { items: data || [], total: count || 0 };
  } catch (e) {
    console.warn('[supabase] network', e);
    return { items: [], total: 0 };
  }
}

/* ---------- Paginated + filtered reviews (reviews.html) ---------- */
export async function getReviewsPage({ filter = 'all', offset = 0, limit = 9 } = {}) {
  try {
    let q = sb.from('reviews').select('*', { count: 'exact' })
      .eq('status', 'approved').order('created_at', { ascending: false });
    if (filter === '5') q = q.eq('rating', 5);
    else if (filter === '4') q = q.eq('rating', 4);
    else if (filter === 'photo') q = q.not('photo_url', 'is', null);
    q = q.range(offset, offset + limit - 1);
    const { data, error, count } = await q;
    if (error) { console.warn('[supabase]', error.message); return { items: [], total: 0 }; }
    return { items: data || [], total: count || 0 };
  } catch (e) {
    console.warn('[supabase] network', e);
    return { items: [], total: 0 };
  }
}

/** Average rating + 5-star distribution, computed from just the rating column. */
export async function getReviewStats() {
  const rows = await safe(sb.from('reviews').select('rating').eq('status', 'approved'), []);
  const total = rows.length;
  const avg = total ? rows.reduce((s, r) => s + r.rating, 0) / total : 0;
  const dist = [5, 4, 3, 2, 1].map(n => ({
    n, count: rows.filter(r => r.rating === n).length,
  }));
  return { total, avg, dist };
}

/* ---------- File upload (resume / avatar / extra images) ---------- */
export async function uploadFile(bucket, path, file, onProgress) {
  // Supabase JS v2 doesn't expose upload progress directly on storage.upload;
  // we fake a smooth progress bar so the UI still feels responsive.
  let t;
  if (onProgress) {
    let p = 0;
    t = setInterval(() => { p = Math.min(p + 12, 88); onProgress(p); }, 140);
  }
  try {
    const { error } = await sb.storage.from(bucket).upload(path, file, {
      cacheControl: '3600', upsert: false,
      contentType: file.type || 'application/octet-stream',
    });
    clearInterval(t);
    if (error) { onProgress?.(0); return { ok: false, error: error.message }; }
    onProgress?.(100);
    return { ok: true, path };
  } catch (e) {
    clearInterval(t);
    onProgress?.(0);
    return { ok: false, error: e.message || 'Upload failed' };
  }
}

/* ---------- Lead insert (order.html submit, zero-downtime fallback) ---------- */
export async function insertLead(payload) {
  try {
    let { data, error } = await sb.from('leads').insert(payload).select().single();
    if (error && 'service_type' in payload && isMissingColErr(error)) {
      const { service_type, ...legacy } = payload;
      ({ data, error } = await sb.from('leads').insert(legacy).select().single());
    }
    if (error) { console.warn('[supabase]', error.message); return null; }
    return data || null;
  } catch (e) {
    console.warn('[supabase] network', e);
    return null;
  }
}

/* ---------- Contact message insert ---------- */
export async function insertMessage(payload) {
  return await safe(sb.from('messages').insert(payload).select().single(), null);
}

/* ---------- Review insert ---------- */
export async function insertReview(payload) {
  return await safe(sb.from('reviews').insert(payload).select().single(), null);
}

/* ---------- Filter sanitizer (prevents PostgREST .or() filter injection) ---------- */
function safeFilterVal(v = '') {
  return String(v).replace(/[,()*]/g, '').trim();
}

/* ---------- Secure duplicate-guard RPC (no anonymous SELECT on leads!) ---------- */
export async function hasRecentLead(email, whatsapp) {
  try {
    const { data, error } = await sb.rpc('has_recent_lead', {
      p_email: String(email || '').trim() || null,
      p_whatsapp: String(whatsapp || '').replace(/\D/g, '').slice(-10) || null,
    });
    if (error) { console.warn('[supabase] has_recent_lead', error.message); return false; }
    return Boolean(data);
  } catch (e) {
    console.warn('[supabase] network', e);
    return false;
  }
}

/* ---------- Public order tracking (safe RPC, limited columns) ---------- */
export async function getLeadStatus(trackingId, email) {
  try {
    const { data, error } = await sb.rpc('get_lead_status', {
      p_tracking_id: trackingId.trim(),
      p_email: email.trim(),
    });
    if (error) { console.warn('[supabase]', error.message); return null; }
    return (data && data[0]) || null;
  } catch (e) {
    console.warn('[supabase] network', e);
    return null;
  }
}

/* ============================================================================
   ADMIN HELPERS — sab admin/*.js files yahi se data padhte-likhte hain.
   Ye sab authenticated admin session pe depend karte hain (RLS is_admin()).
   ============================================================================ */

/* ---------- Auth ---------- */
export async function adminSignIn(email, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return { ok: false, error: error.message };
  return { ok: true, user: data.user };
}
export async function adminSignOut() { await sb.auth.signOut(); }

export async function adminCurrentProfile() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  const { data, error } = await sb.from('profiles').select('*').eq('id', session.user.id).single();
  if (error) return null;
  return data;
}

/* ---------- Dashboard stats ---------- */
export async function adminDashboardStats() {
  const [leadsAll, weekLeads, pendingReviews, liveSites] = await Promise.all([
    safe(sb.from('leads').select('id,total_amount,advance_amount,final_amount,advance_paid,final_paid,status'), []),
    safeCount(sb.from('leads').select('id', { count: 'exact', head: true })
      .gte('created_at', new Date(Date.now() - 7 * 864e5).toISOString()), 0),
    safeCount(sb.from('reviews').select('id', { count: 'exact', head: true }).eq('status', 'pending'), 0),
    safeCount(sb.from('leads').select('id', { count: 'exact', head: true }).eq('status', 'live'), 0),
  ]);
  const collected = leadsAll.reduce((s, l) =>
    s + (l.advance_paid ? Number(l.advance_amount || 0) : 0) + (l.final_paid ? Number(l.final_amount || 0) : 0), 0);
  const pending = leadsAll.reduce((s, l) =>
    s + (l.advance_paid ? 0 : Number(l.advance_amount || 0)) + (l.final_paid ? 0 : Number(l.final_amount || 0)), 0);
  return {
    totalLeads: leadsAll.length,
    weekLeads,
    pendingReviews,
    liveSites,
    collected, pending,
  };
}

export async function adminRecentLeads(limit = 8) {
  return await safe(sb.from('leads').select('*').order('created_at', { ascending: false }).limit(limit), []);
}
export async function adminRecentMessages(limit = 5) {
  return await safe(sb.from('messages').select('*').order('created_at', { ascending: false }).limit(limit), []);
}

/* ---------- Leads (admin CRUD) ---------- */
const LEAD_LIST_COLS = 'id,tracking_id,full_name,email,whatsapp,service_type,plan_snapshot,total_amount,advance_amount,final_amount,advance_paid,final_paid,status,created_at';
const LEAD_LIST_COLS_LEGACY = 'id,tracking_id,full_name,email,whatsapp,plan_snapshot,total_amount,advance_amount,final_amount,advance_paid,final_paid,status,created_at';

export async function adminListLeads({ search = '', status = 'all', service = 'all', offset = 0, limit = 20, slim = false } = {}) {
  try {
    const buildQuery = (withServiceCol) => {
      const cols = slim ? (withServiceCol ? LEAD_LIST_COLS : LEAD_LIST_COLS_LEGACY) : '*';
      let q = sb.from('leads').select(cols, { count: 'exact' }).order('created_at', { ascending: false });
      if (status !== 'all') q = q.eq('status', status);
      if (withServiceCol && service !== 'all') q = q.eq('service_type', service);
      if (search.trim()) {
        const s = safeFilterVal(search);
        if (s) q = q.or(`full_name.ilike.%${s}%,email.ilike.%${s}%,whatsapp.ilike.%${s}%,tracking_id.ilike.%${s}%`);
      }
      return q;
    };

    let res = await buildQuery(true).range(offset, offset + limit - 1);
    if (res.error && isMissingColErr(res.error)) {
      if (service !== 'all') {
        const fallback = await buildQuery(false).range(0, 999);
        if (fallback.error) { console.warn('[supabase]', fallback.error.message); return { items: [], total: 0 }; }
        const filtered = (fallback.data || []).filter(l => getLeadServiceType(l) === service);
        return { items: filtered.slice(offset, offset + limit), total: filtered.length };
      }
      res = await buildQuery(false).range(offset, offset + limit - 1);
    }
    if (res.error) { console.warn('[supabase]', res.error.message); return { items: [], total: 0 }; }
    return { items: res.data || [], total: res.count || 0 };
  } catch (e) { console.warn(e); return { items: [], total: 0 }; }
}

export async function adminGetLeadById(id) {
  return await safe(sb.from('leads').select('*').eq('id', id).single(), null);
}

export async function adminGetLeadsByTrackingIds(trackingIds = []) {
  const clean = [...new Set(trackingIds.map(x => String(x || '').trim()).filter(Boolean))];
  if (!clean.length) return {};
  try {
    let { data, error } = await sb.from('leads').select('tracking_id, full_name, plan_snapshot, service_type').in('tracking_id', clean);
    if (error && isMissingColErr(error)) {
      ({ data, error } = await sb.from('leads').select('tracking_id, full_name, plan_snapshot').in('tracking_id', clean));
    }
    if (error) { console.warn('[supabase]', error.message); return {}; }
    const map = {};
    (data || []).forEach(r => { map[r.tracking_id] = r; });
    return map;
  } catch (e) { console.warn(e); return {}; }
}

export async function adminUpdateLead(id, patch) {
  return await safe(sb.from('leads').update(patch).eq('id', id).select().single(), null);
}

export async function adminAddLeadNote(id, currentNotes, text, author) {
  const notes = Array.isArray(currentNotes) ? [...currentNotes] : [];
  notes.unshift({ text, author: author || 'Admin', at: new Date().toISOString() });
  return await adminUpdateLead(id, { admin_notes: notes });
}

export async function adminDeleteLead(id) {
  const { error } = await sb.from('leads').delete().eq('id', id);
  return !error;
}

/** Private-bucket file ka temporary signed URL (1 hour). */
export async function getSignedUrl(bucket, path, expiresIn = 3600) {
  try {
    const { data, error } = await sb.storage.from(bucket).createSignedUrl(path, expiresIn);
    if (error) { console.warn('[storage]', error.message); return null; }
    return data.signedUrl;
  } catch (e) { console.warn(e); return null; }
}

/** Public-bucket file ka direct URL (project-media, site-assets). */
export function getPublicUrl(bucket, path) {
  const { data } = sb.storage.from(bucket).getPublicUrl(path);
  return data?.publicUrl || null;
}

/* ---------- Messages / callbacks ---------- */
export async function adminListMessages({ onlyUnread = false } = {}) {
  let q = sb.from('messages').select('*').order('created_at', { ascending: false });
  if (onlyUnread) q = q.eq('is_read', false);
  return await safe(q, []);
}
export async function adminMarkMessageRead(id, read = true) {
  return await safe(sb.from('messages').update({ is_read: read }).eq('id', id).select().single(), null);
}
export async function adminDeleteMessage(id) {
  const { error } = await sb.from('messages').delete().eq('id', id);
  return !error;
}
export async function adminListCallbacks() {
  return await safe(sb.from('callbacks').select('*').order('created_at', { ascending: false }), []);
}
export async function adminListSubscribers() {
  return await safe(sb.from('subscribers').select('*').order('created_at', { ascending: false }), []);
}

/* ---------- Reviews (admin) ---------- */
export async function adminListReviews(status = 'pending') {
  let q = sb.from('reviews').select('*').order('created_at', { ascending: false });
  if (status !== 'all') q = q.eq('status', status);
  return await safe(q, []);
}
export async function adminSetReviewStatus(id, status) {
  const patch = { status };
  if (status === 'approved') patch.approved_at = new Date().toISOString();
  return await safe(sb.from('reviews').update(patch).eq('id', id).select().single(), null);
}
export async function adminSetReviewFeatured(id, featured) {
  return await safe(sb.from('reviews').update({ is_featured: featured }).eq('id', id).select().single(), null);
}
export async function adminDeleteReview(id) {
  const { error } = await sb.from('reviews').delete().eq('id', id);
  return !error;
}

/* ---------- Projects (portfolio manager) ---------- */
export async function adminListProjects() {
  return await safe(sb.from('projects').select('*').order('sort_order'), []);
}
export async function adminUpsertProject(row) {
  return await safe(sb.from('projects').upsert(row).select().single(), null);
}
export async function adminDeleteProject(id) {
  const { error } = await sb.from('projects').delete().eq('id', id);
  return !error;
}

/* ---------- Plans + addons ---------- */
export async function adminListPlans() {
  return await safe(sb.from('plans').select('*').order('sort_order'), []);
}
export async function adminUpsertPlan(row) {
  localStorage.removeItem('pf:plans');
  try {
    let { data, error } = await sb.from('plans').upsert(row).select().single();
    if (error && isMissingColErr(error)) {
      const { service_type, badge, delivery_label, pages_label, ...legacy } = row;
      ({ data, error } = await sb.from('plans').upsert(legacy).select().single());
      if (!error && data) return { ...data, _migrationNeeded: true };
    }
    if (error) { console.warn('[supabase]', error.message); return null; }
    return data || null;
  } catch (e) {
    console.warn('[supabase] network', e);
    return null;
  }
}
export async function adminDeletePlan(id) {
  localStorage.removeItem('pf:plans');
  const { error } = await sb.from('plans').delete().eq('id', id);
  return !error;
}
export async function adminListAddons() {
  return await safe(sb.from('addons').select('*').order('sort_order'), []);
}
export async function adminUpsertAddon(row) {
  localStorage.removeItem('pf:addons');
  return await safe(sb.from('addons').upsert(row).select().single(), null);
}
export async function adminDeleteAddon(id) {
  localStorage.removeItem('pf:addons');
  const { error } = await sb.from('addons').delete().eq('id', id);
  return !error;
}

/* ---------- Site content + settings ---------- */
export async function adminGetAllContent(pageKey) {
  return await safe(sb.from('site_content').select('*').eq('page_key', pageKey), []);
}
export async function adminSetContent(pageKey, sectionKey, content) {
  localStorage.removeItem('pf:content:' + pageKey);
  return await safe(
    sb.from('site_content')
      .upsert({ page_key: pageKey, section_key: sectionKey, content }, { onConflict: 'page_key,section_key' })
      .select().single(), null
  );
}
export async function adminGetAllSettings() {
  return await safe(sb.from('settings').select('*'), []);
}
export async function adminSetSetting(key, value) {
  localStorage.removeItem('pf:settings');
  return await safe(
    sb.from('settings').upsert({ key, value }, { onConflict: 'key' }).select().single(), null
  );
}

/* ---------- Activity log ---------- */
export async function adminLog(adminId, action, entity, entityId, meta = {}) {
  try { await sb.from('activity_logs').insert({ admin_id: adminId, action, entity, entity_id: String(entityId), meta }); }
  catch (e) { console.warn('log fail', e); }
}
export async function adminRecentActivity(limit = 20) {
  return await safe(
    sb.from('activity_logs').select('*, profiles(full_name,email)').order('created_at', { ascending: false }).limit(limit), []
  );
}

/* ---------- Public Direct UPI UTR submission (safe RPC, always starts pending) ---------- */
export async function submitUpiUtr(trackingId, email, stage, utr) {
  try {
    const { data, error } = await sb.rpc('submit_upi_utr', {
      p_tracking_id: String(trackingId || '').trim().toUpperCase(),
      p_email: String(email || '').trim(),
      p_stage: stage,
      p_utr: String(utr || '').replace(/\s+/g, ''),
    });
    if (error) return { ok: false, error: error.message };
    return data || { ok: false, error: 'Submission failed' };
  } catch (e) {
    return { ok: false, error: e.message || 'Network error' };
  }
}

/* ---------- Payments ledger (admin only via RLS is_admin()) ---------- */
export async function adminListPayments({ search = '', status = 'all' } = {}) {
  let q = sb.from('payments').select('*').order('created_at', { ascending: false }).limit(200);
  if (status !== 'all') q = q.eq('status', status);
  if (search.trim()) {
    const s = safeFilterVal(search);
    if (s) q = q.or(`tracking_id.ilike.%${s}%,email.ilike.%${s}%,razorpay_payment_id.ilike.%${s}%`);
  }
  return await safe(q, []);
}

export async function adminSetPaymentStatus(payment, newStatus) {
  const nowIso = new Date().toISOString();
  const patch = { status: newStatus, verified_by: 'admin' };
  if (newStatus === 'verified') patch.verified_at = nowIso;
  const updated = await safe(
    sb.from('payments').update(patch).eq('id', payment.id).select().single(), null
  );
  if (!updated) return null;
  if (newStatus === 'verified' && payment.lead_id) {
    const leadPatch = payment.stage === 'final'
      ? { final_paid: true, final_paid_at: nowIso, status: 'final_paid' }
      : { advance_paid: true, advance_paid_at: nowIso, status: 'advance_paid' };
    await adminUpdateLead(payment.lead_id, leadPatch);
  }
  return updated;
}

/* ---------- Tracking ID (CSPRNG) ---------- */
export function makeTrackingId() {
  const y = new Date().getFullYear();
  const alphabet = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < bytes.length; i++) code += alphabet[bytes[i] % alphabet.length];
  return `PF-${y}-${code}`;
}
