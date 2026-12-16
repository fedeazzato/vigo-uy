// Mock-ups of specs/ux-account-car-lifecycle.md (#207). MOCK-UPS, not the real pages: static HTML that reuses the site's tokens
// (src/index.css values), its line glyphs (src/components/iconGlyphs.tsx) and its brand mark (public/favicon.svg), rendered to
// PNG with headless Edge. Every name, code and date is an obvious placeholder.
//
//   node specs/audit-images/ux-lifecycle/src/build.mjs            writes the .png one folder up (the .html go to the temp folder)
//   node ... --html-only                                           only the .html, next to this file, to open in a browser
//   EDGE="C:/path/to/msedge.exe" node ...                          another Chromium (default: Edge's usual path on Windows)
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '../../../..')
const outDir = resolve(here, '..')
const EDGE = process.env.EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

// ── Glyphs: the site's own drawings, read from the source ──
const glyphSrc = readFileSync(join(repo, 'src/components/iconGlyphs.tsx'), 'utf8').replace(/\r\n/g, '\n')
const GLYPHS = {}
for (const m of glyphSrc.matchAll(/^ {2}(\w+): \(\n([\s\S]*?)\n {2}\),/gm)) {
  GLYPHS[m[1]] = m[2].replace(/<\/?>/g, '').trim()
}
for (const m of glyphSrc.matchAll(/^ {2}(\w+): (<[^\n]*\/>),$/gm)) GLYPHS[m[1]] = m[2] // one-element glyphs (chevron, back...)
const icon = (name, size = 20, cls = '') => {
  if (!GLYPHS[name]) throw new Error(`no glyph ${name}`)
  return `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPHS[name]}</svg>`
}
const brand = `file:///${join(repo, 'public/favicon.svg').replace(/\\/g, '/')}`
// Roboto from the site's own dependency: this checkout's node_modules, else the main clone's (a worktree under .claude/worktrees/).
const fontCandidates = [process.env.ROBOTO_DIR, join(repo, 'node_modules/@fontsource/roboto/files'),
  resolve(repo, '../../../node_modules/@fontsource/roboto/files')].filter(Boolean)
const fontDir = `file:///${(fontCandidates.find((d) => existsSync(d)) ?? fontCandidates[0]).replace(/\\/g, '/')}`

