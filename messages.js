// messages.js (admin) - card logic
import { guard, $, $$, esc, toast, fmtDateTime } from './shell.js?v=5';
import { waLink } from './config.js';
import { adminListMessages, adminMarkMessageRead, adminDeleteMessage, adminListCallbacks } from './supabase-client.js';

const profile = await guard('Messages');
if (!profile) throw new Error('not authorized');

let activeTab = 'messages'; 
let allMessages = [];
let allCallbacks = [];

const tabBtns = $$('[data-t]');
tabBtns.forEach(btn => btn.addEventListener('click', () => {
  tabBtns.forEach(b => b.classList.remove('is-on'));
  btn.classList.add('is-on');
  $('#panelMessages')?.classList.toggle('is-on', btn.dataset.t === 'messages');
  activeTab = btn.dataset.t;
}));

async function loadMessages() {
  const container = $('#msgList');
  container.innerHTML = `<div style="padding: 20px; color: var(--muted)">Loading...</div>`;

  allMessages = await adminListMessages().catch(() => []);
  renderMessages();
}

function renderMessages() {
  const container = $('#msgList');
  if (allMessages.length === 0) {
    container.innerHTML = `<div style="padding: 20px; color: var(--muted)">No messages found.</div>`;
    return;
  }

  container.innerHTML = allMessages.map(m => `
    <div class="msg-card ${m.is_read ? '' : 'unread'}" data-id="${esc(m.id)}">
      <div class="msg-top">
        <h3 style="font-size: 1.1rem; color: var(--text)">${esc(m.name)}</h3>
        <span style="font-size: .8rem; color: var(--muted)">${fmtDateTime(m.created_at)}</span>
      </div>
      <p style="font-size: .88rem; color: var(--muted); margin-bottom: 12px;">
        <strong>Email:</strong> ${esc(m.email || 'N/A')} &nbsp;|&nbsp; 
        <strong>WA:</strong> ${esc(m.whatsapp || 'N/A')}
      </p>
      <div style="background: var(--surface-2); padding: 12px; border-radius: 8px; margin-bottom: 12px;">
        <p style="font-weight: 600; font-size: .9rem; margin-bottom: 6px; color: var(--text)">Subject: ${esc(m.subject || 'N/A')}</p>
        <p style="font-size: .95rem; color: var(--text); margin: 0;">${esc(m.message || '')}</p>
      </div>
      <div class="msg-actions">
        <a class="tab-btn" style="background: var(--ok); color: #000; border: none; display: inline-flex; align-items: center; justify-content: center; text-decoration: none;" href="${esc(waLink('Hello ' + m.name + ', regarding your message: ' + m.subject))}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
        ${m.is_read ? '' : `<button class="tab-btn js-mark-read" type="button" data-id="${esc(m.id)}" style="background: var(--surface-3)">Mark Read</button>`}
        <button class="tab-btn js-del-msg" type="button" data-id="${esc(m.id)}" style="background: var(--danger); color: #fff; border: none;">Delete</button>
      </div>
    </div>
  `).join('');

  container.querySelectorAll('.js-mark-read').forEach(btn => {
    btn.addEventListener('click', () => window.markRead(btn.dataset.id));
  });
  container.querySelectorAll('.js-del-msg').forEach(btn => {
    btn.addEventListener('click', () => window.delMsg(btn.dataset.id));
  });
}

async function loadCallbacks() {
  const container = $('#cbList');
  container.innerHTML = `<div style="padding: 20px; color: var(--muted)">Loading...</div>`;

  allCallbacks = await adminListCallbacks().catch(() => []);
  
  if (allCallbacks.length === 0) {
    container.innerHTML = `<div style="padding: 20px; color: var(--muted)">No callback requests found.</div>`;
    return;
  }

  container.innerHTML = allCallbacks.map(c => `
    <div class="msg-card ${c.is_done ? '' : 'unread'}" data-id="${c.id}">
      <div class="msg-top">
        <h3 style="font-size: 1.1rem; color: var(--text)">${esc(c.phone)}</h3>
        <span style="font-size: .8rem; color: var(--muted)">${fmtDateTime(c.created_at)}</span>
      </div>
      <div class="msg-actions">
        <a class="tab-btn" style="background: var(--ok); color: #000; border: none; text-decoration: none; display: inline-flex; justify-content: center; align-items: center;" href="${waLink('Hello, you requested a callback from PixelForge.')}" target="_blank" rel="noopener">WhatsApp</a>
      </div>
    </div>
  `).join('');
}

window.markRead = async (id) => {
  const ok = await adminMarkMessageRead(id);
  if (ok) {
    const m = allMessages.find(x => x.id == id);
    if (m) m.is_read = true;
    renderMessages();
    toast('Marked read', 'ok');
  }
};

window.delMsg = async (id) => {
  if (!confirm('Delete this message permanently?')) return;
  const ok = await adminDeleteMessage(id);
  if (ok) {
    allMessages = allMessages.filter(x => x.id != id);
    renderMessages();
    toast('Deleted', 'ok');
  }
};

loadMessages();
