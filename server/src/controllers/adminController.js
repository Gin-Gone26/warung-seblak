const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v2: cloudinary } = require('cloudinary');
const db = require('../config/db');

const VALID_STATUSES = ['PENDING', 'COOKING', 'READY', 'ON_DELIVERY', 'COMPLETED', 'CANCELLED'];
const VALID_PAYMENT_STATUSES = ['UNPAID', 'WAITING_VERIFICATION', 'PAID', 'REJECTED'];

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

async function saveUploadedImage(file, folder = 'warung-seblak') {
  if (!file) return null;

  if (hasCloudinaryConfig) {
    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: 'image',
        },
        (error, result) => {
          if (error) return reject(error);
          resolve(result?.secure_url || null);
        }
      );
      uploadStream.end(file.buffer);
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
  const ext = extMap[file.mimetype] || path.extname(file.originalname) || '.jpg';
  const uniqueName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
  const fullPath = path.join(uploadsDir, uniqueName);

  await fs.promises.writeFile(fullPath, file.buffer);
  return `/uploads/${uniqueName}`;
}

function toJakartaDateParts(dateInput) {
  const d = new Date(dateInput);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);

  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  return { year, month, day, dateStr };
}

function getMondayDateStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = utcDate.getUTCDay(); // 0 = Minggu, 1 = Senin ... 6 = Sabtu
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  utcDate.setUTCDate(utcDate.getUTCDate() + diffToMonday);

  const wy = utcDate.getUTCFullYear();
  const wm = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
  const wd = String(utcDate.getUTCDate()).padStart(2, '0');
  return `${wy}-${wm}-${wd}`;
}

function addDaysToDateStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d + days));
  const wy = utcDate.getUTCFullYear();
  const wm = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
  const wd = String(utcDate.getUTCDate()).padStart(2, '0');
  return `${wy}-${wm}-${wd}`;
}

async function loginAdmin(req, res) {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ message: 'Username dan password wajib diisi' });
  }

  try {
    const [admins] = await db.query(
      'SELECT id, username, password_hash, name FROM admins WHERE username = ? LIMIT 1',
      [String(username).trim()]
    );

    if (admins.length === 0) {
      return res.status(401).json({ message: 'Username atau password salah' });
    }

    const admin = admins[0];
    const isValid = await bcrypt.compare(String(password), admin.password_hash);

    if (!isValid) {
      return res.status(401).json({ message: 'Username atau password salah' });
    }

    const secret = process.env.JWT_SECRET || 'seblak_secret_key_change_me';
    const token = jwt.sign(
      { id: admin.id, username: admin.username, name: admin.name },
      secret,
      { expiresIn: '12h' }
    );

    res.json({
      message: 'Login berhasil',
      token,
      admin: {
        id: admin.id,
        username: admin.username,
        name: admin.name,
      },
    });
  } catch (error) {
    console.error('loginAdmin error:', error);
    res.status(500).json({ message: 'Terjadi kesalahan saat login' });
  }
}

