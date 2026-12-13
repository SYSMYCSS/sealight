<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import RollingDigit from './components/RollingDigit.vue'
import { useBackground } from './composables/useBackground'
import { BG_SOURCES, findSource, loadSourceImage, saveSourceId } from './utils/bgSources'
import { solarToLunar } from './utils/lunar'
import { fetchBingSuggestions } from './utils/suggest'
import { fetchHitokoto } from './utils/hitokoto'

const { phase, bgUrl, sourceId, switchTo, applyUrl } = useBackground()

const now = ref(new Date())
let ticker = 0

const searchOpen = ref(false)
const query = ref('')
const searchInput = ref(null)
const searchLayer = ref(null)

const HOT_WORDS = ['天气', 'AI 编程', 'Vue 3', 'MiSans', '高考志愿', '南京']

/* ---------- 快捷入站 ----------
   搜索模式和上滑面板共用这一份清单：填一个，两处同时出现
   字段：id / name / url 必填；shot 网页截图、icon 图标可任选其一给；
   都没给时按域名去取站点的 favicon.ico，再失败就退回首字方块
   short 是搜索层里小卡面那个字，color 可以给单站一个底色 */
const QUICK_SITES = []

// 「关于本站」里指向的两个自家站点；HyperTool 的线上地址确认后填进 url
const ABOUT_LINKS = [
  {
    id: 'hypertool',
    name: 'HyperTool',
    desc: '浏览器端多媒体工具箱',
    url: 'https://hypertool.rth1.xyz',
    short: 'H',
    color: '#1f5f7d'
  },
  {
    id: 'yuns-dream',
    name: '云深',
    desc: 'yuns-dream.cn · 个人主页',
    url: 'https://yuns-dream.cn',
    short: '云',
    color: '#35406e'
  }
]

const makePlaceholders = (n) =>
  Array.from({ length: n }, (_, i) => ({ id: `empty-${i}`, placeholder: true, name: '待添加' }))

const searchItems = QUICK_SITES.length ? QUICK_SITES : makePlaceholders(6)
const dockItems = QUICK_SITES.length ? QUICK_SITES : makePlaceholders(15)

function siteHost(url) {
  try {
    return new URL(/^https?:/i.test(url) ? url : `https://${url}`).host
  } catch {
    return ''
  }
}

function siteUrlText(item) {
  if (!item.url) return ''
  return clipUrl(item.url)
}

function clipUrl(url) {
  return url.replace(/^https?:\/\//i, '').replace(/\/$/, '')
}

const ABOUT_FACTS = [
  { k: '背景', v: 'furry.ist · 必应每日壁纸' },
  { k: '一言', v: 'hitokoto.cn' },
  { k: '构建', v: 'Vue 3 + Vite' }
]

// 上一版起始页，抽屉右边那张卡指向它
const STAR_VALLEY_URL = 'https://starvalley.rth1.xyz'

const ABOUT_NOTES = [
  { k: '只在本机', v: '没有账号、没有埋点、没有后端，设置与搜索历史只写进这台机器的 localStorage' },
  { k: '联网很少', v: '只在启动取一张壁纸、读一条一言，以及打字时向必应要联想，其余全部在本地' },
  { k: '键盘优先', v: '任意键进搜索，Esc 退出一切面板，Tab 不会跑出搜索框' }
]

// 截图优先，其次图标，最后回退站点自己的 favicon
function thumbUrl(item) {
  if (item.shot) return item.shot
  if (item.icon) return item.icon
  const host = siteHost(item.url)
  return host ? `https://${host}/favicon.ico` : ''
}

// 取图失败过的站记下来，直接显示首字，不再反复请求
const failedThumbs = ref({})
// 图真正到位后才把底下的首字方块藏掉，避免透明图标透出下面的字
const loadedThumbs = ref({})

function markThumbFailed(id) {
  failedThumbs.value = { ...failedThumbs.value, [id]: true }
}

function markThumbLoaded(id) {
  if (loadedThumbs.value[id]) return
  loadedThumbs.value = { ...loadedThumbs.value, [id]: true }
}

function openSite(item) {
  if (item.placeholder) return
  window.location.href = item.url
}

/* ---------- 一言 ---------- */

const quote = ref(null)
let quoteCtrl = null

async function loadQuote() {
  const ctrl = new AbortController()
  quoteCtrl = ctrl
  const timer = window.setTimeout(() => ctrl.abort(), 6000)
  try {
    quote.value = await fetchHitokoto(ctrl.signal)
  } catch {
    // 取不到就整行留白，不重试、不提示：这是公益接口，别打扰它
    quote.value = null
  } finally {
    window.clearTimeout(timer)
  }
}

/* ---------- 搜索提示与历史 ---------- */

const HISTORY_KEY = 'sealight.search-history'
const HISTORY_LIMIT = 15

function readHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
    if (!Array.isArray(raw)) return []
    return raw.filter((x) => typeof x === 'string' && x.trim()).slice(0, HISTORY_LIMIT)
  } catch {
    return []
  }
}

const history = ref(readHistory())

function pushHistory(term) {
  const t = term.trim()
  if (!t) return
  const next = [t, ...history.value.filter((x) => x !== t)].slice(0, HISTORY_LIMIT)
  history.value = next
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
  } catch {
    /* 隐私模式下忽略 */
  }
}

/* ---------- 设置 ---------- */

const SETTINGS_KEY = 'sealight.settings'
const SETTING_DEFAULTS = { quote: true, calm: false }

function readSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
    return { ...SETTING_DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) }
  } catch {
    return { ...SETTING_DEFAULTS }
  }
}

const settings = ref(readSettings())

function patchSettings(patch) {
  settings.value = { ...settings.value, ...patch }
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings.value))
  } catch {
    /* 隐私模式下忽略 */
  }
}

function toggleQuote() {
  patchSettings({ quote: !settings.value.quote })
}

function toggleCalm() {
  patchSettings({ calm: !settings.value.calm })
}

// 设置里换背景：和切换层共用同一套持久化，只是少走预览这一步
function pickSource(id) {
  if (sourceId.value === id) return
  saveSourceId(id)
  switchTo(id)
}

// 清空搜索历史：第一次点变「确认清空」，三秒内再点才真清
const clearingHistory = ref(false)
let clearTimer = 0

function clearHistory() {
  if (!history.value.length) return
  if (!clearingHistory.value) {
    clearingHistory.value = true
    clearTimer = window.setTimeout(() => {
      clearingHistory.value = false
    }, 3000)
    return
  }
  window.clearTimeout(clearTimer)
  clearingHistory.value = false
  history.value = []
  try {
    localStorage.removeItem(HISTORY_KEY)
  } catch {
    /* 隐私模式下忽略 */
  }
}

// 词库按常见搜索意图铺开，打字时按包含关系筛，再补后缀凑满 15 条
const PRESET_TERMS = [
  '天气', '今天天气', '天气预报 一周', '空气质量', '限号查询',
  '新闻', '今日热点', '汇率', '金价', '油价',
  '快递查询', '火车票', '机票', '地图', '公交线路',
  '附近美食', '附近医院', '附近超市', '租房', '二手房',
  '招聘', '实习', '考研', '四六级成绩', '高考志愿',
  '大学排名', '论文查重', 'PPT 模板', '简历模板', 'Excel 函数',
  'Vue 3', 'Vue 3 教程', 'Vite', 'Electron', 'TypeScript',
  '前端面试题', '正则表达式', 'Git 命令', 'Linux 命令', 'Docker',
  'Python', 'Python 教程', 'Java', 'C++', '算法题',
  'AI 工具', 'ChatGPT', 'Midjourney', '本地大模型', 'Ollama',
  '显卡天梯', '笔记本推荐', '手机推荐', '耳机推荐', '键盘推荐',
  '显示器推荐', '装机配置单', '系统重装', '驱动下载', '蓝屏修复',
  '电脑开不了机', '微信网页版', 'PDF 转换', '图片压缩', '二维码生成',
  '翻译', '英文翻译', '成语大全', '菜谱', '红烧肉做法',
  'BMI 计算', '健身计划', '减肥食谱', '电影', '豆瓣高分电影',
  '电视剧', '动漫', '壁纸', '表情包', '头像',
  '南京', '南京天气', '南京地铁', '南京美食', '南京旅游'
]

// 补足条数用的后缀，跟必应返回的写法保持一致：不加空格
const PRESET_SUFFIX = [
  '是什么', '教程', '官网', '下载', '怎么用', '推荐', '价格',
  '报错', '对比', '最新', '2026', '入门', '用法', '免费'
]

// 必应联想回来的词，异步、可能为空
const remoteSuggest = ref([])
let sugTimer = 0

function localSuggest(q) {
  const out = []
  const seen = new Set()
  const put = (t) => {
    if (!t || seen.has(t)) return
    seen.add(t)
    out.push(t)
  }

  const lower = q.toLowerCase()
  PRESET_TERMS.filter((t) => t.toLowerCase().includes(lower)).slice(0, 10).forEach(put)

  for (const s of PRESET_SUFFIX) {
    put(q + s)
    if (out.length >= HISTORY_LIMIT) break
  }

  return out.slice(0, HISTORY_LIMIT)
}

// 必应一般只回 8–10 条，用本地词把它补到 15 条，列表长度保持稳定
function padSuggest(list, q) {
  const seen = new Set(list)
  const out = [...list]

  const lower = q.toLowerCase()
  for (const t of PRESET_TERMS) {
    if (out.length >= HISTORY_LIMIT) break
    if (seen.has(t) || !t.toLowerCase().includes(lower)) continue
    seen.add(t)
    out.push(t)
  }

  for (const s of PRESET_SUFFIX) {
    if (out.length >= HISTORY_LIMIT) break
    const t = q + s
    if (seen.has(t)) continue
    seen.add(t)
    out.push(t)
  }

  return out.slice(0, HISTORY_LIMIT)
}

const suggestions = computed(() => {
  const q = query.value.trim()
  if (!q) return history.value.slice(0, HISTORY_LIMIT)

  const remote = remoteSuggest.value.slice(0, HISTORY_LIMIT)
  return remote.length ? padSuggest(remote, q) : localSuggest(q)
})

const isHistoryList = computed(() => !query.value.trim())

// 高亮输入过的部分，分片渲染，不塞 HTML
function segments(text) {
  const q = query.value.trim()
  if (!q) return [{ t: text, hit: false }]
  const i = text.toLowerCase().indexOf(q.toLowerCase())
  if (i < 0) return [{ t: text, hit: false }]
  return [
    { t: text.slice(0, i), hit: false },
    { t: text.slice(i, i + q.length), hit: true },
    { t: text.slice(i + q.length), hit: false }
  ].filter((s) => s.t)
}

const cursor = ref(-1)

watch(query, (value) => {
  cursor.value = -1

  const q = value.trim()
  window.clearTimeout(sugTimer)
  if (!q) {
    remoteSuggest.value = []
    return
  }

  // 停下再问，避免每敲一个字都发一次请求
  sugTimer = window.setTimeout(async () => {
    const list = await fetchBingSuggestions(q)
    // 回来时输入已经变了就不要了
    if (query.value.trim() !== q) return
    remoteSuggest.value = list
  }, 160)
})

// 方向键走到看不见的位置时把它带进视野
watch(cursor, () => {
  if (cursor.value < 0) return
  nextTick(() => {
    const el = document.querySelector('.suggest-row.is-active')
    el?.scrollIntoView({ block: 'nearest' })
  })
})

function pickSuggestion(term) {
  query.value = term
  submitSearch()
}

// 背景切换
const bgOpen = ref(false)
const bgIndex = ref(0)
const previews = ref({})
const deckSnap = ref(false)
let wheelLock = false
let wheelTimer = 0
let snapFrame = 0
let openedAt = 0

const currentSource = computed(() => BG_SOURCES[bgIndex.value] || BG_SOURCES[0])
const creditName = computed(() => findSource(sourceId.value).name)

let blurFrame = 0
let blurValue = 0
let focusWatch = 0

onMounted(() => {
  ticker = window.setInterval(() => {
    now.value = new Date()
  }, 1000)

  loadQuote()

  window.addEventListener('keydown', onGlobalKey)
  window.addEventListener('click', onWindowClick)
  window.addEventListener('focus', keepInputFocused)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  document.addEventListener('visibilitychange', keepInputFocused)

  // 输入框常驻焦点：这样第一次按键就由输入法接手，中文输入不被打断
  nextTick(keepInputFocused)
  focusWatch = window.setInterval(() => {
    if (!searchOpen.value && !panelEngaged.value && document.hasFocus()) keepInputFocused()
  }, 500)
})

onBeforeUnmount(() => {
  window.clearInterval(ticker)
  window.removeEventListener('keydown', onGlobalKey)
  window.removeEventListener('click', onWindowClick)
  window.removeEventListener('focus', keepInputFocused)
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
  document.removeEventListener('visibilitychange', keepInputFocused)
  window.clearInterval(focusWatch)
  window.clearTimeout(sugTimer)
  cancelAnimationFrame(blurFrame)
  cancelAnimationFrame(pullFrame)
  quoteCtrl?.abort()
})

