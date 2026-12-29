// Only first-party code can see the form, URL and attribution. Meta runs in a
// sandbox without same-origin privileges, following the invoice measurement flow.
(() => {
  if (window.clevioHolidayMeasurementEnabled) return;
  const consentKey = 'clevio-holiday-analytics';
  const banner = document.querySelector('#holiday-measurement');
  const pending = new Map();
  const sent = new Set();
  const clicks = [];
  let frame;
  let ready = false;
  let viewed = false;
  let deniedHere = false;
  function permitted() {
    try { return !deniedHere && localStorage.getItem(consentKey) !== 'no'; } catch { return false; }
  }
  const enabled = () => Boolean(frame) && permitted();
  window.clevioHolidayMeasurementEnabled = enabled;

  // Keep campaign attribution for the first-party order. Never pass it into fbq.
  const query = new URLSearchParams(location.search);
  const cookie = name => document.cookie.split('; ').find(row => row.startsWith(name + '='))?.slice(name.length + 1);
  let saved = {};
  try { saved = JSON.parse(sessionStorage.getItem('clevio-holiday-attribution') || '{}') || {}; } catch {}
  const campaign = {};
  for (const name of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid']) {
    const value = query.get(name) || saved[name];
    if (typeof value === 'string' && value) campaign[name] = value.slice(0, name === 'fbclid' ? 500 : 200);
  }
  if (query.get('fbclid')) campaign.fbc = 'fb.1.' + Date.now() + '.' + campaign.fbclid;
  else if (saved.fbc) campaign.fbc = saved.fbc;
  try { sessionStorage.setItem('clevio-holiday-attribution', JSON.stringify(campaign)); } catch {}
  window.clevioHolidayAttribution = () => {
    if (!enabled()) return { utm_source: campaign.utm_source, utm_campaign: campaign.utm_campaign };
    const attribution = { ...campaign };
    try {
      if (cookie('_fbp')) attribution.fbp = cookie('_fbp');
      if (cookie('_fbc')) attribution.fbc = cookie('_fbc');
    } catch {}
    return attribution;
  };

  function post(message) {
    // A sandboxed frame has an opaque origin. Only these fixed message fields cross.
    if (ready && enabled()) frame.contentWindow.postMessage(message, '*');
  }

  function finish(id, delivered) {
    const attempt = pending.get(id);
    if (!attempt) return;
    clearTimeout(attempt.timeout);
    pending.delete(id);
    if (delivered) {
      sent.add(id);
      try { sessionStorage.setItem(attempt.key, '1'); } catch {}
    }
    // Stop the retry timer as soon as the frame accepts the event, then allow
    // a short flush before navigating. A late ready signal cannot race the retry.
    if (delivered) setTimeout(() => attempt.resolve(true), 200);
    else attempt.resolve(false);
  }

  window.clevioTrackHolidayRegistration = async id => {
    if (!enabled() || typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) return false;
    const key = 'clevio-holiday-measured:CompleteRegistration:' + id;
    if (sent.has(id)) return true;
    try { if (sessionStorage.getItem(key) === '1') return true; } catch {}
    if (pending.has(id)) return pending.get(id).result;
    let resolve;
    const result = new Promise(done => { resolve = done; });
    const timeout = setTimeout(() => finish(id, false), 1500);
    pending.set(id, { key, result, resolve, timeout });
    post({ name: 'CompleteRegistration', id });
    return result;
  };

  window.addEventListener('message', event => {
    if (!enabled() || event.source !== frame.contentWindow || event.origin !== 'null') return;
    if (event.data?.type === 'HOLIDAY_REGISTERED') {
      finish(event.data.id, true);
    } else if (event.data?.type === 'HOLIDAY_PIXEL_READY' && !ready) {
      ready = true;
      if (!viewed) {
        post({ name: 'PageView' });
        viewed = true;
      }
      for (const position of clicks.splice(0)) post({ name: 'Contact', position });
      for (const id of pending.keys()) post({ name: 'CompleteRegistration', id });
    }
  });

  function syncPreference() {
    if (!permitted()) {
      frame?.remove();
      frame = undefined;
      ready = false;
      clicks.length = 0;
      for (const id of pending.keys()) finish(id, false);
    } else if (!frame) {
      frame = document.createElement('iframe');
      frame.hidden = true;
      frame.title = 'Pengukuran Holiday Class';
      frame.referrerPolicy = 'no-referrer';
      frame.sandbox.add('allow-scripts');
      frame.src = './pixel-v1.html?view=' + (window.HolidayClass.registration ? 'registration' : 'landing');
      document.body.appendChild(frame);
    }
  }

  function choose(allowed) {
    try {
      localStorage.setItem(consentKey, allowed ? 'yes' : 'no');
      deniedHere = false;
    } catch { deniedHere = true; }
    banner.close();
    syncPreference();
  }
  banner.querySelector('[data-measurement-allow]').addEventListener('click', () => choose(true));
  banner.querySelector('[data-measurement-deny]').addEventListener('click', () => choose(false));
  document.querySelector('[data-measurement-settings]').addEventListener('click', () => banner.show());
  window.addEventListener('storage', event => {
    if (event.key === consentKey || event.key === null) syncPreference();
  });
  window.addEventListener('pageshow', syncPreference);
  syncPreference();

  const whatsappMessage = 'Halo Kak Clevio! 👋 Saya lihat program Holiday Class dari website Clevio. Saya tertarik dan mau tanya lebih lanjut tentang jadwal, program, dan biayanya.';
  const whatsappUrl = 'https://api.whatsapp.com/send/?phone=6285117143238&text=' + encodeURIComponent(whatsappMessage);
  // Intent only. No custom DOM events, synthetic clicks, visits or selections.
  function trackContact(event) {
    if (!enabled() || !event.isTrusted || event.defaultPrevented) return;
    if (event.button !== (event.type === 'auxclick' ? 1 : 0)) return;
    const anchor = event.target.closest?.('a[data-whatsapp]');
    if (anchor?.href !== whatsappUrl) return;
    const position = anchor.dataset.whatsapp;
    if (ready) post({ name: 'Contact', position });
    else clicks.push(position);
  }
  document.addEventListener('click', trackContact);
  document.addEventListener('auxclick', trackContact);
})();
