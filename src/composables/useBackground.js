import { onBeforeUnmount, ref } from 'vue'
import { loadSourceImage, decodeImage, readSourceId } from '../utils/bgSources'

export function useBackground() {
  const phase = ref('loading') // loading | revealing | ready
  const bgUrl = ref('')
  const sourceId = ref(readSourceId())

  let controller = null
  let holder = null // { cleanup }
  let revealTimer = 0
  let retryTimer = 0
  let attempts = 0
  let alive = true

  function releaseUrl() {
    holder?.cleanup?.()
    holder = null
  }

  function reveal() {
    phase.value = 'revealing'
    window.clearTimeout(revealTimer)
    revealTimer = window.setTimeout(() => {
      if (alive) phase.value = 'ready'
    }, 1950)
  }

  async function load(id = sourceId.value) {
    releaseUrl()
    window.clearTimeout(revealTimer)
    phase.value = 'loading'

    controller?.abort()
    controller = new AbortController()
    const signal = controller.signal

    try {
      const { url, cleanup } = await loadSourceImage(id, signal)
      if (!alive || signal.aborted) {
        cleanup()
        return
      }

      holder = { cleanup }
      bgUrl.value = url

      await decodeImage(url, signal)
      if (!alive || signal.aborted) return

      attempts = 0
      reveal()
    } catch (e) {
      if (e?.name === 'AbortError' || !alive) return

      // 没有载入提示：失败就静默重试，始终保留默认背景兜底
      attempts += 1
      if (attempts < 3) {
        retryTimer = window.setTimeout(() => {
          if (alive) load(id)
        }, 1600)
      } else {
        phase.value = 'ready'
      }
    }
  }

  // 切换到某个来源，重新取图
  function switchTo(id) {
    sourceId.value = id
    attempts = 0
    load(id)
  }

  // 直接应用一张已经取到的图（切换器里预览过的那张，避免换了张不一样的）
  function applyUrl(url, cleanup) {
    controller?.abort()
    window.clearTimeout(retryTimer)
    releaseUrl()
    holder = { cleanup }
    bgUrl.value = url
    attempts = 0
    decodeImage(url)
      .then(() => {
        if (alive) reveal()
      })
      .catch(() => {})
  }

  onBeforeUnmount(() => {
    alive = false
    window.clearTimeout(revealTimer)
    window.clearTimeout(retryTimer)
    controller?.abort()
    releaseUrl()
  })

  load()

  return { phase, bgUrl, sourceId, switchTo, applyUrl }
}