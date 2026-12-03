const express = require('express');
const router = express.Router();
const { getCatalog, createOrder, trackOrder } = require('../controllers/publicController');

router.get('/catalog', getCatalog);
router.post('/orders', createOrder);
router.get('/orders/track/:code', trackOrder);

module.exports = router;