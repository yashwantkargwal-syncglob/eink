import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { makePdf } from './pdf-fixture'

let app: ElectronApplication
let page: Page
let userData: string

/** Text that only exists on each page. Used to prove the previous page is gone from the DOM. */
const PAGES = [
  { key: '1', id: 'clock', marker: 'Up next' },
  { key: '2', id: 'tasks', marker: 'Clear completed' },
  { key: '3', id: 'calendar', marker: 'Back to today' },
  { key: '4', id: 'notes', marker: 'New note' },
  { key: '5', id: 'focus', marker: 'Long break after 4 focus sessions' },
  { key: '6', id: 'progress', marker: 'Did these happen?' },
  { key: '7', id: 'apps', marker: 'Small tools for every day. Like everything else, they stay on this computer.' },
  { key: ',', id: 'settings', marker: 'Keyboard shortcuts' }
] as const

test.beforeAll(async () => {
  userData = mkdtempSync(join(tmpdir(), 'paperboard-e2e-'))
  app = await electron.launch({
    // --lang keeps the "System" language English on any test machine.
    args: [join(__dirname, '..', 'out', 'main', 'index.js'), '--lang=en-US'],
    env: { ...process.env, PAPERBOARD_USER_DATA: userData, NODE_ENV: 'production' }
  })
  page = await app.firstWindow()
  await page.waitForSelector('main[data-page="clock"]')
})

test.afterAll(async () => {
  await app?.close()
  rmSync(userData, { recursive: true, force: true })
})

async function blur(): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
}

/** Waits for the refresh overlay to be gone, then checks that exactly one page is mounted. */
async function expectOnlyPage(id: string): Promise<void> {
  await expect(page.locator(`main[data-page="${id}"]`)).toBeVisible()
  await expect(page.getByTestId('refresh-overlay')).toHaveCount(0)
  const mounted = await page.locator('[data-page]').evaluateAll((els) => els.map((e) => e.getAttribute('data-page')))
  expect(mounted).toEqual([id])
  for (const other of PAGES.filter((p) => p.id !== id)) {
    await expect(page.locator('#page').getByText(other.marker, { exact: true })).toHaveCount(0)
  }
  // Each page starts scrolled to the top.
  expect(await page.locator('#page').evaluate((el) => el.scrollTop)).toBe(0)
}

test('window opens on the clock page with sample data', async () => {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Clock')
  await expect(page.locator('#page').getByText('Up next', { exact: true })).toBeVisible()
  const isSandboxed = await page.evaluate(
    () => typeof (window as unknown as { require?: unknown }).require === 'undefined'
  )
  expect(isSandboxed).toBe(true)
})

test('adds a task', async () => {
  await page.keyboard.press('2')
  await expectOnlyPage('tasks')
  const input = page.getByLabel('Task title')
  await input.fill('Water the ferns')
  await input.press('Enter')
  await expect(page.getByTestId('task-row').filter({ hasText: 'Water the ferns' })).toHaveCount(1)
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible()
  await blur()
})

test('page turns show only the new page (no ghosting)', async () => {
  for (const p of [...PAGES, ...PAGES.slice().reverse()]) {
    await page.keyboard.press(p.key)
    await expectOnlyPage(p.id)
  }
  await page.keyboard.press('Escape')
  await expect(page.locator('main[data-page]')).toHaveCount(1)
})

test('the flash is ink, then paper, then gone, and the page swaps while covered', async () => {
  await page.keyboard.press('1')
  await expectOnlyPage('clock')
  // Record every overlay state and which page was mounted at that moment.
  await page.evaluate(() => {
    const log: string[] = []
    ;(window as unknown as { __log: string[] }).__log = log
    new MutationObserver(() => {
      const o = document.querySelector('[data-testid="refresh-overlay"]')?.getAttribute('data-overlay') ?? 'none'
      const p = document.querySelector('main[data-page]')?.getAttribute('data-page') ?? '?'
      const entry = `${o}:${p}`
      if (log[log.length - 1] !== entry) log.push(entry)
    }).observe(document.body, { subtree: true, childList: true, attributes: true })
  })
  await page.keyboard.press('3')
  await expectOnlyPage('calendar')
  const log = await page.evaluate(() => (window as unknown as { __log: string[] }).__log)
  expect(log).toEqual(['ink:clock', 'paper:calendar', 'none:calendar'])
})

