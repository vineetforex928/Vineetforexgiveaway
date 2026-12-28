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
const isLivePage = location.pathname === '/live';
const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let countdownTimer = null;

function setMsg(id, text, ok) { const el = $(id); el.textContent = text || ''; el.className = 'msg ' + (ok ? 'ok' : 'err'); }


// Structured participation rules (hero + entry form share the same markup).
// Shows the fixed rules and the admin-set registration link (or a reserved
// "coming soon" placeholder while empty).
function renderParticipationRules(g) {
  document.querySelectorAll('[data-participation-rules]').forEach(block => {
    block.hidden = !g;
    if (!g) return;
    const link = (g.registrationLink || '').trim();
    const btn = block.querySelector('[data-reg-link]');
    const placeholder = block.querySelector('[data-reg-placeholder]');
    if (/^https?:\/\//i.test(link)) { btn.href = link; btn.hidden = false; placeholder.hidden = true; }
    else { btn.hidden = true; btn.removeAttribute('href'); placeholder.hidden = false; }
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
  const fullName = $('fullName').value.trim();
  const email = $('email').value.trim().toLowerCase();
  if (fullName.length < 2 || fullName.length > 80) return setMsg('entryMsg', 'Please enter your full name.', false);
  if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setMsg('entryMsg', 'Please enter a valid email address.', false);
  const file = $('proof').files[0];
  if (!file) return setMsg('entryMsg', 'Please upload your proof screenshot.', false);
  if (file.size > 3 * 1024 * 1024) return setMsg('entryMsg', 'Proof screenshot must be under 3 MB.', false);
  $('submitBtn').disabled = true; setMsg('entryMsg', 'Submitting…', true);
  const proofBase64 = await new Promise((resolve, reject) => {
    const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file);
  });
  try {
    const res = await fetch('/api/entries', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName, email, discordUsername: $('discordUsername').value, firm: $('firm').value, proofBase64 }) });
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
let adminState = null;
function displayHoursLabel(h) { return h === 0 ? 'Always' : (h === 72 ? '3 days' : h + ' hours'); }
function winnersVisibilityNote(g) {
  const drawn = adminState.winners.some(w => w.giveawayId === g.id && w.announced);
  if (!drawn) return 'Winners will show publicly for ' + displayHoursLabel(g.winnersDisplayHours) + ' after announce.';
  if (g.winnersHidden) return '🙈 Winners are hidden from the public page (admin can still see them).';
  if (g.winnersVisible && g.winnersVisibleUntil) {
    const ms = new Date(g.winnersVisibleUntil).getTime() - Date.now();
    const hrs = Math.floor(ms / 3600000), mins = Math.floor(ms % 3600000 / 60000);
    return `🏆 Winners showing publicly — hides in ${hrs}h ${mins}m (until ${new Date(g.winnersVisibleUntil).toLocaleString()}).`;
  }
  if (g.winnersVisible) return '🏆 Winners showing publicly — Always (no auto-hide).';
  return '🏆 Winners display time finished — hidden from public page, still saved here.';
}
function renderEntrySummary() {
  const c = adminState.entryCounts || { total: 0, approved: 0, pending: 0, rejected: 0 };
  $('entrySummary').innerHTML = `
    <div class="summary-box"><span>${c.total}</span><small>Total Entries</small></div>
    <div class="summary-box ok"><span>${c.approved}</span><small>Approved</small></div>
    <div class="summary-box warn"><span>${c.pending}</span><small>Pending</small></div>
    <div class="summary-box bad"><span>${c.rejected}</span><small>Rejected</small></div>`;
}
function renderEntries() {
  if (!adminState) return;
  const q = $('entrySearch').value.trim().toLowerCase();
  const status = $('entryStatusFilter').value;
  const gid = $('entryGiveawayFilter').value;
  const titleOf = (id) => { const g = adminState.giveaways.find(x => x.id === id); return g ? g.title : ('Giveaway #' + id); };
  const list = adminState.entries.filter(e =>
    (!q || e.discordUsername.toLowerCase().includes(q) || (e.fullName || '').toLowerCase().includes(q) || (e.email || '').toLowerCase().includes(q)) &&
    (!status || e.status === status) &&
    (!gid || e.giveawayId === Number(gid)));
  $('entryList').innerHTML = (list.length ? `<p class="note">Showing ${list.length} of ${adminState.entries.length} entries, numbered in entry order.</p>` : '') +
    (list.map(e => `
    <div class="entry">
      <div class="entry-head">
        <span class="entry-number">#${e.number}</span>
        <b>${esc(e.discordUsername)}</b> · ${esc(e.firm)} <span class="badge ${esc(e.status)}">${esc(e.status)}</span>
      </div>
      <div class="entry-details">
        <div><span>Full Name:</span> ${e.fullName ? esc(e.fullName) : '<i>Not provided (old entry)</i>'}</div>
        <div><span>Discord ID:</span> ${esc(e.discordUsername)}</div>
        <div><span>Email ID:</span> ${e.email ? `<a href="mailto:${esc(e.email)}">${esc(e.email)}</a>` : '<i>Not provided (old entry)</i>'}</div>
        <div><span>Prop Firm:</span> ${esc(e.firm)}</div>
        <div><span>Giveaway:</span> ${esc(titleOf(e.giveawayId))} · ${new Date(e.createdAt).toLocaleString()}</div>
        <div><span>Proof Screenshot:</span> <a href="${e.proofUrl}" target="_blank" rel="noopener">View full size ↗</a></div>
      </div>
      <a href="${e.proofUrl}" target="_blank" rel="noopener"><img src="${e.proofUrl}" alt="Proof screenshot" loading="lazy"></a>
      <div class="entry-actions">
        <button type="button" class="small" data-status="approved" data-id="${e.id}">✓ Approve</button>
        <button type="button" class="small ghost" data-status="rejected" data-id="${e.id}">✗ Reject</button>
        <button type="button" class="small ghost" data-status="pending" data-id="${e.id}">Reset</button>
        <button type="button" class="small ghost danger" data-delete-entry="${e.id}" data-name="${esc(e.discordUsername)}">🗑 Delete Entry</button>
      </div>
    </div>`).join('') || '<p class="note">No entries match.</p>');
  document.querySelectorAll('[data-status]').forEach(b => b.addEventListener('click', async () => {
    await adminFetch(`/api/admin/entries/${b.dataset.id}/status`, { method: 'POST', body: JSON.stringify({ status: b.dataset.status }) });
    loadAdmin();
  }));
  document.querySelectorAll('[data-delete-entry]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm(`Delete the entry of "${b.dataset.name}" permanently, including the proof screenshot?\n\nThis cannot be undone.`)) return;
    try { const r = await adminFetch(`/api/admin/entries/${b.dataset.deleteEntry}/delete`, { method: 'POST', body: '{}' });
      alert('✅ ' + r.message); loadAdmin();
    } catch (err) { alert(err.message); }
  }));
}
async function loadAdmin() {
  const s = await adminFetch('/api/admin/state');
  adminState = s;
  $('loginCard').hidden = true; $('panel').hidden = false;
  $('giveawayList').innerHTML = s.giveaways.map(g => `
    <div class="g-row">
      <b>${esc(g.title)}</b> ${g.isActive ? '<span class="badge approved">Active</span>' : ''}
      <div class="note">Prize: ${esc(g.prize)} · Ends: ${new Date(g.endsAt).toLocaleString()} · Winners: ${g.winnersCount} · Entries: ${g.entriesOpenRaw ? 'Open' : 'Closed'}${g.registrationLink ? ' · Registration link set ✓' : ' · No registration link yet'}</div>
      <div class="note">Entries — Total: <b>${g.entryCounts.total}</b> · Approved: <b>${g.entryCounts.approved}</b> · Pending: <b>${g.entryCounts.pending}</b> · Rejected: <b>${g.entryCounts.rejected}</b></div>
      <div class="note">Drawn: ${s.winners.filter(w => w.giveawayId === g.id).map(w => esc(w.discordUsername) + (w.announced ? ' (announced)' : '')).join(', ') || '—'}</div>
      <div class="note">${esc(winnersVisibilityNote(g))}</div>
      <div class="actions">
        <button type="button" class="small ghost" data-edit="${g.id}">Edit</button>
        <a class="live-link-btn" href="/live?g=${g.id}" target="_blank" rel="noopener">🎥 Live Draw</a>
        <label class="draw-count-label">Winners
          <input type="number" class="draw-count-input" data-draw-count="${g.id}" min="1" max="${Math.max(1, g.entryCounts.approved)}" step="1" value="${Math.min(g.winnersCount, Math.max(1, g.entryCounts.approved))}" title="Number of winners to draw (max = approved entries)">
        </label>
        <button type="button" class="small ghost" data-draw="${g.id}">🎲 Draw Winners</button>
        <button type="button" class="small ghost" data-announce="${g.id}">📣 Announce Winners</button>
        ${g.winnersHidden
          ? `<button type="button" class="small ghost" data-show-winners="${g.id}">👁 Show Winners Again</button>`
          : `<button type="button" class="small ghost" data-hide-winners="${g.id}">🙈 Hide Winners Now</button>`}
        <button type="button" class="small ghost danger" data-reset-winners="${g.id}">🔄 Reset Winners / Refresh (Emergency)</button>
        <button type="button" class="small ghost danger" data-clear-entries="${g.id}" data-title="${esc(g.title)}" data-count="${g.entryCounts.total}">🗑 Clear Entries (Next Giveaway Refresh)</button>
      </div>
    </div>`).join('') || '<p class="note">No giveaway yet. Create the first one above.</p>';
  const gf = $('entryGiveawayFilter');
  const keep = gf.value;
  gf.innerHTML = '<option value="">All giveaways</option>' + s.giveaways.map(g => `<option value="${g.id}">${esc(g.title)}</option>`).join('');
  gf.value = keep;
  renderEntrySummary();
  renderEntries();

  document.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
    const g = s.giveaways.find(x => x.id === Number(b.dataset.edit));
    $('gId').value = g.id; $('gTitleIn').value = g.title; $('gPrizeIn').value = g.prize;
    $('gWinnersIn').value = g.winnersCount; $('gDisplayHoursIn').value = String(g.winnersDisplayHours ?? 12); $('gRulesIn').value = g.rules; $('gRegLinkIn').value = g.registrationLink || ''; $('gOpenIn').checked = g.entriesOpenRaw;
    const d = new Date(g.endsAt); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    $('gEndsIn').value = d.toISOString().slice(0, 16);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));
  document.querySelectorAll('[data-draw]').forEach(b => b.addEventListener('click', async () => {
    const countInput = document.querySelector(`[data-draw-count="${b.dataset.draw}"]`);
    const winnersCount = countInput ? Number(countInput.value) : undefined;
    if (!Number.isInteger(winnersCount) || winnersCount < 1) { alert('Number of winners must be a whole number of at least 1.'); return; }
    try { const r = await adminFetch(`/api/admin/giveaways/${b.dataset.draw}/draw`, { method: 'POST', body: JSON.stringify({ winnersCount }) });
      alert(r.winners.length + ' winner(s) drawn (not announced yet): ' + r.winners.join(', ')); loadAdmin();
    } catch (err) {
      if (/already drawn/i.test(err.message) && confirm(err.message + '\n\nRe-draw winners? The previous drawn winners will be replaced.')) {
        try { const r = await adminFetch(`/api/admin/giveaways/${b.dataset.draw}/draw`, { method: 'POST', body: JSON.stringify({ confirmRedraw: true, winnersCount }) });
          alert(r.winners.length + ' winner(s) re-drawn (not announced yet): ' + r.winners.join(', ')); loadAdmin();
        } catch (e2) { alert(e2.message); }
      } else alert(err.message);
    }
  }));
  document.querySelectorAll('[data-announce]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Announce winners publicly? This also closes entries.')) return;
    try { await adminFetch(`/api/admin/giveaways/${b.dataset.announce}/announce`, { method: 'POST', body: '{}' }); loadAdmin(); }
    catch (err) { alert(err.message); }
  }));
  document.querySelectorAll('[data-hide-winners]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Hide winners from the public page now? Winners stay saved in admin.')) return;
    try { await adminFetch(`/api/admin/giveaways/${b.dataset.hideWinners}/hide-winners`, { method: 'POST', body: '{}' }); loadAdmin(); }
    catch (err) { alert(err.message); }
  }));
  document.querySelectorAll('[data-show-winners]').forEach(b => b.addEventListener('click', async () => {
    try { await adminFetch(`/api/admin/giveaways/${b.dataset.showWinners}/show-winners`, { method: 'POST', body: '{}' }); loadAdmin(); }
    catch (err) { alert(err.message); }
  }));
  document.querySelectorAll('[data-reset-winners]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('EMERGENCY RESET: clear drawn/announced winners and reopen entries so the draw can be done again?\n\nEntries will NOT be deleted.')) return;
    try { const r = await adminFetch(`/api/admin/giveaways/${b.dataset.resetWinners}/reset-winners`, { method: 'POST', body: '{}' });
      alert('✅ ' + r.message); loadAdmin();
    } catch (err) { alert(err.message); }
  }));
}
async function clearEntriesFor(gid, title, count) {
  if (!confirm(`⚠️ CLEAR ALL ${count} ENTRIES of "${title}"?\n\nThis permanently deletes every entry and proof screenshot of this giveaway, resets winners/draw, and reopens entries for the next giveaway.\n\nThis cannot be undone.`)) return;
  try { const r = await adminFetch(`/api/admin/giveaways/${gid}/clear-entries`, { method: 'POST', body: '{}' });
    alert('✅ ' + r.message); loadAdmin();
  } catch (err) { alert(err.message); }
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-clear-entries]');
  if (b) clearEntriesFor(b.dataset.clearEntries, b.dataset.title, b.dataset.count);
});
$('clearEntriesBtn').addEventListener('click', () => {
  if (!adminState) return;
  const gid = $('entryGiveawayFilter').value;
  const g = gid ? adminState.giveaways.find(x => x.id === Number(gid)) : adminState.giveaways.find(x => x.isActive);
  if (!g) { alert('No giveaway selected. Choose a giveaway in the filter first.'); return; }
  clearEntriesFor(g.id, g.title, g.entryCounts.total);
});
['entrySearch', 'entryStatusFilter', 'entryGiveawayFilter'].forEach(id => {
  $(id).addEventListener('input', renderEntries);
  $(id).addEventListener('change', renderEntries);
});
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
      winnersCount: Number($('gWinnersIn').value), winnersDisplayHours: Number($('gDisplayHoursIn').value), rules: $('gRulesIn').value, registrationLink: $('gRegLinkIn').value.trim(),
      entriesOpen: $('gOpenIn').checked, isActive: true }) });
    setMsg('gMsg', '✅ Giveaway saved.', true); loadAdmin();
  } catch (err) { setMsg('gMsg', err.message, false); }
});
$('newGiveawayBtn').addEventListener('click', () => { $('giveawayForm').reset(); $('gId').value = ''; $('gOpenIn').checked = true; $('gDisplayHoursIn').value = '12'; });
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


