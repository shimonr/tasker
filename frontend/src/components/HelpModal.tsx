import { useState } from 'react'
import { createPortal } from 'react-dom'
import { helpFor } from '../lib/help'
import type { User } from '../types'
import Modal from './Modal'

interface HelpModalProps {
  user: User
  onClose: () => void
}

/**
 * The ℹ️ Help dialog, written for the signed-in user's role. One topic is open at a time; the first starts open.
 * Like the settings, it is drawn on the page body: the top bar blurs its background, which would trap a fixed dialog inside it.
 */
export default function HelpModal({ user, onClose }: HelpModalProps) {
  const guide = helpFor(user.role)
  const [openId, setOpenId] = useState<string | null>(guide.topics[0].id)

  return createPortal(
    <Modal title={guide.title} subtitle={guide.subtitle} onClose={onClose}>
      <div className="space-y-2">
        {guide.topics.map((topic) => {
          const open = openId === topic.id
          return (
            <section key={topic.id} className="rounded-3xl border-2 border-grape-100 bg-white">
              <h4>
                <button
                  type="button"
                  id={`help-${topic.id}-button`}
                  aria-expanded={open}
                  aria-controls={`help-${topic.id}-panel`}
                  onClick={() => setOpenId(open ? null : topic.id)}
                  className="flex min-h-[44px] w-full items-center gap-3 px-4 py-2 text-left text-lg font-bold text-grape-900"
                >
                  <span aria-hidden="true" className="text-2xl">
                    {topic.emoji}
                  </span>
                  <span className="min-w-0 flex-1">{topic.heading}</span>
                  <span aria-hidden="true" className="shrink-0 text-grape-400">
                    {open ? '➖' : '➕'}
                  </span>
                </button>
              </h4>
              {open && (
                <div id={`help-${topic.id}-panel`} role="region" aria-labelledby={`help-${topic.id}-button`} className="space-y-3 px-4 pb-4 text-grape-700">
                  {topic.paragraphs.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                  {topic.bullets.length > 0 && (
                    <ul className="list-disc space-y-1.5 pl-5">
                      {topic.bullets.map((bullet) => (
                        <li key={bullet}>{bullet}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          )
        })}
      </div>
      <button type="button" className="btn-primary mt-5 w-full" onClick={onClose}>
        Got it!
      </button>
    </Modal>,
    document.body,
  )
}
