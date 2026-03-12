// ==UserScript==
// @name Next Step for Trello
// @homepage https://adrienjoly.com/chrome-next-step-for-trello
// @description Check tasks directly from your Trello boards.
// @license CC-BY-NC-ND-4.0; https://creativecommons.org/licenses/by-nc-nd/4.0/legalcode
// @match https://trello.com/*
// @match http://trello.com/*
// @run-at document-start
// ==/UserScript==

// ℹ️ To install Next Step for Trello as a user-script in your favorite browser:
// 1. Install the "Tampermonkey" extension
// 2. Open https://github.com/adrienjoly/chrome-next-step-for-trello/blob/main/dist/next-step-for-trello.user.js
// 3. Click the "raw" button => Tampermonkey should allow you to install it
// 4. Go to a Trello board that contains checklists => refresh the page to see the checklist items appear

/* global window, document */

const URL_PREFIX = 'https://adrienjoly.com/chrome-next-step-for-trello'

const EXT_VERSION = window.chrome ? window.chrome.runtime.getManifest().version : '(user script)'

const getAssetURL = assetFile => window.chrome
  ? window.chrome.runtime.getURL(assetFile) // load from installed extension
  : `${URL_PREFIX}/dist/${assetFile}` // load from github pages

// basic helpers

const nonNull = (item) => !!item

const byPos = (a, b) => a.pos > b.pos ? 1 : -1 // take order into account

const getFirstResult = (fct) => function () {
  return fct.apply(this, arguments)[0]
}

// inject code into the page's context (unrestricted)
function injectJs (jsString, options) {
  options = options || {}
  const scr = document.createElement('script')
  scr.id = options.id
  scr.textContent = jsString;
  // (appending text to a function to convert it's src to string only works in Chrome)
  // add to document to make it run, then hide it
  (document.head || document.documentElement).appendChild(scr)
  if (options.thenRemove) {
    scr.parentNode?.removeChild(scr)
  }
}

// user preferences / cookie helper
function makeUserPrefs (COOKIE_NAME) {
  const setCookie = (name, value, days = 7, path = '/') => {
    const expires = new Date(Date.now() + days * 864e5).toUTCString()
    document.cookie = name + `=${encodeURIComponent(value)}; expires=${expires}; path=` + path
  }
  const getCookie = (name) =>
    document.cookie.split('; ').reduce((r, v) => {
      const parts = v.split('=')
      return parts[0] === name ? decodeURIComponent(parts[1]) : r
    }, '')
  return Object.assign(this, {
    get: () => JSON.parse(getCookie(COOKIE_NAME) || '{}'),
    getValue: (key, defaultVal) => {
      const val = this.get()[key]
      return typeof val === 'undefined' ? defaultVal : val
    },
    set: (obj) => setCookie(COOKIE_NAME, JSON.stringify(Object.assign(this.get(), obj))),
    setValue: (key, val) => {
      const obj = {}
      obj[key] = val
      this.set(obj)
    }
  })
}

// analytics helper
class Analytics {
  constructor (code = 'UA-XXXXXXXX-X') {
    injectJs(`
      (function(i,s,o,g,r,a,m){i['GoogleAnalyticsObject']=r;i[r]=i[r]||function(){
        (i[r].q=i[r].q||[]).push(arguments)},i[r].l=1*new Date();a=s.createElement(o),
        m=s.getElementsByTagName(o)[0];a.async=1;a.src=g;m.parentNode.insertBefore(a,m)
        })(window,document,'script','https://ssl.google-analytics.com/analytics.js','ga');

      ga('create', '${code}', 'auto', 'nextstep');
      ga('nextstep.send', 'pageview');
      //ga('nextstep.send', 'event', 'test', 'test');
    `)
  };

  trackPage () {
    injectJs('ga(\'nextstep.send\', \'pageview\');', { thenRemove: true })
  }

  trackEvent (category, action) {
    injectJs(`ga('nextstep.send', 'event', '${category}', '${action}');`, { thenRemove: true })
  }
};

// trello checklist processors

const prefixChecklistName = (item) =>
  Object.assign(item, {
    name: item.checklistName + ': ' + item.name
  })

// this function is used by all modes, to flatten item lists
const sortedNextSteps = (checklist) => checklist.checkItems
  .sort(byPos)
  .filter((item) => (showCompleted() || item.state === 'incomplete'))
  .map((item) => Object.assign(item, {
    cardId: checklist.idCard,
    checklistId: checklist.id,
    checklistName: checklist.name
  }))

