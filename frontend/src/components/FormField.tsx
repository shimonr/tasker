import type { InputHTMLAttributes } from 'react'

/** A labelled text-style input with the shared look, and an optional hint under it. */
export default function FormField({ id, label, hint, ...input }: { id: string; label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input id={id} className="input" aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-grape-700">
          {hint}
        </p>
      )}
    </div>
  )
}

/** A native colour picker wrapped in the shared label style. */
export function ColorField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (color: string) => void }) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type="color"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-12 w-full cursor-pointer rounded-2xl border-2 border-grape-100 bg-white p-1"
      />
    </div>
  )
}