/* ---------------- Live Draw (livestream presentation, admin-only) ---------------- */
let liveData = null, liveGid = null, liveDrawing = false;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function fireConfetti() {
  if (reducedMotion) return;
  const canvas = $('confettiCanvas'), ctx = canvas.getContext('2d');
  canvas.width = innerWidth; canvas.height = innerHeight;
  const colors = ['#22d3ee', '#67e8f9', '#fbbf24', '#4ade80', '#f472b6', '#eaf2ff'];
  const parts = Array.from({ length: 180 }, () => ({
    x: Math.random() * canvas.width, y: -20 - Math.random() * canvas.height * 0.4,
    w: 6 + Math.random() * 8, h: 8 + Math.random() * 10,
    vy: 2.5 + Math.random() * 3.5, vx: -1.5 + Math.random() * 3,
    rot: Math.random() * Math.PI, vr: -0.1 + Math.random() * 0.2,
    color: colors[Math.floor(Math.random() * colors.length)],
  }));
  const start = performance.now();
  (function frame(now) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    parts.forEach(p => {
      p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
    });
    if (now - start < 3200) requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  })(start);
}

function renderLiveWinners(winners, announced) {
  $('liveWinners').hidden = !winners.length;
  $('liveWinnerList').innerHTML = winners.map((w, i) => `
    <div class="live-winner-card">
      <span class="live-winner-rank">🏆 Winner ${i + 1}</span>
      <span class="live-winner-name">${esc(w.discordUsername)}</span>
      <span class="live-winner-firm">${esc(w.firm || '')}</span>
    </div>`).join('');
  $('liveAnnounced').hidden = !announced;
  $('liveAnnounceBtn').hidden = !(winners.length && !announced);
  $('liveResetBtn').hidden = !winners.length;
}

