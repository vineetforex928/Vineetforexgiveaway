'use strict';
/* End-to-end API test: starts server on a temp SQLite DB, exercises the full flow. */
const { spawn } = require('node:child_process');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const PORT = 3457, BASE = `http://127.0.0.1:${PORT}`;
const tmpDb = path.join(os.tmpdir(), `vf-test-${Date.now()}.sqlite`);
let cookie = '', pass = 0, fail = 0;
const check = (name, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name} ${extra}`); cond ? pass++ : fail++; };
async function call(method, p, body, useCookie = false) {
  const res = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(useCookie && cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get('set-cookie'); if (set && set.includes('vf_admin=')) cookie = set.split(';')[0];
  let data = null; try { data = await res.clone().json(); } catch {}
  return { status: res.status, data, text: data ? '' : await res.text().catch(() => '') };
}
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';

(async () => {
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), SQLITE_PATH: tmpDb, ADMIN_PASSWORD: 'test-admin-pass-123', DATABASE_URL: '' } });
  srv.stdout.on('data', d => process.stdout.write('[server] ' + d));
  srv.stderr.on('data', d => process.stderr.write('[server-err] ' + d));
  try {
    for (let i = 0; i < 50; i++) { try { const r = await fetch(BASE + '/health'); if (r.ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }

    let r = await fetch(BASE + '/'); const home = await r.text();
    check('Homepage renders', r.status === 200 && home.includes('VINEET') && home.includes('Partner Prop Firms') && home.includes('Check Your Entry Status'));
    check('Structured participation rules on homepage', home.includes('Follow the Rules to Participate in the Giveaway') && home.includes('@vineet_forex') && home.includes('Subscribe to the YouTube channel') && home.includes('Register on the link below for'));
    check('Registration link placeholder reserved on homepage', (home.match(/Registration link coming soon/g) || []).length >= 2 && home.includes('data-reg-link'));
    check('Admin form has registration link field', home.includes('id="gRegLinkIn"'));
    check('Instagram + YouTube brand logos in rules (no emoji icons)', home.includes('aria-label="Instagram"') && home.includes('aria-label="YouTube"') && !home.includes('📸') && !home.includes('▶️'));
    check('YouTube channel name highlighted', home.includes('class="channel-name">Vineet Tomar FX</strong>'));
    check('Additional Rules section removed from public page', !home.includes('Additional Rules') && !home.includes('data-additional-rules'));
    check('VIP Telegram fraud disclaimer present', home.includes('Disclaimer') && home.includes('I do not run any VIP Telegram group') && home.includes('fraud'));
    check('Official Instagram pages linked', home.includes('Official Instagram page only') && ['vineet_forex','vineet_forex_live','vestmarkets.vineet_forex','sharkfunded.vineet_forex','propfirm.vineet_forex'].every(h => home.includes('https://www.instagram.com/' + h + '/')));
    check('Asset version bumped to v=11', home.includes('/app.js?v=11') && home.includes('/styles.css?v=11'));
    check('Clear entries button markup present', home.includes('id="clearEntriesBtn"') && home.includes('Clear Entries (Next Giveaway Refresh)'));
    check('Entry form has Full Name + Email ID fields', home.includes('Your Full Name') && home.includes('id="fullName"') && home.includes('Email ID') && home.includes('id="email"') && home.includes('type="email"'));
    check('Winners display duration option present (12h default)', home.includes('id="gDisplayHoursIn"') && home.includes('Show Winners on Public Page For') && home.includes('<option value="12" selected>12 hours</option>') && home.includes('<option value="0">Always</option>'));
    check('Emergency reset markup present (live)', home.includes('id="liveResetBtn"') && home.includes('Reset Winners (Emergency)'));
    check('Live winner-count selector markup present', home.includes('id="liveWinnerCount"') && home.includes('Number of Winners') && home.includes('id="liveWinnerMinus"') && home.includes('id="liveWinnerPlus"') && home.includes('id="liveWinnerCountHint"'));
    check('Entries summary + filters + live draw markup present', home.includes('id="entrySummary"') && home.includes('id="entrySearch"') && home.includes('id="entryStatusFilter"') && home.includes('id="liveView"') && home.includes('id="liveDrawBtn"') && home.includes('LIVE WINNER DRAW'));
    r = await fetch(BASE + '/live'); check('Live draw page renders', r.status === 200 && (await r.text()).includes('liveDrawBtn'));
    r = await fetch(BASE + '/admin'); check('Admin page renders', r.status === 200 && (await r.text()).includes('Admin Login'));
    r = await fetch(BASE + '/assets/logo.png'); check('Logo asset served', r.status === 200 && r.headers.get('content-type') === 'image/png');
    r = await fetch(BASE + '/assets/firms/shark-funded.png'); check('Firm logo served', r.status === 200);
    // Regression: stale cached app.js + fresh HTML left Check Status without a
    // handler, so the form submitted natively and the page jumped to the top.
    check('Status button cannot native-submit', home.includes('type="button" id="statusBtn"'));
    r = await fetch(BASE + '/app.js'); const appJs = await r.clone().text();
    check('Labelled entry details in admin (name/Discord/email/proof)', ['Full Name:', 'Discord ID:', 'Email ID:', 'Prop Firm:', 'Proof Screenshot:', 'Not provided (old entry)', 'Delete Entry', 'data-clear-entries'].every(t => appJs.includes(t)));
    check('app.js served no-cache', r.status === 200 && (r.headers.get('cache-control') || '').includes('no-cache'));
    r = await fetch(BASE + '/styles.css');
    check('styles.css served no-cache', r.status === 200 && (r.headers.get('cache-control') || '').includes('no-cache'));

    let a = await call('GET', '/api/public');
    check('Public API: no giveaway initially, 7 firms', a.data.giveaway === null && a.data.firms.length === 7);
    check('Public API leaks no entry data', !JSON.stringify(a.data).includes('proof'));

    a = await call('POST', '/api/entries', { fullName: 'Early Bird', email: 'early@example.com', discordUsername: 'early_bird', firm: 'Shark Funded', proofBase64: PNG_1PX });
    check('Entry blocked when no giveaway', a.status === 400);

    a = await call('GET', '/api/status?username=early_bird');
    check('Status check: no giveaway state', a.status === 200 && a.data.status === 'no_giveaway');
    a = await call('GET', '/api/status?username=' + encodeURIComponent('x'.repeat(200)));
    check('Status check: overlong username rejected', a.status === 400);

    a = await call('POST', '/api/admin/login', { password: 'wrong-password' });
    check('Wrong admin password rejected', a.status === 401);
    a = await call('GET', '/api/admin/state');
    check('Admin state blocked without login', a.status === 401);
    a = await call('GET', '/api/admin/giveaways/1/live');
    check('Live draw data blocked without admin login', a.status === 401);
    a = await call('POST', '/api/admin/login', { password: 'test-admin-pass-123' });
    check('Admin login works', a.status === 200 && cookie.includes('vf_admin='));

    a = await call('POST', '/api/admin/giveaways', { title: 'Test Giveaway', prize: '1 x $5K Account',
      endsAt: new Date(Date.now() + 86400000).toISOString(), winnersCount: 1, rules: 'Use code VINEETFOREX.', entriesOpen: true }, true);
    check('Giveaway created', a.status === 201 && a.data.id > 0);
    const gid = a.data.id;

    a = await call('GET', '/api/public');
    check('Public sees active giveaway + countdown date', a.data.giveaway && a.data.giveaway.title === 'Test Giveaway' && !!a.data.giveaway.endsAt);

    check('Registration link empty by default (placeholder state)', a.data.giveaway.registrationLink === '');
    a = await call('POST', '/api/admin/giveaways', { id: gid, title: 'Test Giveaway', prize: '1 x $5K Account',
      endsAt: new Date(Date.now() + 86400000).toISOString(), winnersCount: 1, rules: 'Use code VINEETFOREX.',
      registrationLink: 'javascript:alert(1)', entriesOpen: true }, true);
    check('Invalid registration link rejected', a.status === 400);
    a = await call('POST', '/api/admin/giveaways', { id: gid, title: 'Test Giveaway', prize: '1 x $5K Account',
      endsAt: new Date(Date.now() + 86400000).toISOString(), winnersCount: 1, rules: 'Use code VINEETFOREX.',
      registrationLink: 'https://fundingpips.example.com/register?code=VINEETFOREX', entriesOpen: true }, true);
    check('Registration link saved via admin update', a.status === 200);
    a = await call('GET', '/api/public');
    check('Public API shows registration link', a.data.giveaway.registrationLink === 'https://fundingpips.example.com/register?code=VINEETFOREX');
    a = await call('GET', '/api/admin/state', null, true);
    check('Admin state shows registration link for editing', a.data.giveaways[0].registrationLink === 'https://fundingpips.example.com/register?code=VINEETFOREX');

    a = await call('POST', '/api/entries', { email: 'noname@example.com', discordUsername: 'No_Name', firm: 'Shark Funded', proofBase64: PNG_1PX });
    check('Entry without full name rejected', a.status === 400 && /full name/i.test(a.data.error));
    a = await call('POST', '/api/entries', { fullName: 'No Email', discordUsername: 'No_Email', firm: 'Shark Funded', proofBase64: PNG_1PX });
    check('Entry without email rejected', a.status === 400 && /email/i.test(a.data.error));
    a = await call('POST', '/api/entries', { fullName: 'Bad Email', email: 'not-an-email', discordUsername: 'Bad_Email', firm: 'Shark Funded', proofBase64: PNG_1PX });
    check('Entry with invalid email rejected', a.status === 400 && /email/i.test(a.data.error));
    a = await call('POST', '/api/entries', { fullName: 'X', email: 'short@example.com', discordUsername: 'Short_Name', firm: 'Shark Funded', proofBase64: PNG_1PX });
    check('Entry with too-short full name rejected', a.status === 400);
    a = await call('POST', '/api/entries', { fullName: '  Rahul Sharma  ', email: '  Rahul.Sharma@Example.COM  ', discordUsername: 'Trader_Rahul', firm: 'Shark Funded', proofBase64: PNG_1PX });
    check('Entry submit works', a.status === 201);
    a = await call('POST', '/api/entries', { fullName: 'Rahul Duplicate', email: 'duplicate@example.com', discordUsername: 'trader_rahul', firm: 'Vest Market', proofBase64: PNG_1PX });
    check('Duplicate username blocked (case-insensitive)', a.status === 409);
    a = await call('POST', '/api/entries', { fullName: 'No Proof', email: 'noproof@example.com', discordUsername: 'no_proof_user', firm: 'Shark Funded' });
    check('Entry without proof blocked', a.status === 400);
    a = await call('POST', '/api/entries', { fullName: 'Fake Proof', email: 'fake@example.com', discordUsername: 'fake_proof', firm: 'Shark Funded', proofBase64: Buffer.from('not an image').toString('base64') });
    check('Non-image proof blocked', a.status === 400);
    a = await call('POST', '/api/entries', { fullName: 'Second User', email: 'second@example.com', discordUsername: 'Second_User', firm: 'FTM (Funded Trader Market)', proofBase64: PNG_1PX });
    check('Second entry works', a.status === 201);

    a = await call('GET', '/api/public');
    check('Entries still not public (no name/email leak)', !/Trader_Rahul|Rahul Sharma|rahul\.sharma@example\.com|fullName|email/i.test(JSON.stringify(a.data)));

    a = await call('GET', '/api/status?username=Trader_Rahul');
    check('Status check: pending after submit', a.status === 200 && a.data.status === 'pending');
    check('Status response leaks no entry data (incl. name/email)', Object.keys(a.data).length === 1 && !/proof|firm|Shark|Trader|Rahul Sharma|rahul\.sharma|fullName|email/i.test(JSON.stringify(a.data)));
    a = await call('GET', '/api/status?username=' + encodeURIComponent('  tRaDeR_rAhUl  '));
    check('Status check: case-insensitive + trimmed match', a.status === 200 && a.data.status === 'pending');
    a = await call('GET', '/api/status?username=nobody_here');
    check('Status check: not found', a.status === 200 && a.data.status === 'not_found');

    a = await call('GET', '/api/admin/state', null, true);
    check('Admin sees 2 entries', a.data.entries.length === 2);
    const rahulEntry = a.data.entries.find(e => e.discordUsername === 'Trader_Rahul');
    check('Admin entry shows full name + email (trimmed, email lowercased)', rahulEntry.fullName === 'Rahul Sharma' && rahulEntry.email === 'rahul.sharma@example.com');
    const [e1, e2] = a.data.entries;
    const proofRes = await fetch(BASE + e1.proofUrl, { headers: { Cookie: cookie } });
    check('Admin can view proof image', proofRes.status === 200 && proofRes.headers.get('content-type') === 'image/png');
    const proofNoAuth = await fetch(BASE + e1.proofUrl);
    check('Proof blocked without admin login', proofNoAuth.status === 401);

    // Approve only Trader_Rahul, reject the other -> draw must pick approved only
    const rahul = a.data.entries.find(e => e.discordUsername === 'Trader_Rahul');
    const second = a.data.entries.find(e => e.discordUsername === 'Second_User');
    await call('POST', `/api/admin/entries/${rahul.id}/status`, { status: 'approved' }, true);
    await call('POST', `/api/admin/entries/${second.id}/status`, { status: 'rejected' }, true);
    a = await call('GET', '/api/status?username=trader_rahul');
    check('Status check: approved after admin approve', a.status === 200 && a.data.status === 'approved');
    a = await call('GET', '/api/status?username=SECOND_USER');
    check('Status check: rejected after admin reject', a.status === 200 && a.data.status === 'rejected' && Object.keys(a.data).length === 1);
    a = await call('GET', '/api/admin/state', null, true);
    const nRahul = a.data.entries.find(e => e.discordUsername === 'Trader_Rahul');
    const nSecond = a.data.entries.find(e => e.discordUsername === 'Second_User');
    check('Admin entries numbered in entry order', nRahul.number === 1 && nSecond.number === 2);
    check('Admin entry counts summary', a.data.entryCounts.total === 2 && a.data.entryCounts.approved === 1 && a.data.entryCounts.rejected === 1 && a.data.entryCounts.pending === 0);
    check('Per-giveaway entry counts', a.data.giveaways[0].entryCounts.total === 2 && a.data.giveaways[0].entryCounts.approved === 1);
    a = await call('GET', `/api/admin/giveaways/${gid}/live`, null, true);
    check('Live draw: only approved participants, numbered', a.status === 200 && a.data.participants.length === 1 && a.data.participants[0].discordUsername === 'Trader_Rahul' && a.data.participants[0].number === 1 && a.data.entryCounts.total === 2 && a.data.winners.length === 0);
    check('Live draw leaks no name/email (Discord only)', !/Rahul Sharma|rahul\.sharma|fullName|email/i.test(JSON.stringify(a.data)));
    a = await call('POST', `/api/admin/giveaways/${gid}/draw`, {}, true);
    check('Draw picks only approved entry', a.status === 200 && a.data.winners.length === 1 && a.data.winners[0] === 'Trader_Rahul');
    a = await call('POST', `/api/admin/giveaways/${gid}/draw`, {}, true);
    check('Double-draw guard blocks accidental re-draw', a.status === 409 && a.data.alreadyDrawn === true);
    a = await call('POST', `/api/admin/giveaways/${gid}/draw`, { confirmRedraw: true }, true);
    check('Confirmed re-draw works, still approved only', a.status === 200 && a.data.winners[0] === 'Trader_Rahul');
    a = await call('GET', `/api/admin/giveaways/${gid}/live`, null, true);
    check('Live draw shows drawn winners before announce', a.data.winners.length === 1 && a.data.announced === false);

    a = await call('GET', '/api/public');
    check('Winner hidden before announce', a.data.winners.length === 0);
    a = await call('POST', `/api/admin/giveaways/${gid}/announce`, {}, true);
    check('Announce works', a.status === 200);
    a = await call('GET', '/api/public');
    check('Winner public after announce', a.data.winners.length === 1 && a.data.winners[0].discordUsername === 'Trader_Rahul');
    check('Public winners leak no name/email', !/Rahul Sharma|rahul\.sharma|fullName|email/i.test(JSON.stringify(a.data.winners)));
    a = await call('POST', '/api/entries', { fullName: 'Late User', email: 'late@example.com', discordUsername: 'late_user', firm: 'Shark Funded', proofBase64: PNG_1PX });
    check('Entries closed after announce', a.status === 400);
    a = await call('POST', `/api/admin/giveaways/${gid}/draw`, { confirmRedraw: true }, true);
    check('Draw blocked after winners announced', a.status === 400);

    // Winner count chosen at draw time: 4 approved entries -> draw 2 winners.
    a = await call('POST', '/api/admin/giveaways', { title: 'Count Test Giveaway', prize: '2 x $5K Accounts',
      endsAt: new Date(Date.now() + 86400000).toISOString(), winnersCount: 3, rules: '', entriesOpen: true }, true);
    check('Second giveaway created for winner-count test', a.status === 201 && a.data.id > 0);
    const gid2 = a.data.id;
    for (const name of ['Count_One', 'Count_Two', 'Count_Three', 'Count_Four']) {
      await call('POST', '/api/entries', { fullName: name.replace('_', ' '), email: name.toLowerCase() + '@example.com', discordUsername: name, firm: 'Shark Funded', proofBase64: PNG_1PX });
    }
    a = await call('GET', '/api/admin/state', null, true);
    const countEntries = a.data.entries.filter(e => e.giveawayId === gid2);
    check('4 entries in winner-count giveaway', countEntries.length === 4);
    for (const e of countEntries) await call('POST', `/api/admin/entries/${e.id}/status`, { status: 'approved' }, true);
    a = await call('POST', `/api/admin/giveaways/${gid2}/draw`, { winnersCount: 5 }, true);
    check('Draw count greater than approved rejected', a.status === 400 && /approved/i.test(a.data.error));
    a = await call('POST', `/api/admin/giveaways/${gid2}/draw`, { winnersCount: 0 }, true);
    check('Draw count 0 rejected', a.status === 400);
    a = await call('POST', `/api/admin/giveaways/${gid2}/draw`, { winnersCount: 2.5 }, true);
    check('Draw count non-integer rejected', a.status === 400);
    a = await call('POST', `/api/admin/giveaways/${gid2}/draw`, { winnersCount: 'abc' }, true);
    check('Draw count non-numeric rejected', a.status === 400);
    a = await call('POST', `/api/admin/giveaways/${gid2}/draw`, { winnersCount: 2 }, true);
    check('Custom draw count: exactly 2 distinct winners from 4 approved',
      a.status === 200 && a.data.winnersCount === 2 && a.data.winners.length === 2 &&
      new Set(a.data.winners).size === 2 && a.data.winners.every(n => n.startsWith('Count_')));
    a = await call('GET', '/api/public');
    check('Stored winnersCount updated to chosen count', a.data.giveaway.winnersCount === 2);
    a = await call('POST', `/api/admin/giveaways/${gid2}/draw`, { winnersCount: 2 }, true);
    check('Double-draw guard still applies with custom count', a.status === 409 && a.data.alreadyDrawn === true);
    a = await call('POST', `/api/admin/giveaways/${gid2}/draw`, { confirmRedraw: true }, true);
    check('Default draw count still works (stored count)', a.status === 200 && a.data.winners.length === 2 && new Set(a.data.winners).size === 2);
    a = await call('POST', `/api/admin/giveaways/${gid2}/announce`, {}, true);
    check('Announce custom-count winners works', a.status === 200);
    a = await call('GET', '/api/public');
    check('Public shows 2 announced winners for this giveaway', a.data.winners.filter(w => w.discordUsername.startsWith('Count_')).length === 2);

    // Winners display window: default 12 hours from announce.
    a = await call('GET', '/api/public');
    check('Winners display defaults to 12 hours', a.data.giveaway.winnersDisplayHours === 12);
    a = await call('GET', '/api/admin/state', null, true);
    const g2state = a.data.giveaways.find(g => g.id === gid2);
    check('Admin sees winners visible + hide time', g2state.winnersVisible === true && !!g2state.winnersVisibleUntil &&
      Math.abs(new Date(g2state.winnersVisibleUntil) - Date.now() - 12 * 3600000) < 5 * 60000);
    a = await call('POST', '/api/admin/giveaways', { id: gid2, title: 'Count Test Giveaway', prize: '2 x $5K Accounts',
      endsAt: new Date(Date.now() + 86400000).toISOString(), winnersCount: 2, rules: '', winnersDisplayHours: 5, entriesOpen: false }, true);
    check('Invalid winners display duration rejected', a.status === 400);
    // Hide now / show again
    a = await call('POST', `/api/admin/giveaways/${gid2}/hide-winners`, {}, true);
    check('Hide winners now works', a.status === 200);
    a = await call('GET', '/api/public');
    check('Winners hidden from public after Hide Now', a.data.winners.length === 0);
    a = await call('GET', '/api/admin/state', null, true);
    check('Admin still sees hidden winners', a.data.winners.filter(w => w.giveawayId === gid2).length === 2);
    a = await call('POST', `/api/admin/giveaways/${gid2}/show-winners`, {}, true);
    check('Show winners again works', a.status === 200);
    a = await call('GET', '/api/public');
    check('Winners public again after Show', a.data.winners.length === 2);
    // Expiry: move announced_at 13 hours into the past directly in the DB.
    const { DatabaseSync } = require('node:sqlite');
    const sq = new DatabaseSync(tmpDb);
    sq.prepare('UPDATE giveaways SET announced_at = ? WHERE id = ?')
      .run(new Date(Date.now() - 13 * 3600000).toISOString(), gid2);
    sq.close();
    a = await call('GET', '/api/public');
    check('Winners auto-hide after 12-hour window expires', a.data.winners.length === 0);
    a = await call('GET', '/api/admin/state', null, true);
    const g2expired = a.data.giveaways.find(g => g.id === gid2);
    check('Expired winners still saved for admin', g2expired.winnersVisible === false &&
      a.data.winners.filter(w => w.giveawayId === gid2).length === 2);
    // Always option: old announced_at no longer hides winners.
    a = await call('POST', '/api/admin/giveaways', { id: gid2, title: 'Count Test Giveaway', prize: '2 x $5K Accounts',
      endsAt: new Date(Date.now() + 86400000).toISOString(), winnersCount: 2, rules: '', winnersDisplayHours: 0, entriesOpen: false }, true);
    check('Always display option saved', a.status === 200);
    a = await call('GET', '/api/public');
    check('Always option keeps winners public past window', a.data.winners.length === 2 && a.data.giveaway.winnersDisplayHours === 0);
    // Emergency reset: auth required, clears winners, reopens, keeps entries.
    a = await call('POST', `/api/admin/giveaways/${gid2}/reset-winners`, {});
    check('Reset winners blocked without admin login', a.status === 401);
    a = await call('POST', `/api/admin/giveaways/${gid2}/reset-winners`, {}, true);
    check('Emergency reset works', a.status === 200);
    a = await call('GET', '/api/public');
    check('Reset clears public winners and reopens entries', a.data.winners.length === 0 && a.data.giveaway.entriesOpen === true);
    a = await call('GET', '/api/admin/state', null, true);
    check('Reset keeps entries, removes winners', a.data.entries.filter(e => e.giveawayId === gid2).length === 4 &&
      a.data.winners.filter(w => w.giveawayId === gid2).length === 0);
    a = await call('POST', `/api/admin/giveaways/${gid2}/draw`, { winnersCount: 2 }, true);
    check('Re-draw works after reset', a.status === 200 && a.data.winners.length === 2);
    a = await call('POST', `/api/admin/giveaways/${gid2}/announce`, {}, true);
    check('Re-announce works after reset', a.status === 200);
    a = await call('GET', '/api/public');
    check('Winners public again after reset + re-draw + announce', a.data.winners.length === 2);
    // New giveaway starts fresh: previous winners do not show/block.
    a = await call('POST', '/api/admin/giveaways', { title: 'Fresh Giveaway', prize: '1 x $10K Account',
      endsAt: new Date(Date.now() + 86400000).toISOString(), winnersCount: 1, rules: '', entriesOpen: true }, true);
    check('New giveaway created after previous winners', a.status === 201 && a.data.id > 0);
    a = await call('GET', '/api/public');
    check('New giveaway fresh winners area (old winners not shown)',
      a.data.giveaway.title === 'Fresh Giveaway' && a.data.winners.length === 0 && a.data.giveaway.winnersDisplayHours === 12);

    // Entries detail / delete / clear-refresh for next giveaway.
    const gid3 = a.data.giveaway.id;
    for (const u of ['Clear_One', 'Clear_Two']) {
      a = await call('POST', '/api/entries', { fullName: u + ' Person', email: u.toLowerCase() + '@example.com', discordUsername: u, firm: 'Funding Pips', proofBase64: PNG_1PX });
    }
    a = await call('GET', '/api/admin/state', null, true);
    const clearEntries = a.data.entries.filter(e => e.giveawayId === gid3);
    check('Entries carry full name + email for admin detail', clearEntries.length === 2 && clearEntries[0].fullName === 'Clear_One Person' && clearEntries[0].email === 'clear_one@example.com');
    for (const e of clearEntries) await call('POST', `/api/admin/entries/${e.id}/status`, { status: 'approved' }, true);
    a = await call('POST', `/api/admin/giveaways/${gid3}/draw`, { winnersCount: 1 }, true);
    a = await call('POST', `/api/admin/giveaways/${gid3}/announce`, {}, true);
    a = await call('POST', `/api/admin/entries/${clearEntries[0].id}/delete`, {});
    check('Delete entry blocked without admin login', a.status === 401);
    a = await call('POST', `/api/admin/giveaways/${gid3}/clear-entries`, {});
    check('Clear entries blocked without admin login', a.status === 401);
    a = await call('POST', `/api/admin/entries/${clearEntries[1].id}/delete`, {}, true);
    check('Delete single entry works', a.status === 200);
    a = await call('GET', '/api/admin/state', null, true);
    check('Deleted entry gone, other entry remains', a.data.entries.filter(e => e.giveawayId === gid3).length === 1);
    a = await call('POST', `/api/admin/giveaways/${gid3}/clear-entries`, {}, true);
    check('Clear entries works with count', a.status === 200 && a.data.deleted === 1);
    a = await call('GET', '/api/admin/state', null, true);
    const g3 = a.data.giveaways.find(g => g.id === gid3);
    check('Clear resets counts + winners + reopens entries', g3.entryCounts.total === 0 && a.data.winners.filter(w => w.giveawayId === gid3).length === 0 && g3.entriesOpenRaw === true);
    check('Other giveaway entries untouched by clear', a.data.entries.filter(e => e.giveawayId === gid2).length === 4);
    a = await call('GET', '/api/public');
    check('Public winners cleared after entries refresh', a.data.winners.length === 0 && a.data.giveaway.entriesOpen === true);

    a = await call('POST', '/api/admin/password', { newPassword: 'new-strong-pass-456' }, true);
    check('Password change works', a.status === 200);
    await call('POST', '/api/admin/logout', {}, true); cookie = '';
    a = await call('POST', '/api/admin/login', { password: 'new-strong-pass-456' });
    check('Login with new password works', a.status === 200);
  } finally {
    srv.kill(); try { fs.unlinkSync(tmpDb); } catch {}
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  }
})();
