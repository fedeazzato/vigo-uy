// Hover scan of one rendered route (desktop widths): one representative control per class signature, hovered with the mouse,
// recording whether a text underline appears on hover (the finding SF-1 of specs/site-ux-audit.md) and what else changes.
const SEL = 'a[href],button,summary,[role=button],[role=tab],label[class]'

export async function hoverScan(page) {
  const cands = await page.evaluate((SEL) => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' }
    const seen = new Map()
    const els = [...document.querySelectorAll(SEL)].filter(vis)
    els.forEach((el, i) => {
      const cs = getComputedStyle(el)
      const bg = cs.backgroundColor, hasBg = bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent'
      const bw = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderLeftWidth) > 0 && cs.borderTopStyle !== 'none'
      const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingTop)
      const r = el.getBoundingClientRect()
      // «looks like a button»: a fill, or a border with padding, or a tall padded box. Those must not underline on hover.
      const buttonLike = hasBg || (bw && pad > 4) || (pad >= 10 && r.height >= 36)
      const key = el.tagName.toLowerCase() + '.' + (typeof el.className === 'string' ? el.className.trim().split(/\s+/).join('.') : '') + '|' + (cs.textDecorationLine.includes('underline') ? 'U' : '-')
      if (!seen.has(key)) seen.set(key, { i, key, buttonLike, tag: el.tagName.toLowerCase(), text: (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40), restUnderline: cs.textDecorationLine.includes('underline'), cursor: cs.cursor, disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true' })
    })
    return [...seen.values()].sort((a, b) => Number(b.buttonLike) - Number(a.buttonLike)).slice(0, 18)
  }, SEL)
  const state = (el) => { const cs = getComputedStyle(el); return { td: cs.textDecorationLine, bg: cs.backgroundColor, color: cs.color, op: cs.opacity, tr: cs.transform, bc: cs.borderTopColor, sh: cs.boxShadow } }
  const hov = []
  for (const c of cands) {
    try {
      const handle = (await page.evaluateHandle(([i, SEL]) => [...document.querySelectorAll(SEL)].filter((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' })[i], [c.i, SEL])).asElement()
      if (!handle) continue
      await handle.scrollIntoViewIfNeeded({ timeout: 300 }).catch(() => {})
      const before = await handle.evaluate(state)
      await handle.hover({ timeout: 300 }).catch(() => {})
      await page.waitForTimeout(120)
      const after = await handle.evaluate(state)
      await page.mouse.move(0, 0)
      hov.push({ ...c, hoverUnderline: after.td.includes('underline') && !before.td.includes('underline'), changed: JSON.stringify(before) !== JSON.stringify(after), before, after })
    } catch { /* the control moved or vanished: skip it */ }
  }
  return hov
}
