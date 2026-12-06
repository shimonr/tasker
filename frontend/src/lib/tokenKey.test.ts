import { TOKEN_KEY } from './tokenKey'

describe('TOKEN_KEY', () => {
  it('is namespaced by the base path of the app', () => {
    expect(TOKEN_KEY).toBe(`tasker_token:${import.meta.env.BASE_URL}`)
    expect(TOKEN_KEY).not.toBe('tasker_token')
  })
})