const pad = (n) => String(n).padStart(2, '0')

const timeText = computed(() => `${pad(now.value.getHours())}:${pad(now.value.getMinutes())}`)
const clockChars = computed(() => timeText.value.split(''))

const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
const dateText = computed(
  () => `${now.value.getFullYear()}年${now.value.getMonth() + 1}月${now.value.getDate()}日 · ${WEEK[now.value.getDay()]}`
)

const lunarText = computed(() => `农历 ${solarToLunar(now.value).text}`)

const greeting = computed(() => {
  const h = now.value.getHours()
  if (h < 5) return '夜深了'
  if (h < 8) return '清晨好'
  if (h < 11) return '早上好'
  if (h < 13) return '中午好'
  if (h < 17) return '下午好'
  if (h < 19) return '傍晚好'
  if (h < 23) return '晚上好'
  return '夜深了'
})

const photoStyle = computed(() =>
  bgUrl.value ? { backgroundImage: `url("${bgUrl.value}")` } : {}
)

const stageClass = computed(() => ({
  'is-revealing': phase.value === 'revealing',
  'is-ready': phase.value === 'ready',
  'is-switching': bgOpen.value,
  'is-searching': searchOpen.value,
  'is-docked': dockEngaged.value,
  'is-about': aboutEngaged.value,
  'is-settings': settingsEngaged.value,
  'is-calm': settings.value.calm,
  'is-dragging': dockAnimating.value
}))

const IGNORE_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'Tab',
  'Escape',
  'Dead',
  'Process',
  'Unidentified'
])

function paintBlur(value) {
  blurValue = value
  const el = searchLayer.value
  if (!el) return
  el.style.setProperty('--search-blur', `${(value * 8).toFixed(2)}px`)
  el.style.setProperty('--search-dim', (value * 0.2).toFixed(3))
}

function animateBlur(to, duration, done) {
  cancelAnimationFrame(blurFrame)

  // 系统要求减少动态效果时直接到位，不走逐帧
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    paintBlur(to)
    done?.()
    return
  }

  const from = blurValue
  const start = performance.now()
  const ease = (t) => 1 - Math.pow(1 - t, 3)

  const step = (t) => {
    const p = Math.min(1, (t - start) / duration)
    paintBlur(from + (to - from) * ease(p))
    if (p < 1) blurFrame = requestAnimationFrame(step)
    else done?.()
  }

  blurFrame = requestAnimationFrame(step)
}

function keepInputFocused() {
  const input = searchInput.value
  if (!input) return
  if (document.activeElement !== input) input.focus({ preventScroll: true })
}

function onWindowClick() {
  if (!searchOpen.value && !bgOpen.value && !panelEngaged.value) keepInputFocused()
}

// 焦点一丢就抢回来：Tab、点击空白、切换标签页都会让输入框失焦，
// 而输入法只有在输入框聚焦时才会开始组字，否则第一个字母会被当成普通文本落进框里
function onInputBlur() {
  if (searchOpen.value || bgOpen.value || panelEngaged.value) return
  setTimeout(keepInputFocused, 0)
}

/* ---------- 背景切换 ---------- */

const pendingPreviews = new Set()

function ensurePreview(id) {
  if (previews.value[id] || pendingPreviews.has(id)) return
  pendingPreviews.add(id)
  loadSourceImage(id)
    .then((p) => {
      previews.value = { ...previews.value, [id]: p }
    })
    .catch(() => {})
    .finally(() => pendingPreviews.delete(id))
}

function openSwitcher() {
  if (searchOpen.value || panelEngaged.value) return

  const i = BG_SOURCES.findIndex((s) => s.id === sourceId.value)
  bgIndex.value = i < 0 ? 0 : i
  // 打开时先就位再显示，避免卡片从上一张滑过来
  deckSnap.value = true
  bgOpen.value = true
  // 双击的第二次点击会落到刚出现的卡片上，开个短窗口把它吃掉
  openedAt = performance.now()
  cancelAnimationFrame(snapFrame)
  snapFrame = requestAnimationFrame(() => {
    snapFrame = requestAnimationFrame(() => {
      deckSnap.value = false
    })
  })

  // furry.ist 每次打开都换一张新的
  const seen = previews.value.furry
  if (seen) {
    seen.cleanup()
    const next = { ...previews.value }
    delete next.furry
    previews.value = next
  }

  BG_SOURCES.forEach((s) => ensurePreview(s.id))
}

function closeSwitcher() {
  if (!bgOpen.value) return
  bgOpen.value = false
  window.clearTimeout(wheelTimer)
  wheelLock = false
  nextTick(keepInputFocused)
}

// 刚打开的一小段时间内不接受点击，避免双击的余波直接选中卡片或收起面板
const OPEN_GUARD_MS = 450

function guarded() {
  return performance.now() - openedAt < OPEN_GUARD_MS
}

function onCardClick(id) {
  if (guarded()) return
  chooseSource(id)
}

function onBackdropClick() {
  if (guarded()) return
  closeSwitcher()
}

function stepSource(dir) {
  const n = BG_SOURCES.length
  bgIndex.value = (bgIndex.value + dir + n) % n
  ensurePreview(BG_SOURCES[bgIndex.value].id)
}

function onWheel(e) {
  if (!bgOpen.value || wheelLock) return
  if (Math.abs(e.deltaY) < 4) return
  wheelLock = true
  window.clearTimeout(wheelTimer)
  wheelTimer = window.setTimeout(() => {
    wheelLock = false
  }, 460)
  stepSource(e.deltaY > 0 ? 1 : -1)
}

function chooseSource(id) {
  const p = previews.value[id]
  saveSourceId(id)
  sourceId.value = id

  if (p) {
    // 用刚看到的那张，而不是重新随机一张
    const next = { ...previews.value }
    delete next[id]
    previews.value = next
    applyUrl(p.url, p.cleanup)
  } else {
    switchTo(id)
  }

  closeSwitcher()
}

function onStageDblClick(e) {
  if (panelEngaged.value) return
  const sw = e.target.closest('.switcher')
  if (sw) {
    // 双击卡片区不动；双击切换层的空白处收起
    if (sw === e.target && bgOpen.value) onBackdropClick()
    return
  }
  if (e.target.closest('.search-layer')) return
  if (searchOpen.value) return
  if (bgOpen.value) closeSwitcher()
  else openSwitcher()
}

/* ---------- 上滑呼出快捷入站 ----------
   跟手：按住页面往上拖，主界面控件随位移连续缩小淡出，面板从底部顶上来；
   松手过三分之一就补齐下半程，或者甩得够快也直接打开，否则原路弹回。
   背景层全程不动。 */

const dockOpen = ref(false)
const dockPull = ref(0)
const dockAnimating = ref(false)
// 关于本站：右滑呼出，从左边推进来
const aboutOpen = ref(false)
const aboutPull = ref(0)
// 设置：左滑呼出，从右边推进来
const settingsOpen = ref(false)
const settingsPull = ref(0)
// 面板和视口等高：拖过三分之一就补完剩下的距离
const DOCK_THRESHOLD = 1 / 3
// 快速上滑（flick）：松手前 150ms 内的平均速度，px/ms 向上为正
const FLICK_SPEED = 0.4
const FLICK_MIN_PULL = 0.06

let pullTracking = false
let pullActive = false
// 'dock' = 上滑快捷入站，'about' = 右滑关于本站，'settings' = 左滑设置
let pullMode = null
let pullStartX = 0
let pullStartY = 0
let pullFrame = 0
// 最近一小段轨迹，用来算松手瞬间的速度
let samples = []

// 只要还在半路就当作「已介入」，主界面的点击和焦点都先让开
const dockEngaged = computed(() => dockOpen.value || dockPull.value > 0.001)
const aboutEngaged = computed(() => aboutOpen.value || aboutPull.value > 0.001)
const settingsEngaged = computed(() => settingsOpen.value || settingsPull.value > 0.001)
// 任一面板在前台时，主界面都不该再响应键盘和点击
const panelEngaged = computed(
  () => dockEngaged.value || aboutEngaged.value || settingsEngaged.value
)

const stageStyle = computed(() => ({
  '--dock-p': dockPull.value.toFixed(4),
  '--about-p': aboutPull.value.toFixed(4),
  '--settings-p': settingsPull.value.toFixed(4)
}))

function canStartPull(e) {
  if (e.button !== 0) return false
  if (panelEngaged.value || bgOpen.value || searchOpen.value) return false
  const el = e.target
  if (!el || typeof el.closest !== 'function') return false
  // 在面板、快捷栏、任何按钮或输入控件上按下，都不接管
  return !el.closest('.dock, .about, .settings, .switcher, .search-layer, .quick-bar, button, a, input, textarea')
}

function onPointerDown(e) {
  if (!canStartPull(e)) return
  pullTracking = true
  pullActive = false
  pullMode = null
  pullStartX = e.clientX
  pullStartY = e.clientY
  samples = [{ x: e.clientX, y: e.clientY, t: performance.now() }]
}

// 只留最近 150ms 的样本，之前的全丢
function pushSample(x, y, t) {
  samples.push({ x, y, t })
  while (samples.length > 2 && t - samples[0].t > 150) samples.shift()
}

// 松手瞬间的速度，px/ms，方向与手势同为正
function flickSpeed(mode) {
  if (samples.length < 2) return 0
  const first = samples[0]
  const last = samples[samples.length - 1]
  const dt = last.t - first.t
  if (dt <= 0) return 0
  if (mode === 'about') return (last.x - first.x) / dt
  if (mode === 'settings') return (first.x - last.x) / dt
  return (first.y - last.y) / dt
}

// 抽屉宽度和 CSS 里的 max(300px, 33.333vw) 保持一致，手势才好按比例算
function aboutWidth() {
  return Math.max(300, window.innerWidth / 3)
}

function onPointerMove(e) {
  if (!pullTracking) return

  const dx = e.clientX - pullStartX
  const dy = e.clientY - pullStartY
  if (!pullActive) {
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return
    // 谁占主导就走哪条路：向右是「关于本站」，向左是「设置」，向上是「快捷入站」，
    // 向下暂时不接管，免得跟选区和点击打架
    if (Math.abs(dx) > Math.abs(dy)) {
      if (dx > 10) pullMode = 'about'
      else if (dx < -10) pullMode = 'settings'
      else {
        pullTracking = false
        return
      }
    } else {
      if (dy > -10) {
        pullTracking = false
        return
      }
      pullMode = 'dock'
    }
    pullActive = true
    dockAnimating.value = true
    window.getSelection()?.removeAllRanges()
  }

  // 位移与手指一比一：拖满整屏（上滑）或拖满抽屉自身宽度（左右滑）才到 1
  if (pullMode === 'about') {
    aboutPull.value = Math.min(1, Math.max(0, dx / aboutWidth()))
  } else if (pullMode === 'settings') {
    settingsPull.value = Math.min(1, Math.max(0, -dx / aboutWidth()))
  } else {
    dockPull.value = Math.min(1, Math.max(0, -dy / window.innerHeight))
  }
  pushSample(e.clientX, e.clientY, performance.now())
}

function onPointerUp() {
  if (!pullTracking) return
  pullTracking = false
  if (!pullActive) return
  pullActive = false

  const mode = pullMode
  pullMode = null
  const speed = flickSpeed(mode)
  const target = mode === 'about' ? aboutPull : mode === 'settings' ? settingsPull : dockPull
  const p = target.value
  // 够了距离，或者虽然没够但甩得够快——都算要开
  const open = p >= DOCK_THRESHOLD || (speed >= FLICK_SPEED && p >= FLICK_MIN_PULL)

  if (mode === 'about' || mode === 'settings') {
    if (open) {
      if (mode === 'about') aboutOpen.value = true
      else settingsOpen.value = true
      const rest = 1 - p
      const duration = speed >= FLICK_SPEED ? Math.round(180 + rest * 220) : Math.round(220 + rest * 440)
      animatePullTo(target, 1, Math.min(620, Math.max(180, duration)))
    } else {
      animatePullTo(target, 0, Math.min(440, Math.max(190, Math.round(p * 500))))
    }
    return
  }

  if (open) {
    dockOpen.value = true
    // 甩开的时候已经很接近了，补齐就该更短更快
    const rest = 1 - p
    const duration = speed >= FLICK_SPEED ? Math.round(180 + rest * 220) : Math.round(220 + rest * 460)
    animatePullTo(dockPull, 1, Math.min(640, Math.max(180, duration)), () => dockOpen.value)
  } else {
    animatePullTo(dockPull, 0, Math.min(460, Math.max(190, Math.round(p * 520))))
  }
}

function animatePullTo(target, to, duration, done) {
  cancelAnimationFrame(pullFrame)
  dockAnimating.value = true

  const from = target.value
  const finish = () => {
    target.value = to
    dockAnimating.value = false
    done?.()
  }

  if (from === to || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    finish()
    return
  }

  const start = performance.now()
  // 补齐走 easeOutQuart（先快后极缓，接住手的余速），回弹走对称的 easeInOutCubic
  const ease = (t) => (to > from ? 1 - Math.pow(1 - t, 4) : (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2))

  const step = (t) => {
    const k = Math.min(1, (t - start) / duration)
    target.value = from + (to - from) * ease(k)
    if (k < 1) pullFrame = requestAnimationFrame(step)
    else finish()
  }
  pullFrame = requestAnimationFrame(step)
}

