'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const FIRM_LOGOS = {
  'Shark Funded': '/assets/firms/shark-funded.png',
  'Vest Market': '/assets/firms/vest-market.png',
  'Pipstone Capital': '/assets/firms/pipstone-capital.png',
  'Funding Pips': '/assets/firms/funding-pips.png',
  'FTM (Funded Trader Market)': '/assets/firms/ftm.png',
  'Zeno Traders': '/assets/firms/zeno-traders.png',
  'Investabl': '/assets/firms/investabl.png',
};
const isAdminPage = location.pathname === '/admin';
let countdownTimer = null;

function setMsg(id, text, ok) { const el = $(id); el.textContent = text || ''; el.className = 'msg ' + (ok ? 'ok' : 'err'); }


// Structured participation rules (hero + entry form share the same markup).
// Shows the fixed rules, the admin-set registration link (or a reserved
// "coming soon" placeholder while empty), and any extra admin rules text.
function renderParticipationRules(g) {
  document.querySelectorAll('[data-participation-rules]').forEach(block => {
    block.hidden = !g;
    if (!g) return;
    const link = (g.registrationLink || '').trim();
    const btn = block.querySelector('[data-reg-link]');
    const placeholder = block.querySelector('[data-reg-placeholder]');
    if (/^https?:\/\//i.test(link)) { btn.href = link; btn.hidden = false; placeholder.hidden = true; }
    else { btn.hidden = true; btn.removeAttribute('href'); placeholder.hidden = false; }
    const extra = (g.rules || '').trim();
    const extraWrap = block.querySelector('[data-additional-rules]');
    extraWrap.hidden = !extra;
    block.querySelector('[data-additional-rules-text]').textContent = extra;
  });
}

async function loadPublic() {
  const data = await (await fetch('/api/public')).json();
  $('firms').innerHTML = data.firms.map(f => `
    <div class="firm">
      <div class="plate"><img src="${FIRM_LOGOS[f] || ''}" alt="${esc(f)} logo" loading="lazy"></div>
      <h3>${esc(f)}</h3>
      <div class="code-row"><span class="code">VINEETFOREX</span>
      <button type="button" class="copy-btn" data-copy="VINEETFOREX">Copy</button></div>
    </div>`).join('');
  $('firm').innerHTML = '<option value="">Select your prop firm</option>' + data.firms.map(f => `<option>${esc(f)}</option>`).join('');
  document.querySelectorAll('[data-copy]').forEach(btn => btn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(btn.dataset.copy); btn.textContent = 'Copied ✓'; }
    catch { btn.textContent = 'VINEETFOREX'; }
    setTimeout(() => btn.textContent = 'Copy', 2000);
  }));

  const g = data.giveaway;
  if (g) {
    $('gTitle').textContent = g.title;
    $('gPrize').textContent = '🎁 ' + g.prize + ' · ' + g.winnersCount + (g.winnersCount > 1 ? ' winners' : ' winner');
    renderParticipationRules(g);
    $('countdown').hidden = false;
    const end = new Date(g.endsAt).getTime();
    const tick = () => {
      let d = Math.max(0, end - Date.now());
      $('cdD').textContent = Math.floor(d / 86400000);
      $('cdH').textContent = Math.floor(d / 3600000) % 24;
      $('cdM').textContent = Math.floor(d / 60000) % 60;
      $('cdS').textContent = Math.floor(d / 1000) % 60;
    };
    tick(); clearInterval(countdownTimer); countdownTimer = setInterval(tick, 1000);
    if (!g.entriesOpen) { $('submitBtn').disabled = true; setMsg('entryMsg', 'Entries are closed for this giveaway.', false); }
  } else {
    renderParticipationRules(null);
    $('submitBtn').disabled = true;
    setMsg('entryMsg', 'Entries will open when the next giveaway is announced.', false);
  }
  if (data.winners.length) {
    $('winners').innerHTML = data.winners.map(w => `
      <div class="winner"><span>🏆 <b>${esc(w.discordUsername)}</b> · ${esc(w.firm)}</span>
      <span>${esc(w.giveawayTitle)} — ${esc(w.prize)}</span></div>`).join('');
  }
}

