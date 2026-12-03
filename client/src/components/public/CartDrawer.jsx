import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { publicApi } from '../../services/api';
import { formatBroth, formatRupiah, formatToppingsSummary } from '../../utils/format';

const PAYMENT_METHODS = [
  { id: 'CASH', label: 'Tunai / Kasir' },
  { id: 'QRIS', label: 'QRIS' },
  { id: 'EWALLET', label: 'E-Wallet' },
  { id: 'BANK_TRANSFER', label: 'Transfer Bank' },
];

export default function CartDrawer({ open, onClose }) {
  const { items, estimatedTotal, updateQuantity, removeItem, clearCart, saveOrderCode } = useCart();
  const navigate = useNavigate();

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderType, setOrderType] = useState('takeaway');
  const [tableOrAddress, setTableOrAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [paymentProof, setPaymentProof] = useState(null);
  const [orderNote, setOrderNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!open) return null;

  const isNonCash = paymentMethod !== 'CASH';

  async function handleCheckout(e) {
    e.preventDefault();
    setErrorMsg('');

    if (items.length === 0) {
      setErrorMsg('Keranjang masih kosong.');
      return;
    }

    setSubmitting(true);
    try {
      const normalizedItems = items.map((item) => ({
        menu_id: item.menu_id,
        broth_type: item.broth_type,
        spicy_level: item.spicy_level,
        quantity: item.quantity,
        toppings: item.toppings || [],
        item_note: item.item_note,
      }));

      let payload;
      if (isNonCash && paymentProof) {
        const formData = new FormData();
        formData.append('customer_name', customerName.trim());
        formData.append('customer_phone', customerPhone.trim());
        formData.append('order_type', orderType);
        formData.append('table_or_address', tableOrAddress.trim());
        formData.append('payment_method', paymentMethod);
        formData.append('order_note', orderNote.trim());
        formData.append('items', JSON.stringify(normalizedItems));
        formData.append('payment_proof', paymentProof);
        payload = formData;
      } else {
        payload = {
          customer_name: customerName.trim(),
          customer_phone: customerPhone.trim(),
          order_type: orderType,
          table_or_address: tableOrAddress.trim(),
          payment_method: paymentMethod,
          order_note: orderNote.trim(),
          items: normalizedItems,
        };
      }

      const res = await publicApi.createOrder(payload);
      saveOrderCode(res.order);
      clearCart();
      setPaymentProof(null);
      onClose();
      navigate(`/track/${res.order.order_code}`, { state: { justCreated: true, order: res.order } });
    } catch (err) {
      setErrorMsg(err.message || 'Gagal mengirim pesanan');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50">
      <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-zinc-900">Keranjang Pesanan</h2>
            <p className="text-xs text-zinc-500">Bisa pesan banyak mangkuk dalam 1 kode tracking</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2.5 py-1 text-sm font-medium text-zinc-500 hover:bg-zinc-100"
          >
            Tutup
          </button>
        </div>

        <form onSubmit={handleCheckout} className="flex flex-1 flex-col overflow-y-auto p-5">
          {items.length === 0 ? (
            <div className="my-auto py-12 text-center">
              <p className="text-sm font-medium text-zinc-600">Belum ada seblak di keranjang</p>
              <p className="mt-1 text-xs text-zinc-400">
                Pilih menu lalu racik kuah, level pedas, dan bahan prasmanan favoritmu.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => {
                const toppingText = formatToppingsSummary(item.toppings_detail || []);
                return (
                  <div
                    key={item.uid}
                    className="rounded-xl border border-zinc-200/90 bg-zinc-50/70 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-zinc-900">{item.menu_name}</p>
                        <p className="text-xs text-zinc-600">
                          {formatBroth(item.broth_type)} · Level {item.spicy_level}
                        </p>
                        {toppingText && (
                          <p className="mt-0.5 text-xs text-orange-700">+ {toppingText}</p>
                        )}
                        {item.item_note && (
                          <p className="mt-0.5 text-[11px] italic text-zinc-500">
                            Catatan: "{item.item_note}"
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeItem(item.uid)}
                        className="text-xs font-medium text-red-600 hover:underline"
                      >
                        Hapus
                      </button>
                    </div>

                    <div className="mt-3 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => updateQuantity(item.uid, -1)}
                          className="h-7 w-7 rounded-md border border-zinc-300 bg-white text-xs font-bold"
                        >
                          -
                        </button>
                        <span className="w-5 text-center text-xs font-bold">{item.quantity}</span>
                        <button
                          type="button"
                          onClick={() => updateQuantity(item.uid, 1)}
                          className="h-7 w-7 rounded-md border border-zinc-300 bg-white text-xs font-bold"
                        >
                          +
                        </button>
                      </div>
                      <span className="text-sm font-bold text-zinc-900">
                        {formatRupiah(item.estimatedUnitPrice * item.quantity)}
                      </span>
                    </div>
                  </div>
                );
              })}

              {/* Form Data Pemesan & Pembayaran */}
              <div className="mt-5 space-y-3 border-t border-zinc-200 pt-4">
                <p className="text-xs font-bold uppercase tracking-wider text-zinc-600">
                  Data Pemesan (Tanpa Daftar Akun)
                </p>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">Nama Pemesan *</label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Contoh: Rina"
                    className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">No. WhatsApp *</label>
                  <input
                    type="tel"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="Contoh: 08123456789"
                    className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">Tipe Pesanan</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'takeaway', label: 'Takeaway' },
                      { id: 'dine_in', label: 'Dine-in' },
                      { id: 'delivery', label: 'Delivery' },
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setOrderType(t.id)}
                        className={`rounded-xl border py-2 text-xs font-semibold ${
                          orderType === t.id
                            ? 'border-orange-600 bg-orange-50 text-orange-700'
                            : 'border-zinc-200 text-zinc-600'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">
                    {orderType === 'dine_in'
                      ? 'Nomor Meja'
                      : orderType === 'delivery'
                        ? 'Alamat Pengantaran'
                        : 'Catatan Waktu Ambil (Opsional)'}
                  </label>
                  <input
                    type="text"
                    value={tableOrAddress}
                    onChange={(e) => setTableOrAddress(e.target.value)}
                    placeholder={
                      orderType === 'dine_in'
                        ? 'Contoh: Meja 04'
                        : orderType === 'delivery'
                          ? 'Contoh: Jl. Merdeka No. 12'
                          : 'Contoh: Ambil jam 19.30'
                    }
                    className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">
                    Metode Pembayaran
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {PAYMENT_METHODS.map((pm) => (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => {
                          setPaymentMethod(pm.id);
                          if (pm.id === 'CASH') setPaymentProof(null);
                        }}
                        className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                          paymentMethod === pm.id
                            ? 'border-orange-600 bg-orange-50 text-orange-700'
                            : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                        }`}
                      >
                        {pm.label}
                      </button>
                    ))}
                  </div>

                  {paymentMethod === 'QRIS' && (
                    <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-zinc-700">
                      <p className="font-bold text-zinc-900">QRIS Warung Seblak</p>
                      <p className="mt-0.5 text-[11px] text-zinc-600">
                        Scan QRIS berikut lalu lampirkan bukti bayar (bisa juga diunggah di halaman Lacak Pesanan).
                      </p>
                      <img
                        src="/qris-warung.png"
                        alt="QRIS Warung Seblak"
                        className="mx-auto mt-2.5 h-36 w-36 rounded-lg border border-zinc-200 bg-white object-contain p-1.5"
                      />
                    </div>
                  )}

                  {paymentMethod === 'EWALLET' && (
                    <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-zinc-700">
                      <p className="font-bold text-zinc-900">GoPay / OVO / DANA / ShopeePay</p>
                      <p className="mt-1 font-mono text-xs font-bold text-zinc-900">08xx-xxxx-xxxx</p>
                      <p className="text-[11px] text-zinc-600">a.n. Warung Seblak</p>
                    </div>
                  )}

                  {paymentMethod === 'BANK_TRANSFER' && (
                    <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-zinc-700">
                      <p className="font-bold text-zinc-900">Transfer Bank</p>
                      <p className="mt-1 text-xs">
                        <strong>BCA:</strong> <span className="font-mono font-bold">1234567890</span> (a.n. Warung Seblak)
                      </p>
                      <p className="mt-0.5 text-xs">
                        <strong>BRI:</strong> <span className="font-mono font-bold">0987654321</span> (a.n. Warung Seblak)
                      </p>
                    </div>
                  )}

                  {isNonCash && (
                    <div className="mt-2.5">
                      <label className="mb-1 block text-xs font-medium text-zinc-700">
                        Bukti Pembayaran (Opsional saat checkout)
                      </label>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => setPaymentProof(e.target.files?.[0] || null)}
                        className="w-full rounded-xl border border-zinc-200 px-3 py-1.5 text-xs text-zinc-600 file:mr-2.5 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-zinc-700 hover:file:bg-zinc-200"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">
                    Catatan Pesanan Keseluruhan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={orderNote}
                    onChange={(e) => setOrderNote(e.target.value)}
                    placeholder="Contoh: Pesanan rombongan kantor"
                    className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-orange-500"
                  />
                </div>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
              {errorMsg}
            </div>
          )}

          {items.length > 0 && (
            <div className="mt-auto border-t border-zinc-100 pt-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-600">Perkiraan Total</span>
                <span className="text-lg font-extrabold text-zinc-900">
                  {formatRupiah(estimatedTotal)}
                </span>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-orange-600 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-orange-700 disabled:opacity-60"
              >
                {submitting ? 'Memproses Pesanan...' : 'Buat Pesanan & Dapatkan Kode'}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}