const getAllNextSteps = (checklists) => checklists
  .sort(byPos)
  .map(sortedNextSteps)
  .reduce((a, b) => a.concat(b), [])

// functions called by different modes:

// display all next steps
const getAllNextStepsNamed = (checklists) => getAllNextSteps(checklists)
  .map(prefixChecklistName)

// display one next step per checklist
const getNextStepsOfChecklists = (checklists) => checklists
  .sort(byPos)
  .map(getFirstResult(sortedNextSteps))
  .filter(nonNull)
  .reduce((a, b) => a.concat(b), [])
  .map(prefixChecklistName)

// display next steps of first checklist
const getNextStepsOfFirstChecklist = (checklists) => checklists
  .sort(byPos).slice(0, 1)
  .map(sortedNextSteps)
  .reduce((a, b) => a.concat(b), [])

// display the first next step only
const getNextStep = (checklists) => [getAllNextSteps(checklists)[0]]
  .filter(nonNull)

// extension modes

const MODES = [
  {
    label: 'Mode: Hidden',
    description: 'Don\'t display next steps',
    handler: (checklists) => ([])
  },
  {
    label: 'Mode: One per card',
    description: 'Display first next step of each card',
    handler: getNextStep
  },
  {
    label: 'Mode: First checklist',
    description: 'Display next steps of each card\'s 1st checklist',
    handler: getNextStepsOfFirstChecklist
  },
  {
    label: 'Mode: First checklist (incl. completed)',
    description: 'Display next steps of each card\'s 1st checklist (including the completed ones)',
    showCompleted: true,
    handler: getNextStepsOfFirstChecklist
  },
  {
    label: 'Mode: One per checklist',
    description: 'Display first next step of each checklist',
    handler: getNextStepsOfChecklists
  },
  {
    label: 'Mode: All steps',
    description: 'Display all unchecked checklist items',
    handler: getAllNextStepsNamed
  },
  {
    label: 'Mode: All steps (incl. completed)',
    description: 'Display all checklist items',
    showCompleted: true,
    handler: getAllNextStepsNamed
  }
]

// app state

const userPrefs = makeUserPrefs('aj-nextstep-json')
const analytics = new Analytics('UA-1858235-21')
let currentMode = userPrefs.getValue('defaultMode', 1)
/** @type { boolean | { cardUrls: string[] } } */
let needsRefresh = true // true = all, or { cardUrls }
let refreshing = false
let token // needed by onCheckItem, populated by getToken()
let initialized = false // populated by init()
let watching = false // populated by watchForChanges()
let tokenAttempts = 0
let tokenLastAttempt = 0

function showCompleted () {
  return MODES[currentMode].showCompleted
}

function setMode (modeIndex) {
  currentMode = modeIndex
  needsRefresh = true
  userPrefs.setValue('defaultMode', modeIndex)
  analytics.trackEvent(MODES[currentMode].label, 'click')
}

const MENU_ITEMS = MODES.map((mode, i) => {
  return Object.assign(mode, {
    modeIndex: i,
    onClick: () => setMode(i)
  })
})

// Trello helpers

const extractId = (url = window.location.href) => url.split('/')[4] // ooooh! this is dirty!

const shortUrl = (url) => url.split('/', 5).join('/')

const getCardElementByShortUrl = (shortUrl) => {
  const path = shortUrl.split('.com')[1]
  // New Trello (2024+): card-name is an anchor with href directly
  const newEl = document.querySelector(`[data-testid="card-name"][href^="${path}"]`)
  if (newEl) return newEl
  // Old Trello fallbacks: list-card had href, with title child
  const oldSelectors = [
    `.list-card[href^="${path}"] .list-card-title`,
    `.list-card[href^="${path}"] [data-testid="card-title"]`,
    `.list-card[href^="${path}"] [data-testid="card-name"]`,
    `.list-card[href^="${path}"] .card-title`
  ]
  for (const selector of oldSelectors) {
    const elements = Array.from(document.querySelectorAll(selector))
    if (elements.length) return elements.pop()
  }
  return null
}

const isOnBoardPage = () => {
  return 'body' in document &&
    window.location.href.indexOf('https://trello.com/b/') === 0
}

function getUserName () {
  const user =
    document.querySelector('button[data-test-id="header-member-menu-button"]') ||
    document.querySelector('[data-testid="header-member-menu-button"]') ||
    document.getElementsByClassName('header-user')[0]?.getElementsByClassName('member-avatar')[0]
  // @ts-ignore: title is a non-standard property provided by Trello
  const userName = user?.title
  return userName ? /\((.*)\)/.exec(userName)?.[1] : undefined
}

