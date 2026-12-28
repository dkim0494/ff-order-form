// Drives one complete request through the real UI in jsdom: welcome, products (configure,
// search, bag sheet with Undo, trade-in), details, review, send (preview mode), receipt,
// and start over. Fails on dead ends, wrong routes and console errors.
const { make, type, choose } = require('./lib/app-harness');

(async () => {
  const problems = [];
  const A = make({ config: { defaultCountry: 'US' }, hash: '' });
  await A.wait(20);
  const { w, T, $, $$ } = A;
  const expect = (cond, msg) => { if (!cond) problems.push(msg); };
  const radio = (key, value) => { const r = $(`[data-field="${key}"] input[type=radio][value="${value}"]`); expect(r, `no radio ${key}=${value}`); if (r) r.click(); return r; };
  const fill = (key, value) => {
    const wrap = $(`[data-field="${key}"]`);
    expect(wrap, `no field ${key}`);
    if (!wrap) return;
    const sel = wrap.querySelector('select');
    if (sel) { choose(w, sel, value); return; }
    const el = wrap.querySelector('input, textarea');
    expect(el, `no control in ${key}`);
    if (el) type(w, el, value);
  };
  const dlg = () => $('dialog.sheet[open]');

  // --- Welcome
  expect(w.location.hash === '#welcome' && $('.welcome'), `first visit starts at the welcome ${w.location.hash}`);
  $('.welcome .btn').click();
  await A.wait(5);

  // --- Products
  expect(w.location.hash === '#products', `start route ${w.location.hash}`);
  $$('.cats .cat').find(b => b.textContent.trim() === 'Mac').click();
  $('[data-pid="macbook-air"]').click();
  expect(dlg(), 'configurator did not open');
  for (let guard = 0; guard < 30 && dlg(); guard++) {
    const sec = $$('.opt-section[data-opt]', dlg()).find(s => !s.hidden && s.dataset.opt !== 'applecare' && !s.querySelector('input:checked') && s.querySelector('input[type=radio]:not([disabled])'));
    if (!sec) break;
    sec.querySelector('input[type=radio]:not([disabled])').click();
  }
  const ac = $('.opt-section[data-opt="applecare"] input[type=radio]', dlg());
  if (ac) ac.click();
  $('.qty button[aria-label="Increase quantity"]', dlg()).click();
  expect(/Add 2 to Bag/.test($('.sheet-foot .btn', dlg()).textContent), 'quantity label');
  $('.sheet-foot .btn', dlg()).click();
  expect(!dlg(), 'configurator should close after add');
  expect(T.S.items.length === 1 && T.S.items[0].qty === 2, 'item added with qty 2');
  expect($('[data-pid="macbook-air"] .product-in-bag'), 'in-bag badge');
  expect($('#bag-count').textContent === '2', `bag count ${$('#bag-count').textContent}`);

  // search (debounced) and a second item
  const search = $('.search input');
  type(w, search, 'pencil');
  await A.wait(200);
  expect(/results for/.test($('.search-status').textContent), `search status "${$('.search-status').textContent}"`);
  expect($$('.cat[aria-selected="true"]').length === 0, 'no tab selected while searching');
  $('[data-pid="apple-pencil-pro"]').click();
  expect(dlg(), 'pencil configurator');
  $('.sheet-foot .btn', dlg()).click();
  expect(T.S.items.length === 2, 'second item added');
  $('.search-clear').click();
  expect($('.cat[aria-selected="true"]'), 'tab selected again after clearing search');

  // bag sheet: remove + undo
  $('#bag-button').click();
  expect(dlg() && /Your bag/.test($('h2', dlg()).textContent), 'bag sheet');
  $('[data-act="remove"]', dlg()).click();
  expect(T.S.items.length === 1, 'removed');
  const undo = $('.toast-action', dlg());
  expect(undo, 'undo button inside the sheet');
  if (undo) undo.click();
  expect(T.S.items.length === 2, 'undo restored');
  $('.sheet-close', dlg()).click();
  expect(!dlg(), 'bag sheet closed');

  // --- Small rescues: a sheet closed early, a search with no match, going back with a sheet open
  const pid = T.PRODUCTS.find(p => (p.options || []).some(o => o.type === 'color') && !T.S.items.some(i => i.pid === p.id)).id;
  T.openConfigurator(T.PRODUCT.get(pid));
  $('.swatch input', dlg()).click();
  $('.sheet-close', dlg()).click();
  T.openConfigurator(T.PRODUCT.get(pid));
  expect($('.swatch input:checked', dlg()), 'choices kept when the sheet is closed before adding');
  w.location.hash = '#nowhere';
  await A.wait(10);
  expect(!dlg(), 'navigating closes an open sheet');
  const look = q => { const s = $('input[type=search]'); s.value = q; s.dispatchEvent(new w.Event('input', { bubbles: true })); return A.wait(150); };
  for (const q of ['computer', 'tablet', 'earphones', 'iphone18', 'smartwatch']) { await look(q); expect($$('.product').length > 1, `search finds something for "${q}"`); }
  await look('Studio lamp');
  $('#product-other').click();
  expect($('input', dlg()).value === 'Studio lamp', 'the search text carries over to Something else');
  $('.sheet-close', dlg()).click();
  await look('');

  // --- Trade-in, from the bag
  $('#bag-button').click();
  $('[data-act="add-trade"]', dlg()).click();
  expect(dlg() && /Trade in/.test($('h2', dlg()).textContent), 'trade-in sheet opens from the bag');
  $('.sheet-foot .btn', dlg()).click();
  expect($('.field-error', dlg()) && !T.S.tradeIn.devices.length, 'an empty trade-in is refused in the sheet');
  radio('ti.type', 'iPhone');
  expect(/\*#06#/.test($('#f-ti-serial-hint').textContent), 'serial hint matches the device');
  fill('ti.model', 'iPhone 13 mini');
  fill('ti.serial', 'ABC123XYZ9');
  radio('ti.works', 'Yes');
  radio('ti.damage', 'No');
  $('.sheet-foot .btn', dlg()).click();
  expect(!dlg() && T.S.tradeIn.has === 'yes' && T.S.tradeIn.devices.length === 1, 'trade-in added');
  T.next();
  await A.wait(5);
  expect(w.location.hash === '#details', `route after products ${w.location.hash} errors=${JSON.stringify([...T.ERR])}`);

  // --- Details
  fill('you.first', 'Ana'); fill('you.last', 'Lopez'); fill('you.email', 'ana@gmial.com');
  $('#f-you-email').dispatchEvent(new w.Event('change', { bubbles: true }));
  expect($('.field-tip button') && $('.field-tip button').textContent === 'ana@gmail.com', 'email slip gets a suggestion');
  $('.field-tip button').click();
  expect(T.S.you.email === 'ana@gmail.com', 'suggestion applied');
  fill('you.email', 'ana@example.com'); fill('you.phone', '4155550132');
  radio('you.contact', 'Email');
  radio('del.method', 'delivery');
  radio('del.recipient', 'me');
  fill('addr.address1', '1 Infinite Loop'); fill('addr.city', 'Cupertino'); fill('addr.state', 'CA'); fill('addr.postal', '95014');
  T.next();
  await A.wait(5);
  expect(w.location.hash === '#review', `route after details ${w.location.hash} errors=${JSON.stringify([...T.ERR])}`);

  // --- Review + send
  radio('pay.method', 'Cash');
  $$('[data-field^="ack."] input[type=checkbox]').forEach(c => { if (!c.checked) c.click(); });
  expect($$('#review-bag .bag-item').length === 3, 'the slip lists both items and the trade-in');
  const payload = T.buildPayload();
  expect(payload.tradeIns && JSON.stringify(payload.tradeIns).includes('ABC123XYZ9'), 'payload trade-in');
  expect(payload.items.length === 2 && payload.items[0].quantity === 2, 'payload items');
  T.submit();
  await A.wait(20);
  expect($('#actionbar .btn:not(.secondary)').textContent.includes('Sending'), 'busy label while sending');
  expect($('#main').hasAttribute('inert') && $('.topbar').hasAttribute('inert'), 'page inert while sending');
  await A.wait(1200);
  expect(w.location.hash === '#done', `route after send ${w.location.hash}`);
  expect(!$('#main').hasAttribute('inert'), 'inert cleared after send');
  expect($('.ref-code') && $('.ref-code').textContent === 'FF-PREVIEW', 'reference shown');
  expect(w.document.body.classList.contains('no-actionbar'), 'action bar hidden on done');
  expect($$('.slip.sent .bag-item').length === 2 && /by email/.test($('.done-head').textContent) && /1 trade-in/.test($('.slip.sent').textContent), 'receipt recaps the request and how the price arrives');

  // --- Start over
  $$('main .btn').find(b => /New Request/.test(b.textContent)).click();
  await A.wait(5);
  expect(w.location.hash === '#products', `route after new request ${w.location.hash}`);
  expect(T.S.items.length === 0, 'bag empty after new request');
  expect(!w.document.body.classList.contains('no-actionbar'), 'action bar back');

  // --- A draft from the five-step version lands on the matching step
  {
    const old = { v: 1, savedAt: Date.now(), country: 'US', maxStep: 4, items: [{ id: 'x1', custom: true, name: 'Thing', qty: 1, sel: {} }], tradeIn: { has: 'no', devices: [{ id: 'd', type: '', model: '', serial: '', works: '', damage: '' }] } };
    const B = make({ config: { defaultCountry: 'US' }, storage: { 'ff-order-draft-v1': old }, hash: '#delivery' });
    await B.wait(20);
    expect(B.w.location.hash === '#details' && B.$('#sec-delivery'), `old delivery link opens details ${B.w.location.hash}`);
    expect(B.T.S.maxStep === 2 && !B.T.S.tradeIn.devices.length, 'old draft converted');
    B.w.close();
  }

  for (const l of A.logs) if (l[0] === 'error' || l[0] === 'jsdomError') problems.push(`console: ${String(l[1]).slice(0, 300)}`);
  console.log(`journey problems: ${problems.length}`);
  for (const x of problems) console.log(' -', x);
  A.w.close();
  process.exitCode = problems.length ? 1 : 0;
})();
