// The real page talking to the real Code.gs: app.js in jsdom, its fetch wired to doGet/doPost
// in the Apps Script mock. Checks what lands in the Sheet and the emails, and that dropped
// answers, repeats, switched-off invites, pauses and limits all end somewhere sensible.
// CODE_GS=path runs it against another copy of the script (say, the one that's deployed).
const fs = require('fs');
const { make } = require('./lib/app-harness');
const { makeEnv } = require('./lib/gas-mock');

const code = process.env.CODE_GS ? fs.readFileSync(process.env.CODE_GS, 'utf8') : null;
const problems = [];
const expect = (cond, msg, extra) => { if (!cond) problems.push(msg + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); };
const HTML = '<!DOCTYPE html><title>Error</title><p>Sorry, unable to open the file at this time.</p>';

// A backend with one invite. `net` scripts what happens to each POST/GET in turn:
// 'ok', 'lost' (never arrives), 'dropped' (saved, but the answer is lost), 'html' (saved, error page back).
function backend(settings) {
  const env = makeEnv({ code, settings });
  env.X.setup();
  const invite = env.X.adminAddInvite('Lopez family').added;
  const net = { post: [], get: [], posts: 0, gets: 0 };
  const answer = text => ({ ok: true, status: 200, text: async () => text, json: async () => JSON.parse(text) });
  const fetch = async (url, init) => {
    const isPost = !!init && init.method === 'POST';
    const how = (isPost ? net.post : net.get).shift() || 'ok';
    net[isPost ? 'posts' : 'gets']++;
    await new Promise(r => setTimeout(r, 2));
    if (how === 'lost') throw new TypeError('Failed to fetch');
    const out = isPost
      ? env.X.doPost({ postData: { contents: init.body, type: 'text/plain' } })
      : env.X.doGet({ parameter: Object.fromEntries(new URL(url).searchParams) });
    if (how === 'dropped') throw new TypeError('Failed to fetch');
    return answer(how === 'html' ? HTML : out.getContent());
  };
  const rows = name => env.sheet(name).getLastRow() - 1;
  return { env, invite, net, fetch, rows, order: n => env.rowObj('Orders', n + 1), item: n => env.rowObj('Items', n + 1) };
}

const open = async (B, opts) => {
  const A = make(Object.assign({ config: { inviteCodeRequired: true, endpoint: 'https://script.example/exec', defaultCountry: 'US' }, fetch: B.fetch, hash: '#invite=' + B.invite }, opts));
  await A.wait(120);
  return A;
};
const ITEM = { custom: true, name: 'Desk lamp', cat: 'other', qty: 1, sel: {}, spec: [{ label: 'Details', value: 'Brass' }] };
function fillIn(A, over) {
  const S = A.T.S;
  S.items = [Object.assign({ id: 'i1' }, ITEM)];
  Object.assign(S.you, { first: 'Ana', last: 'Lopez', email: 'ana@example.com', phone: '4155550132', contact: 'Email' });
  Object.assign(S.delivery, { method: 'delivery', recipient: 'me', addr: { address1: '1 Main St', city: 'Cupertino', state: 'CA', postal: '95014' } });
  S.pay.method = 'Cash';
  S.acks = { 0: true, 1: true };
  S.maxStep = 2;
  S.startedAt = Date.now() - 60000; // nobody fills it in within a few seconds
  if (over) over(S);
}
async function send(A, ms) {
  A.w.location.hash = '#review';
  await A.wait(10);
  expect(A.w.location.hash === '#review', 'review reachable', [...['products', 'details'].flatMap(s => [...A.T.errorsFor(s)])]);
  A.T.submit();
  for (let i = 0; i < (ms || 4000) / 20 && (A.T.SUBMITTING || i < 2); i++) await A.wait(20);
  await A.wait(20);
}
const text = (A, sel) => (A.$(sel) || {}).textContent || '';

