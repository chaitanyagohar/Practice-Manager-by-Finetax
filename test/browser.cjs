const { chromium } = require('playwright'),
  assert = require('node:assert/strict');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const page = await b.newPage({ viewport: { width: 1440, height: 930 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(15500);
    page.on('pageerror', (e) => console.log(e.message));
    page.on('response', (r) => {
      if (r.status() >= 400) console.log(r.url(), r.status());
    });
    const issues = [];
    page.on('pageerror', (e) => issues.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 400 && !r.url().includes('time/summary')) issues.push(r.url() + ' ' + r.status());
    });
    page.on('console', (msg) => {
      if (msg.text().includes('Refused')) issues.push(msg.text());
    });
    page.on('dialog', (d) => d.accept());
    const base = 'http://127.0.0.1:' + (process.env.PORT || '3000');
    assert.equal(
      (await (await fetch(base + '/api/mode')).json()).demo,
      true,
      'Start a fresh sample practice before running UI checks',
    );
    const open = async (p) => {
      await page.goto(base + '/' + p + '.html');
      await page.waitForLoadState('networkidle');
    };
    await open('login');
    await page.waitForSelector('#samples:not([hidden])');
    await page.click('#submit');
    await page.waitForSelector('.job[data-id]').catch(async (e) => {
      console.log(page.url(), (await page.locator('body').innerText()).slice(-500), issues);
      throw e;
    });
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.jumpMenu[open]');
    await page.keyboard.press('Escape');
    for (let width of [1440, 1024, 850, 768, 390, 320]) {
      await page.setViewportSize({ width, height: width > 800 ? 930 : 844 });
      const ov = await page.evaluate(() => document.body.scrollWidth - innerWidth);
      if (ov) issues.push(['close', width, ov]);
    }
    await page.setViewportSize({ width: 1440, height: 930 });
    const [fileDownload] = await Promise.all([page.waitForEvent('download'), page.click('#register')]);
    assert.equal(
      fileDownload.suggestedFilename(),
      'duesk-register-' + (await page.inputValue('#period')) + '.csv',
    );
    assert.equal(await fileDownload.failure(), null);
    for (const k of [
      'dashboard',
      'calendar',
      'tasks',
      'clients',
      'roles',
      'users',
      'time',
      'settings',
      'documents',
      'quotations',
      'leads',
      'discussions',
      'invoices',
      'security',
      'insights',
      'requests',
      'history',
      'imports',
    ]) {
      await open(k);
      let screen = await page.locator('#pageError').allInnerTexts();
      if (screen.length) issues.push([k, screen]);
      if (k === 'leads') assert((await page.locator('#f_service option').count()) > 1);
      if (k === 'roles') {
        await page.click('#addBtn');
        await page.fill('#f_name', 'Team reviewer');
        await page.check('input[value="work.review"]');
        await page.click('#itemForm button[type=submit]');
        await page.getByText('Team reviewer', { exact: true }).waitFor();
      }
      if (!(await page.locator('nav a.active').count())) issues.push(k + ' no nav');
      await page.setViewportSize({ width: 390, height: 844 });
      const ov = await page.evaluate(() => document.body.scrollWidth - innerWidth);
      if (ov) issues.push([k, ov]);
      await page.setViewportSize({ width: 1440, height: 930 });
    }
    const csv =
      'externalId,name,owner,service,reviewer,start,day,fee,billing,request\nBOOK-101,Maple Tree,mira,Payroll,riya,2026-12,21,2500,fee,Sales register';
    const file = async (text) => {
      await page.setInputFiles('#file', {
        name: 'maple.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(text),
      });
      await page.click('#preview');
      await page.waitForSelector('#review:not([hidden])');
    };
    await file(csv + '\nBOOK-102,Maple Tree,mira,Bookkeeping,riya,2026-12,21,600,fee,Sales register');
    assert(await page.isDisabled('#commit'));

    await file(csv);
    assert(await page.isEnabled('#commit'));
    await page.click('#commit');
    await page.waitForSelector('#notice a');
    await open('clients');
    assert(await page.getByText('Maple Tree', { exact: true }).isVisible());
    await open('close');
    await page.click('#new');
    await page.waitForSelector('dialog[open]');

    await page.click('#cancel');
    await page.getByText('Nila Studio', { exact: true }).first().click();
    await page.click('[data-action="create"]');
    await page.waitForSelector('[data-action="receive"]');
    await page.fill('#note', 'Upload #1');
    await page.click('[data-action="receive"]');
    await page.getByText('The assigned owner prepares', { exact: false }).waitFor();
    await page.click('[data-view="fees"]');
    await page.click('[data-action="draft"]');
    await page.waitForSelector('#detail .next a');
    await page.click('#detail .next a');
    await page.waitForSelector('.modal-overlay.open');
    await open('close');
    await page.click('#logoutBtn');
    await page.waitForSelector('[data-who="mira"]');
    await page.click('[data-who="mira"]');
    await page.click('#submit');
    await page.waitForSelector('.job[data-id]');
    assert.equal(await page.locator('nav a[href="/invoices.html"]').count(), 0);
    assert.equal(await page.locator('nav a[href="/roles.html"]').count(), 0);
    assert(await page.isHidden('#register'));
    await page.getByText('Mango Press', { exact: true }).first().click();
    await page.fill('#note', 'Received v2');
    await page.click('[data-action="receive"]');
    await page.click('[data-action="submit"]');
    await page.locator('#detail .tag').filter({ hasText: 'In review' }).waitFor();
    await page.click('#logoutBtn');
    await page.waitForSelector('[data-who="riya"]');
    await page.click('#submit');
    await page.waitForSelector('.job[data-id]');
    await page.getByText('Mango Press', { exact: true }).first().click();
    await page.click('[data-action="approve"]');
    await page.waitForSelector('[data-action="deliver"]');
    await page.fill('#note', 'Acknowledgement 101');
    await page.click('[data-action="deliver"]');
    await page.waitForSelector('[data-action="draft"]');
    await open('close');
    await page.getByText('Nila Studio', { exact: true }).first().click();
    await page.click('#team');
    await page.waitForSelector('dialog#reassign[open]');
    await page.click('#stop');
    await open('tasks');
    await page.click('#addBtn');
    await page.fill('#f_title', 'Pilot task');
    await page.fill('#f_due', '2027-01-31');
    await page.selectOption('#f_recurrence', 'Monthly');
    await page.click('#taskForm button[type=submit]');
    await page.getByText('Pilot task', { exact: true }).waitFor();
    await open('requests');
    await page.locator('[data-key="link"]').first().click();
    await page.waitForSelector('#share:not([hidden])');
    const link = await page.inputValue('#link');
    const portal = await b.newPage({ viewport: { width: 390, height: 844 } });
    await portal.goto(link);
    await portal.waitForSelector('#send:not([hidden])');
    assert(!portal.url().includes('#'));
    assert.equal(await portal.evaluate(() => document.body.scrollWidth - innerWidth), 0);
    await portal.setInputFiles('#upload', {
      name: 'sales.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('item,qty\\nPaper,5'),
    });
    await portal.click('#send button');
    await portal.getByText('Document received.').waitFor();
    await portal.close();
    await page.click('#refresh');
    await page.getByText('Check file', { exact: true }).first().waitFor();
    await open('insights');
    await page.waitForSelector('#score article');
    await page.fill('#cost', '450');
    await page.click('#assumptions button');
    await page.waitForSelector('#assumptions button:enabled');
    await open('history');
    const fixture = require('node:fs')
      .readFileSync('public/history-template.csv', 'utf8')
      .replaceAll('OD-101', 'BOOK-101')
      .replaceAll('OD-102', 'BOOK-101')
      .replace('aarav', 'mira');
    await page.setInputFiles('#csv', { name: 'old.csv', mimeType: 'text/csv', buffer: Buffer.from(fixture) });
    await page.click('#preview');
    await page.waitForSelector('#apply:not([hidden])');
    await page.click('#apply');
    await page.getByText('History imported.', { exact: false }).waitFor();
    console.log('Client upload, staff retrieval link, practice insights and reviewed history import passed');
    console.log(
      'Validated preview and duplicate blocking, import, task creation, service recovery, reassignment dialog, invoice draft link, role creation and staff-to-partner approval',
    );
    await open('security');
    await page.fill('#password', 'sample-only-2026');
    await page.click('#save');
    await page.waitForSelector('#scan:not([hidden])');
    const seed = await page.locator('#secret').textContent();
    const code = new (require('otpauth').TOTP)({ secret: seed }).generate();
    await page.fill('#code', code);
    await page.click('#save');
    await page.waitForSelector('#codes p');
    const recovery = await page.locator('#codes p').first().textContent();
    await page.click('#logoutBtn');
    await page.waitForSelector('#samples:not([hidden])');
    await page.click('#submit');
    await page.waitForSelector('#factor:not([hidden])');
    await page.fill('input[name="code"]', recovery);
    await page.click('#submit');
    await page.waitForSelector('.job[data-id]');
    console.log('Authenticator enrollment and new login with one-time recovery passed');
    assert.deepEqual(issues, []);
    console.log('21 pages and six month-close viewport checks passed');
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.log(e);
  process.exitCode = 1;
});