async function getAllOrders(req, res) {
  const statusFilter = req.query.status ? String(req.query.status).toUpperCase() : null;

  try {
    let query = `
      SELECT id, order_code, customer_name, customer_phone, order_type, table_or_address,
             order_note, total_price, payment_method, payment_status, payment_proof_url,
             status, admin_note, created_at, updated_at
      FROM orders
    `;
    const params = [];

    if (statusFilter && VALID_STATUSES.includes(statusFilter)) {
      query += ' WHERE status = ?';
      params.push(statusFilter);
    }

    query += ' ORDER BY created_at DESC';

    const [orders] = await db.query(query, params);

    if (orders.length === 0) {
      return res.json({ orders: [] });
    }

    const orderIds = orders.map((o) => o.id);
    const placeholders = orderIds.map(() => '?').join(',');

    const [items] = await db.query(
      `SELECT oi.id, oi.order_id, oi.broth_type, oi.spicy_level, oi.item_note,
              oi.quantity, oi.unit_price, oi.subtotal, oi.toppings_snapshot, m.name AS menu_name
       FROM order_items oi
       JOIN menus m ON oi.menu_id = m.id
       WHERE oi.order_id IN (${placeholders})
       ORDER BY oi.id ASC`,
      orderIds
    );

    const itemsByOrderId = new Map();
    for (const item of items) {
      if (!itemsByOrderId.has(item.order_id)) {
        itemsByOrderId.set(item.order_id, []);
      }
      itemsByOrderId.get(item.order_id).push(item);
    }

    const formatted = orders.map((o) => ({
      ...o,
      items: itemsByOrderId.get(o.id) || [],
    }));

    res.json({ orders: formatted });
  } catch (error) {
    console.error('getAllOrders error:', error);
    res.status(500).json({ message: 'Gagal mengambil daftar pesanan' });
  }
}

function isValidDateStr(str) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(str || '').trim());
}

async function getRevenueRecap(req, res) {
  try {
    const period = ['daily', 'weekly', 'monthly', 'yearly'].includes(
      String(req.query.period || '').toLowerCase()
    )
      ? String(req.query.period).toLowerCase()
      : 'daily';

    const onlyPaid = String(req.query.onlyPaid || 'false').toLowerCase() === 'true';
    const startDate = isValidDateStr(req.query.startDate) ? String(req.query.startDate).trim() : '';
    const endDate = isValidDateStr(req.query.endDate) ? String(req.query.endDate).trim() : '';

    const sql = onlyPaid
      ? `SELECT id, order_code, total_price, payment_method, payment_status, created_at, updated_at
         FROM orders
         WHERE status = 'COMPLETED' AND payment_status = 'PAID'
         ORDER BY COALESCE(updated_at, created_at) DESC`
      : `SELECT id, order_code, total_price, payment_method, payment_status, created_at, updated_at
         FROM orders
         WHERE status = 'COMPLETED'
         ORDER BY COALESCE(updated_at, created_at) DESC`;

    const [rows] = await db.query(sql);

    const bucketMap = new Map();
    const byPayment = {
      CASH: { count: 0, revenue: 0 },
      QRIS: { count: 0, revenue: 0 },
      EWALLET: { count: 0, revenue: 0 },
      BANK_TRANSFER: { count: 0, revenue: 0 },
    };

    let totalRevenue = 0;
    let totalOrders = 0;

    for (const row of rows) {
      const refDate = row.updated_at || row.created_at;
      const { year, month, dateStr } = toJakartaDateParts(refDate);

      if (startDate && dateStr < startDate) continue;
      if (endDate && dateStr > endDate) continue;

      const amount = Number(row.total_price || 0);
      totalRevenue += amount;
      totalOrders += 1;

      const pm = String(row.payment_method || 'CASH').toUpperCase();
      if (!byPayment[pm]) {
        byPayment[pm] = { count: 0, revenue: 0 };
      }
      byPayment[pm].count += 1;
      byPayment[pm].revenue += amount;

      let key = dateStr;
      let label = dateStr;
      let sortKey = dateStr;

      if (period === 'weekly') {
        const mondayStr = getMondayDateStr(dateStr);
        const sundayStr = addDaysToDateStr(mondayStr, 6);
        key = mondayStr;
        label = `${mondayStr} s/d ${sundayStr}`;
        sortKey = mondayStr;
      } else if (period === 'monthly') {
        const mm = String(month).padStart(2, '0');
        key = `${year}-${mm}`;
        label = `${year}-${mm}`;
        sortKey = `${year}-${mm}`;
      } else if (period === 'yearly') {
        key = `${year}`;
        label = `Tahun ${year}`;
        sortKey = `${year}`;
      }

      if (!bucketMap.has(key)) {
        bucketMap.set(key, {
          key,
          label,
          sortKey,
          orderCount: 0,
          revenue: 0,
        });
      }

      const bucket = bucketMap.get(key);
      bucket.orderCount += 1;
      bucket.revenue += amount;
    }

    const breakdown = Array.from(bucketMap.values()).sort((a, b) =>
      b.sortKey.localeCompare(a.sortKey)
    );

    return res.json({
      period,
      onlyPaid,
      startDate,
      endDate,
      summary: {
        totalRevenue,
        totalOrders,
        averageOrderValue: totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0,
      },
      byPayment,
      breakdown,
    });
  } catch (error) {
    console.error('getRevenueRecap error:', error);
    return res.status(500).json({ message: 'Gagal memuat rekap pemasukan' });
  }
}

