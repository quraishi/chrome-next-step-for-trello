// Create a Trello test account using yopmail
const { chromium } = require('playwright')
const { URL } = require('url')

const HEADLESS_SHELL = '/root/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell'
const proxyUrl = process.env.HTTP_PROXY || process.env.http_proxy || ''
let proxyConfig
if (proxyUrl) {
  const parsed = new URL(proxyUrl)
  proxyConfig = { server: `http://${parsed.hostname}:${parsed.port}`, username: decodeURIComponent(parsed.username || ''), password: decodeURIComponent(parsed.password || '') }
}

const EMAIL_USER = `nextstep-trello-test-${Date.now()}`
const EMAIL = `${EMAIL_USER}@yopmail.com`
const PASSWORD = 'Trello@Test2024!'

;(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: HEADLESS_SHELL,
    proxy: proxyConfig,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  })

  // ===== Step 1: Sign up on Trello =====
  console.log(`\n=== Creating account with email: ${EMAIL} ===`)
  const signupContext = await browser.newContext({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36', ignoreHTTPSErrors: true })
  const signupPage = await signupContext.newPage()

  await signupPage.goto('https://trello.com/signup', { timeout: 45000, waitUntil: 'domcontentloaded' })
  await signupPage.waitForTimeout(2000)

  // Fill in email on Atlassian signup
  const emailInput = await signupPage.waitForSelector('input[name="email"]', { timeout: 10000 }).catch(() => null)
  if (emailInput) {
    await emailInput.fill(EMAIL)
    console.log('Filled email:', EMAIL)

    const submitBtn = await signupPage.$('button[type="submit"]')
    if (submitBtn) {
      await submitBtn.click()
      await signupPage.waitForTimeout(3000)
      console.log('After email submit URL:', signupPage.url())

      // Check for error messages
      const errorMsg = await signupPage.evaluate(() => {
        const errorEl = document.querySelector('[data-testid="form-error"]') ||
          document.querySelector('.error-message') ||
          document.querySelector('[role="alert"]')
        return errorEl ? errorEl.textContent?.trim() : null
      })
      if (errorMsg) {
        console.log('Error:', errorMsg)
      }
    }
  }

  // Check if we got to a next step (password entry)
  const currentUrl = signupPage.url()
  console.log('Current URL:', currentUrl)

  // Check page state
  const pageState = await signupPage.evaluate(() => {
    return {
      title: document.title,
      bodyText: document.body?.innerText?.substring(0, 300),
      inputs: Array.from(document.querySelectorAll('input')).map(i => ({ name: i.name, type: i.type, id: i.id }))
    }
  })
  console.log('Page state:', JSON.stringify(pageState, null, 2))

  // If there's a password field, fill it
  const passwordInput = await signupPage.$('input[name="password"], input#password, input[type="password"]')
  if (passwordInput) {
    console.log('Found password field, filling...')
    await passwordInput.fill(PASSWORD)
    const submitBtn = await signupPage.$('button[type="submit"]')
    if (submitBtn) {
      await submitBtn.click()
      await signupPage.waitForTimeout(3000)
      console.log('After password submit URL:', signupPage.url())
    }
  }

  // ===== Step 2: Check yopmail for verification email =====
  console.log('\n=== Checking yopmail for verification email ===')
  const yopmailContext = await browser.newContext({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36', ignoreHTTPSErrors: true })
  const yopmailPage = await yopmailContext.newPage()

  // Wait a bit for email to arrive
  await yopmailPage.waitForTimeout(5000)

  try {
    await yopmailPage.goto(`https://yopmail.com/en/wm?login=${EMAIL_USER}`, { timeout: 30000, waitUntil: 'domcontentloaded' })
    await yopmailPage.waitForTimeout(3000)

    const emailContent = await yopmailPage.evaluate(() => {
      return {
        title: document.title,
        bodyText: document.body?.innerText?.substring(0, 500)
      }
    })
    console.log('Yopmail page:', JSON.stringify(emailContent, null, 2))

    // Try to find the email iframe
    const frames = yopmailPage.frames()
    console.log('Frames count:', frames.length)

    // Look for verification link in page
    const links = await yopmailPage.$$eval('a[href]', links =>
      links.filter(l => l.href.includes('atlassian') || l.href.includes('trello') || l.href.includes('verify'))
        .map(l => l.href)
    )
    console.log('Atlassian/Trello links found:', links)
  } catch (e) {
    console.log('Yopmail error:', e.message.substring(0, 200))
  }

  console.log('\n=== Account creation attempt summary ===')
  console.log('Email:', EMAIL)
  console.log('Password:', PASSWORD)

  await browser.close()
})().catch(err => {
  console.error('Error:', err.message?.substring(0, 300))
})
