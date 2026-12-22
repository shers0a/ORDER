import { useEffect, useState, useSyncExternalStore } from 'react'
import { ApiError, api, apiUser, clientId } from './api'
import { useMe } from './auth'
import i18n from './i18n'
import { onRequestError, queryClient } from './queryClient'
import { notify, notifyError } from './toast'

/**
 * Autosave for things people write (notes, journal pages), built so text is never lost:
 *  - every keystroke is kept in this browser's storage until the server has it, so a dropped tunnel, a closed tab or an
 *    expired session costs nothing: it is sent when the page, or the app, is next open;
 *  - every save names the version it started from. If another device saved meanwhile, the server refuses, and the user
 *    picks which text to keep;
 *  - every save names the user it belongs to: if someone else has signed in since, the server refuses that too.
 * `url` both reads (GET) and saves (PUT) the document.
 */
export type Versioned = { version: string | null }

export type DraftStatus =
  | 'clean' | 'dirty' | 'saving' | 'saved'
  | 'offline' // couldn't be sent; kept here, trying again
  | Stuck

/** Only the user can sort these out. */
type Stuck =
  | 'invalid' // the server won't take it (too long…): `error` says why
  | 'conflict' // another device changed it: `theirs`
  | 'gone' // another device deleted it

export type DraftState<V> = { value: V; status: DraftStatus; error?: string; theirs?: V }

type Kind<V> = {
  /** The editable part of what the server sends. */
  pick: (doc: V) => V
  /** Nothing written: not worth creating on the server. */
  isEmpty: (value: V) => boolean
}

const saveDelay = 800
const retryDelay = 5_000
/** Another tab's text this fresh is probably still being typed there. */
const settleTime = 10_000

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** A short fingerprint of a text, to recognise it later without keeping it. */
function print(value: unknown): string {
  const s = JSON.stringify(value)
  let a = 0x811c9dc5
  let b = 5381
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = (Math.imul(b, 33) + c) | 0
  }
  return `${s.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`
}

// ---------------- what this browser keeps ----------------

/**
 * `sent`: fingerprints of texts sent without hearing back. If the server turns out to have one of those, the save did
 * arrive and only its answer was lost: that is our own text, not another device's.
 */
type Stored = { value: Record<string, unknown>; version: string | null; at: number; by?: string; sent?: string[]; stuck?: Stuck }

/**
 * Each tab keeps its own copy: two may have the same note open. The id survives a reload, so a tab finds its own text
 * again, but it's only in sessionStorage between two pages: duplicating a tab copies that storage, and two living tabs
 * with one id would delete each other's text.
 */
const tabId = (() => {
  try {
    const id = sessionStorage.getItem('order.tab') ?? clientId
    sessionStorage.removeItem('order.tab')
    window.addEventListener('pagehide', () => sessionStorage.setItem('order.tab', id))
    window.addEventListener('pageshow', () => sessionStorage.removeItem('order.tab')) // back from the browser's page cache
    return id
  } catch {
    return clientId
  }
})()

const prefix = (userId: string) => `order.draft.${userId}.`
const storageKey = (userId: string, url: string) => `${prefix(userId)}${url}#${tabId}`
const urlOf = (userId: string, key: string) => key.slice(prefix(userId).length).split('#')[0]

function readStored(key: string): Stored | null {
  try {
    const s = JSON.parse(localStorage.getItem(key) ?? 'null') as Stored | null
    return s && s.value && typeof s.value === 'object' ? s : null
  } catch {
    return null
  }
}

const storageListeners = new Set<() => void>()
/** Told a moment later: drafts are opened while React is drawing. */
const storageChanged = () => queueMicrotask(() => storageListeners.forEach((l) => l()))

function writeStored(key: string, stored: Stored) {
  try {
    localStorage.setItem(key, JSON.stringify(stored))
  } catch {
    /* storage full or blocked: autosave still runs, only without the safety net */
  }
}