$('proof').addEventListener('change', () => {
  const f = $('proof').files[0];
  if (f) { $('proofPreview').src = URL.createObjectURL(f); $('proofPreview').hidden = false; }
});

$('entryForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const file = $('proof').files[0];
  if (!file) return setMsg('entryMsg', 'Please upload your proof screenshot.', false);
  if (file.size > 3 * 1024 * 1024) return setMsg('entryMsg', 'Proof screenshot must be under 3 MB.', false);
  $('submitBtn').disabled = true; setMsg('entryMsg', 'Submitting…', true);
  const proofBase64 = await new Promise((resolve, reject) => {
    const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file);
  });
  try {
    const res = await fetch('/api/entries', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ discordUsername: $('discordUsername').value, firm: $('firm').value, proofBase64 }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Submission failed.');
    setMsg('entryMsg', '✅ ' + data.message, true);
    $('entryForm').reset(); $('proofPreview').hidden = true;
  } catch (err) { setMsg('entryMsg', err.message, false); }
  $('submitBtn').disabled = false;
});

const STATUS_MESSAGES = {
  pending: '⏳ Pending — Your entry is under review.',
  approved: '✅ Approved — Your entry is approved — you are in the winner draw.',
  rejected: '❌ Rejected — Your entry was not approved. Please check the rules and proof, or contact the team on Discord.',
  not_found: 'No entry found for this username in the current giveaway.',
  no_giveaway: 'No giveaway is live right now. Please check back when the next giveaway is announced.',
};
async function checkStatus() {
  const username = $('statusUsername').value.trim();
  const result = $('statusResult');
  if (!username) {
    result.hidden = false; result.className = 'status-result neutral';
    result.textContent = 'Please enter your Discord username.';
    $('statusUsername').focus({ preventScroll: true });
    return;
  }
  const btn = $('statusBtn');
  btn.disabled = true; btn.textContent = 'Checking…';
  result.hidden = false; result.className = 'status-result neutral'; result.textContent = 'Checking…';
  try {
    const res = await fetch('/api/status?username=' + encodeURIComponent(username));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not check your status. Please try again.');
    const status = STATUS_MESSAGES[data.status] ? data.status : 'not_found';
    result.className = 'status-result ' + status;
    result.textContent = STATUS_MESSAGES[status];
  } catch (err) {
    result.className = 'status-result rejected';
    result.textContent = err.message;
  }
  btn.disabled = false; btn.textContent = 'Check Status';
}
// Button is type="button" so a click can never trigger a native form submit
// (page reload / jump to top); Enter in the input submits the form, which we
// intercept here. Both paths run the same in-place check.
$('statusBtn').addEventListener('click', checkStatus);
$('statusForm').addEventListener('submit', (e) => { e.preventDefault(); checkStatus(); });

