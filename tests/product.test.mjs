import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { chromium } from 'playwright';

const baseURL = process.env.ROUND_FRAME_TEST_ORIGIN;
const setupLink = process.env.ROUND_FRAME_TEST_SETUP_LINK;
const ownerEmail = process.env.ROUND_FRAME_TEST_OWNER_EMAIL;

test('mobile RTL and desktop dark mode, owner setup, guest save and reload', { skip: !baseURL || !setupLink || !ownerEmail, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.ROUND_FRAME_TEST_BROWSER });
  try {
    const owner = await browser.newContext({ baseURL, viewport: { width: 1280, height: 850 } });
    const page = await owner.newPage();
    await page.goto('/');
    await page.getByRole('heading', { name: 'Run a quiz. See how everyone did.' }).waitFor();
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await page.reload();
    assert.equal(await page.locator('.site').getAttribute('data-theme'), 'dark');
    await page.goto(setupLink);
    await page.getByLabel('Email address').fill(ownerEmail);
    await page.locator('#entry-password').fill('Synthetic owner passphrase');
    await page.getByLabel('Confirm Password').fill('Synthetic owner passphrase');
    await page.getByRole('button', { name: 'Save and sign in' }).click();
    await page.getByRole('button', { name: 'People and cohorts' }).waitFor();
    const workspace = await page.getByLabel('Current workspace').inputValue();
    const headers = { Origin: baseURL, 'x-competition-group': workspace };
    const options = ['Mercury', 'Venus'].map(text => ({ id: randomUUID(), text }));
    const draft = await owner.request.post('/api/admin/competitions', { headers, data: {
      title: 'Browser quiz fixture', instructions: 'Select the correct answer', guestEntry: true, gradeIds: [],
      opensAt: new Date(Date.now() - 60000).toISOString(), closesAt: new Date(Date.now() + 600000).toISOString(),
      durationMinutes: 5, questions: [{
        id: randomUUID(), text: 'Closest planet to the Sun?', points: 5, type: 'MCQ', difficulty: 'EASY',
        sortingMode: 'PARTIAL', items: options, correctOrder: [options[0].id],
      }],
    } });
    assert.ok(draft.ok(), await draft.text());
    const { id } = await draft.json();
    const activation = await owner.request.post('/api/admin/competitions/' + id + '/activate', { headers, data: {} });
    assert.ok(activation.ok(), await activation.text());

    const guest = await browser.newContext({ baseURL, viewport: { width: 320, height: 750 }, isMobile: true, hasTouch: true });
    const mobile = await guest.newPage();
    await mobile.goto('/competitions/' + id);
    await mobile.getByRole('button', { name: 'العربية' }).click();
    assert.equal(await mobile.locator('html').getAttribute('dir'), 'rtl');
    await mobile.getByRole('heading', { name: 'انضم إلى هذا الاختبار' }).waitFor();
    const fits = () => mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    assert.ok(await fits(), 'Guest entry must fit within 320 px');
    if (process.env.ROUND_FRAME_TEST_SCREENSHOT) await mobile.screenshot({ path: process.env.ROUND_FRAME_TEST_SCREENSHOT });
    await mobile.getByRole('button', { name: 'English', exact: true }).click();
    await mobile.getByLabel('Display name').fill('Browser Guest');
    await mobile.getByRole('button', { name: 'Join quiz' }).click();
    await mobile.getByRole('button', { name: 'Confirm and start' }).click();
    await mobile.getByRole('radio', { name: 'Mercury' }).check();
    await mobile.getByText('Answer saved.', { exact: true }).waitFor();
    assert.ok(await fits(), 'The quiz must fit within 320 px');
    await mobile.reload();
    await mobile.getByRole('button', { name: 'Continue attempt' }).click();
    await mobile.getByText('Answer saved.', { exact: true }).waitFor();
    assert.equal(await mobile.getByRole('radio', { name: 'Mercury' }).isChecked(), true);
    await mobile.getByRole('button', { name: 'Submit attempt' }).click();
    await mobile.getByRole('button', { name: 'Confirm submission' }).click();
    await mobile.getByText('Return to your quizzes to check for published results.').waitFor();
  } finally {
    await browser.close();
  }
});
