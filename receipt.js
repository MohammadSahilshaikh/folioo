// receipt.js — Clean printable A4 PDF Payment Receipt generator (zero dependencies, 100% XSS-escaped).
import { CONFIG, money } from './config.js';

function esc(str = '') {
  return String(str).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtDate(iso) {
  const d = iso ? new Date(iso) : new Date();
  return d.toLocaleString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

/**
 * Opens a clean print-ready payment receipt tab (Save as PDF via browser print dialog).
 */
export function openPaymentReceipt({
  trackingId,
  clientName = 'Client',
  clientEmail = '',
  planName = 'PixelForge Order',
  stageLabel = '50% Advance',
  amount = 0,
  utr = '',
  paidAt = null,
  status = 'Verified',
}) {
  const win = window.open('', '_blank', 'width=820,height=900');
  if (!win) {
    alert('Popup blocked — please allow popups to download your receipt.');
    return false;
  }

  const receiptNo = `RCP-${String(trackingId || 'PF').replace(/[^A-Z0-9]/gi, '').slice(-8)}-${stageLabel.toLowerCase().includes('final') ? 'FIN' : 'ADV'}`;
  const isVerified = String(status).toLowerCase().includes('verif') || String(status).toLowerCase().includes('paid');
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Receipt ${esc(receiptNo)} — ${esc(CONFIG.BRAND)}</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;padding:32px 20px;background:#E2E8F0;color:#0F172A;font-family:Inter,system-ui,Segoe UI,Arial,sans-serif;line-height:1.5}
  .sheet{max-width:720px;margin:0 auto;background:#FFFFFF;border-radius:18px;padding:38px 36px;box-shadow:0 24px 60px -24px rgba(15,23,42,.35);border-top:5px solid #2563EB}
  .top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding-bottom:22px;border-bottom:1px solid #E2E8F0}
  .brand{display:flex;align-items:center;gap:10px;font-size:1.5rem;font-weight:800;letter-spacing:-.03em}
  .meta{text-align:right;font-size:.86rem;color:#475569}
  .meta b{color:#0F172A}
  .badge{display:inline-block;margin-top:10px;padding:5px 14px;border-radius:999px;font-size:.78rem;font-weight:800;letter-spacing:.03em;
    background:${isVerified ? '#ECFDF5' : '#FFFBEB'};color:${isVerified ? '#047857' : '#B45309'};border:1px solid ${isVerified ? '#6EE7B7' : '#FCD34D'}}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:24px 0}
  .box{background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;padding:14px 16px;font-size:.88rem}
  .box h3{margin:0 0 8px;font-size:.75rem;text-transform:uppercase;letter-spacing:.06em;color:#64748B}
  .box b{color:#0F172A}
  table{width:100%;border-collapse:collapse;margin:18px 0}
  th{text-align:left;font-size:.76rem;text-transform:uppercase;letter-spacing:.05em;color:#64748B;padding:10px 12px;border-bottom:2px solid #E2E8F0}
  td{padding:14px 12px;border-bottom:1px solid #E2E8F0;font-size:.94rem}
  .amt{text-align:right;font-weight:800;font-variant-numeric:tabular-nums}
  .total-row td{border-bottom:none;background:#EFF6FF;font-weight:800;font-size:1.05rem;color:#1D4ED8}
  .foot{margin-top:26px;padding-top:18px;border-top:1px dashed #CBD5E1;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;font-size:.8rem;color:#64748B}
  .actions{max-width:720px;margin:18px auto 0;display:flex;justify-content:flex-end;gap:10px}
  button{cursor:pointer;padding:10px 20px;border-radius:999px;border:none;font-weight:700;font-size:.9rem}
  .btn-print{background:linear-gradient(125deg,#1D4ED8,#0EA5E9);color:#FFFFFF}
  .btn-close{background:#FFFFFF;color:#0F172A;border:1px solid #CBD5E1}
  @media print{
    body{background:#FFFFFF;padding:0}
    .sheet{box-shadow:none;border-radius:0;border-top:4px solid #2563EB}
    .actions{display:none !important}
  }
  @media (max-width:560px){.grid{grid-template-columns:1fr}.top{flex-direction:column}.meta{text-align:left}}
</style>
</head>
<body>
  <div class="sheet">
    <div class="top">
      <div>
        <div class="brand">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="#2563EB" aria-hidden="true">
            <rect x="9" y="2" width="6" height="6"/><rect x="3" y="9" width="6" height="6"/><rect x="15" y="9" width="6" height="6"/><rect x="3" y="16" width="6" height="6"/>
          </svg>
          <span>${esc(CONFIG.BRAND)}</span>
        </div>
        <div style="font-size:.84rem;color:#475569;margin-top:6px">${esc(CONFIG.EMAIL)} · UPI: ${esc(CONFIG.UPI_ID)}</div>
        <span class="badge">${isVerified ? '✓ PAID & VERIFIED' : '⏳ ' + esc(status.toUpperCase())}</span>
      </div>
      <div class="meta">
        <div><b>Receipt #</b> ${esc(receiptNo)}</div>
        <div><b>Date:</b> ${esc(fmtDate(paidAt))}</div>
        <div><b>Tracking ID:</b> <code>${esc(trackingId || '—')}</code></div>
      </div>
    </div>

    <div class="grid">
      <div class="box">
        <h3>Billed To</h3>
        <div><b>${esc(clientName)}</b></div>
        <div>${esc(clientEmail || '—')}</div>
      </div>
      <div class="box">
        <h3>Payment Method</h3>
        <div><b>Direct PhonePe / UPI</b></div>
        <div>Paid to: <code>${esc(CONFIG.UPI_ID)}</code></div>
        ${utr ? `<div>UTR: <code>${esc(utr)}</code></div>` : ''}
      </div>
    </div>

    <table>
      <thead><tr><th>Description</th><th class="amt">Amount (INR)</th></tr></thead>
      <tbody>
        <tr>
          <td>
            <b>${esc(planName)}</b><br>
            <span style="font-size:.84rem;color:#64748B">${esc(stageLabel)} milestone payment</span>
          </td>
          <td class="amt">${esc(money(amount))}</td>
        </tr>
        <tr class="total-row">
          <td>Total ${isVerified ? 'Received' : 'Submitted'}</td>
          <td class="amt">${esc(money(amount))}</td>
        </tr>
      </tbody>
    </table>

    <div class="foot">
      <span>Computer-generated payment receipt — no signature required.</span>
      <span>© ${new Date().getFullYear()} ${esc(CONFIG.BRAND)}</span>
    </div>
  </div>
  <div class="actions">
    <button class="btn-close" id="rcpCloseBtn" type="button">Close</button>
    <button class="btn-print" id="rcpPrintBtn" type="button">Download / Print PDF</button>
  </div>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  win.document.getElementById('rcpCloseBtn')?.addEventListener('click', () => win.close());
  win.document.getElementById('rcpPrintBtn')?.addEventListener('click', () => win.print());
  return true;
}
