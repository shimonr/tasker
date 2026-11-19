import type { User } from '../types'
import { avatarFor } from '../lib/tasks'

type AvatarUser = Pick<User, 'id' | 'avatar' | 'avatar_photo' | 'color'>

interface AvatarProps {
  user: AvatarUser
  className?: string
}

/** Someone's picture: their photo when they have one, otherwise their emoji on their colour. */
export default function Avatar({ user, className = 'h-10 w-10 text-2xl' }: AvatarProps) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`}
      style={{ backgroundColor: user.color ?? undefined }}
      aria-hidden="true"
    >
      {user.avatar_photo ? <img src={user.avatar_photo} alt="" className="h-full w-full object-cover" /> : avatarFor(user)}
    </span>
  )
}