function removeStored(key: string) {
  localStorage.removeItem(key)
  storageChanged()
}

const storedKeys = (userId: string) => Object.keys(localStorage).filter((k) => k.startsWith(prefix(userId)))

/** Unsaved text for a document: this tab's own, or else the newest that another tab left behind. */
function findStored(userId: string, url: string): { key: string; kept: Stored } | null {
  const own = storageKey(userId, url)
  const mine = readStored(own)
  if (mine) return { key: own, kept: mine }
  return storedKeys(userId)
    .filter((key) => urlOf(userId, key) === url)
    .flatMap((key) => {
      const kept = readStored(key)
      return kept && (kept.stuck || Date.now() - kept.at > settleTime) ? [{ key, kept }] : []
    })
    .sort((a, b) => b.kept.at - a.kept.at)[0] ?? null
}

/** Is there text for this document that the server doesn't have? */
export const hasDraft = (userId: string, url: string) => findStored(userId, url) !== null

// ---------------- the query cache ----------------

/** The query that holds the document: /api/notes/<id> → ['notes', 'doc', <id>]. Lists are under ['notes', 'list', …]. */
export const docKey = (url: string) => {
  const [, , module, id] = url.split('/')
  return [module, 'doc', id]
}

function putInCache(userId: string, url: string, doc: unknown) {
  if (apiUser() !== userId) return // someone else has signed in while this was on its way
  const key = docKey(url)
  queryClient.setQueryData(key, doc)
  void queryClient.invalidateQueries({ queryKey: [key[0], 'list'] })
  void queryClient.invalidateQueries({ queryKey: ['activity'] })
}

// ---------------- a document being written ----------------

/** Drafts on screen, or with text still to send, by user and url. */
const open = new Map<string, Draft<never>>()

export class Draft<V extends object> {
  private state: DraftState<V>
  private version: string | null
  /** In a conflict: the version of `theirs`, the one the user is deciding about. */
  private theirsVersion: string | null = null
  private sent: string[] = []
  private listeners = new Set<() => void>()
  private timer: number | undefined
  private saving: Promise<void> | null = null
  private dropped = false
  private readonly userId: string
  private readonly url: string
  private readonly kind: Kind<V>

  constructor(userId: string, url: string, kind: Kind<V>, doc: V & Versioned) {
    this.userId = userId
    this.url = url
    this.kind = kind
    this.version = doc.version
    const theirs = kind.pick(doc)
    this.state = { value: theirs, status: 'clean' }

    const found = findStored(userId, url)
    if (!found) return
    const { kept } = found
    const mine = kept.value as V
    this.sent = kept.sent ?? []
    if (found.key !== this.key) localStorage.removeItem(found.key) // taken over from a tab that's gone
    if (same(mine, theirs)) {
      removeStored(this.key)
      return
    }
    if (kept.version === doc.version || this.sent.includes(print(theirs))) {
      this.state = { value: mine, status: 'dirty' }
      this.schedule(0)
    } else {
      this.version = kept.version
      this.theirsVersion = doc.version
      this.state = doc.version === null ? { value: mine, status: 'gone' } : { value: mine, status: 'conflict', theirs }
    }
    this.keep()
  }

  private get key() {
    return storageKey(this.userId, this.url)
  }