function liveApprovedCount() { return liveData ? liveData.participants.length : 0; }
function clampLiveWinnerCount() {
  const input = $('liveWinnerCount');
  const max = Math.max(1, liveApprovedCount());
  let v = Math.floor(Number(input.value));
  if (!Number.isFinite(v) || v < 1) v = 1;
  if (v > max) v = max;
  input.value = v;
  return v;
}
function updateLiveWinnerCountHint() {
  const approved = liveApprovedCount();
  $('liveWinnerCountHint').textContent = approved
    ? `Choose 1 to ${approved} — ${approved} approved participant${approved === 1 ? '' : 's'} in the draw.`
    : 'No approved participants yet — approve entries first.';
}
function setLiveWinnerCountEnabled(enabled) {
  ['liveWinnerCount', 'liveWinnerMinus', 'liveWinnerPlus'].forEach(id => { $(id).disabled = !enabled; });
}
$('liveWinnerMinus').addEventListener('click', () => { $('liveWinnerCount').value = Number($('liveWinnerCount').value || 1) - 1; clampLiveWinnerCount(); });
$('liveWinnerPlus').addEventListener('click', () => { $('liveWinnerCount').value = Number($('liveWinnerCount').value || 1) + 1; clampLiveWinnerCount(); });
$('liveWinnerCount').addEventListener('change', clampLiveWinnerCount);
$('liveWinnerCount').addEventListener('blur', clampLiveWinnerCount);

