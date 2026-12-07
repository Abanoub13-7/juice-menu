/**
 * A transfer confirmation, opened over the page it was opened from.
 *
 * The file itself sits in a private bucket, so this shows a short-lived signed link and
 * nothing else: no public address, no download that outlives the visit.
 */
export type ProofToShow = { url: string; pdf: boolean; label?: string }

export default function ProofViewer({ open, onClose }: { open: ProofToShow | null; onClose: () => void }) {
  if (!open) return null
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={open.label ?? 'صورة التحويل'}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="max-h-full w-full max-w-lg overflow-auto rounded-2xl border border-white/15 bg-[#07170f] p-2"
      >
        {open.pdf ? (
          <iframe src={open.url} title={open.label ?? 'صورة التحويل'} className="h-[70vh] w-full rounded-xl bg-white" />
        ) : (
          <img src={open.url} alt={open.label ?? 'صورة التحويل'} className="w-full rounded-xl" />
        )}
        <button
          type="button"
          onClick={onClose}
          className="mt-2 inline-flex min-h-10 w-full items-center justify-center rounded-full border border-white/20 text-[12.5px] font-extrabold text-[#eef6ea]"
        >
          اقفل
        </button>
      </div>
    </div>
  )
}
