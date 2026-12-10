import { addDays, toISODate } from '@shared/date'
import type { Repos } from './repos'

const WELCOME = `Paperboard is a quiet dashboard that looks like a sheet of e-paper.

Everything you write here stays on this computer, in a small SQLite file. Nothing is sent anywhere.

A few things to try:
- Press 1 to 7 to turn the page: Clock, Tasks, Calendar, Notes, Focus, Progress, Apps.
- Press N to add a task from anywhere. Ctrl+Shift+Space adds one even from other apps.
- Write #tags in a task title, e.g. "Call the bank #home".
- Press , (comma) to open Settings. Try the Night theme or the Roman clock face.
- Space starts and pauses the focus timer on the Focus page.

Notes save themselves while you type. Delete this one whenever you like.`

/** Inserts sample data. Called once, on first run, when the database is empty. */
export function seedSampleData(repos: Repos, today = toISODate(new Date())): void {
  const { tasks, events, notes, habits, books, countdowns } = repos

  const emails = tasks.create({ title: 'Reply to project emails #work', priority: 3, due_date: today })
  tasks.create({ title: 'Answer the budget question', parent_id: emails.id })
  tasks.create({ title: 'Send the meeting notes', parent_id: emails.id })
  tasks.create({ title: 'Water the plants #home', priority: 1, due_date: today, rrule: 'FREQ=WEEKLY;BYDAY=SA' })
  tasks.create({ title: 'Renew library books', priority: 3, due_date: addDays(today, -1) })
  tasks.create({ title: 'Read 20 pages', priority: 2, due_date: addDays(today, 1) })
  tasks.create({ title: 'Plan next week', priority: 2, due_date: addDays(today, 3) })
  tasks.create({ title: 'Back up photos', priority: 1, due_date: null })
  const done = tasks.create({ title: 'Install Paperboard', priority: 2, due_date: today })
  tasks.update(done.id, { done: true })

  events.create({ date: today, time: '09:30', title: 'Morning stand-up' })
  events.create({ date: addDays(today, 2), time: '14:00', title: 'Dentist appointment' })
  events.create({ date: addDays(today, 5), time: null, title: 'Mum’s birthday' })
  events.create({ date: addDays(today, -3), time: '19:00', title: 'Book club' })

  notes.create({ title: 'Welcome to Paperboard', body: WELCOME })

  const water = habits.create('Drink 8 glasses of water')
  const walk = habits.create('Walk 30 minutes')
  habits.create('Read 10 pages')
  for (const d of [-3, -2, -1]) habits.set(water.id, addDays(today, d), true)
  habits.set(walk.id, addDays(today, -1), true)

  const book = books.create({ title: 'The Old Man and the Sea', author: 'Ernest Hemingway', total_pages: 128 })
  books.update(book.id, { current_page: 40 })

  countdowns.create({ title: 'Holiday trip', date: addDays(today, 24) })
}
