import { useEffect } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { clientId } from './api'
import { useMe } from './auth'
import { flushDrafts, sendLeftovers } from './drafts'

/** What to refetch when the server says a module changed. */
const affects: Record<string, QueryKey[]> = {
  todo: [['todo'], ['calendar'], ['activity']], // tasks with a due date show on the calendar
  calendar: [['calendar'], ['activity']],
  finance: [['finance'], ['activity']],
  notes: [['notes'], ['activity']],
  journal: [['journal'], ['activity']],
  me: [['status']], // name, language, time zone; or the session ended (password changed, account deleted)
}

/**
 * Live sync: a change on one device shows up on the others within a moment. The server keeps a Server-Sent Events
 * stream open and names each module that changed; this refetches its data the usual way.
 *
 * Only a visible tab listens. Over plain http a browser allows six connections per server, and every stream holds one:
 * six open tabs would leave none for requests. A tab coming back into view reconnects and catches up.
 */
export function useLiveSync() {
  const qc = useQueryClient()
  const { id: userId } = useMe()
  useEffect(() => {
    let source: EventSource | null = null
    let retry: number | undefined
    let connectedBefore = false

    const disconnect = () => {
      window.clearTimeout(retry)
      source?.close()
      source = null
    }

    const connect = () => {
      disconnect()
      if (document.hidden) {
        void flushDrafts(userId) // a phone may close the app any moment now
        connectedBefore = true // whatever it loaded in the background may be old by the time it's looked at
        return
      }
      source = new EventSource(`/api/live?user=${userId}`)
      source.addEventListener('hello', () => {
        // Back after a drop (sleep, tunnel down, server restart): catch up on whatever was missed meanwhile.
        if (connectedBefore) void qc.invalidateQueries()
        connectedBefore = true
        // The server is back: send whatever was written without it.
        void flushDrafts(userId).then(() => sendLeftovers(userId))
      })
      source.addEventListener('change', (e) => {
        const [module, client] = (e as MessageEvent<string>).data.split(' ')
        if (client === clientId) return // this tab made the change and already refreshed
        for (const queryKey of affects[module] ?? []) void qc.invalidateQueries({ queryKey })
      })
      source.onerror = () => {
        // A dropped connection retries by itself; a refused one (server down, signed out) closes, so try again later.
        if (source?.readyState === EventSource.CLOSED) {
          retry = window.setTimeout(connect, 15_000)
          void qc.invalidateQueries({ queryKey: ['status'] }) // refused: perhaps someone else is signed in now
        }
      }
    }

    connect()
    document.addEventListener('visibilitychange', connect)
    return () => {
      document.removeEventListener('visibilitychange', connect)
      disconnect()
    }
  }, [qc, userId])
}