function closeDock() {
  if (!dockOpen.value) return
  dockOpen.value = false
  animatePullTo(dockPull, 0, 340, () => nextTick(keepInputFocused))
}

function closeAbout() {
  if (!aboutOpen.value) return
  aboutOpen.value = false
  animatePullTo(aboutPull, 0, 360, () => nextTick(keepInputFocused))
}

function openAbout() {
  if (aboutOpen.value) return
  aboutOpen.value = true
  animatePullTo(aboutPull, 1, 460)
}

function closeSettings() {
  if (!settingsOpen.value) return
  settingsOpen.value = false
  animatePullTo(settingsPull, 0, 360, () => nextTick(keepInputFocused))
}

// 右上角的齿轮走这里：直接推进，不经过手势
function openSettings() {
  if (settingsOpen.value || bgOpen.value || searchOpen.value) return
  settingsOpen.value = true
  animatePullTo(settingsPull, 1, 460)
}

// 从设置跳到关于：先把设置收回去，再推关于，两个抽屉不同时动
function openAboutFromSettings() {
  closeSettings()
  window.setTimeout(() => openAbout(), 380)
}

function openSearch() {
  if (searchOpen.value || panelEngaged.value) return
  searchOpen.value = true
  // 不清空、不写入：内容始终由输入法直接打进框里
  animateBlur(1, 520)
}

function closeSearch() {
  if (!searchOpen.value) return
  searchOpen.value = false
  query.value = ''
  animateBlur(0, 260)
  nextTick(keepInputFocused)
}

function onGlobalKey(e) {
  // 任一全屏面板在最上层，先吃掉键盘：只留 Esc 退出
  if (panelEngaged.value) {
    if (e.key === 'Escape') {
      e.preventDefault()
      if (dockEngaged.value) closeDock()
      else if (settingsEngaged.value) closeSettings()
      else closeAbout()
    }
    return
  }

  if (bgOpen.value) {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeSwitcher()
      return
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault()
      stepSource(1)
      return
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault()
      stepSource(-1)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      chooseSource(currentSource.value.id)
      return
    }
    return
  }

  if (searchOpen.value) {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeSearch()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      const n = suggestions.value.length
      if (n) cursor.value = Math.min(cursor.value + 1, n - 1)
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      const n = suggestions.value.length
      if (n) cursor.value = cursor.value <= 0 ? 0 : cursor.value - 1
      return
    }
    if (e.key === 'Enter' && cursor.value >= 0 && suggestions.value[cursor.value]) {
      e.preventDefault()
      pickSuggestion(suggestions.value[cursor.value])
      return
    }
    // 已展开时只在输入框里工作
    if (e.target !== searchInput.value && !IGNORE_KEYS.has(e.key) && e.key.length === 1) {
      searchInput.value?.focus()
    }
    return
  }

  if (e.ctrlKey || e.altKey || e.metaKey) return
  // 关闭状态下 Tab 不该把焦点挪走，否则下一键就落成普通文本
  if (e.key === 'Tab') {
    e.preventDefault()
    keepInputFocused()
    return
  }
  if (IGNORE_KEYS.has(e.key)) return
  // 放行 F1–F12 等浏览器功能键，避免抢走刷新、开发者工具等操作
  if (/^F\d{1,2}$/.test(e.key)) return

  // 只负责把界面唤出来，按键本身交给输入框／输入法，
  // 不 preventDefault、不手动写入字符，中文输入的第一个字母才不会被吞掉
  keepInputFocused()
  // 例外：空框里敲空格不该留下一个看不见的前导空格
  if (e.key === ' ' && !query.value) e.preventDefault()
  openSearch()
}

function submitSearch() {
  const raw = query.value.trim()
  if (!raw) return

  pushHistory(raw)

  if (/^https?:\/\//i.test(raw)) {
    window.location.href = raw
    return
  }

  // 裸域名当作网址直达
  if (/^[^\s.]+\.[^\s.]+/.test(raw) && !raw.includes(' ')) {
    window.location.href = `https://${raw}`
    return
  }

  window.location.href = `https://www.bing.com/search?q=${encodeURIComponent(raw)}`
}

function useHotWord(word) {
  query.value = word
  submitSearch()
}
</script>

<template>
  <div
    class="stage"
    :class="stageClass"
    :style="stageStyle"
    @dblclick="onStageDblClick"
    @pointerdown="onPointerDown"
  >
    <div class="bg-lift">
      <div class="bg-default" aria-hidden="true"></div>
      <div class="photo-wrap" aria-hidden="true">
        <div class="photo" :style="photoStyle" :class="{ 'is-in': phase !== 'loading' }"></div>
      </div>
    </div>
    <div class="shade"></div>
    <div class="grain"></div>

    <div class="content">
      <header class="brand">
        <span class="mark"><i></i></span>
        <span class="word">SEALIGHT</span>
      </header>

      <button
        type="button"
        class="gear"
        aria-label="打开设置"
        title="设置"
        @click.stop="openSettings"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3.1" />
          <path
            d="M12 2.9l1.5 2.2 2.6-.5 1 2.5 2.6.9-.6 2.6 1.7 2-1.7 2 .6 2.6-2.6.9-1 2.5-2.6-.5L12 21.1l-1.5-2.2-2.6.5-1-2.5-2.6-.9.6-2.6-1.7-2 1.7-2-.6-2.6 2.6-.9 1-2.5 2.6.5z"
          />
        </svg>
      </button>

      <section class="hero">
        <p class="greet">{{ greeting }}</p>
        <p class="clock" :aria-label="`当前时间 ${timeText}`">
          <RollingDigit :char="clockChars[0]" />
          <RollingDigit :char="clockChars[1]" />
          <span class="clock-colon" aria-hidden="true">:</span>
          <RollingDigit :char="clockChars[3]" />
          <RollingDigit :char="clockChars[4]" />
        </p>
        <p class="date">{{ dateText }}</p>
        <p class="lunar">{{ lunarText }}</p>
      </section>

      <figure v-if="quote && settings.quote" class="quote">
        <blockquote class="quote-text">{{ quote.text }}</blockquote>
        <figcaption v-if="quote.from" class="quote-from">—— {{ quote.from }}</figcaption>
      </figure>

      <footer class="foot">
        <nav class="quick-bar" aria-label="快捷工具">
          <button type="button" class="qb-btn" aria-label="QRCODE 生成器" data-name="QRCODE 生成器">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3.4" y="3.4" width="6.2" height="6.2" rx="1.4" />
              <rect x="14.4" y="3.4" width="6.2" height="6.2" rx="1.4" />
              <rect x="3.4" y="14.4" width="6.2" height="6.2" rx="1.4" />
              <path d="M14.4 14.4h2.6v2.6h-2.6zM18.9 18.9h2.6v2.6h-2.6zM18.9 14.4h2.6M14.4 19.6h1.4v1.9" />
            </svg>
          </button>
        </nav>
        <span class="hint">输入任意键进入搜索模式</span>
        <span class="credit">背景 · {{ creditName }}</span>
      </footer>
    </div>

    <div
      class="switcher"
      :class="{ 'is-open': bgOpen }"
      :aria-hidden="!bgOpen"
      @wheel.prevent="onWheel"
      @click.self="onBackdropClick"
    >
      <div class="switch-deck">
        <div class="deck-track" :class="{ 'no-anim': deckSnap }" :style="{ '--i': bgIndex }">
          <article
            v-for="(s, i) in BG_SOURCES"
            :key="s.id"
            class="deck-card"
            :class="{ 'is-active': i === bgIndex }"
            @click="onCardClick(s.id)"
          >
            <img v-if="previews[s.id]" :src="previews[s.id].url" alt="" draggable="false" />
            <div v-else class="deck-wait"></div>
          </article>
        </div>
      </div>

      <div class="switch-bar">
        <div class="bar-content" :key="currentSource.id">
          <div class="bar-main">
            <span class="bar-name">{{ currentSource.name }}</span>
            <span class="bar-desc">{{ currentSource.desc }}</span>
          </div>
          <span class="bar-api">{{ currentSource.api }}</span>
        </div>
      </div>

      <p class="switch-hint">滚轮切换 · 点击应用 · Esc 退出</p>
    </div>

    <div ref="searchLayer" class="search-layer" :class="{ 'is-open': searchOpen }" @click.self="closeSearch">
      <div class="search-panel">
        <form class="search-box" :class="{ 'has-text': query.trim() }" @submit.prevent="submitSearch">
          <svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4.5 4.5" />
          </svg>
          <input
            ref="searchInput"
            v-model="query"
            class="search-input"
            type="text"
            placeholder="搜索，或直接输入网址"
            autocomplete="off"
            spellcheck="false"
            @compositionstart="openSearch"
            @blur="onInputBlur"
          />
          <kbd class="search-key" title="按 Enter 搜索" @click="submitSearch">Enter</kbd>
        </form>

        <div v-if="suggestions.length" class="suggest" :class="{ 'is-history': isHistoryList }">
          <button
            v-for="(item, i) in suggestions"
            :key="item"
            type="button"
            class="suggest-row"
            :class="{ 'is-active': i === cursor }"
            :style="{ '--i': i }"
            @click="pickSuggestion(item)"
            @mouseenter="cursor = i"
          >
            <svg v-if="isHistoryList" class="suggest-icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="8.4" />
              <path d="M12 7.6V12l3 1.8" />
            </svg>
            <svg v-else class="suggest-icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="M16 16l4.5 4.5" />
            </svg>
            <span class="suggest-text">
              <span v-for="(seg, si) in segments(item)" :key="si" :class="{ hit: seg.hit }">{{ seg.t }}</span>
            </span>
          </button>
        </div>

        <p v-if="!suggestions.length" class="search-tips">
          <span>Enter 搜索</span>
          <i>·</i>
          <span>Esc 退出</span>
          <i>·</i>
          <span>输入网址可直接打开</span>
        </p>

        <div v-if="!suggestions.length" class="hot-words">
          <button
            v-for="(word, index) in HOT_WORDS"
            :key="word"
            type="button"
            class="hot-word"
            :style="{ '--i': index }"
            @click="useHotWord(word)"
          >
            {{ word }}
          </button>
        </div>

        <section class="quick">
          <p class="quick-label">快捷进入</p>
          <div class="quick-grid">
            <button
              v-for="(item, i) in searchItems"
              :key="item.id"
              type="button"
              class="quick-slot"
              :class="{ 'is-site': !item.placeholder }"
              :style="{ '--i': i }"
              @click="openSite(item)"
            >
              <template v-if="item.placeholder">
                <span class="plus">+</span>
                <span class="slot-note">待添加</span>
              </template>
              <template v-else>
                <span class="site-mark" :style="item.color ? { background: item.color } : null">
                  {{ item.short || item.name.slice(0, 1) }}
                </span>
                <span class="slot-note">{{ item.name }}</span>
              </template>
            </button>
          </div>
        </section>
      </div>
    </div>
    <section
      class="dock"
      :class="{ 'is-open': dockOpen }"
      :aria-hidden="!dockOpen"
      aria-label="快捷入站"
    >
      <header class="dock-head">
        <button type="button" class="dock-back" aria-label="返回" @click="closeDock">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M14.4 5.6L8 12l6.4 6.4" />
          </svg>
        </button>
        <div class="dock-title">
          <span class="dock-name">快捷入站</span>
          <span class="dock-sub">
            {{ QUICK_SITES.length ? `${QUICK_SITES.length} 个站点` : '站点清单待添加' }}
          </span>
        </div>
        <span class="dock-esc">Esc</span>
      </header>

      <div class="dock-body">
        <div class="dock-grid">
          <button
            v-for="(item, i) in dockItems"
            :key="item.id"
            type="button"
            class="site-card"
            :class="{ 'is-empty': item.placeholder }"
            :style="{ '--i': i }"
            @click="openSite(item)"
          >
            <span class="site-thumb" :class="{ 'is-loaded': loadedThumbs[item.id] }">
              <span v-if="item.placeholder" class="thumb-plus">+</span>
              <template v-else>
                <!-- 首字方块永远垫在底下：图还没到、或者站点没有图标时，卡面也是完整的 -->
                <span
                  class="thumb-letter"
                  :style="item.color ? { background: item.color } : null"
                >
                  {{ item.short || item.name.slice(0, 1) }}
                </span>
                <img
                  v-if="thumbUrl(item) && !failedThumbs[item.id]"
                  :src="thumbUrl(item)"
                  alt=""
                  :class="{ 'is-icon': !item.shot }"
                  draggable="false"
                  loading="lazy"
                  referrerpolicy="no-referrer"
                  @load="markThumbLoaded(item.id)"
                  @error="markThumbFailed(item.id)"
                />
              </template>
            </span>

            <span class="site-meta">
              <span class="site-name">{{ item.placeholder ? '+ 待添加' : item.name }}</span>
              <span v-if="!item.placeholder" class="site-url">{{ siteUrlText(item) }}</span>
            </span>
          </button>
        </div>
      </div>
    </section>

    <section
      class="about"
      :class="{ 'is-open': aboutOpen }"
      :aria-hidden="!aboutOpen"
      aria-label="关于本站"
    >
      <header class="dock-head">
        <button type="button" class="dock-back" aria-label="返回" @click="closeAbout">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M14.4 5.6L8 12l6.4 6.4" />
          </svg>
        </button>
        <div class="dock-title">
          <span class="dock-name">关于本站</span>
          <span class="dock-sub">SeaLight</span>
        </div>
        <span class="dock-esc">Esc</span>
      </header>

      <div class="about-body">
        <p class="about-lead">
          SeaLight 是一个纯前端的浏览器起始页：没有账号，没有后端。壁纸、搜索历史、站点清单都留在你本机，
          断网时它只剩一只钟，但也只剩一只钟。
        </p>

        <div class="about-facts">
          <div v-for="f in ABOUT_FACTS" :key="f.k" class="about-fact">
            <span class="fact-k">{{ f.k }}</span>
            <span class="fact-v">{{ f.v }}</span>
          </div>
        </div>

        <ul class="about-notes">
          <li v-for="n in ABOUT_NOTES" :key="n.k">
            <span class="note-k">{{ n.k }}</span>
            <span class="note-v">{{ n.v }}</span>
          </li>
        </ul>

        <div class="about-links">
          <a
            v-for="l in ABOUT_LINKS"
            :key="l.id"
            class="about-link"
            :class="{ 'is-todo': !l.url }"
            :href="l.url || undefined"
            :target="l.url ? '_blank' : undefined"
            rel="noopener noreferrer"
          >
            <span class="link-mark" :style="{ background: l.color }">{{ l.short }}</span>
            <span class="link-text">
              <span class="link-name">{{ l.name }}</span>
              <span class="link-desc">{{ l.desc }}</span>
              <span class="link-url">{{ l.url ? clipUrl(l.url) : '地址待补' }}</span>
            </span>
            <span class="link-arrow" aria-hidden="true">↗</span>
          </a>
        </div>
      </div>
    </section>

    <!-- 抽屉右侧的空白：指向前一个版本的入口，跟着抽屉一起出现 -->
    <div class="about-side" :class="{ 'is-live': aboutOpen }" :aria-hidden="!aboutOpen">
      <a
        class="side-card"
        :href="STAR_VALLEY_URL"
        target="_blank"
        rel="noopener noreferrer"
      >
        <span class="side-eyebrow">SeaLight 的前身</span>
        <span class="side-text">想看看这个搜索引擎的前身？</span>
        <span class="side-cta">
          去看看
          <span class="side-arrow" aria-hidden="true">↗</span>
        </span>
        <span class="side-host">{{ clipUrl(STAR_VALLEY_URL) }}</span>
      </a>
    </div>

    <!-- 设置：从右边推进来的同宽抽屉 -->
    <section
      class="settings"
      :class="{ 'is-open': settingsOpen }"
      :aria-hidden="!settingsOpen"
      aria-label="设置"
    >
      <header class="dock-head">
        <button type="button" class="dock-back dock-back--right" aria-label="返回" @click="closeSettings">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9.6 5.6L16 12l-6.4 6.4" />
          </svg>
        </button>
        <div class="dock-title">
          <span class="dock-name">设置</span>
          <span class="dock-sub">SEALIGHT</span>
        </div>
        <span class="dock-esc">Esc</span>
      </header>

      <div class="settings-body">
        <section class="set-group">
          <h3 class="set-title">外观</h3>
          <div class="set-seg" role="group" aria-label="背景来源">
            <button
              v-for="s in BG_SOURCES"
              :key="s.id"
              type="button"
              class="seg-btn"
              :class="{ 'is-on': sourceId === s.id }"
              @click="pickSource(s.id)"
            >
              {{ s.name }}
            </button>
          </div>
          <p class="set-note">换来源会重新取一张：furry.ist 每次都随机，必应一天一张。</p>
        </section>

        <section class="set-group">
          <h3 class="set-title">内容</h3>
          <div class="set-row">
            <span class="row-label">一言</span>
            <span class="row-sub">{{ settings.quote ? '页脚上方显示' : '已隐藏' }}</span>
            <button
              type="button"
              class="switch"
              :class="{ 'is-on': settings.quote }"
              role="switch"
              :aria-checked="settings.quote"
              aria-label="一言"
              @click="toggleQuote"
            >
              <i></i>
            </button>
          </div>
          <div class="set-row">
            <span class="row-label">搜索历史</span>
            <span class="row-sub">{{ history.length ? `${history.length} 条` : '暂无记录' }}</span>
            <button
              type="button"
              class="row-btn"
              :class="{ 'is-danger': clearingHistory }"
              :disabled="!history.length"
              @click="clearHistory"
            >
              {{ clearingHistory ? '确认清空' : '清空' }}
            </button>
          </div>
        </section>

        <section class="set-group">
          <h3 class="set-title">动效</h3>
          <div class="set-row">
            <span class="row-label">减少动画</span>
            <span class="row-sub">过渡与入场直接到位</span>
            <button
              type="button"
              class="switch"
              :class="{ 'is-on': settings.calm }"
              role="switch"
              :aria-checked="settings.calm"
              aria-label="减少动画"
              @click="toggleCalm"
            >
              <i></i>
            </button>
          </div>
        </section>

        <section class="set-group">
          <h3 class="set-title">关于</h3>
          <button type="button" class="row-btn wide" @click="openAboutFromSettings">
            关于本站 ↗
          </button>
        </section>

        <p class="settings-foot">这些开关只写在本机 · localStorage</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.stage {
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: #05080b;
  isolation: isolate;
}