// ── Tokens: src/index.css (night = dark, day = light) ──
const CSS = `
@font-face{font-family:Roboto;font-weight:400;src:url(${fontDir}/roboto-latin-400-normal.woff2)}
@font-face{font-family:Roboto;font-weight:500;src:url(${fontDir}/roboto-latin-500-normal.woff2)}
@font-face{font-family:Roboto;font-weight:700;src:url(${fontDir}/roboto-latin-700-normal.woff2)}
*{box-sizing:border-box;margin:0;padding:0}
.night{--surface-secondary:#000;--surface:#1a1a1a;--fill-secondary:#242424;--fill-selected:#3d3d3d;--text-title:#fff;--text-primary:#dbdbdb;
 --text-secondary:#8c8c8c;--accent:#e0a876;--accent-text:#e0a876;--btn-primary-bg:#3d3d3d;--btn-primary-text:#fff;--btn-secondary-bg:#242424;
 --btn-secondary-text:#dbdbdb;--border:#3d3d3d;--border-strong:#575757;--field-border:#808080;--card-border:transparent;--warning:#ffa800;
 --warning-text:#ffa800;--danger:#ff3e3e;--danger-text:#ff4d4d;--success:#7fb58a;--success-text:#7fb58a;--switch-off:#393939;--selected-bg:rgba(255,255,255,.1)}
.day{--surface-secondary:#f7f7f7;--surface:#fff;--fill-secondary:#f1efec;--fill-selected:#c39f84;--text-title:#47382f;--text-primary:#614d40;
 --text-secondary:#7d685e;--accent:#af7d5f;--accent-text:#906348;--btn-primary-bg:#c39f84;--btn-primary-text:#47382f;--btn-secondary-bg:#dad1ca;
 --btn-secondary-text:#614d40;--border:#ece8e3;--border-strong:#cfc3b9;--field-border:#8f7d72;--card-border:#ece8e3;--warning:#c2790b;
 --warning-text:#995f08;--danger:#ca6d36;--danger-text:#a4582b;--success:#589865;--success-text:#45774f;--switch-off:#e0d3ca;--selected-bg:rgba(245,228,203,.6)}
body{font-family:Roboto,system-ui,sans-serif;background:#555;padding:0;color:#222}
.sheet{display:flex;flex-direction:column;gap:14px;padding:18px;background:#6b6b6b}
.banner{font:700 15px Roboto;color:#fff;background:#b3261e;padding:8px 12px;border-radius:4px;letter-spacing:.3px}
.banner small{font-weight:400;opacity:.9;margin-left:8px}
.frames{display:flex;gap:18px;align-items:flex-start}
.cap{font:500 13px Roboto;color:#fff;margin-bottom:6px;max-width:390px}
.cap b{background:#b3261e;padding:1px 6px;border-radius:3px;margin-right:6px;font-weight:700}
.phone{width:390px;height:var(--h,844px);overflow:hidden;position:relative;background:var(--surface-secondary);color:var(--text-primary);border-radius:4px}
.ph-head{height:56px;display:flex;align-items:center;gap:10px;padding:0 12px 0 16px;border-bottom:1px solid var(--border);background:var(--surface-secondary)}
.ph-head img{width:28px;height:28px;border-radius:4px}
.ph-head .bn{font:500 15px Roboto;color:var(--text-title);flex:1}
.hbtn{width:40px;height:40px;display:inline-flex;align-items:center;justify-content:center;border-radius:4px;background:var(--fill-secondary);color:var(--text-primary);position:relative}
.hbtn.dot::after{content:'';position:absolute;top:8px;right:9px;width:7px;height:7px;border-radius:50%;background:var(--accent)}
.ph-body{padding:14px 16px 90px;height:calc(var(--h,844px) - 56px);overflow:hidden}
.nav{position:absolute;left:0;right:0;bottom:0;height:64px;display:flex;background:var(--surface);border-top:1px solid var(--border)}
.nav a{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:11px;color:var(--text-secondary);text-decoration:none}
.nav a.on{color:var(--accent-text)}
.nav a .plus{background:var(--fill-selected);border-radius:4px;padding:2px 6px;color:var(--text-title)}
.back{display:inline-flex;align-items:center;gap:2px;font:500 14px Roboto;color:var(--accent-text);min-height:32px}
h1{font:500 22px Roboto;color:var(--text-title);display:flex;align-items:center;gap:10px;margin:4px 0 6px}
.lead{font-size:14px;color:var(--text-secondary);line-height:1.45;margin-bottom:12px}
.card{background:var(--surface);border:1px solid var(--card-border);border-radius:4px;padding:16px 18px;margin-bottom:12px}
.ct{display:flex;align-items:center;gap:8px;font:500 15px Roboto;color:var(--text-title);margin-bottom:10px}
.ct .ic{color:var(--accent-text)}
p{font-size:14px;line-height:1.45}
.muted{color:var(--text-secondary)}
.small{font-size:12.5px;line-height:1.4;color:var(--text-secondary)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 18px;border-radius:4px;font:500 14px Roboto;border:none;white-space:nowrap}
.btn.pri{background:var(--btn-primary-bg);color:var(--btn-primary-text)}
.btn.sec{background:var(--btn-secondary-bg);color:var(--btn-secondary-text)}
.btn.dan{background:var(--fill-secondary);color:var(--danger-text)}
.btn.full{width:100%}
.btns{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}
.tb{font:500 14px Roboto;color:var(--accent-text);min-height:44px;display:inline-flex;align-items:center}
.alert{display:flex;gap:10px;background:var(--surface);border:1px solid var(--card-border);border-left:3px solid var(--accent);border-radius:4px;padding:12px 14px;margin-bottom:12px;font-size:14px;line-height:1.45}
.alert .ic{flex-shrink:0;color:var(--accent-text);margin-top:1px}
.alert.warning{border-left-color:var(--warning)} .alert.warning .ic{color:var(--warning-text)}
.alert.danger{border-left-color:var(--danger)} .alert.danger .ic{color:var(--danger-text)}
.alert.success{border-left-color:var(--success)} .alert.success .ic{color:var(--success-text)}
.steps{list-style:none;display:flex;flex-direction:column}
.step{display:flex;gap:12px;padding:11px 0;border-top:1px solid var(--border);align-items:flex-start}
.step:first-child{border-top:none}
.mark{width:26px;height:26px;border-radius:50%;flex-shrink:0;display:flex;align-items:center;justify-content:center;font:500 13px Roboto;border:2px solid var(--border-strong);color:var(--text-secondary)}
.mark.done{background:var(--fill-selected);border-color:var(--fill-selected);color:var(--text-title)}
.mark.now{border-color:var(--accent);color:var(--accent-text)}
.st{font:500 14.5px Roboto;color:var(--text-title)}
.sd{font-size:13px;color:var(--text-secondary);margin-top:2px;line-height:1.4}
.go{margin-left:auto;color:var(--text-secondary);align-self:center}
.bar{height:6px;border-radius:3px;background:var(--fill-secondary);overflow:hidden;margin:2px 0 10px}
.bar i{display:block;height:100%;background:var(--accent)}
.row{display:flex;align-items:center;gap:12px;min-height:52px;padding:8px 0;border-top:1px solid var(--border)}
.row:first-of-type{border-top:none}
.row .ic{color:var(--accent-text);flex-shrink:0}
.rt{font:500 14px Roboto;color:var(--text-title)}
.rs{font-size:12.5px;color:var(--text-secondary);margin-top:2px;line-height:1.35}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;vertical-align:1px}
.d-ok{background:var(--success)} .d-warn{background:var(--warning)} .d-off{background:var(--text-secondary)} .d-acc{background:var(--accent)}
.chip{display:inline-flex;align-items:center;gap:5px;font:500 11.5px Roboto;padding:1px 7px;border-radius:4px;background:var(--fill-secondary);color:var(--text-secondary);border:1px solid transparent}
.chip.acc{background:transparent;border-color:var(--accent);color:var(--accent-text)}
.pill{display:flex;background:var(--fill-secondary);border-radius:4px;padding:3px;gap:3px;margin:8px 0}
.pill span{flex:1;text-align:center;font:500 13.5px Roboto;padding:9px 4px;border-radius:3px;color:var(--text-secondary)}
.pill span.on{background:var(--fill-selected);color:var(--text-title)}
.field{display:flex;flex-direction:column;gap:6px;margin:8px 0}
.label{font:500 13px Roboto;color:var(--text-primary)}
.input{min-height:44px;border:1px solid var(--field-border);border-radius:4px;background:var(--fill-secondary);color:var(--text-title);font:500 18px ui-monospace,Consolas,monospace;letter-spacing:3px;display:flex;align-items:center;padding:0 12px}
.input.err{border-color:var(--danger)}
.check{display:flex;gap:10px;align-items:flex-start;font-size:13.5px;line-height:1.4;padding:6px 0}
.box{width:20px;height:20px;border:2px solid var(--field-border);border-radius:3px;flex-shrink:0;display:flex;align-items:center;justify-content:center}
.box.on{background:var(--accent);border-color:var(--accent);color:var(--surface)}
.qr{width:150px;height:150px;margin:6px auto;border:8px solid #fff;background:
 repeating-linear-gradient(90deg,#111 0 10px,#fff 10px 17px,#111 17px 22px,#fff 22px 30px),#fff;position:relative}
.qr::after{content:'QR de ejemplo';position:absolute;inset:auto 0 -2px 0;text-align:center;font:700 10px Roboto;background:#fff;color:#b3261e}
.tabs{display:flex;gap:4px;margin:4px 0 12px;border-bottom:1px solid var(--border)}
.tabs span{padding:10px 12px;font:500 14px Roboto;color:var(--text-secondary)}
.tabs span.on{color:var(--text-title);box-shadow:inset 0 -3px var(--accent)}
.map{height:110px;border-radius:4px;background:
 linear-gradient(135deg,transparent 46%,var(--border-strong) 46% 49%,transparent 49%),
 linear-gradient(45deg,transparent 60%,var(--border) 60% 62%,transparent 62%),var(--fill-secondary);position:relative;margin:8px 0}
.map::after{content:'';position:absolute;left:48%;top:40%;width:14px;height:14px;border-radius:50%;background:var(--accent);border:3px solid var(--surface)}
.kv{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;font-size:13px;margin:6px 0}
.kv dt{color:var(--text-secondary)} .kv dd{color:var(--text-primary)}
table.who{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:4px}
table.who th,table.who td{padding:7px 4px;border-top:1px solid var(--border);text-align:left;color:var(--text-primary)}
table.who th{color:var(--text-secondary);font-weight:500}
table.who td.c{text-align:center}
.yes{color:var(--accent-text)} .no{color:var(--text-secondary)}
.sep{height:1px;background:var(--border);margin:12px 0}
/* laptop */
.laptop{width:1280px;height:var(--h,800px);overflow:hidden;display:flex;background:var(--surface-secondary);color:var(--text-primary);border-radius:4px}
.side{width:240px;flex-shrink:0;background:var(--surface);border-right:1px solid var(--border);padding:16px 0}
.side .brandrow{display:flex;gap:10px;align-items:center;padding:0 18px 16px}
.side .brandrow img{width:32px;height:32px;border-radius:4px}
.side .bn{font:500 16px Roboto;color:var(--text-title)} .side .bs{font-size:12px;color:var(--text-secondary)}
.side a{display:flex;align-items:center;gap:12px;height:44px;padding:0 18px;font:500 14.5px Roboto;color:var(--text-primary);text-decoration:none}
.side a .ic{color:var(--text-secondary)}
.side a.on{background:var(--selected-bg);box-shadow:inset 3px 0 var(--accent);color:var(--text-title)}
.side a.on .ic{color:var(--accent-text)}
.main{flex:1;padding:22px 36px;overflow:hidden}
.areas{display:flex;gap:6px;margin:6px 0 14px;flex-wrap:wrap}
.areas span{display:inline-flex;align-items:center;gap:6px;padding:0 12px;height:36px;border-radius:4px;background:var(--fill-secondary);font:500 13.5px Roboto;color:var(--text-primary)}
.areas span.on{background:var(--fill-selected);color:var(--text-title)}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}
.cols3{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:6px 0}
.stat{background:var(--fill-secondary);border-radius:4px;padding:10px 12px}
.stat b{display:block;font:500 22px Roboto;color:var(--text-title)} .stat span{font-size:12.5px;color:var(--text-secondary)}
table.rel{width:100%;border-collapse:collapse;font-size:13px}
table.rel td,table.rel th{padding:9px 8px;border-top:1px solid var(--border);text-align:left}
table.rel th{color:var(--text-secondary);font-weight:500}
`

