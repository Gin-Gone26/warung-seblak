const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v2: cloudinary } = require('cloudinary');
const db = require('../config/db');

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

function extractCloudinaryPublicId(imageUrl) {
  if (!imageUrl || typeof imageUrl !== 'string') return null;
  if (!imageUrl.includes('res.cloudinary.com')) return null;

  try {
    const parsed = new URL(imageUrl);
    const uploadMarker = '/upload/';
    const idx = parsed.pathname.indexOf(uploadMarker);
    if (idx === -1) return null;

    const afterUpload = parsed.pathname.slice(idx + uploadMarker.length);
    // Hapus transformasi jika ada, lalu ambil path setelah versi v12345/
    const parts = afterUpload.split('/').filter(Boolean);
    if (parts.length > 0 && /^v\d+$/.test(parts[0])) {
      parts.shift();
    }
    if (parts.length === 0) return null;

    const joined = parts.join('/');
    return joined.replace(/\.[^/.]+$/, '');
  } catch {
    return null;
  }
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
        (err, result) => {
          if (err) return reject(err);
          resolve(result?.secure_url || null);
        }
      );
      uploadStream.end(file.buffer);
    });
  }

  // Fallback penyimpanan lokal jika variabel Cloudinary belum diset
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

async function deleteUploadedFile(imageUrl) {
  if (!imageUrl || typeof imageUrl !== 'string') return;

  const publicId = extractCloudinaryPublicId(imageUrl);
  if (publicId && hasCloudinaryConfig) {
    try {
      await cloudinary.uploader.destroy(publicId);
    } catch (err) {
      console.error('Gagal menghapus gambar di Cloudinary:', err);
    }
    return;
  }

  if (imageUrl.startsWith('/uploads/')) {
    const filename = path.basename(imageUrl);
    const fullPath = path.join(__dirname, '../../uploads', filename);
    fs.unlink(fullPath, (err) => {
      if (err && err.code !== 'ENOENT') {
        console.error('Gagal menghapus file gambar lokal:', err);
      }
    });
  }
}

async function loginAdmin(req, res) {
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({
      message: 'Body request harus berupa JSON dengan header Content-Type: application/json',
    });
  }

  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ message: 'Username dan password wajib diisi' });
  }

  try {
    const [rows] = await db.query('SELECT * FROM admins WHERE username = ?', [username.trim()]);
    if (rows.length === 0) {
      return res.status(401).json({ message: 'Username atau password salah' });
    }

    const admin = rows[0];
    const isMatch = await bcrypt.compare(password, admin.password_hash);
    if (!isMatch) {
      return res.status(401).json({ message: 'Username atau password salah' });
    }

    const token = jwt.sign(
      { id: admin.id, username: admin.username, name: admin.name },
      process.env.JWT_SECRET,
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
    res.status(500).json({ message: 'Gagal memproses login' });
  }
}

async function getAllOrders(req, res) {
  const { status } = req.query;

  try {
    let query = `
      SELECT id, order_code, customer_name, customer_phone, order_type,
             table_or_address, order_note, total_price,
             payment_method, payment_status, payment_proof_url,
             status, admin_note, created_at, updated_at
      FROM orders
    `;
    const params = [];

    if (status && status !== 'ALL') {
      query += ' WHERE status = ?';
      params.push(status);
    }

    query += ' ORDER BY created_at DESC';

    const [orders] = await db.query(query, params);

    if (orders.length > 0) {
      const orderIds = orders.map((o) => o.id);
      const [items] = await db.query(
        `SELECT oi.id, oi.order_id, oi.broth_type, oi.spicy_level, oi.item_note,
                oi.quantity, oi.unit_price, oi.subtotal, oi.toppings_snapshot, m.name AS menu_name
         FROM order_items oi
         JOIN menus m ON oi.menu_id = m.id
         WHERE oi.order_id IN (?)`,
        [orderIds]
      );

      const itemsByOrder = new Map();
      for (const item of items) {
        if (!itemsByOrder.has(item.order_id)) {
          itemsByOrder.set(item.order_id, []);
        }
        itemsByOrder.get(item.order_id).push(item);
      }

      for (const ord of orders) {
        ord.items = itemsByOrder.get(ord.id) || [];
      }
    }

    res.json({ orders });
  } catch (error) {
    console.error('getAllOrders error:', error);
    res.status(500).json({ message: 'Gagal memuat daftar pesanan' });
  }
}

