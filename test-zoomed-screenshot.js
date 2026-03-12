// Take zoomed screenshots of cards with injected checklist items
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

  console.log('Loading Trello board...')
  await page.goto('https://trello.com/b/nC8QJJoZ/trello-development-roadmap', {
    timeout: 45000,
    waitUntil: 'networkidle'
  })
  await page.waitForTimeout(3000)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  await page.addStyleTag({ content: extensionCss })

  // Add larger/clearer styles for the task list to make it more visible
  await page.addStyleTag({ content: `
    .aj-task-list {
      background: rgba(255,255,255,0.95);
      padding: 6px 8px;
      border-radius: 3px;
      margin: 4px 0;
    }
    .aj-next-step {
      color: #172b4d !important;
      font-size: 11px !important;
      margin-top: 3px !important;
    }
    .aj-checkbox {
      background: white;
      border: 1.5px solid #626f86 !important;
      border-radius: 2px;
    }
  ` })

  // Inject fake checklist data onto visible cards
  const result = await page.evaluate(() => {
    const getCardElementByShortUrl = (shortUrl) => {
      const path = shortUrl.split('.com')[1]
      return document.querySelector(`[data-testid="card-name"][href^="${path}"]`)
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
        <p class="aj-next-step">
          <span class="aj-checkbox checklist-item-checkbox"></span>
          <span class="aj-checkbox-tick"></span>
          <span class="aj-item-name">${item}</span>
        </p>`).join('')
      return cardElement.getAttribute('data-testid')
    }

    const cardNames = Array.from(document.querySelectorAll('[data-testid="card-name"]')).slice(2, 8)
    const fakeChecklists = [
      ['Fix navigation bug', 'Update documentation'],
      ['Deploy to staging', 'Run tests', 'Code review'],
      ['Design new icons'],
      ['Analyze metrics', 'Create report'],
      ['Write unit tests', 'Refactor module'],
      ['Review PR', 'Merge changes']
    ]

    const injectedCards = []
    for (let i = 0; i < Math.min(cardNames.length, fakeChecklists.length); i++) {
      const cardName = cardNames[i]
      const href = cardName.getAttribute('href')
      if (!href) continue
      const shortUrl = `https://trello.com${href}`
      const el = getCardElementByShortUrl(shortUrl)
      if (el) {
        const container = setCardContent(el, fakeChecklists[i])
        injectedCards.push({ href: href.substring(0, 30), container, items: fakeChecklists[i].length })
      }
    }
    return { injectedCards, total: injectedCards.length }
  })
  console.log('Injected:', result)

  // Add toolbar button
  await page.evaluate(() => {
    const headerEl = document.querySelector('[data-testid="board-header"] [data-testid="board-header"]') ||
      document.querySelector('[data-testid="board-header"]')
    if (headerEl) {
      const btn = document.createElement('a')
      btn.id = 'aj-nextstep-btn'
      btn.href = '#'
      btn.textContent = '☑ Next Steps'
      headerEl.appendChild(btn)
    }
  })

  await page.waitForTimeout(500)

  // Screenshot the whole board
  await page.screenshot({
    path: '/home/user/chrome-next-step-for-trello/screenshot-board.png',
    fullPage: false
  })

  // Get bounding box of first list and zoom in
  const firstList = await page.$('[data-testid="list"]')
  if (firstList) {
    const box = await firstList.boundingBox()
    if (box) {
      await page.screenshot({
        path: '/home/user/chrome-next-step-for-trello/screenshot-first-list.png',
        clip: { x: Math.max(0, box.x - 5), y: box.y, width: Math.min(280, box.width + 10), height: Math.min(700, box.height) }
      })
      console.log('First list screenshot saved')
    }
  }

  // Get bounding boxes of all task lists and screenshot
  const taskListBoxes = await page.$$eval('.aj-task-list', els => els.map(el => {
    const rect = el.getBoundingClientRect()
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
  }))
  console.log('Task list boxes:', taskListBoxes.slice(0, 3))

  if (taskListBoxes.length > 0) {
    const box = taskListBoxes[0]
    // Expand the clip to show the full card
    await page.screenshot({
      path: '/home/user/chrome-next-step-for-trello/screenshot-card-with-tasks.png',
      clip: {
        x: Math.max(0, box.x - 50),
        y: Math.max(0, box.y - 100),
        width: Math.min(300, box.width + 100),
        height: Math.min(400, box.height + 150)
      }
    })
    console.log('Card with task screenshot saved')
  }

  await browser.close()
})().catch(console.error)