const NAV = [
  ['home', 'Inicio'],
  ['guide', 'Aprender'],
  ['plus', 'Registrar'],
  ['community', 'Comunidad'],
  ['car', 'Mi Vigo'],
]
const phone = ({ body, h = 844, nav = 'Mi Vigo', bell = false }) => `
<div class="phone" style="--h:${h}px">
  <div class="ph-head"><img src="${brand}" alt=""><span class="bn">Wiki Vigo Uruguay</span>
    <span class="hbtn">${icon('search', 20)}</span><span class="hbtn ${bell ? 'dot' : ''}">${icon('bell', 20)}</span>
    <span class="hbtn">${icon('sun', 20)}</span></div>
  <div class="ph-body">${body}</div>
  <nav class="nav">${NAV.map(([i, t]) =>
    `<a class="${t === nav ? 'on' : ''}">${i === 'plus' ? `<span class="plus">${icon(i, 18)}</span>` : icon(i, 22)}${t}</a>`).join('')}</nav>
</div>`

const SIDE = [
  ['home', 'Inicio'], ['guide', 'Aprender'], ['spec', 'Ficha técnica'], ['charge', 'Carga'], ['route', 'Rutas'],
  ['costs', 'Costos'], ['maintenance', 'Cuidar el auto'], ['community', 'Comunidad'], ['car', 'Mi Vigo'], ['shield', 'Moderación'],
]
const laptop = ({ body, h = 800, on = 'Mi Vigo' }) => `
<div class="laptop" style="--h:${h}px">
  <aside class="side"><div class="brandrow"><img src="${brand}" alt=""><div><div class="bn">Wiki Vigo</div><div class="bs">Uruguay</div></div></div>
  ${SIDE.map(([i, t]) => `<a class="${t === on ? 'on' : ''}">${icon(i, 20)}${t}</a>`).join('')}</aside>
  <main class="main">${body}</main>
</div>`

