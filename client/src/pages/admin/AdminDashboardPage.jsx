import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ThemeToggle from '../../components/common/ThemeToggle';
import { adminApi, getAssetUrl } from '../../services/api';
import {
  formatBroth,
  formatOrderType,
  formatRupiah,
  formatStatus,
  formatToppingsSummary,
  parseToppingsSnapshot,
} from '../../utils/format';

const STATUS_FILTERS = ['ALL', 'PENDING', 'COOKING', 'READY', 'ON_DELIVERY', 'COMPLETED', 'CANCELLED'];
const NEXT_STATUS_OPTIONS = ['PENDING', 'COOKING', 'READY', 'ON_DELIVERY', 'COMPLETED', 'CANCELLED'];
const PAYMENT_STATUS_OPTIONS = ['UNPAID', 'WAITING_VERIFICATION', 'PAID', 'REJECTED'];
const RECAP_PERIODS = [
  { id: 'daily', label: 'Per Hari' },
  { id: 'weekly', label: 'Per Minggu' },
  { id: 'monthly', label: 'Per Bulan' },
  { id: 'yearly', label: 'Per Tahun' },
];
const TOPPING_CATEGORIES = [
  'Kerupuk & Mie',
  'Ceker & Tulang',
  'Bakso, Aci & Frozen',
  'Sayuran & Jamur',
  'Protein & Lainnya',
];

const PAYMENT_METHOD_LABELS = {
  CASH: 'Tunai / Kasir',
  QRIS: 'QRIS',
  EWALLET: 'E-Wallet',
  BANK_TRANSFER: 'Transfer Bank',
};

const PAYMENT_STATUS_META = {
  UNPAID: {
    label: 'Belum Bayar',
    tone: 'border-zinc-200 bg-zinc-100 text-zinc-700',
  },
  WAITING_VERIFICATION: {
    label: 'Menunggu Verifikasi',
    tone: 'border-amber-300 bg-amber-50 text-amber-800',
  },
  PAID: {
    label: 'Lunas / Terverifikasi',
    tone: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  },
  REJECTED: {
    label: 'Bukti Ditolak',
    tone: 'border-red-300 bg-red-50 text-red-700',
  },
};

function escapeCsvValue(val) {
  const str = String(val ?? '');
  if (str.includes('"') || str.includes(',') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatPercent(part, total) {
  const numPart = Number(part) || 0;
  const numTotal = Number(total) || 0;
  if (numTotal <= 0 || numPart <= 0) return '0%';
  const pct = (numPart / numTotal) * 100;
  return `${pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)}%`;
}

function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [880, 1174.66];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.14);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.14);
      osc.stop(ctx.currentTime + idx * 0.14 + 0.3);
    });
  } catch {
    // Abaikan jika browser memblokir autoplay audio sebelum interaksi pengguna
  }
}

