import { ref } from 'vue'

/**
 * The help panel (D94). Each page names its topic through PageHeader's `help`; the panel shows
 * that page's help, or the tutorials. Whether it is open is remembered, so it stays out of the way
 * once closed. Tutorial progress is kept in this browser.
 */
const OPEN_KEY = 'hangar.help.open'
const SEEN_KEY = 'hangar.help.seen'
const STEPS_KEY = 'hangar.tutorials'

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Private browsing: forgotten next visit.
  }
}

const open = ref(read(OPEN_KEY) === '1')
const pageTopic = ref<string | null>(null)
const pageTitle = ref<string | null>(null)
/** 'page' shows the page's help; 'tutorials' the list; a tutorial id shows that one. */
const view = ref<string>('page')
const done = ref<Record<string, number[]>>(loadSteps())
/** The control that opened the panel, to give focus back to on close. */
let opener: HTMLElement | null = null
/** Set when a person opens the panel, so it takes focus; not when it reopens on page load. */
let focusOnOpen = false

function loadSteps(): Record<string, number[]> {
  try {
    const value = JSON.parse(read(STEPS_KEY) ?? '{}') as unknown
    return value && typeof value === 'object' ? (value as Record<string, number[]>) : {}
  } catch {
    return {}
  }
}

function setOpen(value: boolean) {
  open.value = value
  write(OPEN_KEY, value ? '1' : '0')
  write(SEEN_KEY, '1')
  if (!value && opener?.isConnected) opener.focus()
  if (!value) opener = null
}

export function useHelp() {
  return {
    open,
    view,
    pageTopic,
    pageTitle,
    done,
    /** Opens the panel on the current page's help, or on a view (tutorials, or one tutorial). */
    show(at: string = 'page', from?: EventTarget | null) {
      opener = from instanceof HTMLElement ? from : (document.activeElement as HTMLElement | null)
      view.value = at
      focusOnOpen = true
      setOpen(true)
    },
    /** True once after a person opened the panel: the panel moves focus to its heading. */
    takeFocus() {
      const value = focusOnOpen
      focusOnOpen = false
      return value
    },
    close: () => setOpen(false),
    toggle(from?: EventTarget | null) {
      if (open.value) setOpen(false)
      else this.show('page', from)
    },
    /** The first visit to a real server opens the tutorials, once. */
    showTutorialsIfNew() {
      if (read(SEEN_KEY) === null) {
        view.value = 'tutorials'
        setOpen(true)
      }
    },
    setPage(topic: string | null, title: string | null) {
      pageTopic.value = topic
      pageTitle.value = title
    },
    isDone: (tutorial: string, step: number) => (done.value[tutorial] ?? []).includes(step),
    mark(tutorial: string, step: number, value: boolean) {
      const steps = new Set(done.value[tutorial] ?? [])
      if (value) steps.add(step)
      else steps.delete(step)
      done.value = { ...done.value, [tutorial]: [...steps].sort((a, b) => a - b) }
      write(STEPS_KEY, JSON.stringify(done.value))
    },
    reset(tutorial: string) {
      const rest = { ...done.value }
      delete rest[tutorial]
      done.value = rest
      write(STEPS_KEY, JSON.stringify(done.value))
    },
  }
}
