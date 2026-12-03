const express = require('express');
const router = express.Router();
const verifyAdmin = require('../middleware/authMiddleware');
const uploadImage = require('../middleware/uploadMiddleware');
const {
  loginAdmin,
  getAllOrders,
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

router.post('/login', loginAdmin);

router.get('/orders', verifyAdmin, getAllOrders);
router.patch('/orders/:id/status', verifyAdmin, updateOrderStatus);
router.patch('/orders/:id/payment', verifyAdmin, updateOrderPaymentStatus);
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