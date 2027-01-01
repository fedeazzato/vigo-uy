// The one source of the browser-tab title of every page (specs/site-ux-audit.md SF-4, WCAG 2.4.2).
// A new route in App.tsx needs one line here; routeTitles.test.ts fails when the two lists differ.
// Titles are plain Spanish, page first and the site last, with no emoji: «Carga · WikiVigo».
import { matchPath } from 'react-router'

export const SITE_NAME = 'WikiVigo'

// `path` is the route's full path exactly as App.tsx declares it (react-router syntax, `:id` for a parameter).
export const ROUTE_TITLES: readonly { path: string; title: string }[] = [
  { path: '/', title: 'Inicio' },
  { path: '/aprender', title: 'Aprender' },
  { path: '/aprender/glosario', title: 'Glosario' },
  { path: '/aprender/auto-usado', title: 'Compré un Vigo usado' },
  { path: '/mi-vigo', title: 'Mi Vigo' },
  { path: '/mi-vigo/registros', title: 'Mis registros' },
  { path: '/mi-vigo/controles', title: 'Controles' },
  { path: '/mi-vigo/datos', title: 'Datos' },
  { path: '/mi-vigo/pantalla', title: 'Pantalla y mejoras' },
  { path: '/mi-vigo/familia', title: 'Familia' },
  { path: '/mi-vigo/familia/invitar', title: 'Invitar a tu familia' },
  { path: '/mi-vigo/familia/unirse', title: 'Sumarte a una familia' },
  { path: '/mi-vigo/cuenta', title: 'Cuenta' },
  { path: '/mi-vigo/vehiculo', title: 'Tu Vigo' },
  { path: '/mi-vigo/vincular', title: 'Conectar la pantalla' },
  { path: '/mi-vigo/vender', title: 'Vender o entregar el auto' },
  { path: '/mi-vigo/vender/antes', title: 'Antes de liberar el auto' },
  { path: '/mi-vigo/vender/listo', title: 'El auto quedó libre' },
  { path: '/mi-vigo/desconexion', title: 'Tu auto se desconectó' },
  { path: '/mi-vigo/desconexion/no-fui-yo', title: 'No reconocés la desconexión' },
  { path: '/mi-vigo/licencia', title: 'La licencia de tu auto' },
  { path: '/mi-vigo/pin', title: 'PIN del auto' },
  { path: '/mi-vigo/empezar', title: 'Empezar con tu Vigo' },
  { path: '/mi-vigo/boveda', title: 'Bóveda' },
  { path: '/mi-vigo/boveda/auto', title: 'Confirmar desde el auto' },
  { path: '/mi-vigo/boveda/agregar', title: 'Agregar una clave a la Bóveda' },
  { path: '/mi-vigo/boveda/agregar/auto', title: 'Recibir la clave desde el auto' },
  { path: '/mi-vigo/boveda/agregar/palabras', title: 'Escribir las 24 palabras' },
  { path: '/mi-vigo/configuracion', title: 'Configuración del auto' },
  { path: '/mi-vigo/preparar', title: 'Preparar mi Vigo' },
  { path: '/mi-vigo/activar-instalador', title: 'Activar el instalador' },
  { path: '/mi-vigo/preparar/archivos-google', title: 'Archivos de Google para el instalador' },
  { path: '/mi-vigo/preparar/que-agrega', title: 'Qué agrega el instalador' },
  { path: '/mi-vigo/borradores', title: 'Borradores del auto' },
  { path: '/mi-vigo/borradores/:id', title: 'Publicar un viaje' },
  { path: '/mi-vigo/diagnosticos', title: 'Diagnósticos del auto' },
  { path: '/mi-vigo/instalador', title: 'Informes del instalador' },
  { path: '/ficha-tecnica', title: 'Ficha técnica' },
  { path: '/carga', title: 'Carga' },
  { path: '/rutas', title: 'Rutas' },
  { path: '/rutas/planificar', title: 'Planificá tu viaje' },
  { path: '/costos', title: 'Costos' },
  { path: '/costos/nuevo', title: 'Nuevo costo de service' },
  { path: '/costos/:id/editar', title: 'Editar costo de service' },
  { path: '/costos/seguro/nuevo', title: 'Nuevo seguro' },
  { path: '/costos/seguro/:id/editar', title: 'Editar seguro' },
  { path: '/cuidar/mantenimiento', title: 'Mantenimiento · Cuidar tu Vigo' },
  { path: '/cuidar/repuestos', title: 'Repuestos · Cuidar tu Vigo' },
  { path: '/cuidar/accesorios', title: 'Accesorios · Cuidar tu Vigo' },
  { path: '/repuestos/nuevo', title: 'Nueva compra' },
  { path: '/repuestos/:id/editar', title: 'Editar compra' },
  { path: '/viajes/nuevo', title: 'Nuevo viaje' },
  { path: '/viajes/:id/editar', title: 'Editar viaje' },
  { path: '/tecnologia', title: 'Tecnología' },
  { path: '/faq', title: 'Preguntas frecuentes' },
  { path: '/novedades', title: 'Novedades' },
  { path: '/licencias', title: 'Licencias y código fuente' },
  { path: '/comunidad', title: 'Comunidad' },
  { path: '/notificaciones', title: 'Notificaciones' },
  { path: '/login', title: 'Iniciar sesión' },
  { path: '/enviar', title: 'Enviar al auto' },
  { path: '/moderacion', title: 'Moderación' },
]

// Any address that is not a route (the 404 page).
export const NOT_FOUND_TITLE = 'Página no encontrada'

/** The page part of the title for an address. A redirect source such as `/guia` is not listed: it never stays on screen. */
export function pageTitleForPath(pathname: string): string {
  const hit = ROUTE_TITLES.find(({ path }) => matchPath({ path, end: true }, pathname))
  return hit ? hit.title : NOT_FOUND_TITLE
}

/** The whole `document.title`: «Carga · WikiVigo». */
export function documentTitleForPath(pathname: string): string {
  return `${pageTitleForPath(pathname)} · ${SITE_NAME}`
}
