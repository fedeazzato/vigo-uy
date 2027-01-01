import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router'
import ErrorBoundary from './ErrorBoundary'
import OfflineBanner from './OfflineBanner'
import UpdateCard from './UpdateCard'
import SiteSearch from './SiteSearch'
import ContactLink from './ContactLink'
import { Segmented, Skeleton } from './UI'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import { GUIDE_GROUPS, GUIDE_LINKS } from './GuideLinks'
import { PRIMARY_NAV } from '../lib/primaryNav'
import type { NavItem } from '../lib/primaryNav'
import styles from './Layout.module.css'
import { useUserPrefs, COLOR_HEX, COLOR_BORDER, COLOR_DARK_TEXT } from '../context/UserPrefsContext'
import type { EffectiveTheme } from '../context/UserPrefsContext'
import { useAuth } from '../context/AuthContext'
import { useUnreadNotifications } from '../lib/notifications'
import { RegisterSheetContext } from '../context/RegisterSheetContext'
import { useDocumentTitle } from '../lib/useDocumentTitle'
import { useFocusTrap } from '../lib/useFocusTrap'

// The car launcher-tile brand mark (public/favicon.svg, made by scripts/make-brand-icon.cjs).
const BRAND_ICON = `${import.meta.env.BASE_URL}favicon.svg`

const THEME_ICON: Record<EffectiveTheme, IconName> = {
  light: 'sun',
  dark: 'moon',
}

const THEME_LABEL: Record<EffectiveTheme, string> = {
  light: 'Claro',
  dark: 'Oscuro',
}

const THEME_OPTIONS = [
  { value: 'light', label: THEME_LABEL.light },
  { value: 'dark', label: THEME_LABEL.dark },
] as const

const MODERATION_ITEM: NavItem = { to: '/moderacion', label: 'Moderación', icon: 'shield' }

// One bottom-bar tab. The central "Registrar" control is a <button>, not a
// TabLink, because it opens the sheet instead of navigating.
function TabLink({
  to,
  end,
  icon,
  label,
  onClick,
}: {
  to: string
  end?: boolean
  icon: IconName
  label: string
  onClick: () => void
}) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) => `${styles.tabLink} ${isActive ? styles.tabActive : ''}`}
      onClick={onClick}
    >
      <Icon name={icon} size={24} className={styles.tabIcon} />
      <span className={styles.tabLabel}>{label}</span>
    </NavLink>
  )
}

// One option of the Registrar sheet.
function SheetLink({
  to,
  icon,
  title,
  desc,
  onClick,
}: {
  to: string
  icon: IconName
  title: string
  desc: string
  onClick: () => void
}) {
  return (
    <Link to={to} className={styles.sheetLink} onClick={onClick}>
      <Icon name={icon} size={24} className={styles.sheetIcon} />
      <span>
        <span className={styles.sheetTitle}>{title}</span>
        <span className={styles.sheetDesc}>{desc}</span>
      </span>
    </Link>
  )
}

