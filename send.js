/* The owner's "send an invite" page. Opened from the Invites tab as
   send.html#code=CODE&name=NAME, or empty to paste a link by hand. Everything
   stays in the browser: what follows the # is never sent to a server. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const canShare = typeof navigator.share === 'function';
  const text = $('send-text');
  let link = '';

  // Code.gs inviteMessage_() has the same words: change both together.
  const message = (name, url) => (name ? `Hi ${name},` : 'Hi,') + '\n\n'
    + 'You’re invited to my friends and family Apple order page. Pick what you’d like and I’ll come back with one final price. Nothing is ordered or paid for until you say yes.\n\n'
    + 'It takes a few minutes and you don’t need an account. Here’s your own link:\n' + url;

  const tidy = name => String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  // A bare code, an invite link, or a message with one in it.
  function codeFrom(value) {
    const s = String(value || '').trim();
    const inLink = /[#&?](?:invite|code)=([^&#\s]+)/i.exec(s);
    let code = inLink ? inLink[1] : s;
    try { code = decodeURIComponent(code); } catch (e) { /* keep it as typed */ }
    return /^[\w-]{6,200}$/.test(code) ? code : '';
  }

  // As tall as its text, so nothing hides behind a scroll bar.
  function fit() {
    text.style.height = 'auto';
    text.style.height = text.scrollHeight + 2 + 'px';
  }
  function check() {
    $('send-warn').textContent = link && !text.value.includes(link) ? 'The invite link is missing from your message, so they won’t be able to open the page.' : '';
  }

  function show(name, code) {
    name = tidy(name);
    link = code ? new URL('.', window.location.href).href.replace(/[?#].*$/, '') + '#invite=' + encodeURIComponent(code) : '';
    $('send-title').textContent = name && code ? `Invite ${name}` : 'Send an invite';
    document.title = $('send-title').textContent;
    $('send-ready').hidden = !code;
    if (!code) return;
    text.value = message(name, link);
    fit();
    check();
  }

  let copiedTimer = 0;
  async function copy() {
    let ok = false;
    try { await navigator.clipboard.writeText(text.value); ok = true; } catch (e) {
      text.focus();
      text.select();
      try { ok = document.execCommand('copy'); } catch (e2) { /* left selected to copy by hand */ }
    }
    $('send-copy').textContent = ok ? 'Copied' : 'Press Copy on Your Keyboard';
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => { $('send-copy').textContent = 'Copy Message'; }, 2000);
  }
  async function share() {
    try { await navigator.share({ text: text.value }); } catch (e) {
      if (!e || e.name !== 'AbortError') copy(); // closing the share sheet isn't a failure
    }
  }

  function start() {
    const q = new URLSearchParams(window.location.hash.slice(1));
    const code = codeFrom(q.get('code'));
    $('send-ask').hidden = !!code;
    $('send-sub').textContent = code ? 'Read it over, change anything you like, then send it.' : 'Add their name and link, and the message writes itself.';
    show(q.get('name'), code);
  }

  $('send-share').hidden = !canShare;
  $('send-copy').classList.toggle('secondary', canShare);
  $('send-share').addEventListener('click', share);
  $('send-copy').addEventListener('click', copy);
  text.addEventListener('input', () => { fit(); check(); });
  ['send-name', 'send-link'].forEach(id => $(id).addEventListener('input', () => show($('send-name').value, codeFrom($('send-link').value))));
  window.addEventListener('hashchange', start);
  window.addEventListener('resize', fit);
  start();
})();