test('changing the theme applies instantly and persists', async () => {
  await page.keyboard.press(',')
  await expectOnlyPage('settings')
  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Night' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night')
  await expect(page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Night' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(bg).toBe('rgb(27, 27, 26)')

  await page.reload()
  await page.waitForSelector('main[data-page]')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night')

  await page.keyboard.press(',')
  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Paper' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper')
})

test('the added task survived the reload (stored in SQLite)', async () => {
  await page.keyboard.press('Escape')
  await page.keyboard.press('2')
  await expectOnlyPage('tasks')
  await expect(page.getByTestId('task-row').filter({ hasText: 'Water the ferns' })).toHaveCount(1)
})

test('a weekly event repeats, and one occurrence can be deleted on its own', async () => {
  await page.keyboard.press('3')
  await expectOnlyPage('calendar')
  // Pick the 8th of the shown month and create a weekly event from the full editor.
  const cells = page.getByRole('gridcell')
  const eighth = cells.filter({ hasText: /^8$/ }).first()
  await eighth.click()
  await page.getByRole('button', { name: 'More options' }).click()
  const dialog = page.getByTestId('event-dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Title').fill('Piano lesson')
  const repeat = dialog.getByLabel('Repeat')
  const weeklyValue = await repeat.locator('option', { hasText: /^Weekly on / }).getAttribute('value')
  await repeat.selectOption(weeklyValue!)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('event-row').filter({ hasText: 'Piano lesson' })).toHaveCount(1)

  // The 15th (one week later) has the same event.
  await cells.filter({ hasText: /^15$/ }).first().click()
  const row = page.getByTestId('event-row').filter({ hasText: 'Piano lesson' })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Weekly on')

  // Delete only this occurrence.
  await page.getByRole('button', { name: 'Delete event: Piano lesson' }).click()
  const scope = page.getByTestId('scope-dialog')
  await scope.getByLabel('This event').check()
  await scope.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByTestId('event-row').filter({ hasText: 'Piano lesson' })).toHaveCount(0)
  await cells.filter({ hasText: /^22$/ }).first().click()
  await expect(page.getByTestId('event-row').filter({ hasText: 'Piano lesson' })).toHaveCount(1)
})

test('switching the language translates the app instantly', async () => {
  await page.keyboard.press(',')
  await expectOnlyPage('settings')
  await page.getByLabel('Language', { exact: true }).selectOption('hi')
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('सेटिंग्स')
  await page.getByLabel('भाषा', { exact: true }).selectOption('ta')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('அமைப்புகள்')
  // Urdu is written right to left: the whole layout mirrors.
  await page.getByLabel('மொழி', { exact: true }).selectOption('ur')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ur')
  await page.getByLabel('زبان', { exact: true }).selectOption('hinglish')
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi-Latn')
  await page.getByLabel(/^(Language|Bhasha|Bhaasha)$/).selectOption('en')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings')
})

