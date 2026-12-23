// ==Plugin==
// id: bdjmcc
// name: 北斗影院
// version: 1.0.0
// updatedAt: 2026-12-23
// author: lingshu-user
// description: 北斗影院片库：聚合连续剧、电影、动漫、综艺，支持分类浏览、片名搜索、剧集详情与正版平台观看入口。
// sourceUrl: http://www.bdjmcc.com/
// categories: video
// tags: 影视,电影,剧集,动漫,综艺
// languages: zh-Hans
// contentRating: suggestive
// minRuntimeVersion: 1.7.0
// ==EndPlugin==

/**
 * 北斗影院（www.bdjmcc.com）灵枢插件。
 *
 * 站点是服务端渲染的影视站：首页导航指向 /list/{分类id}/{页码}.html，
 * 详情页 /v/{id}.html，播放页 /p/{id}/{线路}/{集数}.html。
 * 站点没有公开 API，插件直接解析 HTML；不依赖具体模板 class，
 * 以 /v/、/p/ 链接为核心锚点，换模板时容错更高。
 *
 * 注意：该站播放页多数只给「百度/优酷/爱奇艺/腾讯」正版平台外链，
 * 没有站内 m3u8。fetchPlayUrl 只在页面里真能找到 m3u8/mp4 时才返回流。
 */

const BASE_URL = 'http://www.bdjmcc.com'
const SOURCE_NAME = '北斗影院'
const PAGE_SIZE = 30
const USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'

const KIND_PATH = {
  series: 'A051pCM47kBg2',
  movie: 'A1sQHJp3ggh3P',
  anime: 'A2yIcGx03608i',
  variety: 'A1U43X24bwf2t',
}

const KIND_LABEL = {
  series: '连续剧',
  movie: '电影',
  anime: '动漫',
  variety: '综艺',
}

// ===== 基础工具 =====

function decodeEntities(value) {
  return String(value == null ? '' : value)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
}

