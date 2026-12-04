import { Navigate, useLocation, useParams } from 'react-router-dom'
import { defaultShopPath } from '../lib/shopPath'

/**
 * Old un-prefixed addresses (/, /order, /order/<token>, /barista, /admin/menu, ...)
 * keep working: they land on the same page of the original shop. Printed QR
 * codes and stickers therefore never break. The query string, the #fragment
 * and any router state (like the order token) are carried over.
 */
export default function LegacyRedirect({ to = '' }: { to?: string }) {
  const location = useLocation()
  const { token } = useParams()
  const target = token ? `${to}/${token}` : to
  return <Navigate to={`${defaultShopPath(target)}${location.search}${location.hash}`} replace state={location.state} />
}
