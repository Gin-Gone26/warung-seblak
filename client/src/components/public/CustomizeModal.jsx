import { useEffect, useMemo, useState } from 'react';
import { getAssetUrl } from '../../services/api';
import { formatRupiah } from '../../utils/format';

const BROTH_OPTIONS = [
  { value: 'original', label: 'Kuah Original' },
  { value: 'kencur_ekstra', label: 'Kencur Ekstra' },
  { value: 'pedas_manis', label: 'Pedas Manis' },
];

export default function CustomizeModal({ menu, toppings, onClose, onAddToCart }) {
  const [brothType, setBrothType] = useState('original');
  const [spicyLevel, setSpicyLevel] = useState(2);
  const [toppingQtyMap, setToppingQtyMap] = useState({});
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [itemNote, setItemNote] = useState('');
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    if (menu) {
      setBrothType('original');
      setSpicyLevel(2);
      setToppingQtyMap({});
      setSelectedCategory('ALL');
      setItemNote('');
      setQuantity(1);
    }
  }, [menu]);

  const groupedCategories = useMemo(() => {
    const map = new Map();
    for (const t of toppings) {
      const catName = (t.category && String(t.category).trim()) || 'Lainnya';
      if (!map.has(catName)) {
        map.set(catName, []);
      }
      map.get(catName).push(t);
    }
    return Array.from(map.entries()).map(([category, items]) => ({
      category,
      items,
    }));
  }, [toppings]);

  if (!menu) return null;

  function setToppingQty(topping, nextQty) {
    const maxAllowed = Math.min(20, Math.max(0, Number(topping.stock ?? 20)));
    setToppingQtyMap((prev) => {
      const copy = { ...prev };
      if (nextQty <= 0) {
        delete copy[topping.id];
      } else {
        copy[topping.id] = Math.min(maxAllowed, nextQty);
      }
      return copy;
    });
  }

  const chosenToppings = toppings
    .filter((t) => (toppingQtyMap[t.id] || 0) > 0)
    .map((t) => {
      const tQty = toppingQtyMap[t.id];
      return {
        id: t.id,
        name: t.name,
        price: Number(t.price),
        quantity: tQty,
        subtotal: Number(t.price) * tQty,
      };
    });

  const toppingsPerBowlTotal = chosenToppings.reduce((acc, t) => acc + t.subtotal, 0);
  const unitPrice = Number(menu.base_price) + toppingsPerBowlTotal;
  const subtotal = unitPrice * quantity;

  const visibleGroups =
    selectedCategory === 'ALL'
      ? groupedCategories
      : groupedCategories.filter((g) => g.category === selectedCategory);

  function handleSubmit(e) {
    e.preventDefault();
    onAddToCart({
      menu_id: menu.id,
      menu_name: menu.name,
      base_price: Number(menu.base_price),
      broth_type: brothType,
      spicy_level: spicyLevel,
      toppings: chosenToppings.map((t) => ({ id: t.id, quantity: t.quantity })),
      toppings_detail: chosenToppings,
      item_note: itemNote.trim(),
      quantity,
      estimatedUnitPrice: unitPrice,
    });
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl"
      >
        <div className="flex items-start justify-between border-b border-zinc-100 pb-3.5">
          <div>
            <h3 className="text-lg font-bold text-zinc-900">Prasmanan — {menu.name}</h3>
            <p className="text-xs text-zinc-500">
              Dasar {formatRupiah(menu.base_price)} · Pilih per kategori & atur jumlah tiap bahan
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2.5 py-1 text-sm font-medium text-zinc-500 hover:bg-zinc-100"
          >
            Tutup
          </button>
        </div>

        <div className="mt-4 space-y-5">
          {/* Varian Kuah */}
          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-600">
              1. Pilih Kuah
            </label>
            <div className="grid grid-cols-3 gap-2">
              {BROTH_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setBrothType(opt.value)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    brothType === opt.value
                      ? 'border-orange-600 bg-orange-50 text-orange-700'
                      : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Level Pedas */}
          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-600">
              2. Level Pedas (0 - 5)
            </label>
            <div className="grid grid-cols-6 gap-1.5">
              {[0, 1, 2, 3, 4, 5].map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setSpicyLevel(lvl)}
                  className={`rounded-xl border py-2 text-xs font-bold transition ${
                    spicyLevel === lvl
                      ? 'border-red-600 bg-red-600 text-white'
                      : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  Lv.{lvl}
                </button>
              ))}
            </div>
          </div>

          {/* Filter & Kelompok Bahan per Kategori */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600">
                3. Ambil Bahan per Kategori
              </label>
              {chosenToppings.length > 0 && (
                <span className="text-xs font-bold text-orange-700">
                  {chosenToppings.reduce((s, t) => s + t.quantity, 0)} bahan terpilih
                </span>
              )}
            </div>

            {groupedCategories.length > 1 && (
              <div className="mb-3 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('ALL')}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    selectedCategory === 'ALL'
                      ? 'bg-zinc-900 text-white'
                      : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                  }`}
                >
                  Semua Kategori
                </button>
                {groupedCategories.map((g) => (
                  <button
                    key={g.category}
                    type="button"
                    onClick={() => setSelectedCategory(g.category)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      selectedCategory === g.category
                        ? 'bg-zinc-900 text-white'
                        : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                    }`}
                  >
                    {g.category}
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-4">
              {visibleGroups.map((group) => (
                <div key={group.category}>
                  <h4 className="mb-2 border-b border-zinc-100 pb-1 text-xs font-bold text-zinc-800">
                    {group.category}
                  </h4>
                  <div className="space-y-2">
                    {group.items.map((t) => {
                      const count = toppingQtyMap[t.id] || 0;
                      const stockNum = Number(t.stock ?? 0);
                      const topImg = getAssetUrl(t.image_url);
                      const reachedMax = count >= stockNum;
                      return (
                        <div
                          key={t.id}
                          className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs transition ${
                            count > 0
                              ? 'border-orange-500 bg-orange-50/70'
                              : 'border-zinc-200 bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            {topImg ? (
                              <img
                                src={topImg}
                                alt={t.name}
                                className="h-11 w-11 shrink-0 rounded-lg border border-zinc-200 object-cover"
                              />
                            ) : (
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-dashed border-orange-200 bg-orange-50 text-xs font-extrabold text-orange-700">
                                {t.name.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div>
                              <p className="font-semibold text-zinc-900">{t.name}</p>
                              <p className="text-zinc-500">
                                {formatRupiah(t.price)} ·{' '}
                                <span className={stockNum <= 5 ? 'font-semibold text-red-600' : ''}>
                                  Sisa {stockNum}
                                </span>
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            {count > 0 && (
                              <button
                                type="button"
                                onClick={() => setToppingQty(t, count - 1)}
                                className="h-7 w-7 rounded-lg border border-zinc-300 bg-white text-sm font-bold text-zinc-800 hover:bg-zinc-100"
                              >
                                -
                              </button>
                            )}
                            <span className="min-w-6 text-center text-xs font-extrabold text-zinc-900">
                              {count > 0 ? `${count}x` : '0'}
                            </span>
                            <button
                              type="button"
                              disabled={reachedMax}
                              onClick={() => setToppingQty(t, count + 1)}
                              className="h-7 w-7 rounded-lg bg-orange-600 text-sm font-bold text-white hover:bg-orange-700 disabled:cursor-not-allowed disabled:bg-zinc-300"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Catatan Khusus Mangkuk */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-600">
              4. Catatan Mangkuk Ini (Opsional)
            </label>
            <input
              type="text"
              value={itemNote}
              onChange={(e) => setItemNote(e.target.value)}
              placeholder="Contoh: Kuah kental, jangan pakai sayur"
              className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm text-zinc-900 outline-none focus:border-orange-500"
            />
          </div>

          {/* Jumlah Mangkuk untuk Racikan Ini */}
          <div className="flex items-center justify-between rounded-xl bg-zinc-50 p-3">
            <span className="text-xs font-semibold text-zinc-700">Jumlah Mangkuk Racikan Ini</span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="h-8 w-8 rounded-lg border border-zinc-300 bg-white text-sm font-bold text-zinc-800 hover:bg-zinc-100"
              >
                -
              </button>
              <span className="w-6 text-center text-sm font-bold text-zinc-900">{quantity}</span>
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.min(50, q + 1))}
                className="h-8 w-8 rounded-lg border border-zinc-300 bg-white text-sm font-bold text-zinc-800 hover:bg-zinc-100"
              >
                +
              </button>
            </div>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between border-t border-zinc-100 pt-4">
          <div>
            <p className="text-xs text-zinc-500">Perkiraan Subtotal</p>
            <p className="text-lg font-extrabold text-zinc-900">{formatRupiah(subtotal)}</p>
          </div>
          <button
            type="submit"
            className="rounded-xl bg-orange-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-orange-700"
          >
            Masuk ke Keranjang
          </button>
        </div>
      </form>
    </div>
  );
}