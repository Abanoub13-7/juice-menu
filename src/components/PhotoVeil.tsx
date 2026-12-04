/**
 * The one colour treatment every decorative photo on the menu gets.
 *
 * A shop's photos arrive from a phone in every brightness and colour temperature, so each
 * one gets a light layer of the shop's own colour and then fades into the card's own shade
 * at the bottom, where the text sits. The layer is thin on purpose: it pulls a photo towards
 * the palette without painting over it, so a logo on a white plate keeps its contrast.
 */
export default function PhotoVeil() {
  return (
    <>
      <div className="pointer-events-none absolute inset-0 bg-brand/18" aria-hidden="true" />
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-hero/85 via-hero/25 to-transparent"
        aria-hidden="true"
      />
    </>
  )
}