(async () => {
  const jobs = [];
  const test = (name, fn) => jobs.push(() => fn().catch(e => problems.push(`${name}: ${e.stack}`)));

  test('everything filled in, delivery', async () => {
    const B = backend();
    const A = await open(B);
    expect(/Hello, Lopez family/.test(text(A, '.welcome')), 'the invite opens the welcome by name');
    fillIn(A, S => {
      S.items.push({ id: 'i2', pid: 'macbook-air', name: 'MacBook Air', cat: 'mac', qty: 3, sel: {}, country: 'US', custom: true, spec: [{ label: 'Color', value: 'Sky Blue' }], ac: { plan: 'yes' }, notes: '=HYPERLINK("x")', engraving: 'For Mum' });
      S.items[0].link = 'https://example.com/lamp?id=4111111111111111';
      S.tradeIn = { has: 'yes', devices: [{ id: 't', type: 'iPhone', model: 'iPhone 13 mini', serial: 'f2l xk0-abcd', works: 'Yes', damage: 'No' }] };
      Object.assign(S.delivery, { recipient: 'other', recFirst: 'José', recLast: 'Núñez', recPhone: '4155550199', instructions: 'Ring twice', neededBy: '2099-01-02' });
      S.pay = Object.assign(S.pay, { method: 'Other', methodOther: 'Revolut', gift: 'yes', giftAmount: '250', budget: '3,000' });
      S.notes = '+1 for the blue one';
    });
    await send(A);
    expect(A.w.location.hash === '#done', 'reaches the receipt', [A.w.location.hash, text(A, '#submit-error')]);
    const o = B.order(1);
    expect(B.rows('Orders') === 1 && B.rows('Items') === 2, 'one order, two item rows', [B.rows('Orders'), B.rows('Items')]);
    expect(text(A, '.ref-code') === o['Order ID'] && /^FF-/.test(o['Order ID']), 'the receipt shows the Sheet’s reference', [text(A, '.ref-code'), o['Order ID']]);
    expect(/confirmation is on its way to ana@example.com/.test(text(A, '.slip.sent')), 'the receipt mentions the confirmation');
    expect(o.Name === 'Ana Lopez' && o.Email === 'ana@example.com' && o.Phone.replace(/\D/g, '') === '14155550132' && o['Contact via'] === 'Email', 'who', o);
    expect(/1 Main St/.test(o['Store / Address']) && /95014/.test(o['Store / Address']) && /José Núñez/.test(o['Picked up by / Recipient']) && /Ring twice/.test(o['Picked up by / Recipient']), 'where', o);
    expect(o['Need by'] === '2099-01-02' && o.Units === 4 && /F2LXK0ABCD/.test(o['Trade-in']), 'when, units, trade-in', o);
    expect(o.Payment === 'Other: Revolut' && o['Gift card'] === '250 USD' && o.Budget === '3,000 USD', 'payment', o);
    expect(o['Requester notes'] === '+1 for the blue one' && o.Invite === 'Lopez family' && o.Status === 'New', 'notes, invite, status', o);
    const it = B.item(2);
    expect(it.Product === 'MacBook Air' && it.Qty === 3 && /AppleCare/.test(it.AppleCare) && it.Engraving === 'For Mum' && /HYPERLINK/.test(it['Item notes']), 'item row', it);
    expect(!B.env.sheet('Items').peek(3, 9).formula, 'nothing typed runs as a formula');
    const inv = B.env.X.adminListInvites().invites[0];
    expect(inv.uses === 1, 'invite use counted', inv);
    const to = B.env.log.mails.map(m => m.to).sort();
    expect(to.join() === 'ana@example.com,owner@example.com', 'one notice, one confirmation', to);
    expect(!B.env.log.errors.length, 'no script errors', B.env.log.errors);
    // and again, for a second request from the same person
    A.$$('main .btn').find(b => /New Request/.test(b.textContent)).click();
    await A.wait(10);
    fillIn(A);
    await send(A);
    expect(B.rows('Orders') === 2 && A.w.location.hash === '#done', 'a new request afterwards is a new order', B.rows('Orders'));
    A.w.close();
  });

  test('pickup by someone else, another country', async () => {
    const B = backend();
    const A = await open(B, { config: { inviteCodeRequired: true, endpoint: 'https://script.example/exec', defaultCountry: 'JP' } });
    fillIn(A, S => {
      Object.assign(S.you, { dial: '81', dialCountry: 'JP', phone: '090-1234-5678' });
      Object.assign(S.delivery, { method: 'pickup', store: '__other', storeOther: 'Apple Marunouchi', date: '2099-03-04', pickupBy: 'other', altFirst: 'Ken', altLast: 'Mori', altEmail: 'ken@example.com' });
    });
    await send(A);
    const o = B.order(1);
    expect(A.w.location.hash === '#done' && o.Country && /Marunouchi/.test(o['Store / Address']), 'pickup saved', [text(A, '#submit-error'), o]);
    expect(/Ken Mori/.test(o['Picked up by / Recipient']) && o['Preferred date'] === '2099-03-04' && /\+81 ?90/.test(o.Phone), 'pickup person, date, phone', o);
    A.w.close();
  });

  for (const how of ['lost', 'dropped', 'html']) test(how, async () => {
    const B = backend();
    const A = await open(B);
    fillIn(A);
    B.net.post = [how];
    await send(A);
    expect(A.w.location.hash === '#done' && B.rows('Orders') === 1 && B.net.posts === 2, `${how}: the quiet second try settles it, one order`, [A.w.location.hash, B.rows('Orders'), B.net.posts]);
    expect(text(A, '.ref-code') === B.order(1)['Order ID'], `${how}: right reference`);
    expect(B.env.log.mails.length === 2, `${how}: emails sent once`, B.env.log.mails.length);
    A.w.close();
  });

  test('no connection at all', async () => {
    const B = backend();
    const A = await open(B);
    fillIn(A);
    B.net.post = ['dropped', 'lost'];
    await send(A);
    expect(/couldn’t confirm/.test(text(A, '#submit-error')) && A.T.S.items.length === 1, 'says it couldn’t confirm and keeps everything', text(A, '#submit-error'));
    expect(!A.$('#main').hasAttribute('inert'), 'page usable again');
    await send(A);
    expect(A.w.location.hash === '#done' && B.rows('Orders') === 1, 'sending again finds the saved order', B.rows('Orders'));
    A.w.close();
  });

  test('changed after an unconfirmed send', async () => {
    const B = backend();
    const A = await open(B);
    fillIn(A);
    B.net.post = ['dropped', 'lost'];
    await send(A);
    A.T.S.items[0].qty = 2;
    await send(A);
    expect(B.rows('Orders') === 2 && B.order(2).Units === 2, 'the changed request isn’t swallowed as a repeat', B.rows('Orders'));
    A.w.close();
  });

  test('two tabs', async () => {
    const B = backend();
    const A = await open(B);
    fillIn(A);
    const draft = JSON.parse(JSON.stringify(Object.assign({}, A.T.S, { savedAt: Date.now() })));
    const tab = () => open(B, { hash: '#review', storage: { 'ff-order-draft-v1': draft } });
    const C = await tab(), D = await tab();
    await send(A); await send(C);
    expect(B.rows('Orders') === 1 && text(C, '.ref-code') === B.order(1)['Order ID'], 'the same request from a second tab is one order', B.rows('Orders'));
    D.T.S.items.push(Object.assign({}, ITEM, { id: 'i9', name: 'Rug' }));
    await send(D);
    expect(B.rows('Orders') === 2 && /Rug/.test(B.order(2).Products), 'a different one from an old tab is saved too', B.rows('Orders'));
    [A, C, D].forEach(x => x.w.close());
  });

  test('invite switched off while shopping', async () => {
    const B = backend();
    const A = await open(B);
    fillIn(A);
    const row = B.env.X.adminListInvites().invites[0].row;
    B.env.X.adminSetInviteActive(row, B.invite, false);
    await send(A);
    expect(A.$('.gate') && A.T.S.items.length === 1 && B.rows('Orders') === 0, 'back to the gate with the bag kept');
    const fresh = B.env.X.adminAddInvite('Lopez again').added;
    A.w.location.hash = '#invite=' + fresh;
    await A.wait(60);
    expect(!A.$('.gate') && A.w.location.hash === '#review' && A.T.S.items.length === 1, 'a new link picks up where they were', A.w.location.hash);
    await send(A);
    expect(A.w.location.hash === '#done' && B.order(1).Invite === 'Lopez again', 'and it sends', text(A, '#submit-error'));
    A.w.close();
  });

  test('paused', async () => {
    const B = backend({ ACCEPTING: false });
    const A = await open(B);
    expect(A.$('#paused'), 'the pause is announced on arrival');
    fillIn(A);
    await send(A);
    expect(/paused/.test(text(A, '#submit-error')) && B.rows('Orders') === 0 && B.net.posts === 1, 'and explained when sending', text(A, '#submit-error'));
    A.w.close();
  });

  test('too many', async () => {
    const B = backend({ MAX_PER_EMAIL_PER_6_HOURS: 1 });
    const A = await open(B);
    fillIn(A); await send(A);
    A.w.location.hash = '#products'; await A.wait(10);
    fillIn(A); await send(A);
    expect(/Wait a few minutes/.test(text(A, '#submit-error')) && B.rows('Orders') === 1, 'the limit is explained', text(A, '#submit-error'));
    A.w.close();
  });

  test('a blip while the invite is checked', async () => {
    const B = backend();
    B.net.get = ['lost'];
    const A = await open(B);
    expect(/Opening your invite/.test(text(A, '.step-title')), 'keeps saying it’s opening');
    await A.wait(900);
    expect(A.$('.welcome') && B.net.gets === 2, 'opens on the second try', B.net.gets);
    A.w.close();
  });

  test('the biggest request the form allows', async () => {
    const B = backend();
    const A = await open(B);
    fillIn(A, S => {
      S.items = Array.from({ length: 30 }, (_, i) => Object.assign({}, ITEM, { id: 'b' + i, name: 'é'.repeat(80), notes: '語 '.repeat(250), link: 'https://e.example/' + 'a'.repeat(380), engraving: 'x'.repeat(30), spec: [{ label: 'Details', value: '“ñ '.repeat(200) }] }));
      S.notes = 'ß '.repeat(500);
    });
    await send(A);
    expect(A.w.location.hash === '#done' && B.rows('Items') === 30, 'saved whole', [text(A, '#submit-error'), B.rows('Items')]);
    A.w.close();
  });

  for (const job of jobs) await job();
  console.log(`e2e problems: ${problems.length}`);
  for (const x of problems) console.log(' -', x);
  process.exitCode = problems.length ? 1 : 0;
})();
