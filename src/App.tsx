import { lazy } from 'react'
import { Routes, Route, Navigate } from 'react-router'
import Layout from './components/Layout'
import ProfilePrefsSync from './components/ProfilePrefsSync'
import RequireAuth from './components/RequireAuth'
import RequireModerator from './components/RequireModerator'
import RedirectKeepState from './components/RedirectKeepState'
// Eager: the index route, so `/` never shows a loading flash on first paint.
import HomePage from './pages/HomePage'
// Lazy: every other page becomes its own chunk, fetched on navigation
// instead of shipped upfront. Loading state is a single Suspense boundary
// around Layout's Outlet (see Layout.tsx) — see specs/route-code-splitting.md.
const GuidePage = lazy(() => import('./pages/GuidePage'))
const ChargingPage = lazy(() => import('./pages/ChargingPage'))
const RoutesPage = lazy(() => import('./pages/RoutesPage'))
const CostsPage = lazy(() => import('./pages/CostsPage'))
const AccessoriesPage = lazy(() => import('./pages/AccessoriesPage'))
const TechPage = lazy(() => import('./pages/TechPage'))
const FaqPage = lazy(() => import('./pages/FaqPage'))
const MyVigoHub = lazy(() => import('./pages/MyVigoHub'))
const ControlesPage = lazy(() => import('./pages/ControlesPage'))
const DatosPage = lazy(() => import('./pages/DatosPage'))
const FamiliaPage = lazy(() => import('./pages/FamiliaPage'))
const FamilyInvitePage = lazy(() => import('./pages/FamilyInvitePage'))
const JoinFamilyPage = lazy(() => import('./pages/JoinFamilyPage'))
const CuentaPage = lazy(() => import('./pages/CuentaPage'))
const PantallaPage = lazy(() => import('./pages/PantallaPage'))
const MyVigoLayout = lazy(() => import('./pages/MyVigoLayout'))
const VehiclePage = lazy(() => import('./pages/VehiclePage'))
const CarePage = lazy(() => import('./pages/CarePage'))
const GlossaryPage = lazy(() => import('./pages/GlossaryPage'))
const NovedadesPage = lazy(() => import('./pages/NovedadesPage'))
const VehicleConfigPage = lazy(() => import('./pages/VehicleConfigPage'))
const FichaTecnicaPage = lazy(() => import('./pages/FichaTecnicaPage'))
const MantenimientoPage = lazy(() => import('./pages/MantenimientoPage'))
const LoginPage = lazy(() => import('./pages/LoginPage'))
const TripPublishPage = lazy(() => import('./pages/TripPublishPage'))
const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const NewServiceEntryPage = lazy(() => import('./pages/NewServiceEntryPage'))
const NewInsuranceQuotePage = lazy(() => import('./pages/NewInsuranceQuotePage'))
const NewTripLogPage = lazy(() => import('./pages/NewTripLogPage'))
const PartsPage = lazy(() => import('./pages/PartsPage'))
const NewPartPurchasePage = lazy(() => import('./pages/NewPartPurchasePage'))
const CommunityFeedPage = lazy(() => import('./pages/CommunityFeedPage'))
const ModerationPage = lazy(() => import('./pages/ModerationPage'))
const LinkCarPage = lazy(() => import('./pages/LinkCarPage'))
const SetupPage = lazy(() => import('./pages/SetupPage'))
const VaultPage = lazy(() => import('./pages/VaultPage'))
const VaultCarPage = lazy(() => import('./pages/VaultCarPage'))
const VaultAddKeyPage = lazy(() => import('./pages/VaultAddKeyPage'))
const VaultAddKeyCarPage = lazy(() => import('./pages/VaultAddKeyCarPage'))
const VaultAddKeyWordsPage = lazy(() => import('./pages/VaultAddKeyWordsPage'))
const PrepareCarPage = lazy(() => import('./pages/PrepareCarPage'))
const ActivateInstallerPage = lazy(() => import('./pages/ActivateInstallerPage'))
const GoogleFilesPage = lazy(() => import('./pages/GoogleFilesPage'))
const InstallerFeaturesPage = lazy(() => import('./pages/InstallerFeaturesPage'))
const CarDraftsPage = lazy(() => import('./pages/CarDraftsPage'))
const CarDiagnosticsPage = lazy(() => import('./pages/CarDiagnosticsPage'))
const InstallerReportsPage = lazy(() => import('./pages/InstallerReportsPage'))
const LicencesPage = lazy(() => import('./pages/LicencesPage'))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'))
const RoutePlannerPage = lazy(() => import('./pages/RoutePlannerPage'))
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'))
const SharedPlacePage = lazy(() => import('./pages/SharedPlacePage'))
const SellCarPage = lazy(() => import('./pages/SellCarPage'))
const SellCarReviewPage = lazy(() => import('./pages/SellCarReviewPage'))
const SellCarDonePage = lazy(() => import('./pages/SellCarDonePage'))
const CarDisconnectedPage = lazy(() => import('./pages/CarDisconnectedPage'))
const CarNotMePage = lazy(() => import('./pages/CarNotMePage'))
const CarLicensePage = lazy(() => import('./pages/CarLicensePage'))
const CarPinPage = lazy(() => import('./pages/CarPinPage'))
const UsedCarGuidePage = lazy(() => import('./pages/UsedCarGuidePage'))