async function loadLive() {
  const params = new URLSearchParams(location.search);
  try {
    if (params.get('g')) liveGid = Number(params.get('g'));
    else {
      const s = await adminFetch('/api/admin/state');
      const active = s.giveaways.find(g => g.isActive) || s.giveaways[0];
      if (!active) throw new Error('No giveaway yet. Create one in the admin panel first.');
      liveGid = active.id;
    }
    liveData = await adminFetch(`/api/admin/giveaways/${liveGid}/live`);
  } catch (err) {
    $('liveTitle').textContent = 'Admin login required';
    $('livePrize').innerHTML = 'Please <a class="cyan" href="/admin">log in as admin</a> first, then open Live Draw again.';
    $('liveDrawBtn').disabled = true;
    setLiveWinnerCountEnabled(false);
    setMsg('liveMsg', err.message, false);
    return;
  }
  const g = liveData.giveaway, c = liveData.entryCounts;
  $('liveTitle').textContent = g.title;
  $('livePrize').textContent = '🎁 ' + g.prize + ' · ' + g.winnersCount + (g.winnersCount > 1 ? ' winners' : ' winner');
  $('liveCount').innerHTML = `<b>${c.approved}</b> approved participants in the draw <span class="live-count-sub">(Total entries: ${c.total} · Pending: ${c.pending} · Rejected: ${c.rejected})</span>`;
  $('liveParticipantsHeading').textContent = `Approved Participants (${liveData.participants.length})`;
  $('liveParticipants').innerHTML = liveData.participants.length
    ? liveData.participants.map(p => `<div class="live-participant"><span class="live-p-num">#${p.number}</span><span class="live-p-name">${esc(p.discordUsername)}</span><span class="live-p-firm">${esc(p.firm)}</span></div>`).join('')
    : '<p class="note">No approved participants yet. Approve entries in the admin panel first.</p>';
  renderLiveWinners(liveData.winners, liveData.announced);
  // Winner-count selector: default = configured count, max = approved.
  const approvedCount = liveData.participants.length;
  const countInput = $('liveWinnerCount');
  countInput.max = Math.max(1, approvedCount);
  countInput.value = Math.min(Math.max(1, g.winnersCount), Math.max(1, approvedCount));
  updateLiveWinnerCountHint();
  setLiveWinnerCountEnabled(!liveData.announced && approvedCount > 0);
  const btn = $('liveDrawBtn');
  if (liveData.announced) { btn.disabled = true; btn.textContent = '✅ Winners Announced'; }
  else if (liveData.winners.length) { btn.disabled = false; btn.textContent = '🎲 Re-draw Winners'; }
  else { btn.disabled = !liveData.participants.length; btn.textContent = '🎲 Draw Winners'; }
}

