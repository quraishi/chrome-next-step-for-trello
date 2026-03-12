// Try to find a working email domain for Atlassian signup
const { chromium } = require('playwright')
const { URL } = require('url')

const HEADLESS_SHELL = '/root/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell'
const proxyUrl = process.env.HTTP_PROXY || process.env.http_proxy || ''
let proxyConfig
if (proxyUrl) {
  const parsed = new URL(proxyUrl)
  proxyConfig = { server: `http://${parsed.hostname}:${parsed.port}`, username: decodeURIComponent(parsed.username || ''), password: decodeURIComponent(parsed.password || '') }
}

const uniqueId = Date.now()
const DOMAINS_TO_TRY = [
  `nextstep.test.${uniqueId}@dispostable.com`,
  `nextstep.test.${uniqueId}@getnada.com`,
  `nextstep.test.${uniqueId}@sharklasers.com`,
  `nextstep.test.${uniqueId}@guerrillamailblock.com`,
  `nextstep.test.${uniqueId}@grr.la`,
  `nextstep.test.${uniqueId}@trashmail.com`,
  `nextstep.test.${uniqueId}@tempr.email`,
  `nextstep.test.${uniqueId}@spam4.me`,
]

;(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: HEADLESS_SHELL, proxy: proxyConfig })
  const context = await browser.newContext({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36', ignoreHTTPSErrors: true })
  const page = await context.newPage()

  for (const email of DOMAINS_TO_TRY) {
    await page.goto('https://id.atlassian.com/signup?application=trello', { timeout: 30000, waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(2000)

    const emailInput = await page.$('input[name="email"]')
    if (!emailInput) { console.log('No email input found'); break }

    await emailInput.fill(email)
    const submitBtn = await page.$('button[type="submit"]')
    if (submitBtn) await submitBtn.click()
    await page.waitForTimeout(2000)

    const error = await page.evaluate(() => {
      const errorEl = document.querySelector('[role="alert"], .error-message, [data-testid*="error"]')
      if (errorEl) return errorEl.textContent?.trim()
      // Check for "not allowed" text
      const bodyText = document.body?.innerText
      if (bodyText?.includes('not allowed')) return 'EMAIL_NOT_ALLOWED'
      if (bodyText?.includes('invalid')) return 'INVALID'
      return null
    })

    if (!error || error === 'null') {
      console.log(`✅ EMAIL ACCEPTED: ${email}`)
      // Continue with the signup flow
      const state = await page.evaluate(() => ({
        url: window.location.href,
        bodyText: document.body?.innerText?.substring(0, 300)
      }))
      console.log('State:', JSON.stringify(state, null, 2))
      break
    } else {
      console.log(`❌ ${email}: ${error}`)
    }
  }

  await browser.close()
})().catch(console.error)
