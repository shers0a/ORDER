import { useSyncExternalStore } from 'react'
import { useMe } from './auth'
import { todayIn } from './dates'

function subscribe(listener: () => void) {
  const timer = window.setInterval(listener, 15_000)
  document.addEventListener('visibilitychange', listener) // timers sleep in the background
  return () => {
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', listener)
  }
}

/** Today in the user's time zone, moving on at midnight even if the page just stays open. */
export function useToday(): string {
  const { timeZone } = useMe()
  return useSyncExternalStore(subscribe, () => todayIn(timeZone))
}