const fetchFromTrello = (path, opts = {}) => window.fetch(
  `https://trello.com/1/${path}`,
  {
    ...opts,
    credentials: 'include',
    headers: {
      ...opts.headers,
      'x-trello-user-agent-extension': 'nextStepForTrello'
    }
  }
)

const fetchBoardChecklists = (boardId = extractId()) =>
  fetchFromTrello(`boards/${boardId}/checklists?cards=open&card_fields=shortUrl`)
    .then((res) => res.json())

const fetchBoardCards = (boardId = extractId()) =>
  fetchFromTrello(`boards/${boardId}/cards`)
    .then((res) => res.json())

// Toolbar UI

function toggleLoadingUI (state) {
  refreshing = !!state
  document.getElementById('aj-nextstep-btn')?.classList.toggle('is-loading', state || false)
}

function initToolbarButton () {
  const btn = document.createElement('a')
  btn.href = 'http://adrienjoly.com/chrome-next-step-for-trello'
  btn.title = 'Click to toggle display of next task(s)'
  btn.id = 'aj-nextstep-btn'
  btn.className = 'board-header-btn board-header-btn-without-icon'
  const iconUrl = getAssetURL('icon.png')
  btn.innerHTML = '<span class="board-header-btn-text">' +
    '<div id="aj-nextstep-loading" class="uil-reload-css"><div></div></div>' +
    '<img class="aj-nextstep-icon" src="' + iconUrl + '" />' +
    '<span id="aj-nextstep-mode">Next steps [ℹ]</span>' +
    '</span>'
  return btn
}

/** @param menuItem {{className?:string, href?:string, label:string, modeIndex?:number, description?:string}} */
const renderSelectorOption = (menuItem, i) => `
  <li>
    <a id="aj-nextstep-menuitem-${i}" class="js-select light-hover ${menuItem.className || ''}"
       href="${menuItem.href || '#'}" ${menuItem.href ? 'target="_blank"' : ''} name="org">
      ${menuItem.label}
      ${currentMode === menuItem.modeIndex ? '<span class="icon-sm icon-check"></span>' : ''}
      ${menuItem.description ? `<span class="sub-name">${menuItem.description}</span>` : ''}
    </a>
  </li>`

const renderToolbarSelector = (selectorId, innerHTML) => `
  <div class="pop-over-header js-pop-over-header">
    <a
      class="pop-over-header-title"
      href="${URL_PREFIX}/"
      target="_blank">Next Step for Trello ${EXT_VERSION}</a>
    <a
      href="#"
      class="pop-over-header-close-btn icon-sm icon-close"
      onclick="document.getElementById('${selectorId}').parentNode.removeChild(document.getElementById('${selectorId}'))">
    </a>
  </div>
  <div>
    <div class="pop-over-content js-pop-over-content u-fancy-scrollbar js-tab-parent" style="max-height: 599px;">
      <div>
        <ul class="pop-over-list" id="aj-nextstep-modes">
          ${innerHTML}
        </ul>
      </div>
    </div>
  </div>`

function showToolbarSelector (btn) {
  /** @type { HTMLDivElement & Partial<{ hide: () => void }> } */
  const node = document.createElement('div')
  node.id = 'aj-nextstep-selector'
  node.className = 'pop-over'
  node.hide = () => {
    node.parentNode?.removeChild(node)
    analytics.trackEvent('Toolbar Button', 'hide')
  }
  /** @type {Parameters<typeof renderSelectorOption>[0][]} */
  const menuItems = [...MENU_ITEMS]
  menuItems.push({
    className: 'aj-donate',
    label: 'ℹ️ Upcoming change of owner',
    description: 'Adrien Joly (author of Next Step for Trello) doesn\'t have enough time to maintain this extension properly for the long term. He is considering to sell it to another developer in the coming days. Whenever that happens, feel free to check out the extension\'s vision and privacy policy, as they may evolve.'
  })
  // render menu items
  node.innerHTML =
    renderToolbarSelector(
      node.id,
      menuItems.map(renderSelectorOption).join('\n')
    )
  setTimeout(() => {
    // make menu items clickable
    MENU_ITEMS.forEach((menuItem, i) => {
      // @ts-ignore
      document.getElementById('aj-nextstep-menuitem-' + i).onclick = function () {
        menuItem.onClick.apply(this, arguments)
        node.hide && node.hide()
      }
    })
  }, 1)
  const rect = btn.getBoundingClientRect()
  const width = 320
  node.style.cssText = `top: ${rect.top + rect.height + window.scrollY}px; left: ${Math.min(rect.left, window.innerWidth - width - 8) + window.scrollX}px; width: ${width}px;`
  node.classList.add('is-shown')
  analytics.trackEvent('Toolbar Button', 'show')
  return node
}

