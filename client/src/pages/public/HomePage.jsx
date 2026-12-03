import { useEffect, useState } from 'react';
import CustomizeModal from '../../components/public/CustomizeModal';
import { useCart } from '../../context/CartContext';
import { getAssetUrl, publicApi } from '../../services/api';
import { formatRupiah } from '../../utils/format';

function CatalogImage({ src, alt, fallbackText, className = '', fallbackClassName = '' }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl border border-dashed border-orange-200 bg-gradient-to-br from-orange-50 to-amber-50 font-extrabold text-orange-700/80 ${fallbackClassName}`}
      >
        {fallbackText}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className={`rounded-xl border border-zinc-100 object-cover ${className}`}
    />
  );
}

export default function HomePage({ onOpenCart }) {
  const { addItem, totalCount } = useCart();
  const [menus, setMenus] = useState([]);
  const [toppings, setToppings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeMenu, setActiveMenu] = useState(null);

  useEffect(() => {
    let active = true;
    publicApi
      .getCatalog()
      .then((data) => {
        if (!active) return;
        setMenus(data.menus || []);
        setToppings(data.toppings || []);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Gagal memuat menu');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  function handleAddToCart(item) {
    addItem(item);
  }

  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 sm:pb-8 sm:pt-8">
      {/* Hero Banner */}
      <section className="rounded-3xl border border-orange-200/80 bg-gradient-to-br from-orange-50 via-white to-amber-50 p-5 sm:p-8">
        <span className="inline-block rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold text-orange-800">
          Pesan Tanpa Akun · Dilengkapi Kode Tracking
        </span>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-zinc-900 sm:text-4xl">
          Racik Seblak Pedas &amp; Topping Sesuai Selera
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-zinc-600 sm:text-base">
          Bisa pesan 1 porsi atau banyak mangkuk sekaligus dalam satu kode pesanan. Pantau langsung
          progres masaknya dari halaman Lacak Pesanan.
        </p>
      </section>

      {/* Daftar Menu Dasar */}
      <section className="mt-8">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-zinc-900">Pilih Paket / Dasar Seblak</h2>
          <span className="text-xs text-zinc-500">{menus.length} menu tersedia</span>
        </div>

        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-52 animate-pulse rounded-2xl bg-zinc-100" />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
            {menus.map((menu) => (
              <div
                key={menu.id}
                className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-2.5 shadow-2xs transition hover:border-orange-300 sm:p-5"
              >
                <div>
                  <CatalogImage
                    src={getAssetUrl(menu.image_url)}
                    alt={menu.name}
                    fallbackText={menu.name.slice(0, 2).toUpperCase()}
                    className="mb-2.5 h-28 w-full sm:mb-3.5 sm:h-36"
                    fallbackClassName="mb-2.5 h-28 w-full text-base sm:mb-3.5 sm:h-36 sm:text-xs sm:font-semibold"
                  />

                  <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-2">
                    <h3 className="truncate text-xs font-bold text-zinc-900 sm:text-base">
                      {menu.name}
                    </h3>
                    <span className="w-fit shrink-0 rounded-md bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-700 sm:rounded-lg sm:px-2.5 sm:py-1 sm:text-xs">
                      {formatRupiah(menu.base_price)}
                    </span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-zinc-600 sm:mt-2 sm:text-xs sm:leading-relaxed">
                    {menu.description || 'Racikan seblak hangat pilihan'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveMenu(menu)}
                  className="mt-3 w-full rounded-xl bg-zinc-900 px-2 py-2 text-[11px] font-bold text-white transition hover:bg-orange-600 sm:mt-5 sm:px-4 sm:py-2.5 sm:text-xs"
                >
                  <span className="sm:hidden">Racik</span>
                  <span className="hidden sm:inline">Racik &amp; Pilih Topping</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Daftar Topping / Bahan Prasmanan Tersedia */}
      <section className="mt-10">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-zinc-900">Daftar Bahan &amp; Topping Prasmanan</h2>
          <span className="text-xs text-zinc-500">{toppings.length} bahan tersedia</span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {toppings.map((t) => (
            <div
              key={t.id}
              className="overflow-hidden rounded-2xl border border-zinc-200 bg-white p-2.5 shadow-2xs transition hover:border-orange-300"
            >
              <CatalogImage
                src={getAssetUrl(t.image_url)}
                alt={t.name}
                fallbackText={t.name.slice(0, 2).toUpperCase()}
                className="h-28 w-full"
                fallbackClassName="h-28 w-full text-lg"
              />

              <div className="mt-2.5 px-0.5">
                <p className="truncate text-xs font-bold text-zinc-900">{t.name}</p>
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold text-orange-700">
                    +{formatRupiah(t.price)}
                  </p>
                  <span className="text-[10px] font-medium text-zinc-500">
                    Stok {t.stock}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Floating Cart Bar di Mobile */}
      {totalCount > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-30 mx-auto max-w-md px-4 sm:hidden">
          <button
            type="button"
            onClick={onOpenCart}
            className="flex w-full items-center justify-between rounded-2xl bg-orange-600 px-5 py-3.5 text-sm font-bold text-white shadow-lg"
          >
            <span>Lihat Keranjang ({totalCount} porsi)</span>
            <span>Checkout →</span>
          </button>
        </div>
      )}

      <CustomizeModal
        menu={activeMenu}
        toppings={toppings}
        onClose={() => setActiveMenu(null)}
        onAddToCart={handleAddToCart}
      />
    </main>
  );
}