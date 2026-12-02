import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { chromium } from 'playwright';

const baseURL = process.env.ROUND_FRAME_TEST_ORIGIN;
const setupLink = process.env.ROUND_FRAME_TEST_SETUP_LINK;
const ownerEmail = process.env.ROUND_FRAME_TEST_OWNER_EMAIL;
const screenshots = process.env.ROUND_FRAME_TEST_README_IMAGES;

test('owner seasons, mobile RTL, accessible effects, and a guest attempt through a season change', { skip: !baseURL || !setupLink || !ownerEmail, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.ROUND_FRAME_TEST_BROWSER });
  try {
    const owner = await browser.newContext({ baseURL, viewport: { width: 1280, height: 850 } });
    const page = await owner.newPage();
    await page.goto('/');
    await page.getByRole('heading', { name: 'Bring everyone together for a quiz.' }).waitFor();
    assert.equal(await page.locator('.site').getAttribute('data-season'), 'autumn');
    if (screenshots) await page.screenshot({ path: screenshots + '/welcome.png', fullPage: true });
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
    await page.getByRole('button', { name: 'Workspace', exact: true }).click();
    async function chooseSeason(name) {
      await page.getByRole('radio', { name }).check();
      await page.getByRole('button', { name: 'Save season' }).click();
      await page.getByText('Season saved.', { exact: true }).waitFor();
      assert.equal(await page.locator('.site').getAttribute('data-season'), name.toLowerCase());
    }
    for (const name of ['Spring', 'Summer', 'Autumn', 'Winter']) {
      await chooseSeason(name);
    }
    const options = ['Mercury', 'Venus'].map(text => ({ id: randomUUID(), text }));
    const draft = await owner.request.post('/api/admin/competitions', { headers, data: {
      title: 'General knowledge night', instructions: 'Select the correct answer', guestEntry: true, gradeIds: [],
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
    assert.equal(await mobile.locator('.site').getAttribute('data-season'), 'winter');
    assert.equal(await mobile.locator('.season-effects span:visible').count(), 12);
    await mobile.emulateMedia({ reducedMotion: 'reduce' });
    await mobile.locator('.season-effects').waitFor({ state: 'hidden' });
    await mobile.emulateMedia({ reducedMotion: 'no-preference' });
    await mobile.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await mobile.locator('.season-effects[data-paused="true"]').waitFor();
    await mobile.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const effects = mobile.getByRole('button', { name: 'Seasonal effects' });
    await effects.click();
    await mobile.reload();
    assert.equal(await effects.getAttribute('aria-pressed'), 'false');
    await effects.click();
    await mobile.getByRole('button', { name: 'العربية' }).click();
    assert.equal(await mobile.locator('html').getAttribute('dir'), 'rtl');
    await mobile.getByRole('heading', { name: 'انضم إلى هذا الاختبار' }).waitFor();
    const fits = () => mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    assert.ok(await fits(), 'Guest entry must fit within 320 px');
    if (process.env.ROUND_FRAME_TEST_SCREENSHOT) await mobile.screenshot({ path: process.env.ROUND_FRAME_TEST_SCREENSHOT });
    await mobile.getByRole('button', { name: 'English', exact: true }).click();
    await mobile.getByLabel('Display name').fill('Cedar Finch');
    await mobile.getByRole('button', { name: 'Join quiz' }).click();
    const startResponse = mobile.waitForResponse(response => response.url().endsWith('/start') && response.ok());
    await mobile.getByRole('button', { name: 'Confirm and start' }).click();
    const started = await (await startResponse).json();
    await mobile.locator('.season-effects').waitFor({ state: 'hidden' });
    await mobile.getByRole('radio', { name: 'Mercury' }).check();
    await mobile.getByText('Answer saved.', { exact: true }).waitFor();
    assert.ok(await fits(), 'The quiz must fit within 320 px');
    await chooseSeason('Spring');
    assert.equal(await mobile.locator('.site').getAttribute('data-season'), 'winter');
    assert.equal(await mobile.locator('.season-effects').isVisible(), false);
    await mobile.reload();
    assert.equal(await mobile.locator('.site').getAttribute('data-season'), 'spring');
    const resumeResponse = mobile.waitForResponse(response => response.url().endsWith('/student/attempts/' + started.id) && response.ok());
    await mobile.getByRole('button', { name: 'Continue attempt' }).click();
    assert.equal((await (await resumeResponse).json()).expiresAt, started.expiresAt);
    await mobile.locator('.season-effects[data-effect="spring"]').waitFor({ state: 'hidden' });
    await mobile.getByText('Answer saved.', { exact: true }).waitFor();
    assert.equal(await mobile.getByRole('radio', { name: 'Mercury' }).isChecked(), true);
    await mobile.getByRole('button', { name: 'Submit attempt' }).click();
    await mobile.getByRole('button', { name: 'Confirm submission' }).click();
    await mobile.getByText('Return to your quizzes to check for published results.').waitFor();

    await chooseSeason('Winter');
    const boardPath = '/api/admin/competitions/' + id + '/leaderboard';
    const settings = await owner.request.put(boardPath, {
      headers, data: { scopes: ['overall'], tiePolicy: 'SCORE_THEN_TIME' },
    });
    assert.ok(settings.ok(), await settings.text());
    const { revision } = await settings.json();
    const publish = await owner.request.post(boardPath + '/publish', { headers, data: { revision } });
    assert.ok(publish.ok(), await publish.text());
    const viewer = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
    const standings = await viewer.newPage();
    await standings.goto('/leaderboards/' + id);
    assert.equal(await standings.locator('.site').getAttribute('data-season'), 'winter');
    await standings.getByRole('cell', { name: 'Cedar Finch' }).waitFor();
    await standings.getByRole('cell', { name: '5 / 5' }).waitFor();
    if (screenshots) await standings.screenshot({ path: screenshots + '/leaderboard.png', fullPage: true, animations: 'disabled' });

    const motion = { Spring: 'petal-flutter', Summer: 'firefly-hover', Autumn: 'leaf-tumble', Winter: 'snow-drift' };
    for (const name of ['Spring', 'Summer', 'Autumn', 'Winter']) {
      await chooseSeason(name);
      await standings.goto('/leaderboards/' + id);
      assert.equal(await standings.locator('.season-effects').getAttribute('data-effect'), name.toLowerCase());
      const boardEffects = standings.getByRole('button', { name: /Seasonal effects|المؤثرات الموسمية/ });
      await boardEffects.click();
      await standings.locator('.season-effects').waitFor({ state: 'detached' });
      await standings.goto('/competitions/' + id);
      assert.equal(await boardEffects.getAttribute('aria-pressed'), 'false');
      await boardEffects.click();
      for (const [width, language] of [[1280, 'en'], [320, 'ar']]) {
        await standings.setViewportSize({ width, height: 800 });
        for (const theme of ['light', 'dark']) {
          await viewer.addCookies([
            { name: 'roundframe-theme', value: theme, url: baseURL },
            { name: 'roundframe-language', value: language, url: baseURL },
          ]);
          await standings.goto('/competitions/' + id);
          const site = standings.locator('.site');
          assert.equal(await site.getAttribute('data-season'), name.toLowerCase());
          assert.equal(await site.getAttribute('data-theme'), theme);
          assert.equal(await site.getAttribute('dir'), language === 'ar' ? 'rtl' : 'ltr');
          const animation = standings.locator('.season-effects');
          assert.equal(await animation.getAttribute('data-effect'), name.toLowerCase());
          assert.equal(await animation.getAttribute('aria-hidden'), 'true');
          assert.equal(await animation.locator('span').first().evaluate(el => getComputedStyle(el).animationName), motion[name]);
          if (width === 320) {
            assert.equal(await animation.locator('span:visible').count(), name === 'Winter' ? 12 : 9);
            await standings.emulateMedia({ reducedMotion: 'reduce' });
            await animation.waitFor({ state: 'hidden' });
            await standings.emulateMedia({ reducedMotion: 'no-preference' });
          }
          assert.ok(await standings.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
          const contrast = await site.evaluate(element => {
            const style = getComputedStyle(element);
            const luminance = name => {
              const raw = style.getPropertyValue(name).trim().slice(1);
              const hex = raw.length === 3 ? [...raw].map(character => character.repeat(2)).join('') : raw;
              const channels = hex.match(/../g).map(pair => parseInt(pair, 16) / 255)
                .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
              return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
            };
            return [['--ink', '--surface'], ['--muted', '--surface'], ['--button-ink', '--accent'], ['--focus', '--surface']]
              .map(([a, b]) => {
                const values = [luminance(a), luminance(b)].sort((left, right) => right - left);
                return (values[0] + 0.05) / (values[1] + 0.05);
              });
          });
          assert.ok(contrast.slice(0, 3).every(value => value >= 4.5), `${name} ${theme} contrast: ${contrast.join(', ')}`);
          assert.ok(contrast[3] >= 3, `${name} ${theme} focus contrast: ${contrast[3]}`);
          const field = standings.getByLabel(language === 'ar' ? 'الاسم المعروض' : 'Display name');
          await field.focus();
          assert.ok(await field.evaluate(input => input.matches(':focus-visible') && getComputedStyle(input).outlineStyle === 'solid'));
        }
      }
    }

  } finally {
    await browser.close();
  }
});