  getState = () => this.state

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    this.register()
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0) this.leave()
    }
  }

  register() {
    if (!this.dropped) open.set(prefix(this.userId) + this.url, this as unknown as Draft<never>)
  }

  private unregister() {
    const key = prefix(this.userId) + this.url
    if ((open.get(key) as unknown) === this) open.delete(key)
  }

  private set(state: Partial<DraftState<V>>) {
    this.state = { ...this.state, ...state }
    this.listeners.forEach((l) => l())
  }

  private setStuck(status: Stuck, more: Partial<DraftState<V>> = {}) {
    this.set({ status, ...more })
    this.keep()
    storageChanged()
  }

  private get unsaved() {
    return this.state.status !== 'clean' && this.state.status !== 'saved'
  }

  edit(change: Partial<V>) {
    const value = { ...this.state.value, ...change }
    if (this.dropped || same(value, this.state.value)) return
    // In a conflict (or once deleted) the user decides first; keep what they type meanwhile.
    const waiting = this.state.status === 'conflict' || this.state.status === 'gone'
    this.set({ value, status: waiting ? this.state.status : 'dirty', error: undefined })
    this.keep()
    this.register() // the last words may come just as the page closes
    if (!waiting) this.schedule(saveDelay)
  }

  private keep() {
    const { value, status } = this.state
    writeStored(this.key, {
      value: value as Record<string, unknown>, version: this.version, at: Date.now(), by: clientId, sent: this.sent,
      stuck: status === 'conflict' || status === 'gone' || status === 'invalid' ? status : undefined,
    })
  }

  /** Removes this draft's stored copy; never one that something else has written there since. */
  private forget() {
    const kept = readStored(this.key)
    if (!kept || (kept.by ?? clientId) === clientId) removeStored(this.key)
  }

  /** What the server has now (a refetch, live sync). Taken over only when there is nothing of the user's to lose. */
  adopt(doc: V & Versioned) {
    if (this.state.status === 'conflict' && doc.version !== this.theirsVersion && doc.version !== this.version) {
      this.showTheirs(doc) // changed yet again: the user must be choosing between the real two
      return
    }
    if (this.unsaved || this.saving || doc.version === this.version) return
    this.version = doc.version
    this.set({ value: this.kind.pick(doc), status: 'clean' })
  }

  private showTheirs(doc: V & Versioned) {
    if (doc.version === null) return this.setStuck('gone', { theirs: undefined })
    this.theirsVersion = doc.version
    this.setStuck('conflict', { theirs: this.kind.pick(doc) })
  }

  private schedule(delay: number) {
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => void this.flush(), delay)
  }

  /** Sends what isn't saved yet, now. */
  async flush(): Promise<void> {
    window.clearTimeout(this.timer)
    if (this.saving) return this.saving
    if (this.dropped || !['dirty', 'offline'].includes(this.state.status)) return
    this.saving = this.send().finally(() => {
      this.saving = null
      // Typed while that was on its way.
      if (this.state.status === 'dirty' && !this.dropped) this.schedule(this.listeners.size ? saveDelay : 0)
    })
    return this.saving
  }

  private async send() {
    const value = this.state.value
    if (this.version === null && this.kind.isEmpty(value)) {
      this.forget()
      this.set({ status: 'clean' })
      return
    }
    this.set({ status: 'saving' })
    this.sent = [...new Set([...this.sent, print(value)])].slice(-20)
    try {
      const doc = await api.put<V & Versioned>(this.url, { ...value, version: this.version }, this.userId)
      if (!this.dropped) await this.done(doc, value)
    } catch (e) {
      if (this.dropped) return
      const error = e instanceof ApiError ? e : new ApiError(0, {})
      if (error.status === 409) return this.compare()
      if (error.status === 404) return this.setStuck('gone')
      if (error.status === 400 || error.status === 413) {
        // If more was typed meanwhile, try that before complaining.
        if (same(this.state.value, value)) this.setStuck('invalid', { error: error.code() })
        else this.set({ status: 'dirty' })
        return
      }
      const wasOffline = this.state.error !== undefined
      this.set({ status: 'offline', error: error.code() })
      if (error.status === 401) {
        // Signed out, or someone else is signed in now: this shows who. The text waits here for its owner.
        onRequestError(error, { inlineErrors: true })
        return
      }
      if (this.listeners.size === 0 && !wasOffline) notify(i18n.t('drafts.keptTitle'), i18n.t('drafts.kept'))
      this.schedule(retryDelay)
    }
  }

  /** The server has `saved`, a text of ours. Something newer may have been typed since. */
  private async done(doc: V & Versioned, saved: V) {
    this.version = doc.version
    this.sent = []
    // A refetch that started before this save would bring the old text back.
    if (apiUser() === this.userId) await queryClient.cancelQueries({ queryKey: docKey(this.url) })
    putInCache(this.userId, this.url, doc)
    if (same(this.state.value, saved)) {
      this.forget()
      this.set({ status: 'saved', error: undefined })
      if (this.listeners.size === 0) this.unregister()
    } else {
      this.set({ status: 'dirty', error: undefined })
      this.keep()
    }
  }

  /** The server has a version we don't know: another device's, or our own if a save's answer got lost on the way. */
  private async compare() {
    try {
      const doc = await api.get<V & Versioned>(this.url, this.userId)
      if (this.dropped) return
      const theirs = this.kind.pick(doc)
      if (this.sent.includes(print(theirs)) || same(theirs, this.state.value)) return await this.done(doc, theirs)
      this.showTheirs(doc)
    } catch (e) {
      if (this.dropped) return
      if (e instanceof ApiError && e.status === 404) return this.setStuck('gone')
      this.set({ status: 'offline' })
      if (e instanceof ApiError && e.status === 401) onRequestError(e, { inlineErrors: true })
      else this.schedule(retryDelay)
    }
  }

  /** Conflict: write my text over theirs, the version the user was shown. If it moved on since, the server refuses. */
  async keepMine() {
    this.version = this.theirsVersion
    await this.resend()
  }

  /** Deleted on another device, but the text is still here: make it again. */
  async restore() {
    this.version = null
    await this.resend()
  }

  private async resend() {
    this.set({ status: 'dirty', theirs: undefined })
    this.keep()
    storageChanged()
    await this.flush()
    if (this.getState().status === 'saved') this.offerNext()
  }

  async takeTheirs() {
    try {
      const doc = await api.get<V & Versioned>(this.url, this.userId)
      this.version = doc.version
      this.sent = []
      this.set({ value: this.kind.pick(doc), status: 'clean', theirs: undefined })
      this.forget()
      putInCache(this.userId, this.url, doc)
      this.offerNext()
    } catch (e) {
      notifyError(e)
    }
  }

  /** One decision made: if another tab left a different text of the same document waiting, that one is next. */
  private offerNext() {
    const next = findStored(this.userId, this.url)
    if (!next?.kept.stuck || next.key === this.key) return
    localStorage.removeItem(next.key)
    const theirs = this.state.value
    if (!same(next.kept.value, theirs)) {
      this.theirsVersion = this.version
      this.version = next.kept.version
      this.setStuck('conflict', { value: next.kept.value as V, theirs })
    }
    storageChanged()
  }

  /** Forget the text (the document is being deleted). Waits for a save that's under way, so it can't undo the delete. */
  async drop() {
    this.close()
    removeStored(this.key)
    await this.saving
  }

  /** Stops sending, keeping what's stored. */
  close() {
    this.dropped = true
    window.clearTimeout(this.timer)
    this.unregister()
  }

  private leave() {
    if (!this.unsaved) this.unregister()
    else void this.flush()
  }
}