export default function App() {
  return (
    <>
      <ProfilePrefsSync />
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="aprender" element={<GuidePage />} />
          <Route path="aprender/glosario" element={<GlossaryPage />} />
          <Route path="aprender/auto-usado" element={<UsedCarGuidePage />} />
          <Route path="guia" element={<Navigate to="/aprender" replace />} />
          {/* Mi Vigo tabs: Mi auto / Mis registros (owner decision 2026-11-24 #1). */}
          <Route path="mi-vigo" element={<MyVigoLayout />}>
            {/* The hub (specs/my-vigo-ia.md W3a): public like Mi auto always was (identity card and sign-in invitation). */}
            <Route index element={<MyVigoHub />} />
            <Route element={<RequireAuth />}>
              <Route path="registros" element={<DashboardPage />} />
              {/* The six areas of the hub (W3a-d): controles, datos, pantalla, familia, cuenta (and the Bóveda, its own route). */}
              <Route path="controles" element={<ControlesPage />} />
              <Route path="datos" element={<DatosPage />} />
              <Route path="pantalla" element={<PantallaPage />} />
              <Route path="familia" element={<FamiliaPage />} />
              <Route path="cuenta" element={<CuentaPage />} />
            </Route>
          </Route>
          <Route path="ficha-tecnica" element={<FichaTecnicaPage />} />
          <Route path="carga" element={<ChargingPage />} />
          <Route path="rutas" element={<RoutesPage />} />
          <Route path="rutas/planificar" element={<RoutePlannerPage />} />
          <Route path="costos" element={<CostsPage />} />
          {/* Cuidar tu Vigo: one page, three tabs (owner decision 2026-11-24 #5); old routes redirect to the tabs. */}
          <Route path="cuidar" element={<CarePage />}>
            <Route index element={<Navigate to="mantenimiento" replace />} />
            <Route path="mantenimiento" element={<MantenimientoPage />} />
            <Route path="repuestos" element={<PartsPage />} />
            <Route path="accesorios" element={<AccessoriesPage />} />
          </Route>
          <Route path="mantenimiento" element={<Navigate to="/cuidar/mantenimiento" replace />} />
          <Route path="repuestos" element={<Navigate to="/cuidar/repuestos" replace />} />
          <Route path="accesorios" element={<Navigate to="/cuidar/accesorios" replace />} />
          <Route path="tecnologia" element={<TechPage />} />
          <Route path="faq" element={<FaqPage />} />
          <Route path="novedades" element={<NovedadesPage />} />
          <Route path="licencias" element={<LicencesPage />} />
          {/* Public on purpose: owners read it before deciding to install (specs/installer-features-page.md). */}
          <Route path="mi-vigo/preparar/que-agrega" element={<InstallerFeaturesPage />} />
          {/* «Tu Vigo»: model and color editor, plate and the car's facts, each once with its source (specs/my-vigo-ia.md W2). */}
          <Route path="mi-vigo/vehiculo" element={<VehiclePage />} />
          {/* A family invite link opens #/mi-vigo/familia/unirse?c=CODE (specs/family-invite-link.md): public, the page sends a signed-out
              visitor through sign-in and back. The path is in every shared link: never change it. */}
          <Route path="mi-vigo/familia/unirse" element={<JoinFamilyPage />} />
          {/* «Enviar al auto» from Google Maps / Waze «Compartir» (specs/car-navigate-b2.md R6): main.tsx moves a share here. Public, so a
              signed-out owner is told to sign in; the share waits in sessionStorage. */}
          <Route path="enviar" element={<SharedPlacePage />} />
          <Route path="login" element={<LoginPage />} />
          {/* Publicly readable since Phase 6 (anon RLS policies); submitting still requires auth. */}
          <Route path="comunidad" element={<CommunityFeedPage />} />
          {/* Account settings live on Mi Vigo now; keep old links working. */}
          <Route path="perfil" element={<Navigate to="/mi-vigo" replace />} />
          <Route path="mi-actividad" element={<RedirectKeepState to="/mi-vigo/registros" />} />
          <Route element={<RequireAuth />}>

            <Route path="notificaciones" element={<NotificationsPage />} />
            {/* The car's QR opens #/mi-vigo/vincular?c=CODE (specs/car-link-phase0.md). */}
            <Route path="mi-vigo/vincular" element={<LinkCarPage />} />
            {/* «Vender o entregar el auto» (specs/selling-a-car.md R3) */}
            <Route path="mi-vigo/vender" element={<SellCarPage />} />
            <Route path="mi-vigo/vender/antes" element={<SellCarReviewPage />} />
            <Route path="mi-vigo/vender/listo" element={<SellCarDonePage />} />
            {/* «Tu auto se desconectó», where its notice leads, and «No fui yo» (specs/car-disconnected-notice.md) */}
            <Route path="mi-vigo/desconexion" element={<CarDisconnectedPage />} />
            <Route path="mi-vigo/desconexion/no-fui-yo" element={<CarNotMePage />} />
            {/* The notices of a license: another account linked the car, it came back, or it stayed on the car (specs/licenses.md) */}
            <Route path="mi-vigo/licencia" element={<CarLicensePage />} />
            {/* The car's QR opens #/mi-vigo/pin?c=CODE to confirm a new PIN (specs/car-pin-confirm.md): never change it. */}
            <Route path="mi-vigo/pin" element={<CarPinPage />} />
            {/* «Invitar a tu familia»: the permission first, then a single-use link and its QR (specs/family-invite-link.md). */}
            <Route path="mi-vigo/familia/invitar" element={<FamilyInvitePage />} />
            {/* «Empezar con tu Vigo», the details of the hub's setup checklist (specs/setup-checklist.md). */}
            <Route path="mi-vigo/empezar" element={<SetupPage />} />
            {/* End-to-end encrypted secrets, passkey PRF (specs/secret-vault.md). */}
            <Route path="mi-vigo/boveda" element={<VaultPage />} />
            {/* The car's QR opens #/mi-vigo/boveda/auto?k=CODE (specs/vault-find-key.md). */}
            <Route path="mi-vigo/boveda/auto" element={<VaultCarPage />} />
            {/* The one «Agregar una clave a la Bóveda» flow: the choice and its two ways (specs/vault-add-key-flow.md). */}
            <Route path="mi-vigo/boveda/agregar" element={<VaultAddKeyPage />} />
            <Route path="mi-vigo/boveda/agregar/auto" element={<VaultAddKeyCarPage />} />
            <Route path="mi-vigo/boveda/agregar/palabras" element={<VaultAddKeyWordsPage />} />
            <Route path="mi-vigo/configuracion" element={<VehicleConfigPage />} />
            <Route path="mi-vigo/preparar" element={<PrepareCarPage />} />
            {/* The installer opens this address from «Abrir WikiVigo» (specs/installer-activation.md): the path is part of the contract. */}
            <Route path="mi-vigo/activar-instalador" element={<ActivateInstallerPage />} />
            <Route path="mi-vigo/preparar/archivos-google" element={<GoogleFilesPage />} />
            {/* Trips shared from the car, as drafts (specs/car-trip-drafts.md). */}
            <Route path="mi-vigo/borradores" element={<CarDraftsPage />} />
            {/* Review one and publish it (specs/trip-publish.md). */}
            <Route path="mi-vigo/borradores/:id" element={<TripPublishPage />} />
            {/* Diagnostics sent from the car's Mi Vigo (specs/car-diagnostics.md). */}
            <Route path="mi-vigo/diagnosticos" element={<CarDiagnosticsPage />} />
            {/* The installer opens this address with ?c=CODE from its account step (specs/installer-reports.md): the path is part of the contract. */}
            <Route path="mi-vigo/instalador" element={<InstallerReportsPage />} />
            <Route path="costos/nuevo" element={<NewServiceEntryPage />} />
            <Route path="costos/:id/editar" element={<NewServiceEntryPage />} />
            <Route path="costos/seguro/nuevo" element={<NewInsuranceQuotePage />} />
            <Route path="costos/seguro/:id/editar" element={<NewInsuranceQuotePage />} />
            <Route path="viajes/nuevo" element={<NewTripLogPage />} />
            <Route path="viajes/:id/editar" element={<NewTripLogPage />} />
            <Route path="repuestos/nuevo" element={<NewPartPurchasePage />} />
            <Route path="repuestos/:id/editar" element={<NewPartPurchasePage />} />
          </Route>
          <Route element={<RequireModerator />}>
            <Route path="moderacion" element={<ModerationPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </>
  )
}
