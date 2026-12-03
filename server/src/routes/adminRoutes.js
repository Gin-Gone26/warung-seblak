const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { v2: cloudinary } = require('cloudinary');
const router = express.Router();
const db = require('../config/db');
const verifyAdmin = require('../middleware/authMiddleware');
const uploadImage = require('../middleware/uploadMiddleware');
const {
  loginAdmin,
  getAllOrders,
  getRevenueRecap,
  updateOrderStatus,
  updateOrderPaymentStatus,
  getAdminCatalog,
  createMenu,
  updateMenu,
  deleteMenu,
  toggleMenuAvailability,
  createTopping,
  updateTopping,
  deleteTopping,
  toggleToppingAvailability,
  updateToppingStock,
  resetDailyToppingStocks,
} = require('../controllers/adminController');

const hasCloudinaryConfig = Boolean(
  process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
);

if (hasCloudinaryConfig) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}

async function uploadQrisToCloudinary(file, folder = 'warung-seblak/qris') {
  if (!file) return null;

  if (hasCloudinaryConfig) {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: 'image',
        },
        (error, result) => {
          if (error) return reject(error);
          return resolve(result?.secure_url || null);
        }
      );
      stream.end(file.buffer);
    });
  }

  const uploadsDir = path.join(__dirname, '../../uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const extMap = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
  };
  const ext = extMap[file.mimetype] || path.extname(file.originalname) || '.png';
  const uniqueName = `qris-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
  const fullPath = path.join(uploadsDir, uniqueName);
  await fs.promises.writeFile(fullPath, file.buffer);
  return `/uploads/${uniqueName}`;
}

function parseBoolField(val, fallback = false) {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'boolean') return val;
  const str = String(val).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(str)) return true;
  if (['0', 'false', 'no', 'off'].includes(str)) return false;
  return fallback;
}

function normalizeWaNumber(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

router.post('/login', loginAdmin);

router.get('/orders', verifyAdmin, getAllOrders);
router.get('/recap', verifyAdmin, getRevenueRecap);
router.patch('/orders/:id/status', verifyAdmin, updateOrderStatus);
router.patch('/orders/:id/payment', verifyAdmin, updateOrderPaymentStatus);

router.get('/payment-settings', verifyAdmin, async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT admin_wa_number, qris_enabled, qris_label, qris_image_url,
              ewallet_enabled, ewallet_info,
              bank_transfer_enabled, bank_transfer_info
       FROM payment_settings
       WHERE id = 1
       LIMIT 1`
    );

    const cfg = rows[0] || {};
    return res.json({
      settings: {
        adminWaNumber: cfg.admin_wa_number || '',
        qrisEnabled: cfg.qris_enabled !== undefined ? Boolean(cfg.qris_enabled) : true,
        qrisLabel: cfg.qris_label || 'QRIS Warung Seblak',
        qrisImageUrl: cfg.qris_image_url || '',
        ewalletEnabled: Boolean(cfg.ewallet_enabled),
        ewalletInfo: cfg.ewallet_info || '',
        bankTransferEnabled: Boolean(cfg.bank_transfer_enabled),
        bankTransferInfo: cfg.bank_transfer_info || '',
      },
    });
  } catch (err) {
    console.error('GET /admin/payment-settings error:', err);
    return res.status(500).json({ message: 'Gagal memuat pengaturan pembayaran' });
  }
});

