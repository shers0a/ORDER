import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import type { ItemInput, TaskView, TodoItem, TodoList } from './types'

export function useTasks(view: TaskView, listId?: string) {
  const params = new URLSearchParams({ view })
  if (listId) params.set('listId', listId)
  return useQuery({
    queryKey: ['todo', 'items', view, listId ?? null],
    queryFn: () => api.get<TodoItem[]>(`/api/todo/items?${params}`),
  })
}

export function useLists() {
  return useQuery({ queryKey: ['todo', 'lists'], queryFn: () => api.get<TodoList[]>('/api/todo/lists') })
}

/** Every task change can move tasks between views, list counts, the calendar and the activity chart: refresh them all. */
function useInvalidate() {
  const qc = useQueryClient()
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: ['todo'] }),
    qc.invalidateQueries({ queryKey: ['activity'] }),
    qc.invalidateQueries({ queryKey: ['calendar'] }), // tasks with a due date show on the calendar
  ])
}

export function useTaskMutations() {
  const onSuccess = useInvalidate()
  return {
    create: useMutation({ mutationFn: (input: ItemInput) => api.post<TodoItem>('/api/todo/items', input), onSuccess }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: ItemInput }) => api.put<TodoItem>(`/api/todo/items/${id}`, input),
      onSuccess,
      meta: { inlineErrors: true }, // the task editor shows them
    }),
    toggle: useMutation({
      mutationFn: (item: Pick<TodoItem, 'id' | 'status'>) =>
        api.post(`/api/todo/items/${item.id}/${item.status === 'done' ? 'reopen' : 'complete'}`),
      onSuccess,
    }),
    remove: useMutation({ mutationFn: (id: string) => api.del(`/api/todo/items/${id}`), onSuccess }),
  }
}

export function useListMutations() {
  const onSuccess = useInvalidate()
  return {
    create: useMutation({ mutationFn: (name: string) => api.post<TodoList>('/api/todo/lists', { name }), onSuccess }),
    rename: useMutation({
      mutationFn: (list: TodoList) => api.put<TodoList>(`/api/todo/lists/${list.id}`, list),
      onSuccess,
    }),
    remove: useMutation({ mutationFn: (id: string) => api.del(`/api/todo/lists/${id}`), onSuccess }),
  }
}

/** The fields of a task, as the API takes them back on update. */
export function toInput(item: TodoItem): ItemInput {
  const { title, notes, listId, parentId, dueDate, priority, status, tags, repeat, repeatInterval, sortOrder } = item
  return { title, notes, listId, parentId, dueDate, priority, status, tags, repeat, repeatInterval, sortOrder }
}

/** "Buy milk #home #errands" → title "Buy milk", tags [home, errands]. */
export function parseQuickAdd(text: string): { title: string; tags: string[] } {
  const tags = [...text.matchAll(/(?:^|\s)#([\p{L}\p{N}_-]+)/gu)].map((m) => m[1].toLowerCase())
  const title = text.replace(/(?:^|\s)#[\p{L}\p{N}_-]+/gu, '').trim()
  return { title: title || text.trim(), tags }
}
