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

  await page.goto('https://trello.com/b/nC8QJJoZ/trello-development-roadmap', { timeout: 45000, waitUntil: 'networkidle' })
  await page.waitForTimeout(3000)

  const info = await page.evaluate(() => {
    // Get a minimal-card element
    const minimalCard = document.querySelector('[data-testid="minimal-card"]')
    const fullCoverCard = document.querySelector('[data-testid="full-cover-card"]')
    const trelloCard = document.querySelector('[data-testid="trello-card"]')

    const getStructure = (el) => {
      if (!el) return null
      return {
        testId: el.getAttribute('data-testid'),
        className: el.className?.substring(0, 50),
        html: el.outerHTML?.substring(0, 600),
        badgesChild: !!el.querySelector('[data-testid="card-front-badges"]'),
        childDataTestIds: Array.from(el.querySelectorAll('[data-testid]')).map(c => c.getAttribute('data-testid'))
      }
    }

    return {
      minimalCard: getStructure(minimalCard),
      fullCoverCard: getStructure(fullCoverCard),
      trelloCard: getStructure(trelloCard)
    }
  })

  console.log('=== minimal-card ===')
  console.log('testId:', info.minimalCard?.testId)
  console.log('HTML:', info.minimalCard?.html)
  console.log('Has badges:', info.minimalCard?.badgesChild)
  console.log('Child testIds:', info.minimalCard?.childDataTestIds?.join(', '))

  console.log('\n=== full-cover-card ===')
  console.log('testId:', info.fullCoverCard?.testId)
  console.log('HTML:', info.fullCoverCard?.html)
  console.log('Has badges:', info.fullCoverCard?.badgesChild)
  console.log('Child testIds:', info.fullCoverCard?.childDataTestIds?.join(', '))

  console.log('\n=== trello-card ===')
  console.log('testId:', info.trelloCard?.testId)
  console.log('HTML:', info.trelloCard?.html)
  console.log('Has badges:', info.trelloCard?.badgesChild)
  console.log('Child testIds:', info.trelloCard?.childDataTestIds?.join(', '))

  await browser.close()
})().catch(console.error)
