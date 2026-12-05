/**
 * The shop's menu, shown before it is downloaded.
 *
 * The pages here are the ones the server printed: it renders the sheet, takes a picture of
 * each finished page and keeps the PDF that came out of the same pass. The owner looks at
 * what he will actually get, then downloads that same file.
 */

interface MenuPdfPreviewProps {
  shopName: string
  pages: string[]
  busy: boolean
  error: string | null
  onDownload: () => void
  onClose: () => void
}

export default function MenuPdfPreview({ shopName, pages, busy, error, onDownload, onClose }: MenuPdfPreviewProps) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0f1c15]/80 p-3 sm:p-6" dir="rtl">
      <div className="mx-auto flex h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-[#fbfaf6]">
        <div className="flex items-center gap-3 border-b border-[#e5ded1] px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-[#20352a]">منيو {shopName}</p>
            <p className="mt-0.5 text-[11px] text-[#8a9187]">
              {pages.length === 1 ? 'صفحة واحدة' : `${pages.length} صفحات`} · مقاس A3 بالعرض · ده الملف اللي هينزل بالظبط
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg border border-[#e5ded1] px-2.5 py-1.5 text-[11px] font-bold text-[#687268]"
          >
            قفل
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto bg-[#eee9dd] p-3">
          {pages.map((page, index) => (
            <img
              key={index}
              src={page}
              alt={`صفحة ${index + 1}`}
              className="mb-3 w-full rounded-lg border border-[#d9d2c2] bg-white shadow-sm"
            />
          ))}
          {error && <p className="rounded-lg bg-[#fdecec] px-3 py-2 text-[11px] text-[#9b2c2c]">{error}</p>}
        </div>

        <div className="border-t border-[#e5ded1] px-4 py-3">
          <button
            type="button"
            onClick={onDownload}
            disabled={busy}
            className="w-full rounded-xl bg-[#2f805e] px-4 py-3 text-sm font-bold text-white disabled:opacity-60"
          >
            {busy ? 'بيتجهز...' : 'نزّل الملف PDF'}
          </button>
        </div>
      </div>
    </div>
  )
}