const frame = (caption, inner) => `<div><div class="cap"><b>Mock-up</b>${caption}</div>${inner}</div>`
const sheet = (title, frames, theme = 'night') => `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${title}</title>
<style>${CSS}</style></head><body><div class="sheet ${theme}"><div class="banner">MOCK-UP · no es una página real del sitio<small>${title} · issue #207 · nombres, códigos y fechas de ejemplo</small></div>
<div class="frames">${frames.join('')}</div></div></body></html>`

const back = (t) => `<span class="back">${icon('back', 18)}${t}</span>`
const card = (title, ic, body) => `<section class="card">${title ? `<div class="ct">${ic ? icon(ic, 20) : ''}${title}</div>` : ''}${body}</section>`
const alert = (type, ic, html) => `<div class="alert ${type}">${icon(ic, 18)}<div>${html}</div></div>`
const step = (state, n, title, desc, go = false) =>
  `<li class="step"><span class="mark ${state}">${state === 'done' ? icon('check', 15) : n}</span><div><div class="st">${title}</div>${desc ? `<div class="sd">${desc}</div>` : ''}</div>${go ? `<span class="go">${icon('chevron', 18)}</span>` : ''}</li>`
const row = (ic, title, sub, right = '') =>
  `<div class="row">${icon(ic, 20)}<div style="flex:1"><div class="rt">${title}</div>${sub ? `<div class="rs">${sub}</div>` : ''}</div>${right}</div>`
const chev = `<span class="go">${icon('chevron', 18)}</span>`
const check = (on, html) => `<div class="check"><span class="box ${on ? 'on' : ''}">${on ? icon('check', 14) : ''}</span><span>${html}</span></div>`

// ── 01 Setup checklist ──
const empezar = (items, extra = '') => card('Empezar con tu Vigo', 'flag', `
  <div class="small" style="margin-bottom:6px">${items.done} de 5 pasos</div><div class="bar"><i style="width:${items.done * 20}%"></i></div>
  <ul class="steps">${items.html}</ul>${extra}`)
const hubTop = `<h1>Mi Vigo</h1><div class="tabs"><span class="on">Mi auto</span><span>Mis registros</span></div>`
const s01 = sheet('01 · Empezar con tu Vigo (teléfono)', [
  frame('Cuenta nueva: la lista arriba de todo', phone({ body: hubTop + empezar({ done: 2, html:
    step('done', 1, 'Tu cuenta', 'Te llamás «Persona A» en WikiVigo') +
    step('done', 2, 'Activar el instalador', 'Código pedido para 1 auto') +
    step('now', 3, 'Instalar las mejoras en el auto', 'En la computadora, con el cable. Te lleva unos 30 minutos.', true) +
    step('', 4, 'Conectar la pantalla', 'Se conecta sola cuando el auto tenga internet') +
    step('', 5, 'Guardar la clave de privacidad', 'En tu Bóveda, para no perder las grabaciones') }) +
    card('Sumar a tu familia', 'community', `<p class="muted">Opcional. Cada persona con su cuenta ve el auto en su teléfono.</p><div class="btns"><span class="btn sec">Invitar a alguien</span></div>`) }) ),
  frame('Instalado: espera a que la pantalla se conecte sola', phone({ body: hubTop + empezar({ done: 3, html:
    step('done', 1, 'Tu cuenta', '') + step('done', 2, 'Activar el instalador', '') + step('done', 3, 'Instalar las mejoras en el auto', '') +
    step('now', 4, 'Conectar la pantalla', `<span class="dot d-acc"></span>Esperando al auto, hasta el jueves 18 a las 14:30.<br>Prendé el auto con internet (el Wi-Fi de tu casa o el de tu teléfono).`) +
    step('', 5, 'Guardar la clave de privacidad', 'Después de conectar la pantalla') },
    `<div class="btns"><span class="tb">¿No se conecta? Usar el código de la pantalla</span></div>`) }) ),
  frame('Pasaron las 48 h; y error al cargar', phone({ body: hubTop +
    alert('warning', 'warning', '<b>La pantalla no se conectó sola.</b> El permiso que diste al activar el instalador venció el jueves 18. Conectala con el código que muestra el auto.') +
    empezar({ done: 3, html:
      step('done', 1, 'Tu cuenta', '') + step('done', 2, 'Activar el instalador', '') + step('done', 3, 'Instalar las mejoras en el auto', '') +
      step('now', 4, 'Conectar la pantalla', 'En el auto: Mi Vigo › Mi cuenta. Escaneá el código con este teléfono.', true) +
      step('', 5, 'Guardar la clave de privacidad', '') }) +
    alert('danger', 'danger', 'No pudimos cargar tu progreso. Revisá la conexión de este teléfono.<div class="btns" style="margin-top:8px"><span class="btn sec">Reintentar</span></div>') }) ),
])

