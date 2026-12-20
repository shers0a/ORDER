/** Dates travel as 'yyyy-mm-dd' strings; arithmetic happens on UTC midnights so time zones never shift a day. */

export function todayIn(timeZone: string): string {
  // en-CA formats as yyyy-mm-dd
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

export function parseDay(day: string): Date {
  return new Date(`${day}T00:00:00Z`)
}

export function formatDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day)
  d.setUTCDate(d.getUTCDate() + n)
  return formatDay(d)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / 86_400_000)
}

/** Monday = 0 … Sunday = 6 (weeks start on Monday in Romania). */
export function weekday(day: string): number {
  return (parseDay(day).getUTCDay() + 6) % 7
}

export function displayDay(day: string, locale: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) {
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: 'UTC' }).format(parseDay(day))
}
