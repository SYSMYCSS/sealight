// 必应的搜索联想接口是 JSONP：callback 名可以自定义，这里每次请求都用唯一名字，
// 避免旧请求回来时串到新请求上（https 版本同样可用，部署到 https 也不会被拦）
const ENDPOINT = 'https://api.bing.com/qsonhs.aspx'

let uid = 0
const cache = new Map()

export function fetchBingSuggestions(q, { timeout = 2500 } = {}) {
  const key = q.toLowerCase()
  if (cache.has(key)) return Promise.resolve(cache.get(key))

  const cb = `__sealight_sug_${++uid}`

  return new Promise((resolve) => {
    const script = document.createElement('script')
    let settled = false
    let timer = 0

    const finish = (list) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      try {
        delete window[cb]
      } catch {
        window[cb] = undefined
      }
      script.remove()
      resolve(list)
    }

    window[cb] = (data) => {
      const out = []
      const results = data?.AS?.Results || []
      for (const group of results) {
        for (const item of group?.Suggests || []) {
          if (item?.Txt) out.push(item.Txt)
        }
      }
      const list = [...new Set(out)].slice(0, 15)
      if (list.length) {
        if (cache.size > 60) cache.clear()
        cache.set(key, list)
      }
      finish(list)
    }

    timer = window.setTimeout(() => finish([]), timeout)

    script.onerror = () => finish([])
    script.async = true
    script.src = `${ENDPOINT}?type=cb&q=${encodeURIComponent(q)}&cb=${cb}`
    document.head.appendChild(script)
  })
}