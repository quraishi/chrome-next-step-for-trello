// Test and screenshot: inject fake checklist data onto visible cards
const { chromium } = require('playwright')
const { URL } = require('url')
const fs = require('fs')
const path = require('path')

const HEADLESS_SHELL = '/root/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell'
const proxyUrl = process.env.HTTP_PROXY || process.env.http_proxy || ''
let proxyConfig
if (proxyUrl) {
  const parsed = new URL(proxyUrl)
  proxyConfig = { server: `http://${parsed.hostname}:${parsed.port}`, username: decodeURIComponent(parsed.username || ''), password: decodeURIComponent(parsed.password || '') }
}

const extensionCss = fs.readFileSync(path.join(__dirname, 'dist/next-step-for-trello.css'), 'utf-8')

;(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: HEADLESS_SHELL, proxy: proxyConfig })
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    ignoreHTTPSErrors: true,
    viewport: { width: 1600, height: 900 }
  })
  const page = await context.newPage()

  console.log('Loading Trello board...')
  await page.goto('https://trello.com/b/nC8QJJoZ/trello-development-roadmap', {
    timeout: 45000,
    waitUntil: 'networkidle'
  })
  await page.waitForTimeout(4000)

  // Dismiss any modal dialogs
  await page.evaluate(() => {
    // Close any popups/modals
    const closeButtons = document.querySelectorAll(
      '[data-testid="close-button"], [aria-label="Close"], .close-btn, button[aria-label="close"], .nch-icon--close, .icon-close'
    )
    closeButtons.forEach(btn => btn.click())
    // Remove modal overlays
    document.querySelectorAll('[class*="overlay"], [class*="modal"], [class*="popup"]').forEach(el => {
      if (el.style.position === 'fixed' || window.getComputedStyle(el).position === 'fixed') {
        el.remove()
      }
    })
  })
  // Try pressing Escape to close any modals
  await page.keyboard.press('Escape')
  await page.waitForTimeout(1000)

  await page.addStyleTag({ content: extensionCss })

  // Inject fake checklist data onto visible cards to test the UI
  const result = await page.evaluate(() => {
    // Helper functions from the extension
    const getCardElementByShortUrl = (shortUrl) => {
      const path = shortUrl.split('.com')[1]
      return document.querySelector(`[data-testid="card-name"][href^="${path}"]`)
    }

    const getCardUrlFromTitleElement = (el) => {
      if (el.tagName === 'A') return el.href
      let node = el
      while (node && node.tagName !== 'A') node = node.parentNode
      return node ? node.href : ''
    }

    const setCardContent = (cardTitleElement, items) => {
      let cardElement = cardTitleElement
      let limit = 12
      while (cardElement && limit-- > 0) {
        const testId = cardElement.getAttribute ? cardElement.getAttribute('data-testid') : null
        if (testId === 'trello-card' || testId === 'full-cover-card' || testId === 'minimal-card') break
        if (cardElement.tagName === 'A' && cardElement !== cardTitleElement) break
        cardElement = cardElement.parentElement
      }
      if (!cardElement) cardElement = cardTitleElement.parentNode

      let taskList = cardElement.querySelector('.aj-task-list')
      if (!taskList) {
        taskList = document.createElement('div')
        taskList.className = 'aj-task-list'
        const badgesEl = cardElement.querySelector('[data-testid="card-front-badges"]') ||
          cardElement.querySelector('.badges')
        if (badgesEl && badgesEl.parentNode) {
          badgesEl.parentNode.insertBefore(taskList, badgesEl)
        } else {
          cardElement.appendChild(taskList)
        }
      }

      taskList.innerHTML = items.map(item => `
        <p class="aj-next-step" style="">
          <span class="aj-checkbox checklist-item-checkbox"></span>
          <span class="aj-checkbox-tick"></span>
          <span class="aj-item-name">${item}</span>
        </p>`).join('')
      return true
    }

    // Get first 5 visible cards with card-names
    const cardNames = Array.from(document.querySelectorAll('[data-testid="card-name"]')).slice(0, 10)

    let injected = 0
    const fakeChecklists = [
      ['📋 Review design mockups', '🔧 Fix navigation bug', '✅ Update documentation'],
      ['🚀 Deploy to staging', '🔍 Run regression tests'],
      ['📝 Write unit tests', '🔄 Code review', '🏗️ Refactor module'],
      ['📊 Analyze metrics', '📈 Create report'],
      ['🎨 Design new icons', '💬 Get stakeholder feedback']
    ]

    for (let i = 0; i < Math.min(cardNames.length, fakeChecklists.length); i++) {
      const cardName = cardNames[i]
      const href = cardName.getAttribute('href')
      if (!href) continue

      const shortUrlPath = href  // e.g., "/c/abc123/card-name"
      const shortUrl = `https://trello.com${shortUrlPath}`

      const el = getCardElementByShortUrl(shortUrl)
      if (el) {
        setCardContent(el, fakeChecklists[i])
        injected++
      }
    }

    return {
      cardNameCount: cardNames.length,
      injected,
      taskListCount: document.querySelectorAll('.aj-task-list').length,
      itemCount: document.querySelectorAll('.aj-next-step').length
    }
  })
  console.log('Injection result:', result)

  // Also inject toolbar button
  await page.evaluate(() => {
    const headerElement =
      document.querySelector('[data-testid="board-header"] [data-testid="board-header"]') ||
      document.querySelector('[data-testid="board-header"]')

    if (headerElement) {
      const btn = document.createElement('a')
      btn.id = 'aj-nextstep-btn'
      btn.href = '#'
      btn.title = 'Next Step for Trello'
      btn.className = 'board-header-btn board-header-btn-without-icon'
      btn.innerHTML = '<span class="board-header-btn-text"><span id="aj-nextstep-mode">☑ Next Steps</span></span>'
      headerElement.appendChild(btn)
    }
  })

  // Wait for render
  await page.waitForTimeout(1000)

  // Take screenshot of the board
  await page.screenshot({
    path: '/home/user/chrome-next-step-for-trello/extension-working.png',
    fullPage: false,
    clip: { x: 0, y: 0, width: 1600, height: 900 }
  })
  console.log('Screenshot saved to extension-working.png')

  // Take a zoomed screenshot of just the cards area
  const cardArea = await page.$('[data-testid="board-canvas"]')
  if (cardArea) {
    await cardArea.screenshot({ path: '/home/user/chrome-next-step-for-trello/extension-cards.png' })
    console.log('Cards screenshot saved to extension-cards.png')
  }

  // Take screenshot of header area
  const headerArea = await page.$('[data-testid="board-header"]')
  if (headerArea) {
    await headerArea.screenshot({ path: '/home/user/chrome-next-step-for-trello/extension-header.png' })
    console.log('Header screenshot saved to extension-header.png')
  }

  console.log('\n✅ Extension UI elements successfully injected!')
  console.log(`   - ${result.injected} cards have task lists`)
  console.log(`   - ${result.itemCount} checklist items visible`)

  await browser.close()
})().catch(err => {
  console.error('Error:', err)
  process.exit(1)
})
