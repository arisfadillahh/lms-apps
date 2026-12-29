// Offline browser contract for the actual static files. All HTTP requests, including
// WhatsApp popups, are intercepted before leaving the browser context.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, webkit } from '@playwright/test';
import { holidayBatches, holidayLevels, holidayPlatformFee, holidaySessionMinutes } from '../src/lib/holidayClass.ts';

const root = path.resolve('ops/holiday-landing');
const assets = process.env.HOLIDAY_ASSET_ROOT;
const out = process.env.HOLIDAY_QA_OUT;
const origin = 'https://holiday.test';
const home = origin + '/holiday-class/';
const whatsappText = 'Halo Kak Clevio! 👋 Saya lihat program Holiday Class dari website Clevio. Saya tertarik dan mau tanya lebih lanjut tentang jadwal, program, dan biayanya.';
const whatsappUrl = 'https://api.whatsapp.com/send/?phone=6285117143238&text=' + encodeURIComponent(whatsappText);
const direct = '?daftar=1&kelas=6&program=1&batch=4';
const pixel = '710028324574763';
const eventId = '00000000-0000-4000-8000-000000000092';
const invoiceNumber = 'HC-2627-999992';
const invoicePath = '/invoice/' + invoiceNumber;
const invoiceUrl = origin + invoicePath + '?t=private-qa-only';
const catalogue = { batches: holidayBatches, levels: holidayLevels, platformFee: holidayPlatformFee, sessionMinutes: holidaySessionMinutes };
const current = '2026-12-27T10:30:00Z';
const pixelRuntime = `
  window.fbq.callMethod = (...args) => {
    let access = false;
    try { access = Boolean(parent.document.body); } catch {}
    window.captureQA({ args, access, href: location.href, referrer: document.referrer, fields: document.querySelectorAll('input').length });
  };
  window.fbq.queue.splice(0).forEach(args => window.fbq.callMethod(...args));
`;
const report = { screens: [], intents: [], scenarios: [], assets: Boolean(assets) };
const errors = [];
const browser = await (process.env.QA_WEBKIT ? webkit : chromium).launch({ headless: true });
if (out) await fs.mkdir(out, { recursive: true });