// ── 02 Screen states ──
const s02 = sheet('02 · La pantalla del auto: estados (teléfono)', [
  frame('Conectada y en línea: quién la conectó y adónde va la clave', phone({ body: back('Mi Vigo') + `<h1>${icon('screen', 22)}Pantalla y mejoras</h1>` +
    card('Pantalla del auto conectada', 'screen', `
      <div class="rt"><span class="dot d-ok"></span>Vigo · en línea</div>
      <dl class="kv"><dt>Conectada</dt><dd>12/12, por Persona A</dd><dt>Última conexión</dt><dd>hace 2 min</dd><dt>Mejoras</dt><dd>versión 2.56</dd></dl>
      <p class="small">La clave de privacidad de este auto se guarda en la Bóveda de Persona A.</p>
      <div class="btns"><span class="btn dan">Desconectar</span></div>`) +
    card('', '', row('exit', 'Vender o entregar el auto', 'Liberalo para quien lo compra', chev)) }) ),
  frame('Sin conexión hace días: preguntar, no suponer', phone({ body: back('Mi Vigo') + `<h1>${icon('screen', 22)}Pantalla y mejoras</h1>` +
    card('Pantalla del auto conectada', 'screen', `
      <div class="rt"><span class="dot d-warn"></span>Vigo · sin conexión desde hace 12 días</div>
      <p class="small" style="margin:6px 0 10px">Última conexión: 03/12. Si el auto estuvo guardado o sin internet, no tenés que hacer nada.</p>
      <div class="sep"></div><div class="rt" style="margin-bottom:4px">¿Pasó algo con el auto?</div>
      ${row('refresh', 'Reinstalé las mejoras', 'Conectá la pantalla nueva: reemplaza a esta', chev)}
      ${row('screen', 'Cambiaron la pantalla en el service', 'Conectá la nueva y desconectá esta', chev)}
      ${row('exit', 'Vendí el auto', 'Liberalo para quien lo compra', chev)}`) }) ),
  frame('Con el código: vencido, y el tope de 3 pantallas', phone({ body: back('Mi Vigo') + `<h1>${icon('link', 22)}Conectar la pantalla</h1>` +
    card('Código del auto', '', `<div class="field"><span class="label">Código</span><div class="input err">XXX·XXX</div>
      <span class="small" style="color:var(--danger-text)">Ese código venció. En el auto, tocá «Conectar la pantalla» para ver uno nuevo: dura 10 minutos.</span></div>
      <div class="btns"><span class="btn pri full">Conectar la pantalla</span></div>`) +
    alert('warning', 'warning', 'Tu Vigo ya tiene 3 pantallas conectadas. Desconectá una antes de conectar otra.<div class="btns" style="margin-top:6px"><span class="tb">Ver pantallas conectadas</span></div>') }) ),
])

// ── 03 Family ──
const s03 = sheet('03 · Familia: roles, invitar con un enlace, sumarse (teléfono)', [
  frame('Integrantes, su permiso y qué ve cada uno', phone({ body: back('Mi Vigo') + `<h1>${icon('community', 22)}Familia</h1>` +
    card('Mi familia', 'community', `
      ${row('user', 'Persona A (vos)', 'Administra la familia', '')}
      ${row('user', 'Persona B', 'Ve y controla el auto', '<span class="tb">Cambiar</span>')}
      ${row('user', 'Persona C', 'Solo ve el auto', '<span class="tb">Cambiar</span>')}
      <div class="btns"><span class="btn pri">Invitar a alguien</span></div>`) +
    card('Qué puede hacer cada uno', 'info', `<table class="who"><tr><th></th><th>Administra</th><th>Controla</th><th>Solo ve</th></tr>
      <tr><td>Estado, avisos y datos</td><td class="c yes">Sí</td><td class="c yes">Sí</td><td class="c yes">Sí</td></tr>
      <tr><td>Dónde está el auto</td><td class="c yes">Sí</td><td class="c yes">Sí</td><td class="c no">No</td></tr>
      <tr><td>Órdenes al auto</td><td class="c yes">Sí</td><td class="c yes">Sí</td><td class="c no">No</td></tr>
      <tr><td>Invitar, conectar la pantalla</td><td class="c yes">Sí</td><td class="c yes">Sí</td><td class="c no">No</td></tr>
      <tr><td>Permisos, quitar a alguien</td><td class="c yes">Sí</td><td class="c no">No</td><td class="c no">No</td></tr></table>`) }) ),
  frame('Invitar: el permiso se elige antes; enlace o QR', phone({ body: back('Familia') + `<h1>${icon('community', 22)}Invitar a tu familia</h1>` +
    card('', '', `<div class="label">¿Qué va a poder hacer?</div><div class="pill"><span>Solo ver</span><span class="on">Ver y controlar</span></div>
      <p class="small">Lo podés cambiar después.</p><div class="qr"></div>
      <p class="small" style="text-align:center">Que lo escanee con su teléfono, o mandale el enlace.</p>
      <div class="btns"><span class="btn pri full">${icon('upload', 18)}Compartir el enlace</span><span class="btn sec full">Copiar el enlace</span></div>
      <p class="small" style="margin-top:10px">Sirve para una persona y vence en 24 horas. Si hacés otro, este deja de servir.</p>`) }) ),
  frame('Quien recibe el enlace: qué cambia al sumarse', phone({ body: `<h1>${icon('community', 22)}Sumarte a una familia</h1>` +
    card('Persona A te invitó a su familia', 'community', `<p>Vas a ver el auto en tu teléfono: el estado, los avisos y los datos. También vas a poder mandarle órdenes y ver dónde está.</p>
      <div class="sep"></div><p class="small">Dejás tu Vigo de ahora (estás solo vos). Los viajes que ya registraste quedan como están; los próximos suman a esta familia.</p>
      <div class="btns"><span class="btn pri">Sumarme</span><span class="btn sec">Ahora no</span></div>`) +
    alert('info', 'info', '¿No tenés cuenta? Al tocar «Sumarme» te pedimos tu e-mail y un código, y volvés acá.') }) ),
])

