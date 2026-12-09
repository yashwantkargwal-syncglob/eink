import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'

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
  { key: ',', id: 'settings', marker: 'Keyboard shortcuts' }
] as const

test.beforeAll(async () => {
  userData = mkdtempSync(join(tmpdir(), 'paperboard-e2e-'))
  app = await electron.launch({
    args: [join(__dirname, '..', 'out', 'main', 'index.js')],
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
