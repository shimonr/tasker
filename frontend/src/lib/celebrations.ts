const KEY = 'celebrations'

/** Celebrations (confetti and pop-ups) are on, unless someone has switched them off on this device. */
export function celebrationsEnabled(): boolean {
  return localStorage.getItem(KEY) !== 'false'
}

export function setCelebrationsEnabled(on: boolean): void {
  localStorage.setItem(KEY, String(on))
}
