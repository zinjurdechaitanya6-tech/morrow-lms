import { expect, test } from '@playwright/test';

const LEARNER_EMAIL = process.env.E2E_LEARNER_EMAIL || 'u2@morrow.local';
const LEARNER_PASSWORD = process.env.E2E_LEARNER_PASSWORD || 'morrow-dev-seed-password';
const API_URL = process.env.E2E_API_URL || 'http://localhost:4000/api/v1';

test('seeded learner login -> enroll -> watch/complete lesson -> pass quiz -> certificate', async ({
  page,
  request,
}) => {
  // 1. Login via UI
  await page.goto('/login');
  await page.getByPlaceholder('demo@morrow.local').fill(LEARNER_EMAIL);
  await page.getByPlaceholder('••••••••').fill(LEARNER_PASSWORD);
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/$/);

  // 2. Navigate to course c1 and enroll (or continue if already enrolled)
  await page.goto('/courses/c1');
  const enrollButton = page.getByRole('button', { name: /enroll & start learning/i });
  const continueLink = page.getByRole('link', { name: /continue learning/i });
  await expect(enrollButton.or(continueLink)).toBeVisible();
  if (await enrollButton.isVisible()) {
    await enrollButton.click();
  } else {
    await continueLink.click();
  }
  await expect(page).toHaveURL(/\/learn\/c1/);

  // 3. Verify 5s video 90% threshold (5s) and submit WATCH >= 90% of c1-l1 via POST /progress/events
  const token = await page.evaluate(() => localStorage.getItem('morrow_access_token'));
  expect(token).toBeTruthy();

  const watchRes = await request.post(`${API_URL}/progress/events`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      courseId: 'c1',
      lessonId: 'c1-l1',
      eventType: 'WATCH',
      watchedSeconds: 5,
    },
  });
  expect(watchRes.ok()).toBeTruthy();

  await page.reload();
  await page.getByLabel('Give the viewer a clear place to begin').check();
  await page.getByRole('button', { name: /submit quiz/i }).click();

  // 4. Complete TEXT lesson 2
  await page.getByRole('button', { name: /2\.\s*field notes/i }).click();
  const markCompleteBtn = page.getByRole('button', { name: /mark lesson complete/i });
  const certLink = page.getByRole('link', { name: /view certificate/i });
  await expect(markCompleteBtn.or(certLink)).toBeVisible();
  if (await markCompleteBtn.isVisible()) {
    await markCompleteBtn.click();
  }

  // 5. Verify certificate persists across /learn/c1 reload and is viewable on /certificates/[id]
  await expect(certLink).toBeVisible();
  await page.reload();
  await expect(certLink).toBeVisible();
  await certLink.click();
  await expect(page).toHaveURL(/\/certificates\//);
  await expect(page.getByRole('heading', { name: /the art of visual storytelling/i })).toBeVisible();
});
