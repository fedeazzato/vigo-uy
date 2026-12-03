import { Alert } from '../../components/UI'

export function Feedback({ error, message }: { error: string | null; message: string | null }) {
  return (
    <>
      {error && <Alert type="danger">{error}</Alert>}
      {message && <Alert type="success">{message}</Alert>}
    </>
  )
}
