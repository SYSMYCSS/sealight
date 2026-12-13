// 一言（https://developer.hitokoto.cn/sentence/）
// 取文学 / 诗词 / 哲学三类，默认上限只有 30 字，放宽到 40 免得长句被切
const ENDPOINT = 'https://v1.hitokoto.cn/?c=d&c=i&c=k&max_length=40&encode=json'

export async function fetchHitokoto(signal) {
  const res = await fetch(ENDPOINT, { cache: 'no-store', signal })
  if (!res.ok) throw new Error(`hitokoto ${res.status}`)

  const data = await res.json()
  const text = typeof data?.hitokoto === 'string' ? data.hitokoto.trim() : ''
  if (!text) throw new Error('hitokoto empty')

  // from_who 是作者，from 是出处，优先署名
  const from = String(data.from_who || data.from || '').trim()

  return { text, from, uuid: data.uuid || '' }
}
