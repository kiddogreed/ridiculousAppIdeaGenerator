const express = require('express');
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());

const SCREENSHOT_DIR = '/tmp/reddit-debug';
if (!fs.existsSync(SCREENSHOT_DIR)) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function saveDebugScreenshot(page, label) {
  try {
    const file = path.join(SCREENSHOT_DIR, `${label}-${Date.now()}.png`);
    await page.screenshot({ path: file, fullPage: true });
    console.log(`[DEBUG] Screenshot saved: ${file}`);
  } catch (e) {
    console.log('[DEBUG] Screenshot failed:', e.message);
  }
}

// Health check
app.get('/health', (req, res) => res.json({ status: 'ok' }));

// Debug: serve latest screenshot for inspection
app.get('/debug/screenshot', (req, res) => {
  const files = fs.readdirSync(SCREENSHOT_DIR).sort();
  if (!files.length) return res.status(404).json({ error: 'No screenshots yet' });
  const latest = path.join(SCREENSHOT_DIR, files[files.length - 1]);
  res.sendFile(latest);
});

app.post('/post', async (req, res) => {
  const { title, body, subreddit, username, password } = req.body;

  if (!title || !body || !subreddit || !username || !password) {
    return res.status(400).json({
      error: 'Missing fields. Required: title, body, subreddit, username, password'
    });
  }

  console.log(`[${new Date().toISOString()}] Posting to r/${subreddit} as u/${username}`);
  console.log(`Title: ${title.substring(0, 60)}...`);

  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-blink-features=AutomationControlled'
      ]
    });

    const context = await browser.newContext({
      // Realistic desktop Chrome user agent
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 800 },
      // Mask headless indicators
      extraHTTPHeaders: {
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });

    const page = await context.newPage();

    // Hide webdriver property that sites use to detect bots
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    });

    // ── Step 1: Try old.reddit.com login ──────────────────────────────
    console.log('Navigating to old.reddit.com/login ...');
    await page.goto('https://old.reddit.com/login', {
      waitUntil: 'networkidle',
      timeout: 60000
    });

    console.log('Current URL after goto:', page.url());
    await saveDebugScreenshot(page, '01-login-page');

    // Check if we got the actual old-reddit login form
    const hasOldLoginForm = await page.$('#login-main') !== null;
    console.log('Old Reddit login form present:', hasOldLoginForm);

    if (hasOldLoginForm) {
      // ── Old Reddit login (IDs are stable) ──
      await page.waitForSelector('#user_login', { timeout: 15000 });
      await page.fill('#user_login', username);
      await page.fill('#passwd_login', password);
      await saveDebugScreenshot(page, '02-filled-login');
      await page.click('#login-main button[type="submit"]');

    } else {
      // ── Fallback: new Reddit login page ──
      console.log('Old Reddit form not found. Trying new Reddit login...');
      await page.goto('https://www.reddit.com/login', {
        waitUntil: 'networkidle',
        timeout: 60000
      });
      console.log('New login URL:', page.url());
      await saveDebugScreenshot(page, '02b-new-login-page');

      // New Reddit uses input[name="username"] / input[name="password"]
      await page.waitForSelector('input[name="username"]', { timeout: 20000 });
      await page.fill('input[name="username"]', username);
      await page.fill('input[name="password"]', password);
      await saveDebugScreenshot(page, '03-filled-new-login');
      await page.click('button[type="submit"]');
    }

    // Wait for navigation away from the login page
    await page.waitForFunction(
      () => !window.location.pathname.includes('/login'),
      { timeout: 20000 }
    );
    console.log('Post-login URL:', page.url());
    await saveDebugScreenshot(page, '04-post-login');

    // Confirm logged in — old Reddit shows username in top-right
    // new Reddit shows a user avatar button
    const loggedInOld = await page.$('#header-bottom-right .user a');
    const loggedInNew = await page.$('[aria-label="Open user menu"], #USER_DROPDOWN_ID');
    if (!loggedInOld && !loggedInNew) {
      await saveDebugScreenshot(page, '05-login-failed');
      throw new Error('Login failed — username/password incorrect or Reddit blocked the login. Check /debug/screenshot.');
    }
    console.log('Login successful.');

    // ── Step 2: Navigate to submit page (old Reddit for stable form) ──
    console.log(`Navigating to old.reddit.com/r/${subreddit}/submit ...`);
    await page.goto(`https://old.reddit.com/r/${subreddit}/submit`, {
      waitUntil: 'networkidle',
      timeout: 30000
    });
    console.log('Submit page URL:', page.url());
    await saveDebugScreenshot(page, '06-submit-page');

    // Click the "text" (self) tab — selector tries multiple known variants
    const selfTabSel = [
      'a[href="#self"]',
      '.tabbedpane li.self a',
      '[data-event-action="text"]',
      'a[data-name="self"]'
    ].join(', ');
    const selfTab = await page.$(selfTabSel);
    if (selfTab) {
      await selfTab.click();
      await page.waitForTimeout(600);
      console.log('Clicked text tab.');
    } else {
      console.log('Text tab not found — form may already be in text mode.');
    }
    await saveDebugScreenshot(page, '07-text-tab');

    // ── Step 3: Fill the form ──
    await page.waitForSelector('#title', { timeout: 15000 });
    await page.fill('#title', title);

    // Body textarea — try several known selectors
    const textAreaSel = '.usertext-edit textarea, #text-desc, textarea[name="text"]';
    await page.waitForSelector(textAreaSel, { timeout: 15000 });
    await page.fill(textAreaSel, body);
    await saveDebugScreenshot(page, '08-filled-form');

    // ── Step 4: Submit ──
    console.log('Submitting post...');
    const submitSel = 'button[type="submit"].save, #submit button[type="submit"], .submit-page button[type="submit"]';
    await page.click(submitSel);
    await page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 });

    const finalUrl = page.url();
    console.log(`Post published: ${finalUrl}`);
    await saveDebugScreenshot(page, '09-success');

    return res.json({
      success: true,
      post_url: finalUrl,
      subreddit,
      title,
      posted_at: new Date().toISOString()
    });

  } catch (err) {
    console.error('Error posting to Reddit:', err.message);
    return res.status(500).json({
      success: false,
      error: err.message,
      debug_tip: 'Check container logs and GET /debug/screenshot for a screenshot of what the browser saw.'
    });
  } finally {
    if (browser) await browser.close();
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Reddit browser poster running on port ${PORT}`);
});