test('a handwritten typeface applies instantly and its font file loads', async () => {
  await page.keyboard.press(',')
  await expectOnlyPage('settings')
  const group = page.getByRole('group', { name: 'Typeface' })
  await expect(group.getByRole('button')).toHaveCount(8)
  await group.getByRole('button', { name: 'Handwriting' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-font', 'hand')
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Kalam/)
  // The bundled woff2 really loads (offline, no system font needed).
  expect(
    await page.evaluate(async () => (await document.fonts.load('16px Kalam', 'Paperboard')).length)
  ).toBeGreaterThan(0)
  await group.getByRole('button', { name: 'Serif' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-font', 'serif')
  await page.keyboard.press('Escape')
})

test('Progress counts ticked tasks and asks about past events', async () => {
  await blur()
  await page.keyboard.press('6')
  await expectOnlyPage('progress')
  const count = async (): Promise<number> =>
    Number((await page.getByTestId('progress-total').textContent())?.match(/\d+/)?.[0] ?? NaN)
  const before = await count()

  // The sample "Book club" was three days ago and has no answer yet.
  const row = page.getByTestId('review-row').filter({ hasText: 'Book club' })
  await expect(row).toHaveCount(1)
  await row.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(row).toHaveCount(0)

  await page.keyboard.press('2')
  await expectOnlyPage('tasks')
  await page.getByRole('checkbox', { name: /Water the ferns/ }).click()
  await blur()
  await page.keyboard.press('6')
  await expectOnlyPage('progress')
  await expect.poll(count).toBeGreaterThanOrEqual(before + 1)
  await expect(page.getByTestId('progress-bar')).toHaveCount(7)
  await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'Month' }).click()
  await expect.poll(() => page.getByTestId('progress-bar').count()).toBeGreaterThanOrEqual(28)
})

test('M opens and closes the always-on-top mini clock', async () => {
  await blur()
  const opened = app.waitForEvent('window')
  await page.keyboard.press('m')
  const mini = await opened
  await mini.waitForSelector('[aria-label="Mini clock"]')
  expect(await mini.evaluate(() => location.hash)).toBe('#mini')
  const onTop = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isAlwaysOnTop()))
  expect(onTop).toBe(true)
  await page.keyboard.press('m')
  await expect.poll(() => app.windows().length).toBe(1)
})

