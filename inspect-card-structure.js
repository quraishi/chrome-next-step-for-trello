// Inspect the exact card container structure for different card types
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

  await page.goto('https://trello.com/b/nC8QJJoZ/trello-development-roadmap', {
    timeout: 45000,
    waitUntil: 'networkidle'
  })
  await page.waitForTimeout(3000)

  const analysis = await page.evaluate(() => {
    const cardNames = document.querySelectorAll('[data-testid="card-name"]')

    // For each card-name, walk up and find what container it's in
    const containerCounts = {}
    const sampleParentChains = []

    cardNames.forEach((cardName, i) => {
      let el = cardName.parentElement
      let limit = 12
      let containers = []
      while (el && limit-- > 0) {
        const testId = el.getAttribute('data-testid')
        if (testId) containers.push(testId)
        el = el.parentElement
      }
      const key = containers.slice(0, 5).join(' > ')
      containerCounts[key] = (containerCounts[key] || 0) + 1

      if (i < 5) {
        sampleParentChains.push({ cardNameText: cardName.textContent?.trim()?.substring(0, 30), containers })
      }
    })

    return {
      totalCardNames: cardNames.length,
      containerCounts,
      sampleParentChains
    }
  })

  console.log('Total card-name elements:', analysis.totalCardNames)
  console.log('\n=== Container patterns ===')
  Object.entries(analysis.containerCounts)
    .sort((a, b) => b[1] - a[1])
    .forEach(([pattern, count]) => {
      console.log(`${count}x: ${pattern}`)
    })

  console.log('\n=== Sample parent chains ===')
  analysis.sampleParentChains.forEach(({ cardNameText, containers }) => {
    console.log(`Card: "${cardNameText}"`)
    console.log(`  Chain: ${containers.join(' > ')}`)
  })

  await browser.close()
})().catch(console.error)
