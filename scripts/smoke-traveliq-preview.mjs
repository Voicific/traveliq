/**
 * Local regression checks. Serve the built app on http://127.0.0.1:4173 first
 * (vite preview). All AI, lead and supplier calls are intercepted; no real
 * enquiries or chats leave this test. Optional CHROMIUM_EXECUTABLE override.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = process.env.TRAVELIQ_PREVIEW_ORIGIN || 'http://127.0.0.1:4173';
const tailwindFixture = process.env.TAILWIND_CDN_FIXTURE ? await readFile(process.env.TAILWIND_CDN_FIXTURE) : null;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  args: ['--no-sandbox'],
});
const failures = [];
const checks = [];
let backendDown = true;
let deliveryWorks = false;
let leadPosts = 0;
let newsletterPosts = 0;
const rules = {
  headers: {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': '*',
  },
};

try {
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => failures.push(e.message));
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === 'cdn.tailwindcss.com') {
      if (tailwindFixture) return route.fulfill({ contentType: 'application/javascript', body: tailwindFixture });
      return route.continue();
    }
    if (url.pathname.startsWith('/api/gemini/')) {
      if (backendDown) return route.fulfill({ status: 503, json: { error: { code: 503, message: 'Mock backend down', status: 'UNAVAILABLE' } } });
      return route.fulfill({ json: { candidates: [{ content: { role: 'model', parts: [{ text: 'Preview test reply. [Browse suppliers](/suppliers)' }] }, finishReason: 'STOP' }] } });
    }
    if (url.origin === origin) return route.continue();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, ...rules });
    if (url.pathname === '/rest/v1/suppliers') {
      return route.fulfill({ json: [
        { id: 'preview-demo', name: 'Example Demo Tours', type: 'Tour Operator', is_demo: true, is_published: true, short_description: 'Fictional example.' },
        { id: 'preview-real', name: 'Example Live Tours', type: 'Tour Operator', is_demo: false, is_published: true, short_description: 'Fictional test fixture for the live flow.' },
      ], ...rules });
    }
    if (url.hostname === 'script.google.com') {
      if (request.method() === 'POST') {
        const body = JSON.parse(request.postData() || '{}');
        if (body.action === 'addLead') {
          leadPosts++;
          if (body.payload?.lead?.type === 'Newsletter') newsletterPosts++;
          return route.fulfill({ status: 200, json: { success: deliveryWorks }, ...rules });
        }
      }
      return route.fulfill({ json: { success: true, data: [] }, ...rules });
    }
    return route.abort();
  });
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Reject all', exact: true }).click();
  const heroTitle = page.getByRole('heading', { level: 1, name: 'Your brand. Instantly available to the trade.' });
  await page.getByRole('button', { name: 'See the Live Demo' }).click();
  await page.getByRole('button', { name: 'Type a Message' }).click();
  const composer = page.getByPlaceholder('Ask a question...');
  await composer.waitFor({ state: 'visible' });
  assert.equal(await heroTitle.isVisible(), true);
  if (process.env.SMOKE_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SMOKE_SCREENSHOT_DIR + '/01-text-chat.png' });
  checks.push('Homepage → live demo → type opens chat without blanking the site');

  await composer.fill('Can agents use TravelIQ for free?');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByText('I couldn’t connect just now.', { exact: false }).waitFor();
  assert.equal(await composer.isEnabled(), true);
  checks.push('Chat service failure keeps the composer usable');

  backendDown = false;
  await composer.fill('Where is the directory?');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const goToDirectory = page.getByRole('link', { name: 'Browse suppliers', exact: true });
  await goToDirectory.waitFor();
  await goToDirectory.click();
  await page.waitForURL(origin + '/suppliers');
  checks.push('Mock chat response renders and its internal link works');

  await page.goto(origin + '/supplier/preview-demo');
  await page.getByText('Fictional supplier demo.', { exact: false }).waitFor();
  await page.getByPlaceholder('Type a message...').waitFor();
  assert.equal(leadPosts, 0);
  await page.goto(origin + '/supplier/preview-real');
  await page.getByText('Create your free agent profile once', { exact: false }).waitFor();
  checks.push('Fictional demo is ungated and creates no lead; live supplier keeps the gate');

  await page.goto(origin + '/pricing');
  for (const label of ['Tailored', 'Get in touch']) {
    assert.equal(await page.getByRole('link', { name: label, exact: true }).getAttribute('href'), 'mailto:hey@traveliq.biz');
  }
  checks.push('Pricing contact links route to the TravelIQ mailbox');

  await page.goto(origin);
  await page.getByRole('button', { name: 'Request a Supplier Demo', exact: true }).click();
  await page.getByRole('heading', { name: 'Request a Supplier Demo' }).waitFor();
  if (process.env.SMOKE_SCREENSHOT_DIR) await page.screenshot({ path: process.env.SMOKE_SCREENSHOT_DIR + '/02-supplier-demo.png' });
  await page.getByLabel('Full Name').fill('Preview Tester');
  await page.getByLabel('Email Address').fill('test@example.invalid');
  await page.getByLabel('Company / Agency').fill('Preview Only');
  await page.getByLabel('Message', { exact: true }).fill('This is a mocked smoke test.');
  await page.getByRole('button', { name: 'Request Demo', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Delivery couldn’t be confirmed.' }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Thank You!' }).count(), 0);
  deliveryWorks = true;
  await page.getByRole('button', { name: 'Request Demo', exact: true }).click();
  await page.getByRole('heading', { name: 'Thank You!' }).waitFor();
  assert.equal(newsletterPosts, 0);
  assert.equal(leadPosts, 4); // three failed attempts, then one acknowledgement
  checks.push('Demo form is separate from newsletter and shows success only on confirmed delivery');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin);
  await page.getByRole('button', { name: 'See the Live Demo' }).click();
  await page.getByRole('button', { name: 'Talk to Vee', exact: true }).click();
  await page.getByRole('button', { name: 'Type instead' }).click();
  await page.getByPlaceholder('Ask a question...').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  checks.push('Narrow viewport: unavailable audio offers working text fallback');

  assert.deepEqual(failures, [], 'Unhandled page errors');
  for (const check of checks) console.log('PASS:', check);
} catch (err) {
  for (const check of checks) console.log('PASS:', check);
  if (failures.length) console.error('Unhandled page errors:', failures);
  throw err;
} finally {
  await browser.close();
}