test('links a Google Calendar address and shows its events read-only', async () => {
  const today = await page.evaluate(() => {
    const d = new Date()
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  })
  const file = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:g1@google.com',
    `DTSTART;VALUE=DATE:${today}`,
    'SUMMARY:Google all-hands',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:g2@google.com',
    `DTSTART;VALUE=DATE:${today}`,
    'RRULE:FREQ=WEEKLY',
    'SUMMARY:Google weekly review',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n')
  // Serve a fake calendar so the test needs no internet: main's net.fetch goes through this handler.
  await app.evaluate(({ protocol }, body) => {
    protocol.handle('https', (req) =>
      req.url.startsWith('https://calendar.test/')
        ? new Response(body, { headers: { 'content-type': 'text/calendar' } })
        : new Response('not found', { status: 404 })
    )
  }, file)

  try {
    await page.keyboard.press(',')
    await expectOnlyPage('settings')
    const url = page.getByLabel('Secret address in iCal format')
    await url.fill('http://calendar.test/basic.ics')
    await page.getByRole('button', { name: 'Link calendar' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'https://' })).toBeVisible()

    await page.getByLabel('Name').fill('Work')
    await url.fill('webcal://calendar.test/ical/private-secret/basic.ics')
    await page.getByRole('button', { name: 'Link calendar' }).click()
    await expect(page.getByText('Linked “Work” with 2 events')).toBeVisible()
    const row = page.getByTestId('sub-row')
    await expect(row).toContainText('2 events')
    // The secret part of the address is never shown.
    await expect(row).toContainText('calendar.test/…/basic.ics')
    await expect(row).not.toContainText('private-secret')

    await page.keyboard.press('Escape')
    await page.keyboard.press('3')
    await expectOnlyPage('calendar')
    await page.getByRole('button', { name: 'Back to today' }).click()
    const linked = page.getByTestId('event-row').filter({ hasText: 'Google all-hands' })
    await expect(linked).toContainText('Work · read-only')
    await expect(page.getByRole('button', { name: 'Delete event: Google all-hands' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Open “Google all-hands”' })).toHaveCount(0)

    // Removing the calendar removes its events.
    await page.keyboard.press(',')
    await row.getByRole('button', { name: 'Remove' }).click()
    await row.getByRole('button', { name: 'Click again to remove' }).click()
    await expect(page.getByTestId('sub-row')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.keyboard.press('3')
    await expect(page.getByTestId('event-row').filter({ hasText: 'Google' })).toHaveCount(0)
  } finally {
    await app.evaluate(({ protocol }) => protocol.unhandle('https'))
  }
})

test('the Apps tab opens each mini app, and Esc goes back', async () => {
  await blur()
  await page.keyboard.press('7')
  await expectOnlyPage('apps')
  for (const id of ['habits', 'journal', 'reading', 'expenses', 'countdowns']) {
    await page.getByTestId(`app-tile-${id}`).click()
    await expectOnlyPage(id)
    // The Apps tab stays marked while one of its apps is open.
    await expect(page.locator('nav [aria-current]')).toHaveText(/Apps/)
    await blur()
    await page.keyboard.press('Escape')
    await expectOnlyPage('apps')
  }
})

test('a habit ticked today counts in Progress', async () => {
  await page.getByTestId('app-tile-habits').click()
  await expectOnlyPage('habits')
  const input = page.getByLabel('Habit', { exact: true })
  await input.fill('Stretch')
  await input.press('Enter')
  const row = page.getByTestId('habit-row').filter({ hasText: 'Stretch' })
  await expect(row).toHaveCount(1)
  const boxes = row.getByRole('checkbox')
  await expect(boxes).toHaveCount(7)
  await boxes.last().click()
  await expect(boxes.last()).toBeChecked()
  await expect(page.getByTestId('habits-today')).toContainText(/of \d+ done/)
  await blur()
  await page.keyboard.press('6')
  await expectOnlyPage('progress')
  await expect(page.locator('#page')).toContainText(/habits? ticked off/)
})

test('an expense adds to the month total', async () => {
  await blur()
  await page.keyboard.press('7')
  await page.getByTestId('app-tile-expenses').click()
  await expectOnlyPage('expenses')
  await page.getByLabel('Amount').fill('120.50')
  await page.getByLabel('Category').selectOption('food')
  await page.getByLabel('Note (optional)').fill('Lunch')
  await page.getByLabel('Note (optional)').press('Enter')
  await expect(page.getByTestId('expense-row').filter({ hasText: 'Lunch' })).toHaveCount(1)
  await expect(page.getByTestId('expenses-total')).toContainText('120.50')

  await page.getByRole('button', { name: 'Income', exact: true }).click()
  await page.getByLabel('Amount').fill('1000')
  await page.getByLabel('Category', { exact: true }).selectOption('salary')
  await page.getByLabel('Note (optional)').fill('Pocket money')
  await page.getByLabel('Note (optional)').press('Enter')
  await expect(page.getByTestId('income-row').filter({ hasText: 'Pocket money' })).toHaveCount(1)
  await expect(page.getByTestId('expenses-total')).toContainText('120.50')
  await expect(page.getByTestId('expenses-income')).toContainText('1,000.00')
  await expect(page.getByTestId('expenses-balance')).toContainText('879.50')
})

test('a countdown shows on the Clock page', async () => {
  await blur()
  await page.keyboard.press('7')
  await page.getByTestId('app-tile-countdowns').click()
  await expectOnlyPage('countdowns')
  const date = await page.evaluate(() => {
    const d = new Date()
    d.setDate(d.getDate() + 10)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })
  await page.getByLabel('Countdown name').fill('Exam')
  await page.getByTestId('countdowns-page').getByLabel('Date').fill(date)
  await page.getByLabel('Countdown name').press('Enter')
  await expect(page.getByTestId('countdown-row').filter({ hasText: 'Exam' })).toContainText('10')
  await blur()
  await page.keyboard.press('1')
  await expectOnlyPage('clock')
  await expect(page.getByTestId('clock-countdown').filter({ hasText: 'Exam' })).toContainText('10 days left')
})

test('a journal page keeps its mood and text', async () => {
  await blur()
  await page.keyboard.press('7')
  await page.getByTestId('app-tile-journal').click()
  await expectOnlyPage('journal')
  await page.getByRole('group', { name: 'How was the day?' }).getByRole('button', { name: /Good/ }).click()
  await page.getByLabel('Journal text').fill('Wrote the e2e tests.')
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible()
  await blur()
  await page.keyboard.press('1')
  await page.keyboard.press('7')
  await page.getByTestId('app-tile-journal').click()
  await expect(page.getByLabel('Journal text')).toHaveValue('Wrote the e2e tests.')
  await expect(
    page.getByRole('group', { name: 'How was the day?' }).getByRole('button', { name: /Good/ })
  ).toHaveAttribute('aria-pressed', 'true')
})

test('tasks get #tags, subtasks and a focus link', async () => {
  await blur()
  await page.keyboard.press('2')
  await expectOnlyPage('tasks')
  const input = page.getByLabel('Task title')
  await input.fill('Plan the trip #travel')
  await input.press('Enter')
  const row = page.getByTestId('task-row').filter({ hasText: 'Plan the trip' })
  await expect(row.getByTestId('tag-chip')).toHaveText('#travel')

  await row.getByTestId('task-details').click()
  const dialog = page.getByTestId('task-dialog')
  await expect(dialog).toBeVisible()
  const sub = dialog.getByPlaceholder('Add a subtask')
  await sub.fill('Book tickets')
  await sub.press('Enter')
  await expect(dialog.getByRole('checkbox', { name: /Book tickets/ })).toHaveCount(1)
  await dialog.getByRole('button', { name: 'Focus on this task' }).click()
  await expectOnlyPage('focus')
  await expect(page.getByTestId('focus-task')).toHaveValue(/\d+/)

  await blur()
  await page.keyboard.press('2')
  await expectOnlyPage('tasks')
  await expect(row).toContainText('0/1 subtasks')
  await page.getByRole('group', { name: 'Show tasks with a tag' }).getByRole('button', { name: '#travel' }).click()
  await expect(page.getByTestId('task-row')).toHaveCount(1)
})

test('the calendar has a week view', async () => {
  await blur()
  await page.keyboard.press('3')
  await expectOnlyPage('calendar')
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Week' }).click()
  await expect(page.getByTestId('week-grid')).toBeVisible()
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Month' }).click()
  await expect(page.getByTestId('week-grid')).toHaveCount(0)
})

test('a PDF opens as a book, and its highlights, drawings and notes are kept', async () => {
  test.setTimeout(90_000)
  const file = join(userData, 'Sea Stories.pdf')
  writeFileSync(
    file,
    makePdf([
      ['Chapter One', 'The old man fished alone.'],
      ['Chapter Two', 'The boy came to help him.'],
      ['Chapter Three', 'The sea was calm that day.']
    ])
  )
  // The file dialog answers with the test file.
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog
  }, file)

  await blur()
  await page.keyboard.press('7')
  await page.getByTestId('app-tile-reading').click()
  await expectOnlyPage('reading')
  await page.getByTestId('open-pdf').click()
  await expectOnlyPage('reader')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sea Stories')
  await expect(page.getByTestId('reader-page-count')).toHaveText('/ 3')
  const pdfPage = page.getByTestId('pdf-page')
  await expect(pdfPage).toHaveCount(1)
  await expect(pdfPage.locator('.textLayer')).toContainText('Chapter One')
  // The page really was drawn (not a blank canvas).
  await expect
    .poll(() =>
      pdfPage.locator('canvas').evaluate((c: HTMLCanvasElement) => {
        const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
        let dark = 0
        for (let i = 0; i < d.length; i += 4) if (d[i]! < 128) dark++
        return dark
      })
    )
    .toBeGreaterThan(50)

  // Turn the page.
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('reader-page-input')).toHaveValue('2')
  await expect(pdfPage.locator('.textLayer')).toContainText('Chapter Two')

  // Highlighter: select words, let go.
  await page.keyboard.press('h')
  const span = pdfPage.locator('.textLayer span', { hasText: 'The boy came to help him.' })
  await span.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
  })
  await pdfPage.dispatchEvent('mouseup')
  await expect(pdfPage.getByTestId('pdf-highlight')).toHaveCount(1)

  // Pen: draw a line.
  await page.keyboard.press('p')
  const box = (await pdfPage.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.7)
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width * (0.2 + i * 0.04), box.y + box.height * 0.7)
  await page.mouse.up()
  await expect(pdfPage.getByTestId('pdf-ink')).toHaveCount(1)

  // Note: click on the page and write.
  await page.keyboard.press('t')
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.15)
  const editor = page.getByTestId('mark-editor')
  await expect(editor).toBeVisible()
  await editor.getByRole('textbox').fill('Remember this page')
  await editor.getByRole('button', { name: 'Done' }).click()
  await expect(editor).toHaveCount(0)
  await expect(pdfPage.getByTestId('pdf-note')).toHaveAttribute('aria-label', 'Note: Remember this page')

  // The list of marks.
  await page.keyboard.press('l')
  await expect(page.getByTestId('marks-list').getByRole('button')).toHaveCount(3)
  await expect(page.getByTestId('marks-list')).toContainText('The boy came to help him.')

  // Zoom and the two-page book view.
  await page.keyboard.press('0')
  const fit = await page.getByTestId('reader-zoom').textContent()
  await page.keyboard.press('+')
  await expect(page.getByTestId('reader-zoom')).not.toHaveText(fit!)
  await page.keyboard.press('0')
  await expect(page.getByTestId('reader-zoom')).toHaveText(fit!)
  await page.keyboard.press('b')
  await expect(page.getByTestId('pdf-page')).toHaveCount(2)
  await expect(page.getByTestId('reader-page-input')).toHaveValue('2–3')
  await page.keyboard.press('b')
  await expect(page.getByTestId('pdf-page')).toHaveCount(1)

  // Everything is still there after reopening the book, which opens at the page it was left on.
  await page.keyboard.press('Escape')
  await expectOnlyPage('reading')
  await expect(page.getByTestId('book-row').filter({ hasText: 'Sea Stories' })).toContainText('Sea Stories.pdf')
  await page.getByTestId('book-row').filter({ hasText: 'Sea Stories' }).getByTestId('read-book').click()
  await expectOnlyPage('reader')
  await expect(page.getByTestId('reader-page-input')).toHaveValue('2')
  await expect(page.getByTestId('pdf-highlight')).toHaveCount(1)
  await expect(page.getByTestId('pdf-ink')).toHaveCount(1)
  await expect(page.getByTestId('pdf-note')).toHaveCount(1)

  // Eraser: click the drawing.
  await page.keyboard.press('e')
  const box2 = (await page.getByTestId('pdf-page').boundingBox())!
  await page.mouse.click(box2.x + box2.width * 0.4, box2.y + box2.height * 0.7)
  await expect(page.getByTestId('pdf-ink')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByTestId('pdf-ink')).toHaveCount(1)

  // A moved file is reported, with a way to find it again.
  await page.keyboard.press('Escape')
  await expectOnlyPage('reading')
  renameSync(file, `${file}.moved`)
  await page.getByTestId('read-book').first().click()
  await expect(page.getByRole('alert')).toContainText('The PDF is not where it was')
  await expect(page.getByRole('button', { name: 'Find the file…' })).toBeVisible()
  renameSync(`${file}.moved`, file)
  await page.keyboard.press('Escape')
})