async function updateOrderStatus(req, res) {
  const orderId = Number(req.params.id);
  const { status, admin_note } = req.body;

  if (!Number.isInteger(orderId) || orderId <= 0) {
    return res.status(400).json({ message: 'ID pesanan tidak valid' });
  }

  const normalizedStatus = String(status || '').toUpperCase();
  if (!VALID_STATUSES.includes(normalizedStatus)) {
    return res.status(400).json({
      message: `Status tidak valid. Pilihan: ${VALID_STATUSES.join(', ')}`,
    });
  }

  try {
    const [existing] = await db.query('SELECT id, admin_note FROM orders WHERE id = ?', [orderId]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Pesanan tidak ditemukan' });
    }

    const nextNote =
      admin_note !== undefined ? String(admin_note).trim() || null : existing[0].admin_note;

    await db.query(
      'UPDATE orders SET status = ?, admin_note = ? WHERE id = ?',
      [normalizedStatus, nextNote, orderId]
    );

    res.json({
      message: 'Status pesanan diperbarui',
      order: {
        id: orderId,
        status: normalizedStatus,
        admin_note: nextNote,
      },
    });
  } catch (error) {
    console.error('updateOrderStatus error:', error);
    res.status(500).json({ message: 'Gagal memperbarui status pesanan' });
  }
}

async function updateOrderPaymentStatus(req, res) {
  const orderId = Number(req.params.id);
  const rawPaymentStatus = req.body.payment_status ?? req.body.paymentStatus;

  if (!Number.isInteger(orderId) || orderId <= 0) {
    return res.status(400).json({ message: 'ID pesanan tidak valid' });
  }

  const normalizedPaymentStatus = String(rawPaymentStatus || '').toUpperCase();
  if (!VALID_PAYMENT_STATUSES.includes(normalizedPaymentStatus)) {
    return res.status(400).json({
      message: `Status pembayaran tidak valid. Pilihan: ${VALID_PAYMENT_STATUSES.join(', ')}`,
    });
  }

  try {
    const [existing] = await db.query('SELECT id, order_code FROM orders WHERE id = ?', [orderId]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Pesanan tidak ditemukan' });
    }

    await db.query(
      'UPDATE orders SET payment_status = ? WHERE id = ?',
      [normalizedPaymentStatus, orderId]
    );

    return res.json({
      message: 'Status pembayaran pesanan diperbarui',
      order: {
        id: orderId,
        order_code: existing[0].order_code,
        payment_status: normalizedPaymentStatus,
      },
    });
  } catch (error) {
    console.error('updateOrderPaymentStatus error:', error);
    return res.status(500).json({ message: 'Gagal memperbarui status pembayaran' });
  }
}

async function getAdminCatalog(req, res) {
  try {
    const [menus] = await db.query(
      'SELECT id, name, description, base_price, image_url, is_available FROM menus ORDER BY id ASC'
    );
    const [toppings] = await db.query(
      'SELECT id, name, category, price, stock, daily_stock, image_url, is_available FROM toppings ORDER BY id ASC'
    );
    res.json({ menus, toppings });
  } catch (error) {
    console.error('getAdminCatalog error:', error);
    res.status(500).json({ message: 'Gagal memuat katalog admin' });
  }
}