function cleanText(value) {
  return decodeEntities(String(value || '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

function htmlToText(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h1|h2|h3|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

function absoluteUrl(href) {
  const value = decodeEntities(String(href || '')).trim()
  if (!value) return ''
  if (/^https?:\/\//i.test(value)) return value
  if (value.startsWith('//')) return `http:${value}`
  if (value.startsWith('/')) return `${BASE_URL}${value}`
  return `${BASE_URL}/${value}`
}

function parseCategory(category) {
  const raw = String(category || '').trim()
  if (!raw) return {}
  const params = {}
  raw.split('&').forEach((pair) => {
    if (!pair) return
    const idx = pair.indexOf('=')
    if (idx <= 0) return
    let key = pair.slice(0, idx)
    let value = pair.slice(idx + 1)
    try {
      key = decodeURIComponent(key)
    } catch (e) { /* 保留原文 */ }
    try {
      value = decodeURIComponent(value)
    } catch (e) { /* 保留原文 */ }
    params[key] = value
  })
  return params
}

function isBadCover(url) {
  const s = String(url || '')
  if (!s) return true
  if (/load\.gif|blank\.gif|placeholder|static\/img\/load/i.test(s)) return true
  return false
}

async function httpGet(url) {
  let lastError = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await $lib.http.get(url, {
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'zh-CN,zh;q=0.9',
          Referer: `${BASE_URL}/`,
          'User-Agent': USER_AGENT,
        },
        timeout: 20000,
        rejectUnauthorized: false,
      })
      if (res.status >= 500) throw new Error(`HTTP ${res.status}`)
      if (res.status >= 400) throw new Error(`HTTP ${res.status}`)
      return String(res.body || '')
    } catch (error) {
      lastError = error
    }
  }
  throw new Error(`${SOURCE_NAME}：GET ${url} 失败（${(lastError && lastError.message) || '网络错误'}）`)
}

// ===== 列表解析 =====

function pickCover(inner) {
  const imgs = String(inner || '').match(/<img\b[^>]*>/gi) || []
  for (let i = 0; i < imgs.length; i += 1) {
    const tag = imgs[i]
    const attrs = ['data-original', 'data-src', 'src']
    for (let j = 0; j < attrs.length; j += 1) {
      const re = new RegExp(`${attrs[j]}\\s*=\\s*["']([^"']+)["']`, 'i')
      const m = tag.match(re)
      if (m && m[1] && !isBadCover(m[1])) return absoluteUrl(m[1])
    }
  }
  return ''
}

function pickNote(inner) {
  const m =
    String(inner || '').match(
      /class\s*=\s*["'][^"']*(?:note|pic-text|module-item-note|status|remarks)[^"']*["'][^>]*>([\s\S]*?)</i
    )
  return m ? cleanText(m[1]) : ''
}

function parseListHtml(html) {
  const items = []
  const index = {}
  const re = /<a\b([^>]*?)href\s*=\s*["']([^"']*\/v\/[A-Za-z0-9_-]+\.html)["']([^>]*)>([\s\S]*?)<\/a>/gi
  let m
  while ((m = re.exec(html))) {
    const attrs = `${m[1]} ${m[3]}`
    const href = absoluteUrl(m[2])
    const idMatch = m[2].match(/\/v\/([A-Za-z0-9_-]+)\.html/i)
    if (!idMatch) continue
    const id = idMatch[1]
    const inner = m[4]
    let title = ''
    const titleAttr = attrs.match(/title\s*=\s*["']([^"']*)["']/i)
    if (titleAttr) title = cleanText(titleAttr[1])
    if (!title) title = cleanText(inner)
    title = title.replace(/^《|》$/g, '').replace(/^更新至[^ ]+\s*/, '').trim()
    if (!title || title.length > 40) continue
    if (/更多|排行|榜单/.test(title)) continue

    let item = index[id]
    if (!item) {
      item = {
        id,
        title,
        url: href,
        metadata: { catalogId: id },
      }
      index[id] = item
      items.push(item)
    }
    if (!item.coverUrl) {
      const cover = pickCover(inner)
      if (cover) item.coverUrl = cover
    }
    const note = pickNote(inner)
    if (note) {
      item.badges = item.badges || {}
      item.badges.topLeft = note.length > 14 ? note.slice(0, 14) : note
      item.metadata.remarks = note
    }
    if (!item.title || item.title.length < 2) item.title = title
  }
  return items
}

function listUrlFor(kind, page) {
  const path = KIND_PATH[kind] || KIND_PATH.movie
  return `${BASE_URL}/list/${path}/${page}.html`
}

function kindFromEntry(entry) {
  const params = parseCategory(entry && entry.category)
  const kind = params.kind || (entry && entry.channel) || 'movie'
  return KIND_PATH[kind] ? kind : 'movie'
}

// ===== 详情解析 =====

function extractDescription(text) {
  const lines = String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const idx = lines.findIndex((line) => /^简\s*介[：:]/.test(line))
  if (idx < 0) return ''
  const out = [lines[idx].replace(/^简\s*介[：:]\s*/, '')]
  for (let i = idx + 1; i < lines.length; i += 1) {
    const line = lines[i]
    if (/^(类型|地区|年份|主演|导演|更新|状态|语言|集数|季数|豆瓣|IMDb|播放|选集|在线播放|下载|猜你喜欢|本页面|免责声明)/.test(line)) break
    if (/^第\s*\d+\s*集/.test(line)) break
    out.push(line)
    if (out.join('').length > 600) break
  }
  return out.join(' ').replace(/\s+/g, ' ').trim()
}

function parseDetailHtml(html, url) {
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
  let title = h1 ? cleanText(h1[1]) : ''
  title = title.replace(/^《|》$/g, '').trim()
  if (!title) {
    const og = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
    if (og) title = cleanText(og[1]).replace(/[-_|].*$/, '').trim()
  }

  let poster = ''
  const ogImg = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
  if (ogImg) poster = absoluteUrl(ogImg[1])
  if (!poster) {
    const img = html.match(/<img\b[^>]*(?:data-original|data-src|src)\s*=\s*["']([^"']+)["']/i)
    if (img && !isBadCover(img[1])) poster = absoluteUrl(img[1])
  }

  const text = htmlToText(html)
  function field(label, stopLabels) {
    const re = new RegExp(`${label}[：:]\\s*([^\\n]+)`, 'i')
    const m = text.match(re)
    if (!m) return ''
    let value = m[1]
    ;(stopLabels || []).forEach((stop) => {
      const idx = value.indexOf(stop)
      if (idx > 0) value = value.slice(0, idx)
    })
    return value.replace(/\s{2,}/g, ' ').trim()
  }

  const genres = field('类型', ['地区', '年份', '主演', '导演'])
  const area = field('地区', ['年份', '类型', '主演', '导演'])
  const year = (field('年份', ['类型', '地区', '主演', '导演']) || '').match(/\d{4}/)
  const actors = field('主演', ['导演', '更新', '简介'])
  const directors = field('导演', ['主演', '更新', '简介'])
  const updated = field('更新', ['简介', '主演', '导演'])

  let description = extractDescription(text)
  if (!description) {
    const meta = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)
    if (meta) description = cleanText(meta[1])
  }

  const lines = []
  const lineIndex = {}
  const epRe = /<a\b([^>]*?)href\s*=\s*["']([^"']*\/p\/([A-Za-z0-9_-]+)\/(\d+)\/(\d+)\.html)["']([^>]*)>([\s\S]*?)<\/a>/gi
  let em
  while ((em = epRe.exec(html))) {
    const sid = em[4]
    const epNo = Number(em[5]) || 0
    const href = absoluteUrl(em[2])
    let epTitle = cleanText(em[6])
    if (!epTitle || /^\d+$/.test(epTitle)) epTitle = `第${epNo}集`
    if (!lineIndex[sid]) {
      lineIndex[sid] = { name: `线路${sid}`, episodes: [] }
      lines.push(lineIndex[sid])
    }
    lineIndex[sid].episodes.push({
      title: epTitle,
      url: href,
      target: { action: 'play', url: href },
      metadata: { episodeNo: epNo, lineId: sid, poster },
    })
  }
  lines.forEach((line) => {
    line.episodes.sort((a, b) => a.metadata.episodeNo - b.metadata.episodeNo)
  })

  return {
    title,
    poster,
    genres: genres ? genres.split(/[,，/、\s]+/).filter(Boolean) : [],
    area,
    year: year ? Number(year[0]) : 0,
    actors: actors ? actors.split(/[,，/、]+/).map((s) => s.trim()).filter(Boolean) : [],
    directors: directors ? directors.split(/[,，/、]+/).map((s) => s.trim()).filter(Boolean) : [],
    updated,
    description,
    lines,
    url,
  }
}

// ===== 播放解析 =====

function findStream(html) {
  const normalized = String(html || '').replace(/\\\//g, '/').replace(/\\u0026/g, '&')
  const candidates = []
  const re = /https?:\/\/[^\s"'<>\\]+?\.(?:m3u8|mp4)(?:\?[^\s"'<>\\]*)?/gi
  let m
  while ((m = re.exec(normalized))) {
    const url = m[0]
    if (/example\.com|load\.gif/i.test(url)) continue
    candidates.push(url)
  }
  return candidates.length ? candidates[0] : ''
}

// ===== 插件导出 =====

module.exports = {
  id: 'bdjmcc',
  name: '北斗影院',

  async fetchList(entry) {
    const page = Number(entry && entry.page) || 1
    const kind = kindFromEntry(entry)
    const url = listUrlFor(kind, page)
    const html = await httpGet(url)
    const items = parseListHtml(html)
    return {
      items,
      pagination: { strategy: 'page', hasMore: items.length >= PAGE_SIZE, page, pageSize: PAGE_SIZE },
    }
  },

  async search(entry) {
    const query = cleanText(entry && entry.query)
    const page = Number(entry && entry.page) || 1
    const empty = { items: [], pagination: { strategy: 'page', hasMore: false, page, pageSize: PAGE_SIZE } }
    if (!query || page > 1) return empty

    const encoded = encodeURIComponent(query)
    const guesses = [
      `${BASE_URL}/index.php/vod/search.html?wd=${encoded}`,
      `${BASE_URL}/search/${encoded}.html`,
      `${BASE_URL}/search/${encoded}----------1---.html`,
    ]
    for (let i = 0; i < guesses.length; i += 1) {
      try {
        const html = await httpGet(guesses[i])
        const items = parseListHtml(html)
        if (items.length) return { items, pagination: { strategy: 'page', hasMore: false, page, pageSize: PAGE_SIZE } }
      } catch (e) { /* 换下一个搜索入口 */ }
    }

    // 站点搜索入口不可用时，退化为各分类首页按标题过滤
    const kinds = ['series', 'movie', 'anime', 'variety']
    const seen = {}
    const items = []
    for (let i = 0; i < kinds.length; i += 1) {
      try {
        const html = await httpGet(listUrlFor(kinds[i], 1))
        parseListHtml(html).forEach((item) => {
          if (seen[item.id]) return
          if (item.title.indexOf(query) < 0) return
          seen[item.id] = true
          items.push(item)
        })
      } catch (e) { /* 忽略单个分类失败 */ }
    }
    return { items, pagination: { strategy: 'page', hasMore: false, page, pageSize: PAGE_SIZE } }
  },

  async getExplore(entry) {
    void entry
    const kinds = ['series', 'movie', 'anime', 'variety']
    const sections = []
    for (let i = 0; i < kinds.length; i += 1) {
      try {
        const html = await httpGet(listUrlFor(kinds[i], 1))
        const items = parseListHtml(html).slice(0, 12)
        if (items.length) {
          sections.push({
            groupName: KIND_LABEL[kinds[i]] || '推荐',
            style: i === 0 ? 'hero' : 'rail',
            items,
          })
        }
      } catch (e) { /* 忽略单个分类失败 */ }
    }
    return sections
  },

  async getListings() {
    return [
      { name: '推荐', kind: 'explore', url: 'home', origin: `${BASE_URL}/` },
      { name: '连续剧', channel: 'browse', category: 'kind=series' },
      { name: '电影', channel: 'browse', category: 'kind=movie' },
      { name: '动漫', channel: 'browse', category: 'kind=anime' },
      { name: '综艺', channel: 'browse', category: 'kind=variety' },
    ]
  },

  async fetchDetail(entry) {
    const url = String((entry && entry.url) || '')
    if (!url) throw new Error(`${SOURCE_NAME}：缺少详情页地址`)
    const html = await httpGet(url)
    const data = parseDetailHtml(html, url)

    const blocks = []
    if (data.description) blocks.push({ type: 'text', title: '简介', content: data.description })

    const groups = []
    if (data.genres.length) {
      groups.push({
        name: '类型',
        content: data.genres.slice(0, 6).map((genre) => ({
          name: genre,
          url: `${BASE_URL}/`,
          target: { action: 'list', url: `${BASE_URL}/`, category: 'kind=movie' },
        })),
      })
    }
    if (data.area) groups.push({ name: '地区', content: [{ name: data.area, url: `${BASE_URL}/` }] })
    if (data.year) groups.push({ name: '年份', content: [{ name: String(data.year), url: `${BASE_URL}/` }] })
    if (data.actors.length) {
      groups.push({
        name: '主演',
        content: data.actors.slice(0, 12).map((name) => ({
          name,
          url: `${BASE_URL}/`,
          target: { action: 'search', query: name },
        })),
      })
    }
    if (data.directors.length) {
      groups.push({
        name: '导演',
        content: data.directors.slice(0, 6).map((name) => ({
          name,
          url: `${BASE_URL}/`,
          target: { action: 'search', query: name },
        })),
      })
    }
    if (groups.length) {
      blocks.push({ type: 'divider' })
      blocks.push({ type: 'tagGroups', title: '影片信息', groups })
    }

    if (data.lines.length) {
      blocks.push({ type: 'divider' })
      blocks.push({ type: 'episodes', lines: data.lines, poster: data.poster })
      const first = data.lines[0].episodes[0]
      if (first) {
        blocks.push({
          type: 'link',
          content: '播放页（含正版平台入口）',
          url: first.url,
        })
      }
    } else {
      blocks.push({ type: 'text', title: '播放', content: '该页面暂未解析到剧集列表，可打开站点详情页查看。' })
    }

    blocks.push({ type: 'divider' })
    blocks.push({
      type: 'text',
      title: '说明',
      content: '本站播放页多数只提供百度视频、优酷、爱奇艺、腾讯视频的正版入口，站内不一定有直连视频流。',
    })

    return {
      title: data.title || '影片详情',
      sourceName: SOURCE_NAME,
      sourceUrl: url,
      coverUrl: data.poster || undefined,
      blocks,
      metadata: {
        catalogId: (url.match(/\/v\/([A-Za-z0-9_-]+)\.html/i) || [])[1] || '',
        genres: data.genres,
        area: data.area,
        year: data.year,
        poster: data.poster,
      },
    }
  },

  async fetchPlayUrl(entry) {
    const url = String((entry && entry.url) || '')
    if (!url) throw new Error(`${SOURCE_NAME}：缺少播放页地址`)
    const html = await httpGet(url)
    const stream = findStream(html)
    if (!stream) {
      throw new Error(
        `${SOURCE_NAME}：该集在站内没有直连视频流，页面只提供正版平台入口，请点「播放页（含正版平台入口）」用浏览器打开`
      )
    }
    return {
      url: stream,
      platform: SOURCE_NAME,
      referer: `${BASE_URL}/`,
    }
  },
}
