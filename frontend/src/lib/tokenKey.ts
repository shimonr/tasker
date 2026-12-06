/** Where the sign-in token lives. Includes the base path, so apps and environments sharing one origin never share a token. */
export const TOKEN_KEY = `tasker_token:${import.meta.env.BASE_URL}`
