import { AlertIcon } from './Icons'
import styles from './States.module.css'

export function LoadingState({ label = 'Loading collisions' }: { label?: string }) {
  return <div className={styles.state} role="status"><span className={styles.loader}/><strong>{label}</strong></div>
}

export function ErrorState({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  return <div className={styles.state} role="alert"><AlertIcon/><strong>Could not load the data</strong><span>{error.message}</span>{onRetry && <button type="button" className={styles.retry} onClick={onRetry}>Try again</button>}</div>
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return <div className={styles.state}><strong>{title}</strong><span>{body}</span></div>
}

