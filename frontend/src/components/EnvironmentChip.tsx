import { useEffect, useState } from 'react'
import { fetchHealth } from '../api'
import type { Health } from '../types'

const ENVIRONMENT_LABEL: Record<string, string> = { prod: 'PROD', production: 'PROD', qa: 'QA', dev: 'DEV', development: 'DEV' }

let healthRequest: Promise<Health | null> | undefined

/** One request per page load: every page renders its own chip, so they share the answer. A failed request shows nothing. */
function loadHealth() {
  healthRequest ??= Promise.resolve()
    .then(() => fetchHealth())
    .catch(() => null)
  return healthRequest
}

/** PROD is green, QA amber, and anything else (such as DEV) grey. */
function environmentChip(environment: string) {
  const label = ENVIRONMENT_LABEL[environment.toLowerCase()] ?? environment.toUpperCase()
  const colour = label === 'PROD' ? 'bg-leaf-200 text-leaf-600' : label === 'QA' ? 'bg-sunny-300 text-grape-900' : 'bg-gray-200 text-gray-700'
  return { label, colour }
}

/** The server's environment and version, e.g. "QA v0.9.0". Shows nothing until the server answers, or when it cannot. */
export default function EnvironmentChip() {
  const [health, setHealth] = useState<Health | null>(null)

  useEffect(() => {
    loadHealth().then(setHealth)
  }, [])

  if (!health) return null
  const { label, colour } = environmentChip(health.environment)
  return <span className={`chip shrink-0 whitespace-nowrap px-2 py-0.5 text-[10px] ${colour}`}>{`${label} v${health.version}`}</span>
}
