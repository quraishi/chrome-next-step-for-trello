// Detailed inspection of Trello card structure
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

  console.log('Accessing public Trello board...')
  try {
    await page.goto('https://trello.com/b/nC8QJJoZ/trello-development-roadmap', {
      timeout: 45000,
      waitUntil: 'networkidle'
    })
  } catch (e) {
    console.log('Navigation note:', e.message.substring(0, 100))
  }

  await page.waitForTimeout(3000)
  console.log('URL:', page.url())

  // Detailed card structure
  const cardInfo = await page.evaluate(() => {
    // 1. Check data-testid="list-card" (note: in data-testid list but returns 0?)
    const listCardDT = document.querySelectorAll('[data-testid="list-card"]')
    const trelloCard = document.querySelectorAll('[data-testid="trello-card"]')
    const cardName = document.querySelectorAll('[data-testid="card-name"]')

    // Get first trello-card's full HTML (up to 1000 chars)
    const firstTrelloCard = trelloCard[0]
    const firstCardName = cardName[0]

    // Check parent chain of card-name
    let parentChain = []
    if (firstCardName) {
      let el = firstCardName
      for (let i = 0; i < 10; i++) {
        if (!el) break
        parentChain.push({
          tag: el.tagName,
          classes: el.className ? el.className.substring(0, 50) : '',
          testId: el.getAttribute('data-testid') || '',
          href: el.href || el.getAttribute('href') || ''
        })
        el = el.parentElement
      }
    }

    // Board header details
    const boardHeader = document.querySelector('[data-testid="board-header"]')

    return {
      listCardDT_count: listCardDT.length,
      trelloCard_count: trelloCard.length,
      cardName_count: cardName.length,
      firstCardNameHTML: firstCardName ? firstCardName.outerHTML.substring(0, 500) : null,
      firstCardNameHref: firstCardName ? firstCardName.href : null,
      firstTrelloCardHTML: firstTrelloCard ? firstTrelloCard.outerHTML.substring(0, 800) : null,
      parentChainOfCardName: parentChain,
      boardHeaderHTML: boardHeader ? boardHeader.innerHTML.substring(0, 1000) : null,
      // Check what's inside the board header - look for action buttons
      boardHeaderChildren: boardHeader ? Array.from(boardHeader.children).map(c => ({
        tag: c.tagName,
        class: c.className.substring(0, 80),
        testId: c.getAttribute('data-testid') || ''
      })) : []
    }
  })

  console.log('\n=== Card name href ===')
  console.log(cardInfo.firstCardNameHref)

  console.log('\n=== Parent chain of card-name element ===')
  cardInfo.parentChainOfCardName.forEach((p, i) => {
    console.log(`${i}: ${p.tag} testId="${p.testId}" href="${p.href}" class="${p.classes}"`)
  })

  console.log('\n=== First trello-card HTML ===')
  console.log(cardInfo.firstTrelloCardHTML)

  console.log('\n=== Board header children ===')
  cardInfo.boardHeaderChildren.forEach(c => {
    console.log(`  ${c.tag} testId="${c.testId}" class="${c.class}"`)
  })

  console.log('\n=== Board header HTML ===')
  console.log(cardInfo.boardHeaderHTML)

  await browser.close()
})().catch(console.error)