router.put(
  '/payment-settings',
  verifyAdmin,
  uploadImage.single('qris_image'),
  async (req, res) => {
    try {
      const [existingRows] = await db.query(
        `SELECT admin_wa_number, qris_enabled, qris_label, qris_image_url,
                ewallet_enabled, ewallet_info,
                bank_transfer_enabled, bank_transfer_info
         FROM payment_settings
         WHERE id = 1
         LIMIT 1`
      );
      const existing = existingRows[0] || {};

      const rawWa =
        req.body.adminWaNumber !== undefined || req.body.admin_wa_number !== undefined
          ? req.body.adminWaNumber ?? req.body.admin_wa_number
          : existing.admin_wa_number;
      const adminWaNumber = normalizeWaNumber(rawWa);

      const qrisEnabled = parseBoolField(
        req.body.qrisEnabled ?? req.body.qris_enabled,
        existing.qris_enabled !== undefined ? Boolean(existing.qris_enabled) : true
      );
      const qrisLabel = String(
        req.body.qrisLabel ?? req.body.qris_label ?? existing.qris_label ?? 'QRIS Warung Seblak'
      ).trim();

      let qrisImageUrl = existing.qris_image_url || '';
      if (req.file) {
        qrisImageUrl = await uploadQrisToCloudinary(req.file, 'warung-seblak/qris');
      } else if (req.body.qrisImageUrl !== undefined || req.body.qris_image_url !== undefined) {
        qrisImageUrl = String(req.body.qrisImageUrl ?? req.body.qris_image_url ?? '').trim();
      }

      const ewalletEnabled = parseBoolField(
        req.body.ewalletEnabled ?? req.body.ewallet_enabled,
        Boolean(existing.ewallet_enabled)
      );
      const ewalletInfo = String(
        req.body.ewalletInfo ?? req.body.ewallet_info ?? existing.ewallet_info ?? ''
      ).trim();

      const bankTransferEnabled = parseBoolField(
        req.body.bankTransferEnabled ?? req.body.bank_transfer_enabled,
        Boolean(existing.bank_transfer_enabled)
      );
      const bankTransferInfo = String(
        req.body.bankTransferInfo ??
          req.body.bank_transfer_info ??
          existing.bank_transfer_info ??
          ''
      ).trim();

      await db.query(
        `INSERT INTO payment_settings (
          id, admin_wa_number, qris_enabled, qris_label, qris_image_url,
          ewallet_enabled, ewallet_info, bank_transfer_enabled, bank_transfer_info
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          admin_wa_number = VALUES(admin_wa_number),
          qris_enabled = VALUES(qris_enabled),
          qris_label = VALUES(qris_label),
          qris_image_url = VALUES(qris_image_url),
          ewallet_enabled = VALUES(ewallet_enabled),
          ewallet_info = VALUES(ewallet_info),
          bank_transfer_enabled = VALUES(bank_transfer_enabled),
          bank_transfer_info = VALUES(bank_transfer_info)`,
        [
          adminWaNumber || null,
          qrisEnabled ? 1 : 0,
          qrisLabel || 'QRIS Warung Seblak',
          qrisImageUrl || null,
          ewalletEnabled ? 1 : 0,
          ewalletInfo || null,
          bankTransferEnabled ? 1 : 0,
          bankTransferInfo || null,
        ]
      );

      return res.json({
        message: 'Pengaturan pembayaran berhasil disimpan',
        settings: {
          adminWaNumber,
          qrisEnabled,
          qrisLabel: qrisLabel || 'QRIS Warung Seblak',
          qrisImageUrl,
          ewalletEnabled,
          ewalletInfo,
          bankTransferEnabled,
          bankTransferInfo,
        },
      });
    } catch (err) {
      console.error('PUT /admin/payment-settings error:', err);
      return res.status(500).json({ message: err.message || 'Gagal menyimpan pengaturan pembayaran' });
    }
  }
);

router.get('/catalog', verifyAdmin, getAdminCatalog);

router.post('/menus', verifyAdmin, uploadImage.single('image'), createMenu);
router.put('/menus/:id', verifyAdmin, uploadImage.single('image'), updateMenu);
router.delete('/menus/:id', verifyAdmin, deleteMenu);
router.patch('/menus/:id/toggle', verifyAdmin, toggleMenuAvailability);

router.post('/toppings', verifyAdmin, uploadImage.single('image'), createTopping);
router.put('/toppings/:id', verifyAdmin, uploadImage.single('image'), updateTopping);
router.delete('/toppings/:id', verifyAdmin, deleteTopping);
router.patch('/toppings/:id/toggle', verifyAdmin, toggleToppingAvailability);
router.patch('/toppings/:id/stock', verifyAdmin, updateToppingStock);
router.post('/toppings/reset-daily-stock', verifyAdmin, resetDailyToppingStocks);

module.exports = router;