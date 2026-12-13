// 背景来源：每个来源知道怎么拿到一张图，界面只管展示

const FURRY_API = 'https://api.furry.ist/furry-img/?mode=large'

// Bing 官方 JSON 不带 CORS 头，浏览器读不到，这里用带 CORS 的镜像接口，
// 它只返回「今天的图直链」，图片本身仍来自 www.bing.com
const BING_API = 'https://bing.biturl.top/?resolution=1920&format=json&index=0&mkt=zh-CN'

export const BG_SOURCES = [
  {
    id: 'furry',
    name: 'furry.ist',
    desc: '随机 Furry 插画',
    api: 'api.furry.ist/furry-img/?mode=large'
  },
  {
    id: 'bing',
    name: 'Bing 每日壁纸',
    desc: '必应每日一图',
    api: 'bing.biturl.top · HPImageArchive'
  }
]

const STORAGE_KEY = 'sealight.bg-source'

export function readSourceId() {
  try {
    const id = localStorage.getItem(STORAGE_KEY)
    return BG_SOURCES.some((s) => s.id === id) ? id : 'furry'
  } catch {
    return 'furry'
  }
}

export function saveSourceId(id) {
  try {
    localStorage.setItem(STORAGE_KEY, id)
  } catch {
    /* 隐私模式下忽略 */
  }
}

export function findSource(id) {
  return BG_SOURCES.find((s) => s.id === id) || BG_SOURCES[0]
}

// 统一返回 { url, cleanup }，cleanup 负责回收临时资源
export async function loadSourceImage(id, signal) {
  if (id === 'bing') {
    const res = await fetch(BING_API, { cache: 'no-store', signal })
    if (!res.ok) throw new Error(`必应接口返回 ${res.status}`)
    const data = await res.json()
    const url = data?.url
    if (!url) throw new Error('必应接口没有返回图片地址')
    return { url, cleanup() {} }
  }

  const res = await fetch(FURRY_API, { cache: 'no-store', signal })
  if (!res.ok) throw new Error(`接口返回 ${res.status}`)

  const type = res.headers.get('content-type') || ''
  if (!type.startsWith('image/')) throw new Error('接口没有返回图片')

  const objectUrl = URL.createObjectURL(await res.blob())
  return {
    url: objectUrl,
    cleanup() {
      URL.revokeObjectURL(objectUrl)
    }
  }
}

export function decodeImage(url, signal) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片解码失败'))
    signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    img.src = url
  })
}