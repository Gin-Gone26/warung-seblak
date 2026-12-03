const express = require('express');
const router = express.Router();
const db = require('../config/db');
const uploadImage = require('../middleware/uploadMiddleware');
const {
  getCatalog,
  createOrder,
  uploadPaymentProof,
  trackOrder,
} = require('../controllers/publicController');

router.get('/catalog', getCatalog);

router.get('/payment-settings', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT admin_wa_number, qris_enabled, qris_label, qris_image_url,
              ewallet_enabled, ewallet_info,
              bank_transfer_enabled, bank_transfer_info
       FROM payment_settings
       WHERE id = 1
       LIMIT 1`
    );

    const cfg = rows[0] || {
      admin_wa_number: '',
      qris_enabled: 1,
      qris_label: 'QRIS Warung Seblak',
      qris_image_url: null,
      ewallet_enabled: 0,
      ewallet_info: '',
      bank_transfer_enabled: 0,
      bank_transfer_info: '',
    };

    return res.json({
      settings: {
        adminWaNumber: cfg.admin_wa_number || '',
        qrisEnabled: Boolean(cfg.qris_enabled),
        qrisLabel: cfg.qris_label || 'QRIS Warung Seblak',
        qrisImageUrl: cfg.qris_image_url || '',
        ewalletEnabled: Boolean(cfg.ewallet_enabled),
        ewalletInfo: cfg.ewallet_info || '',
        bankTransferEnabled: Boolean(cfg.bank_transfer_enabled),
        bankTransferInfo: cfg.bank_transfer_info || '',
      },
    });
  } catch (err) {
    console.error('GET /payment-settings error:', err);
    return res.status(500).json({ message: 'Gagal memuat pengaturan pembayaran' });
  }
});

router.post('/orders', uploadImage.single('payment_proof'), createOrder);
router.post('/orders/:code/payment-proof', uploadImage.single('payment_proof'), uploadPaymentProof);
router.get('/orders/track/:code', trackOrder);

module.exports = router;