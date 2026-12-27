(() => {
  const { registration, loadCatalogue, isOpen, money, watchDeadlines, canBundle } = window.HolidayClass;
  if (registration) return;
  document.querySelector('#registration-loading').remove();

  const gallery = [
    [
      ['Scratch Jr.', 'Teman Baru di Sekolah', 'Anak menyusun blok kode agar dua tokoh bergerak dan saling menyapa di sekolah.', 'scratch-jr-teman-baru-sekolah'],
      ['Kodu', 'Misi Daur Ulang', 'Jelajahi arena 3D dan kumpulkan benda untuk didaur ulang.', 'kodu-daur-ulang'],
      ['Kodu', 'Pahlawan Pemadam Kebakaran', 'Arena 3D dengan misi pemadaman api.', 'kodu-pahlawan-pemadam-kebakaran'],
      ['Minecraft Builder', 'Taman Untuk Semua', 'Dunia Minecraft yang dibangun sesuai tema.', 'minecraft-builder-taman-untuk-semua'],
    ],
    [
      ['MakeCode', 'Gempa! Siap Siaga', 'Prototipe micro:bit untuk belajar sensor dan merancang respons darurat.', 'microbit-gempa-siap-siaga'],
      ['GDevelop', 'Old Platformer', 'Game lompat rintangan dan kumpulkan koin.', 'gdevelop-platformer', 'https://gdevelop.io/en-gb/game-example/free/old-platformer'],
      ['Minecraft Code', 'Kota Hijau Masa Depan', 'Anak memakai kode untuk membangun kota dengan gedung, taman, dan jalan di Minecraft.', 'minecraft-coder-kota-hijau-masa-depan'],
      ['Scratch 3', 'Pong Starter', 'Game memantulkan bola dengan pengendali sederhana.', 'scratch-pong', 'https://scratch.mit.edu/projects/10128515/'],
    ],
    [
      ['Vibe Coding Godot + MCP', 'Dodge the Creeps!', 'Game 2D dari tutorial Godot. Gerakkan karakter dan hindari musuh.', 'godot-dodge-the-creeps', 'https://docs.godotengine.org/en/stable/getting_started/first_2d_game/'],
      ['n8n Automation', 'Teman Belajar', 'Alur otomasi untuk membantu kegiatan belajar.', 'n8n-automation-teman-belajar'],
      ['n8n Automation', 'Jadwal Sekolah Otomatis', 'Anak merangkai alur n8n yang mengirim jadwal pelajaran harian ke Telegram.', 'n8n-jadwal-sekolah-otomatis'],
      ['Vibes Coding (VS Code)', 'Suara Pelajar', 'Contoh aplikasi yang dikembangkan lewat proses vibe coding.', 'vibe-coding-suara-pelajar'],
    ],
  ];

  function element(tag, content, className) {
    const node = document.createElement(tag);
    if (content) node.textContent = content;
    if (className) node.className = className;
    return node;
  }
  function projectImage(project, thumbnail = false) {
    const image = element('img');
    const folder = thumbnail ? 'assets' : 'projects';
    image.src = './' + folder + '/' + project[3] + '.webp';
    image.alt = project[1];
    image.loading = 'lazy';
    return image;
  }
  // Public examples stay readable even when the scheduling API is unavailable.
  const programCards = [
    { name: 'Explorer', grade: 'Kelas 1–3 SD', symbol: 'game', example: 0,
      tools: ['scratchjr', 'kodu', 'minecraft-education'] },
    { name: 'Creator', grade: 'Kelas 4–6 SD', symbol: 'code', example: 2,
      tools: ['makecode', 'gdevelop', 'minecraft-education', 'scratch'] },
    { name: 'Innovator', grade: 'Kelas 7 SMP–12 SMA', symbol: 'chip', example: 2,
      tools: ['godot', 'n8n', 'vscode'] },
  ];
  let catalogue;
  const pickLevel = document.querySelector('#pick-level');
  const retry = document.querySelector('#catalogue-retry');
  const batchStatus = document.querySelector('#batch-status');
  const priceStatus = document.querySelector('#price-status');
  const level = document.querySelector('#level');
  const batch = document.querySelector('#batch');
  const batchButtons = document.querySelector('#batch-buttons');
  const programs = document.querySelector('#programs');
  const scheduleDialog = document.querySelector('#schedule-dialog');
  const projectDialog = document.querySelector('#project-dialog');
  const projectTabs = document.querySelector('#project-tabs');
  const projectCards = document.querySelector('#project-cards');
  let selectedProjectLevel = 0;

  function icon(name) {
    const namespace = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(namespace, 'svg');
    const use = document.createElementNS(namespace, 'use');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    use.setAttribute('href', '#' + name);
    svg.append(use);
    return svg;
  }

  function openSchedule(batchIndex) {
    if (!catalogue.batches[batchIndex] || !isOpen(catalogue.batches[batchIndex])) {
      refreshBatches();
      return;
    }
    batch.value = batchIndex;
    renderSchedule();
    scheduleDialog.showModal();
  }

  function renderSchedule() {
    const group = catalogue.levels[level.value];
    programs.replaceChildren(...group.programs.map(([name, ...hours]) => {
      const row = element('li');
      row.append(element('strong', name), element('span', hours[batch.value] + ' WIB'));
      return row;
    }));
  }

  function renderProjects(index) {
    selectedProjectLevel = index;
    for (const [position, button] of [...projectTabs.children].entries()) {
      button.setAttribute('aria-pressed', String(position === index));
    }
    document.querySelector('#project-grade').textContent = 'Contoh proyek ' + programCards[index].name;
    projectCards.replaceChildren(...gallery[index].map(project => {
      const card = element('article', '', 'project-card');
      const copy = element('div');
      copy.append(element('span', project[0], 'project-kind'), element('h4', project[1]), element('p', project[2]));
      if (project[4]) {
        const source = element('a', 'Sumber demo ↗', 'project-source');
        source.href = project[4];
        source.target = '_blank';
        source.rel = 'noopener';
        copy.append(source);
      }
      card.append(projectImage(project), copy);
      return card;
    }));
  }

  function showProjects(index) {
    renderProjects(index);
    projectDialog.showModal();
  }

  function renderProgramCard(item, index) {
    const project = gallery[index][item.example];
    const card = element('article', '', 'level-card');
    card.dataset.level = index;
    card.id = item.name.toLowerCase();
    card.tabIndex = -1;
    const header = element('header', '', 'level-head');
    const mark = element('span', '', 'icon-tile');
    mark.append(icon(item.symbol));
    const label = element('div');
    label.append(element('h3', item.name), element('span', item.grade, 'grade'));
    header.append(mark, label);

    const cover = element('button', '', 'project-cover');
    cover.type = 'button';
    cover.setAttribute('aria-label', 'Buka galeri ' + item.name);
    cover.setAttribute('aria-haspopup', 'dialog');
    cover.append(projectImage(project, true));
    cover.addEventListener('click', () => showProjects(index));
    const copy = element('div', '', 'example-copy');
    copy.append(element('span', project[0], 'project-kind'), element('h4', project[1]), element('p', project[2]));

    const list = element('ul', '', 'program-list');
    const names = [...new Set(gallery[index].map(entry => entry[0]))];
    names.forEach((name, position) => {
      const row = element('li');
      const logo = element('img', '', 'software-logo');
      const logoName = item.tools[position];
      logo.src = './assets/software/' + logoName + '.webp';
      if (logoName === 'minecraft-education') logo.classList.add('software-logo-wordmark');
      logo.alt = '';
      logo.width = 36;
      logo.height = 30;
      logo.loading = 'lazy';
      row.append(logo, element('span', name));
      list.append(row);
    });

    const open = element('button', 'Lihat proyek lainnya', 'preview-button');
    open.append(icon('arrow'));
    open.type = 'button';
    open.setAttribute('aria-haspopup', 'dialog');
    open.setAttribute('aria-label', 'Lihat contoh proyek ' + item.name);
    open.addEventListener('click', () => showProjects(index));
    card.append(header, cover, copy, list, open);
    document.querySelector('#level-cards').append(card);
  }

  function renderPriceRow(item, index) {
    const row = element('tr');
    row.dataset.level = index;
    const name = element('th');
    name.scope = 'row';
    const identity = element('div', '', 'price-name');
    const symbol = element('span', '', 'icon-tile');
    symbol.append(icon(programCards[index].symbol));
    const label = element('span');
    label.append(element('strong', item.name), element('small', item.grade));
    identity.append(symbol, label);
    name.append(identity);
    row.append(name, element('td', money(item.price)), element('td', canBundle(catalogue, item) ? money(item.bundle) : '—'));
    document.querySelector('#price-rows').append(row);
  }

  programCards.forEach((item, index) => {
    renderProgramCard(item, index);
    const tab = element('button', item.grade);
    tab.type = 'button';
    tab.dataset.level = index;
    tab.addEventListener('click', () => renderProjects(index));
    projectTabs.append(tab);
  });

  function refreshBatches() {
    if (!catalogue) return;
    const previous = batch.value;
    batch.replaceChildren();
    batchButtons.replaceChildren();
    catalogue.batches.forEach((item, index) => {
      if (!isOpen(item)) return;
      const title = 'Batch ' + (index + 1);
      batch.add(new Option(title + ' · ' + item.label, index));
      const button = element('button', '', 'batch-button');
      button.type = 'button';
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-controls', 'schedule-dialog');
      button.append(element('small', title), element('strong', item.label), element('span', 'Lihat jam →'));
      button.addEventListener('click', () => openSchedule(index));
      batchButtons.append(button);
    });
    const any = batch.options.length > 0;
    pickLevel.hidden = !any;
    batchStatus.textContent = any
      ? 'Pilih tanggal untuk melihat jam tiap program.'
      : 'Belum ada batch yang dibuka. Tanyakan jadwal berikutnya ke tim Clevio.';
    if (catalogue.batches[previous]) {
      if (isOpen(catalogue.batches[previous])) batch.value = previous;
      else {
        if (scheduleDialog.open) scheduleDialog.close();
        if (any) batchStatus.textContent = 'Batch sebelumnya sudah tutup. Silakan pilih tanggal lain.';
      }
    }
    if (scheduleDialog.open) renderSchedule();
    renderPrices();
  }

  function renderPrices() {
    document.querySelector('#price-rows').replaceChildren();
    catalogue.levels.forEach(renderPriceRow);
    const available = catalogue.levels.some(item => canBundle(catalogue, item));
    document.querySelector('#bundle-terms').textContent = available
      ? 'Paket berisi 3 program berbeda dalam satu jenjang, dengan jadwal yang tidak bentrok.'
      : 'Paket 3 program belum tersedia dengan jadwal yang tersisa.';
    document.querySelector('#hero-price').textContent = money(Math.min(...catalogue.levels.map(item => item.price)));
    const godot = catalogue.levels.find(item => item.programs.some(([name]) => name === 'Vibe Coding Godot + MCP'));
    if (godot) {
      const showBundle = canBundle(catalogue, godot);
      const total = fee => money(godot.price + fee) + (showBundle ? ' (paket ' + money(godot.bundle + fee) + ')' : '');
      document.querySelector('#godot-fees').textContent =
        'Godot + MCP perlu Open Code. Dengan akses sendiri, total ' + total(0) + '. '
        + 'Jika beli akses lewat Clevio (+' + money(catalogue.platformFee) + '), total ' + total(catalogue.platformFee) + '.';
    }
  }

  async function initSchedule() {
    retry.hidden = true;
    try {
      catalogue = await loadCatalogue();
      catalogue.levels.forEach((item, index) => {
        level.add(new Option(item.name + ' · ' + item.grade, index));
      });
      priceStatus.hidden = true;
      refreshBatches();
      watchDeadlines(catalogue, refreshBatches);
    } catch {
      batchStatus.textContent = 'Jadwal belum dapat dimuat. Coba lagi atau tanyakan lewat WhatsApp.';
      priceStatus.textContent = 'Harga lengkap belum dapat dimuat.';
      retry.hidden = false;
    }
  }
  retry.addEventListener('click', initSchedule);
  void initSchedule();
  level.addEventListener('change', renderSchedule);
  batch.addEventListener('change', renderSchedule);
  pickLevel.addEventListener('click', () => {
    level.value = selectedProjectLevel;
    projectDialog.close();
    openSchedule(batch.value);
  });
  for (const dialog of [projectDialog, scheduleDialog]) {
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
    });
  }
})();
