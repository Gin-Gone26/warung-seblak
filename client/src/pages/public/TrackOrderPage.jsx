import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { publicApi } from '../../services/api';
import {
  formatBroth,
  formatOrderType,
  formatRupiah,
  formatStatus,
  formatToppingsSummary,
  parseToppingsSnapshot,
} from '../../utils/format';

const STEPS = ['PENDING', 'COOKING', 'READY', 'ON_DELIVERY', 'COMPLETED'];

export default function TrackOrderPage() {
  const { code: paramCode } = useParams();
  const navigate = useNavigate();
  const { recentCodes } = useCart();

  const [inputCode, setInputCode] = useState(paramCode || '');
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const fetchOrder = useCallback(async (targetCode) => {
    const clean = String(targetCode || '').trim().toUpperCase();
    if (!clean) return;

    setLoading(true);
    setErrorMsg('');
    try {
      const res = await publicApi.trackOrder(clean);
      setOrder(res.order);
    } catch (err) {
      setOrder(null);
      setErrorMsg(err.message || 'Pesanan tidak ditemukan');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (paramCode) {
      setInputCode(paramCode.toUpperCase());
      fetchOrder(paramCode);
    }
  }, [paramCode, fetchOrder]);

  function handleSearch(e) {
    e.preventDefault();
    const clean = inputCode.trim().toUpperCase();
    if (!clean) return;
    navigate(`/track/${clean}`);
    fetchOrder(clean);
  }

  const statusMeta = order ? formatStatus(order.status) : null;
  const activeStepIndex = order ? STEPS.indexOf(order.status) : -1;

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:py-8">
      <h1 className="text-xl font-extrabold text-zinc-900 sm:text-2xl">Lacak Status Pesanan</h1>
      <p className="mt-1 text-xs text-zinc-600 sm:text-sm">
        Masukkan kode unik pesananmu (contoh:{' '}
        <span className="font-mono font-semibold">SBK-1566XR</span>) untuk melihat posisi pesanan
        saat ini.
      </p>

      <form onSubmit={handleSearch} className="mt-4 flex flex-col gap-2 sm:mt-5 sm:flex-row">
        <input
          type="text"
          value={inputCode}
          onChange={(e) => setInputCode(e.target.value.toUpperCase())}
          placeholder="Masukkan kode pesanan (mis. SBK-1566XR)"
          className="min-w-0 flex-1 rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 font-mono text-sm font-semibold uppercase outline-none focus:border-orange-500 sm:px-4"
        />
        <button
          type="submit"
          className="min-h-[44px] shrink-0 rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-orange-700"
        >
          Lacak
        </button>
      </form>

      {recentCodes.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 sm:gap-2">
          <span className="w-full text-xs text-zinc-500 sm:w-auto">
            Kode terakhir di perangkat ini:
          </span>
          {recentCodes.map((c) => (
            <button
              key={c.order_code}
              type="button"
              onClick={() => {
                setInputCode(c.order_code);
                navigate(`/track/${c.order_code}`);
                fetchOrder(c.order_code);
              }}
              className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-zinc-800 hover:border-orange-400"
            >
              {c.order_code}
            </button>
          ))}
        </div>
      )}

      {loading && (
        <div className="mt-6 rounded-2xl border border-zinc-200 bg-white p-6 text-center text-sm text-zinc-500">
          Mencari status pesanan...
        </div>
      )}

      {errorMsg && !loading && (
        <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700">
          {errorMsg}
        </div>
      )}

      {order && !loading && (
        <div className="mt-6 space-y-5 rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs sm:p-6">
          <div className="flex flex-col gap-3 border-b border-zinc-100 pb-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs text-zinc-500">Kode Pesanan</p>
              <p className="font-mono text-lg font-extrabold text-zinc-900 sm:text-xl">
                {order.order_code}
              </p>
              <p className="mt-0.5 text-xs text-zinc-600">
                Pemesan: <strong>{order.customer_name}</strong> ·{' '}
                {formatOrderType(order.order_type)}
                {order.table_or_address ? ` (${order.table_or_address})` : ''}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 sm:justify-end">
              <span
                className={`rounded-full border px-3 py-1 text-xs font-bold ${statusMeta.tone}`}
              >
                {statusMeta.label}
              </span>
              <button
                type="button"
                onClick={() => fetchOrder(order.order_code)}
                className="min-h-[36px] shrink-0 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
              >
                Refresh
              </button>
            </div>
          </div>

          {order.status !== 'CANCELLED' ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {STEPS.map((step, idx) => {
                const done = activeStepIndex >= idx;
                const isLastOddOnMobile = idx === STEPS.length - 1;
                return (
                  <div
                    key={step}
                    className={`rounded-xl border px-2.5 py-2.5 text-center text-xs font-semibold ${
                      isLastOddOnMobile ? 'col-span-2 sm:col-span-1' : ''
                    } ${
                      done
                        ? 'border-orange-500 bg-orange-50 text-orange-800'
                        : 'border-zinc-100 bg-zinc-50 text-zinc-400'
                    }`}
                  >
                    {formatStatus(step).label}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
              Pesanan dibatalkan{order.admin_note ? `: ${order.admin_note}` : '.'}
            </div>
          )}

          {order.admin_note && order.status !== 'CANCELLED' && (
            <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
              <strong>Catatan Warung:</strong> {order.admin_note}
            </div>
          )}

          <div>
            <h2 className="mb-2.5 text-sm font-bold text-zinc-900">Rincian Mangkuk / Item</h2>
            <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-100">
              {(order.items || []).map((item) => {
                const tops = parseToppingsSnapshot(item.toppings_snapshot);
                const toppingText = formatToppingsSummary(tops);
                return (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-3 p-3.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-zinc-900">
                        {item.quantity}x {item.menu_name}
                      </p>
                      <p className="text-zinc-600">
                        {formatBroth(item.broth_type)} · Level {item.spicy_level}
                      </p>
                      {toppingText && (
                        <p className="mt-0.5 text-orange-700">Bahan: {toppingText}</p>
                      )}
                      {item.item_note && (
                        <p className="mt-0.5 italic text-zinc-500">Catatan: {item.item_note}</p>
                      )}
                    </div>
                    <span className="shrink-0 font-bold text-zinc-900">
                      {formatRupiah(item.subtotal)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-zinc-100 pt-4">
            <span className="text-sm font-semibold text-zinc-600">Total Pembayaran</span>
            <span className="text-lg font-extrabold text-zinc-900">
              {formatRupiah(order.total_price)}
            </span>
          </div>
        </div>
      )}
    </main>
  );
}