async function updateOrderStatus(req, res) {
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({
      message: 'Body request harus berupa JSON dengan header Content-Type: application/json',
    });
  }

  const orderId = Number(req.params.id);
  const { status, admin_note } = req.body;

  const allowedStatuses = ['PENDING', 'COOKING', 'READY', 'ON_DELIVERY', 'COMPLETED', 'CANCELLED'];
  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({ message: 'Status pesanan tidak valid' });
  }

  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const [existingRows] = await connection.query(
      'SELECT id, status FROM orders WHERE id = ? FOR UPDATE',
      [orderId]
    );

    if (existingRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ message: 'Pesanan tidak ditemukan' });
    }

    const previousStatus = existingRows[0].status;

    const [result] = await connection.query(
      `UPDATE orders
       SET status = ?, admin_note = COALESCE(?, admin_note)
       WHERE id = ?`,
      [status, admin_note !== undefined ? String(admin_note).trim() : null, orderId]
    );

    if (result.affectedRows === 0) {
      await connection.rollback();
      return res.status(404).json({ message: 'Pesanan tidak ditemukan' });
    }

    if (status === 'CANCELLED' && previousStatus !== 'CANCELLED') {
      const [orderItems] = await connection.query(
        'SELECT quantity, toppings_snapshot FROM order_items WHERE order_id = ?',
        [orderId]
      );

      const restoreMap = new Map();
      for (const oi of orderItems) {
        let tops = [];
        try {
          tops =
            typeof oi.toppings_snapshot === 'string'
              ? JSON.parse(oi.toppings_snapshot)
              : oi.toppings_snapshot || [];
        } catch {
          tops = [];
        }

        for (const t of tops) {
          const tId = Number(t.id);
          const tQty = Number(t.quantity || 1) * Number(oi.quantity || 1);
          if (tId > 0 && tQty > 0) {
            restoreMap.set(tId, (restoreMap.get(tId) || 0) + tQty);
          }
        }
      }

      for (const [tId, restoreQty] of restoreMap.entries()) {
        await connection.query(
          `UPDATE toppings
           SET stock = stock + ?,
               is_available = TRUE
           WHERE id = ?`,
          [restoreQty, tId]
        );
      }
    }

    await connection.commit();
    res.json({ message: 'Status pesanan berhasil diperbarui' });
  } catch (error) {
    await connection.rollback();
    console.error('updateOrderStatus error:', error);
    res.status(500).json({ message: 'Gagal memperbarui status pesanan' });
  } finally {
    connection.release();
  }
}

async function updateOrderPaymentStatus(req, res) {
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({
      message: 'Body request harus berupa JSON dengan header Content-Type: application/json',
    });
  }

  const orderId = Number(req.params.id);
  const { payment_status } = req.body;
  const allowed = ['UNPAID', 'WAITING_VERIFICATION', 'PAID', 'REJECTED'];

  if (!Number.isInteger(orderId) || orderId <= 0) {
    return res.status(400).json({ message: 'ID pesanan tidak valid' });
  }

  if (!allowed.includes(payment_status)) {
    return res.status(400).json({ message: 'Status pembayaran tidak valid' });
  }

  try {
    const [result] = await db.query(
      'UPDATE orders SET payment_status = ? WHERE id = ?',
      [payment_status, orderId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Pesanan tidak ditemukan' });
    }

    return res.json({
      message: 'Status pembayaran berhasil diperbarui',
      payment_status,
    });
  } catch (error) {
    console.error('updateOrderPaymentStatus error:', error);
    return res.status(500).json({ message: 'Gagal memperbarui status pembayaran' });
  }
}

async function getAdminCatalog(req, res) {
  try {
    const [menus] = await db.query('SELECT * FROM menus ORDER BY id ASC');
    const [toppings] = await db.query('SELECT * FROM toppings ORDER BY id ASC');
    res.json({ menus, toppings });
  } catch (error) {
    console.error('getAdminCatalog error:', error);
    res.status(500).json({ message: 'Gagal memuat katalog admin' });
  }
}

async function createMenu(req, res) {
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({ message: 'Body request tidak valid' });
  }

  const { name, description = '', base_price } = req.body;
  const price = Number(base_price);

  if (!name || !Number.isInteger(price) || price < 0) {
    return res.status(400).json({ message: 'Nama dan harga dasar menu wajib valid' });
  }

  try {
    const imageUrl = req.file ? await saveUploadedImage(req.file, 'warung-seblak/menus') : null;
    const [result] = await db.query(
      'INSERT INTO menus (name, description, base_price, image_url, is_available) VALUES (?, ?, ?, ?, TRUE)',
      [String(name).trim(), String(description).trim(), price, imageUrl]
    );
    res.status(201).json({
      message: 'Menu berhasil ditambahkan',
      id: result.insertId,
      image_url: imageUrl,
    });
  } catch (error) {
    console.error('createMenu error:', error);
    res.status(500).json({ message: 'Gagal menambahkan menu' });
  }
}

