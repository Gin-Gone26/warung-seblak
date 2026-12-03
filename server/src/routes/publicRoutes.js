const express = require('express');
const router = express.Router();
const uploadImage = require('../middleware/uploadMiddleware');
const {
  getCatalog,
  createOrder,
  uploadPaymentProof,
  trackOrder,
} = require('../controllers/publicController');

router.get('/catalog', getCatalog);
router.post('/orders', uploadImage.single('payment_proof'), createOrder);
router.post('/orders/:code/payment-proof', uploadImage.single('payment_proof'), uploadPaymentProof);
router.get('/orders/track/:code', trackOrder);

module.exports = router;