// ── 04 Vault devices ──
const s04 = sheet('04 · Bóveda: en qué dispositivos se abre, y qué pasa si perdés el teléfono (teléfono)', [
  frame('Una sola llave: avisar a tiempo', phone({ body: back('Mi Vigo') + `<h1>${icon('lock', 22)}Bóveda</h1>` +
    alert('warning', 'warning', '<b>Tu Bóveda se abre con una sola llave.</b> Si perdés este teléfono, nadie puede abrir lo que guardaste, ni nosotros. Agregá otra llave en tu computadora o en otro teléfono.') +
    card('Dónde se abre tu Bóveda', 'key', `
      ${row('key', 'Llave de la Bóveda · teléfono', 'Agregada el 02/12', '<span class="tb">Quitar</span>')}
      <div class="btns"><span class="btn pri full">Agregar otra llave</span></div>`) +
    card('Claves de privacidad', 'privacyKey', `${row('privacyKey', '2 claves guardadas', 'La del auto conectado está guardada', chev)}`) }) ),
  frame('Teléfono nuevo sin llave: qué caminos hay', phone({ body: back('Mi Vigo') + `<h1>${icon('lock', 22)}Bóveda</h1>` +
    card('Abrir la Bóveda en este teléfono', 'key', `<p class="muted">Este teléfono todavía no tiene una llave de tu Bóveda.</p>
      ${row('phone', 'Con la llave de otro dispositivo', 'Tu teléfono anterior o tu computadora: el navegador te muestra un código para escanear', chev)}
      ${row('key', 'Ya tengo la llave en este teléfono', 'Si tu cuenta de Google o Apple la copió sola', chev)}
      ${row('warning', 'Perdí todas mis llaves', 'Qué se puede recuperar y qué no', chev)}`) +
    card('Si perdiste todas las llaves', 'info', `<p class="small">Lo guardado en la Bóveda no se puede abrir sin una llave. Para no perder las grabaciones:</p>
      <ul class="small" style="margin:6px 0 0 18px;line-height:1.6"><li>tu auto todavía tiene su clave: pedile que la envíe de nuevo;</li><li>o escribí las 24 palabras si las anotaste en papel.</li></ul>
      <div class="btns"><span class="btn sec">Empezar una Bóveda nueva</span></div>`) }) ),
])

// ── 05 Selling: the seller ──
const s05 = sheet('05 · Vender o entregar el auto: quien vende (teléfono)', [
  frame('Empezar: con quien compra, o ya sin el auto', phone({ body: back('Pantalla y mejoras') + `<h1>${icon('exit', 22)}Vender o entregar el auto</h1>` +
    `<p class="lead">Liberá el auto de tu cuenta para que quien lo compra lo conecte a la suya. Tu historial queda con vos.</p>` +
    card('', '', `<div class="label" style="margin-bottom:8px">¿Cómo es la entrega?</div>
      ${row('community', 'Estoy con quien lo compra', 'Lo liberás ahora y le mostrás cómo conectarlo', `<span class="box on" style="border-radius:50%">${icon('check', 12)}</span>`)}
      ${row('clock', 'Ya no tengo el auto', 'Lo liberás desde acá; quien lo tiene lo conecta cuando quiera', '<span class="box" style="border-radius:50%"></span>')}
      <div class="btns"><span class="btn pri full">Seguir</span></div>`) }) ),
  frame('Qué pasa al liberarlo (y qué no)', phone({ h: 900, body: back('Vender o entregar') + `<h1>${icon('exit', 22)}Antes de liberarlo</h1>` +
    card('', '', `
      ${row('screen', 'Pantalla', 'Se desconecta: deja de mandarte datos y de recibir órdenes de tu familia.')}
      ${row('pin', 'Ubicación', 'Dejás de ver dónde está. Los lugares de los últimos 7 días se borran.')}
      ${row('download', 'Instalador', 'El auto deja de contar en tu cuenta a los 30 días: después podés activar otro.')}
      ${row('chart', 'Tu historial', 'Viajes, cargas y datos quedan en tu cuenta.')}
      ${check(false, 'Borrar también los datos que mandó este auto (cargas, viajes, avisos, odómetro)')}
      ${row('privacyKey', 'Tus claves de privacidad', 'Quedan en tu Bóveda: abren las grabaciones que hiciste vos.')}
      ${row('community', 'Tu familia', 'Sigue igual. Les avisamos que el auto ya no está.')}
      <div class="btns"><span class="btn dan full">Liberar el auto</span></div>`) }) ),
  frame('Listo: lo que queda por hacer en el auto', phone({ h: 900, body: `<h1>${icon('check', 22)}El auto quedó libre</h1>` +
    alert('success', 'success', 'Ya no está conectado a tu cuenta. Quien lo compra lo conecta desde la pantalla, con su teléfono.') +
    card('Antes de entregarlo, en el auto', 'car', `
      ${check(true, 'Borrar las grabaciones de la dashcam')}
      ${check(false, 'Quitar tu PIN de desbloqueo (Mi Vigo › Mi cuenta)')}
      ${check(false, 'Cerrar tu cuenta de Google en el auto')}
      ${check(false, 'Olvidar tus teléfonos en Bluetooth')}
      ${check(false, 'Cambiar tus fotos del fondo de pantalla')}
      <p class="small" style="margin-top:6px">Las marcás vos: el sitio no puede ver el auto.</p>`) +
    card('Para quien lo compra', 'user', `<p class="small">Mandale la guía «Compré un Vigo usado»: cómo crear su cuenta y conectar la pantalla.</p>
      <div class="btns"><span class="btn sec full">${icon('upload', 18)}Compartir la guía</span></div>`) }) ),
])

