// The owner's "send an invite" page: send.html + send.js in jsdom, checked against Code.gs.
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeEnv } = require('./lib/gas-mock');

const ROOT = path.resolve(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'send.html'), 'utf8');
const JS = fs.readFileSync(path.join(ROOT, 'send.js'), 'utf8');
const SITE = 'https://me.github.io/ff-order-form/';
const problems = [];
const expect = (cond, msg, extra) => { if (!cond) problems.push(msg + (extra === undefined ? '' : ': ' + JSON.stringify(extra).slice(0, 300))); };
const wait = (ms = 10) => new Promise(r => setTimeout(r, ms));

function open(url, { share, clipboard = true } = {}) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => problems.push('console: ' + e));
  const dom = new JSDOM(HTML, { url, runScripts: 'outside-only', virtualConsole: vc });
  const w = dom.window;
  const copied = [];
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async t => { if (!clipboard) throw new Error('blocked'); copied.push(t); } } });
  if (share) Object.defineProperty(w.navigator, 'share', { value: share });
  w.eval(JS);
  return { w, copied, $: id => w.document.getElementById(id), type(el, v) { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); } };
}

(async () => {
  const env = makeEnv(); env.X.setup(); env.X.adminSetSiteUrl(SITE);
  for (const name of ['Lopez family', 'Zoë & "Mimi" <b>O\'Neil</b> 100%', '=SUM(1)']) {
    const inv = env.X.adminAddInvite(name).invites.pop();
    const P = open(inv.send);
    expect(P.$('send-text').value === inv.message, 'same words as Code.gs for ' + name, P.$('send-text').value);
    expect(P.$('send-title').textContent === 'Invite ' + inv.name && P.w.document.querySelectorAll('b').length === 0, 'title shows the name as plain text', P.$('send-title').textContent);
    expect(P.$('send-ask').hidden && !P.$('send-ready').hidden, 'nothing to fill in');
  }

  const inv = env.X.adminListInvites().invites[0];
  // Phone: Send opens the share sheet with the edited message; closing it does nothing.
  {
    const shared = [];
    let fail = '';
    const P = open(inv.send, { share: async d => { if (fail) { const e = new Error(fail); e.name = fail; throw e; } shared.push(d.text); } });
    expect(!P.$('send-share').hidden && P.$('send-copy').classList.contains('secondary'), 'share is the main button where it exists');
    P.type(P.$('send-text'), 'Hey! ' + inv.link);
    expect(P.$('send-warn').textContent === '', 'no warning while the link is there');
    P.$('send-share').click(); await wait();
    expect(shared[0] === 'Hey! ' + inv.link, 'shares what is in the box', shared);
    fail = 'AbortError'; P.$('send-share').click(); await wait();
    expect(P.copied.length === 0, 'closing the share sheet is not an error');
    fail = 'NotAllowedError'; P.$('send-share').click(); await wait();
    expect(P.copied.length === 1 && P.$('send-copy').textContent === 'Copied', 'a refused share copies instead');
    P.type(P.$('send-text'), 'Hey!');
    expect(/missing/.test(P.$('send-warn').textContent), 'warns when the link was deleted');
  }
  // Computer without a share sheet, and a blocked clipboard.
  {
    const P = open(inv.send);
    expect(P.$('send-share').hidden && !P.$('send-copy').classList.contains('secondary'), 'copy is the main button without a share sheet');
    P.$('send-copy').click(); await wait();
    expect(P.copied[0] === inv.message && P.$('send-copy').textContent === 'Copied', 'copies the message');
    const Q = open(inv.send, { clipboard: false });
    Q.$('send-copy').click(); await wait();
    expect(Q.w.document.activeElement === Q.$('send-text') && /Press Copy/.test(Q.$('send-copy').textContent), 'blocked clipboard leaves the message selected');
  }
  // Opened without an invite: name and link by hand (works with any version of the script).
  {
    const P = open(SITE + 'send.html');
    expect(!P.$('send-ask').hidden && P.$('send-ready').hidden, 'asks for a name and link');
    P.type(P.$('send-link'), 'here: ' + inv.link + ' ok');
    P.type(P.$('send-name'), ' Lopez  family');
    expect(!P.$('send-ready').hidden && P.$('send-text').value === inv.message, 'message builds from a pasted link');
    P.type(P.$('send-link'), 'not a link');
    expect(P.$('send-ready').hidden, 'no message from something that is not an invite');
  }
  expect(!/innerHTML|fetch\(|XMLHttpRequest|localStorage/.test(JS) && !/<script>/.test(HTML), 'sends and stores nothing; no inline script');

  if (problems.length) { console.log('FAIL\n' + problems.map(p => ' - ' + p).join('\n')); process.exitCode = 1; }
  else console.log('send: PASS');
  process.exit();
})().catch(e => { console.error(e); process.exit(1); });
