import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { ApiError } from './api'
import { notifyError } from './toast'

declare module '@tanstack/react-query' {
  interface Register {
    /** inlineErrors: the screen shows this request's errors itself (a form), so no pop-up. */
    queryMeta: { inlineErrors?: boolean }
    mutationMeta: { inlineErrors?: boolean }
  }
}

/**
 * A 401 anywhere means the session ended (expired, password changed, account deleted): re-check, which shows the login.
 * Any other failure pops up, unless the screen shows it itself.
 */
export function onRequestError(error: unknown, meta: { inlineErrors?: boolean } | undefined) {
  if (error instanceof ApiError && error.status === 401) {
    void queryClient.invalidateQueries({ queryKey: ['status'] })
    return
  }
  if (!meta?.inlineErrors) notifyError(error)
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (error, query) => onRequestError(error, query.meta) }),
  mutationCache: new MutationCache({ onError: (error, _vars, _ctx, mutation) => onRequestError(error, mutation.meta) }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
    },
  },
})
