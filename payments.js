// payments.js — Admin Razorpay payment verification dashboard.
import { guard, $, esc, toast, fmtDateTime, confirmModal } from './shell.js?v=5';
import { money } from './config.js';
import { openPaymentReceipt } from './receipt.js';
import { adminListPayments, adminSetPaymentStatus, adminGetLeadsByTrackingIds, getLeadServiceType } from './supabase-client.js';

const profile = await guard('Payments');
if (!profile) throw new Error('not authorized');

let search = '';
let status = 'all';
let currentItems = [];
let leadsMap = {};

const tbody = $('#payBody');

async function load() {
  tbody.innerHTML = `<tr><td colspan="9" class="adm-empty">Loading payments...</td></tr>`;
  const items = await adminListPayments({ search, status });
  currentItems = items;
  leadsMap = await adminGetLeadsByTrackingIds(items.map(p => p.tracking_id));

  const verifiedRows = items.filter(p => p.status === 'verified');
  const verifiedTotal = verifiedRows.reduce((s, p) => s + Number(p.amount_rupees || 0), 0);
  const flaggedCount = items.filter(p => p.status !== 'verified').length;

  $('#statVerifiedAmt').textContent = money(verifiedTotal);
  $('#statVerifiedCount').textContent = String(verifiedRows.length);
  $('#statFlaggedCount').textContent = String(flaggedCount);

  if (!items.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="adm-empty">No payments recorded yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = items.map(p => {
    const lead = leadsMap[p.tracking_id];
    const planName = lead?.plan_snapshot?.name || '';
    const svc = lead ? getLeadServiceType(lead) : '';
    return `
    <tr data-id="${esc(p.id)}">
      <td style="white-space:nowrap;font-size:.8rem;color:var(--muted)">${fmtDateTime(p.created_at)}</td>
      <td>
        <code>${esc(p.tracking_id)}</code>
        ${planName ? `<div style="font-size:.72rem;color:var(--muted);margin-top:2px">${esc(planName)}${svc === 'resume' ? ' · Resume' : ''}</div>` : ''}
      </td>
      <td>${esc(p.email)}</td>
      <td><span class="badge badge-${esc(p.stage)}">${p.stage === 'final' ? 'Final 50%' : 'Advance 50%'}</span></td>
      <td><b>${money(p.amount_rupees)}</b></td>
      <td>
        <code>${esc(p.razorpay_payment_id)}</code>
        <button class="adm-btn js-copy" type="button" data-pid="${esc(p.razorpay_payment_id)}" style="margin-left:6px;padding:2px 8px;min-height:24px;">Copy</button>
      </td>
      <td style="text-transform:uppercase;font-size:.78rem;color:var(--muted)">${esc(p.method || '—')}</td>
      <td>
        <span class="badge badge-${esc(p.status)}">${esc(p.status)}</span>
        <div style="font-size:.72rem;color:var(--muted);margin-top:2px">by ${esc(p.verified_by || 'pending')}</div>
      </td>
      <td style="white-space:nowrap">
        ${p.status === 'verified' ? `<button class="adm-btn js-receipt" type="button" data-id="${esc(p.id)}" style="margin-right:4px">Receipt</button>` : ''}
        ${p.status !== 'verified' ? `<button class="adm-btn adm-btn-ok js-verify" type="button" data-id="${esc(p.id)}">Verify &amp; Mark Paid</button>` : ''}
        ${p.status !== 'rejected' ? `<button class="adm-btn adm-btn-danger js-reject" type="button" data-id="${esc(p.id)}" style="margin-left:4px">Reject</button>` : ''}
      </td>
    </tr>`;
  }).join('');

  tbody.querySelectorAll('.js-copy').forEach(b => {
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.pid);
        toast('Payment ID copied', 'ok');
      } catch {
        toast('Copy failed', 'err');
      }
    });
  });

  tbody.querySelectorAll('.js-receipt').forEach(b => {
    b.addEventListener('click', () => {
      const p = currentItems.find(x => String(x.id) === String(b.dataset.id));
      if (!p) return;
      const lead = leadsMap[p.tracking_id];
      openPaymentReceipt({
        trackingId: p.tracking_id,
        clientName: lead?.full_name || p.email,
        clientEmail: p.email,
        planName: lead?.plan_snapshot?.name || 'PixelForge Order',
        stageLabel: p.stage === 'final' ? 'Final 50%' : '50% Advance',
        amount: p.amount_rupees,
        utr: p.razorpay_payment_id,
        paidAt: p.verified_at || p.created_at,
        status: 'Verified',
      });
    });
  });

  tbody.querySelectorAll('.js-verify').forEach(b => {
    b.addEventListener('click', async () => {
      const p = currentItems.find(x => String(x.id) === String(b.dataset.id));
      if (!p) return;
      const ok = await confirmModal(
        `Confirm you received ${money(p.amount_rupees)} in PhonePe / UPI for ${p.tracking_id} (UTR: ${p.razorpay_payment_id})?`,
        'Verify & Mark Paid'
      );
      if (!ok) return;
      const res = await adminSetPaymentStatus(p, 'verified');
      if (res) { toast('Payment verified & order status updated!', 'ok'); load(); }
      else toast('Update failed', 'err');
    });
  });

  tbody.querySelectorAll('.js-reject').forEach(b => {
    b.addEventListener('click', async () => {
      const p = currentItems.find(x => String(x.id) === String(b.dataset.id));
      if (!p) return;
      const ok = await confirmModal(
        `Mark payment ${p.razorpay_payment_id} as REJECTED (fake/failed)?`,
        'Reject'
      );
      if (!ok) return;
      const res = await adminSetPaymentStatus(p, 'rejected');
      if (res) { toast('Payment marked rejected', 'ok'); load(); }
      else toast('Update failed', 'err');
    });
  });
}

let t;
$('#paySearch').addEventListener('input', (e) => {
  clearTimeout(t);
  t = setTimeout(() => { search = e.target.value; load(); }, 300);
});
$('#payFilter').addEventListener('change', (e) => { status = e.target.value; load(); });

load();