// Trello markdown rendering functions

function renderAtMention (userName) {
  const meClass = userName === '@' + getUserName() ? ' me' : ''
  return '<span class="atMention' + meClass + '">' + userName + '</span>'
}

const renderMarkdownSymbols = (text) => text
  .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
  .replace(/__(.*?)__/g, '<strong>$1</strong>')
  .replace(/\*(?!\*)(.*?)\*(?!\*)/g, '<em>$1</em>')
  .replace(/_(?!_)(.*?)_(?!_)/g, '<em>$1</em>')
  .replace(/~~(.*?)~~/g, '<del>$1</del>')
  .replace(/@\w+/g, renderAtMention)

const getMarkdownPatternsToReplace = () => [
  {
    regEx: /`{3}(.*?)`{3}|`{1}(.*?)`{1}/g,
    replacement: '<code>$1$2</code>'
  },
  {
    regEx: /(^|[^\]][^(])(https?:\/\/([^/ ]+)[^ ]+)/g,
    replacement: '$1<a href="$2" class="aj-md-hyperlink" target="_blank" rel="noopener noreferrer">$2</a>'
  },
  {
    regEx: /\[([^\]]*)\]\(([^)]*)\)/g,
    replacement: '<a href="$2" class="aj-md-hyperlink" target="_blank" rel="noopener noreferrer">$1</a>'
  }
]

const getMarkdownPlaceholders = (text) =>
  getMarkdownPatternsToReplace().reduce((placeholders, pattern) =>
    placeholders.concat((text.match(pattern.regEx) || []).map((match, i) => ({
      name: 'next-step-for-trello-placeholder-' + (placeholders.length + i),
      text: match,
      regEx: pattern.regEx,
      replacement: pattern.replacement
    }))), [])

const replaceMarkdownWithPlaceholders = (text, placeholders) =>
  placeholders.reduce((text, placeholder) =>
    text.replace(placeholder.text, placeholder.name), text)

const renderMdPlaceholder = (placeholder) =>
  placeholder.text.replace(placeholder.regEx, placeholder.replacement)

const renderMarkdownPlaceholders = (text, placeholders) =>
  placeholders.reduce((text, placeholder) =>
    text.replace(placeholder.name, renderMdPlaceholder(placeholder)), text)

function renderMarkdown (text) {
  // Code and links should not have Markdown formatting applied.  So remove
  // them from the text and replace with placeholders for now.
  const placeholders = getMarkdownPlaceholders(text)
  text = replaceMarkdownWithPlaceholders(text, placeholders)
  // Apply markdown rendering to the remaining text
  text = renderMarkdownSymbols(text)
  // Replace the placeholders with HTML code blocks/URLs
  text = renderMarkdownPlaceholders(text, placeholders)
  return text
}

// Next Step UI

const renderItem = (item) => `
  <p class="aj-next-step ${(item.state === 'complete' && showCompleted()) && 'aj-checking'}"
     data-card-url="${item.cardUrl}"
     data-card-id="${item.cardId}"
     data-checklist-id="${item.checklistId}"
     data-item-id="${item.id}" >
        <span class="aj-checkbox checklist-item-checkbox"></span>
        <span class="aj-checkbox-tick"></span>
        <span class="aj-item-name"> ${renderMarkdown(item.name)} </span>
  </p>`

// check off a checklist item directly from the Trello board.
function onCheckItem (evt) {
  evt.preventDefault()
  evt.stopPropagation()
  if (!token) {
    window.alert('Oops! Could not retrieve your Trello token. Checking items off directly from the board is not available.')
    return
  }
  // let's check that item
  const item = evt.currentTarget.parentNode
  item.classList.add('aj-checking')
  item.style.height = item.offsetHeight + 'px'
  // let's tell trello
  const path = 'cards/' + item.getAttribute('data-card-id') +
    '/checklist/' + item.getAttribute('data-checklist-id') +
    '/checkItem/' + item.getAttribute('data-item-id')
  const urlEncodedData = 'state=complete&token=' + token.trim()
  fetchFromTrello(path, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': urlEncodedData.length
    },
    body: urlEncodedData
  }).then(function () {
    // hide the task progressively
    if (!showCompleted()) {
      item.classList.add('aj-checked')
    }
    // will make the list of tasks refresh
    needsRefresh = {
      cardUrls: [item.getAttribute('data-card-url')]
    }
  })
  analytics.trackEvent('Checklist item', 'tick')
}

