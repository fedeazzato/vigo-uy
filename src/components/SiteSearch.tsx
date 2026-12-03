// Site search overlay (specs/site-search.md). Trigger buttons live inline
// in Layout.tsx (sidebar + mobile header, same pattern as the Registrar
// sheet); this component owns the input, debounce, and both result sources.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { searchCommunityContent } from '../lib/communityData'
import { searchCuratedContent } from '../lib/siteSearch'
import { isAccessoryCategory } from '../lib/purchaseCatalog'
import { useEscapeToClose } from '../lib/useEscapeToClose'
import { useFocusTrap } from '../lib/useFocusTrap'
import { Badge } from './UI'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import styles from './SiteSearch.module.css'
import type { CommunitySearchResult, CuratedSearchResult } from '../types'

const DEBOUNCE_MS = 300

const KIND_ICON: Record<CommunitySearchResult['kind'], IconName> = {
  service_entry: 'maintenance',
  trip_log: 'route',
  part_purchase: 'parts',
}

function communityResultPath(result: CommunitySearchResult): string {
  switch (result.kind) {
    case 'service_entry':
      return '/costos'
    case 'trip_log':
      return '/rutas'
    case 'part_purchase':
      return isAccessoryCategory(result.category ?? '') ? '/cuidar/accesorios' : '/cuidar/repuestos'
  }
}

interface SiteSearchProps {
  open: boolean
  onClose: () => void
}

export default function SiteSearch({ open, onClose }: SiteSearchProps) {
  const navigate = useNavigate()
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [curatedResults, setCuratedResults] = useState<CuratedSearchResult[]>([])
  const [communityResults, setCommunityResults] = useState<CommunitySearchResult[]>([])
  const [loading, setLoading] = useState(false)

  // Tab stays inside the dialog and the focus goes back to the search button on close. Before the effect below, so the opener is read first.
  useFocusTrap(open, panelRef)

  useEffect(() => {
    if (open) inputRef.current?.focus()
    else {
      setQuery('')
      setDebouncedQuery('')
      setCuratedResults([])
      setCommunityResults([])
    }
  }, [open])

  useEscapeToClose(open, onClose)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    setCuratedResults(searchCuratedContent(debouncedQuery))

    if (debouncedQuery.trim() === '') {
      setCommunityResults([])
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)
    void searchCommunityContent(debouncedQuery).then(({ results }) => {
      if (cancelled) return
      setCommunityResults(results)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [debouncedQuery])

  function goTo(path: string) {
    void navigate(path)
    onClose()
  }

  if (!open) return null

  const hasQuery = debouncedQuery.trim() !== ''
  const noResults = hasQuery && !loading && curatedResults.length === 0 && communityResults.length === 0

  return (
    <>
      <div className={styles.backdrop} onClick={onClose} aria-hidden="true" />
      <div ref={panelRef} className={styles.panel} role="dialog" aria-modal="true" aria-label="Buscar en el sitio">
        <div className={styles.inputRow}>
          <Icon name="search" size={20} className={styles.inputIcon} />
          <input
            ref={inputRef}
            type="search"
            className={styles.input}
            placeholder="Buscar páginas, viajes, costos, repuestos..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" className={styles.closeButton} onClick={onClose} aria-label="Cerrar búsqueda">
            <Icon name="close" size={20} />
          </button>
        </div>

        <div className={styles.results}>
          {curatedResults.length > 0 && (
            <div className={styles.group}>
              <div className={styles.groupLabel}>Aprender</div>
              {curatedResults.map((r, i) => (
                <button
                  key={`${r.path}-${i}`}
                  type="button"
                  className={styles.resultRow}
                  onClick={() => goTo(r.path)}
                >
                  <span className={styles.resultTitle}>{r.title}</span>
                  {r.subtitle && <span className={styles.resultSubtitle}>{r.subtitle}</span>}
                </button>
              ))}
            </div>
          )}

          {communityResults.length > 0 && (
            <div className={styles.group}>
              <div className={styles.groupLabel}>Comunidad</div>
              {communityResults.map((r) => (
                <button
                  key={`${r.kind}-${r.id}`}
                  type="button"
                  className={styles.resultRow}
                  onClick={() => goTo(communityResultPath(r))}
                >
                  <span className={styles.resultIcon} aria-hidden="true">
                    <Icon name={KIND_ICON[r.kind]} size={18} />
                  </span>
                  <span className={styles.resultText}>
                    <span className={styles.resultTitle}>{r.title}</span>
                    <span className={styles.resultSubtitle}>{r.subtitle}</span>
                  </span>
                  <Badge color="community">Comunidad</Badge>
                </button>
              ))}
            </div>
          )}

          {loading && <div className={styles.status}>Buscando...</div>}
          {noResults && <div className={styles.status}>No encontramos nada para "{debouncedQuery}".</div>}
          {!hasQuery && <div className={styles.status}>Escribí para buscar en toda la wiki.</div>}
        </div>
      </div>
    </>
  )
}
