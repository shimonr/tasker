/** The event that asks the section with this id to open itself, scroll into view and flash. Nothing happens if it is not on the page. */
export const REVEAL_EVENT = 'tasker:reveal'

export function revealSection(id: string): void {
  window.dispatchEvent(new CustomEvent(REVEAL_EVENT, { detail: id }))
}
