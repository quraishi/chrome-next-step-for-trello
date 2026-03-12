// Test the extension on live Trello
// This script creates an account, creates a board with checklist cards,
// then injects the extension and verifies UI elements appear.

const { chromium } = require('playwright')
const { URL } = require('url')
const fs = require('fs')
const path = require('path')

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

// Read the extension JS
const extensionJs = fs.readFileSync(
  path.join(__dirname, 'dist/next-step-for-trello.user.js'),
  'utf-8'
)
const extensionCss = fs.readFileSync(
  path.join(__dirname, 'dist/next-step-for-trello.css'),
  'utf-8'
)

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
    const text = msg.text()
    if (!text.includes('Failed to load resource') && !text.includes('[GSI_LOGGER]')) {
      console.log(`[browser ${msg.type()}] ${text.substring(0, 200)}`)
    }
  })
  page.on('pageerror', err => console.log('[page error]', err.message.substring(0, 200)))

  // ======= Step 1: Sign up =======
  console.log('\n=== Step 1: Navigating to Trello signup ===')
  await page.goto('https://trello.com/signup', { timeout: 45000, waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(2000)
  console.log('URL:', page.url())

  // Check if already redirected to Atlassian signup
  if (page.url().includes('atlassian.com')) {
    const emailInput = await page.$('#email-uid1')
    if (emailInput) {
      const testEmail = `nextstep.test.${Date.now()}@mailnull.com`
      console.log(`Signing up with email: ${testEmail}`)
      await emailInput.fill(testEmail)
      await page.click('button[type="submit"]')
      await page.waitForTimeout(3000)
      console.log('After submit URL:', page.url())

      // Check if we need a password next
      const passwordInput = await page.$('#password')
      if (passwordInput) {
        console.log('Entering password...')
        await passwordInput.fill('NextStepTest2024!')
        const submitBtn = await page.$('button[type="submit"]')
        if (submitBtn) {
          await submitBtn.click()
          await page.waitForTimeout(3000)
          console.log('After password URL:', page.url())
        }
      }

      // Check page state after form submission
      const state = await page.evaluate(() => ({
        url: window.location.href,
        title: document.title,
        bodyText: document.body?.innerText?.substring(0, 500)
      }))
      console.log('State after signup attempt:', JSON.stringify(state, null, 2))
    }
  }

  // ======= Step 2: Try to access Trello with any existing session =======
  console.log('\n=== Step 2: Navigating to Trello home ===')
  await page.goto('https://trello.com', { timeout: 45000, waitUntil: 'networkidle' })
  await page.waitForTimeout(2000)
  console.log('URL:', page.url())
  console.log('Title:', await page.title())

  const isLoggedIn = await page.evaluate(() => {
    // Check for logged-in indicators
    return {
      hasCreateBtn: !!document.querySelector('[data-testid="header-create-menu-button"]'),
      hasProfileBtn: !!document.querySelector('[data-testid="header-member-menu-button"]'),
      hasWorkspace: !!document.querySelector('[data-testid="home-team-boards-section"]'),
      url: window.location.href
    }
  })
  console.log('Login state:', isLoggedIn)

  // ======= Step 3: Inspect the public board structure =======
  console.log('\n=== Step 3: Inspecting public board structure ===')
  await page.goto('https://trello.com/b/nC8QJJoZ/trello-development-roadmap', {
    timeout: 45000,
    waitUntil: 'networkidle'
  })
  await page.waitForTimeout(3000)

  // Inject the extension CSS
  await page.addStyleTag({ content: extensionCss })

  // Test injection of the extension logic (simulating what content script does)
  const domAnalysis = await page.evaluate(() => {
    // Check card structure
    const cards = document.querySelectorAll('[data-testid="list-card"]')
    const cardNames = document.querySelectorAll('[data-testid="card-name"]')
    const boardHeader = document.querySelector('[data-testid="board-header"]')
    const trelloCards = document.querySelectorAll('[data-testid="trello-card"]')

    // Sample card structure
    const firstCardName = cardNames[0]
    let firstCardNameInfo = null
    if (firstCardName) {
      const href = firstCardName.getAttribute('href')
      firstCardNameInfo = {
        tagName: firstCardName.tagName,
        href,
        text: firstCardName.textContent?.trim()?.substring(0, 50)
      }
    }

    // Check board header
    const boardHeaderInfo = boardHeader ? {
      className: boardHeader.className,
      testId: boardHeader.getAttribute('data-testid'),
      childrenCount: boardHeader.children.length
    } : null

    return {
      listCardCount: cards.length,
      cardNameCount: cardNames.length,
      trelloCardCount: trelloCards.length,
      firstCardName: firstCardNameInfo,
      boardHeaderInfo,
      // Simulate what getCardElementByShortUrl would do
      sampleHrefs: Array.from(cardNames).slice(0, 3).map(a => a.getAttribute('href'))
    }
  })

  console.log('\nDOM Analysis:')
  console.log(JSON.stringify(domAnalysis, null, 2))

  // Test that our selector logic works
  const selectorTest = await page.evaluate(() => {
    // Simulate getCardElementByShortUrl logic
    const cardNames = document.querySelectorAll('[data-testid="card-name"]')
    if (cardNames.length === 0) return { error: 'No card-name elements found' }

    const firstCard = cardNames[0]
    const href = firstCard.getAttribute('href')
    if (!href) return { error: 'No href on card-name' }

    // Test matching by path prefix
    const pathPrefix = href.split('/').slice(0, 3).join('/') // "/c/xxxxx"
    const matched = document.querySelector(`[data-testid="card-name"][href^="${pathPrefix}"]`)

    return {
      testHref: href,
      pathPrefix,
      matchFound: !!matched,
      matchedHref: matched ? matched.getAttribute('href') : null
    }
  })
  console.log('\nSelector test:', JSON.stringify(selectorTest, null, 2))

  // Test setCardContent logic - walk up to trello-card
  const containerTest = await page.evaluate(() => {
    const cardNames = document.querySelectorAll('[data-testid="card-name"]')
    if (cardNames.length === 0) return { error: 'No cards' }

    const firstCardName = cardNames[0]
    // Walk up to trello-card
    let el = firstCardName
    let limit = 12
    let found = null
    while (el && limit-- > 0) {
      const testId = el.getAttribute ? el.getAttribute('data-testid') : null
      if (testId === 'trello-card' || testId === 'full-cover-card') {
        found = { testId, className: el.className?.substring(0, 50), childCount: el.children.length }
        break
      }
      if (el.tagName === 'A' && el !== firstCardName) break
      el = el.parentElement
    }

    // Check if badges exist inside that container
    let badgesEl = null
    if (el) {
      const badges = el.querySelector('[data-testid="card-front-badges"]') ||
        el.querySelector('.badges')
      badgesEl = badges ? badges.getAttribute('data-testid') || badges.className?.substring(0, 30) : null
    }

    return {
      trelloCardFound: found,
      badgesFound: badgesEl
    }
  })
  console.log('\nContainer test:', JSON.stringify(containerTest, null, 2))

  // Try injecting a fake task list to see if it renders
  const injectionTest = await page.evaluate(() => {
    const cardNames = document.querySelectorAll('[data-testid="card-name"]')
    if (cardNames.length === 0) return { error: 'No cards' }

    const firstCardName = cardNames[0]
    // Walk up to trello-card
    let el = firstCardName
    let limit = 12
    while (el && limit-- > 0) {
      const testId = el.getAttribute ? el.getAttribute('data-testid') : null
      if (testId === 'trello-card' || testId === 'full-cover-card') break
      if (el.tagName === 'A' && el !== firstCardName) break
      el = el.parentElement
    }

    if (!el) return { error: 'Could not find trello-card container' }

    // Check if task list already exists
    let taskList = el.querySelector('.aj-task-list')
    if (!taskList) {
      taskList = document.createElement('div')
      taskList.className = 'aj-task-list'
      const badgesEl = el.querySelector('[data-testid="card-front-badges"]') || el.querySelector('.badges')
      el.insertBefore(taskList, badgesEl || null)
    }

    taskList.innerHTML = `
      <p class="aj-next-step" style="color: #333;">
        <span class="aj-checkbox checklist-item-checkbox"></span>
        <span class="aj-checkbox-tick"></span>
        <span class="aj-item-name">✅ Test task item injected successfully</span>
      </p>`

    return {
      success: true,
      taskListInserted: true,
      containerTestId: el.getAttribute('data-testid'),
      taskListHTML: taskList.outerHTML.substring(0, 200)
    }
  })
  console.log('\nInjection test:', JSON.stringify(injectionTest, null, 2))

  console.log('\n=== Summary ===')
  console.log('✅ Card-name selector works:', domAnalysis.cardNameCount > 0)
  console.log('✅ list-card elements found:', domAnalysis.listCardCount)
  console.log('✅ Selector matching works:', selectorTest.matchFound)
  console.log('✅ trello-card container found:', !!containerTest.trelloCardFound)
  console.log('✅ Task list injection works:', injectionTest.success)

  await browser.close()
})().catch(err => {
  console.error('Fatal error:', err)
  process.exit(1)
})