export default function Layout() {
  const { model, color, effectiveTheme, setTheme } = useUserPrefs()
  const { user, profile, status, signOut } = useAuth()
  const unreadNotifications = useUnreadNotifications(status === 'signedIn' ? (user?.id ?? null) : null)
  const bellLabel =
    unreadNotifications > 0 ? `Notificaciones (${unreadNotifications} sin leer)` : 'Notificaciones'
  const [sheetOpen, setSheetOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const mainRef = useRef<HTMLElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  useDocumentTitle()

  // The skip link moves focus to the content. It is a button, not a `#contenido` anchor: the app routes on the URL hash.
  function skipToContent() {
    mainRef.current?.focus()
  }

  function toggleTheme() {
    setTheme(effectiveTheme === 'dark' ? 'light' : 'dark')
  }

  function closeSheet() {
    setSheetOpen(false)
  }

  const registerSheet = useMemo(() => ({ openRegisterSheet: () => setSheetOpen(true) }), [])

  // The sheet is a modal dialog: Tab stays inside it and the focus goes back to the button that opened it (site UX audit SW-13).
  useFocusTrap(sheetOpen, sheetRef)

  // The sheet doubles as a dialog on desktop — close it with Escape.
  useEffect(() => {
    if (!sheetOpen) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setSheetOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sheetOpen])

  // Car left tab rail: full-width rows, the selected one highlighted with an
  // accent line on its right edge (see Layout.module.css).
  function renderNavLink({ to, label, icon, end }: NavItem, extraClass = '') {
    return (
      <NavLink
        key={to}
        to={to}
        end={end}
        className={({ isActive }) => `${styles.navLink} ${extraClass} ${isActive ? styles.active : ''}`}
      >
        <span className={styles.navIconBox}>
          <Icon name={icon} size={22} className={styles.navIcon} />
        </span>
        <span>{label}</span>
      </NavLink>
    )
  }

  return (
    <RegisterSheetContext.Provider value={registerSheet}>
      <div className={styles.shell}>
        {/* First focusable element of every page (WCAG 2.4.1): hidden until the keyboard reaches it. */}
        <button type="button" className={styles.skipLink} onClick={skipToContent}>
          Saltar al contenido
        </button>
        <aside className={styles.sidebar}>
          <div className={styles.brand}>
            <img src={BRAND_ICON} width={32} height={32} alt="" className={styles.brandIcon} />
            <div>
              <div className={styles.brandName}>Wiki Vigo</div>
              <div className={styles.brandSub}>Uruguay</div>
            </div>
          </div>

          <button
            type="button"
            className={styles.searchTrigger}
            onClick={() => setSearchOpen(true)}
            aria-label="Buscar en el sitio"
          >
            <Icon name="search" size={18} />
            <span>Buscar...</span>
          </button>

          {(model || color) && (
            <div className={styles.vigoTag}>
              {color && (
                <span
                  className={styles.vigoTagDot}
                  aria-hidden="true"
                  style={{
                    background: COLOR_HEX[color],
                    border: COLOR_BORDER[color] ? `1.5px solid ${COLOR_BORDER[color]}` : undefined,
                  }}
                />
              )}
              <span>{[model, color].filter(Boolean).join(' ')}</span>
            </div>
          )}

          <nav className={styles.nav}>
            {PRIMARY_NAV.map((item) => renderNavLink(item))}

            {GUIDE_GROUPS.map((g) => (
              <div key={g.id} role="group" aria-label={g.label}>
                <div className={styles.navGroupLabel}>{g.label}</div>
                {GUIDE_LINKS.filter((l) => l.group === g.id).map((item) =>
                  renderNavLink(item, styles.navLinkGuide)
                )}
              </div>
            ))}

            {profile?.is_moderator && renderNavLink(MODERATION_ITEM)}
          </nav>

          <div className={styles.sidebarFooter}>
            {status === 'signedIn' && (
              <NavLink to="/notificaciones" className={styles.footerLink} aria-label={bellLabel}>
                <Icon name="bell" size={16} className={styles.footerGlyph} />
                Notificaciones
                {unreadNotifications > 0 && <span className={styles.bellCount}>{unreadNotifications}</span>}
              </NavLink>
            )}
            {status === 'signedIn' ? (
              <div className={styles.accountRow}>
                <span className={styles.accountEmail} title={user?.email}>
                  {user?.email}
                </span>
                <button className={styles.footerLink} onClick={signOut}>
                  Cerrar sesión
                </button>
              </div>
            ) : (
              status !== 'loading' && (
                <NavLink to="/login" className={styles.footerLink}>
                  Iniciar sesión
                </NavLink>
              )
            )}
            {/* Claro / Oscuro as the car's radio-group pill; picking one is the
                same explicit choice the old toggle made (CLAUDE.md "Theme"). */}
            <Segmented
              label="Tema"
              options={THEME_OPTIONS}
              value={effectiveTheme}
              onChange={setTheme}
              block
              className={styles.themePicker}
            />
            <div className={styles.footerLinks}>
              <a
                href="https://github.com/fedeazzato/vigo-uy"
                target="_blank"
                rel="noopener noreferrer"
                className={styles.footerLink}
              >
                Código en GitHub
              </a>
              <NavLink to="/licencias" className={styles.footerLink}>
                Licencias
              </NavLink>
            </div>
            <ContactLink className={styles.contact} />
            <div className={styles.footerText}>
              Basado en el grupo de WhatsApp
              <br />
              Amantes de la Vigo
            </div>
          </div>
        </aside>

        <div className={styles.mobileHeader}>
          <div className={styles.mobileHeaderTop}>
            <div className={styles.brand}>
              <img src={BRAND_ICON} width={28} height={28} alt="" className={styles.brandIcon} />
              <div className={styles.brandName}>Wiki Vigo Uruguay</div>
            </div>
            <div className={styles.mobileHeaderActions}>
              <button
                type="button"
                className={styles.headerButton}
                onClick={() => setSearchOpen(true)}
                aria-label="Buscar en el sitio"
              >
                <Icon name="search" size={22} />
              </button>
              {status === 'signedIn' && (
                <Link
                  to="/notificaciones"
                  className={styles.headerButton}
                  title="Notificaciones"
                  aria-label={bellLabel}
                >
                  <span className={styles.bellWrap}>
                    <Icon name="bell" size={22} />
                    {unreadNotifications > 0 && <span className={styles.bellDot} aria-hidden="true" />}
                  </span>
                </Link>
              )}
              {/* Moderators reach Moderación in one tap on a phone (the sidebar link is desktop only). */}
              {profile?.is_moderator && (
                <Link
                  to={MODERATION_ITEM.to}
                  className={styles.headerButton}
                  title="Moderación"
                  aria-label="Moderación"
                >
                  <Icon name="shield" size={22} />
                </Link>
              )}
              <button
                className={styles.headerButton}
                onClick={toggleTheme}
                title={`Cambiar a tema ${effectiveTheme === 'dark' ? 'claro' : 'oscuro'}`}
                aria-label={`Tema actual: ${THEME_LABEL[effectiveTheme]}. Cambiar a tema ${effectiveTheme === 'dark' ? 'claro' : 'oscuro'}`}
              >
                <Icon name={THEME_ICON[effectiveTheme]} size={22} />
              </button>
              {/* Always the car icon (a stable anchor for users); the selected
                vehicle color only tints the button background. */}
              <Link
                to="/mi-vigo"
                className={styles.headerButton}
                title="Mi Vigo"
                aria-label="Mi Vigo"
                style={
                  color
                    ? {
                        background: COLOR_HEX[color],
                        borderColor: COLOR_BORDER[color] ?? 'transparent',
                        color: COLOR_DARK_TEXT[color] ? '#1a1a18' : '#ffffff',
                      }
                    : undefined
                }
              >
                <Icon name="car" size={22} />
              </Link>
            </div>
          </div>
        </div>

        <main className={styles.main} ref={mainRef} tabIndex={-1}>
          <div className={styles.content}>
            {/* Inside the content area so the sidebar/header survive a page crash.
                Suspense covers every lazy-loaded page route (App.tsx); a chunk that
                fails to fetch throws during render, which ErrorBoundary already
                catches with its "Recargar la página" UI. */}
            <ErrorBoundary>
              <Suspense fallback={<Skeleton lines={4} />}>
                <Outlet />
              </Suspense>
            </ErrorBoundary>
            {/* The phone has no sidebar: the address goes under every page. */}
            <ContactLink className={`${styles.contact} ${styles.contactPage}`} />
          </div>
        </main>

        {/* Registrar sheet: bottom sheet on mobile, centered dialog on desktop. */}
        {sheetOpen && <div className={styles.sheetBackdrop} onClick={closeSheet} aria-hidden="true" />}
        {sheetOpen && (
          <div ref={sheetRef} className={styles.sheet} role="dialog" aria-modal="true" aria-label="¿Qué querés registrar?">
            <div className={styles.sheetHeader}>
              <button type="button" className={styles.sheetClose} onClick={closeSheet} aria-label="Cerrar">
                <Icon name="close" size={22} />
              </button>
              <span>¿Qué querés registrar?</span>
            </div>
            {status === 'signedIn' ? (
              <>
                <SheetLink
                  to="/viajes/nuevo"
                  icon="route"
                  title="Un viaje"
                  desc="Cuánto recorriste y hacia dónde"
                  onClick={closeSheet}
                />
                <SheetLink
                  to="/costos/nuevo"
                  icon="maintenance"
                  title="Un service"
                  desc="Qué le hiciste y cuánto costó"
                  onClick={closeSheet}
                />
                <SheetLink
                  to="/repuestos/nuevo"
                  icon="parts"
                  title="Un repuesto"
                  desc="Qué compraste y dónde lo conseguiste"
                  onClick={closeSheet}
                />
                <SheetLink
                  to="/costos/seguro/nuevo"
                  icon="shield"
                  title="Un seguro"
                  desc="Aseguradora, cobertura y costo anual"
                  onClick={closeSheet}
                />
              </>
            ) : (
              <SheetLink
                to="/login"
                icon="user"
                title="Iniciá sesión para registrar"
                desc="Solo necesitás tu email, sin contraseña"
                onClick={closeSheet}
              />
            )}
          </div>
        )}
        <nav className={styles.tabBar}>
          <TabLink to="/" end icon="home" label="Inicio" onClick={closeSheet} />
          <TabLink to="/aprender" icon="guide" label="Aprender" onClick={closeSheet} />
          <button
            type="button"
            className={styles.tabLink}
            onClick={() => setSheetOpen((o) => !o)}
            aria-expanded={sheetOpen}
          >
            <span className={styles.tabRegisterIcon} aria-hidden="true">
              <Icon name="plus" size={20} />
            </span>
            <span className={styles.tabLabel}>Registrar</span>
          </button>
          <TabLink to="/comunidad" icon="community" label="Comunidad" onClick={closeSheet} />
          <TabLink to="/mi-vigo" icon="car" label="Mi Vigo" onClick={closeSheet} />
        </nav>

        <SiteSearch open={searchOpen} onClose={() => setSearchOpen(false)} />

        <OfflineBanner />
        <UpdateCard />
      </div>
    </RegisterSheetContext.Provider>
  )
}
