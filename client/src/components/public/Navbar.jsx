import { Link, useLocation } from 'react-router-dom';
import { useCart } from '../../context/CartContext';

export default function Navbar({ onOpenCart }) {
  const { totalCount } = useCart();
  const location = useLocation();

  const isTrack = location.pathname.startsWith('/track');

  return (
    <header className="sticky top-0 z-30 border-b border-orange-100 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5">
        <Link to="/" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-600 text-sm font-bold text-white shadow-sm">
            SBK
          </span>
          <div>
            <p className="text-base font-bold tracking-tight text-zinc-900">Warung Seblak</p>
            <p className="text-[11px] text-zinc-500">Racik Pedas & Topping Sesukamu</p>
          </div>
        </Link>

        <nav className="flex items-center gap-2 sm:gap-3">
          <Link
            to="/"
            className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
              location.pathname === '/'
                ? 'bg-orange-50 text-orange-700'
                : 'text-zinc-600 hover:bg-zinc-100'
            }`}
          >
            Menu
          </Link>

          <Link
            to="/track"
            className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
              isTrack
                ? 'bg-orange-50 text-orange-700'
                : 'text-zinc-600 hover:bg-zinc-100'
            }`}
          >
            Lacak Pesanan
          </Link>

          <button
            type="button"
            onClick={onOpenCart}
            className="relative inline-flex items-center gap-2 rounded-xl bg-zinc-900 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-orange-600"
          >
            <span>Keranjang</span>
            <span className="rounded-full bg-orange-500 px-2 py-0.5 text-xs font-bold text-white">
              {totalCount}
            </span>
          </button>
        </nav>
      </div>
    </header>
  );
}