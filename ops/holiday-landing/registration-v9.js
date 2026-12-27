// The CS deep links and daftar.html use the same two-step form and API.
(async () => {
  const { registration, registrationPage, loadCatalogue, endpoint, isOpen, money,
    watchDeadlines, canBundle, scheduleFor, overlaps } = window.HolidayClass;
  if (!registration) return;
  const page = await registrationPage();
  if (!page) return;
  const form = page.querySelector('#holiday-registration');
  const byId = id => page.querySelector('#' + id);
  const schedule = byId('registration-schedule');
  const contact = byId('registration-contact');
  const result = byId('registration-result');
  const grade = byId('registration-grade');
  const programRows = byId('registration-programs');
  const platformField = byId('registration-platform');
  const bundleOffer = byId('registration-bundle');
  const step = byId('registration-step');
  const status = byId('registration-status');
  const error = byId('registration-error');
  const submit = byId('registration-submit');
  const retry = byId('registration-retry');
  const back = byId('registration-back');
  const blank = () => ({ program: '', batch: '' });
  let catalogue;
  let selections = [blank()];
  let registrationId;
  let submitting = false;

  function preselectFromUrl() {
    const query = new URLSearchParams(location.search);
    const requestedGrade = query.get('kelas');
    if (!/^(?:[1-9]|1[0-2])$/.test(requestedGrade || '')) return;
    grade.value = requestedGrade;
    const level = currentLevel();
    const program = query.get('program');
    if (!level?.programs.some((_, id) => String(id) === program)) return;
    selections[0].program = program;
    const batch = query.get('batch');
    if (!batch) return;
    if (catalogue.batches.some((item, id) => String(id) === batch && isOpen(item))) {
      selections[0].batch = batch;
    } else {
      tellError('Batch di link ini sudah tutup atau tidak tersedia. Pilih tanggal lain.');
    }
  }

  function tellError(message = '') {
    error.textContent = message;
    error.hidden = !message;
    if (message) error.scrollIntoView({ block: 'nearest' });
  }

  function currentLevel() {
    return catalogue.levels.find(item => +grade.value >= item.minGrade && +grade.value <= item.maxGrade);
  }

  function levelLabel(number) {
    return 'Kelas ' + number + (number <= 6 ? ' SD' : number <= 9 ? ' SMP' : ' SMA');
  }

  function pickGrade() {
    const preferred = selections[0].batch;
    selections = [{ program: '', batch: preferred }];
    tellError();
    renderChoices();
  }

  function batchIssue(level, index, batchId) {
    const candidate = scheduleFor(catalogue, level, selections[index].program, batchId);
    if (!candidate) return '';
    if (!isOpen(candidate)) return 'Pendaftaran batch sudah tutup';
    for (const [position, choice] of selections.entries()) {
      if (position === index) continue;
      const chosen = scheduleFor(catalogue, level, choice.program, choice.batch);
      if (chosen && overlaps(catalogue, candidate, chosen)) return 'Bentrok dengan ' + chosen.name;
    }
    return '';
  }

  function renderChoices(focusName) {
    const level = currentLevel();
    programRows.replaceChildren();
    if (!level) {
      platformField.hidden = bundleOffer.hidden = true;
      byId('registration-estimate').textContent = '—';
      return;
    }

    selections.forEach((selection, index) => {
      const row = document.createElement('div');
      row.className = 'registration-choice-row';
      const program = document.createElement('select');
      program.name = 'program-' + index;
      program.required = true;
      program.add(new Option('Pilih program', ''));
      level.programs.forEach(([name], id) => {
        const option = new Option(name, id);
        option.disabled = selections.some((choice, position) => position !== index && choice.program === String(id));
        program.add(option);
      });
      program.value = selection.program;
      const batch = document.createElement('select');
      batch.name = 'batch-' + index;
      batch.required = true;
      batch.disabled = selection.program === '';
      batch.add(new Option('Pilih tanggal dan jam', ''));
      if (!batch.disabled) {
        const [, ...times] = level.programs[selection.program];
        catalogue.batches.forEach((item, id) => {
          if (!isOpen(item)) return;
          const issue = batchIssue(level, index, id);
          const suffix = issue ? ' · Bentrok' : '';
          const option = new Option(item.label + ' · ' + times[id] + ' WIB' + suffix, id);
          option.disabled = Boolean(issue);
          if (issue) option.title = issue;
          batch.add(option);
        });
      }
      batch.value = selection.batch;
      if (!batch.disabled && (!batch.selectedOptions.length || batch.selectedOptions[0].disabled)) batch.value = selection.batch = '';
      program.addEventListener('change', () => {
        selection.program = program.value;
        const issue = batchIssue(level, index, selection.batch);
        if (issue) selection.batch = '';
        tellError(issue && issue + '. Pilih batch lain untuk ' + level.programs[program.value][0] + '.');
        renderChoices(issue ? batch.name : program.name);
      });
      batch.addEventListener('change', () => {
        const issue = batchIssue(level, index, batch.value);
        selection.batch = issue ? '' : batch.value;
        tellError(issue && issue + '. Pilih batch lain.');
        renderChoices(batch.name);
      });
      const programLabel = document.createElement('label');
      const batchLabel = document.createElement('label');
      const suffix = selections.length === 3 ? ' ' + (index + 1) : '';
      program.setAttribute('aria-label', 'Program' + suffix);
      batch.setAttribute('aria-label', 'Batch' + suffix);
      programLabel.append('Program' + suffix, program);
      batchLabel.append('Batch' + suffix, batch);
      row.append(programLabel, batchLabel);
      programRows.append(row);
    });

    const hasGodot = selections.some(choice => choice.program !== '' && level.programs[choice.program]?.[0] === 'Vibe Coding Godot + MCP');
    platformField.hidden = !hasGodot;
    for (const input of platformField.querySelectorAll('input')) {
      input.required = hasGodot;
      if (!hasGodot) input.checked = false;
    }
    updateTotal();
    if (focusName) form.elements.namedItem(focusName)?.focus({ preventScroll: true });
  }

  function platformChoice() {
    return platformField.hidden ? 'none' : form.elements.platform.value;
  }

  function activePromo() {
    const promo = catalogue?.promo;
    const attribution = window.clevioHolidayAttribution?.() || {};
    const normalized = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
    return promo?.active === true && selections.length === promo.maxSelections
      && selections[0].program !== ''
      && normalized(attribution.utm_source) === promo.utmSource
      && normalized(attribution.utm_campaign) === promo.utmCampaign ? promo : null;
  }

  function renderTotal(id, normal, amount, promo) {
    const target = byId(id);
    if (!promo) { target.textContent = money(amount); return; }
    const oldPrice = document.createElement('s');
    oldPrice.textContent = money(normal);
    const note = document.createElement('span');
    note.textContent = promo.label + ' −' + money(promo.amount);
    target.replaceChildren(oldPrice, document.createTextNode(money(amount)), note);
  }

  function renderBundle(level, platform) {
    const bundle = selections.length === 3;
    const available = canBundle(catalogue, level, selections);
    bundleOffer.hidden = !bundle && (!selections[0].program || !available);
    if (bundleOffer.hidden) return;
    byId('bundle-toggle').textContent = bundle ? 'Pilih 1 program' : 'Tambah 2 program';
    const headline = byId('bundle-headline');
    const detail = byId('bundle-detail');
    if (bundle) {
      headline.textContent = 'Paket 3 program';
      detail.textContent = available ? 'Pilih tiga program berbeda dalam jenjang yang sama.' : 'Ubah jadwal atau program agar tiga kelas tidak bentrok.';
      return;
    }
    headline.textContent = 'Paket 3 program · ' + money(level.bundle + platform);
    const includesGodot = level.programs.some(([name]) => name === 'Vibe Coding Godot + MCP');
    if (includesGodot) {
      detail.textContent = platform
        ? 'Sudah termasuk akses Open Code lewat Clevio.'
        : 'Dengan Open Code sendiri. Total ' + money(level.bundle + catalogue.platformFee) + ' jika beli akses lewat Clevio.';
    } else {
      detail.textContent = 'Hemat ' + money(level.price * 3 - level.bundle) + ' dibanding harga normal tiga kelas.';
    }
  }

  function updateTotal() {
    const level = currentLevel();
    const platform = platformChoice() === 'clevio' ? catalogue.platformFee : 0;
    renderBundle(level, platform);
    const normal = (selections.length === 3 ? level.bundle : level.price) + platform;
    const promo = activePromo();
    const amount = normal - (promo?.amount || 0);
    renderTotal('registration-estimate', normal, amount, promo);
    renderTotal('registration-total', normal, amount, promo);
  }

  function showSchedule() {
    schedule.hidden = false;
    contact.hidden = true;
    step.textContent = '1 dari 2 · Pilih kelas dan jadwal';
    tellError();
  }

  function chosenSchedules() {
    const level = currentLevel();
    return selections.map(choice => scheduleFor(catalogue, level, choice.program, choice.batch));
  }

  function checkDeadline() {
    if (chosenSchedules().every(choice => choice && isOpen(choice))) return true;
    showSchedule();
    renderChoices();
    tellError('Pendaftaran batch sudah tutup. Pilih tanggal lain.');
    if (!catalogue.batches.some(isOpen)) showClosed();
    return false;
  }

  byId('registration-next').addEventListener('click', () => {
    tellError();
    for (const field of schedule.querySelectorAll('select, input:required')) {
      if (!field.reportValidity()) return;
    }
    if (!checkDeadline()) return;
    const choices = chosenSchedules();
    for (const [index, current] of choices.entries()) {
      const clash = choices.slice(0, index).find(other => overlaps(catalogue, current, other));
      if (clash) {
        tellError(current.name + ' bentrok dengan ' + clash.name + '. Pilih batch lain.');
        return;
      }
    }
    const summary = byId('registration-summary-items');
    const lines = choices.map(choice => choice.name + ' · ' + choice.label + ' · ' + choice.time + ' WIB');
    if (platformChoice() === 'clevio') lines.push('Platform Open Code · ' + money(catalogue.platformFee));
    if (platformChoice() === 'own') lines.push('Platform Open Code · disiapkan sendiri');
    summary.replaceChildren(...lines.map(line => {
      const item = document.createElement('li');
      item.textContent = line;
      return item;
    }));
    schedule.hidden = true;
    contact.hidden = false;
    step.textContent = '2 dari 2 · Data peserta dan konfirmasi';
    page.scrollIntoView({ behavior: 'instant' });
    form.elements.studentName.focus({ preventScroll: true });
  });

  back.addEventListener('click', () => {
    showSchedule();
    grade.focus();
  });
  byId('bundle-toggle').addEventListener('click', () => {
    const expanding = selections.length === 1;
    selections = expanding ? [selections[0], blank(), blank()] : [selections[0]];
    tellError();
    renderChoices(expanding ? 'program-1' : 'program-0');
  });
  platformField.addEventListener('change', updateTotal);
  grade.addEventListener('change', pickGrade);

  async function measureRegistration(eventId, invoice) {
    if (!window.clevioHolidayMeasurementEnabled?.() || typeof eventId !== 'string'
      || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(eventId)) return;
    // The invoice retries only if this page could not invoke the Pixel runtime.
    // Only the pathname is used locally. The private invoice query never leaves it.
    const key = 'clevio-holiday-registration:' + invoice.pathname;
    try {
      const delivered = await window.clevioTrackHolidayRegistration(eventId);
      if (delivered || !window.clevioHolidayMeasurementEnabled()) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, eventId);
    } catch { /* A blocked Pixel or storage must not prevent checkout. */ }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (contact.hidden || form.hidden || submitting || !form.reportValidity() || !checkDeadline()) return;
    submitting = true;
    back.disabled = submit.disabled = true;
    submit.textContent = 'Membuat invoice…';
    tellError();
    try {
      registrationId ??= crypto.randomUUID();
      const adMeasurement = window.clevioHolidayMeasurementEnabled?.() === true;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: registrationId,
          parentName: form.elements.parentName.value,
          studentName: form.elements.studentName.value,
          phone: form.elements.phone.value,
          schoolGrade: +grade.value,
          selections: selections.map(choice => ({ program: +choice.program, batch: +choice.batch })),
          platform: platformChoice(),
          consent: form.elements.consent.checked,
          adMeasurement,
          attribution: window.clevioHolidayAttribution?.() || {},
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Pendaftaran belum dapat diproses.');
      const invoice = new URL(data.invoiceUrl, location.origin);
      if (invoice.origin !== location.origin || invoice.username || invoice.password
        || !/^HC-2627-\d{6,}$/.test(data.invoiceNumber) || invoice.pathname !== '/invoice/' + data.invoiceNumber) {
        throw new Error('Link invoice belum tersedia.');
      }
      byId('registration-invoice-number').textContent = data.invoiceNumber;
      const link = byId('registration-invoice-link');
      link.href = invoice.href;
      if (data.reused) {
        form.hidden = true;
        result.hidden = false;
        step.textContent = 'Pesanan yang sama sudah tercatat';
        link.textContent = 'Lanjut ke invoice sebelumnya';
        byId('registration-reuse-edit').hidden = false;
        result.focus();
        return;
      }
      if (adMeasurement) await measureRegistration(data.eventId, invoice);
      form.hidden = true;
      result.hidden = false;
      step.textContent = 'Pendaftaran tercatat';
      link.textContent = 'Buka invoice';
      location.assign(invoice.href);
    } catch (failure) {
      tellError(failure instanceof Error ? failure.message : 'Coba lagi dengan data yang sama.');
    } finally {
      submitting = false;
      back.disabled = submit.disabled = false;
      submit.textContent = 'Daftar';
    }
  });

  byId('registration-reuse-edit').addEventListener('click', () => {
    registrationId = undefined;
    result.hidden = true;
    form.hidden = false;
    byId('registration-reuse-edit').hidden = true;
    showSchedule();
    grade.focus();
  });

  function showClosed() {
    form.hidden = true;
    status.textContent = 'Belum ada batch yang dibuka. Hubungi tim Clevio lewat WhatsApp untuk jadwal berikutnya.';
  }

  async function init() {
    retry.hidden = true;
    tellError();
    status.textContent = 'Memuat pilihan kelas…';
    try {
      catalogue = await loadCatalogue();
      if (!catalogue.batches.some(isOpen)) return showClosed();
      grade.replaceChildren(new Option('Pilih kelas sekolah', ''));
      for (let number = 1; number <= 12; number++) grade.add(new Option(levelLabel(number), number));
      byId('platform-fee').textContent = '+' + money(catalogue.platformFee);
      status.textContent = '';
      form.hidden = false;
      preselectFromUrl();
      renderChoices();
      watchDeadlines(catalogue, () => {
        if (submitting || form.hidden) return;
        if (!catalogue.batches.some(isOpen)) return showClosed();
        if (selections.some(choice => choice.batch && !isOpen(catalogue.batches[choice.batch]))) {
          showSchedule();
          tellError('Pendaftaran batch sudah tutup. Pilih tanggal lain.');
        }
        renderChoices();
      });
    } catch {
      status.textContent = '';
      form.hidden = true;
      retry.hidden = false;
      tellError('Jadwal belum dapat dimuat. Silakan coba lagi.');
    }
  }
  retry.addEventListener('click', init);
  await init();
})();
