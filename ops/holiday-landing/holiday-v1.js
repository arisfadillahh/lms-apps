// The static host serves index.html for both the campaign and existing CS links.
// Decide before first paint. The standalone document owns the only form markup.
(() => {
  const root = document.documentElement;
  const standalone = root.hasAttribute('data-registration');
  const wantsRegistration = () => standalone
    || new URLSearchParams(location.search).get('daftar') === '1'
    || location.hash === '#daftar';
  const registration = wantsRegistration();
  root.toggleAttribute('data-registration', registration);
  window.addEventListener('hashchange', () => {
    if (wantsRegistration() !== registration) location.reload();
  });

  async function registrationPage() {
    if (standalone) return document.querySelector('#registration-page');
    const loading = document.querySelector('#registration-loading');
    document.querySelector('#landing-page').remove();
    try {
      const response = await fetch('./daftar.html', { redirect: 'error' });
      if (!response.ok) throw new Error();
      const page = new DOMParser().parseFromString(await response.text(), 'text/html');
      const main = document.importNode(page.querySelector('#registration-page'), true);
      document.title = page.title;
      loading.replaceWith(main);
      return main;
    } catch {
      loading.querySelector('p').textContent = 'Formulir belum dapat dimuat.';
      const link = document.createElement('a');
      link.href = './daftar.html' + location.search;
      link.textContent = 'Buka halaman pendaftaran';
      loading.append(link);
      return null;
    }
  }

  const endpoint = '/api/holiday-class/registration';
  async function loadCatalogue() {
    const response = await fetch(endpoint, { cache: 'no-store' });
    if (!response.ok) throw new Error('Jadwal belum dapat dimuat.');
    return response.json();
  }

  // Registration ends at the end of H−1 Jakarta time. Keep original batch IDs.
  const isOpen = batch => Date.now() < Date.parse(batch.start + 'T00:00:00+07:00');
  const money = amount => 'Rp' + amount.toLocaleString('id-ID');
  // Do not replace the focused schedule button on routine tab switches.
  function watchDeadlines(catalogue, refresh) {
    let count = catalogue.batches.filter(isOpen).length;
    const check = () => {
      const current = catalogue.batches.filter(isOpen).length;
      if (current === count) return;
      count = current;
      refresh();
    };
    const midnight = () => {
      check();
      const day = 86400000;
      setTimeout(midnight, day - (Date.now() + 7 * 3600000) % day);
    };
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    midnight();
  }

  function scheduleFor(catalogue, level, programId, batchId) {
    const program = level.programs[programId];
    const batch = catalogue.batches[batchId];
    if (!program || !batch) return null;
    return { ...batch, name: program[0], time: program[+batchId + 1] };
  }

  function startMinutes(time) {
    const [hours, minutes] = time.split('.').map(Number);
    return hours * 60 + minutes;
  }

  function overlaps(catalogue, a, b) {
    return a.start <= b.end && b.start <= a.end
      && Math.abs(startMinutes(a.time) - startMinutes(b.time)) < catalogue.sessionMinutes;
  }

  // A three-program package must fit the actual remaining timetable, including
  // any programme or date the parent already chose.
  function canBundle(catalogue, level, selections = []) {
    const chosen = [];
    function fits(index) {
      if (index === 3) return true;
      const selected = selections[index];
      for (const [id, program] of level.programs.entries()) {
        if (selected?.program && +selected.program !== id) continue;
        if (chosen.some(item => item.name === program[0])) continue;
        for (const [batchId, batch] of catalogue.batches.entries()) {
          if (!isOpen(batch) || (selected?.batch && +selected.batch !== batchId)) continue;
          const slot = scheduleFor(catalogue, level, id, batchId);
          if (chosen.some(other => overlaps(catalogue, slot, other))) continue;
          chosen.push(slot);
          if (fits(index + 1)) return true;
          chosen.pop();
        }
      }
      return false;
    }
    return fits(0);
  }

  window.HolidayClass = {
    registration, registrationPage, loadCatalogue, endpoint, money,
    isOpen, watchDeadlines, scheduleFor, overlaps, canBundle,
  };
})();