function openDraft<V extends object>(userId: string, url: string, kind: Kind<V>, doc: V & Versioned): Draft<V> {
  const existing = open.get(prefix(userId) + url) as unknown as Draft<V> | undefined
  if (existing) return existing
  const draft = new Draft(userId, url, kind, doc)
  draft.register()
  return draft
}

/** The document at `url` as an editable draft. The component must be keyed by `url` (and the app is, by user). */
export function useDraft<V extends object>(url: string, kind: Kind<V>, doc: V & Versioned) {
  const me = useMe()
  const [draft] = useState(() => openDraft(me.id, url, kind, doc))
  const state = useSyncExternalStore(draft.subscribe, draft.getState)
  useEffect(() => draft.adopt(doc), [draft, doc])
  return { draft, ...state }
}

// ---------------- everything that's waiting ----------------

/** Sends everything this user has waiting: when the app goes to the background, when the connection is back, on sign-out. */
export async function flushDrafts(userId: string) {
  await Promise.all([...open].filter(([key]) => key.startsWith(prefix(userId))).map(([, draft]) => draft.flush()))
}

let leftoverTimer: number | undefined

/**
 * Text left over from an earlier visit (the phone closed the app while the tunnel was down). What only the user can
 * decide is marked as stuck, and shown by useStuckDrafts.
 */
