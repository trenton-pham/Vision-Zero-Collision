import assert from 'node:assert/strict'
import test from 'node:test'
import { openPreview } from './preview-navigation.mjs'

const reset = new Error('page.goto: net::ERR_CONNECTION_RESET at https://preview.test/')

test('initial navigation recovers after connection resets', async () => {
  let calls = 0
  const page = {
    async goto(url) {
      if (++calls < 3) throw reset
      return url
    },
  }
  assert.equal(await openPreview(page, 'https://preview.test/'), 'https://preview.test/')
  assert.equal(calls, 3)
})

for (const [error, attempts] of [[reset, 3], [new Error('page.goto: Timeout exceeded'), 1]]) {
  test(`stops after ${attempts} attempt(s) for ${error.message}`, async () => {
    let calls = 0
    const page = { async goto() { calls++; throw error } }
    await assert.rejects(openPreview(page, 'https://preview.test/'), error)
    assert.equal(calls, attempts)
  })
}
