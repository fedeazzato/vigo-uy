import { useState } from 'react'
import { Link } from 'react-router'
import { Card, CardTitle, Skeleton } from './UI'
import type { HubGroupId, HubTodoItem } from '../lib/hubSummary'
import styles from './HubTodo.module.css'

/** How many to-dos show before «Ver todo». */
export const TODO_VISIBLE = 3

interface HubTodoProps {
  items: HubTodoItem[]
  /** Every source answered: without it the card says nothing yet instead of guessing «nothing pending». */
  loaded: boolean
  onOpen: (group: HubGroupId) => void
}

// «Para hacer» (specs/my-vigo-ia.md 3.2, W3a): what the account's own data says is waiting, at most three and then «Ver todo».
// Only items the data supports (see buildTodo); each one is a link to where it is done.
export default function HubTodo({ items, loaded, onOpen }: HubTodoProps) {
  const [all, setAll] = useState(false)
  const shown = all ? items : items.slice(0, TODO_VISIBLE)

  return (
    <Card>
      <CardTitle icon="📝">Para hacer</CardTitle>
      {!loaded ? (
        <Skeleton lines={2} />
      ) : items.length === 0 ? (
        <p className={styles.nothing}>No tenés nada pendiente.</p>
      ) : (
        <>
          <ul className={styles.list}>
            {shown.map((item) => (
              <li key={item.id} className={styles.item}>
                {item.to ? (
                  <Link to={item.to} className={styles.action}>
                    <span>{item.text}</span>
                    <span className={styles.go} aria-hidden="true">
                      ›
                    </span>
                  </Link>
                ) : (
                  <button type="button" className={styles.action} onClick={() => item.open && onOpen(item.open)}>
                    <span>{item.text}</span>
                    <span className={styles.go} aria-hidden="true">
                      ⌄
                    </span>
                  </button>
                )}
              </li>
            ))}
          </ul>
          {items.length > TODO_VISIBLE && (
            <button type="button" className={styles.all} aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Ver menos' : `Ver todo (${items.length})`}
            </button>
          )}
        </>
      )}
    </Card>
  )
}