async function createMenu(req, res) {
  const { name, description = '', base_price } = req.body;
  const priceNum = Number(base_price);

  if (!name || !String(name).trim() || Number.isNaN(priceNum) || priceNum < 0) {
    return res.status(400).json({ message: 'Nama menu dan harga dasar (>= 0) wajib diisi' });
  }

  try {
    const imageUrl = await saveUploadedImage(req.file, 'warung-seblak/menus');
    const [result] = await db.query(
      'INSERT INTO menus (name, description, base_price, image_url, is_available) VALUES (?, ?, ?, ?, TRUE)',
      [String(name).trim(), String(description).trim() || null, priceNum, imageUrl]
    );

    res.status(201).json({
      message: 'Menu berhasil ditambahkan',
      menu: {
        id: result.insertId,
        name: String(name).trim(),
        description: String(description).trim() || null,
        base_price: priceNum,
        image_url: imageUrl,
        is_available: true,
      },
    });
  } catch (error) {
    console.error('createMenu error:', error);
    res.status(500).json({ message: error.message || 'Gagal menambah menu' });
  }
}

async function updateMenu(req, res) {
  const id = Number(req.params.id);
  const { name, description = '', base_price } = req.body;
  const priceNum = Number(base_price);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ message: 'ID menu tidak valid' });
  }

  if (!name || !String(name).trim() || Number.isNaN(priceNum) || priceNum < 0) {
    return res.status(400).json({ message: 'Nama menu dan harga dasar (>= 0) wajib diisi' });
  }

  try {
    const [existing] = await db.query('SELECT id, image_url FROM menus WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Menu tidak ditemukan' });
    }

    let imageUrl = existing[0].image_url;
    if (req.file) {
      imageUrl = await saveUploadedImage(req.file, 'warung-seblak/menus');
    }

    await db.query(
      'UPDATE menus SET name = ?, description = ?, base_price = ?, image_url = ? WHERE id = ?',
      [String(name).trim(), String(description).trim() || null, priceNum, imageUrl, id]
    );

    res.json({
      message: 'Menu berhasil diperbarui',
      menu: {
        id,
        name: String(name).trim(),
        description: String(description).trim() || null,
        base_price: priceNum,
        image_url: imageUrl,
      },
    });
  } catch (error) {
    console.error('updateMenu error:', error);
    res.status(500).json({ message: error.message || 'Gagal memperbarui menu' });
  }
}

async function deleteMenu(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ message: 'ID menu tidak valid' });
  }

  try {
    const [existing] = await db.query('SELECT id FROM menus WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Menu tidak ditemukan' });
    }

    await db.query('DELETE FROM menus WHERE id = ?', [id]);
    res.json({ message: 'Menu berhasil dihapus' });
  } catch (error) {
    console.error('deleteMenu error:', error);
    res.status(500).json({
      message: 'Gagal menghapus menu (pastikan menu tidak sedang dipakai riwayat pesanan)',
    });
  }
}

async function toggleMenuAvailability(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ message: 'ID menu tidak valid' });
  }

  try {
    const [rows] = await db.query('SELECT id, is_available FROM menus WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Menu tidak ditemukan' });
    }

    const nextAvail = !rows[0].is_available;
    await db.query('UPDATE menus SET is_available = ? WHERE id = ?', [nextAvail, id]);

    res.json({
      message: 'Ketersediaan menu diperbarui',
      menu: { id, is_available: nextAvail },
    });
  } catch (error) {
    console.error('toggleMenuAvailability error:', error);
    res.status(500).json({ message: 'Gagal mengubah status menu' });
  }
}