async function scenario(name, run, { width = 390, height = 844, now = current, denied = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height }, timezoneId: 'Asia/Jakarta', reducedMotion: 'reduce',
    hasTouch: width < 741, isMobile: width < 741, serviceWorkers: 'block',
  });
  const state = { posts: [], catalogue, reply: { invoiceNumber, invoiceUrl, eventId, reused: false }, wa: 0, runtime: 0 };
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.href === whatsappUrl) {
      state.wa++;
      return route.fulfill({ contentType: 'text/html', body: 'Local WhatsApp stub' });
    }
    if (url.href === 'https://connect.facebook.net/en_US/fbevents.js') {
      state.runtime++;
      if (state.blockPixel) return route.abort();
      return route.fulfill({ contentType: 'application/javascript', body: pixelRuntime });
    }
    if (url.origin !== origin) {
      errors.push('Unexpected external request: ' + url.hostname);
      return route.abort();
    }
    if (url.pathname === '/api/holiday-class/registration') {
      if (request.method() === 'GET') return route.fulfill({ status: state.offline ? 503 : 200, json: state.catalogue });
      state.posts.push(request.postDataJSON());
      if (state.hold) await state.hold;
      return route.fulfill({ status: state.failure ? 422 : 200, json: state.failure ? { error: 'Periksa data' } : state.reply });
    }
    if (url.pathname === invoicePath) return route.fulfill({ contentType: 'text/html', body: 'Local invoice stub' });
    const file = url.pathname.slice('/holiday-class/'.length) || 'index.html';
    if (!url.pathname.startsWith('/holiday-class/') || !/^(?:(?:assets|projects)\/(?:software\/)?)?[\w.-]+\.(html|js|css|webp|woff2)$/.test(file)) {
      errors.push('Unexpected path: ' + url.pathname);
      return route.abort();
    }
    if (file === 'daftar.html' && state.blockPage) return route.fulfill({ status: 503, body: 'offline' });
    if (file.includes('/') && !assets) return route.abort();
    try {
      return await route.fulfill({ path: path.join(file.includes('/') ? assets : root, file) });
    } catch (error) {
      errors.push(file + ' ' + error.message);
      return route.abort();
    }
  });
  const page = await context.newPage();
  const calls = [];
  await page.exposeFunction('captureQA', ({ args, access, href, referrer, fields }) => {
    if (access || fields || referrer || ![home + 'pixel-v1.html?view=landing', home + 'pixel-v1.html?view=registration'].includes(href)) {
      errors.push('Pixel can access form data, a referrer or an unapproved URL');
    }
    calls.push(args);
  });
  page.setDefaultTimeout(5500);
  page.on('pageerror', error => errors.push(name + ': ' + error.message));
  await page.clock.setFixedTime(new Date(now));
  if (denied) await page.addInitScript(() => localStorage.setItem('clevio-holiday-analytics', 'no'));
  const events = async () => {
    // The Pixel runs in an opaque frame. Allow its message turn to complete.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const tracked = calls.filter(call => call[0] === 'trackSingle' || call[0] === 'track');
    for (const call of tracked) {
      assert.deepEqual(call.slice(0, 2), ['trackSingle', pixel]);
      assert.doesNotMatch(JSON.stringify(call), /081234|Anak QA|Orang Tua|private-qa|utm_|qa-click|holiday\.test|HC-2627|phone|fbclid/i);
    }
    return tracked;
  };
  const expectEvents = async (...names) => {
    for (let attempt = 0; attempt < 30 && calls.filter(call => call[0] === 'trackSingle').length < names.length; attempt++) await page.waitForTimeout(30);
    assert.deepEqual((await events()).map(call => call[2]), names, name);
  };
  const shot = async (file, fullPage = false) => {
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'overflow ' + file);
    assert.equal(await page.evaluate(() => {
      const ids = Array.from(document.querySelectorAll('[id]'), e => e.id);
      return ids.length - new Set(ids).size;
    }), 0, 'duplicate DOM ids');
    if (out) await page.screenshot({ path: path.join(out, file + '.png'), fullPage });
  };
  const go = async (suffix = direct) => {
    await page.goto(home + suffix);
    await page.locator('#registration-grade').waitFor();
    assert.equal(page.url(), home + suffix);
    assert.equal(await page.locator('dialog[open], #landing-page').count(), 0);
  };
  const fill = async () => {
    await page.click('#registration-next');
    await page.fill('[name="studentName"]', 'Anak QA');
    await page.fill('[name="parentName"]', 'Orang Tua QA');
    await page.fill('[name="phone"]', '081234567890');
  };
  const submit = async () => {
    await page.check('[name="consent"]');
    await page.click('#registration-submit');
  };
  try {
    await run({ page, context, state, go, fill, submit, shot, events, expectEvents });
    assert.deepEqual(errors, []);
    report.scenarios.push(name);
  } catch (error) {
    console.error(name, errors);
    throw error;
  } finally { await context.close(); }
}