/* ---------------- Admin ---------------- */
async function adminFetch(url, opts = {}) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
async function loadAdmin() {
  const s = await adminFetch('/api/admin/state');
  $('loginCard').hidden = true; $('panel').hidden = false;
  $('giveawayList').innerHTML = s.giveaways.map(g => `
    <div class="g-row">
      <b>${esc(g.title)}</b> ${g.isActive ? '<span class="badge approved">Active</span>' : ''}
      <div class="note">Prize: ${esc(g.prize)} · Ends: ${new Date(g.endsAt).toLocaleString()} · Winners: ${g.winnersCount} · Entries: ${g.entriesOpenRaw ? 'Open' : 'Closed'}${g.registrationLink ? ' · Registration link set ✓' : ' · No registration link yet'}</div>
      <div class="note">Drawn: ${s.winners.filter(w => w.giveawayId === g.id).map(w => esc(w.discordUsername) + (w.announced ? ' (announced)' : '')).join(', ') || '—'}</div>
      <div class="actions">
        <button type="button" class="small ghost" data-edit="${g.id}">Edit</button>
        <button type="button" class="small" data-draw="${g.id}">🎲 Draw Winners</button>
        <button type="button" class="small" data-announce="${g.id}">📣 Announce Winners</button>
      </div>
    </div>`).join('') || '<p class="note">No giveaway yet. Create the first one above.</p>';
  $('entryList').innerHTML = s.entries.map(e => `
    <div class="entry">
      <b>${esc(e.discordUsername)}</b> · ${esc(e.firm)} <span class="badge ${esc(e.status)}">${esc(e.status)}</span>
      <div class="note">Giveaway #${e.giveawayId} · ${new Date(e.createdAt).toLocaleString()}</div>
      <img src="${e.proofUrl}" alt="Proof screenshot" loading="lazy">
      <div class="entry-actions">
        <button type="button" class="small" data-status="approved" data-id="${e.id}">✓ Approve</button>
        <button type="button" class="small ghost" data-status="rejected" data-id="${e.id}">✗ Reject</button>
        <button type="button" class="small ghost" data-status="pending" data-id="${e.id}">Reset</button>
      </div>
    </div>`).join('') || '<p class="note">No entries yet.</p>';

  document.querySelectorAll('[data-status]').forEach(b => b.addEventListener('click', async () => {
    await adminFetch(`/api/admin/entries/${b.dataset.id}/status`, { method: 'POST', body: JSON.stringify({ status: b.dataset.status }) });
    loadAdmin();
  }));
  document.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
    const g = s.giveaways.find(x => x.id === Number(b.dataset.edit));
    $('gId').value = g.id; $('gTitleIn').value = g.title; $('gPrizeIn').value = g.prize;
    $('gWinnersIn').value = g.winnersCount; $('gRulesIn').value = g.rules; $('gRegLinkIn').value = g.registrationLink || ''; $('gOpenIn').checked = g.entriesOpenRaw;
    const d = new Date(g.endsAt); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    $('gEndsIn').value = d.toISOString().slice(0, 16);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));
  document.querySelectorAll('[data-draw]').forEach(b => b.addEventListener('click', async () => {
    try { const r = await adminFetch(`/api/admin/giveaways/${b.dataset.draw}/draw`, { method: 'POST', body: '{}' });
      alert('Winners drawn (not announced yet): ' + r.winners.join(', ')); loadAdmin();
    } catch (err) { alert(err.message); }
  }));
  document.querySelectorAll('[data-announce]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Announce winners publicly? This also closes entries.')) return;
    try { await adminFetch(`/api/admin/giveaways/${b.dataset.announce}/announce`, { method: 'POST', body: '{}' }); loadAdmin(); }
    catch (err) { alert(err.message); }
  }));
}
$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await adminFetch('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: $('adminPassword').value }) });
    loadAdmin();
  } catch (err) { setMsg('loginMsg', err.message, false); }
});
$('giveawayForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await adminFetch('/api/admin/giveaways', { method: 'POST', body: JSON.stringify({
      id: $('gId').value ? Number($('gId').value) : undefined,
      title: $('gTitleIn').value, prize: $('gPrizeIn').value,
      endsAt: new Date($('gEndsIn').value).toISOString(),
      winnersCount: Number($('gWinnersIn').value), rules: $('gRulesIn').value, registrationLink: $('gRegLinkIn').value.trim(),
      entriesOpen: $('gOpenIn').checked, isActive: true }) });
    setMsg('gMsg', '✅ Giveaway saved.', true); loadAdmin();
  } catch (err) { setMsg('gMsg', err.message, false); }
});
$('newGiveawayBtn').addEventListener('click', () => { $('giveawayForm').reset(); $('gId').value = ''; $('gOpenIn').checked = true; });
$('pwForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await adminFetch('/api/admin/password', { method: 'POST', body: JSON.stringify({ newPassword: $('newPw').value }) });
    setMsg('pwMsg', '✅ Password changed.', true); $('pwForm').reset();
  } catch (err) { setMsg('pwMsg', err.message, false); }
});
$('logoutBtn').addEventListener('click', async () => {
  await adminFetch('/api/admin/logout', { method: 'POST', body: '{}' }).catch(() => {});
  location.reload();
});

if (isAdminPage) {
  $('publicView').hidden = true; $('adminView').hidden = false;
  $('adminLink').hidden = true; $('homeLink').hidden = false;
  loadAdmin().catch(() => { /* not logged in - show login form */ });
} else {
  loadPublic().catch(() => setMsg('entryMsg', 'Could not load giveaway data. Please refresh.', false));
}
