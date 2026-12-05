// Real static form with local API/Pixel stubs. No participant, payment or message is created.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { holidayBatches,holidayLevels,holidayPlatformFee,holidaySessionMinutes } from '../src/lib/holidayClass.ts';
const root=path.join(process.cwd(),'ops/holiday-landing');
const eventId='00000000-0000-4000-8000-000000000092';
let reused=false,body,promoActive=true;
const server=http.createServer(async(req,res)=>{
  const u=new URL(req.url,'http://localhost:3211');
  if(u.pathname==='/api/holiday-class/registration') {
    res.setHeader('Content-Type','application/json');
    if(req.method==='POST') {
      let raw='';for await(const part of req)raw+=part;body=JSON.parse(raw);
      res.end(JSON.stringify({invoiceNumber:'HC-2627-999992',invoiceUrl:'http://localhost:3211/invoice/HC-2627-999992?t=local-qa',eventId,reused}));
    }else res.end(JSON.stringify({batches:holidayBatches,levels:holidayLevels,platformFee:holidayPlatformFee,sessionMinutes:holidaySessionMinutes,promo:{code:'ftc',label:'Promo Event FTC',amount:50000,utmSource:'ftc',utmCampaign:'ftc_holiday',maxSelections:1,active:promoActive}}));
    return;
  }
  if(u.pathname.startsWith('/invoice/')){res.end('Local invoice QA only');return;}
  const file=u.pathname==='/holiday-class/'?'index.html':path.basename(u.pathname);
  if(!['index.html','preview2-v9.css','preview2-v4.js','registration-v2.css','registration-v8.js','meta-tracking-v1.css','meta-tracking-v3.js'].includes(file)){res.statusCode=404;res.end();return;}
  res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html');
  res.end(await fs.readFile(path.join(root,file)));
});
await new Promise(resolve=>server.listen(3211,'127.0.0.1',resolve));
let browser;
try { browser=await chromium.launch({channel:'chrome',headless:true}); }
catch { browser=await chromium.launch({headless:true}); }
try {
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.route('https://connect.facebook.net/**',route=>route.fulfill({contentType:'application/javascript',body:`window.fbq.callMethod=(...args)=>{const old=JSON.parse(sessionStorage.getItem('qa-events')||'[]');old.push(args);sessionStorage.setItem('qa-events',JSON.stringify(old));};window.fbq.queue.splice(0).forEach(args=>window.fbq.callMethod(...args));`}));
  const events=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('qa-events')||'[]'));
  async function visit(url) {
    if(page.url().startsWith('http://localhost:3211/'))await page.evaluate(()=>sessionStorage.removeItem('qa-events'));
    await page.goto('http://localhost:3211/holiday-class/'+url);
    await page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('qa-events')||'[]').some(event=>event[2]==='PageView'));
  }
  async function checkDeepLink(url,{grade,program,batch}={}) {
    await visit(url);
    await page.locator('#holiday-registration').waitFor({state:'visible'});
    if(!await page.locator('#registration-dialog').evaluate(dialog=>dialog.open))throw Error('Deep link did not open registration');
    const tracked=await events();
    if(tracked.filter(event=>event[2]==='PageView').length!==1||tracked.some(event=>event[2]&&event[2]!=='PageView'))throw Error('Deep-link open changed tracking events');
    if(grade!==undefined&&await page.locator('#registration-grade').inputValue()!==grade)throw Error('Grade preselection mismatch');
    if(grade&&await page.locator('select[name="program-0"]').count()!==1)throw Error('Valid grade has no program choices');
    if(program!==undefined&&await page.locator('select[name="program-0"]').count()&&await page.locator('select[name="program-0"]').inputValue()!==program)throw Error('Program preselection mismatch');
    if(batch!==undefined&&await page.locator('select[name="batch-0"]').count()&&await page.locator('select[name="batch-0"]').inputValue()!==batch)throw Error('Batch preselection mismatch');
  }
  await visit('');
  if(await page.locator('#registration-dialog').evaluate(dialog=>dialog.open))throw Error('Plain URL opened registration');
  await checkDeepLink('?daftar=1');
  await page.getByRole('button',{name:'Tutup pendaftaran'}).click();
  if(await page.locator('#registration-dialog').evaluate(dialog=>dialog.open))throw Error('Close button did not close registration');
  await checkDeepLink('#daftar');
  await page.keyboard.press('Escape');
  if(await page.locator('#registration-dialog').evaluate(dialog=>dialog.open))throw Error('Escape did not close registration');
  await checkDeepLink('?daftar=1&kelas=1&program=0&batch=0',{grade:'1',program:'0',batch:'0'});
  await checkDeepLink('?daftar=1&kelas=1&program=999&batch=999',{grade:'1',program:'',batch:''});
  await checkDeepLink('?daftar=1&kelas=99&program=0&batch=0',{grade:'',program:'',batch:''});
  await checkDeepLink('?daftar=1&kelas=1&program=0&batch=999',{grade:'1',program:'0',batch:''});
  await checkDeepLink('?daftar=1&utm_source=ftc&utm_medium=qr&utm_campaign=ftc_holiday&kelas=1&program=0&batch=0',{grade:'1',program:'0',batch:'0'});
  const estimate=page.locator('#registration-estimate');
  if(await estimate.locator('s').textContent()!=='Rp350.000'||!((await estimate.textContent()).includes('Rp300.000'))||!((await estimate.textContent()).includes('Promo Event FTC')))throw Error('FTC estimate missing');
  await page.locator('#registration-next').click();
  if(!(await page.locator('#registration-total').textContent()).includes('Rp300.000'))throw Error('FTC contact total missing');
  await page.locator('#registration-back').click();
  await page.locator('#bundle-toggle').click();
  if(await estimate.locator('s').count()||!(await estimate.textContent()).includes('Rp900.000'))throw Error('FTC bundle was discounted');
  await checkDeepLink('?daftar=1&utm_source=other&utm_campaign=ftc_holiday&kelas=1&program=0&batch=0',{grade:'1',program:'0',batch:'0'});
  if(await estimate.locator('s').count()||await estimate.textContent()!=='Rp350.000')throw Error('Non-FTC estimate changed');
  promoActive=false;
  await checkDeepLink('?daftar=1&utm_source=ftc&utm_campaign=ftc_holiday&kelas=1&program=0&batch=0',{grade:'1',program:'0',batch:'0'});
  if(await estimate.locator('s').count()||await estimate.textContent()!=='Rp350.000')throw Error('Inactive promo estimate changed');
  promoActive=true;
  await checkDeepLink('?daftar=1&utm_source=ftc&utm_campaign=ftc_holiday&kelas=1&program=0&batch=0',{grade:'1',program:'0',batch:'0'});
  await checkDeepLink('?daftar=1&kelas=1&program=0&batch=0',{grade:'1',program:'0',batch:'0'});
  if(!(await estimate.textContent()).includes('Rp300.000'))throw Error('FTC attribution lost within tab');
  await page.evaluate(()=>localStorage.setItem('clevio-holiday-analytics','no'));
  await page.locator('#registration-next').click();
  await page.locator('[name="parentName"]').fill('Orang Tua QA');
  await page.locator('[name="studentName"]').fill('Peserta QA');
  await page.locator('[name="phone"]').fill('081234567890');
  await page.locator('[name="consent"]').check();
  await page.locator('#registration-submit').click();
  await page.waitForURL('**/invoice/**');
  if(body.adMeasurement!==false||body.attribution.utm_source!=='ftc'||body.attribution.utm_campaign!=='ftc_holiday')throw Error('FTC attribution lost when analytics declined');
  await page.evaluate(()=>localStorage.removeItem('clevio-holiday-analytics'));
  await checkDeepLink('?utm_source=fb&utm_medium=paid&utm_campaign=holiday&fbclid=TEST&daftar=1');
  await page.locator('#registration-grade').selectOption('1');
  await page.locator('select[name="program-0"]').selectOption('0');
  await page.locator('select[name="batch-0"]').selectOption('0');
  await page.locator('#registration-next').click();
  await page.locator('[name="parentName"]').fill('Orang Tua QA');
  await page.locator('[name="studentName"]').fill('Peserta QA');
  await page.locator('[name="phone"]').fill('081234567890');
  await page.locator('[name="consent"]').check();
  await page.locator('#registration-submit').click();
  await page.waitForURL('**/invoice/**');
  if(body.attribution.utm_source!=='fb'||body.attribution.utm_medium!=='paid'||body.attribution.utm_campaign!=='holiday'||body.attribution.fbclid!=='TEST'||!body.attribution.fbc?.endsWith('.TEST'))throw Error('Deep-link attribution missing from POST');
  async function fill() {
    await page.goto('http://localhost:3211/holiday-class/?utm_source=facebook&utm_campaign=qa&fbclid=qa-click');
    await page.locator('[data-holiday-register]:visible').first().click();
    await page.locator('#registration-grade').selectOption('1');
    await page.locator('select[name="program-0"]').selectOption('0');
    await page.locator('select[name="batch-0"]').selectOption('0');
    await page.locator('#registration-next').click();
    await page.locator('[name="parentName"]').fill('Orang Tua QA');
    await page.locator('[name="studentName"]').fill('Peserta QA');
    await page.locator('[name="phone"]').fill('081234567890');
    await page.locator('[name="consent"]').check();
    await page.locator('#registration-submit').click();
  }
  await fill();await page.waitForURL('**/invoice/**');
  const trackedEvents=await events();
  const registration=trackedEvents.find(e=>e[2]==='CompleteRegistration');
  if(registration?.[4]?.eventID!==eventId)throw Error('Registration event lost before redirect or used the request UUID');
  if(body.attribution.utm_source!=='facebook'||body.attribution.fbclid!=='qa-click')throw Error('Attribution missing');
  if('email' in body)throw Error('Form unexpectedly requests email');
  reused=true;await fill();await page.locator('#registration-reuse-edit').waitFor({state:'visible'});
  if(!page.url().includes('/holiday-class/'))throw Error('Duplicate order skipped the existing-invoice choice');
  await page.getByRole('link',{name:'Lanjut ke invoice sebelumnya'}).waitFor();
  await page.locator('#registration-reuse-edit').click();
  await page.locator('#registration-schedule').waitFor({state:'visible'});
  await page.locator('#bundle-toggle').click();
  await page.locator('select[name="program-1"]').selectOption('1');
  if(!await page.locator('select[name="batch-1"] option[value="0"]').evaluate(option=>option.disabled))throw Error('Overlapping batch was selectable');
  console.log(JSON.stringify({passed:true,checks:['real static form','no email field','canonical event before redirect','UTM/fbclid capture','duplicate-order choice','overlapping batch disabled','deep-link open/close','valid and invalid preselection','deep-link attribution and event parity','FTC single class and contact totals','FTC bundle and inactive fallback','FTC attribution without Meta consent or URL UTM within tab']}));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