const getCardUrlFromTitleElement = (cardTitleElement) => {
  // In new Trello, [data-testid="card-name"] IS already the anchor
  if (cardTitleElement.tagName === 'A') return cardTitleElement.href
  // Walk up the DOM to find the card anchor element
  let el = cardTitleElement
  while (el && el.tagName !== 'A') {
    el = el.parentNode
  }
  return el ? el.href : cardTitleElement.parentNode?.parentNode?.href
}

function setCardContent (cardTitleElement, items) {
  // In new Trello, [data-testid="card-name"] is the anchor inside a deeper card structure.
  // There are 3 card container types in modern Trello:
  //   - minimal-card: simple card, card-name is direct child
  //   - full-cover-card: cover fills entire card area
  //   - trello-card: standard card with cover + badges
  // Walk up to find the right container, or fall back to old-style <a> tag.
  let cardElement = cardTitleElement
  let limit = 12
  while (cardElement && limit-- > 0) {
    const testId = cardElement.getAttribute ? cardElement.getAttribute('data-testid') : null
    if (testId === 'trello-card' || testId === 'full-cover-card' || testId === 'minimal-card') break
    // Old Trello: the card element was itself an <a> tag
    if (cardElement.tagName === 'A' && cardElement !== cardTitleElement) break
    cardElement = cardElement.parentElement
  }
  if (!cardElement) cardElement = cardTitleElement.parentNode

  let taskList = cardElement.querySelector('.aj-task-list')
  // if task list div does not exist => create it
  if (!taskList) {
    taskList = document.createElement('div')
    taskList.className = 'aj-task-list'
    // Try multiple selectors for badges element across Trello versions
    const badgesEl = cardElement.querySelector('[data-testid="card-front-badges"]') ||
      cardElement.querySelector('.badges') ||
      cardElement.querySelector('[data-testid="card-detail-window-cover"]')
    if (badgesEl && badgesEl.parentNode) {
      // Insert before badges (badges may be a grandchild, so use their actual parent)
      badgesEl.parentNode.insertBefore(taskList, badgesEl)
    } else {
      cardElement.appendChild(taskList)
    }
  }
  taskList.innerHTML = (items || [])
    .map((item) => Object.assign(item, { cardUrl: getCardUrlFromTitleElement(cardTitleElement) }))
    .map(renderItem).join('\n')
  // attach click handlers on checkboxes
  const checkboxes = taskList.getElementsByClassName('aj-checkbox-tick')
  for (let i = 0; i < checkboxes.length; ++i) {
    checkboxes[i].addEventListener('click', onCheckItem)
  }
}

const updateCardElements = (cards) => {
  const handler = MODES[currentMode].handler
  cards.forEach((card) => {
    const cardElement = getCardElementByShortUrl(card.shortUrl)
    // console.log('-', card.shortUrl, cardElement)
    return cardElement && setCardContent(cardElement, handler(card.checklists))
  })
}

async function updateCards (toRefresh) {
  toggleLoadingUI(true)
  /** @type {{ id: string, shortUrl: string }[]} */
  const allCards = await fetchBoardCards()
  fetchBoardChecklists().then((checklists) => {
    // 1. filter cards that contain checklists
    let cards = Object.values(checklists.reduce((cards, checklist) => {
      const cardId = checklist?.idCard
      const card = allCards.find(card => card.id === cardId)
      const shortUrl = card?.shortUrl
      if (shortUrl) {
        cards[shortUrl] = cards[shortUrl] || { shortUrl, checklists: [] }
        cards[shortUrl].checklists.push(checklist)
      }
      return cards // TODO: rewrite this function
    }, {}))
    // 2. only refresh specified cards (e.g. when checking an item of a card)
    const shortUrls = toRefresh?.cardUrls?.map(shortUrl)
    if (shortUrls) {
      cards = cards.filter((card) => shortUrls.includes(card.shortUrl))
    }
    updateCardElements(cards)
    toggleLoadingUI(false)
  })
}

// extension initialization

const isToolbarInstalled = () => document.getElementById('aj-nextstep-mode')

