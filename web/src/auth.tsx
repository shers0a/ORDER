import { createContext, useContext } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, apiUser, setApiUser } from './api'
import { queryClient } from './queryClient'
import type { Status, User } from './types'

export function useStatus() {
  // App shows its own "can't reach the server" screen for this one.
  return useQuery({
    queryKey: ['status'],
    queryFn: async () => {
      const status = await api.get<Status>('/api/auth/status')
      switchUser(status.user)
      return status
    },
    meta: { inlineErrors: true },
  })
}

export const MeContext = createContext<User | null>(null)

/** The signed-in user. Only use below the sign-in gate in App. */
export function useMe(): User {
  const me = useContext(MeContext)
  if (!me) throw new Error('useMe used outside the signed-in app')
  return me
}

/**
 * However the user changes (signing in or out here or in another tab, a session that ended), nothing cached for the
 * previous one may be seen by the next.
 */
function switchUser(user: User | null) {
  const id = user?.id ?? null
  if (id === apiUser()) return
  setApiUser(id)
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'status' })
}

function setStatus(user: User | null) {
  switchUser(user)
  // Not queryClient.clear(): App is watching this query, and would never hear that it changed.
  queryClient.setQueryData<Status>(['status'], { needsSetup: false, user })
}

export function signedIn(user: User) {
  setStatus(user)
}

export async function signOut() {
  await api.post('/api/auth/logout')
  await queryClient.cancelQueries()
  setStatus(null)
}