async function updateMenu(req, res) {
  const menuId = Number(req.params.id);
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({ message: 'Body request tidak valid' });
  }

  const { name, description, base_price, is_available } = req.body;
  const price = Number(base_price);

  if (!name || !String(name).trim() || !Number.isInteger(price) || price < 0) {
    return res.status(400).json({ message: 'Nama dan harga dasar menu wajib valid' });
  }

  try {
    const [rows] = await db.query('SELECT id, image_url, is_available FROM menus WHERE id = ?', [menuId]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Menu tidak ditemukan' });
    }

    const existing = rows[0];
    let nextImageUrl = existing.image_url;
    if (req.file) {
      nextImageUrl = await saveUploadedImage(req.file, 'warung-seblak/menus');
      await deleteUploadedFile(existing.image_url);
    }

    const nextAvailable =
      is_available !== undefined
        ? Boolean(Number(is_available) || is_available === true || is_available === 'true')
        : existing.is_available;

    await db.query(
      `UPDATE menus
       SET name = ?, description = ?, base_price = ?, image_url = ?, is_available = ?
       WHERE id = ?`,
      [
        String(name).trim(),
        description !== undefined ? String(description).trim() : '',
        price,
        nextImageUrl,
        nextAvailable,
        menuId,
      ]
    );

    res.json({ message: 'Menu berhasil diperbarui' });
  } catch (error) {
    console.error('updateMenu error:', error);
    res.status(500).json({ message: 'Gagal memperbarui menu' });
  }
}

async function deleteMenu(req, res) {
  const menuId = Number(req.params.id);
  try {
    const [rows] = await db.query('SELECT id, image_url FROM menus WHERE id = ?', [menuId]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Menu tidak ditemukan' });
    }

    await db.query('DELETE FROM menus WHERE id = ?', [menuId]);
    await deleteUploadedFile(rows[0].image_url);
    res.json({ message: 'Menu berhasil dihapus' });
  } catch (error) {
    console.error('deleteMenu error:', error);
    if (error.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.status(400).json({
        message: 'Menu tidak bisa dihapus karena sudah tercatat pada riwayat pesanan. Nonaktifkan saja statusnya.',
      });
    }
    res.status(500).json({ message: 'Gagal menghapus menu' });
  }
}

async function toggleMenuAvailability(req, res) {
  const menuId = Number(req.params.id);
  try {
    await db.query('UPDATE menus SET is_available = NOT is_available WHERE id = ?', [menuId]);
    res.json({ message: 'Status ketersediaan menu diperbarui' });
  } catch (error) {
    console.error('toggleMenuAvailability error:', error);
    res.status(500).json({ message: 'Gagal mengubah status menu' });
  }
}

async function createTopping(req, res) {
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({ message: 'Body request tidak valid' });
  }

  const { name, category = 'umum', price, stock, daily_stock } = req.body;
  const numPrice = Number(price);
  const hasStockInput = stock !== undefined && stock !== '';
  const hasDailyInput = daily_stock !== undefined && daily_stock !== '';
  const numStock = hasStockInput ? Math.max(0, Math.floor(Number(stock) || 0)) : 0;
  const numDaily = hasDailyInput ? Math.max(0, Math.floor(Number(daily_stock) || 0)) : numStock;

  if (!name || !String(name).trim() || !Number.isInteger(numPrice) || numPrice < 0) {
    return res.status(400).json({ message: 'Nama dan harga bahan wajib valid' });
  }

  if (!Number.isFinite(numStock) || !Number.isFinite(numDaily)) {
    return res.status(400).json({ message: 'Angka stok tidak valid' });
  }

  try {
    const imageUrl = req.file ? await saveUploadedImage(req.file, 'warung-seblak/toppings') : null;
    const [result] = await db.query(
      'INSERT INTO toppings (name, category, price, stock, daily_stock, image_url, is_available) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        String(name).trim(),
        String(category || 'umum').trim(),
        numPrice,
        numStock,
        numDaily,
        imageUrl,
        numStock > 0,
      ]
    );
    res.status(201).json({
      message: 'Bahan berhasil ditambahkan',
      id: result.insertId,
      image_url: imageUrl,
    });
  } catch (error) {
    console.error('createTopping error:', error);
    res.status(500).json({ message: 'Gagal menambahkan bahan' });
  }
}