/* 背景整体下沉：切换层打开时往里退一层，初始值在 CSS 里就写死，第一帧不会跳 */
.bg-lift {
  position: absolute;
  inset: 0;
  z-index: 0;
  transform: translateY(0) scale(1);
  transform-origin: 50% 46%;
  transition: transform 0.62s cubic-bezier(0.16, 1, 0.3, 1);
  will-change: transform;
}

.stage.is-switching .bg-lift {
  transform: translateY(3vh) scale(0.955);
}

/* 默认背景：本地图，永远垫在最底层，网络图没到位时先顶着 */
.bg-default {
  position: absolute;
  inset: -6%;
  background-image: url('./assets/bg-default.jpg');
  background-size: cover;
  background-position: center;
  transform: scale(1);
  transition:
    transform 2.2s cubic-bezier(0.16, 1, 0.3, 1),
    filter 1.2s ease;
  z-index: 0;
}

.stage.is-revealing .bg-default,
.stage.is-ready .bg-default {
  transform: scale(1.06);
  filter: brightness(0.9);
}

/* 网络背景：缩放 + 淡入切换，不再做遮罩。漂移单独放在外层，避免和入场 transform 抢同一属性 */
.photo-wrap {
  position: absolute;
  inset: -6%;
  z-index: 1;
  transform: translateZ(0);
  will-change: transform;
}

.photo {
  position: absolute;
  inset: 0;
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
  opacity: 0;
  transform: scale(1.14);
  transition:
    opacity 1.2s ease,
    transform 2s cubic-bezier(0.16, 1, 0.3, 1);
  will-change: transform, opacity;
}

.photo.is-in {
  opacity: 1;
  transform: scale(1);
}

/* 网络图落位后再开始极慢的推近，静止页面也有呼吸感 */
.stage.is-ready .photo-wrap {
  animation: photo-drift 42s var(--ease-in-out) 2.4s infinite alternate;
}

@keyframes photo-drift {
  from {
    transform: scale(1) translate3d(0, 0, 0);
  }
  to {
    transform: scale(1.045) translate3d(0, -1.2%, 0);
  }
}

