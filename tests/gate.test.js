// The invite gate: with inviteCodeRequired the page is locked until the backend accepts a code.
// The backend is a stub: GET ?invite=CODE answers like Code.gs doGet().
const { make, type } = require('./lib/app-harness');

const GOOD = 'aaaabbbbccccddddeeeeffff';
function fakeFetch(calls) {
  return async (url, init) => {
    calls.push({ url: String(url), method: (init && init.method) || 'GET' });
    const m = /[?&]invite=([^&]*)/.exec(String(url));
    if (m) {
      const code = decodeURIComponent(m[1]);
      const ok = code === GOOD;
      return { ok: true, status: 200, json: async () => ({ ok, name: ok ? 'Lopez family' : '', open: false }), text: async () => JSON.stringify({ ok }) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, id: 'FF-TEST1' }), json: async () => ({ ok: true, id: 'FF-TEST1' }) };
  };
}

const GATE = { inviteCodeRequired: true, endpoint: 'https://script.example/exec' };

(async () => {
  const problems = [];
  const expect = (cond, msg) => { if (!cond) problems.push(msg); };

  // 1. Locked page, wrong code, then the right one.
  {
    const calls = [];
    const A = make({ config: GATE, fetch: fakeFetch(calls), hash: '' });
    await A.wait(150);
    const { w, T, $, $$ } = A;
    expect($('.gate'), 'gate shown when an invite is required');
    expect(!$('.cats'), 'products hidden behind the gate');
    expect($('#progress').hidden && $('#actionbar').hidden, 'progress and action bar hidden on the gate');
    const input = $('[data-field="invite"] input');
    expect(input, 'invite field present');
    type(w, input, 'wrong');
    $$('.gate .btn').find(b => /Continue/.test(b.textContent)).click();
    await A.wait(150);
    expect(/isn’t valid/.test(($('[data-field="invite"] .field-error') || {}).textContent || ''), 'wrong code shows the error inline');
    expect(calls.length === 1 && /invite=wrong/.test(calls[0].url), 'one GET check for the wrong code');
    type(w, $('[data-field="invite"] input'), GOOD);
    $$('.gate .btn').find(b => /Continue/.test(b.textContent)).click();
    await A.wait(150);
    expect(!$('.gate') && /Hello, Lopez family/.test($('.welcome .step-title').textContent), 'right code opens the welcome, by name');
    expect($('#actionbar').hidden, 'no action bar on the welcome');
    $('.welcome .btn').click();
    await A.wait(10);
    expect($('.cats'), 'the welcome leads to the store');
    expect(T.S.inviteOk && T.S.inviteName === 'Lopez family' && T.S.invite === GOOD, 'invite stored as verified');
    expect(!$('#progress').hidden && !$('#actionbar').hidden, 'progress and action bar back');
    expect(w.document.activeElement && w.document.activeElement.classList.contains('step-title'), 'focus moves to the step title');
    // Submitting sends the invite along.
    expect(T.buildPayload().invite === GOOD, 'payload carries the invite');
    for (const l of A.logs) if (l[0] === 'error' || l[0] === 'jsdomError') problems.push(`gate console: ${String(l[1]).slice(0, 200)}`);
    A.w.close();
  }

  // 2. A link with the code verifies by itself; a bad link falls back to the field.
  {
    const A = make({ config: { inviteCodeRequired: true, endpoint: 'https://script.example/exec' }, fetch: fakeFetch([]), hash: '#invite=' + GOOD });
    await A.wait(150);
    expect(!A.$('.gate') && A.$('.welcome') && A.w.location.hash === '#welcome', 'invite link opens the form without typing');
    expect(A.T.S.inviteFromLink && A.T.S.inviteOk, 'link invite verified');
    A.w.close();
    const B = make({ config: { inviteCodeRequired: true, endpoint: 'https://script.example/exec' }, fetch: fakeFetch([]), hash: '#invite=badbadbad' });
    await B.wait(150);
    expect(B.$('.gate') && /isn’t valid/.test((B.$('[data-field="invite"] .field-error') || {}).textContent || ''), 'bad link shows the gate with the error');
    B.w.close();
  }

  // 2b. The owner's name on the welcome, and "opened" told once, after a real tap.
  {
    const calls = [];
    const base = fakeFetch(calls);
    const named = async (url, init) => { const r = await base(url, init); const d = await r.json(); return Object.assign(r, { json: async () => Object.assign({ from: 'Sam' }, d) }); };
    const A = make({ config: GATE, fetch: named, hash: '#invite=' + GOOD });
    await A.wait(150);
    expect(/^Sam invited you/.test(A.$('.welcome .step-sub').textContent) && /Sam replies/.test(A.$('.welcome .how').textContent), 'welcome says who invited them');
    const seen = () => calls.filter(c => /seen=1/.test(c.url)).length;
    expect(seen() === 0, 'loading the page alone does not count as opening');
    const tap = () => A.w.document.body.dispatchEvent(new A.w.Event('pointerup', { bubbles: true }));
    tap(); tap(); await A.wait(50); tap(); await A.wait(50);
    expect(seen() === 1, 'a tap reports the opening once');
    expect(A.T.buildPayload().from === undefined, 'nothing extra in the request');
    A.w.close();
  }

  // 3. A verified invite in a saved draft skips the gate; a revoked one is caught on load.
  {
    const draft = { v: 1, items: [], savedAt: Date.now(), invite: GOOD, inviteFromLink: true, inviteOk: true, inviteName: 'Lopez family', country: 'US' };
    const A = make({ config: { inviteCodeRequired: true, endpoint: 'https://script.example/exec' }, fetch: fakeFetch([]), storage: { 'ff-order-draft-v1': draft } });
    await A.wait(150);
    expect(!A.$('.gate'), 'verified draft skips the gate');
    A.w.close();
    const revoked = Object.assign({}, draft, { invite: 'revokedrevokedrevokedrev' });
    const B = make({ config: { inviteCodeRequired: true, endpoint: 'https://script.example/exec' }, fetch: fakeFetch([]), storage: { 'ff-order-draft-v1': revoked } });
    await B.wait(150);
    expect(B.$('.gate'), 'revoked invite sends the page back to the gate on load');
    B.w.close();
  }

  // 4. Preview mode (no endpoint) accepts any code; no gate without the flag.
  {
    const A = make({ config: { inviteCodeRequired: true, endpoint: '' } });
    await A.wait(150);
    expect(A.$('.gate'), 'gate shows in preview mode too');
    type(A.w, A.$('[data-field="invite"] input'), 'anything');
    A.$$('.gate .btn').find(b => /Continue/.test(b.textContent)).click();
    await A.wait(150);
    expect(!A.$('.gate'), 'preview mode accepts a code without a backend');
    A.w.close();
    const B = make({ config: { inviteCodeRequired: false } });
    await B.wait(150);
    expect(!B.$('.gate') && B.$('.cats'), 'no gate when invites are not required');
    B.w.close();
  }

  // 5. A pasted link counts as the code; country and bag controls stay out of the way.
  {
    const calls = [];
    const A = make({ config: GATE, fetch: fakeFetch(calls) });
    await A.wait(150);
    expect(A.w.document.body.classList.contains('gated'), 'page marked as gated');
    const cs = A.$('#country-select'); cs.value = 'JP'; cs.dispatchEvent(new A.w.Event('change', { bubbles: true }));
    expect(A.$('.gate') && !A.$('.cats'), 'changing country does not draw products over the gate');
    type(A.w, A.$('[data-field="invite"] input'), `Here you go: https://x.example/form/#invite=${GOOD} see you`);
    A.$$('.gate .btn').find(b => /Continue/.test(b.textContent)).click();
    await A.wait(150);
    expect(!A.$('.gate') && A.T.S.invite === GOOD, 'a pasted message with the link is accepted');
    expect(calls.length === 1 && calls[0].url.endsWith('invite=' + GOOD), 'only the code is sent for checking');
    // "Clear this form" wipes what was typed but doesn't lock an invited person out.
    A.T.S.you.first = 'Sam';
    A.$$('.site-foot button').pop().click();
    await A.wait(150);
    expect(!A.$('.gate') && A.T.S.inviteOk && !A.T.S.you.first, 'clearing the form keeps the invite');
    A.w.close();
  }

  // 6. A link being checked says so and never asks for a code.
  {
    let release;
    const slow = () => new Promise(r => { release = r; });
    const A = make({ config: GATE, fetch: slow, hash: '#invite=' + GOOD });
    await A.wait(150);
    expect(/Opening your invite/.test(A.$('.step-title').textContent) && !A.$('[data-field="invite"]'), 'link shows an opening state, not the code field');
    release({ json: async () => ({ ok: true, name: 'Lopez family', accepting: false }) });
    await A.wait(150);
    expect(A.$('.welcome') && A.$('#paused'), 'opens, and says up front when requests are paused');
    A.w.close();
  }

  // 7. An expired draft forgets the details but keeps a code that was typed in.
  {
    const old = { v: 1, items: [], savedAt: Date.now() - 20 * 86400000, invite: GOOD, inviteFromLink: false, inviteOk: true, you: { first: 'Sam' }, country: 'US' };
    const A = make({ config: GATE, fetch: fakeFetch([]), storage: { 'ff-order-draft-v1': old } });
    await A.wait(150);
    expect(!A.$('.gate') && A.T.S.invite === GOOD && !A.T.S.you.first, 'typed invite survives draft expiry and is checked again');
    A.w.close();
  }

  console.log(`gate problems: ${problems.length}`);
  for (const x of problems) console.log(' -', x);
  process.exitCode = problems.length ? 1 : 0;
})();
