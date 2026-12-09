import { addDays, toISODate } from '@shared/date'
import type { Repos } from './repos'

const WELCOME = `Paperboard is a quiet dashboard that looks like a sheet of e-paper.

Everything you write here stays on this computer, in a small SQLite file. Nothing is sent anywhere.

A few things to try:
- Press 1 to 5 to turn the page: Clock, Tasks, Calendar, Notes, Focus.
- Press N to add a task from anywhere.
- Press , (comma) to open Settings. Try the Night theme or the Roman clock face.
- Space starts and pauses the focus timer on the Focus page.

Notes save themselves while you type. Delete this one whenever you like.`

/** Inserts sample data. Called once, on first run, when the database is empty. */
export function seedSampleData(repos: Repos, today = toISODate(new Date())): void {
  const { tasks, events, notes } = repos

  tasks.create({ title: 'Reply to project emails', priority: 3, due_date: today })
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
}
