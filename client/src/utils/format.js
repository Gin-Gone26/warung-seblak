export function formatRupiah(amount) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number(amount || 0));
}

export function formatBroth(broth) {
  const map = {
    original: 'Kuah Original',
    kencur_ekstra: 'Kencur Ekstra',
    pedas_manis: 'Pedas Manis',
  };
  return map[broth] || broth;
}

export function formatOrderType(type) {
  const map = {
    dine_in: 'Makan di Tempat (Dine-in)',
    takeaway: 'Ambil Sendiri (Takeaway)',
    delivery: 'Diantar (Delivery)',
  };
  return map[type] || type;
}

export function formatStatus(status) {
  const map = {
    PENDING: { label: 'Menunggu Konfirmasi', tone: 'bg-amber-100 text-amber-800 border-amber-200' },
    COOKING: { label: 'Sedang Dimasak', tone: 'bg-orange-100 text-orange-800 border-orange-200' },
    READY: { label: 'Siap Diambil', tone: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
    ON_DELIVERY: { label: 'Sedang Diantar', tone: 'bg-sky-100 text-sky-800 border-sky-200' },
    COMPLETED: { label: 'Selesai', tone: 'bg-zinc-100 text-zinc-700 border-zinc-200' },
    CANCELLED: { label: 'Dibatalkan', tone: 'bg-red-100 text-red-800 border-red-200' },
  };
  return map[status] || { label: status, tone: 'bg-zinc-100 text-zinc-700 border-zinc-200' };
}

export function parseToppingsSnapshot(snapshot) {
  if (!snapshot) return [];
  if (Array.isArray(snapshot)) return snapshot;
  try {
    return JSON.parse(snapshot);
  } catch {
    return [];
  }
}

export function formatToppingsSummary(toppingsList = []) {
  return toppingsList
    .map((t) => {
      const qty = Number(t.quantity || 1);
      return qty > 1 ? `${qty}x ${t.name}` : t.name;
    })
    .join(', ');
}