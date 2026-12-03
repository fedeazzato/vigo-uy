import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { documentTitleForPath } from './routeTitles'

// Sets the tab title for the current route from the one mapping in routeTitles.ts. Mounted once, in Layout.
export function useDocumentTitle(): void {
  const { pathname } = useLocation()
  useEffect(() => {
    document.title = documentTitleForPath(pathname)
  }, [pathname])
}
