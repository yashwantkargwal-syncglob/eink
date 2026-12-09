import { dayOfYear } from '@shared/date'

export interface Quote {
  text: string
  author: string
}

/** Short public-domain quotes. One is shown per day. */
export const QUOTES: Quote[] = [
  { text: 'Well begun is half done.', author: 'Aristotle' },
  { text: 'Nothing will come of nothing.', author: 'William Shakespeare' },
  { text: 'Simplicity is the ultimate sophistication.', author: 'Leonardo da Vinci' },
  { text: 'It is not that we have a short time to live, but that we waste a lot of it.', author: 'Seneca' },
  { text: 'The secret of getting ahead is getting started.', author: 'Mark Twain' },
  { text: 'Our life is frittered away by detail. Simplify, simplify.', author: 'Henry David Thoreau' },
  { text: 'Nothing is particularly hard if you divide it into small jobs.', author: 'Henry Ford' },
  { text: 'He who has a why to live can bear almost any how.', author: 'Friedrich Nietzsche' },
  { text: 'Lost time is never found again.', author: 'Benjamin Franklin' },
  { text: 'Do what you can, with what you have, where you are.', author: 'Theodore Roosevelt' },
  { text: 'The mind is everything. What you think you become.', author: 'Buddha' },
  { text: 'Quality is not an act, it is a habit.', author: 'Aristotle' },
  { text: 'Little by little, one travels far.', author: 'J. R. R. Tolkien' },
  { text: 'Adopt the pace of nature: her secret is patience.', author: 'Ralph Waldo Emerson' },
  { text: 'Begin, be bold, and venture to be wise.', author: 'Horace' },
  { text: 'You must do the thing you think you cannot do.', author: 'Eleanor Roosevelt' },
  { text: 'We are what we repeatedly do.', author: 'Will Durant' },
  { text: 'Patience is bitter, but its fruit is sweet.', author: 'Jean-Jacques Rousseau' },
  { text: 'Wherever you go, go with all your heart.', author: 'Confucius' },
  { text: 'The best way out is always through.', author: 'Robert Frost' },
  { text: 'Order and simplification are the first steps toward mastery.', author: 'Thomas Mann' },
  { text: 'Life is really simple, but we insist on making it complicated.', author: 'Confucius' },
  { text: 'One today is worth two tomorrows.', author: 'Benjamin Franklin' },
  { text: 'Knowing is not enough; we must apply.', author: 'Johann Wolfgang von Goethe' },
  { text: 'A journey of a thousand miles begins with a single step.', author: 'Laozi' },
  { text: 'The future depends on what you do today.', author: 'Mahatma Gandhi' },
  { text: 'Write it on your heart that every day is the best day in the year.', author: 'Ralph Waldo Emerson' },
  { text: 'Energy and persistence conquer all things.', author: 'Benjamin Franklin' },
  { text: 'Dost thou love life? Then do not squander time.', author: 'Benjamin Franklin' },
  { text: 'Slow and steady wins the race.', author: 'Aesop' },
  { text: 'Be not afraid of going slowly; be afraid only of standing still.', author: 'Chinese proverb' }
]

export function quoteOfTheDay(d: Date): Quote {
  return QUOTES[(dayOfYear(d) + d.getFullYear()) % QUOTES.length]
}