// ── 06 Selling: the buyer and the previous family ──
const s06 = sheet('06 · Auto usado: quien compra, y el aviso a la familia anterior (teléfono)', [
  frame('Quien compra conectó la pantalla', phone({ h: 900, body: back('Mi Vigo') + `<h1>${icon('link', 22)}Conectar la pantalla</h1>` +
    alert('success', 'success', 'Listo, la pantalla quedó conectada a tu Vigo.') +
    card('Este auto ya tuvo dueño', 'car', `<p class="small">Estaba conectado a otra cuenta, que ya no recibe nada de él. Para que quede tuyo del todo, en el auto:</p>
      ${check(false, '¿Pide un PIN que no sabés? Quitalo desde Mi Vigo › Controles y elegí el tuyo en el auto')}
      ${check(false, 'Hacé una clave de privacidad nueva y guardala en tu Bóveda')}
      ${check(false, 'Revisá los teléfonos de Bluetooth y el fondo de pantalla')}
      <div class="btns"><span class="btn pri full">Seguir con «Empezar con tu Vigo»</span></div>`) }) ),
  frame('Familia anterior: la pantalla se desconectó en el auto', phone({ h: 900, bell: true, body: back('Notificaciones') + `<h1>${icon('screen', 22)}Tu auto se desconectó</h1>` +
    card('', '', `<p>La pantalla «Vigo» se desconectó <b>desde el propio auto</b> el lunes 15 a las 10:40.</p>
      <p class="small" style="margin-top:6px">Desde entonces no recibe órdenes de tu familia ni te manda datos. No sabemos quién fue ni a qué cuenta se conectó después.</p>
      <div class="btns"><span class="btn pri full">Lo vendí o lo entregué</span><span class="btn sec full">No fui yo</span></div>`) }) ),
  frame('«No fui yo»: lo que el sitio puede y no puede hacer', phone({ h: 900, body: back('Tu auto se desconectó') + `<h1>${icon('warning', 22)}No reconocés la desconexión</h1>` +
    card('Si te robaron el auto', 'shield', `<p class="small">Hacé la denuncia policial. WikiVigo no puede ubicar, bloquear ni apagar el auto.</p>
      <div class="map"></div><p class="small">Última ubicación que mandó: lunes 15, 10:39 (la ves 7 días, como siempre).</p>`) +
    card('Si fue alguien de tu familia', 'community', `<p class="small">Conectá la pantalla de nuevo con el código que muestra el auto.</p>`) +
    card('', '', `<div class="btns" style="margin-top:0"><span class="btn sec full">Avisarle al equipo de WikiVigo</span></div>`) }) ),
])

// ── 07 Promote a beta (laptop, day) ──
const s07 = sheet('07 · Publicar como estable una beta, sin cambiar los archivos (computadora)', [
  frame('Moderación › Versiones del auto: la beta 19 y su paso a estable (opción C, decidida)', laptop({ on: 'Moderación', h: 820, body:
    `<h1>${icon('shield', 22)}Moderación</h1><div class="tabs"><span>Contenido</span><span>Usuarios</span><span class="on">Versiones del auto</span><span>Instalador</span></div>
    <div class="cols"><div>
    ${card('Versión 19 · Beta', 'package', `<p class="small">Publicada hace 9 días · vence en 81 días</p>
      <dl class="kv" style="margin-top:8px"><dt>Mejoras</dt><dd>Mi Vigo 2.56 · Copiloto 0.44 · Carga 0.41</dd><dt>Límite</dt><dd>Sin límite (autos beta)</dd></dl>
      <div class="cols3"><div class="stat"><b>3 de 4</b><span>autos beta la tienen</span></div><div class="stat"><b>0</b><span>vueltas atrás</span></div><div class="stat"><b>1</b><span>todavía no la tomó (sin Wi-Fi hace 6 días)</span></div></div>
      <div class="btns"><span class="btn pri">Pasar a estable…</span><span class="btn sec">Retirar</span></div>`)}
    ${card('Últimas versiones', 'clock', `<table class="rel"><tr><th>Versión</th><th>Canal</th><th>Autos</th><th>Estado</th></tr>
      <tr><td>19</td><td><span class="chip">Beta</span></td><td>4</td><td>Sin límite</td></tr>
      <tr><td>18</td><td><span class="chip">Beta</span></td><td>4</td><td>Reemplazada</td></tr>
      <tr><td>17</td><td><span class="chip acc">Estable</span></td><td>11</td><td>Sin límite</td></tr></table>`)}
    </div><div>
    ${card('Pasar la versión 19 a estable', 'upload', `
      ${alert('success', 'success', '<b>Son los mismos archivos que la beta 19</b>: 3 de 3 con el mismo tamaño y la misma huella (sha256). Cambian el número de versión (20), el vencimiento y la firma.')}
      <div class="field"><span class="label">Manifiesto firmado (de <code>release.ps1 -Promote r19</code>)</span><div class="input" style="font-size:12px;letter-spacing:0;color:var(--text-secondary)">serial 20 · issued … · file … (pegado)</div></div>
      <div class="label" style="margin-top:6px">¿A cuántos autos primero?</div><div class="pill"><span class="on">10 %</span><span>25 %</span><span>50 %</span><span>Todos</span></div>
      <p class="small">Subís el porcentaje acá cuando veas que anda bien, sin firmar de nuevo.</p>
      ${check(true, 'Revisé las notas: se arman con las de las betas 18 y 19')}
      <div class="btns"><span class="btn pri">Publicar como estable</span><span class="btn sec">Cancelar</span></div>`)}
    </div></div>` }) ),
], 'day')