function installToolbar () {
  // Try multiple selectors to handle different versions of Trello's header
  const headerElement =
    document.querySelector('.board-header-btns.mod-right') ||
    document.querySelector('.board-header-btns') ||
    document.querySelector('[data-testid="board-header-actions"]') ||
    // New Trello (2024+): board-header contains board name + buttons
    // Use the inner [data-testid="board-header"] which wraps the action area
    document.querySelector('[data-testid="board-header"] [data-testid="board-header"]') ||
    document.querySelector('[data-testid="board-header"]') ||
    document.querySelector('.js-board-header')

  if (headerElement) {
    const btn = initToolbarButton() // creates #aj-nextstep-mode
    headerElement.appendChild(btn)
    btn.onclick = (evt) => {
      evt.preventDefault()
      /** @type { null | HTMLElement & Partial<{ hide: () => void }> } */
      const popover = document.getElementById('aj-nextstep-selector')
      if (popover?.hide) {
        popover.hide()
      } else {
        document.body.appendChild(showToolbarSelector(btn)) // creates #aj-nextstep-selector
      }
    }
    needsRefresh = true
    analytics.trackEvent('Board', 'install-toolbar')
  }
}

const elementIsTrelloCard = (element) => {
  if (!element) return false
  // New Trello: cards use data-testid attributes
  if (element.getAttribute) {
    const testId = element.getAttribute('data-testid')
    if (testId === 'list-card' || testId === 'trello-card' || testId === 'list-card-wrapper') return true
  }
  // Old Trello: cards had list-card AND active-card classes
  return element.classList
    ? element.classList.contains('list-card') && element.classList.contains('active-card')
    : false
}

function watchForChanges () {
  /*
  // refresh on card name change
  document.body.addEventListener('DOMSubtreeModified', function(e){
    if ('list-card-details' === e.target.className) {
      needsRefresh = true; // TODO: use { cardUrls } instead
    }
  }, false);
  // TODO: re-activate name change detection without interfering with drag&drop with single ajax request, below:
  */
  // refresh after drag&dropping a card to another column
  document.body.addEventListener('DOMNodeInserted', function (e) {
    if (elementIsTrelloCard(e.target)) {
      needsRefresh = true // less aggressive than updateCards({ cardUrls: [ e.target.href ] })
    }
  }, false)
  watching = true
}

function getToken () {
  // Listen for the token from the page context
  window.addEventListener('MyCustomEvent_nextstep_token', function handler (e) {
    // @ts-ignore
    token = e.detail.passback
    window.removeEventListener('MyCustomEvent_nextstep_token', handler)
  })
  // Inject script into page context to retrieve the auth token
  injectJs(`
    (function() {
      var tok = null;
      try { tok = window.getAuthorization && window.getAuthorization().token; } catch(e) {}
      if (!tok) try { tok = window.App && window.App.session && window.App.session.get('token'); } catch(e) {}
      if (!tok) try { tok = window.appCreator && window.appCreator.store && window.appCreator.store.getState().session.token; } catch(e) {}
      if (tok) {
        var ev = new CustomEvent('MyCustomEvent_nextstep_token', { detail: { passback: tok } });
        window.dispatchEvent(ev);
      }
    })();
  `, { thenRemove: true })
}

function init () {
  if (!window.chrome) {
    // in a user-script context (e.g. using tampermonkey), we need to load the css manually
    injectJs(`
    var nextStepTrelloStyle = document.createElement('link');
    nextStepTrelloStyle.rel = 'stylesheet';
    nextStepTrelloStyle.href = '${getAssetURL('next-step-for-trello.css')}';
    document.head.appendChild(nextStepTrelloStyle);
    `)
  }
  initialized = true
}

function regularUpdate () {
  if (isOnBoardPage()) {
    if (!initialized) {
      return init()
    }
    // Try to get the token periodically (don't block toolbar installation if unavailable)
    if (!token) {
      const now = Date.now()
      if (now - tokenLastAttempt > 5000) { // retry every 5 seconds
        tokenLastAttempt = now
        tokenAttempts++
        getToken()
      }
    }
    if (!isToolbarInstalled()) {
      return installToolbar()
    }
    if (!watching) {
      return watchForChanges()
    }
    if (needsRefresh && !refreshing) {
      updateCards(needsRefresh)
      needsRefresh = false
      analytics.trackPage()
      analytics.trackEvent('Board', 'refresh')
    }
  } else if (!needsRefresh) {
    needsRefresh = true
    analytics.trackPage()
  }
}

// Main loop
setInterval(regularUpdate, 500)