async function updateTopping(req, res) {
  const toppingId = Number(req.params.id);
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({ message: 'Body request tidak valid' });
  }

  const { name, category, price, stock, daily_stock } = req.body;
  const numPrice = Number(price);
  const numStock = Math.max(0, Math.floor(Number(stock)));
  const numDaily =
    daily_stock !== undefined && daily_stock !== ''
      ? Math.max(0, Math.floor(Number(daily_stock)))
      : numStock;

  if (!name || !String(name).trim() || !Number.isInteger(numPrice) || numPrice < 0) {
    return res.status(400).json({ message: 'Nama dan harga bahan wajib valid' });
  }

  if (!Number.isFinite(numStock) || !Number.isFinite(numDaily)) {
    return res.status(400).json({ message: 'Angka stok tidak valid' });
  }

  try {
    const [rows] = await db.query('SELECT id, image_url FROM toppings WHERE id = ?', [toppingId]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Bahan tidak ditemukan' });
    }

    const existing = rows[0];
    let nextImageUrl = existing.image_url;
    if (req.file) {
      nextImageUrl = await saveUploadedImage(req.file, 'warung-seblak/toppings');
      await deleteUploadedFile(existing.image_url);
    }

    await db.query(
      `UPDATE toppings
       SET name = ?, category = ?, price = ?, stock = ?, daily_stock = ?, image_url = ?, is_available = ?
       WHERE id = ?`,
      [
        String(name).trim(),
        String(category || 'umum').trim(),
        numPrice,
        numStock,
        numDaily,
        nextImageUrl,
        numStock > 0,
        toppingId,
      ]
    );

    res.json({ message: 'Bahan berhasil diperbarui' });
  } catch (error) {
    console.error('updateTopping error:', error);
    res.status(500).json({ message: 'Gagal memperbarui bahan' });
  }
}

async function deleteTopping(req, res) {
  const toppingId = Number(req.params.id);
  try {
    const [rows] = await db.query('SELECT id, image_url FROM toppings WHERE id = ?', [toppingId]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Bahan tidak ditemukan' });
    }

    await db.query('DELETE FROM toppings WHERE id = ?', [toppingId]);
    await deleteUploadedFile(rows[0].image_url);
    res.json({ message: 'Bahan berhasil dihapus' });
  } catch (error) {
    console.error('deleteTopping error:', error);
    res.status(500).json({ message: 'Gagal menghapus bahan' });
  }
}

async function toggleToppingAvailability(req, res) {
  const toppingId = Number(req.params.id);
  try {
    await db.query('UPDATE toppings SET is_available = NOT is_available WHERE id = ?', [toppingId]);
    res.json({ message: 'Status ketersediaan topping diperbarui' });
  } catch (error) {
    console.error('toggleToppingAvailability error:', error);
    res.status(500).json({ message: 'Gagal mengubah status topping' });
  }
}

async function updateToppingStock(req, res) {
  const toppingId = Number(req.params.id);
  const { stock, daily_stock } = req.body || {};

  const parsedStock = Math.max(0, Math.floor(Number(stock)));
  if (!Number.isFinite(parsedStock)) {
    return res.status(400).json({ message: 'Angka stok tidak valid' });
  }

  const parsedDaily =
    daily_stock !== undefined && daily_stock !== ''
      ? Math.max(0, Math.floor(Number(daily_stock)))
      : null;

  try {
    if (parsedDaily !== null && Number.isFinite(parsedDaily)) {
      await db.query(
        'UPDATE toppings SET stock = ?, daily_stock = ?, is_available = ? WHERE id = ?',
        [parsedStock, parsedDaily, parsedStock > 0, toppingId]
      );
    } else {
      await db.query(
        'UPDATE toppings SET stock = ?, is_available = ? WHERE id = ?',
        [parsedStock, parsedStock > 0, toppingId]
      );
    }
    res.json({ message: 'Stok bahan berhasil diperbarui' });
  } catch (error) {
    console.error('updateToppingStock error:', error);
    res.status(500).json({ message: 'Gagal memperbarui stok bahan' });
  }
}

async function resetDailyToppingStocks(req, res) {
  try {
    await db.query(
      'UPDATE toppings SET stock = daily_stock, is_available = (daily_stock > 0)'
    );
    res.json({ message: 'Semua stok bahan berhasil di-reset ke kuota harian!' });
  } catch (error) {
    console.error('resetDailyToppingStocks error:', error);
    res.status(500).json({ message: 'Gagal mereset stok harian' });
  }
}

module.exports = {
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
};