async function announceLive() {
  await adminFetch(`/api/admin/giveaways/${liveGid}/announce`, { method: 'POST', body: '{}' });
  $('liveAnnounced').hidden = false;
  $('liveAnnounceBtn').hidden = true;
  $('liveResetBtn').hidden = false;
  $('liveDrawBtn').disabled = true;
  $('liveDrawBtn').textContent = '✅ Winners Announced';
  setLiveWinnerCountEnabled(false);
}

$('liveDrawBtn').addEventListener('click', async () => {
  if (liveDrawing || !liveData) return;
  const alreadyDrawn = liveData.winners.length > 0 && !liveData.announced;
  const winnersCount = clampLiveWinnerCount();
  if (alreadyDrawn && !confirm('Winners are already drawn. Re-draw live? The previous drawn winners will be replaced.')) return;
  liveDrawing = true;
  const btn = $('liveDrawBtn');
  btn.disabled = true; btn.textContent = '🎲 Drawing…';
  setLiveWinnerCountEnabled(false);
  setMsg('liveMsg', '', true);
  $('liveWinners').hidden = true;
  try {
    // Server-side crypto-secure draw from approved entries only.
    const r = await adminFetch(`/api/admin/giveaways/${liveGid}/draw`, {
      method: 'POST', body: JSON.stringify({ confirmRedraw: alreadyDrawn, winnersCount }) });
    if (r.winnersCount) {
      liveData.giveaway.winnersCount = r.winnersCount;
      $('livePrize').textContent = '🎁 ' + liveData.giveaway.prize + ' · ' + r.winnersCount + (r.winnersCount > 1 ? ' winners' : ' winner');
    }
    const winners = r.winnerDetails && r.winnerDetails.length ? r.winnerDetails : r.winners.map(n => ({ discordUsername: n, firm: '' }));
    // Roulette animation cycling participant names (visual only — the
    // winners above already came from the secure server draw).
    if (!reducedMotion && liveData.participants.length > 1) {
      $('liveRoulette').hidden = false;
      const names = liveData.participants.map(p => p.discordUsername);
      let delay = 55;
      const until = Date.now() + 3400;
      while (Date.now() < until) {
        $('liveRouletteName').textContent = names[Math.floor(Math.random() * names.length)];
        await sleep(delay);
        if (until - Date.now() < 1200) delay = Math.min(260, delay * 1.22);
      }
      $('liveRoulette').hidden = true;
    }
    // Reveal winners one by one with celebration.
    $('liveWinners').hidden = false;
    $('liveWinnerList').innerHTML = '';
    for (let i = 0; i < winners.length; i++) {
      const w = winners[i];
      const card = document.createElement('div');
      card.className = 'live-winner-card reveal';
      card.innerHTML = `<span class="live-winner-rank">🏆 Winner ${i + 1}</span><span class="live-winner-name">${esc(w.discordUsername)}</span><span class="live-winner-firm">${esc(w.firm || '')}</span>`;
      $('liveWinnerList').appendChild(card);
      fireConfetti();
      if (!reducedMotion) await sleep(1100);
    }
    liveData.winners = winners;
    // One-click experience: announce publicly right after the live reveal.
    try {
      await announceLive();
      liveData.announced = true;
    } catch (err) {
      $('liveAnnounceBtn').hidden = false;
      btn.disabled = false; btn.textContent = '🎲 Re-draw Winners';
      setLiveWinnerCountEnabled(true);
      setMsg('liveMsg', 'Winners drawn! Announce failed (' + err.message + ') — press Announce Winners.', false);
    }
  } catch (err) {
    setMsg('liveMsg', err.message, false);
    btn.disabled = false;
    btn.textContent = alreadyDrawn ? '🎲 Re-draw Winners' : '🎲 Draw Winners';
    setLiveWinnerCountEnabled(true);
  }
  liveDrawing = false;
});
$('liveResetBtn').addEventListener('click', async () => {
  if (!confirm('EMERGENCY RESET: clear drawn/announced winners and reopen entries so the draw can be done again?\n\nEntries will NOT be deleted.')) return;
  try {
    await adminFetch(`/api/admin/giveaways/${liveGid}/reset-winners`, { method: 'POST', body: '{}' });
    setMsg('liveMsg', '✅ Winners reset. Entries are open again — draw can be done again.', true);
    loadLive();
  } catch (err) { setMsg('liveMsg', err.message, false); }
});
$('liveAnnounceBtn').addEventListener('click', async () => {
  try { await announceLive(); liveData.announced = true; }
  catch (err) { setMsg('liveMsg', err.message, false); }
});
$('liveFullscreenBtn').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen().catch(() => setMsg('liveMsg', 'Fullscreen is not available in this browser.', false));
});

if (isLivePage) {
  $('publicView').hidden = true; $('adminView').hidden = true; $('liveView').hidden = false;
  document.body.classList.add('live-mode');
  $('adminLink').hidden = true; $('homeLink').hidden = false;
  loadLive();
} else if (isAdminPage) {
  $('publicView').hidden = true; $('adminView').hidden = false;
  $('adminLink').hidden = true; $('homeLink').hidden = false;
  loadAdmin().catch(() => { /* not logged in - show login form */ });
} else {
  loadPublic().catch(() => setMsg('entryMsg', 'Could not load giveaway data. Please refresh.', false));
}
