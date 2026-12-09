import type { PaperboardApi } from '../shared/types'

declare global {
  interface Window {
    api: PaperboardApi
  }
}

export {}
