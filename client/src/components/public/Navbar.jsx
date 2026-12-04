import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import ThemeToggle from '../common/ThemeToggle';

export default function Navbar({ onOpenCart }) {
  const { totalCount } = useCart();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  const isTrack = location.pathname.startsWith('/track');

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  function handleOpenCartFromDrawer() {
    setMenuOpen(false);
    onOpenCart?.();
  }

  return (
    <header className="sticky top-0 z-30 border-b border-orange-100 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3">
        <Link to="/" className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-600 text-sm font-bold text-white shadow-sm">
            SBK
          </span>
          <div className="min-w-0">
            <p className="truncate text-base font-bold tracking-tight text-zinc-900">
              Warung Seblak
            </p>
            <p className="hidden truncate text-[11px] text-zinc-500 sm:block">
              Racik Pedas &amp; Topping Sesukamu
            </p>
          </div>
        </Link>

        {/* Navigasi Desktop */}
        <nav className="hidden items-center gap-2 sm:flex sm:gap-3">
          <Link
            to="/"
            className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition ${
              location.pathname === '/'
                ? 'bg-orange-50 text-orange-700'
                : 'text-zinc-600 hover:bg-zinc-100'
            }`}
          >
            Menu
          </Link>

          <Link
            to="/track"
            className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition ${
              isTrack
                ? 'bg-orange-50 text-orange-700'
                : 'text-zinc-600 hover:bg-zinc-100'
            }`}
          >
            Lacak Pesanan
          </Link>

          <ThemeToggle />

          <button
            type="button"
            onClick={onOpenCart}
            className="relative inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-zinc-900 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-orange-600"
          >
            <span>Keranjang</span>
            <span className="rounded-full bg-orange-500 px-2 py-0.5 text-xs font-bold text-white">
              {totalCount}
            </span>
          </button>
        </nav>

        {/* Kontrol Mobile: Toggle Tema + Tombol Burger */}
        <div className="flex items-center gap-1.5 sm:hidden">
          <ThemeToggle compact />

          <button
            type="button"
            aria-label={menuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-800 transition hover:bg-zinc-100"
          >
            {menuOpen ? (
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              >
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            ) : (
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              >
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Menu Dropdown Mobile */}
      {menuOpen && (
        <div className="border-t border-orange-100 bg-white px-4 py-3 shadow-md sm:hidden">
          <nav className="flex flex-col gap-1.5">
            <Link
              to="/"
              onClick={() => setMenuOpen(false)}
              className={`rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                location.pathname === '/'
                  ? 'bg-orange-50 text-orange-700'
                  : 'text-zinc-700 hover:bg-zinc-100'
              }`}
            >
              Menu
            </Link>

            <Link
              to="/track"
              onClick={() => setMenuOpen(false)}
              className={`rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                isTrack
                  ? 'bg-orange-50 text-orange-700'
                  : 'text-zinc-700 hover:bg-zinc-100'
              }`}
            >
              Lacak Pesanan
            </Link>

            <button
              type="button"
              onClick={handleOpenCartFromDrawer}
              className="mt-1 flex w-full items-center justify-between rounded-xl bg-zinc-900 px-3.5 py-2.5 text-sm font-bold text-white transition hover:bg-orange-600"
            >
              <span>Keranjang</span>
              <span className="rounded-full bg-orange-500 px-2.5 py-0.5 text-xs font-extrabold text-white">
                {totalCount}
              </span>
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}