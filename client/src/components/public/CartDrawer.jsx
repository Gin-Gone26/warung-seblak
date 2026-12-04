import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { getAssetUrl, publicApi } from '../../services/api';
import { formatBroth, formatOrderType, formatRupiah, formatToppingsSummary } from '../../utils/format';

const DEFAULT_PAYMENT_CONFIG = {
  adminWaNumber: '',
  qrisEnabled: true,
  qrisLabel: 'QRIS Warung Seblak',
  qrisImageUrl: '',
  ewalletEnabled: false,
  ewalletInfo: '',
  bankTransferEnabled: false,
  bankTransferInfo: '',
};

const PAYMENT_METHOD_LABELS = {
  CASH: 'Tunai / Kasir',
  QRIS: 'QRIS',
  EWALLET: 'E-Wallet',
  BANK_TRANSFER: 'Transfer Bank',
};

function normalizeWaPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

function buildAdminWhatsAppUrl({
  adminWaNumber,
  order,
  cartItems,
  customerName,
  orderType,
  tableOrAddress,
  paymentMethod,
  hasProof,
  orderNote,
}) {
  const cleanPhone = normalizeWaPhone(adminWaNumber);
  if (!cleanPhone) return '';

  const itemLines = cartItems.map((item) => {
    const topText = formatToppingsSummary(item.toppings_detail || []);
    const toppingPart = topText ? ` + ${topText}` : ' (Tanpa topping tambahan)';
    const notePart = item.item_note ? `\n   Catatan: ${item.item_note}` : '';
    return `• ${item.quantity}x *${item.menu_name}* — ${formatBroth(item.broth_type)}, Lv.${item.spicy_level}${toppingPart}${notePart}`;
  });

  const payLabel = PAYMENT_METHOD_LABELS[paymentMethod] || paymentMethod;
  const proofStatus =
    paymentMethod === 'CASH'
      ? 'Bayar di tempat/kasir'
      : hasProof
        ? 'Bukti bayar terlampir'
        : 'Bukti bayar menyusul';

  const trackLink = `${window.location.origin}/track/${order.order_code}`;

  const lines = [
    `Halo Admin *Warung Seblak*, ada pesanan baru masuk:`,
    ``,
    `Kode Pesanan: *${order.order_code}*`,
    `Nama: *${customerName}*`,
    `Tipe: ${formatOrderType(orderType)}${tableOrAddress ? ` — ${tableOrAddress}` : ''}`,
    `Pembayaran: ${payLabel} (${proofStatus})`,
    ``,
    `*Rincian Pesanan:*`,
    ...itemLines,
    ``,
    `*Total Bayar: ${formatRupiah(order.total_price)}*`,
  ];

  if (orderNote) {
    lines.push(`Catatan Order: ${orderNote}`);
  }

  lines.push(``, `Lacak Pesanan: ${trackLink}`);

  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export default function CartDrawer({ open, onClose }) {
  const { items, estimatedTotal, updateQuantity, removeItem, clearCart, saveOrderCode } = useCart();
  const navigate = useNavigate();

  const [paymentConfig, setPaymentConfig] = useState(DEFAULT_PAYMENT_CONFIG);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderType, setOrderType] = useState('takeaway');
  const [tableOrAddress, setTableOrAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [paymentProof, setPaymentProof] = useState(null);
  const [orderNote, setOrderNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [downloadingQris, setDownloadingQris] = useState(false);
  const [qrisLoadError, setQrisLoadError] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    let active = true;
    publicApi
      .getPaymentSettings()
      .then((res) => {
        if (!active || !res?.settings) return;
        const nextCfg = { ...DEFAULT_PAYMENT_CONFIG, ...res.settings };
        setPaymentConfig(nextCfg);
        setQrisLoadError(false);
      })
      .catch(() => {
        // Gunakan konfigurasi default bila gagal memuat
      });
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const availableMethods = [
    { id: 'CASH', label: 'Tunai / Kasir', enabled: true },
    { id: 'QRIS', label: 'QRIS', enabled: Boolean(paymentConfig.qrisEnabled) },
    { id: 'EWALLET', label: 'E-Wallet', enabled: Boolean(paymentConfig.ewalletEnabled) },
    {
      id: 'BANK_TRANSFER',
      label: 'Transfer Bank',
      enabled: Boolean(paymentConfig.bankTransferEnabled),
    },
  ].filter((m) => m.enabled);

  const activePaymentMethod = availableMethods.some((m) => m.id === paymentMethod)
    ? paymentMethod
    : 'CASH';

  const isNonCash = activePaymentMethod !== 'CASH';
  const qrisSrc = getAssetUrl(paymentConfig.qrisImageUrl);

  async function handleDownloadQris() {
    if (!qrisSrc) return;
    setErrorMsg('');
    setDownloadingQris(true);
    try {
      const response = await fetch(qrisSrc);
      if (!response.ok) {
        throw new Error('Gagal mengambil file gambar QRIS.');
      }
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = 'qris-warung-seblak.png';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch (err) {
      setErrorMsg(err.message || 'Gagal mengunduh QRIS.');
    } finally {
      setDownloadingQris(false);
    }
  }

  async function handleCheckout(e) {
    e.preventDefault();
    setErrorMsg('');

    if (items.length === 0) {
      setErrorMsg('Keranjang masih kosong.');
      return;
    }

    if (isNonCash && !paymentProof) {
      const methodLabel = PAYMENT_METHOD_LABELS[activePaymentMethod] || activePaymentMethod;
      setErrorMsg(`Bukti pembayaran wajib diunggah untuk metode ${methodLabel}.`);
      return;
    }

    setSubmitting(true);
    try {
      const snapshotItems = [...items];
      const normalizedItems = snapshotItems.map((item) => ({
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
        formData.append('payment_method', activePaymentMethod);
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
          payment_method: activePaymentMethod,
          order_note: orderNote.trim(),
          items: normalizedItems,
        };
      }

      const res = await publicApi.createOrder(payload);

      const waUrl = buildAdminWhatsAppUrl({
        adminWaNumber: paymentConfig.adminWaNumber,
        order: res.order,
        cartItems: snapshotItems,
        customerName: customerName.trim(),
        orderType,
        tableOrAddress: tableOrAddress.trim(),
        paymentMethod: activePaymentMethod,
        hasProof: Boolean(isNonCash && paymentProof),
        orderNote: orderNote.trim(),
      });

      saveOrderCode(res.order);
      clearCart();
      setPaymentProof(null);
      onClose();

      if (waUrl) {
        window.open(waUrl, '_blank', 'noopener,noreferrer');
      }

      navigate(`/track/${res.order.order_code}`, {
        state: { justCreated: true, order: res.order, waUrl },
      });
    } catch (err) {
      setErrorMsg(err.message || 'Gagal mengirim pesanan');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60">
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
                          <p className="mt-0.5 text-xs font-medium text-orange-700">
                            + {toppingText}
                          </p>
                        )}
                        {item.item_note && (
                          <p className="mt-0.5 text-[11px] italic text-zinc-500">
                            Catatan: &ldquo;{item.item_note}&rdquo;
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
                  <label className="mb-1 block text-xs font-medium text-zinc-700">
                    Nama Pemesan *
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Contoh: Rina"
                    className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-orange-600"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">
                    No. WhatsApp *
                  </label>
                  <input
                    type="tel"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="Contoh: 08123456789"
                    className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-orange-600"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">
                    Tipe Pesanan
                  </label>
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
                    className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-orange-600"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">
                    Metode Pembayaran
                  </label>
                  <div
                    className={`grid gap-1.5 ${
                      availableMethods.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                    }`}
                  >
                    {availableMethods.map((pm) => (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => {
                          setPaymentMethod(pm.id);
                          setErrorMsg('');
                          if (pm.id === 'CASH') setPaymentProof(null);
                        }}
                        className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                          activePaymentMethod === pm.id
                            ? 'border-orange-600 bg-orange-50 text-orange-700'
                            : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                        }`}
                      >
                        {pm.label}
                      </button>
                    ))}
                  </div>

                  {activePaymentMethod === 'QRIS' && (
                    <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-zinc-700">
                      <p className="font-bold text-zinc-900">
                        {paymentConfig.qrisLabel || 'QRIS Warung Seblak'}
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-600">
                        Unduh gambar QRIS lalu unggah/scan di aplikasi e-wallet atau bank mobile
                        kamu, kemudian lampirkan bukti bayar.
                      </p>

                      {qrisSrc && !qrisLoadError ? (
                        <>
                          <img
                            src={qrisSrc}
                            alt="QRIS Warung Seblak"
                            onError={() => setQrisLoadError(true)}
                            className="qris-frame mx-auto mt-2.5 h-40 w-40 rounded-lg border border-zinc-200 object-contain p-1.5"
                          />
                          <button
                            type="button"
                            disabled={downloadingQris}
                            onClick={handleDownloadQris}
                            className="mt-2.5 w-full rounded-xl border border-orange-300 bg-white px-3 py-2 text-xs font-bold text-orange-700 transition hover:bg-orange-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {downloadingQris ? 'Mengunduh QRIS...' : 'Unduh QRIS'}
                          </button>
                        </>
                      ) : (
                        <div className="mt-2.5 rounded-lg border border-dashed border-amber-300 bg-white px-3 py-4 text-center text-[11px] text-zinc-500">
                          QRIS belum diunggah oleh admin.
                        </div>
                      )}
                    </div>
                  )}

                  {activePaymentMethod === 'EWALLET' && paymentConfig.ewalletEnabled && (
                    <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-zinc-700">
                      <p className="font-bold text-zinc-900">E-Wallet</p>
                      <p className="mt-1 whitespace-pre-line text-xs text-zinc-700">
                        {paymentConfig.ewalletInfo}
                      </p>
                    </div>
                  )}

                  {activePaymentMethod === 'BANK_TRANSFER' && paymentConfig.bankTransferEnabled && (
                    <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-zinc-700">
                      <p className="font-bold text-zinc-900">Transfer Bank</p>
                      <p className="mt-1 whitespace-pre-line text-xs text-zinc-700">
                        {paymentConfig.bankTransferInfo}
                      </p>
                    </div>
                  )}

                  {isNonCash && (
                    <div className="mt-2.5">
                      <label className="mb-1 block text-xs font-semibold text-zinc-800">
                        Bukti Pembayaran *
                      </label>
                      <input
                        type="file"
                        required
                        accept="image/*"
                        onChange={(e) => {
                          setPaymentProof(e.target.files?.[0] || null);
                          setErrorMsg('');
                        }}
                        className="w-full rounded-xl border border-zinc-300 px-3 py-1.5 text-xs text-zinc-600 file:mr-2.5 file:rounded-lg file:border-0 file:bg-orange-50 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-orange-700 hover:file:bg-orange-100"
                      />
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Wajib unggah foto/screenshot bukti pembayaran sebelum mengirim pesanan.
                      </p>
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
                    className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-orange-600"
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
                {submitting ? 'Memproses Pesanan...' : 'Buat Pesanan & Kirim ke WA Admin'}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}