export default function AdminDashboardPage() {
  const navigate = useNavigate();
  const token = localStorage.getItem('seblak_admin_token');

  const [tab, setTab] = useState('orders');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [orders, setOrders] = useState([]);
  const [menus, setMenus] = useState([]);
  const [toppings, setToppings] = useState([]);
  const [stockDrafts, setStockDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // State Rekap Pemasukan
  const [recapPeriod, setRecapPeriod] = useState('daily');
  const [recapOnlyPaid, setRecapOnlyPaid] = useState(false);
  const [recapStartDate, setRecapStartDate] = useState('');
  const [recapEndDate, setRecapEndDate] = useState('');
  const [recapData, setRecapData] = useState({
    summary: { totalRevenue: 0, totalOrders: 0, averageOrderValue: 0 },
    byPayment: {},
    breakdown: [],
  });

  // State Modal Unduh Rekapan
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState('csv'); // 'csv' | 'pdf'
  const [exportPeriod, setExportPeriod] = useState('daily');
  const [exportStartDate, setExportStartDate] = useState('');
  const [exportEndDate, setExportEndDate] = useState('');
  const [exportOnlyPaid, setExportOnlyPaid] = useState(false);
  const [exporting, setExporting] = useState(false);

  // State Notifikasi Pesanan Baru
  const [soundEnabled, setSoundEnabled] = useState(() => {
    const saved = localStorage.getItem('seblak_admin_sound');
    return saved === null ? true : saved === 'true';
  });
  const [newOrderAlert, setNewOrderAlert] = useState(null);
  const knownOrderIdsRef = useRef(null);
  const soundEnabledRef = useRef(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    localStorage.setItem('seblak_admin_sound', String(soundEnabled));
  }, [soundEnabled]);

  // Pengaturan Pembayaran & Nomor WA Admin
  const [paymentSettings, setPaymentSettings] = useState({
    adminWaNumber: '',
    qrisEnabled: true,
    qrisLabel: 'QRIS Warung Seblak',
    qrisImageUrl: '',
    ewalletEnabled: false,
    ewalletInfo: '',
    bankTransferEnabled: false,
    bankTransferInfo: '',
  });
  const [qrisFile, setQrisFile] = useState(null);
  const [savingPayment, setSavingPayment] = useState(false);

  // Modal Tambah Menu
  const [showAddMenuModal, setShowAddMenuModal] = useState(false);
  const [newMenuName, setNewMenuName] = useState('');
  const [newMenuDesc, setNewMenuDesc] = useState('');
  const [newMenuPrice, setNewMenuPrice] = useState('');
  const [newMenuImage, setNewMenuImage] = useState(null);

  // Modal Tambah Bahan Prasmanan
  const [showAddToppingModal, setShowAddToppingModal] = useState(false);
  const [newToppingName, setNewToppingName] = useState('');
  const [newToppingCategory, setNewToppingCategory] = useState(TOPPING_CATEGORIES[0]);
  const [newToppingPrice, setNewToppingPrice] = useState('');
  const [newToppingStock, setNewToppingStock] = useState('');
  const [newToppingDailyStock, setNewToppingDailyStock] = useState('');
  const [newToppingImage, setNewToppingImage] = useState(null);

  // Modal Edit Menu
  const [editingMenu, setEditingMenu] = useState(null);
  const [editMenuName, setEditMenuName] = useState('');
  const [editMenuDesc, setEditMenuDesc] = useState('');
  const [editMenuPrice, setEditMenuPrice] = useState('');
  const [editMenuImage, setEditMenuImage] = useState(null);

  // Modal Edit Bahan Prasmanan
  const [editingTopping, setEditingTopping] = useState(null);
  const [editToppingName, setEditToppingName] = useState('');
  const [editToppingCategory, setEditToppingCategory] = useState(TOPPING_CATEGORIES[0]);
  const [editToppingPrice, setEditToppingPrice] = useState('');
  const [editToppingStock, setEditToppingStock] = useState('');
  const [editToppingDailyStock, setEditToppingDailyStock] = useState('');
  const [editToppingImage, setEditToppingImage] = useState(null);

  useEffect(() => {
    if (!token) {
      navigate('/admin');
    }
  }, [token, navigate]);

  const loadOrders = useCallback(
    async ({ silent = false } = {}) => {
      if (!token) return;
      if (!silent) {
        setLoading(true);
        setErrorMsg('');
      }
      try {
        const data = await adminApi.getOrders(token, statusFilter);
        const rawOrders = data.orders || [];
        const visibleOrders =
          statusFilter === 'ALL'
            ? rawOrders.filter((o) => o.status !== 'COMPLETED')
            : rawOrders;

        setOrders(visibleOrders);

        if (statusFilter === 'ALL' || statusFilter === 'PENDING') {
          const currentIds = new Set(visibleOrders.map((o) => o.id));
          if (knownOrderIdsRef.current !== null) {
            const newlyArrived = visibleOrders.filter(
              (o) => !knownOrderIdsRef.current.has(o.id) && o.status === 'PENDING'
            );
            if (newlyArrived.length > 0) {
              setNewOrderAlert({
                count: newlyArrived.length,
                latest: newlyArrived[0],
              });
              if (soundEnabledRef.current) {
                playNotificationChime();
              }
            }
          }
          knownOrderIdsRef.current = currentIds;
        }
      } catch (err) {
        if (err.message.toLowerCase().includes('token')) {
          localStorage.removeItem('seblak_admin_token');
          navigate('/admin');
        } else if (!silent) {
          setErrorMsg(err.message || 'Gagal memuat pesanan');
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [token, statusFilter, navigate]
  );

  const loadRecap = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await adminApi.getRecap(
        token,
        recapPeriod,
        recapOnlyPaid,
        recapStartDate,
        recapEndDate
      );
      setRecapData({
        summary: data.summary || { totalRevenue: 0, totalOrders: 0, averageOrderValue: 0 },
        byPayment: data.byPayment || {},
        breakdown: data.breakdown || [],
      });
    } catch (err) {
      setErrorMsg(err.message || 'Gagal memuat rekap pemasukan');
    } finally {
      setLoading(false);
    }
  }, [token, recapPeriod, recapOnlyPaid, recapStartDate, recapEndDate]);

  useEffect(() => {
    if (!token) return undefined;
    const intervalId = setInterval(() => {
      loadOrders({ silent: true });
    }, 10000);
    return () => clearInterval(intervalId);
  }, [token, loadOrders]);

  const pendingCount = orders.filter((o) => o.status === 'PENDING').length;
  useEffect(() => {
    if (pendingCount > 0) {
      document.title = `(${pendingCount}) Pesanan Baru - Admin Warung Seblak`;
    } else {
      document.title = 'Dashboard Admin - Warung Seblak';
    }
    return () => {
      document.title = 'Warung Seblak';
    };
  }, [pendingCount]);

  const loadCatalog = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await adminApi.getCatalog(token);
      setMenus(data.menus || []);
      const loadedToppings = data.toppings || [];
      setToppings(loadedToppings);
      const initialDrafts = {};
      for (const t of loadedToppings) {
        initialDrafts[t.id] = {
          stock: String(t.stock ?? 0),
          daily_stock: String(t.daily_stock ?? 0),
        };
      }
      setStockDrafts(initialDrafts);
    } catch (err) {
      setErrorMsg(err.message || 'Gagal memuat katalog');
    } finally {
      setLoading(false);
    }
  }, [token]);

  const loadPaymentSettings = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await adminApi.getPaymentSettings(token);
      if (res?.settings) {
        setPaymentSettings((prev) => ({ ...prev, ...res.settings }));
      }
    } catch (err) {
      setErrorMsg(err.message || 'Gagal memuat pengaturan pembayaran');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (tab === 'orders') {
      loadOrders();
    } else if (tab === 'recap') {
      loadRecap();
    } else if (tab === 'catalog') {
      loadCatalog();
    } else if (tab === 'payment') {
      loadPaymentSettings();
    }
  }, [tab, loadOrders, loadRecap, loadCatalog, loadPaymentSettings]);

  function selectTab(nextTab) {
    setTab(nextTab);
    setMobileMenuOpen(false);
  }

  function openExportModal(format) {
    setErrorMsg('');
    setExportFormat(format);
    setExportPeriod(recapPeriod);
    setExportStartDate(recapStartDate);
    setExportEndDate(recapEndDate);
    setExportOnlyPaid(recapOnlyPaid);
    setExportModalOpen(true);
  }

  function buildCsvFromData(data, { period, startDate, endDate, onlyPaid }) {
    const periodLabel = RECAP_PERIODS.find((p) => p.id === period)?.label || 'Per Hari';
    const dateRangeLabel =
      startDate || endDate
        ? `${startDate || 'Awal'} s/d ${endDate || 'Sekarang'}`
        : 'Semua Tanggal';
    const paymentFilterLabel = onlyPaid
      ? 'Hanya Pesanan Selesai & Lunas (PAID)'
      : 'Semua Pesanan Selesai (COMPLETED)';

    const totalRevenue = Number(data.summary?.totalRevenue) || 0;
    const totalOrders = Number(data.summary?.totalOrders) || 0;
    const avgOrder = Number(data.summary?.averageOrderValue) || 0;
    const breakdownRows = data.breakdown || [];

    const rows = [
      ['WARUNG SEBLAK — LAPORAN REKAP PEMASUKAN'],
      ['Kelompok Periode', periodLabel],
      ['Rentang Tanggal', dateRangeLabel],
      ['Filter Pembayaran', paymentFilterLabel],
      ['Tanggal Cetak / Unduh', new Date().toLocaleString('id-ID')],
      [],
      ['1. RINGKASAN EKSEKUTIF'],
      ['Metrik', 'Nilai'],
      ['Total Pemasukan (Rp)', totalRevenue],
      ['Total Pesanan Selesai', `${totalOrders} order`],
      ['Rata-rata per Order (Rp)', avgOrder],
      [],
      ['2. RINCIAN PER METODE PEMBAYARAN'],
      ['Metode Pembayaran', 'Jumlah Order', 'Total Pemasukan (Rp)', 'Porsi Pemasukan'],
      ...Object.keys(PAYMENT_METHOD_LABELS).map((methodKey) => {
        const stats = data.byPayment?.[methodKey] || { count: 0, revenue: 0 };
        const rev = Number(stats.revenue) || 0;
        return [
          PAYMENT_METHOD_LABELS[methodKey],
          Number(stats.count) || 0,
          rev,
          formatPercent(rev, totalRevenue),
        ];
      }),
      [],
      [`3. REKAP RINCIAN (${periodLabel.toUpperCase()})`],
      ['Periode', 'Jumlah Order', 'Total Pemasukan (Rp)'],
      ...(breakdownRows.length > 0
        ? breakdownRows.map((r) => [
            r.label,
            Number(r.orderCount) || 0,
            Number(r.revenue) || 0,
          ])
        : [['Belum ada transaksi selesai pada periode/rentang ini', 0, 0]]),
      ['TOTAL KESELURUHAN', totalOrders, totalRevenue],
    ];

    return (
      '\uFEFF' + rows.map((row) => row.map((cell) => escapeCsvValue(cell)).join(',')).join('\r\n')
    );
  }

  function openFormattedPdfPrint(data, { period, startDate, endDate, onlyPaid }) {
    const periodLabel = RECAP_PERIODS.find((p) => p.id === period)?.label || 'Per Hari';
    const dateRangeLabel =
      startDate || endDate
        ? `${startDate || 'Awal'} s/d ${endDate || 'Sekarang'}`
        : 'Semua Tanggal';
    const paymentFilterLabel = onlyPaid
      ? 'Hanya Lunas (PAID)'
      : 'Semua Pesanan Selesai (COMPLETED)';

    const totalRevenue = Number(data.summary?.totalRevenue) || 0;
    const totalOrders = Number(data.summary?.totalOrders) || 0;
    const avgOrder = Number(data.summary?.averageOrderValue) || 0;
    const breakdownRows = data.breakdown || [];
    const printedAt = new Date().toLocaleString('id-ID');

    const paymentRowsHtml = Object.keys(PAYMENT_METHOD_LABELS)
      .map((methodKey) => {
        const stats = data.byPayment?.[methodKey] || { count: 0, revenue: 0 };
        const rev = Number(stats.revenue) || 0;
        const cnt = Number(stats.count) || 0;
        return `
          <tr>
            <td>${escapeHtml(PAYMENT_METHOD_LABELS[methodKey])}</td>
            <td class="num-center">${cnt} order</td>
            <td class="num-center">${escapeHtml(formatPercent(rev, totalRevenue))}</td>
            <td class="num-right bold">${escapeHtml(formatRupiah(rev))}</td>
          </tr>
        `;
      })
      .join('');

    const breakdownRowsHtml =
      breakdownRows.length > 0
        ? breakdownRows
            .map(
              (r) => `
          <tr>
            <td>${escapeHtml(r.label)}</td>
            <td class="num-center">${Number(r.orderCount) || 0} order</td>
            <td class="num-right bold">${escapeHtml(formatRupiah(Number(r.revenue) || 0))}</td>
          </tr>
        `
            )
            .join('')
        : `<tr><td colspan="3" class="empty-row">Belum ada transaksi selesai pada periode atau rentang tanggal ini.</td></tr>`;

    const printWindow = window.open('', '_blank', 'width=960,height=740');
    if (!printWindow) {
      setErrorMsg('Popup diblokir browser. Izinkan popup untuk mencetak / menyimpan PDF.');
      return false;
    }

    printWindow.document.write(`
      <!doctype html>
      <html lang="id">
        <head>
          <meta charset="utf-8" />
          <title>Rekap Pemasukan Warung Seblak — ${escapeHtml(periodLabel)}</title>
          <style>
            @page {
              size: A4 portrait;
              margin: 16mm 14mm 18mm 14mm;
            }
            * {
              box-sizing: border-box;
            }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
              color: #27201c;
              margin: 0;
              padding: 0;
              font-size: 11.5px;
              line-height: 1.45;
              background: #ffffff;
            }
            .doc-header {
              display: flex;
              justify-content: space-between;
              align-items: flex-start;
              border-bottom: 2px solid #b91c1c;
              padding-bottom: 12px;
              margin-bottom: 14px;
            }
            .brand-badge {
              display: inline-block;
              background: #b91c1c;
              color: #ffffff;
              font-weight: 800;
              font-size: 10px;
              letter-spacing: 0.6px;
              padding: 3px 8px;
              border-radius: 5px;
              margin-bottom: 5px;
            }
            h1 {
              margin: 0;
              font-size: 18px;
              font-weight: 800;
              color: #1f1916;
            }
            .doc-sub {
              margin: 2px 0 0;
              font-size: 11px;
              color: #6e5d53;
            }
            .doc-meta-right {
              text-align: right;
              font-size: 10.5px;
              color: #5c4e46;
            }
            .filter-bar {
              display: flex;
              flex-wrap: wrap;
              gap: 8px 18px;
              background: #faf6f0;
              border: 1px solid #e5cbb6;
              border-radius: 8px;
              padding: 9px 12px;
              margin-bottom: 14px;
              font-size: 11px;
            }
            .filter-item strong {
              color: #27201c;
            }
            .summary-grid {
              display: grid;
              grid-template-columns: repeat(3, 1fr);
              gap: 10px;
              margin-bottom: 16px;
            }
            .summary-card {
              border: 1px solid #e5cbb6;
              background: #fffdf9;
              border-radius: 8px;
              padding: 10px 12px;
            }
            .summary-label {
              font-size: 10.5px;
              color: #6e5d53;
              margin: 0 0 4px;
            }
            .summary-value {
              margin: 0;
              font-size: 15px;
              font-weight: 800;
              color: #27201c;
            }
            .summary-value.money {
              color: #15803d;
            }
            .section-title {
              font-size: 12.5px;
              font-weight: 700;
              color: #27201c;
              margin: 16px 0 7px;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              margin-bottom: 12px;
              font-size: 11px;
            }
            thead th {
              background: #f6e6d8;
              color: #27201c;
              font-weight: 700;
              border: 1px solid #dfc3ac;
              padding: 7px 10px;
              text-align: left;
            }
            tbody td {
              border: 1px solid #ead6c5;
              padding: 7px 10px;
              color: #27201c;
            }
            tbody tr:nth-child(even) td {
              background: #fcf9f5;
            }
            tfoot td {
              border: 1px solid #dfc3ac;
              background: #f6e6d8;
              font-weight: 800;
              padding: 8px 10px;
              color: #1f1916;
            }
            .num-center {
              text-align: center;
            }
            .num-right {
              text-align: right;
            }
            .bold {
              font-weight: 700;
            }
            .empty-row {
              text-align: center;
              color: #7c6b60;
              padding: 14px 10px;
            }
            .doc-footer {
              margin-top: 18px;
              padding-top: 8px;
              border-top: 1px solid #e5cbb6;
              display: flex;
              justify-content: space-between;
              font-size: 10px;
              color: #7c6b60;
            }
            .page-num::after {
              content: "Halaman " counter(page) " dari " counter(pages);
            }
          </style>
        </head>
        <body>
          <div class="doc-header">
            <div>
              <span class="brand-badge">WARUNG SEBLAK</span>
              <h1>Laporan Rekap Pemasukan</h1>
              <p class="doc-sub">Rekapitulasi transaksi pesanan selesai &amp; ringkasan pembayaran</p>
            </div>
            <div class="doc-meta-right">
              <div><strong>Dicetak:</strong> ${escapeHtml(printedAt)}</div>
              <div><strong>Format:</strong> PDF / Cetak</div>
            </div>
          </div>

          <div class="filter-bar">
            <div class="filter-item"><strong>Periode:</strong> ${escapeHtml(periodLabel)}</div>
            <div class="filter-item"><strong>Rentang Tanggal:</strong> ${escapeHtml(dateRangeLabel)}</div>
            <div class="filter-item"><strong>Status Bayar:</strong> ${escapeHtml(paymentFilterLabel)}</div>
          </div>

          <div class="summary-grid">
            <div class="summary-card">
              <p class="summary-label">Total Pemasukan</p>
              <p class="summary-value money">${escapeHtml(formatRupiah(totalRevenue))}</p>
            </div>
            <div class="summary-card">
              <p class="summary-label">Pesanan Selesai</p>
              <p class="summary-value">${totalOrders} order</p>
            </div>
            <div class="summary-card">
              <p class="summary-label">Rata-rata per Order</p>
              <p class="summary-value">${escapeHtml(formatRupiah(avgOrder))}</p>
            </div>
          </div>

          <h2 class="section-title">Ringkasan per Metode Pembayaran</h2>
          <table>
            <thead>
              <tr>
                <th>Metode Pembayaran</th>
                <th class="num-center">Jumlah Order</th>
                <th class="num-center">Porsi</th>
                <th class="num-right">Total Pemasukan</th>
              </tr>
            </thead>
            <tbody>${paymentRowsHtml}</tbody>
            <tfoot>
              <tr>
                <td>Total Seluruh Metode</td>
                <td class="num-center">${totalOrders} order</td>
                <td class="num-center">100%</td>
                <td class="num-right">${escapeHtml(formatRupiah(totalRevenue))}</td>
              </tr>
            </tfoot>
          </table>

          <h2 class="section-title">Rincian Rekap (${escapeHtml(periodLabel)})</h2>
          <table>
            <thead>
              <tr>
                <th>Periode</th>
                <th class="num-center">Jumlah Order</th>
                <th class="num-right">Total Pemasukan</th>
              </tr>
            </thead>
            <tbody>${breakdownRowsHtml}</tbody>
            <tfoot>
              <tr>
                <td>Total Keseluruhan</td>
                <td class="num-center">${totalOrders} order</td>
                <td class="num-right">${escapeHtml(formatRupiah(totalRevenue))}</td>
              </tr>
            </tfoot>
          </table>

          <div class="doc-footer">
            <span>Warung Seblak — Dokumen Internal Rekap Pemasukan</span>
            <span class="page-num"></span>
          </div>

          <script>
            window.onload = function () {
              setTimeout(function () {
                window.print();
              }, 120);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
    return true;
  }

  async function handleConfirmExport(e) {
    e.preventDefault();
    if (!token) return;
    setFeedback('');
    setErrorMsg('');
    setExporting(true);

    try {
      const data = await adminApi.getRecap(
        token,
        exportPeriod,
        exportOnlyPaid,
        exportStartDate,
        exportEndDate
      );

      const normalizedData = {
        summary: data.summary || { totalRevenue: 0, totalOrders: 0, averageOrderValue: 0 },
        byPayment: data.byPayment || {},
        breakdown: data.breakdown || [],
      };

      // Sinkronkan filter di halaman utama agar sesuai dengan pilihan unduhan
      setRecapPeriod(exportPeriod);
      setRecapStartDate(exportStartDate);
      setRecapEndDate(exportEndDate);
      setRecapOnlyPaid(exportOnlyPaid);
      setRecapData(normalizedData);

      const datePart =
        exportStartDate && exportEndDate
          ? `${exportStartDate}_sd_${exportEndDate}`
          : exportStartDate
            ? `dari_${exportStartDate}`
            : exportEndDate
              ? `sampai_${exportEndDate}`
              : new Date().toISOString().slice(0, 10);

      if (exportFormat === 'csv') {
        const csvString = buildCsvFromData(normalizedData, {
          period: exportPeriod,
          startDate: exportStartDate,
          endDate: exportEndDate,
          onlyPaid: exportOnlyPaid,
        });
        const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `rekap-warung-seblak-${exportPeriod}-${datePart}.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);

        setExportModalOpen(false);
        setFeedback('Rekapan Excel (CSV) berhasil diunduh dengan format yang dirapikan.');
      } else {
        const opened = openFormattedPdfPrint(normalizedData, {
          period: exportPeriod,
          startDate: exportStartDate,
          endDate: exportEndDate,
          onlyPaid: exportOnlyPaid,
        });
        if (opened) {
          setExportModalOpen(false);
          setFeedback('Pratinjau laporan PDF siap dicetak atau disimpan.');
        }
      }
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menyiapkan rekapan');
    } finally {
      setExporting(false);
    }
  }

  async function handleStatusChange(orderId, nextStatus) {
    setFeedback('');
    setErrorMsg('');
    try {
      await adminApi.updateOrderStatus(token, orderId, { status: nextStatus });
      if (nextStatus === 'COMPLETED') {
        setFeedback(`Pesanan #${orderId} selesai dan dipindahkan ke Rekap Pemasukan.`);
      } else {
        setFeedback(`Status pesanan #${orderId} diubah menjadi ${formatStatus(nextStatus).label}`);
      }
      loadOrders();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handlePaymentStatusChange(orderId, orderCode, nextPaymentStatus) {
    setFeedback('');
    setErrorMsg('');
    try {
      await adminApi.updateOrderPayment(token, orderId, { payment_status: nextPaymentStatus });
      const label = PAYMENT_STATUS_META[nextPaymentStatus]?.label || nextPaymentStatus;
      setFeedback(`Status pembayaran ${orderCode} diubah menjadi ${label}`);
      loadOrders();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleSavePaymentSettings(e) {
    e.preventDefault();
    if (!token) return;
    setFeedback('');
    setErrorMsg('');
    setSavingPayment(true);
    try {
      const formData = new FormData();
      formData.append('adminWaNumber', String(paymentSettings.adminWaNumber || '').trim());
      formData.append('qrisEnabled', String(Boolean(paymentSettings.qrisEnabled)));
      formData.append('qrisLabel', String(paymentSettings.qrisLabel || 'QRIS Warung Seblak').trim());
      formData.append('qrisImageUrl', String(paymentSettings.qrisImageUrl || '').trim());
      formData.append('ewalletEnabled', String(Boolean(paymentSettings.ewalletEnabled)));
      formData.append('ewalletInfo', String(paymentSettings.ewalletInfo || '').trim());
      formData.append('bankTransferEnabled', String(Boolean(paymentSettings.bankTransferEnabled)));
      formData.append('bankTransferInfo', String(paymentSettings.bankTransferInfo || '').trim());
      if (qrisFile) {
        formData.append('qris_image', qrisFile);
      }

      const res = await adminApi.updatePaymentSettings(token, formData);
      if (res?.settings) {
        setPaymentSettings((prev) => ({ ...prev, ...res.settings }));
      }
      setQrisFile(null);
      setFeedback('Pengaturan pembayaran, WA admin & QRIS berhasil disimpan!');
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menyimpan pengaturan pembayaran');
    } finally {
      setSavingPayment(false);
    }
  }

  function resetAddMenuForm() {
    setNewMenuName('');
    setNewMenuDesc('');
    setNewMenuPrice('');
    setNewMenuImage(null);
  }

  async function handleAddMenu(e) {
    e.preventDefault();
    setFeedback('');
    setErrorMsg('');
    if (!newMenuName.trim() || newMenuPrice === '') return;

    try {
      const formData = new FormData();
      formData.append('name', newMenuName.trim());
      formData.append('description', newMenuDesc.trim());
      formData.append('base_price', String(Number(newMenuPrice)));
      if (newMenuImage) {
        formData.append('image', newMenuImage);
      }

      await adminApi.createMenu(token, formData);
      resetAddMenuForm();
      setShowAddMenuModal(false);
      setFeedback('Menu baru berhasil ditambahkan');
      loadCatalog();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  function openEditMenu(m) {
    setEditingMenu(m);
    setEditMenuName(m.name || '');
    setEditMenuDesc(m.description || '');
    setEditMenuPrice(String(m.base_price ?? 0));
    setEditMenuImage(null);
  }

  async function handleSaveEditMenu(e) {
    e.preventDefault();
    if (!editingMenu) return;
    setFeedback('');
    setErrorMsg('');

    try {
      const formData = new FormData();
      formData.append('name', editMenuName.trim());
      formData.append('description', editMenuDesc.trim());
      formData.append('base_price', String(Number(editMenuPrice)));
      if (editMenuImage) {
        formData.append('image', editMenuImage);
      }

      await adminApi.updateMenu(token, editingMenu.id, formData);
      setEditingMenu(null);
      setFeedback('Menu berhasil diperbarui');
      loadCatalog();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleDeleteMenu(m) {
    if (!window.confirm(`Hapus menu "${m.name}"?`)) return;
    setFeedback('');
    setErrorMsg('');
    try {
      await adminApi.deleteMenu(token, m.id);
      setFeedback(`Menu "${m.name}" dihapus`);
      loadCatalog();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  function resetAddToppingForm() {
    setNewToppingName('');
    setNewToppingCategory(TOPPING_CATEGORIES[0]);
    setNewToppingPrice('');
    setNewToppingStock('');
    setNewToppingDailyStock('');
    setNewToppingImage(null);
  }

  async function handleAddTopping(e) {
    e.preventDefault();
    setFeedback('');
    setErrorMsg('');
    if (!newToppingName.trim() || newToppingPrice === '') return;

    try {
      const initialStockVal =
        newToppingStock !== '' ? Math.max(0, Number(newToppingStock) || 0) : 0;
      const dailyStockVal =
        newToppingDailyStock !== ''
          ? Math.max(0, Number(newToppingDailyStock) || 0)
          : initialStockVal;

      const formData = new FormData();
      formData.append('name', newToppingName.trim());
      formData.append('category', newToppingCategory);
      formData.append('price', String(Number(newToppingPrice)));
      formData.append('stock', String(initialStockVal));
      formData.append('daily_stock', String(dailyStockVal));
      if (newToppingImage) {
        formData.append('image', newToppingImage);
      }

      await adminApi.createTopping(token, formData);
      resetAddToppingForm();
      setShowAddToppingModal(false);
      setFeedback(
        `Bahan "${newToppingName.trim()}" ditambahkan (stok awal: ${initialStockVal}, harian: ${dailyStockVal})`
      );
      loadCatalog();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  function openEditTopping(t) {
    setEditingTopping(t);
    setEditToppingName(t.name || '');
    setEditToppingCategory(t.category || TOPPING_CATEGORIES[0]);
    setEditToppingPrice(String(t.price ?? 0));
    setEditToppingStock(String(t.stock ?? 0));
    setEditToppingDailyStock(String(t.daily_stock ?? t.stock ?? 0));
    setEditToppingImage(null);
  }

  async function handleSaveEditTopping(e) {
    e.preventDefault();
    if (!editingTopping) return;
    setFeedback('');
    setErrorMsg('');

    try {
      const formData = new FormData();
      formData.append('name', editToppingName.trim());
      formData.append('category', editToppingCategory);
      formData.append('price', String(Number(editToppingPrice)));
      formData.append('stock', String(Math.max(0, Number(editToppingStock) || 0)));
      formData.append(
        'daily_stock',
        String(
          editToppingDailyStock !== ''
            ? Math.max(0, Number(editToppingDailyStock) || 0)
            : Math.max(0, Number(editToppingStock) || 0)
        )
      );
      if (editToppingImage) {
        formData.append('image', editToppingImage);
      }

      await adminApi.updateTopping(token, editingTopping.id, formData);
      setEditingTopping(null);
      setFeedback('Bahan prasmanan berhasil diperbarui');
      loadCatalog();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleDeleteTopping(t) {
    if (!window.confirm(`Hapus bahan "${t.name}"?`)) return;
    setFeedback('');
    setErrorMsg('');
    try {
      await adminApi.deleteTopping(token, t.id);
      setFeedback(`Bahan "${t.name}" dihapus`);
      loadCatalog();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleSaveStock(toppingId, toppingName) {
    const draft = stockDrafts[toppingId];
    if (!draft) return;
    setFeedback('');
    setErrorMsg('');
    try {
      await adminApi.updateToppingStock(token, toppingId, {
        stock: Number(draft.stock),
        daily_stock: Number(draft.daily_stock),
      });
      setFeedback(`Stok "${toppingName}" diperbarui menjadi ${draft.stock} porsi`);
      loadCatalog();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleResetAllDailyStocks() {
    setFeedback('');
    setErrorMsg('');
    try {
      await adminApi.resetDailyStocks(token);
      setFeedback('Semua stok bahan berhasil di-reset ke kuota harian!');
      loadCatalog();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  function handleLogout() {
    localStorage.removeItem('seblak_admin_token');
    localStorage.removeItem('seblak_admin_name');
    navigate('/admin');
  }

  const navItems = [
    { id: 'orders', label: 'Antrean Pesanan', badge: pendingCount },
    { id: 'recap', label: 'Rekap Pemasukan' },
    { id: 'catalog', label: 'Menu & Stok' },
    { id: 'payment', label: 'Pembayaran' },
  ];

  const activeTabLabel = navItems.find((n) => n.id === tab)?.label || 'Antrean Pesanan';

  return (
    <main className="mx-auto max-w-6xl px-3.5 py-5 sm:px-4 sm:py-7">
      {/* Header Utama: 1 baris di desktop, burger menu + toggle tema di mobile */}
      <header className="relative border-b border-zinc-200 pb-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-lg font-extrabold text-zinc-900 sm:text-2xl">
                Dashboard Admin
              </h1>
              <span className="rounded-lg bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-700 lg:hidden">
                {activeTabLabel}
              </span>
            </div>
            <p className="hidden text-xs text-zinc-500 sm:block">
              Antrean aktif, rekap pemasukan, katalog &amp; stok, serta pengaturan pembayaran
            </p>
          </div>

          {/* Navigasi Desktop (Sejajar 1 Baris) */}
          <div className="hidden items-center gap-1.5 lg:flex">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-xl px-3.5 text-xs font-bold transition ${
                  tab === item.id
                    ? 'bg-orange-600 text-white shadow-2xs'
                    : 'border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <span>{item.label}</span>
                {item.badge > 0 && (
                  <span
                    className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                      tab === item.id ? 'bg-white text-orange-700' : 'bg-orange-600 text-white'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            ))}

            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                if (next) playNotificationChime();
              }}
              title="Aktifkan atau matikan bunyi notifikasi pesanan masuk"
              className={`inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-xl border px-3 text-xs font-bold transition ${
                soundEnabled
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-50'
              }`}
            >
              {soundEnabled ? 'Suara: Aktif' : 'Suara: Bisu'}
            </button>

            <ThemeToggle />

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-xl border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-600 transition hover:bg-zinc-100"
            >
              Keluar
            </button>
          </div>

          {/* Kontrol Mobile/Tablet: Badge order masuk + Toggle Tema + Tombol Burger */}
          <div className="flex items-center gap-1.5 lg:hidden">
            {pendingCount > 0 && (
              <button
                type="button"
                onClick={() => selectTab('orders')}
                className="inline-flex h-9 shrink-0 items-center rounded-xl bg-orange-600 px-2.5 text-[11px] font-extrabold text-white"
              >
                {pendingCount} Baru
              </button>
            )}
            <ThemeToggle compact />
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Buka menu navigasi"
              aria-expanded={mobileMenuOpen}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50"
            >
              {mobileMenuOpen ? (
                <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                  <path
                    fillRule="evenodd"
                    d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                    clipRule="evenodd"
                  />
                </svg>
              ) : (
                <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                  <path
                    fillRule="evenodd"
                    d="M3 5a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm0 5a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm0 5a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1z"
                    clipRule="evenodd"
                  />
                </svg>
              )}
            </button>
          </div>
        </div>

        {/* Dropdown Menu Burger di Mobile/Tablet */}
        {mobileMenuOpen && (
          <div className="mt-3 space-y-1.5 rounded-2xl border border-zinc-200 bg-white p-2.5 shadow-lg lg:hidden">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-xs font-bold transition ${
                  tab === item.id
                    ? 'bg-orange-600 text-white'
                    : 'text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <span>{item.label}</span>
                {item.badge > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                      tab === item.id ? 'bg-white text-orange-700' : 'bg-orange-600 text-white'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            ))}

            <div className="mt-2 flex items-center gap-2 border-t border-zinc-100 pt-2">
              <button
                type="button"
                onClick={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  if (next) playNotificationChime();
                }}
                className={`flex-1 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                  soundEnabled
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-zinc-200 bg-white text-zinc-500'
                }`}
              >
                {soundEnabled ? 'Suara: Aktif' : 'Suara: Bisu'}
              </button>

              <button
                type="button"
                onClick={handleLogout}
                className="rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
              >
                Keluar
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Banner Alert Pesanan Baru Masuk */}
      {newOrderAlert && (
        <div className="mt-4 flex flex-col gap-2.5 rounded-2xl border border-orange-300 bg-orange-50 px-4 py-3 text-xs text-zinc-900 shadow-xs sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-extrabold text-orange-800">
              {newOrderAlert.count > 1
                ? `${newOrderAlert.count} Pesanan Baru Masuk!`
                : 'Pesanan Baru Masuk!'}
            </p>
            {newOrderAlert.latest && (
              <p className="mt-0.5 text-zinc-700">
                Kode <strong>{newOrderAlert.latest.order_code}</strong> ·{' '}
                <strong>{newOrderAlert.latest.customer_name}</strong> ·{' '}
                {formatRupiah(newOrderAlert.latest.total_price)}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {tab !== 'orders' && (
              <button
                type="button"
                onClick={() => {
                  selectTab('orders');
                  setNewOrderAlert(null);
                }}
                className="rounded-xl bg-orange-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-700"
              >
                Lihat Antrean
              </button>
            )}
            <button
              type="button"
              onClick={() => setNewOrderAlert(null)}
              className="rounded-xl border border-orange-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-orange-100"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {feedback}
        </div>
      )}

      {errorMsg && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
          {errorMsg}
        </div>
      )}

      {tab === 'orders' && (
        <section className="mt-5">
          <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="-mx-3.5 flex items-center gap-1.5 overflow-x-auto px-3.5 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0">
              {STATUS_FILTERS.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    statusFilter === st
                      ? 'bg-zinc-900 text-white'
                      : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                  }`}
                >
                  {st === 'ALL' ? 'Antrean Aktif' : formatStatus(st).label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <span className="text-[11px] text-zinc-400">Auto-cek 10 dtk</span>
              <button
                type="button"
                onClick={() => loadOrders()}
                className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
              >
                Refresh Antrean
              </button>
            </div>
          </div>

          {loading ? (
            <p className="py-10 text-center text-sm text-zinc-500">Memuat pesanan...</p>
          ) : orders.length === 0 ? (
            <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500">
              {statusFilter === 'ALL'
                ? 'Tidak ada pesanan aktif di antrean. Pesanan selesai otomatis masuk ke Rekap Pemasukan.'
                : 'Belum ada pesanan pada filter ini.'}
            </div>
          ) : (
            <div className="space-y-4">
              {orders.map((ord) => {
                const st = formatStatus(ord.status);
                const payMethod =
                  PAYMENT_METHOD_LABELS[ord.payment_method] ||
                  ord.payment_method ||
                  'Tunai / Kasir';
                const payStatusKey = ord.payment_status || 'UNPAID';
                const payStatusMeta = PAYMENT_STATUS_META[payStatusKey] || PAYMENT_STATUS_META.UNPAID;
                const proofUrl = getAssetUrl(ord.payment_proof_url);

                return (
                  <div
                    key={ord.id}
                    className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs sm:p-5"
                  >
                    <div className="flex flex-col gap-3 border-b border-zinc-100 pb-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-base font-extrabold text-zinc-900">
                            {ord.order_code}
                          </span>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${st.tone}`}
                          >
                            {st.label}
                          </span>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${payStatusMeta.tone}`}
                          >
                            {payMethod} · {payStatusMeta.label}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-zinc-600">
                          <strong>{ord.customer_name}</strong> ({ord.customer_phone}) ·{' '}
                          {formatOrderType(ord.order_type)}
                          {ord.table_or_address ? ` · ${ord.table_or_address}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                        <div className="flex items-center gap-1.5">
                          <label className="text-xs font-semibold text-zinc-600">Masak:</label>
                          <select
                            value={ord.status}
                            onChange={(e) => handleStatusChange(ord.id, e.target.value)}
                            className="rounded-xl border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-bold text-zinc-800 outline-none focus:border-orange-600"
                          >
                            {NEXT_STATUS_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {formatStatus(opt).label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <label className="text-xs font-semibold text-zinc-600">Bayar:</label>
                          <select
                            value={payStatusKey}
                            onChange={(e) =>
                              handlePaymentStatusChange(ord.id, ord.order_code, e.target.value)
                            }
                            className="rounded-xl border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-bold text-zinc-800 outline-none focus:border-orange-600"
                          >
                            {PAYMENT_STATUS_OPTIONS.map((pOpt) => (
                              <option key={pOpt} value={pOpt}>
                                {PAYMENT_STATUS_META[pOpt]?.label || pOpt}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    {proofUrl && (
                      <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200/80 bg-amber-50/50 p-3 text-xs">
                        <a href={proofUrl} target="_blank" rel="noreferrer" className="shrink-0">
                          <img
                            src={proofUrl}
                            alt={`Bukti bayar ${ord.order_code}`}
                            className="h-16 w-16 rounded-lg border border-zinc-200 bg-white object-cover"
                          />
                        </a>
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-zinc-900">Bukti Pembayaran ({payMethod})</p>
                          <p className="text-[11px] text-zinc-600">
                            Klik gambar untuk membuka ukuran penuh sebelum mengubah status bayar.
                          </p>
                        </div>
                        <a
                          href={proofUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                        >
                          Lihat Bukti
                        </a>
                      </div>
                    )}

                    <div className="mt-3 space-y-2">
                      {(ord.items || []).map((item) => {
                        const tops = parseToppingsSnapshot(item.toppings_snapshot);
                        const toppingText = formatToppingsSummary(tops);
                        return (
                          <div
                            key={item.id}
                            className="flex items-start justify-between gap-3 rounded-xl bg-zinc-50 px-3 py-2 text-xs sm:px-3.5"
                          >
                            <div className="min-w-0">
                              <span className="font-bold text-zinc-900">
                                {item.quantity}x {item.menu_name}
                              </span>{' '}
                              <span className="text-zinc-600">
                                ({formatBroth(item.broth_type)}, Lv.{item.spicy_level})
                              </span>
                              {toppingText && (
                                <p className="mt-0.5 font-medium text-orange-700 sm:ml-1.5 sm:mt-0 sm:inline">
                                  + {toppingText}
                                </p>
                              )}
                              {item.item_note && (
                                <p className="mt-0.5 italic text-zinc-500">Note: {item.item_note}</p>
                              )}
                            </div>
                            <span className="shrink-0 font-bold text-zinc-900">
                              {formatRupiah(item.subtotal)}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2 text-xs">
                      <span className="text-zinc-500">
                        {ord.order_note ? `Catatan order: ${ord.order_note}` : ''}
                      </span>
                      <span className="ml-auto text-sm font-extrabold text-zinc-900">
                        Total: {formatRupiah(ord.total_price)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {tab === 'recap' && (
        <section className="mt-5 space-y-4">
          <div className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs sm:p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:items-center">
                {RECAP_PERIODS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setRecapPeriod(p.id)}
                    className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                      recapPeriod === p.id
                        ? 'bg-orange-600 text-white'
                        : 'border border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                <label className="mr-1 inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-zinc-700">
                  <input
                    type="checkbox"
                    checked={recapOnlyPaid}
                    onChange={(e) => setRecapOnlyPaid(e.target.checked)}
                    className="h-4 w-4 accent-red-700"
                  />
                  <span>Hanya Lunas (PAID)</span>
                </label>

                <button
                  type="button"
                  onClick={loadRecap}
                  className="rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  Refresh
                </button>

                <button
                  type="button"
                  onClick={() => openExportModal('csv')}
                  disabled={loading}
                  className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50"
                >
                  Unduh Excel (CSV)
                </button>

                <button
                  type="button"
                  onClick={() => openExportModal('pdf')}
                  disabled={loading}
                  className="rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-orange-700 disabled:opacity-50"
                >
                  Cetak / PDF
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 border-t border-zinc-100 pt-3 sm:flex sm:flex-wrap sm:items-end">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-zinc-600">
                  Dari Tanggal
                </label>
                <input
                  type="date"
                  value={recapStartDate}
                  onChange={(e) => setRecapStartDate(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-800 outline-none focus:border-orange-600 sm:w-auto"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-zinc-600">
                  Sampai Tanggal
                </label>
                <input
                  type="date"
                  value={recapEndDate}
                  onChange={(e) => setRecapEndDate(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-800 outline-none focus:border-orange-600 sm:w-auto"
                />
              </div>

              {(recapStartDate || recapEndDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setRecapStartDate('');
                    setRecapEndDate('');
                  }}
                  className="col-span-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 sm:col-span-auto sm:py-1.5"
                >
                  Reset Tanggal
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <p className="py-10 text-center text-sm text-zinc-500">Memuat rekap pemasukan...</p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs">
                  <p className="text-xs font-medium text-zinc-500">Total Pemasukan</p>
                  <p className="mt-1 text-xl font-extrabold text-emerald-700 sm:text-2xl">
                    {formatRupiah(recapData.summary?.totalRevenue || 0)}
                  </p>
                </div>
                <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs">
                  <p className="text-xs font-medium text-zinc-500">Pesanan Selesai</p>
                  <p className="mt-1 text-xl font-extrabold text-zinc-900 sm:text-2xl">
                    {recapData.summary?.totalOrders || 0} order
                  </p>
                </div>
                <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs">
                  <p className="text-xs font-medium text-zinc-500">Rata-rata per Order</p>
                  <p className="mt-1 text-xl font-extrabold text-zinc-900 sm:text-2xl">
                    {formatRupiah(recapData.summary?.averageOrderValue || 0)}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs sm:p-5">
                <h2 className="text-sm font-bold text-zinc-900">
                  Ringkasan per Metode Pembayaran
                </h2>
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {Object.keys(PAYMENT_METHOD_LABELS).map((methodKey) => {
                    const stats = recapData.byPayment?.[methodKey] || { count: 0, revenue: 0 };
                    return (
                      <div
                        key={methodKey}
                        className="rounded-xl border border-zinc-100 bg-zinc-50 p-3 text-xs"
                      >
                        <p className="font-semibold text-zinc-600">
                          {PAYMENT_METHOD_LABELS[methodKey]}
                        </p>
                        <p className="mt-1 text-sm font-extrabold text-zinc-900">
                          {formatRupiah(stats.revenue)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-zinc-500">{stats.count} pesanan</p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xs">
                <div className="border-b border-zinc-100 px-4 py-3.5 sm:px-5">
                  <h2 className="text-sm font-bold text-zinc-900">
                    Rekap{' '}
                    {RECAP_PERIODS.find((p) => p.id === recapPeriod)?.label || 'Per Hari'}
                  </h2>
                </div>

                {recapData.breakdown.length === 0 ? (
                  <p className="p-8 text-center text-sm text-zinc-500">
                    Belum ada pesanan berstatus Selesai (COMPLETED) pada rentang/periode ini.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-100 bg-zinc-50 text-zinc-600">
                        <tr>
                          <th className="px-4 py-3 font-bold sm:px-5">Periode</th>
                          <th className="px-4 py-3 font-bold sm:px-5">Jumlah Order</th>
                          <th className="px-4 py-3 text-right font-bold sm:px-5">
                            Total Pemasukan
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {recapData.breakdown.map((row) => (
                          <tr key={row.key} className="hover:bg-zinc-50/70">
                            <td className="px-4 py-3 font-semibold text-zinc-900 sm:px-5">
                              {row.label}
                            </td>
                            <td className="px-4 py-3 text-zinc-600 sm:px-5">
                              {row.orderCount} pesanan
                            </td>
                            <td className="px-4 py-3 text-right font-extrabold text-zinc-900 sm:px-5">
                              {formatRupiah(row.revenue)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {/* Modal Pilihan Periode & Format Unduh Rekapan */}
      {exportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4">
          <form
            onSubmit={handleConfirmExport}
            className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl"
          >
            <div className="border-b border-zinc-100 pb-3">
              <h3 className="text-base font-extrabold text-zinc-900">Unduh Rekapan Pemasukan</h3>
              <p className="mt-0.5 text-xs text-zinc-500">
                Pilih format file, kelompok periode, dan rentang tanggal yang ingin diunduh
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-zinc-700">Format File</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setExportFormat('csv')}
                  className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                    exportFormat === 'csv'
                      ? 'border-orange-600 bg-orange-50 text-orange-700'
                      : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                  }`}
                >
                  Excel (CSV)
                </button>
                <button
                  type="button"
                  onClick={() => setExportFormat('pdf')}
                  className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                    exportFormat === 'pdf'
                      ? 'border-orange-600 bg-orange-50 text-orange-700'
                      : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                  }`}
                >
                  Cetak / PDF
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-zinc-700">
                Kelompok Periode
              </label>
              <div className="grid grid-cols-2 gap-2">
                {RECAP_PERIODS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setExportPeriod(p.id)}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                      exportPeriod === p.id
                        ? 'border-orange-600 bg-orange-600 text-white'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">
                  Dari Tanggal (Opsional)
                </label>
                <input
                  type="date"
                  value={exportStartDate}
                  onChange={(e) => setExportStartDate(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">
                  Sampai Tanggal (Opsional)
                </label>
                <input
                  type="date"
                  value={exportEndDate}
                  onChange={(e) => setExportEndDate(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-zinc-800">
                <input
                  type="checkbox"
                  checked={exportOnlyPaid}
                  onChange={(e) => setExportOnlyPaid(e.target.checked)}
                  className="h-4 w-4 accent-red-700"
                />
                <span>Hanya Pesanan Lunas (PAID)</span>
              </label>

              {(exportStartDate || exportEndDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setExportStartDate('');
                    setExportEndDate('');
                  }}
                  className="text-[11px] font-bold text-orange-700 hover:underline"
                >
                  Hapus Tanggal
                </button>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={exporting}
                onClick={() => setExportModalOpen(false)}
                className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-50 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={exporting}
                className="rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-orange-700 disabled:opacity-60"
              >
                {exporting
                  ? 'Menyiapkan...'
                  : exportFormat === 'csv'
                    ? 'Unduh CSV Sekarang'
                    : 'Buka Pratinjau PDF'}
              </button>
            </div>
          </form>
        </div>
      )}

      {tab === 'catalog' && (
        <section className="mt-5 space-y-6">
          <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs sm:p-5">
            <div className="flex flex-col gap-3 border-b border-zinc-100 pb-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-bold text-zinc-900">Paket / Dasar Mangkuk</h2>
                <p className="text-xs text-zinc-500">
                  Daftar paket dasar atau mangkuk prasmanan yang tampil di halaman utama
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetAddMenuForm();
                  setShowAddMenuModal(true);
                }}
                className="self-start rounded-xl bg-zinc-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-orange-600 sm:self-auto"
              >
                + Tambah Menu
              </button>
            </div>

            <div className="mt-3 divide-y divide-zinc-100">
              {menus.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-col gap-3 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {m.image_url ? (
                      <img
                        src={getAssetUrl(m.image_url)}
                        alt={m.name}
                        className="h-11 w-11 shrink-0 rounded-xl border border-zinc-200 object-cover"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-dashed border-orange-200 bg-orange-50 text-xs font-extrabold text-orange-700">
                        {m.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-bold text-zinc-900">{m.name}</p>
                      <p className="line-clamp-2 text-zinc-500">
                        {formatRupiah(m.base_price)}
                        {m.description ? ` · ${m.description}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditMenu(m)}
                      className="rounded-lg border border-zinc-300 px-3 py-1.5 font-semibold text-zinc-700 hover:bg-zinc-100"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteMenu(m)}
                      className="rounded-lg border border-red-200 px-3 py-1.5 font-semibold text-red-600 hover:bg-red-50"
                    >
                      Hapus
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminApi.toggleMenu(token, m.id);
                        loadCatalog();
                      }}
                      className={`rounded-lg px-3 py-1.5 font-bold ${
                        m.is_available
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {m.is_available ? 'Tersedia' : 'Habis'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs sm:p-5">
            <div className="flex flex-col gap-3 border-b border-zinc-100 pb-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-bold text-zinc-900">Stok Bahan Prasmanan</h2>
                <p className="text-xs text-zinc-500">
                  Stok berkurang otomatis saat dipesan · Kembalikan ke kuota harian dengan 1 klik
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetAllDailyStocks}
                  className="rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-xs font-bold text-orange-800 hover:bg-orange-100 sm:px-3.5"
                >
                  Reset Stok Harian
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetAddToppingForm();
                    setShowAddToppingModal(true);
                  }}
                  className="rounded-xl bg-zinc-900 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-orange-600 sm:px-4"
                >
                  + Tambah Bahan
                </button>
              </div>
            </div>

            <div className="mt-3 divide-y divide-zinc-100">
              {toppings.map((t) => {
                const draft = stockDrafts[t.id] || {
                  stock: String(t.stock ?? 0),
                  daily_stock: String(t.daily_stock ?? 0),
                };
                const outOfStock = !t.is_available || Number(t.stock) <= 0;

                return (
                  <div
                    key={t.id}
                    className="flex flex-col gap-3 py-3.5 text-xs lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {t.image_url ? (
                        <img
                          src={getAssetUrl(t.image_url)}
                          alt={t.name}
                          className="h-11 w-11 shrink-0 rounded-xl border border-zinc-200 object-cover"
                        />
                      ) : (
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-dashed border-orange-200 bg-orange-50 text-xs font-extrabold text-orange-700">
                          {t.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-bold text-zinc-900">{t.name}</p>
                          <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600">
                            {t.category || 'umum'}
                          </span>
                        </div>
                        <p className="text-zinc-500">+{formatRupiah(t.price)}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 lg:justify-end">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <label className="flex items-center gap-1 rounded-lg bg-zinc-50 px-2 py-1 text-[11px] text-zinc-600">
                          <span>Sisa:</span>
                          <input
                            type="number"
                            min="0"
                            value={draft.stock}
                            onChange={(e) =>
                              setStockDrafts((prev) => ({
                                ...prev,
                                [t.id]: { ...draft, stock: e.target.value },
                              }))
                            }
                            className="w-14 rounded-md border border-zinc-300 bg-white px-1.5 py-1 text-center text-xs font-bold text-zinc-900 sm:w-16"
                          />
                        </label>

                        <label className="flex items-center gap-1 rounded-lg bg-zinc-50 px-2 py-1 text-[11px] text-zinc-600">
                          <span>Harian:</span>
                          <input
                            type="number"
                            min="0"
                            value={draft.daily_stock}
                            onChange={(e) =>
                              setStockDrafts((prev) => ({
                                ...prev,
                                [t.id]: { ...draft, daily_stock: e.target.value },
                              }))
                            }
                            className="w-14 rounded-md border border-zinc-300 bg-white px-1.5 py-1 text-center text-xs font-semibold text-zinc-700 sm:w-16"
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => handleSaveStock(t.id, t.name)}
                          className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-600"
                        >
                          Simpan
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditTopping(t)}
                          className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteTopping(t)}
                          className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                        >
                          Hapus
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await adminApi.toggleTopping(token, t.id);
                            loadCatalog();
                          }}
                          className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                            !outOfStock
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {!outOfStock ? 'Tersedia' : 'Habis'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {tab === 'payment' && (
        <section className="mt-5">
          <form
            onSubmit={handleSavePaymentSettings}
            className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs sm:p-6"
          >
            <div className="border-b border-zinc-100 pb-3.5">
              <h2 className="text-base font-bold text-zinc-900">
                Pengaturan Pembayaran &amp; WhatsApp Admin
              </h2>
              <p className="text-xs text-zinc-500">
                Atur nomor WA tujuan pesanan, upload/ganti gambar QRIS, serta aktifkan E-Wallet &amp; Transfer Bank
              </p>
            </div>

            <div className="space-y-2 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4">
              <div>
                <p className="text-sm font-bold text-zinc-900">
                  Nomor WhatsApp Admin (Penerima Pesanan)
                </p>
                <p className="text-[11px] text-zinc-500">
                  Saat pelanggan selesai checkout, WhatsApp pelanggan otomatis terbuka ke nomor ini
                  dengan rincian pesanan siap dikirim (tanpa layanan pihak ketiga)
                </p>
              </div>
              <input
                type="tel"
                value={paymentSettings.adminWaNumber || ''}
                onChange={(e) =>
                  setPaymentSettings((prev) => ({ ...prev, adminWaNumber: e.target.value }))
                }
                placeholder="Contoh: 081234567890 atau 6281234567890"
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
              />
            </div>

            <div className="space-y-3 rounded-xl border border-amber-200/80 bg-amber-50/40 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-zinc-900">QRIS</p>
                  <p className="text-[11px] text-zinc-500">
                    Pembeli bisa melihat dan mengunduh gambar QRIS saat checkout
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-zinc-800">
                  <input
                    type="checkbox"
                    checked={Boolean(paymentSettings.qrisEnabled)}
                    onChange={(e) =>
                      setPaymentSettings((prev) => ({ ...prev, qrisEnabled: e.target.checked }))
                    }
                    className="h-4 w-4 accent-red-700"
                  />
                  <span>Aktif</span>
                </label>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">Label QRIS</label>
                <input
                  type="text"
                  value={paymentSettings.qrisLabel || ''}
                  onChange={(e) =>
                    setPaymentSettings((prev) => ({ ...prev, qrisLabel: e.target.value }))
                  }
                  placeholder="Contoh: QRIS Warung Seblak"
                  className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
                />
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                {paymentSettings.qrisImageUrl && (
                  <img
                    src={getAssetUrl(paymentSettings.qrisImageUrl)}
                    alt="Preview QRIS"
                    className="qris-frame h-28 w-28 shrink-0 rounded-xl border border-zinc-200 object-contain p-1.5"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <label className="mb-1 block text-xs font-semibold text-zinc-700">
                    Upload / Ganti Gambar QRIS
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setQrisFile(e.target.files?.[0] || null)}
                    className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-600 file:mr-2.5 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-zinc-700 hover:file:bg-zinc-200"
                  />
                  <p className="mt-1 text-[10px] text-zinc-500">
                    Pilih file gambar QRIS lalu klik Simpan Pengaturan untuk mengunggah ke Cloudinary.
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl border border-zinc-200 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-zinc-900">
                    E-Wallet (GoPay / OVO / DANA / ShopeePay)
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    Nonaktif secara default sampai diaktifkan di sini
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-zinc-800">
                  <input
                    type="checkbox"
                    checked={Boolean(paymentSettings.ewalletEnabled)}
                    onChange={(e) =>
                      setPaymentSettings((prev) => ({ ...prev, ewalletEnabled: e.target.checked }))
                    }
                    className="h-4 w-4 accent-red-700"
                  />
                  <span>Aktif</span>
                </label>
              </div>

              <textarea
                rows={2}
                value={paymentSettings.ewalletInfo || ''}
                onChange={(e) =>
                  setPaymentSettings((prev) => ({ ...prev, ewalletInfo: e.target.value }))
                }
                placeholder="Contoh: GoPay / DANA / OVO: 081234567890 a.n. Warung Seblak"
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="space-y-2.5 rounded-xl border border-zinc-200 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-zinc-900">Transfer Bank</p>
                  <p className="text-[11px] text-zinc-500">
                    Nonaktif secara default sampai diaktifkan di sini
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-zinc-800">
                  <input
                    type="checkbox"
                    checked={Boolean(paymentSettings.bankTransferEnabled)}
                    onChange={(e) =>
                      setPaymentSettings((prev) => ({
                        ...prev,
                        bankTransferEnabled: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-red-700"
                  />
                  <span>Aktif</span>
                </label>
              </div>

              <textarea
                rows={2}
                value={paymentSettings.bankTransferInfo || ''}
                onChange={(e) =>
                  setPaymentSettings((prev) => ({ ...prev, bankTransferInfo: e.target.value }))
                }
                placeholder="Contoh: BCA 1234567890 a.n. Warung Seblak"
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingPayment}
                className="rounded-xl bg-orange-600 px-5 py-2.5 text-xs font-bold text-white transition hover:bg-orange-700 disabled:opacity-60"
              >
                {savingPayment ? 'Menyimpan...' : 'Simpan Pengaturan Pembayaran'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Modal Tambah Menu */}
      {showAddMenuModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4">
          <form
            onSubmit={handleAddMenu}
            className="max-h-[90vh] w-full max-w-md space-y-3.5 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl"
          >
            <div className="border-b border-zinc-100 pb-2.5">
              <h3 className="text-base font-bold text-zinc-900">Tambah Menu / Dasar Mangkuk</h3>
              <p className="text-[11px] text-zinc-500">
                Lengkapi detail paket dasar atau wadah mangkuk prasmanan
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Nama Menu / Wadah *
              </label>
              <input
                type="text"
                required
                placeholder="Mis. Seblak Original"
                value={newMenuName}
                onChange={(e) => setNewMenuName(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
              <span className="mt-0.5 block text-[10px] text-zinc-400">
                Judul paket atau mangkuk yang dipilih pembeli
              </span>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Harga Dasar (Rp) *
              </label>
              <input
                type="number"
                required
                min="0"
                placeholder="Mis. 12000"
                value={newMenuPrice}
                onChange={(e) => setNewMenuPrice(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
              <span className="mt-0.5 block text-[10px] text-zinc-400">
                Isi 0 jika mangkuk kosong prasmanan
              </span>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Deskripsi Singkat
              </label>
              <input
                type="text"
                placeholder="Mis. Kuah kencur gurih dengan kerupuk & sayur"
                value={newMenuDesc}
                onChange={(e) => setNewMenuDesc(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
              <span className="mt-0.5 block text-[10px] text-zinc-400">
                Penjelasan singkat isi paket untuk pembeli (opsional)
              </span>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Foto Menu (Opsional)
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setNewMenuImage(e.target.files?.[0] || null)}
                className="w-full rounded-xl border border-zinc-200 px-3 py-1.5 text-xs text-zinc-600 file:mr-2.5 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-zinc-700 hover:file:bg-zinc-200"
              />
              <span className="mt-0.5 block text-[10px] text-zinc-400">
                Format JPG, PNG, atau WEBP
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddMenuModal(false)}
                className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white hover:bg-orange-700"
              >
                + Tambah Menu
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Tambah Bahan Prasmanan */}
      {showAddToppingModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4">
          <form
            onSubmit={handleAddTopping}
            className="max-h-[90vh] w-full max-w-md space-y-3.5 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl"
          >
            <div className="border-b border-zinc-100 pb-2.5">
              <h3 className="text-base font-bold text-zinc-900">Tambah Bahan Prasmanan</h3>
              <p className="text-[11px] text-zinc-500">
                Atur kategori, harga per porsi, serta stok awal sesuai kebutuhan
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Nama Bahan / Topping *
              </label>
              <input
                type="text"
                required
                placeholder="Mis. Chikuwa / Ceker Ayam"
                value={newToppingName}
                onChange={(e) => setNewToppingName(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
              <span className="mt-0.5 block text-[10px] text-zinc-400">
                Nama bahan yang tampil di daftar prasmanan
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">
                  Kategori Bahan *
                </label>
                <select
                  value={newToppingCategory}
                  onChange={(e) => setNewToppingCategory(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
                >
                  {TOPPING_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                <span className="mt-0.5 block text-[10px] text-zinc-400">
                  Kelompok filter bahan pembeli
                </span>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">
                  Harga / Porsi (Rp) *
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  placeholder="Mis. 3000"
                  value={newToppingPrice}
                  onChange={(e) => setNewToppingPrice(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
                />
                <span className="mt-0.5 block text-[10px] text-zinc-400">
                  Biaya per 1x ambil bahan
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">
                  Stok Awal Hari Ini
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="Mis. 20"
                  value={newToppingStock}
                  onChange={(e) => setNewToppingStock(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
                />
                <span className="mt-0.5 block text-[10px] text-zinc-400">
                  Jumlah porsi siap jual saat ini
                </span>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">
                  Target Stok Harian
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="Sama dgn stok awal"
                  value={newToppingDailyStock}
                  onChange={(e) => setNewToppingDailyStock(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
                />
                <span className="mt-0.5 block text-[10px] text-zinc-400">
                  Dipakai saat klik Reset Harian
                </span>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Foto Bahan / Topping (Opsional)
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setNewToppingImage(e.target.files?.[0] || null)}
                className="w-full rounded-xl border border-zinc-200 px-3 py-1.5 text-xs text-zinc-600 file:mr-2.5 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-zinc-700 hover:file:bg-zinc-200"
              />
              <span className="mt-0.5 block text-[10px] text-zinc-400">
                Foto bahan agar mudah dikenali pembeli
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddToppingModal(false)}
                className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white hover:bg-orange-700"
              >
                + Tambah Bahan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edit Menu */}
      {editingMenu && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4">
          <form
            onSubmit={handleSaveEditMenu}
            className="max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl"
          >
            <h3 className="text-base font-bold text-zinc-900">Edit Menu / Dasar Mangkuk</h3>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Nama Menu / Wadah *
              </label>
              <input
                type="text"
                required
                value={editMenuName}
                onChange={(e) => setEditMenuName(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Harga Dasar (Rp) *
              </label>
              <input
                type="number"
                required
                min="0"
                value={editMenuPrice}
                onChange={(e) => setEditMenuPrice(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Deskripsi Singkat
              </label>
              <input
                type="text"
                value={editMenuDesc}
                onChange={(e) => setEditMenuDesc(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Ganti Foto Menu (Opsional)
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setEditMenuImage(e.target.files?.[0] || null)}
                className="w-full rounded-xl border border-zinc-200 px-3 py-1.5 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingMenu(null)}
                className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-600"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white hover:bg-orange-700"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edit Bahan Prasmanan */}
      {editingTopping && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4">
          <form
            onSubmit={handleSaveEditTopping}
            className="max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl"
          >
            <h3 className="text-base font-bold text-zinc-900">Edit Bahan Prasmanan</h3>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Nama Bahan / Topping *
              </label>
              <input
                type="text"
                required
                value={editToppingName}
                onChange={(e) => setEditToppingName(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Kategori Bahan *
              </label>
              <select
                value={editToppingCategory}
                onChange={(e) => setEditToppingCategory(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs"
              >
                {TOPPING_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">
                  Harga / Porsi *
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  value={editToppingPrice}
                  onChange={(e) => setEditToppingPrice(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">
                  Stok Saat Ini
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  value={editToppingStock}
                  onChange={(e) => setEditToppingStock(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">
                  Target Harian
                </label>
                <input
                  type="number"
                  min="0"
                  value={editToppingDailyStock}
                  onChange={(e) => setEditToppingDailyStock(e.target.value)}
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Ganti Foto Bahan (Opsional)
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setEditToppingImage(e.target.files?.[0] || null)}
                className="w-full rounded-xl border border-zinc-200 px-3 py-1.5 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingTopping(null)}
                className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-600"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white hover:bg-orange-700"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}