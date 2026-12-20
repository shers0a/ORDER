import type { Language } from './i18n'

export type User = {
  id: string
  username: string
  displayName: string
  isAdmin: boolean
  language: Language
  timeZone: string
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
