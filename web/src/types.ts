import type { Language } from './i18n'

export type User = {
  id: string
  username: string
  displayName: string
  isAdmin: boolean
  language: Language
  timeZone: string
}

export type BackupStatus = {
  lastAt: string | null
  lastSize: number
  count: number
  totalSize: number
  folder: string
  failed: boolean
}

export type Status = { needsSetup: boolean; user: User | null }

export type TodoStatus = 'todo' | 'doing' | 'done'
export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly'
export type TaskView = 'today' | 'upcoming' | 'inbox' | 'all' | 'done'

export type TodoList = { id: string; name: string; color: string | null; sortOrder: number; openCount: number }

export type TodoItem = {
  id: string
  listId: string | null
  parentId: string | null
  title: string
  notes: string | null
  dueDate: string | null // yyyy-mm-dd
  priority: number // 0 none … 3 high
  status: TodoStatus
  tags: string[]
  repeat: Repeat
  repeatInterval: number
  sortOrder: number
  createdAt: string
  completedAt: string | null
  subtasks: TodoItem[]
}

export type ItemInput = {
  title: string
  notes?: string | null
  listId?: string | null
  parentId?: string | null
  dueDate?: string | null
  priority?: number
  status?: TodoStatus
  tags?: string[]
  repeat?: Repeat
  repeatInterval?: number
  sortOrder?: number
}

export type Module = 'todo' | 'calendar' | 'finance' | 'notes' | 'journal'

export type Heatmap = {
  from: string
  to: string
  days: { day: string; count: number }[]
  total: number
  currentStreak: number
  longestStreak: number
}

/** Wall-clock times without an offset, e.g. "2026-12-21T09:30:00", in the user's time zone. */
export type CalendarEvent = {
  id: string
  title: string
  description: string | null
  location: string | null
  start: string
  end: string
  allDay: boolean
  color: string | null
  repeat: Repeat
  repeatInterval: number
  repeatUntil: string | null
}

export type EventInput = Omit<CalendarEvent, 'id'>

export type Occurrence = { start: string; end: string; event: CalendarEvent }

export type TaskDue = { id: string; title: string; dueDate: string; status: TodoStatus; priority: number; listId: string | null }

export type CalendarData = { from: string; to: string; events: Occurrence[]; tasks: TaskDue[] }

export type MoneyKind = 'expense' | 'income'

export type FinanceCategory = { id: string; name: string; kind: MoneyKind; color: string | null }

/** `ron` is the value at `rate`, both fixed when saved; `rateDay` is null for RON or a rate the user typed. */
export type FinanceEntry = {
  id: string
  kind: MoneyKind
  amount: number
  currency: string
  rate: number
  rateDay: string | null
  ron: number
  day: string
  note: string | null
  categoryId: string | null
}

/** No rate: the newest one or, when editing without changing the currency, the entry's own. */
export type EntryInput = Pick<FinanceEntry, 'kind' | 'amount' | 'currency' | 'day' | 'note' | 'categoryId'> & { rate: number | null }

export type MonthTotals = { month: string; income: number; expense: number }

export type FinanceMonth = { month: string; entries: FinanceEntry[]; history: MonthTotals[] }

export type Rates = { day: string | null; rates: Record<string, number> }

/** What a note's editor changes; what the server adds is in Note. */
export type NoteText = { title: string; body: string; tags: string[]; pinned: boolean }
export type Note = NoteText & { id: string; updatedAt: string; version: string | null }
export type NoteSummary = { id: string; title: string; excerpt: string; tags: string[]; pinned: boolean; updatedAt: string }
export type NotesData = { notes: NoteSummary[]; tags: { name: string; count: number }[] }

/** `mood` is 1 (awful) to 5 (great). */
export type PageText = { body: string; mood: number | null }
export type JournalPage = PageText & { day: string; version: string | null }
export type JournalSummary = { day: string; mood: number | null; excerpt: string }
