import { Navigate } from 'react-router-dom'
import { useShopPath } from '../context/ShopContext'

/** Redirects to another page of the current shop (so the /s/<slug> prefix is never hand-written). */
export default function ShopRedirect({ to = '' }: { to?: string }) {
  const p = useShopPath()
  return <Navigate to={p(to)} replace />
}
