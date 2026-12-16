import { nextTick, onMounted, type Ref, watch } from 'vue'
import { useRoute } from 'vue-router'

/** Keeps the current page's link in sight in a menu that scrolls sideways on a phone. */
export function useCurrentInView(nav: Ref<HTMLElement | null>) {
  const route = useRoute()
  async function show() {
    await nextTick()
    const box = nav.value
    const link = box?.querySelector<HTMLElement>('[aria-current="page"], .is-active')
    if (!box || !link || box.scrollWidth <= box.clientWidth) return
    const at = link.getBoundingClientRect().left - box.getBoundingClientRect().left
    box.scrollLeft += at - (box.clientWidth - link.clientWidth) / 2
  }
  onMounted(show)
  watch(() => route.fullPath, show)
  return show
}