async function createTopping(req, res) {
  const { name, category = 'umum', price, stock = 0, daily_stock } = req.body;
  const priceNum = Number(price);
  const stockNum = Number(stock);
  const dailyStockNum =
    daily_stock !== undefined && daily_stock !== '' ? Number(daily_stock) : stockNum;

  if (!name || !String(name).trim() || Number.isNaN(priceNum) || priceNum < 0) {
    return res.status(400).json({ message: 'Nama bahan dan harga (>= 0) wajib diisi' });
  }

  if (Number.isNaN(stockNum) || stockNum < 0 || Number.isNaN(dailyStockNum) || dailyStockNum < 0) {
    return res.status(400).json({ message: 'Stok awal dan stok harian harus berupa angka >= 0' });
  }

  const finalStock = Math.floor(stockNum);
  const finalDailyStock = Math.floor(dailyStockNum);

  try {
    const imageUrl = await saveUploadedImage(req.file, 'warung-seblak/toppings');
    const isAvail = finalStock > 0;

    const [result] = await db.query(
      'INSERT INTO toppings (name, category, price, stock, daily_stock, image_url, is_available) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        String(name).trim(),
        String(category).trim() || 'umum',
        priceNum,
        finalStock,
        finalDailyStock,
        imageUrl,
        isAvail,
      ]
    );

    res.status(201).json({
      message: 'Bahan/topping berhasil ditambahkan',
      topping: {
        id: result.insertId,
        name: String(name).trim(),
        category: String(category).trim() || 'umum',
        price: priceNum,
        stock: finalStock,
        daily_stock: finalDailyStock,
        image_url: imageUrl,
        is_available: isAvail,
      },
    });
  } catch (error) {
    console.error('createTopping error:', error);
    res.status(500).json({ message: error.message || 'Gagal menambah bahan/topping' });
  }
}

async function updateTopping(req, res) {
  const id = Number(req.params.id);
  const { name, category = 'umum', price, stock, daily_stock } = req.body;
  const priceNum = Number(price);
  const stockNum = Number(stock);
  const dailyStockNum =
    daily_stock !== undefined && daily_stock !== '' ? Number(daily_stock) : stockNum;

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ message: 'ID bahan tidak valid' });
  }

  if (!name || !String(name).trim() || Number.isNaN(priceNum) || priceNum < 0) {
    return res.status(400).json({ message: 'Nama bahan dan harga (>= 0) wajib diisi' });
  }

  if (Number.isNaN(stockNum) || stockNum < 0 || Number.isNaN(dailyStockNum) || dailyStockNum < 0) {
    return res.status(400).json({ message: 'Stok harus berupa angka >= 0' });
  }

  const finalStock = Math.floor(stockNum);
  const finalDailyStock = Math.floor(dailyStockNum);

  try {
    const [existing] = await db.query('SELECT id, image_url FROM toppings WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Bahan tidak ditemukan' });
    }

    let imageUrl = existing[0].image_url;
    if (req.file) {
      imageUrl = await saveUploadedImage(req.file, 'warung-seblak/toppings');
    }

    const isAvail = finalStock > 0;

    await db.query(
      'UPDATE toppings SET name = ?, category = ?, price = ?, stock = ?, daily_stock = ?, image_url = ?, is_available = ? WHERE id = ?',
      [
        String(name).trim(),
        String(category).trim() || 'umum',
        priceNum,
        finalStock,
        finalDailyStock,
        imageUrl,
        isAvail,
        id,
      ]
    );

    res.json({
      message: 'Bahan prasmanan berhasil diperbarui',
      topping: {
        id,
        name: String(name).trim(),
        category: String(category).trim() || 'umum',
        price: priceNum,
        stock: finalStock,
        daily_stock: finalDailyStock,
        image_url: imageUrl,
        is_available: isAvail,
      },
    });
  } catch (error) {
    console.error('updateTopping error:', error);
    res.status(500).json({ message: error.message || 'Gagal memperbarui bahan prasmanan' });
  }
}

