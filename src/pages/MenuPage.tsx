import { useState } from 'react'
import Header from '../components/Header'
import CategoryNav from '../components/CategoryNav'
import ProductGrid from '../components/ProductGrid'
import Footer from '../components/Footer'
import SearchOverlay from '../components/SearchOverlay'
import CartButton from '../components/CartButton'
import CartDrawer from '../components/CartDrawer'
import { menu } from '../data/menu'
import { useActiveSection } from '../hooks/useActiveSection'

export default function MenuPage() {
  const [searchOpen, setSearchOpen] = useState(false)
  const [cartOpen, setCartOpen] = useState(false)
  const { activeId, registerSection, scrollToSection } = useActiveSection(menu[0].id)

  return (
    <div className="min-h-screen flex flex-col">
      <Header onSearchOpen={() => setSearchOpen(true)} />
      <CategoryNav categories={menu} activeId={activeId} onSelect={scrollToSection} />

      <main className="flex-1 pb-24">
        <ProductGrid categories={menu} registerSection={registerSection} />
      </main>

      <Footer />

      <CartButton onOpen={() => setCartOpen(true)} />

      {searchOpen && <SearchOverlay onClose={() => setSearchOpen(false)} />}
      {cartOpen && <CartDrawer onClose={() => setCartOpen(false)} />}
    </div>
  )
}
