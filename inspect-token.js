// Inspect how to get the auth token from Trello's page context
const { chromium } = require('playwright')
const { URL } = require('url')

const HEADLESS_SHELL = '/root/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell'
const proxyUrl = process.env.HTTP_PROXY || process.env.http_proxy || ''
let proxyConfig
if (proxyUrl) {
  const parsed = new URL(proxyUrl)
  proxyConfig = { server: `http://${parsed.hostname}:${parsed.port}`, username: decodeURIComponent(parsed.username || ''), password: decodeURIComponent(parsed.password || '') }
}

;(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: HEADLESS_SHELL, proxy: proxyConfig })
  const context = await browser.newContext({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36', ignoreHTTPSErrors: true })
  const page = await context.newPage()

  // Load the board page
  await page.goto('https://trello.com/b/nC8QJJoZ/trello-development-roadmap', { timeout: 45000, waitUntil: 'networkidle' })
  await page.waitForTimeout(3000)

  // Check what globals exist for token retrieval
  const tokenInfo = await page.evaluate(() => {
    return {
      hasGetAuthorization: typeof window.getAuthorization === 'function',
      hasApp: !!window.App,
      hasAppSession: !!(window.App && window.App.session),
      hasAppCreator: !!window.appCreator,
      hasAppCreatorStore: !!(window.appCreator && window.appCreator.store),
      windowKeys: Object.keys(window).filter(k =>
        ['token', 'Token', 'auth', 'Auth', 'session', 'Session', 'App', 'appCreator', 'trello', 'Trello'].some(s => k.includes(s))
      ).slice(0, 20),
      // Check cookies for token
      cookies: document.cookie.split(';').map(c => c.trim().split('=')[0]).filter(n => n.toLowerCase().includes('token') || n.toLowerCase().includes('auth')),
      // Check meta tags
      metaTokens: Array.from(document.querySelectorAll('meta')).filter(m => m.name && (m.name.includes('token') || m.name.includes('auth'))).map(m => ({ name: m.name, content: m.content?.substring(0, 20) }))
    }
  })

  console.log('Token info:')
  console.log(JSON.stringify(tokenInfo, null, 2))

  // Also check if there are any network requests with tokens
  console.log('\n=== Checking cookies with token ===')
  const cookies = await context.cookies('https://trello.com')
  const tokenCookies = cookies.filter(c => c.name.toLowerCase().includes('token') || c.name.toLowerCase().includes('auth') || c.name === 'token')
  console.log('Token-related cookies:', tokenCookies.map(c => ({ name: c.name, value: c.value.substring(0, 20) })))

  await browser.close()
})().catch(console.error)