async function deleteTopping(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ message: 'ID bahan tidak valid' });
  }

  try {
    const [existing] = await db.query('SELECT id FROM toppings WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Bahan tidak ditemukan' });
    }

    await db.query('DELETE FROM toppings WHERE id = ?', [id]);
    res.json({ message: 'Bahan prasmanan berhasil dihapus' });
  } catch (error) {
    console.error('deleteTopping error:', error);
    res.status(500).json({ message: 'Gagal menghapus bahan prasmanan' });
  }
}

async function toggleToppingAvailability(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ message: 'ID topping tidak valid' });
  }

  try {
    const [rows] = await db.query('SELECT id, stock, daily_stock, is_available FROM toppings WHERE id = ?', [
      id,
    ]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Topping tidak ditemukan' });
    }

    const current = rows[0];
    const currentlyAvailable = Boolean(current.is_available) && Number(current.stock) > 0;

    if (currentlyAvailable) {
      await db.query('UPDATE toppings SET is_available = FALSE WHERE id = ?', [id]);
      return res.json({
        message: 'Ketersediaan topping diubah menjadi habis',
        topping: { id, stock: Number(current.stock), is_available: false },
      });
    } else {
      const restoredStock =
        Number(current.stock) > 0
          ? Number(current.stock)
          : Number(current.daily_stock) > 0
            ? Number(current.daily_stock)
            : 10;

      await db.query('UPDATE toppings SET stock = ?, is_available = TRUE WHERE id = ?', [
        restoredStock,
        id,
      ]);

      return res.json({
        message: `Topping diaktifkan kembali (stok: ${restoredStock})`,
        topping: { id, stock: restoredStock, is_available: true },
      });
    }
  } catch (error) {
    console.error('toggleToppingAvailability error:', error);
    res.status(500).json({ message: 'Gagal mengubah status topping' });
  }
}

async function updateToppingStock(req, res) {
  const id = Number(req.params.id);
  const { stock, daily_stock } = req.body;
  const stockNum = Number(stock);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ message: 'ID topping tidak valid' });
  }

  if (Number.isNaN(stockNum) || stockNum < 0) {
    return res.status(400).json({ message: 'Stok harus berupa angka >= 0' });
  }

  const finalStock = Math.floor(stockNum);
  const isAvail = finalStock > 0;

  try {
    const [rows] = await db.query('SELECT id, daily_stock FROM toppings WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Topping tidak ditemukan' });
    }

    const finalDailyStock =
      daily_stock !== undefined && daily_stock !== '' && !Number.isNaN(Number(daily_stock))
        ? Math.max(0, Math.floor(Number(daily_stock)))
        : Number(rows[0].daily_stock);

    await db.query(
      'UPDATE toppings SET stock = ?, daily_stock = ?, is_available = ? WHERE id = ?',
      [finalStock, finalDailyStock, isAvail, id]
    );

    res.json({
      message: 'Stok topping diperbarui',
      topping: {
        id,
        stock: finalStock,
        daily_stock: finalDailyStock,
        is_available: isAvail,
      },
    });
  } catch (error) {
    console.error('updateToppingStock error:', error);
    res.status(500).json({ message: 'Gagal memperbarui stok topping' });
  }
}

async function resetDailyToppingStocks(req, res) {
  try {
    await db.query(
      `UPDATE toppings
       SET stock = daily_stock,
           is_available = IF(daily_stock > 0, TRUE, FALSE)`
    );

    const [toppings] = await db.query(
      'SELECT id, name, category, price, stock, daily_stock, image_url, is_available FROM toppings ORDER BY id ASC'
    );

    res.json({
      message: 'Semua stok bahan prasmanan berhasil di-reset ke kuota harian',
      toppings,
    });
  } catch (error) {
    console.error('resetDailyToppingStocks error:', error);
    res.status(500).json({ message: 'Gagal me-reset stok harian' });
  }
}

module.exports = {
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
};