try {
  for (const [width, height] of [[320, 700], [360, 800], [390, 844], [430, 932], [768, 1024], [1280, 800], [1440, 960]]) {
    await scenario('responsive ' + width, async ({ page, state, go, shot, expectEvents }) => {
      await page.goto(home);
      await page.locator('.batch-button').first().waitFor();
      assert.equal(await page.locator('.batch-button').count(), 3);
      assert.equal(await page.locator('.level-card').count(), 3);
      assert.equal(await page.locator('#holiday-registration, #registration-dialog, [data-holiday-register]').count(), 0);
      assert.equal(await page.locator('body').innerText().then(s => s.includes('Daftar sekarang')), false);
      assert.equal(await page.locator('.brand').evaluate(el => {
        const cta = document.querySelector('.nav-cta').getBoundingClientRect();
        return el.getBoundingClientRect().bottom >= cta.top;
      }), true, 'header wrapped');
      if (assets) {
        await page.evaluate(async () => {
          const images = [...document.querySelectorAll('img')];
          images.forEach(img => img.loading = 'eager');
          await Promise.all(images.map(img => img.decode()));
        });
      }
      await shot('landing-' + width);
      if (out) await page.locator('.brand img').screenshot({ path: path.join(out, 'logo-' + width + '.png') });
      await shot('full-' + width, true);
      await expectEvents('PageView');
      await go();
      assert.equal(await page.inputValue('[name="program-0"]'), '1');
      assert.equal(await page.inputValue('[name="batch-0"]'), '4');
      assert.equal(await page.innerText('#registration-estimate'), 'Rp425.000');
      await shot('form-' + width, true);
      await page.click('#registration-next');
      assert.equal(await page.locator('#registration-submit').getAttribute('aria-describedby'), 'invoice-notice');
      assert.match(await page.innerText('#invoice-notice'), /Daftar.*invoice.*WhatsApp/);
      await shot('contact-' + width, true);
      await expectEvents('PageView', 'PageView');
      assert.equal(state.posts.length, 0);
      report.screens.push(width);
    }, { width, height });
  }

  for (const width of [390, 1280]) {
    await scenario('WA and navigation ' + width, async ({ page, state, shot, events, expectEvents }) => {
      await page.goto(home + '?utm_source=facebook&fbclid=qa-click');
      await page.locator('.batch-button').first().waitFor();
      const all = await page.locator('a[data-whatsapp]').evaluateAll(nodes => nodes.map(n => n.dataset.whatsapp));
      assert.deepEqual(all.sort(), ['batch', 'footer', 'gallery', 'header', 'hero', 'schedule']);
      for (const name of ['program', 'jadwal', 'harga', 'faq']) {
        await page.locator('nav a[href="#' + name + '"]').click();
        assert.ok(page.url().endsWith('#' + name));
        const target = await page.locator('#' + name).boundingBox();
        assert.ok(target.y >= 0 && target.y < 844, 'section navigation ' + name);
      }
      await page.locator('summary').first().click();
      if (width === 390) {
        for (const id of ['innovator', 'creator', 'explorer']) {
          await page.locator('.grade-shortcuts a[href="#' + id + '"]').tap();
          assert.equal(await page.locator('#' + id).evaluate(el => el.matches(':target')), true);
        }
      }
      await page.evaluate(() => {
        document.dispatchEvent(new CustomEvent('clevio:holiday-class', { detail: { name: 'whatsapp_click' } }));
        document.dispatchEvent(new CustomEvent('clevio:holiday-class', { detail: { name: 'registration_completed', eventId: crypto.randomUUID() } }));
        const anchor = document.querySelector('[data-whatsapp="hero"]');
        document.addEventListener('click', e => e.preventDefault(), { once: true });
        anchor.click();
        const copy = anchor.cloneNode(true);
        copy.removeAttribute('href');
        document.body.appendChild(copy);
        copy.click();
        copy.remove();
      });
      await expectEvents('PageView');
      assert.equal(state.wa, 0);
      const activate = async position => {
        const anchor = page.locator('[data-whatsapp="' + position + '"]');
        assert.equal(await anchor.getAttribute('href'), whatsappUrl);
        const before = (await events()).length;
        const popup = page.waitForEvent('popup');
        if (width === 390) await anchor.locator('svg').tap();
        else if (position === 'hero') await anchor.press('Enter');
        else await anchor.click();
        const tab = await popup;
        await tab.waitForLoadState();
        assert.equal(tab.url(), whatsappUrl);
        await tab.close();
        const tracked = await events();
        assert.equal(tracked.length, before + 1);
        assert.deepEqual(tracked.at(-1), ['trackSingle', pixel, 'Contact',
          { contact_method: 'whatsapp', content_name: 'Holiday Class', cta_position: position }]);
        report.intents.push(width + '/' + position);
      };
      await activate('header');
      await activate('hero');
      await activate('batch');
      await page.locator('.batch-button').first().click();
      await page.selectOption('#level', '1');
      await page.selectOption('#batch', '4');
      assert.match(await page.innerText('#programs'), /GDevelop\s+11.30 WIB/);
      if (out) await page.waitForTimeout(250); // let the native touch highlight fade in the screenshot
      await shot('schedule-' + width);
      await activate('schedule');
      await page.locator('#schedule-dialog .close-dialog').click();
      await page.locator('.preview-button').first().click();
      await page.locator('#project-tabs button').last().click();
      assert.match(await page.innerText('#project-cards'), /Jadwal Sekolah Otomatis/);
      if (assets) await page.locator('#project-cards img').evaluateAll(images => Promise.all(images.map(img => img.decode())));
      await shot('gallery-' + width);
      await activate('gallery');
      await page.click('#pick-level');
      assert.equal(await page.inputValue('#level'), '2');
      await page.locator('#schedule-dialog .close-dialog').click();
      await activate('footer');
      await expectEvents('PageView', ...Array(6).fill('Contact'));
      assert.equal(state.wa, 6);
      assert.equal(state.posts.length, 0);
      await page.click('[data-measurement-settings]');
      await page.click('[data-measurement-deny]');
      const popup = page.waitForEvent('popup');
      await page.click('[data-whatsapp="header"]');
      await (await popup).close();
      await page.click('[data-measurement-settings]');
      await page.click('[data-measurement-allow]');
      await expectEvents('PageView', ...Array(6).fill('Contact'));
      await activate('header');
      assert.equal(state.runtime, 2);
    }, { width, height: 844 });
  }

  await scenario('legacy hash, back, query, standalone and expired prefill', async ({ page, go, state, expectEvents }) => {
    await page.goto(home + '#jadwal');
    await page.locator('.batch-button').first().waitFor();
    await expectEvents('PageView');
    await page.evaluate(() => { location.hash = 'daftar'; });
    await page.locator('#registration-grade').waitFor();
    assert.equal(page.url(), home + '#daftar');
    await expectEvents('PageView', 'PageView');
    await page.goBack();
    await page.locator('#hero-title').waitFor();
    assert.equal(page.url(), home + '#jadwal');
    await expectEvents('PageView', 'PageView', 'PageView');
    await go('?daftar=1');
    await expectEvents(...Array(4).fill('PageView'));
    assert.equal(await page.inputValue('#registration-grade'), '');
    await go('daftar.html?kelas=4&program=0&batch=0');
    await expectEvents(...Array(5).fill('PageView'));
    assert.equal(await page.inputValue('#registration-grade'), '4');
    assert.equal(await page.inputValue('[name="program-0"]'), '0');
    assert.equal(await page.inputValue('[name="batch-0"]'), '');
    assert.match(await page.innerText('#registration-error'), /tutup/);
    await go('?kelas=13&program=200&batch=100#daftar');
    await expectEvents(...Array(6).fill('PageView'));
    assert.equal(await page.inputValue('#registration-grade'), '');
    await page.click('.return-link');
    await page.locator('#hero-title').waitFor();
    assert.equal(page.url(), home);
    await expectEvents(...Array(7).fill('PageView'));
    assert.equal(state.posts.length, 0);
  });

  await scenario('registration page load failure preserves the link choices', async ({ page, state }) => {
    state.blockPage = true;
    await page.goto(home + direct);
    await page.getByText('Formulir belum dapat dimuat.').waitFor();
    state.blockPage = false;
    await page.click('#registration-loading a');
    await page.locator('#registration-grade').waitFor();
    assert.equal(await page.inputValue('[name="batch-0"]'), '4');
  });

  await scenario('validated order, double submit, attribution and a single canonical event', async ({ page, state, go, fill, submit, events, expectEvents }) => {
    await page.goto(home + '?utm_source=facebook&utm_campaign=qa&fbclid=qa-click&phone=081234567890');
    await expectEvents('PageView');
    await go();
    await fill();
    await page.click('#registration-submit');
    assert.ok(await page.locator('[name="consent"]').evaluate(el => el.validity.valueMissing));
    assert.equal(state.posts.length, 0);
    await expectEvents('PageView', 'PageView');
    await page.click('#registration-back');
    assert.equal(await page.inputValue('[name="batch-0"]'), '4');
    await page.click('#registration-next');
    let release;
    state.hold = new Promise(resolve => { release = resolve; });
    await submit();
    await page.waitForFunction(() => document.querySelector('#registration-submit').disabled);
    await page.evaluate(() => document.querySelector('#holiday-registration').requestSubmit());
    release();
    await page.waitForURL(invoiceUrl);
    assert.equal(state.posts.length, 1);
    const body = state.posts[0];
    assert.equal(body.consent, true);
    assert.equal(body.adMeasurement, true);
    assert.equal(body.schoolGrade, 6);
    assert.equal(body.studentName, 'Anak QA');
    assert.equal(body.parentName, 'Orang Tua QA');
    assert.equal(body.phone, '081234567890');
    assert.deepEqual(body.selections, [{ program: 1, batch: 4 }]);
    assert.equal(body.attribution.utm_source, 'facebook');
    assert.equal(body.attribution.fbclid, 'qa-click');
    assert.ok(!('email' in body || 'phone' in body.attribution));
    assert.notEqual(body.id, eventId);
    await expectEvents('PageView', 'PageView', 'CompleteRegistration');
    assert.deepEqual((await events()).at(-1), ['trackSingle', pixel, 'CompleteRegistration', {}, { eventID: eventId }]);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('clevio-holiday-registration:' + location.pathname)), null);
    await go();
    await fill();
    await submit();
    await page.waitForURL(invoiceUrl);
    await expectEvents('PageView', 'PageView', 'CompleteRegistration', 'PageView');
  });

  await scenario('failed response, invalid invoice and same-ID retry', async ({ page, state, go, fill, submit, expectEvents }) => {
    await go();
    await fill();
    state.failure = true;
    await submit();
    await page.locator('#registration-error').waitFor();
    await expectEvents('PageView');
    state.failure = false;
    state.reply.invoiceUrl = 'https://example.invalid/invoice/' + invoiceNumber;
    await submit();
    await page.getByText('Link invoice belum tersedia.').waitFor();
    await expectEvents('PageView');
    state.reply.invoiceUrl = invoiceUrl;
    await submit();
    await page.waitForURL(invoiceUrl);
    assert.equal(state.posts.length, 3);
    assert.equal(new Set(state.posts.map(p => p.id)).size, 1);
    await expectEvents('PageView', 'CompleteRegistration');
  });

  await scenario('returning order can reopen or edit without a conversion', async ({ page, state, go, fill, submit, expectEvents }) => {
    state.reply.reused = true;
    await go();
    await fill();
    await submit();
    await page.locator('#registration-reuse-edit').waitFor();
    assert.equal(await page.getAttribute('#registration-invoice-link', 'href'), invoiceUrl);
    await expectEvents('PageView');
    await page.click('#registration-reuse-edit');
    await page.selectOption('[name="batch-0"]', '5');
    state.reply.reused = false;
    await page.click('#registration-next');
    await submit();
    await page.waitForURL(invoiceUrl);
    assert.notEqual(state.posts[0].id, state.posts[1].id);
    await expectEvents('PageView', 'CompleteRegistration');
  });

  await scenario('opt-out does not block registration or send a conversion', async ({ page, state, go, fill, submit, expectEvents }) => {
    await go();
    await fill();
    await submit();
    await page.waitForURL(invoiceUrl);
    assert.equal(state.runtime, 0);
    assert.equal(state.posts[0].adMeasurement, false);
    assert.deepEqual(state.posts[0].attribution, {});
    await expectEvents();
  }, { denied: true });

  await scenario('blocked runtime hands off only the canonical UUID to the invoice', async ({ page, state, go, fill, submit, expectEvents }) => {
    state.blockPixel = true;
    await go();
    await fill();
    await submit();
    await page.waitForURL(invoiceUrl);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('clevio-holiday-registration:' + location.pathname)), eventId);
    await expectEvents();
  });

  await scenario('no valid conversion ID does not block a successful invoice', async ({ page, state, go, fill, submit, expectEvents }) => {
    state.reply.eventId = 'invalid';
    await go();
    await fill();
    await submit();
    await page.waitForURL(invoiceUrl);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('clevio-holiday-registration:' + location.pathname)), null);
    await expectEvents('PageView');
  });

  await scenario('all programmes, bundle conflict, platform fee and order payload', async ({ page, state, go, fill, submit, shot, expectEvents }) => {
    await go('?daftar=1');
    for (const level of holidayLevels) {
      await page.selectOption('#registration-grade', String(level.minGrade));
      for (const [program, [name, ...times]] of level.programs.entries()) {
        await page.selectOption('[name="program-0"]', String(program));
        const options = await page.locator('[name="batch-0"] option').evaluateAll(items => items.slice(1).map(o => [o.value, o.text]));
        assert.deepEqual(options, [4, 5, 6].map(i => [String(i), holidayBatches[i].label + ' · ' + times[i] + ' WIB']), name);
      }
    }
    const pick = (field, value) => page.selectOption('[name="' + field + '"]', String(value));
    await pick('program-0', 0);
    await pick('batch-0', 5);
    await page.click('#registration-next');
    assert.equal(await page.isVisible('#registration-contact'), false);
    await page.check('input[value="own"]');
    assert.equal(await page.innerText('#registration-estimate'), 'Rp500.000');
    assert.match(await page.innerText('#bundle-headline'), /Rp1.300.000/);
    assert.match(await page.innerText('#bundle-detail'), /Rp1.500.000/);
    await page.check('input[value="clevio"]');
    assert.equal(await page.innerText('#registration-estimate'), 'Rp700.000');
    assert.match(await page.innerText('#bundle-headline'), /Rp1.500.000/);
    assert.match(await page.innerText('#bundle-detail'), /termasuk akses Open Code/);
    await page.click('#bundle-toggle');
    assert.equal(await page.innerText('#registration-estimate'), 'Rp1.500.000');
    assert.equal(await page.locator('[name="program-1"] option[value="0"]').evaluate(option => option.disabled), true);
    await pick('program-1', 1);
    assert.equal(await page.locator('[name="batch-1"] option[value="5"]').evaluate(option => option.disabled), true);
    await pick('batch-1', 4);
    await pick('program-2', 2);
    await pick('batch-2', 6);
    await page.check('input[value="own"]');
    assert.equal(await page.innerText('#registration-estimate'), 'Rp1.300.000');
    await page.check('input[value="clevio"]');
    await shot('bundle-390', true);
    await fill();
    assert.equal(await page.innerText('#registration-total'), 'Rp1.500.000');
    assert.equal(await page.locator('#registration-summary-items li').count(), 4);
    await submit();
    await page.waitForURL(invoiceUrl);
    assert.deepEqual(state.posts[0].selections, [{ program: 0, batch: 5 }, { program: 1, batch: 4 }, { program: 2, batch: 6 }]);
    assert.equal(state.posts[0].platform, 'clevio');
    await expectEvents('PageView', 'CompleteRegistration');
  });

  await scenario('live v8 promotion only for a matching campaign and eligible selection', async ({ page, state, go }) => {
    state.catalogue = { ...catalogue, promo: { active: true, amount: 50000, label: 'QA', utmSource: 'ftc', utmCampaign: 'ftc_holiday', maxSelections: 1 } };
    await go();
    assert.equal(await page.innerText('#registration-estimate'), 'Rp425.000');
    await go(direct + '&utm_source=ftc&utm_campaign=ftc_holiday');
    assert.match(await page.innerText('#registration-estimate'), /Rp375.000/);
    await page.click('#bundle-toggle');
    assert.equal(await page.innerText('#registration-estimate'), 'Rp1.100.000');
  });

  await scenario('H-1 WIB closure while filling contact details', async ({ page, state, go, fill, submit, expectEvents }) => {
    await go();
    await fill();
    await page.clock.setFixedTime(new Date('2026-12-27T17:00:00Z'));
    await submit();
    await page.locator('#registration-schedule').waitFor();
    assert.equal(await page.inputValue('[name="batch-0"]'), '');
    assert.equal(await page.locator('[name="batch-0"] option[value="4"]').count(), 0);
    assert.equal(state.posts.length, 0);
    await expectEvents('PageView');
  }, { now: '2026-12-27T16:59:59Z' });

  await scenario('all batches closed', async ({ page, state, expectEvents }) => {
    await page.goto(home);
    await page.getByText(/Belum ada batch/).waitFor();
    assert.equal(await page.locator('.batch-button').count(), 0);
    assert.equal(await page.isVisible('[data-whatsapp="batch"]'), true);
    await expectEvents('PageView');
    await page.goto(home + direct);
    await page.getByText(/Belum ada batch/).waitFor();
    assert.equal(await page.isVisible('#holiday-registration'), false);
    assert.equal(state.posts.length, 0);
    await expectEvents('PageView', 'PageView');
  }, { now: '2027-01-06T17:00:00Z' });

  await scenario('catalogue offline, retry and no duplicate listeners', async ({ page, state, expectEvents }) => {
    state.offline = true;
    await page.goto(home);
    await page.locator('#catalogue-retry').waitFor();
    assert.equal(await page.locator('.level-card').count(), 3);
    state.offline = false;
    await page.click('#catalogue-retry');
    await page.locator('.batch-button').first().waitFor();
    assert.equal(await page.locator('#price-rows tr').count(), 3);
    await expectEvents('PageView');
    state.offline = true;
    await page.goto(home + direct);
    await page.locator('#registration-retry').waitFor();
    state.offline = false;
    await page.click('#registration-retry');
    await page.locator('#registration-grade').waitFor();
    assert.equal(await page.inputValue('[name="batch-0"]'), '4');
    await expectEvents('PageView', 'PageView');
  });

  await scenario('an expired schedule cannot silently change to another batch', async ({ page, expectEvents }) => {
    await page.goto(home);
    const first = page.locator('.batch-button').first();
    await first.waitFor();
    await first.press('Enter');
    await page.waitForSelector('#schedule-dialog[open]');
    await page.keyboard.press('Escape');
    assert.ok(await first.evaluate(button => document.activeElement === button));
    await page.clock.setFixedTime(new Date('2026-12-27T17:00:00Z'));
    await first.press('Enter');
    assert.equal(await page.isVisible('#schedule-dialog'), false);
    assert.match(await page.innerText('#batch-status'), /sudah tutup/);
    assert.equal(await page.locator('.batch-button').count(), 2);
    await expectEvents('PageView');
  });

  await scenario('last batch cannot be sold as an impossible package', async ({ page, go }) => {
    await page.goto(home);
    await page.locator('.batch-button').first().waitFor();
    assert.equal(await page.locator('.batch-button').count(), 1);
    assert.deepEqual(await page.locator('#price-rows td:last-child').allTextContents(), ['—', '—', '—']);
    assert.match(await page.innerText('#bundle-terms'), /belum tersedia/);
    for (const grade of [1, 4, 7]) {
      await go('?daftar=1&kelas=' + grade + '&program=0&batch=6');
      assert.equal(await page.isVisible('#bundle-toggle'), false);
      assert.equal(await page.inputValue('[name="batch-0"]'), '6');
    }
  }, { now: '2027-01-04T04:00:00Z' });

  await scenario('revoking in a second tab stops the open order and removes the frame', async ({ page, context, go, fill, submit, state, expectEvents }) => {
    await go();
    await fill();
    await expectEvents('PageView');
    const other = await context.newPage();
    await other.exposeFunction('captureQA', () => {});
    await other.goto(home);
    await other.click('[data-measurement-settings]');
    await other.click('[data-measurement-deny]');
    await page.waitForFunction(() => !window.clevioHolidayMeasurementEnabled() && !document.querySelector('iframe'));
    await other.close();
    await submit();
    await page.waitForURL(invoiceUrl);
    assert.equal(state.posts[0].adMeasurement, false);
    await expectEvents('PageView');
  });

  await scenario('storage disabled permits registration without ad tracking', async ({ page, state, go, fill, submit, expectEvents }) => {
    await page.addInitScript(() => {
      for (const property of ['localStorage', 'sessionStorage']) {
        Object.defineProperty(window, property, { get() { throw new DOMException('blocked', 'SecurityError'); } });
      }
    });
    await go();
    await fill();
    await submit();
    await page.waitForURL(invoiceUrl);
    assert.equal(state.runtime, 0);
    assert.equal(state.posts[0].adMeasurement, false);
    await expectEvents();
  });


  if (out) await fs.writeFile(path.join(out, 'landing-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally { await browser.close(); }
