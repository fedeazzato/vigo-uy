// The in-page checks of one rendered route. `pageScan` runs inside the page (page.evaluate), so it must stay self-contained.
// It measures: horizontal overflow, the `main` landmark, headings (count, skipped levels), interactive elements under 44 px
// and without an accessible name, text contrast over flat fills, text under 12 px, line length, emoji left in the text.
export function pageScan() {
  const vis = (el) => {
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'
  }
  const sig = (el) => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '')
  const txt = (el) => (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 50)
  const out = {}
  out.title = document.title
  out.lang = document.documentElement.lang
  out.hash = location.hash
  out.docW = document.documentElement.scrollWidth
  out.docH = document.documentElement.scrollHeight
  out.innerW = innerWidth
  out.overflowX = document.documentElement.scrollWidth > innerWidth + 1
  if (out.overflowX) {
    out.overflowers = [...document.querySelectorAll('body *')].filter((e) => vis(e) && e.getBoundingClientRect().right > innerWidth + 1).slice(0, 5).map((e) => sig(e) + ' ' + Math.round(e.getBoundingClientRect().right))
  }
  // landmarks + headings
  out.hasMain = !!document.querySelector('main')
  out.h = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(vis).map((h) => [Number(h.tagName[1]), txt(h)])
  const skips = []
  let prev = 0
  for (const [lv] of out.h) { if (prev && lv > prev + 1) skips.push(`h${prev}->h${lv}`); prev = lv }
  out.headingSkips = skips
  out.h1Count = out.h.filter(([l]) => l === 1).length
  // interactive elements
  const ISEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[role=switch],[role=radio],[role=checkbox],[role=menuitem],[tabindex]:not([tabindex="-1"])'
  const els = [...document.querySelectorAll(ISEL)].filter(vis)
  out.interactiveCount = els.length
  const small = {}
  const noName = []
  for (const el of els) {
    const r = el.getBoundingClientRect()
    let w = r.width, h = r.height
    // a native checkbox/radio inside a label: measure the label
    if ((el.type === 'checkbox' || el.type === 'radio') && el.closest('label')) { const lr = el.closest('label').getBoundingClientRect(); w = lr.width; h = lr.height }
    const cs = getComputedStyle(el)
    const inline = cs.display === 'inline' && el.parentElement && (el.parentElement.textContent || '').trim().length > (el.textContent || '').trim().length + 12
    if ((w < 43.5 || h < 43.5) && !(el.tagName === 'INPUT' && el.type === 'file')) {
      const k = sig(el)
      const e = (small[k] ||= { n: 0, w: Math.round(w), h: Math.round(h), inline: !!inline, sample: txt(el) })
      e.n++
      e.minW = Math.min(e.minW ?? 999, Math.round(w)); e.minH = Math.min(e.minH ?? 999, Math.round(h))
    }
    const name = (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.textContent || el.getAttribute('title') || el.labels?.[0]?.textContent || el.getAttribute('placeholder') || '').trim()
    if (!name && !['hidden'].includes(el.type)) noName.push(sig(el))
  }
  out.small = small
  out.noName = [...new Set(noName)].slice(0, 10)
  out.imgsNoAlt = [...document.querySelectorAll('img')].filter((i) => vis(i) && !i.hasAttribute('alt')).length
  // contrast (text over the first opaque ancestor background)
  const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 } }
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const blend = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 })
  const bgOf = (el) => {
    const stack = []
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e)
      if (cs.backgroundImage !== 'none') return null
      const c = parse(cs.backgroundColor)
      if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break }
    }
    let base = { r: 255, g: 255, b: 255, a: 1 }
    for (let i = stack.length - 1; i >= 0; i--) base = blend(stack[i], base)
    return base
  }
  const fails = {}
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  let n
  while ((n = walker.nextNode())) {
    const t = n.textContent.trim()
    if (t.length < 2) continue
    const el = n.parentElement
    if (!el || !vis(el) || el.closest('script,style,svg')) continue
    const cs = getComputedStyle(el)
    const fg0 = parse(cs.color); if (!fg0) continue
    const bg = bgOf(el); if (!bg) continue
    const op = Number(cs.opacity) || 1
    const fg = blend({ ...fg0, a: fg0.a * op }, bg)
    const L1 = lum(fg), L2 = lum(bg)
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)
    const size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700
    const large = size >= 24 || (size >= 18.66 && bold)
    const need = large ? 3 : 4.5
    if (ratio < need) {
      const k = `${sig(el)} ${cs.color} on rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`
      const e = (fails[k] ||= { n: 0, ratio: +ratio.toFixed(2), need, sample: t.slice(0, 40), size })
      e.n++
    }
  }
  out.contrastFails = fails
  // text sizes under 12 px
  const tiny = {}
  const w2 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while ((n = w2.nextNode())) {
    const t = n.textContent.trim(); if (t.length < 2) continue
    const el = n.parentElement; if (!el || !vis(el) || el.closest('script,style,svg')) continue
    const s = parseFloat(getComputedStyle(el).fontSize)
    if (s < 12) { const k = sig(el) + ' ' + s + 'px'; (tiny[k] ||= { n: 0, sample: t.slice(0, 30) }).n++ }
  }
  out.tinyText = tiny
  // layout: main content box and longest line
  const content = document.querySelector('main') || document.body
  const cr = content.getBoundingClientRect()
  out.mainRect = [Math.round(cr.left), Math.round(cr.width)]
  const contentInner = document.querySelector('main > div') || content
  const ir = contentInner.getBoundingClientRect()
  out.contentRect = [Math.round(ir.left), Math.round(ir.width)]
  let maxChars = 0
  for (const p of document.querySelectorAll('main p, main li')) {
    if (!vis(p)) continue
    const cs = getComputedStyle(p); const fs = parseFloat(cs.fontSize)
    const chars = (p.getBoundingClientRect().width) / (fs * 0.5)
    if ((p.textContent || '').length > 90) maxChars = Math.max(maxChars, Math.round(chars))
  }
  out.maxLineChars = maxChars
  // emoji present in rendered text
  const em = []
  const w3 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const re = /\p{Extended_Pictographic}/u
  while ((n = w3.nextNode())) { if (re.test(n.textContent)) em.push(n.textContent.trim().slice(0, 60)) }
  out.emojiTexts = em.slice(0, 20)
  out.emojiCount = em.length
  out.bodyText = (document.querySelector('main')?.innerText || '').slice(0, 300)
  return out
}