.shade {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
  opacity: var(--scrim-a, 0.45);
  background:
    radial-gradient(150% 120% at 50% 42%, rgba(0, 0, 0, 0.1) 28%, rgba(0, 0, 0, 0.62) 100%),
    linear-gradient(to bottom, rgba(0, 0, 0, 0.34) 0%, transparent 26%, transparent 58%, var(--deep, #05080b) 100%);
}

.grain {
  position: absolute;
  inset: 0;
  z-index: 3;
  pointer-events: none;
  opacity: 0.07;
  mix-blend-mode: overlay;
  background-image: url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='160'%20height='160'%3E%3Cfilter%20id='n'%3E%3CfeTurbulence%20type='fractalNoise'%20baseFrequency='0.85'%20numOctaves='3'%20stitchTiles='stitch'/%3E%3C/filter%3E%3Crect%20width='160'%20height='160'%20filter='n'/%3E%3C/svg%3E");
  background-size: 160px 160px;
}

.content {
  position: absolute;
  inset: 0;
  z-index: 4;
  display: grid;
  grid-template-rows: auto 1fr auto auto;
  padding: clamp(24px, 3.4vw, 48px) clamp(26px, 4.4vw, 68px);
  animation: content-veil 0.72s ease backwards;
  /* 上滑进度：--dock-p 从 0 到 1，控件连续缩小淡出，背景不参与 */
  opacity: calc((1 - var(--dock-p, 0)) * (1 - var(--dock-p, 0)));
  transform: translateY(calc(var(--dock-p, 0) * -2vh)) scale(calc(1 - var(--dock-p, 0) * 0.12));
  transition:
    opacity 0.45s ease,
    transform 0.55s cubic-bezier(0.16, 1, 0.3, 1);
  pointer-events: none;
}

/* 跟手和补间期间不要让过渡去拖慢每一帧，位移必须贴着鼠标 */
.stage.is-dragging .content {
  transition: none;
}

/* 右滑进度：主控件同样连续缩小淡出，只是往左退一步 */
.stage.is-about .content {
  opacity: calc((1 - var(--about-p, 0)) * (1 - var(--about-p, 0)));
  transform: translateX(calc(var(--about-p, 0) * -2vw)) scale(calc(1 - var(--about-p, 0) * 0.12));
  transition: none;
}

/* 左滑进度：设置从右边来，主控件往右退一步 */
.stage.is-settings .content {
  opacity: calc((1 - var(--settings-p, 0)) * (1 - var(--settings-p, 0)));
  transform: translateX(calc(var(--settings-p, 0) * 2vw)) scale(calc(1 - var(--settings-p, 0) * 0.12));
  transition: none;
}

/* 打开背景切换：所有控件整体缩小淡出 */
.stage.is-switching .content {
  opacity: 0;
  transform: scale(0.9);
}

/* 进入搜索：主界面再退半层，给模糊层更多纵深 */
.stage.is-searching .content {
  opacity: 0.28;
  transform: scale(0.975);
}

/* 面板还在半路时，左下快捷栏先别接点击 */
.stage.is-docked .quick-bar,
.stage.is-about .quick-bar,
.stage.is-settings .quick-bar {
  pointer-events: none;
}

/* 设置里的「减少动画」：全部过渡与入场压到几乎立即完成，
   位移与状态仍照常生效，只是不再有过程 */
.stage.is-calm *,
.stage.is-calm *::before,
.stage.is-calm *::after {
  transition-duration: 0.001s !important;
  animation-duration: 0.001s !important;
  animation-delay: 0s !important;
}

/* 内容不等网络图：整体蒙一层极短的雾，细节交给下面各控件依次入场 */
@keyframes content-veil {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

.brand {
  display: flex;
  align-items: center;
  gap: 14px;
  font-size: 11px;
  letter-spacing: 0.36em;
  color: var(--ink, #fff);
  opacity: 0.88;
  text-shadow: 0 1px 14px rgba(0, 0, 0, 0.65);
  animation: brand-in 0.95s var(--ease-out) 0.16s backwards;
}

/* 右上角的设置入口：和左上品牌同一行、对称贴边 */
.gear {
  grid-row: 1;
  grid-column: 1;
  justify-self: end;
  align-self: center;
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  padding: 0;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(8, 12, 16, 0.3);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  color: rgba(255, 255, 255, 0.78);
  cursor: pointer;
  pointer-events: auto;
  animation: brand-in 0.95s var(--ease-out) 0.24s backwards;
  transition:
    color 0.3s ease,
    background 0.3s ease,
    border-color 0.3s ease,
    transform 0.42s var(--ease-spring);
}

.gear svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linejoin: round;
  transition: transform 0.6s var(--ease-out);
}

.gear:hover {
  color: #fff;
  border-color: var(--accent-line, rgba(120, 200, 255, 0.55));
  background: var(--accent-soft, rgba(120, 200, 255, 0.22));
}

.gear:hover svg {
  transform: rotate(60deg);
}

.gear:active {
  transform: scale(0.92);
  transition-duration: 0.1s;
}

.gear:focus-visible {
  outline: 2px solid var(--accent, #6fc7ff);
  outline-offset: 3px;
}

.word {
  position: relative;
  display: inline-block;
}

/* 一道很淡的高光慢慢扫过字标，让左上角不是死的 */
.word::after {
  content: 'SEALIGHT';
  position: absolute;
  inset: 0;
  color: transparent;
  background-image: linear-gradient(
    105deg,
    transparent 34%,
    rgba(196, 238, 255, 0.92) 50%,
    transparent 66%
  );
  background-size: 260% 100%;
  background-repeat: no-repeat;
  -webkit-background-clip: text;
  background-clip: text;
  pointer-events: none;
  animation: word-sheen 8s var(--ease-in-out) 1.4s infinite;
}

@keyframes brand-in {
  from {
    opacity: 0;
    transform: translateX(-12px);
    filter: blur(5px);
  }
  to {
    opacity: 0.88;
    transform: none;
    filter: blur(0);
  }
}

@keyframes word-sheen {
  0%,
  58% {
    background-position: 190% 0;
  }
  88%,
  100% {
    background-position: -90% 0;
  }
}

.mark {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1px solid var(--accent-line, rgba(120, 200, 255, 0.5));
  box-shadow: 0 0 20px var(--accent-soft, rgba(120, 200, 255, 0.2));
  display: grid;
  place-items: center;
  position: relative;
}

/* 声呐圈：两圈错开扩散，像海面下的一点信号 */
.mark::before,
.mark::after {
  content: '';
  position: absolute;
  inset: -1px;
  border-radius: 50%;
  border: 1px solid var(--accent-line, rgba(120, 200, 255, 0.5));
  opacity: 0;
  pointer-events: none;
  animation: mark-sonar 4.8s var(--ease-out) infinite;
}

.mark::after {
  border-color: var(--accent-soft, rgba(120, 200, 255, 0.2));
  animation-delay: 2.4s;
}

@keyframes mark-sonar {
  0% {
    opacity: 0.65;
    transform: scale(0.62);
  }
  70% {
    opacity: 0;
  }
  100% {
    opacity: 0;
    transform: scale(2.5);
  }
}

.mark i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--accent, #6fc7ff);
  box-shadow: 0 0 10px var(--accent, #6fc7ff);
  animation: mark-core 4.8s var(--ease-in-out) infinite;
}

@keyframes mark-core {
  0%,
  100% {
    opacity: 0.75;
    transform: scale(0.9);
  }
  18% {
    opacity: 1;
    transform: scale(1.15);
  }
  36% {
    opacity: 0.75;
    transform: scale(0.9);
  }
}

.hero {
  grid-row: 2;
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  text-align: center;
  /* 整体上移，让时间落在视线偏上的位置 */
  padding-bottom: clamp(48px, 14vh, 190px);
}

/* 文字背后一层柔和压暗，保证任何随机背景上都能读清，又不显成一块黑斑 */
.hero::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  width: min(1280px, 118vw);
  height: min(780px, 82vh);
  transform: translate(-50%, -50%);
  z-index: -1;
  pointer-events: none;
  background: radial-gradient(
    closest-side,
    rgba(0, 0, 0, 0.46) 0%,
    rgba(0, 0, 0, 0.28) 48%,
    rgba(0, 0, 0, 0.08) 76%,
    transparent 100%
  );
}

/* 压暗层后面再垫一层极淡的青蓝光，呼吸式明灭，纯装饰 */
.hero::after {
  content: '';
  position: absolute;
  left: 50%;
  top: 48%;
  width: min(980px, 96vw);
  height: min(620px, 72vh);
  transform: translate(-50%, -50%);
  z-index: -2;
  pointer-events: none;
  background: radial-gradient(
    closest-side,
    hsla(193, 88%, 66%, 0.13) 0%,
    hsla(193, 88%, 66%, 0.05) 55%,
    transparent 78%
  );
  animation: hero-aura 14s var(--ease-in-out) infinite;
}

@keyframes hero-aura {
  0%,
  100% {
    opacity: 0.5;
    transform: translate(-50%, -50%) scale(1);
  }
  50% {
    opacity: 0.95;
    transform: translate(-50%, -50%) scale(1.06);
  }
}

.greet {
  margin: 0 0 clamp(10px, 1.8vh, 22px);
  font-size: clamp(11px, 1.05vw, 14px);
  letter-spacing: 0.34em;
  color: var(--ink-dim, rgba(255, 255, 255, 0.72));
  text-shadow: 0 1px 8px rgba(0, 0, 0, 0.5);
  animation: greet-in 0.85s var(--ease-out) 0.3s backwards;
}

@keyframes greet-in {
  from {
    opacity: 0;
    transform: translateY(-8px);
    filter: blur(4px);
  }
  to {
    opacity: 1;
    transform: none;
    filter: blur(0);
  }
}

.clock {
  margin: 0;
  font-family: 'MiSans', 'Bahnschrift', 'Inter', 'Segoe UI Variable Display', system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  font-size: clamp(48px, 8vw, 112px);
  line-height: 1;
  letter-spacing: 0.01em;
  color: var(--ink, #fff);
  text-shadow:
    0 2px 18px rgba(0, 0, 0, 0.5),
    0 12px 80px rgba(0, 0, 0, 0.5);
  animation: clock-in 1.15s var(--ease-out) 0.4s backwards;
}

@keyframes clock-in {
  0% {
    opacity: 0;
    transform: translateY(18px) scale(0.94);
    filter: blur(10px);
  }
  55% {
    opacity: 1;
    filter: blur(0);
  }
  100% {
    opacity: 1;
    transform: none;
    filter: blur(0);
  }
}

/* 冒号轻轻呼吸，静止画面里也有一点走时的感觉 */
.clock-colon {
  display: inline-block;
  opacity: 0.85;
  animation: colon-breathe 3.6s var(--ease-in-out) infinite;
}

@keyframes colon-breathe {
  0%,
  100% {
    opacity: 0.68;
  }
  50% {
    opacity: 1;
  }
}

.date {
  margin: clamp(12px, 2.2vh, 22px) 0 0;
  font-size: clamp(12px, 1.15vw, 15px);
  letter-spacing: 0.24em;
  color: rgba(255, 255, 255, 0.86);
  text-shadow: 0 1px 8px rgba(0, 0, 0, 0.5);
  animation: soft-rise 0.9s var(--ease-out) 0.58s backwards;
}

.lunar {
  margin: clamp(6px, 1.1vh, 11px) 0 0;
  font-size: clamp(11px, 1vw, 13px);
  letter-spacing: 0.18em;
  color: var(--ink-dim, rgba(255, 255, 255, 0.72));
  text-shadow: 0 1px 8px rgba(0, 0, 0, 0.5);
  animation: soft-rise 0.9s var(--ease-out) 0.68s backwards;
}

@keyframes soft-rise {
  from {
    opacity: 0;
    transform: translateY(10px);
    filter: blur(4px);
  }
  to {
    opacity: 1;
    transform: none;
    filter: blur(0);
  }
}

/* 一言：压在页脚上方一行，走同一条中轴线，不另起宽度 */
.quote {
  grid-row: 3;
  margin: 0 0 clamp(20px, 4vh, 40px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 9px;
  padding: 0 clamp(18px, 8vw, 160px);
  text-align: center;
  animation: quote-in 1.15s var(--ease-out) 0.24s backwards;
}

.quote-text {
  margin: 0;
  max-width: 64ch;
  font-size: clamp(12px, 1.06vw, 14px);
  line-height: 1.9;
  letter-spacing: 0.12em;
  color: rgba(255, 255, 255, 0.66);
  text-shadow: 0 1px 12px rgba(0, 0, 0, 0.62);
}

.quote-from {
  font-size: 10px;
  letter-spacing: 0.18em;
  color: rgba(255, 255, 255, 0.36);
  text-shadow: 0 1px 10px rgba(0, 0, 0, 0.5);
}

/* 落款左边一道极短的线，把署名和正文分开，又不抢视线 */
.quote-from::before {
  content: '';
  display: inline-block;
  width: 16px;
  height: 1px;
  margin-right: 10px;
  vertical-align: middle;
  background: rgba(255, 255, 255, 0.22);
}

@keyframes quote-in {
  from {
    opacity: 0;
    transform: translateY(12px);
    filter: blur(5px);
  }
  to {
    opacity: 1;
    transform: none;
    filter: blur(0);
  }
}

.foot {
  grid-row: 4;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: end;
  gap: 16px;
}

/* 左下角快捷栏：只放图标，悬停出名字 */
.quick-bar {
  grid-column: 1;
  justify-self: start;
  display: flex;
  align-items: center;
  gap: 10px;
  pointer-events: auto;
}

.qb-btn {
  position: relative;
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  padding: 0;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(10, 14, 18, 0.3);
  color: rgba(255, 255, 255, 0.7);
  cursor: pointer;
  backdrop-filter: blur(8px);
  transform-origin: 50% 100%;
  transition:
    transform 0.42s var(--ease-spring),
    background 0.3s ease,
    border-color 0.3s ease,
    color 0.3s ease,
    box-shadow 0.42s var(--ease-out);
  animation: qb-enter 0.9s var(--ease-out) 0.8s backwards;
}

/* 悬停时脚下一团很淡的青色光晕，像被水波托起来 */
.qb-btn::before {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 15px;
  background: radial-gradient(circle at 50% 120%, var(--accent-soft), transparent 68%);
  opacity: 0;
  transform: scale(0.86);
  transition:
    opacity 0.35s ease,
    transform 0.45s var(--ease-out);
  pointer-events: none;
}

.qb-btn svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform 0.45s var(--ease-spring);
}

.qb-btn:hover {
  transform: translateY(-4px) scale(1.04);
  background: rgba(255, 255, 255, 0.13);
  border-color: var(--accent-line, rgba(120, 200, 255, 0.55));
  color: #fff;
  box-shadow:
    0 10px 26px rgba(0, 0, 0, 0.35),
    0 0 22px var(--accent-soft);
}

.qb-btn:hover::before {
  opacity: 1;
  transform: scale(1);
}

.qb-btn:hover svg {
  transform: translateY(-1px) rotate(-7deg) scale(1.06);
}

.qb-btn:active {
  transform: translateY(-1px) scale(0.93);
  transition-duration: 0.12s;
}

.qb-btn:focus-visible {
  outline: 2px solid var(--accent, #6fc7ff);
  outline-offset: 3px;
}

.qb-btn::after {
  content: attr(data-name);
  position: absolute;
  bottom: calc(100% + 10px);
  left: 0;
  padding: 5px 10px;
  border-radius: 8px;
  background: rgba(8, 12, 16, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(10px);
  font-size: 10px;
  letter-spacing: 0.1em;
  white-space: nowrap;
  color: rgba(255, 255, 255, 0.86);
  opacity: 0;
  transform: translateY(6px) scale(0.96);
  transform-origin: 0 100%;
  pointer-events: none;
  transition:
    opacity 0.2s ease,
    transform 0.38s var(--ease-spring);
}

.qb-btn:hover::after {
  opacity: 1;
  transform: none;
  transition-delay: 0.06s;
}

@keyframes qb-enter {
  from {
    opacity: 0;
    transform: translateY(10px) scale(0.7);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

.hint {
  position: relative;
  grid-column: 2;
  font-size: 11px;
  letter-spacing: 0.22em;
  color: var(--ink-dim, rgba(255, 255, 255, 0.72));
  opacity: 0.55;
  animation:
    hint-in 0.9s var(--ease-out) 0.92s backwards,
    hint-breathe 5s ease-in-out 1.9s infinite;
}

/* 提示语前面一颗跟着呼吸的小蓝点 */
.hint::before {
  content: '';
  position: absolute;
  left: -14px;
  top: 50%;
  width: 4px;
  height: 4px;
  margin-top: -2px;
  border-radius: 50%;
  background: var(--accent, #6fc7ff);
  box-shadow: 0 0 8px var(--accent, #6fc7ff);
  animation: dot-pulse 2.6s var(--ease-in-out) infinite;
}

@keyframes hint-in {
  from {
    transform: translateY(10px);
    filter: blur(4px);
  }
  to {
    transform: none;
    filter: blur(0);
  }
}

@keyframes hint-breathe {
  0%,
  100% {
    opacity: 0.55;
  }
  50% {
    opacity: 0.8;
  }
}

@keyframes dot-pulse {
  0%,
  100% {
    opacity: 0.4;
    transform: scale(0.8);
  }
  50% {
    opacity: 1;
    transform: scale(1.25);
  }
}

.credit {
  grid-column: 3;
  justify-self: end;
  font-size: 10px;
  letter-spacing: 0.16em;
  color: var(--ink-dim, rgba(255, 255, 255, 0.62));
  opacity: 0.42;
  animation: credit-in 0.9s var(--ease-out) 1.02s backwards;
}

@keyframes credit-in {
  from {
    transform: translateY(8px);
    filter: blur(3px);
  }
  to {
    transform: none;
    filter: blur(0);
  }
}

/* 搜索模式：全屏模糊遮罩，模糊强度由 --search-blur 逐帧推上去 */
.search-layer {
  --search-blur: 0px;
  --search-dim: 0;
  position: absolute;
  inset: 0;
  z-index: 6;
  display: flex;
  justify-content: center;
  padding: clamp(80px, 16vh, 168px) 24px 24px;
  background: rgba(0, 0, 0, var(--search-dim));
  -webkit-backdrop-filter: blur(var(--search-blur));
  backdrop-filter: blur(var(--search-blur));
  opacity: 0;
  /* 不用 visibility / display 隐藏：输入框要保持可聚焦，输入法才能从第一下按键就接手 */
  pointer-events: none;
  transition: opacity 0.32s ease;
}

.search-layer.is-open {
  opacity: 1;
  pointer-events: auto;
}

.search-panel {
  width: min(760px, 100%);
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  opacity: 0;
  transform: translateY(12px) scale(0.985);
  transition:
    opacity 0.3s ease,
    transform 0.55s var(--ease-out);
}

.search-layer.is-open .search-panel {
  opacity: 1;
  transform: none;
}

/* 入场：搜索框先落位，提示、热词、快捷进入依次跟上
   fill 用 backwards，动画结束后交还样式，hover 的位移才不会被动画锁死 */
.search-layer.is-open .search-box {
  animation: search-drop 0.85s var(--ease-out) backwards;
}

.search-layer.is-open .search-icon {
  animation: icon-in 0.7s var(--ease-out) 0.12s backwards;
}

.search-layer.is-open .search-tips {
  animation: search-rise 0.66s var(--ease-out) 0.12s backwards;
}

.search-layer.is-open .suggest {
  animation: search-rise 0.55s var(--ease-out) 0.06s backwards;
}

.search-layer.is-open .hot-word {
  animation: search-pop 0.58s var(--ease-out) backwards;
  animation-delay: calc(0.2s + var(--i, 0) * 0.05s);
}

.search-layer.is-open .quick-label {
  animation: search-rise 0.6s var(--ease-out) 0.36s backwards;
}

.search-layer.is-open .quick-slot {
  animation: search-pop 0.66s var(--ease-out) backwards;
  animation-delay: calc(0.42s + var(--i, 0) * 0.06s);
}

@keyframes search-drop {
  0% {
    opacity: 0;
    transform: translateY(-18px) scale(0.965);
    filter: blur(8px);
  }
  60% {
    opacity: 1;
    filter: blur(0);
  }
  100% {
    opacity: 1;
    transform: none;
    filter: blur(0);
  }
}

@keyframes icon-in {
  from {
    opacity: 0;
    transform: rotate(-25deg) scale(0.7);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes search-rise {
  from {
    opacity: 0;
    transform: translateY(14px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes search-pop {
  from {
    opacity: 0;
    transform: translateY(12px) scale(0.94);
  }
  to {
    opacity: 1;
    transform: none;
  }
}


.search-box {
  position: relative;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 18px;
  height: clamp(54px, 7.2vh, 66px);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.2);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.35);
  transition:
    background 0.32s ease,
    border-color 0.32s ease,
    box-shadow 0.45s var(--ease-out),
    transform 0.45s var(--ease-out);
}

/* 聚焦时贴底亮起一道青色光线，焦点位置一眼可见 */
.search-box::after {
  content: '';
  position: absolute;
  left: 18px;
  right: 18px;
  bottom: -1px;
  height: 1px;
  background: linear-gradient(90deg, transparent, var(--accent, #6fc7ff), transparent);
  opacity: 0;
  transform: scaleX(0.2);
  transition:
    opacity 0.4s ease,
    transform 0.55s var(--ease-out);
  pointer-events: none;
}

.search-box:hover {
  background: rgba(255, 255, 255, 0.12);
  border-color: rgba(255, 255, 255, 0.28);
}

.search-box:focus-within {
  background: rgba(255, 255, 255, 0.14);
  border-color: var(--accent-line, rgba(120, 200, 255, 0.55));
  box-shadow:
    0 18px 50px rgba(0, 0, 0, 0.35),
    0 0 0 1px var(--accent-soft, rgba(120, 200, 255, 0.22)),
    0 0 42px var(--accent-soft, rgba(120, 200, 255, 0.22));
}

.search-box:focus-within::after {
  opacity: 0.9;
  transform: scaleX(1);
}

.search-box.has-text {
  border-color: var(--accent-line, rgba(120, 200, 255, 0.55));
}

.search-icon {
  width: 18px;
  height: 18px;
  flex: none;
  fill: none;
  stroke: rgba(255, 255, 255, 0.62);
  stroke-width: 1.6;
  stroke-linecap: round;
  transition:
    transform 0.45s var(--ease-spring),
    stroke 0.3s ease,
    filter 0.35s ease;
}

.search-box:focus-within .search-icon {
  stroke: var(--accent, #6fc7ff);
  transform: rotate(-8deg) scale(1.08);
  filter: drop-shadow(0 0 6px var(--accent-soft, rgba(120, 200, 255, 0.22)));
}

.search-box.has-text .search-icon {
  stroke: var(--accent, #6fc7ff);
}

.search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--ink, #fff);
  caret-color: var(--accent, #6fc7ff);
  font-family: inherit;
  font-size: clamp(15px, 1.3vw, 17px);
  letter-spacing: 0.04em;
}

.search-input::placeholder {
  color: rgba(255, 255, 255, 0.38);
  letter-spacing: 0.06em;
}

.search-key {
  flex: none;
  padding: 3px 8px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  font-family: inherit;
  font-size: 10px;
  letter-spacing: 0.1em;
  color: rgba(255, 255, 255, 0.5);
  cursor: pointer;
  transition:
    color 0.3s ease,
    border-color 0.3s ease,
    background 0.3s ease,
    box-shadow 0.4s var(--ease-out);
}

/* 框里有内容后，Enter 键提示整块亮起来，并且轻轻脉动 */
.search-box.has-text .search-key {
  color: var(--accent, #6fc7ff);
  border-color: var(--accent-line, rgba(120, 200, 255, 0.55));
  background: var(--accent-soft, rgba(120, 200, 255, 0.22));
  animation: key-ready 2.4s var(--ease-in-out) infinite;
}

@keyframes key-ready {
  0%,
  100% {
    box-shadow: 0 0 0 rgba(111, 199, 255, 0);
  }
  50% {
    box-shadow: 0 0 16px var(--accent-soft, rgba(120, 200, 255, 0.22));
  }
}

/* 搜索提示 / 历史：紧贴在搜索框下面，最多 15 条，半透明毛玻璃
   父层已经有一层 backdrop-filter，这层再叠模糊多数浏览器不会再生效，
   所以底色带一点不透明的底子，同时保留自身模糊做兜底 */
.suggest {
  width: 100%;
  margin-top: 10px;
  padding: 6px;
  max-height: min(46vh, 440px);
  overflow-y: auto;
  overscroll-behavior: contain;
  border-radius: 16px;
  background: linear-gradient(180deg, rgba(14, 20, 26, 0.42), rgba(9, 13, 18, 0.3));
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow:
    0 26px 70px rgba(0, 0, 0, 0.38),
    inset 0 1px 0 rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(26px) saturate(1.45) brightness(0.62);
  -webkit-backdrop-filter: blur(26px) saturate(1.45) brightness(0.62);
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.2) transparent;
}

.suggest::-webkit-scrollbar {
  width: 6px;
}

.suggest::-webkit-scrollbar-thumb {
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.18);
}

.suggest-row {
  position: relative;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 34px;
  padding: 0 12px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: rgba(255, 255, 255, 0.76);
  font-family: inherit;
  font-size: 12px;
  letter-spacing: 0.04em;
  text-align: left;
  cursor: pointer;
  overflow: hidden;
  transition:
    background 0.2s ease,
    color 0.2s ease;
  /* 每次列表刷新时逐条滑入，最多 15 条，末尾延迟约 0.17s */
  animation: row-in 0.36s var(--ease-out) backwards;
  animation-delay: calc(var(--i, 0) * 12ms);
}

/* 选中/悬停时左侧亮起一小段竖条 */
.suggest-row::before {
  content: '';
  position: absolute;
  left: 4px;
  top: 50%;
  width: 2px;
  height: 14px;
  border-radius: 2px;
  background: linear-gradient(180deg, #bdeaff, var(--accent, #6fc7ff));
  opacity: 0;
  transform: translateY(-50%) scaleY(0.2);
  transition:
    opacity 0.2s ease,
    transform 0.3s var(--ease-out);
  pointer-events: none;
}

.suggest-row:hover,
.suggest-row.is-active {
  background: linear-gradient(
    90deg,
    var(--accent-soft, rgba(120, 200, 255, 0.22)) 0%,
    rgba(255, 255, 255, 0.08) 52%,
    rgba(255, 255, 255, 0.02) 100%
  );
  color: #fff;
}

.suggest-row:hover::before,
.suggest-row.is-active::before {
  opacity: 1;
  transform: translateY(-50%) scaleY(1);
}

.suggest-row:focus-visible {
  outline: 2px solid var(--accent, #6fc7ff);
  outline-offset: -2px;
}

.suggest-icon {
  width: 14px;
  height: 14px;
  flex: none;
  fill: none;
  stroke: rgba(255, 255, 255, 0.4);
  stroke-width: 1.6;
  stroke-linecap: round;
  transition:
    stroke 0.25s ease,
    transform 0.35s var(--ease-spring);
}

.suggest-row.is-active .suggest-icon {
  stroke: var(--accent, hsl(193, 88%, 66%));
  transform: scale(1.1);
}

@keyframes row-in {
  from {
    opacity: 0;
    transform: translateX(-7px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

.suggest-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.suggest-text .hit {
  color: var(--accent, hsl(193, 88%, 66%));
}

.search-tips {
  margin: 16px 0 0;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  letter-spacing: 0.12em;
  color: rgba(255, 255, 255, 0.44);
}

.search-tips i {
  font-style: normal;
  opacity: 0.5;
  animation: tip-blink 3.4s var(--ease-in-out) infinite;
}

.search-tips i:nth-of-type(2) {
  animation-delay: 1.7s;
}

@keyframes tip-blink {
  0%,
  100% {
    opacity: 0.28;
  }
  50% {
    opacity: 0.8;
  }
}

.hot-words {
  margin-top: 18px;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}

.hot-word {
  padding: 6px 14px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.05);
  color: rgba(255, 255, 255, 0.68);
  font-family: inherit;
  font-size: 11px;
  letter-spacing: 0.08em;
  cursor: pointer;
  transition:
    background 0.28s ease,
    border-color 0.28s ease,
    color 0.28s ease,
    transform 0.42s var(--ease-spring),
    box-shadow 0.42s var(--ease-out);
}

.hot-word:hover {
  background: var(--accent-soft, rgba(120, 200, 255, 0.2));
  border-color: var(--accent-line, rgba(120, 200, 255, 0.55));
  color: #fff;
  transform: translateY(-2px) scale(1.045);
  box-shadow:
    0 8px 22px rgba(0, 0, 0, 0.3),
    0 0 18px var(--accent-soft, rgba(120, 200, 255, 0.2));
}

.hot-word:active {
  transform: translateY(0) scale(0.94);
  transition-duration: 0.12s;
}

.hot-word:focus-visible {
  outline: 2px solid var(--accent, #6fc7ff);
  outline-offset: 3px;
}

.quick {
  width: 100%;
  /* 贴住底部，避开中央时钟 */
  margin-top: auto;
  padding-top: clamp(28px, 5vh, 48px);
  padding-bottom: clamp(4px, 1vh, 12px);
}

.quick-label {
  margin: 0 0 12px;
  font-size: 10px;
  letter-spacing: 0.26em;
  color: rgba(255, 255, 255, 0.4);
  text-align: center;
}

.quick-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 12px;
}

.quick-slot {
  position: relative;
  height: clamp(70px, 10.5vh, 100px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 0;
  border-radius: 14px;
  border: 1px dashed rgba(255, 255, 255, 0.16);
  background: rgba(10, 14, 18, 0.28);
  color: rgba(255, 255, 255, 0.3);
  font-family: inherit;
  appearance: none;
  cursor: default;
  overflow: hidden;
  transition:
    border-color 0.3s ease,
    transform 0.42s var(--ease-spring),
    background 0.3s ease,
    box-shadow 0.42s var(--ease-out),
    color 0.3s ease;
}

/* 真实站点：实线框、可点，卡面用站名首字顶着，等用户给清单 */
.quick-slot.is-site {
  border-style: solid;
  border-color: rgba(255, 255, 255, 0.12);
  background: rgba(10, 14, 18, 0.34);
  color: rgba(255, 255, 255, 0.74);
  cursor: pointer;
}

.site-mark {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.1);
  font-size: 13px;
  letter-spacing: 0;
  color: rgba(255, 255, 255, 0.88);
  transition:
    transform 0.5s var(--ease-spring),
    background 0.3s ease,
    border-color 0.3s ease;
}

.quick-slot.is-site:hover .site-mark {
  transform: translateY(-1px) scale(1.06);
  background: rgba(255, 255, 255, 0.16);
  border-color: rgba(255, 255, 255, 0.22);
}

/* 空位不是死的：每隔几秒有一道很淡的光扫过去，错开节奏 */
.quick-slot::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(
    105deg,
    transparent 34%,
    rgba(190, 238, 255, 0.07) 50%,
    transparent 66%
  );
  background-size: 240% 100%;
  background-repeat: no-repeat;
  pointer-events: none;
  animation: slot-sweep 7s var(--ease-in-out) infinite;
  animation-delay: calc(var(--i, 0) * 0.45s);
}

.quick-slot:hover {
  border-color: var(--accent-line, rgba(120, 200, 255, 0.55));
  background: rgba(18, 28, 36, 0.5);
  transform: translateY(-4px) scale(1.015);
  box-shadow:
    0 14px 30px rgba(0, 0, 0, 0.28),
    inset 0 1px 0 rgba(255, 255, 255, 0.05);
}

.quick-slot .plus {
  font-size: 18px;
  line-height: 1;
  font-weight: 300;
  transition:
    transform 0.5s var(--ease-spring),
    color 0.3s ease,
    text-shadow 0.3s ease;
}

.quick-slot:hover .plus {
  transform: rotate(90deg) scale(1.15);
  color: var(--accent, #6fc7ff);
  text-shadow: 0 0 12px var(--accent, #6fc7ff);
}

.quick-slot .slot-note {
  font-size: 10px;
  letter-spacing: 0.08em;
  transition: color 0.3s ease;
}

.quick-slot:hover .slot-note {
  color: rgba(255, 255, 255, 0.45);
}

@keyframes slot-sweep {
  0%,
  55% {
    background-position: 220% 0;
  }
  85%,
  100% {
    background-position: -120% 0;
  }
}

/* ---------- 上滑呼出的快捷入站 ----------
   整屏铺满，底板半透明：背景图压暗后仍然看得清，卡片才落得住；
   位移同样全部由 --dock-p 驱动：p=0 时整体在视口下方，p=1 时正好盖满 */

.dock {
  --panel-p: var(--dock-p, 0);
  position: absolute;
  inset: 0;
  z-index: 7;
  display: flex;
  flex-direction: column;
  padding: clamp(20px, 3vh, 34px) clamp(26px, 4.4vw, 68px) clamp(22px, 3.4vh, 40px);
  background: rgba(6, 9, 13, 0.5);
  transform: translateY(calc((1 - var(--dock-p, 0)) * 100%));
  will-change: transform;
  pointer-events: none;
}

.dock.is-open {
  pointer-events: auto;
}

/* 面板里的内容比面板本身慢半拍浮出来，拉到一半时还不该有字 */
.dock-head,
.dock-body {
  position: relative;
  opacity: clamp(0, calc(var(--panel-p, 0) * 1.7 - 0.7), 1);
}

.dock-head {
  display: flex;
  align-items: center;
  gap: 14px;
  padding-bottom: clamp(14px, 2.2vh, 22px);
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  text-shadow: 0 1px 12px rgba(0, 0, 0, 0.6);
}

.dock-back {
  flex: none;
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  padding: 0;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(8, 12, 16, 0.42);
  color: rgba(255, 255, 255, 0.82);
  cursor: pointer;
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  transition:
    transform 0.42s var(--ease-spring),
    background 0.3s ease,
    border-color 0.3s ease,
    color 0.3s ease,
    box-shadow 0.42s var(--ease-out);
}

.dock-back svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.dock-back:hover {
  transform: translateX(-2px);
  color: #fff;
  border-color: var(--accent-line, rgba(120, 200, 255, 0.55));
  background: var(--accent-soft, rgba(120, 200, 255, 0.22));
  box-shadow: 0 0 20px var(--accent-soft, rgba(120, 200, 255, 0.22));
}

.dock-back:active {
  transform: translateX(-2px) scale(0.92);
  transition-duration: 0.12s;
}

.dock-back:focus-visible {
  outline: 2px solid var(--accent, #6fc7ff);
  outline-offset: 3px;
}

.dock-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}

.dock-name {
  font-size: 13px;
  letter-spacing: 0.2em;
  color: rgba(255, 255, 255, 0.94);
}

.dock-sub {
  font-size: 10px;
  letter-spacing: 0.12em;
  color: rgba(255, 255, 255, 0.62);
}

.dock-esc {
  margin-left: auto;
  padding: 3px 8px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(8, 12, 16, 0.42);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  font-size: 10px;
  letter-spacing: 0.1em;
  color: rgba(255, 255, 255, 0.6);
}

.dock-body {
  flex: 1;
  min-height: 0;
  padding-top: clamp(18px, 3vh, 30px);
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.18) transparent;
}

.dock-body::-webkit-scrollbar {
  width: 6px;
}

.dock-body::-webkit-scrollbar-thumb {
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.16);
}

.dock-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: clamp(14px, 1.6vw, 22px);
  align-content: start;
}

/* 入站卡：上面一块缩略图（网页截图或站点图标），下面两行标题与网址 */
.site-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 10px 12px;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(10, 15, 20, 0.52);
  backdrop-filter: blur(16px) saturate(1.25);
  -webkit-backdrop-filter: blur(16px) saturate(1.25);
  color: inherit;
  font-family: inherit;
  text-align: left;
  appearance: none;
  cursor: pointer;
  overflow: hidden;
  transition:
    transform 0.42s var(--ease-spring),
    border-color 0.3s ease,
    background 0.3s ease,
    box-shadow 0.42s var(--ease-out);
}

.site-card:hover {
  transform: translateY(-4px);
  border-color: var(--accent-line, rgba(120, 200, 255, 0.55));
  background: rgba(16, 26, 34, 0.66);
  box-shadow:
    0 18px 40px rgba(0, 0, 0, 0.45),
    0 0 0 1px var(--accent-soft, rgba(120, 200, 255, 0.22));
}

.site-card:active {
  transform: translateY(-1px) scale(0.985);
  transition-duration: 0.12s;
}

.site-card:focus-visible {
  outline: 2px solid var(--accent, #6fc7ff);
  outline-offset: 3px;
}

.site-thumb {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 16 / 10;
  border-radius: 10px;
  overflow: hidden;
  background: #0a1016;
  border: 1px solid rgba(255, 255, 255, 0.07);
}

.site-thumb img {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: top center;
  user-select: none;
  -webkit-user-drag: none;
  transition: transform 0.6s var(--ease-out);
}

.site-card:hover .site-thumb img {
  transform: scale(1.035);
}

/* 图标类的小图不该被拉满，居中显示带一点余白 */
.site-thumb img.is-icon {
  object-fit: contain;
  padding: 18%;
  box-sizing: border-box;
}

.site-thumb.is-loaded .thumb-letter {
  opacity: 0;
}

.thumb-letter {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 26px;
  letter-spacing: 0;
  color: rgba(255, 255, 255, 0.86);
  background: linear-gradient(160deg, #16222c, #0a1016);
  transition: opacity 0.35s ease;
}

.thumb-plus {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 20px;
  font-weight: 300;
  color: rgba(255, 255, 255, 0.24);
}

.site-meta {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  padding: 0 4px;
}

.site-name {
  font-size: 12px;
  letter-spacing: 0.06em;
  color: rgba(255, 255, 255, 0.88);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.site-url {
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
  font-size: 10px;
  letter-spacing: 0.01em;
  color: rgba(255, 255, 255, 0.38);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.site-card:hover .site-url {
  color: rgba(255, 255, 255, 0.55);
}

.site-card.is-empty .site-name,
.site-card.is-empty .thumb-plus {
  text-shadow: 0 1px 10px rgba(0, 0, 0, 0.6);
}

/* 空位：虚线框，底板已经压暗，这里只留虚线，不再自己压一层 */
.site-card.is-empty {
  border-style: dashed;
  border-color: rgba(255, 255, 255, 0.14);
  background: rgba(10, 15, 20, 0.24);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  cursor: default;
}

.site-card.is-empty .site-thumb {
  border-style: dashed;
  border-color: rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
}

.site-card.is-empty:hover {
  transform: none;
  border-color: rgba(255, 255, 255, 0.2);
  background: rgba(10, 15, 20, 0.32);
  box-shadow: none;
}

/* ---------- 右滑呼出的关于本站 ----------
   只在左侧占三分之一：一块从左边推进来的抽屉，右边把背景让出来。
   位移由 --about-p 驱动，单位是抽屉自己的宽度（-100% 正好完全藏进左边） */

.about {
  --panel-p: var(--about-p, 0);
  position: absolute;
  inset: 0 auto 0 0;
  width: max(300px, 33.333vw);
  z-index: 7;
  display: flex;
  flex-direction: column;
  padding: clamp(18px, 2.6vh, 30px) clamp(20px, 2.4vw, 36px) clamp(20px, 3vh, 32px);
  background: rgba(6, 9, 13, 0.5);
  border-right: 1px solid rgba(255, 255, 255, 0.08);
  transform: translateX(calc((1 - var(--about-p, 0)) * -100%));
  will-change: transform;
  pointer-events: none;
}

.about.is-open {
  pointer-events: auto;
}

.about-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: clamp(16px, 2.6vh, 26px);
  padding-top: clamp(18px, 3vh, 30px);
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.18) transparent;
  text-shadow: 0 1px 12px rgba(0, 0, 0, 0.55);
}

.about-body::-webkit-scrollbar {
  width: 6px;
}

.about-body::-webkit-scrollbar-thumb {
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.18);
}

.about-lead {
  max-width: 62ch;
  margin: 0;
  font-size: clamp(13px, 1.14vw, 15px);
  line-height: 2;
  letter-spacing: 0.06em;
  color: rgba(255, 255, 255, 0.82);
}

.about-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px clamp(18px, 2.6vw, 38px);
}

.about-fact {
  display: flex;
  align-items: baseline;
  gap: 10px;
  font-size: 11px;
  letter-spacing: 0.1em;
}

.fact-k {
  color: rgba(255, 255, 255, 0.42);
}

.fact-v {
  color: rgba(255, 255, 255, 0.78);
}

/* 三条取向：每条一道细线，把上半段填实一点 */
.about-notes {
  margin: clamp(18px, 3vh, 30px) 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
}

.about-notes li {
  display: grid;
  grid-template-columns: 72px 1fr;
  align-items: baseline;
  gap: 12px;
  padding: clamp(10px, 1.5vh, 14px) 0;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  font-size: 11px;
  line-height: 1.85;
  letter-spacing: 0.05em;
}

.note-k {
  color: var(--accent, #6fc7ff);
  opacity: 0.85;
}

.note-v {
  color: rgba(255, 255, 255, 0.6);
}

/* 抽屉里只剩一列：两个入口改成上下堆叠，宽度各自撑满，始终贴着底栏 */
.about-links {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: clamp(10px, 1.4vh, 14px);
  margin-top: auto;
}

.about-link {
  position: relative;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: clamp(14px, 1.8vh, 20px) clamp(16px, 1.8vw, 22px);
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(10, 15, 20, 0.52);
  backdrop-filter: blur(16px) saturate(1.25);
  -webkit-backdrop-filter: blur(16px) saturate(1.25);
  color: inherit;
  text-decoration: none;
  transition:
    transform 0.45s var(--ease-out),
    border-color 0.3s ease,
    background 0.3s ease,
    box-shadow 0.45s var(--ease-out);
}

.about-link:hover {
  transform: translateY(-4px);
  border-color: var(--accent-line, rgba(120, 200, 255, 0.55));
  background: rgba(16, 26, 34, 0.66);
  box-shadow:
    0 18px 40px rgba(0, 0, 0, 0.45),
    0 0 0 1px var(--accent-soft, rgba(120, 200, 255, 0.22));
}

.link-mark {
  flex: none;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border-radius: 12px;
  font-size: 17px;
  color: rgba(255, 255, 255, 0.92);
}

.link-text {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.link-name {
  font-size: 14px;
  letter-spacing: 0.08em;
  color: rgba(255, 255, 255, 0.94);
}

.link-desc {
  font-size: 11px;
  letter-spacing: 0.06em;
  color: rgba(255, 255, 255, 0.6);
}

.link-url {
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
  font-size: 10px;
  letter-spacing: 0.01em;
  color: rgba(255, 255, 255, 0.38);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.link-arrow {
  margin-left: auto;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.5);
  transition:
    transform 0.42s var(--ease-out),
    color 0.3s ease;
}

.about-link:hover .link-arrow {
  transform: translate(2px, -2px);
  color: var(--accent, #6fc7ff);
}

/* 地址还没填的入口：弱化，点不动 */
.about-link.is-todo {
  cursor: default;
  opacity: 0.62;
}

.about-link.is-todo:hover {
  transform: none;
  border-color: rgba(255, 255, 255, 0.1);
  background: rgba(10, 15, 20, 0.52);
  box-shadow: none;
}

/* ---------- 抽屉右侧的「前身」入口 ----------
   跟着抽屉的进度一起出现：抽屉推到位时它才浮上来，回弹途中就先淡掉 */

.about-side {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: max(300px, 33.333vw);
  z-index: 6;
  display: grid;
  place-items: center;
  padding: clamp(24px, 4vh, 56px);
  pointer-events: none;
}

.about-side.is-live {
  pointer-events: auto;
}

.side-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  max-width: 380px;
  padding: clamp(22px, 3.2vh, 34px) clamp(24px, 2.6vw, 36px);
  border-radius: 20px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(8, 12, 17, 0.46);
  backdrop-filter: blur(18px) saturate(1.2);
  -webkit-backdrop-filter: blur(18px) saturate(1.2);
  color: inherit;
  text-decoration: none;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.32);
  /* 出现：随抽屉进度上浮 + 淡入，越晚越慢 */
  opacity: clamp(0, calc(var(--about-p, 0) * 1.8 - 0.8), 1);
  transform: translateY(calc((1 - var(--about-p, 0)) * 18px))
    scale(calc(0.965 + var(--about-p, 0) * 0.035));
  transition:
    border-color 0.3s ease,
    background 0.3s ease,
    box-shadow 0.45s var(--ease-out);
  will-change: opacity, transform;
}

.side-card:hover {
  border-color: var(--accent-line, rgba(120, 200, 255, 0.55));
  background: rgba(14, 22, 30, 0.62);
  box-shadow:
    0 26px 64px rgba(0, 0, 0, 0.42),
    0 0 0 1px var(--accent-soft, rgba(120, 200, 255, 0.22));
}

.side-eyebrow {
  font-size: 10px;
  letter-spacing: 0.24em;
  color: var(--accent, #6fc7ff);
  opacity: 0.82;
}

.side-text {
  font-size: clamp(15px, 1.5vw, 19px);
  line-height: 1.7;
  letter-spacing: 0.04em;
  color: rgba(255, 255, 255, 0.95);
  text-shadow: 0 1px 14px rgba(0, 0, 0, 0.6);
}

.side-cta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  padding: 8px 16px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.06);
  font-size: 12px;
  letter-spacing: 0.12em;
  color: rgba(255, 255, 255, 0.9);
  transition:
    background 0.3s ease,
    border-color 0.3s ease,
    color 0.3s ease;
}

.side-card:hover .side-cta {
  border-color: var(--accent-line, rgba(120, 200, 255, 0.55));
  background: var(--accent-soft, rgba(120, 200, 255, 0.22));
  color: #fff;
}

.side-arrow {
  font-size: 12px;
  transition: transform 0.42s var(--ease-out);
}

.side-card:hover .side-arrow {
  transform: translate(2px, -2px);
}

.side-host {
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
  font-size: 10px;
  letter-spacing: 0.02em;
  color: rgba(255, 255, 255, 0.34);
}

/* ---------- 左滑呼出的设置 ----------
   与关于本站镜像：同宽、同底板，只是从右边推进来 */

.settings {
  --panel-p: var(--settings-p, 0);
  position: absolute;
  inset: 0 0 0 auto;
  width: max(300px, 33.333vw);
  z-index: 7;
  display: flex;
  flex-direction: column;
  padding: clamp(18px, 2.6vh, 30px) clamp(20px, 2.4vw, 36px) clamp(20px, 3vh, 32px);
  background: rgba(6, 9, 13, 0.5);
  border-left: 1px solid rgba(255, 255, 255, 0.08);
  transform: translateX(calc((1 - var(--settings-p, 0)) * 100%));
  will-change: transform;
  pointer-events: none;
}

.settings.is-open {
  pointer-events: auto;
}

/* 返回箭头朝右，悬停也往右让 */
.dock-back--right:hover {
  transform: translateX(2px);
}

.dock-back--right:active {
  transform: translateX(2px) scale(0.92);
}

.settings-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: clamp(18px, 2.8vh, 26px);
  padding-top: clamp(18px, 3vh, 30px);
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.18) transparent;
  text-shadow: 0 1px 12px rgba(0, 0, 0, 0.5);
}

.settings-body::-webkit-scrollbar {
  width: 6px;
}

.settings-body::-webkit-scrollbar-thumb {
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.18);
}

.set-group {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.set-title {
  margin: 0;
  font-size: 10px;
  font-weight: 400;
  letter-spacing: 0.24em;
  color: rgba(255, 255, 255, 0.42);
}

/* 背景来源：两段式选择器 */
.set-seg {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  padding: 5px;
  border-radius: 13px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(10, 15, 20, 0.45);
}

.seg-btn {
  padding: 9px 8px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  font: inherit;
  font-size: 11.5px;
  letter-spacing: 0.06em;
  color: rgba(255, 255, 255, 0.62);
  cursor: pointer;
  transition:
    background 0.28s ease,
    color 0.28s ease,
    box-shadow 0.28s ease;
}

.seg-btn:hover {
  color: rgba(255, 255, 255, 0.9);
}

.seg-btn.is-on {
  background: var(--accent-soft, rgba(120, 200, 255, 0.22));
  color: #fff;
  box-shadow: inset 0 0 0 1px var(--accent-line, rgba(120, 200, 255, 0.55));
}

.set-note {
  margin: 0;
  font-size: 10.5px;
  line-height: 1.8;
  letter-spacing: 0.04em;
  color: rgba(255, 255, 255, 0.38);
}

/* 设置项：标签 + 说明 + 右侧控件 */
.set-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 0;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}

.set-group .set-row:first-of-type {
  border-top: 0;
}

.row-label {
  flex: none;
  font-size: 12px;
  letter-spacing: 0.08em;
  color: rgba(255, 255, 255, 0.88);
}

.row-sub {
  margin-right: auto;
  font-size: 10.5px;
  letter-spacing: 0.04em;
  color: rgba(255, 255, 255, 0.4);
}

.switch {
  flex: none;
  width: 42px;
  height: 24px;
  padding: 3px;
  display: flex;
  align-items: center;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.08);
  cursor: pointer;
  transition:
    background 0.32s ease,
    border-color 0.32s ease;
}

.switch i {
  display: block;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.78);
  transition:
    transform 0.36s var(--ease-spring),
    background 0.3s ease;
}

.switch.is-on {
  background: var(--accent-soft, rgba(120, 200, 255, 0.22));
  border-color: var(--accent-line, rgba(120, 200, 255, 0.55));
}

.switch.is-on i {
  transform: translateX(18px);
  background: #fff;
}

.row-btn {
  flex: none;
  padding: 7px 12px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.05);
  font: inherit;
  font-size: 11px;
  letter-spacing: 0.08em;
  color: rgba(255, 255, 255, 0.8);
  cursor: pointer;
  transition:
    background 0.28s ease,
    border-color 0.28s ease,
    color 0.28s ease;
}

.row-btn:hover:not(:disabled) {
  border-color: var(--accent-line, rgba(120, 200, 255, 0.55));
  background: var(--accent-soft, rgba(120, 200, 255, 0.22));
  color: #fff;
}

.row-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.row-btn.is-danger {
  border-color: rgba(214, 101, 108, 0.7);
  background: rgba(180, 60, 70, 0.24);
  color: #ffb9bc;
}

.row-btn.wide {
  width: 100%;
  padding: 11px;
}

/* 底部落款：把抽屉下缘压住，不至于上重下空 */
.settings-foot {
  margin: auto 0 0;
  padding-top: clamp(16px, 2.4vh, 24px);
  text-align: center;
  font-size: 10px;
  letter-spacing: 0.14em;
  color: rgba(255, 255, 255, 0.28);
}

/* ---------- 背景切换层 ---------- */

.switcher {
  position: absolute;
  inset: 0;
  z-index: 8;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: clamp(14px, 2vh, 22px);
  padding: 0 4vw;
  background: rgba(3, 6, 9, 0.56);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.42s ease;
}

.switcher.is-open {
  opacity: 1;
  pointer-events: auto;
}

.switch-deck {
  width: min(78vw, 900px);
}

.switcher.is-open .switch-deck {
  animation: deck-in 0.9s var(--ease-out) 0.05s backwards;
}

.switcher.is-open .switch-bar {
  animation: bar-in 0.85s var(--ease-out) 0.16s backwards;
}

.switcher.is-open .switch-hint {
  animation: switch-hint-in 0.8s var(--ease-out) 0.3s backwards;
}

@keyframes deck-in {
  from {
    opacity: 0;
    transform: translateY(28px) scale(0.965);
    filter: blur(8px);
  }
  to {
    opacity: 1;
    transform: none;
    filter: blur(0);
  }
}

@keyframes bar-in {
  from {
    opacity: 0;
    transform: translateY(16px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes switch-hint-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

.deck-track {
  --gap: 28px;
  display: flex;
  gap: var(--gap);
  transform: translateX(calc(var(--i, 0) * -1 * (100% + var(--gap))));
  transition: transform 0.72s cubic-bezier(0.22, 1.12, 0.36, 1);
  will-change: transform;
}

.deck-track.no-anim {
  transition: none;
}

.deck-card {
  flex: 0 0 100%;
  height: min(60vh, 540px);
  border-radius: 22px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(8, 12, 16, 0.55);
  opacity: 0.42;
  transform: scale(0.94);
  transform-origin: 50% 60%;
  cursor: pointer;
  transition:
    opacity 0.5s ease,
    transform 0.55s var(--ease-out),
    border-color 0.4s ease,
    box-shadow 0.5s ease;
}

.deck-card.is-active {
  opacity: 1;
  transform: scale(1);
  border-color: rgba(255, 255, 255, 0.22);
  box-shadow: 0 34px 90px rgba(0, 0, 0, 0.55);
}

/* 两侧卡在悬停时往前探一点，选中卡抬起并镀一层青色边光 */
.deck-card:hover {
  opacity: 0.72;
  transform: scale(0.965);
}

.deck-card.is-active:hover {
  opacity: 1;
  transform: translateY(-4px) scale(1.008);
  border-color: rgba(160, 225, 255, 0.45);
  box-shadow:
    0 40px 100px rgba(0, 0, 0, 0.6),
    0 0 0 1px var(--accent-soft, rgba(120, 200, 255, 0.22)),
    0 0 46px rgba(111, 199, 255, 0.12);
}

.deck-card img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  user-select: none;
  -webkit-user-drag: none;
  transition:
    transform 1.1s var(--ease-out),
    filter 0.5s ease;
}

/* 每次切到这张卡，图从略大、略暗的位置收进来 */
.deck-card.is-active img {
  animation: card-img-in 1.15s var(--ease-out) backwards;
}

.deck-card.is-active:hover img {
  transform: scale(1.025);
  filter: brightness(1.04);
}

@keyframes card-img-in {
  from {
    transform: scale(1.07);
    filter: brightness(0.78);
  }
  to {
    transform: scale(1);
    filter: brightness(1);
  }
}

/* 图还没到时的占位：一条缓慢流动的暗光，不是死黑块 */
.deck-wait {
  width: 100%;
  height: 100%;
  background: linear-gradient(105deg, #0a1016 30%, #15222c 50%, #0a1016 70%);
  background-size: 220% 100%;
  animation: wait-sweep 2s linear infinite;
}

@keyframes wait-sweep {
  from {
    background-position: 180% 0;
  }
  to {
    background-position: -80% 0;
  }
}

.switch-bar {
  position: relative;
  width: min(78vw, 900px);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 14px 20px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.09);
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow:
    0 18px 50px rgba(0, 0, 0, 0.38),
    inset 0 1px 0 rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(18px) saturate(1.4);
  overflow: hidden;
}

/* 打开时一道横向高光扫过毛玻璃条 */
.switch-bar::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(100deg, transparent 38%, rgba(255, 255, 255, 0.12) 50%, transparent 62%);
  transform: translateX(-130%);
  pointer-events: none;
}

.switcher.is-open .switch-bar::after {
  animation: bar-sheen 1.5s var(--ease-out) 0.4s both;
}

@keyframes bar-sheen {
  from {
    transform: translateX(-130%);
  }
  to {
    transform: translateX(130%);
  }
}

.bar-content {
  width: 100%;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  animation: bar-text-in 0.5s var(--ease-out) backwards;
}

/* 换来源时，名称与接口地址一起从雾里浮出来 */
@keyframes bar-text-in {
  from {
    opacity: 0;
    transform: translateY(8px);
    filter: blur(5px);
  }
  to {
    opacity: 1;
    transform: none;
    filter: blur(0);
  }
}

.bar-main {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}

.bar-name {
  font-size: 13px;
  letter-spacing: 0.1em;
  color: rgba(255, 255, 255, 0.92);
  white-space: nowrap;
}

.bar-desc {
  font-size: 10px;
  letter-spacing: 0.1em;
  color: rgba(255, 255, 255, 0.4);
  white-space: nowrap;
}

.bar-api {
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
  font-size: 10px;
  letter-spacing: 0.02em;
  color: rgba(255, 255, 255, 0.52);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.switch-hint {
  margin: 0;
  font-size: 10px;
  letter-spacing: 0.2em;
  color: rgba(255, 255, 255, 0.3);
}

@media (max-width: 900px) {
  .quick-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  .switch-deck,
  .switch-bar {
    width: 86vw;
  }

  .deck-card {
    height: min(52vh, 420px);
  }
}

@media (max-width: 560px) {
  .brand {
    font-size: 10px;
    letter-spacing: 0.28em;
  }

  .foot {
    grid-template-columns: 1fr;
    justify-items: start;
    gap: 8px;
  }

  .hint {
    grid-column: 1;
  }

  .credit {
    grid-column: 1;
    justify-self: start;
  }

  .quick-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