export async function sendLeftovers(userId: string) {
  window.clearTimeout(leftoverTimer)
  for (const key of storedKeys(userId)) {
    const kept = readStored(key)
    if (!kept) {
      localStorage.removeItem(key)
      continue
    }
    const url = urlOf(userId, key)
    if (kept.stuck || open.has(prefix(userId) + url)) continue
    if (key !== storageKey(userId, url) && Date.now() - kept.at < settleTime) {
      leftoverTimer = window.setTimeout(() => {
        if (apiUser() === userId) void sendLeftovers(userId)
      }, settleTime)
      continue
    }
    const untouched = () => !open.has(prefix(userId) + url) && readStored(key)?.at === kept.at
    try {
      const result = await sendLeftover(userId, url, kept)
      if (!untouched()) continue // opened, or written in another tab, in the meantime
      if (typeof result === 'string') {
        writeStored(key, { ...kept, stuck: result })
        storageChanged()
      } else {
        removeStored(key)
        putInCache(userId, url, result.doc)
      }
    } catch {
      return // still no connection, or signed out: next time
    }
  }
}

async function sendLeftover(userId: string, url: string, kept: Stored): Promise<Stuck | { doc: unknown }> {
  const send = async (version: string | null) => ({ doc: await api.put(url, { ...kept.value, version }, userId) })
  const refused = (e: unknown, ...statuses: number[]) => e instanceof ApiError && statuses.includes(e.status)
  try {
    return await send(kept.version)
  } catch (e) {
    if (refused(e, 404)) return 'gone'
    if (refused(e, 400, 413)) return 'invalid'
    if (!refused(e, 409)) throw e
  }
  let now: Record<string, unknown> & Versioned
  try {
    now = await api.get(url, userId)
  } catch (e) {
    if (refused(e, 404)) return 'gone'
    throw e
  }
  const theirs = Object.fromEntries(Object.keys(kept.value).map((field) => [field, now[field]]))
  if (same(theirs, kept.value)) return { doc: now }
  if (!kept.sent?.includes(print(theirs))) return now.version === null ? 'gone' : 'conflict'
  try {
    return await send(now.version)
  } catch (e) {
    if (refused(e, 409)) return 'conflict'
    if (refused(e, 400, 413)) return 'invalid'
    throw e
  }
}

/** Documents with unsaved text that waits for the user's decision. */
export function useStuckDrafts(): { url: string; value: Record<string, unknown> }[] {
  const { id } = useMe()
  const snapshot = useSyncExternalStore(
    (listener) => {
      storageListeners.add(listener)
      window.addEventListener('storage', listener) // other tabs
      return () => {
        storageListeners.delete(listener)
        window.removeEventListener('storage', listener)
      }
    },
    () => {
      const stuck = new Map<string, unknown>()
      for (const key of storedKeys(id)) {
        const kept = readStored(key)
        if (kept?.stuck) stuck.set(urlOf(id, key), kept.value)
      }
      return JSON.stringify([...stuck].map(([url, value]) => ({ url, value })))
    },
  )
  return JSON.parse(snapshot)
}

/**
 * After signing out. Saved text is already gone from this browser; anything the server never got stays in storage, under
 * this user's id, for the next time they sign in here.
 */
export function closeDrafts() {
  for (const draft of [...open.values()]) draft.close()
}
