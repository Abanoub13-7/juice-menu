/**
 * The shop's menu, shown before it goes to the printer.
 *
 * The sheet in the frame is the print document itself, scaled down - so what the owner looks
 * at is the same markup the print sheet will open on, not a picture of it.
 */

interface MenuSheetPreviewProps {
  shopName: string
  previewHtml: string
  pages: number
  busy: boolean
  onPrint: () => void
  onClose: () => void
}

export default function MenuSheetPreview({ shopName, previewHtml, pages, busy, onPrint, onClose }: MenuSheetPreviewProps) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0f1c15]/80 p-3 sm:p-6" dir="rtl">
      <div className="mx-auto flex h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-[#fbfaf6]">
        <div className="flex items-center gap-3 border-b border-[#e5ded1] px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-[#20352a]">منيو {shopName}</p>
            <p className="mt-0.5 text-[11px] text-[#8a9187]">
              {pages === 1 ? 'صفحة واحدة' : `${pages} صفحات`} · مقاس A3 بالعرض · ده الشكل اللي هيطلع في الطباعة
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

        <div className="min-h-0 flex-1 overflow-auto bg-[#eee9dd] p-2">
          <iframe
            title={`منيو ${shopName}`}
            srcDoc={previewHtml}
            className="w-full rounded-lg border border-[#d9d2c2] bg-white"
            style={{ height: Math.max(360, pages * 380) }}
          />
        </div>

        <div className="border-t border-[#e5ded1] px-4 py-3">
          <button
            type="button"
            onClick={onPrint}
            disabled={busy}
            className="w-full rounded-xl bg-[#2f805e] px-4 py-3 text-sm font-bold text-white disabled:opacity-60"
          >
            {busy ? 'بيفتح الطباعة...' : 'اطبع أو احفظ PDF'}
          </button>
          <p className="mt-2 text-center text-[10px] text-[#8a9187]">
            اختار «حفظ كـ PDF» من شاشة الطباعة، والمقاس A3 بالعرض جاهز.
          </p>
        </div>
      </div>
    </div>
  )
}
