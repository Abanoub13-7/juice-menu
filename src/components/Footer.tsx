import { Phone, MapPin } from 'lucide-react'
import { shopInfo } from '../data/menu'

export default function Footer() {
  const telHref = `tel:${shopInfo.phone.replace(/\s+/g, '')}`

  return (
    <footer className="border-t border-white/10 bg-teal-950/60 px-4 py-6">
      <div className="mx-auto max-w-2xl text-center">
        <p className="font-display text-lg text-gold-300">{shopInfo.nameAr}</p>
        <p className="text-[11px] tracking-wide text-cream/50 mb-4">{shopInfo.nameEn}</p>

        <div className="flex flex-col items-center gap-2 text-sm text-cream/75">
          <a href={telHref} className="inline-flex items-center gap-1.5 hover:text-gold-300 transition-colors">
            <Phone className="h-4 w-4" aria-hidden="true" />
            <span dir="ltr">{shopInfo.phone}</span>
          </a>
          <p className="inline-flex items-center gap-1.5 text-center">
            <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{shopInfo.address}</span>
          </p>
        </div>
      </div>
    </footer>
  )
}