// ── 08 Account (laptop, day) ──
const areas = (on) => `<div class="areas">${[['sliders', 'Controles'], ['chart', 'Datos'], ['screen', 'Pantalla y mejoras'], ['community', 'Familia'], ['lock', 'Bóveda'], ['user', 'Cuenta']]
  .map(([i, t]) => `<span class="${t === on ? 'on' : ''}">${icon(i, 16)}${t}</span>`).join('')}</div>`
const s08 = sheet('08 · Cuenta: sesiones, tus datos y borrar la cuenta (computadora)', [
  frame('Mi Vigo › Cuenta con los tres casos nuevos', laptop({ h: 820, body:
    `${back('Mi Vigo')}<h1>${icon('user', 22)}Cuenta</h1>${areas('Cuenta')}
    <div class="cols"><div>
    ${card('Tu perfil', 'user', `<dl class="kv"><dt>Nombre</dt><dd>Persona A</dd><dt>E-mail</dt><dd>persona.a@ejemplo.invalid</dd><dt>Ciudad</dt><dd>Ciudad de ejemplo</dd></dl><div class="btns"><span class="btn sec">Editar</span></div>`)}
    ${card('Entrar sin código', 'fingerprint', `<p class="small">2 llaves para entrar: este teléfono y esta computadora.</p>`)}
    ${card('Dónde tenés la sesión abierta', 'phone', `<p class="small">¿Perdiste el teléfono o entraste en una computadora ajena? Cerrá la sesión en todos lados; después entrás de nuevo con tu e-mail.</p>
      <div class="btns"><span class="btn sec">Cerrar sesión en todos los dispositivos</span></div>`)}
    </div><div>
    ${card('Tus datos', 'download', `<p class="small">Un archivo con lo que cargaste vos y lo que mandó tu auto: viajes, cargas, service, repuestos, datos del auto. No incluye tu Bóveda (está cifrada).</p>
      <div class="btns"><span class="btn sec">${icon('download', 18)}Descargar mis datos</span></div>`)}
    ${card('Borrar mi cuenta', 'danger', `<p class="small">Se borran tu perfil, tu Bóveda, lo que mandó tu auto y lo que publicaste (viajes, service, repuestos). Antes de confirmar te mostramos cuántos de cada uno. No se puede deshacer.</p>
      <div class="btns" style="margin-top:4px"><span class="tb">Descargar mis datos primero</span></div>
      ${alert('warning', 'warning', 'Administrás una familia con 2 personas más. Antes de borrar tu cuenta, pasale la administración a alguien.')}
      <div class="btns"><span class="btn sec">Pasar la administración</span><span class="btn dan">Borrar mi cuenta…</span></div>`)}
    </div></div>` }) ),
], 'day')

// ── 09 Selling at laptop width (day) ──
const s09 = sheet('09 · Vender o entregar el auto (computadora)', [
  frame('El paso de revisión en dos columnas', laptop({ h: 760, body:
    `${back('Pantalla y mejoras')}<h1>${icon('exit', 22)}Vender o entregar el auto</h1>
    <p class="lead">Liberá el auto de tu cuenta para que quien lo compra lo conecte a la suya. Tu historial queda con vos.</p>
    <div class="cols"><div>
    ${card('Pasos', 'flag', `<ul class="steps">${step('done', 1, 'Cómo es la entrega', 'Estoy con quien lo compra') + step('now', 2, 'Antes de liberarlo', 'Revisá qué pasa') + step('', 3, 'En el auto', 'Lo que hacés vos antes de entregarlo')}</ul>`)}
    ${card('Para quien lo compra', 'user', `<p class="small">Que cree su cuenta en WikiVigo y, en el auto, abra Mi Vigo › Mi cuenta para conectar la pantalla con su teléfono.</p>`)}
    </div><div>
    ${card('Antes de liberarlo', 'info', `
      ${row('screen', 'Pantalla', 'Se desconecta: deja de mandarte datos y de recibir órdenes de tu familia.')}
      ${row('pin', 'Ubicación', 'Dejás de ver dónde está. Los lugares de los últimos 7 días se borran.')}
      ${row('download', 'Instalador', 'El auto deja de contar en tu cuenta a los 30 días.')}
      ${row('chart', 'Tu historial', 'Viajes, cargas y datos quedan en tu cuenta.')}
      ${check(false, 'Borrar también los datos que mandó este auto')}
      ${row('privacyKey', 'Tus claves de privacidad', 'Quedan en tu Bóveda: abren las grabaciones que hiciste vos.')}
      ${row('community', 'Tu familia', 'Sigue igual. Les avisamos que el auto ya no está.')}
      <div class="btns"><span class="btn dan">Liberar el auto</span><span class="btn sec">Volver</span></div>`)}
    </div></div>` }) ),
], 'day')

const SHEETS = [
  ['01-empezar-390', s01, 1242, 966],
  ['02-pantalla-390', s02, 1242, 966],
  ['03-familia-390', s03, 1242, 966],
  ['04-boveda-390', s04, 834, 966],
  ['05-vender-390', s05, 1242, 1022],
  ['06-comprador-390', s06, 1242, 1022],
  ['07-promover-1280', s07, 1316, 942],
  ['08-cuenta-1280', s08, 1316, 942],
  ['09-vender-1280', s09, 1316, 882],
]

for (const [name, html, w, h] of SHEETS) {
  const file = join(process.argv.includes('--html-only') ? here : tmpdir(), `ux-lifecycle-${name}.html`)
  writeFileSync(file, html)
  if (process.argv.includes('--html-only')) continue
  execFileSync(EDGE, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=${w},${h}`,
    `--screenshot=${join(outDir, `${name}.png`)}`, pathToFileURL(file).href], { stdio: 'ignore' })
  console.log(`${name}.png`)
}
