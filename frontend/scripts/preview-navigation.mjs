import { setTimeout as delay } from 'node:timers/promises'

export async function openPreview(page, url) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await page.goto(url)
    } catch (error) {
      if (attempt >= 3 || !error.message.includes('net::ERR_CONNECTION_RESET')) throw error
      await delay(500 * attempt)
    }
  }
}
