import { createContext, useContext } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import { queryClient } from './queryClient'
import type { Status, User } from './types'

export function useStatus() {
  // App shows its own "can't reach the server" screen for this one.
  return useQuery({ queryKey: ['status'], queryFn: () => api.get<Status>('/api/auth/status'), meta: { inlineErrors: true } })
}

export const MeContext = createContext<User | null>(null)

/** The signed-in user. Only use below the sign-in gate in App. */
export function useMe(): User {
  const me = useContext(MeContext)
  if (!me) throw new Error('useMe used outside the signed-in app')
  return me
}

export function signedIn(user: User) {
  queryClient.setQueryData<Status>(['status'], { needsSetup: false, user })
}

export async function signOut() {
  await api.post('/api/auth/logout')
  queryClient.clear() // drop every cached piece of this user's data
  queryClient.setQueryData<Status>(['status'], { needsSetup: false, user: null })
}
