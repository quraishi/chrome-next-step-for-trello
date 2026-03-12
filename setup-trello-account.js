// Create a Trello test account and inspect logged-in board structure
const { chromium } = require('playwright')
const { URL } = require('url')

const HEADLESS_SHELL = '/root/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell'

const proxyUrl = process.env.HTTP_PROXY || process.env.http_proxy || ''
let proxyConfig
if (proxyUrl) {
  const parsed = new URL(proxyUrl)
  proxyConfig = {
    server: `http://${parsed.hostname}:${parsed.port}`,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined
  }
}

// Test account credentials
const TEST_EMAIL = 'nextstep.trello.test@mailnull.com'
const TEST_PASSWORD = 'NextStep2024!Test'
const TEST_USERNAME = 'nextsteptest2024'

;(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: HEADLESS_SHELL,
    proxy: proxyConfig
  })
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    ignoreHTTPSErrors: true
  })
  const page = await context.newPage()

  page.on('console', msg => {
    if (msg.type() === 'error') console.log('BROWSER:', msg.text().substring(0, 150))
  })

  // Step 1: Go to Trello signup
  console.log('=== Going to Trello signup ===')
  await page.goto('https://trello.com/signup', { timeout: 45000, waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3000)
  console.log('URL:', page.url())
  console.log('Title:', await page.title())

  // Check what forms/inputs are available on signup page
  const signupInfo = await page.evaluate(() => {
    return {
      inputs: Array.from(document.querySelectorAll('input')).map(i => ({
        id: i.id,
        name: i.name,
        type: i.type,
        placeholder: i.placeholder,
        testId: i.getAttribute('data-testid')
      })),
      buttons: Array.from(document.querySelectorAll('button')).map(b => ({
        text: b.textContent?.trim()?.substring(0, 50),
        type: b.type,
        testId: b.getAttribute('data-testid')
      })),
      bodyHTML: document.body ? document.body.innerHTML.substring(0, 2000) : 'no body'
    }
  })

  console.log('\n=== Signup page inputs ===')
  signupInfo.inputs.forEach(i => console.log(`  input: id="${i.id}" name="${i.name}" type="${i.type}" placeholder="${i.placeholder}"`))
  console.log('\n=== Signup page buttons ===')
  signupInfo.buttons.forEach(b => console.log(`  button: "${b.text}" type="${b.type}"`))

  await browser.close()
})().catch(console.error)
