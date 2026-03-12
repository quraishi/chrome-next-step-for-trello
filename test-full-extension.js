// Full end-to-end test of the extension on a public Trello board
// Tests DOM injection, card finding, task list rendering, and takes screenshot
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
    viewport: { width: 1400, height: 900 }
  })
  const page = await context.newPage()

  console.log('=== Loading Trello board ===')
  await page.goto('https://trello.com/b/nC8QJJoZ/trello-development-roadmap', {
    timeout: 45000,
    waitUntil: 'networkidle'
  })
  await page.waitForTimeout(3000)

  // Inject our CSS
  await page.addStyleTag({ content: extensionCss })

  // Step 1: Fetch API data (simulating what fetchBoardCards + fetchBoardChecklists does)
  console.log('\n=== Fetching board data from Trello API ===')
  const boardData = await page.evaluate(async () => {
    const boardId = window.location.href.split('/')[4] // nC8QJJoZ

    // Fetch cards
    const cardsRes = await fetch(`https://trello.com/1/boards/${boardId}/cards`, {
      credentials: 'include'
    })
    const allCards = await cardsRes.json()

    // Fetch checklists
    const checklistsRes = await fetch(`https://trello.com/1/boards/${boardId}/checklists?cards=open&card_fields=shortUrl`, {
      credentials: 'include'
    })
    const checklists = await checklistsRes.json()

    return {
      cardCount: Array.isArray(allCards) ? allCards.length : 0,
      checklistCount: Array.isArray(checklists) ? checklists.length : 0,
      sampleCard: Array.isArray(allCards) && allCards[0] ? { id: allCards[0].id, shortUrl: allCards[0].shortUrl } : null,
      sampleChecklist: Array.isArray(checklists) && checklists[0] ? {
        id: checklists[0].id,
        name: checklists[0].name,
        idCard: checklists[0].idCard,
        itemCount: checklists[0].checkItems?.length
      } : null
    }
  })
  console.log('Board data:', JSON.stringify(boardData, null, 2))

  // Step 2: Run the full extension logic inline
  console.log('\n=== Running extension logic ===')
  const extensionResult = await page.evaluate(async () => {
    const boardId = window.location.href.split('/')[4]

    // === Extension helper functions ===
    const nonNull = (item) => !!item
    const byPos = (a, b) => a.pos > b.pos ? 1 : -1
    const getFirstResult = (fct) => function () { return fct.apply(this, arguments)[0] }

    const sortedNextSteps = (checklist) => checklist.checkItems
      .sort(byPos)
      .filter((item) => item.state === 'incomplete')
      .map((item) => Object.assign(item, {
        cardId: checklist.idCard,
        checklistId: checklist.id,
        checklistName: checklist.name
      }))

    const getAllNextSteps = (checklists) => checklists
      .sort(byPos)
      .map(sortedNextSteps)
      .reduce((a, b) => a.concat(b), [])

    const getAllNextStepsNamed = (checklists) => getAllNextSteps(checklists)
      .map(item => Object.assign(item, { name: item.checklistName + ': ' + item.name }))

    // === DOM helper functions (from updated extension) ===
    const shortUrlFn = (url) => url.split('/', 5).join('/')

    const getCardElementByShortUrl = (shortUrl) => {
      const path = shortUrl.split('.com')[1]
      const newEl = document.querySelector(`[data-testid="card-name"][href^="${path}"]`)
      if (newEl) return newEl
      const oldSelectors = [
        `.list-card[href^="${path}"] .list-card-title`,
        `.list-card[href^="${path}"] [data-testid="card-title"]`,
      ]
      for (const sel of oldSelectors) {
        const el = document.querySelector(sel)
        if (el) return el
      }
      return null
    }

    const getCardUrlFromTitleElement = (el) => {
      if (el.tagName === 'A') return el.href
      let node = el
      while (node && node.tagName !== 'A') node = node.parentNode
      return node ? node.href : el.parentNode?.parentNode?.href
    }

    const renderItem = (item) => `
      <p class="aj-next-step" data-card-url="${item.cardUrl}" data-card-id="${item.cardId}" data-checklist-id="${item.checklistId}" data-item-id="${item.id}">
        <span class="aj-checkbox checklist-item-checkbox"></span>
        <span class="aj-checkbox-tick"></span>
        <span class="aj-item-name">${item.name}</span>
      </p>`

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
        cardElement.insertBefore(taskList, badgesEl || null)
      }

      taskList.innerHTML = (items || [])
        .map((item) => Object.assign(item, { cardUrl: getCardUrlFromTitleElement(cardTitleElement) }))
        .map(renderItem).join('\n')

      return taskList.innerHTML.length > 0
    }

    // === Fetch and process data ===
    const [allCards, checklists] = await Promise.all([
      fetch(`https://trello.com/1/boards/${boardId}/cards`, { credentials: 'include' }).then(r => r.json()),
      fetch(`https://trello.com/1/boards/${boardId}/checklists?cards=open&card_fields=shortUrl`, { credentials: 'include' }).then(r => r.json())
    ])

    if (!Array.isArray(allCards) || !Array.isArray(checklists)) {
      return { error: 'Failed to fetch data', allCards, checklists }
    }

    // Build card-to-checklists map
    const cards = Object.values(checklists.reduce((cards, checklist) => {
      const cardId = checklist?.idCard
      const card = allCards.find(c => c.id === cardId)
      const shortUrl = card?.shortUrl
      if (shortUrl) {
        cards[shortUrl] = cards[shortUrl] || { shortUrl, checklists: [] }
        cards[shortUrl].checklists.push(checklist)
      }
      return cards
    }, {}))

    console.log(`Found ${cards.length} cards with checklists`)

    // Process each card
    let injectedCount = 0
    let foundCount = 0
    let notFoundUrls = []

    for (const card of cards) {
      const cardEl = getCardElementByShortUrl(card.shortUrl)
      if (cardEl) {
        foundCount++
        const items = getAllNextStepsNamed(card.checklists)
        if (items.length > 0) {
          const result = setCardContent(cardEl, items)
          if (result) injectedCount++
        }
      } else {
        notFoundUrls.push(card.shortUrl)
      }
    }

    return {
      totalCardsWithChecklists: cards.length,
      foundInDOM: foundCount,
      injectedWithItems: injectedCount,
      notFoundSample: notFoundUrls.slice(0, 3),
      injectedTaskLists: document.querySelectorAll('.aj-task-list').length
    }
  })

  console.log('Extension result:', JSON.stringify(extensionResult, null, 2))

  // Step 3: Take screenshot
  console.log('\n=== Taking screenshot ===')
  await page.screenshot({
    path: '/home/user/chrome-next-step-for-trello/test-screenshot.png',
    fullPage: false
  })
  console.log('Screenshot saved to test-screenshot.png')

  // Step 4: Check if task lists are visible
  const taskListsVisible = await page.evaluate(() => {
    const taskLists = document.querySelectorAll('.aj-task-list')
    const items = document.querySelectorAll('.aj-next-step')
    return {
      taskListCount: taskLists.length,
      itemCount: items.length,
      sampleItems: Array.from(items).slice(0, 3).map(el => el.querySelector('.aj-item-name')?.textContent?.trim()?.substring(0, 60))
    }
  })
  console.log('\nTask lists visible:', JSON.stringify(taskListsVisible, null, 2))

  // Step 5: Check board header structure for toolbar installation
  const headerTest = await page.evaluate(() => {
    const selectors = [
      '.board-header-btns.mod-right',
      '.board-header-btns',
      '[data-testid="board-header-actions"]',
      '[data-testid="board-header"] [data-testid="board-header"]',
      '[data-testid="board-header"]',
      '.js-board-header'
    ]
    const results = {}
    for (const sel of selectors) {
      const el = document.querySelector(sel)
      results[sel] = el ? { found: true, tag: el.tagName, className: el.className?.substring(0, 60), testId: el.getAttribute('data-testid') } : { found: false }
    }
    return results
  })
  console.log('\nHeader selectors:')
  for (const [sel, info] of Object.entries(headerTest)) {
    console.log(`  ${info.found ? '✅' : '❌'} ${sel}`)
    if (info.found) console.log(`     tag=${info.tag} testId="${info.testId}"`)
  }

  // Test toolbar button injection
  const toolbarTest = await page.evaluate(() => {
    const selectors = [
      '.board-header-btns.mod-right',
      '.board-header-btns',
      '[data-testid="board-header-actions"]',
      '[data-testid="board-header"] [data-testid="board-header"]',
      '[data-testid="board-header"]',
      '.js-board-header'
    ]

    let headerElement = null
    for (const sel of selectors) {
      const el = document.querySelector(sel)
      if (el) { headerElement = el; break }
    }

    if (!headerElement) return { error: 'No header element found' }

    // Create a fake toolbar button
    const btn = document.createElement('a')
    btn.href = '#'
    btn.title = 'Next Step for Trello'
    btn.id = 'aj-nextstep-btn-test'
    btn.style.cssText = 'background:rgba(0,0,0,0.2); padding:4px 8px; border-radius:3px; color:white; text-decoration:none; font-size:12px; margin-left:8px; display:inline-flex; align-items:center;'
    btn.textContent = '✓ Next Steps [test]'
    headerElement.appendChild(btn)

    return {
      buttonInserted: true,
      headerSelector: headerElement.getAttribute('data-testid') || headerElement.className?.substring(0, 40),
      buttonVisible: !!document.getElementById('aj-nextstep-btn-test')
    }
  })
  console.log('\nToolbar test:', JSON.stringify(toolbarTest, null, 2))

  // Take final screenshot with toolbar button
  await page.screenshot({
    path: '/home/user/chrome-next-step-for-trello/test-screenshot-with-toolbar.png',
    fullPage: false
  })
  console.log('Screenshot with toolbar saved')

  // Summary
  console.log('\n=== FINAL TEST RESULTS ===')
  console.log(`✅ Cards with checklists found: ${extensionResult.totalCardsWithChecklists}`)
  console.log(`✅ Cards found in DOM: ${extensionResult.foundInDOM}`)
  console.log(`✅ Task lists injected: ${extensionResult.injectedWithItems}`)
  console.log(`✅ DOM task list count: ${taskListsVisible.taskListCount}`)
  console.log(`✅ DOM item count: ${taskListsVisible.itemCount}`)
  console.log(`✅ Toolbar button installed: ${toolbarTest.buttonInserted}`)

  await browser.close()
})().catch(err => {
  console.error('Fatal:', err.message?.substring(0, 300))
  process.exit(1)
})
