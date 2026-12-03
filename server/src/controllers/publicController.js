const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { v2: cloudinary } = require('cloudinary');
const db = require('../config/db');
const generateOrderCode = require('../utils/generateCode');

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

async function savePaymentProofImage(file, folder = 'warung-seblak/payments') {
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

async function getCatalog(req, res) {
  try {
    const [menus] = await db.query(
      'SELECT id, name, description, base_price, image_url, is_available FROM menus WHERE is_available = TRUE ORDER BY id ASC'
    );
    const [toppings] = await db.query(
      'SELECT id, name, category, price, stock, image_url, is_available FROM toppings WHERE is_available = TRUE AND stock > 0 ORDER BY id ASC'
    );

    res.json({ menus, toppings });
  } catch (error) {
    console.error('getCatalog error:', error);
    res.status(500).json({ message: 'Gagal memuat katalog menu' });
  }
}

function normalizeToppingsInput(item) {
  const mapById = new Map();

  if (Array.isArray(item.toppings)) {
    for (const raw of item.toppings) {
      if (!raw || typeof raw !== 'object') continue;
      const tId = Number(raw.id);
      const tQty = Number(raw.quantity ?? 1);
      if (!Number.isInteger(tId) || tId <= 0) {
        throw new Error('ID topping tidak valid');
      }
      if (!Number.isInteger(tQty) || tQty < 1 || tQty > 20) {
        throw new Error('Jumlah per bahan/topping harus antara 1 sampai 20');
      }
      mapById.set(tId, (mapById.get(tId) || 0) + tQty);
    }
  } else if (Array.isArray(item.topping_ids)) {
    for (const rawId of item.topping_ids) {
      const tId = Number(rawId);
      if (!Number.isInteger(tId) || tId <= 0) {
        throw new Error('ID topping tidak valid');
      }
      mapById.set(tId, (mapById.get(tId) || 0) + 1);
    }
  }

  return Array.from(mapById.entries()).map(([id, quantity]) => ({ id, quantity }));
}

function parseItemsField(rawItems) {
  if (Array.isArray(rawItems)) return rawItems;
  if (typeof rawItems === 'string' && rawItems.trim()) {
    try {
      const parsed = JSON.parse(rawItems);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

async function createOrder(req, res) {
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({
      message: 'Body request harus berupa JSON atau multipart/form-data',
    });
  }

  const {
    customer_name,
    customer_phone,
    order_type = 'takeaway',
    table_or_address = '',
    order_note = '',
    payment_method = 'CASH',
  } = req.body;
  const items = parseItemsField(req.body.items);

  if (!customer_name || !String(customer_name).trim() || !customer_phone || !String(customer_phone).trim()) {
    return res.status(400).json({ message: 'Nama dan nomor WhatsApp wajib diisi' });
  }

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'Keranjang pesanan tidak boleh kosong' });
  }

  const validOrderTypes = ['dine_in', 'takeaway', 'delivery'];
  const normalizedOrderType = validOrderTypes.includes(order_type) ? order_type : 'takeaway';

  const validPaymentMethods = ['CASH', 'QRIS', 'EWALLET', 'BANK_TRANSFER'];
  const normalizedPaymentMethod = validPaymentMethods.includes(String(payment_method).toUpperCase())
    ? String(payment_method).toUpperCase()
    : 'CASH';

  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const [dbMenus] = await connection.query(
      'SELECT id, name, base_price, is_available FROM menus'
    );
    const [dbToppings] = await connection.query(
      'SELECT id, name, price, stock, is_available FROM toppings FOR UPDATE'
    );

    const menuMap = new Map(dbMenus.map((m) => [m.id, m]));
    const toppingMap = new Map(dbToppings.map((t) => [t.id, t]));

    let grandTotal = 0;
    const preparedItems = [];
    const totalToppingDeduction = new Map();

    for (const item of items) {
      if (!item || typeof item !== 'object') {
        throw new Error('Format item pesanan tidak valid');
      }

      const menuId = Number(item.menu_id);
      const quantity = Number(item.quantity);
      const spicyLevel = Number(item.spicy_level ?? 0);
      const brothType = String(item.broth_type || 'original').slice(0, 50);
      const itemNote = item.item_note ? String(item.item_note).slice(0, 255) : null;
      const requestedToppings = normalizeToppingsInput(item);

      const menu = menuMap.get(menuId);
      if (!menu || !menu.is_available) {
        throw new Error(`Menu dengan ID ${menuId} tidak tersedia`);
      }

      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
        throw new Error('Jumlah mangkuk/porsi harus antara 1 sampai 50 per item');
      }

      if (!Number.isInteger(spicyLevel) || spicyLevel < 0 || spicyLevel > 5) {
        throw new Error('Level pedas harus antara 0 sampai 5');
      }

      let toppingsPerBowlTotal = 0;
      const toppingsSnapshot = [];

      for (const reqTop of requestedToppings) {
        const topping = toppingMap.get(reqTop.id);
        if (!topping || !topping.is_available || Number(topping.stock) <= 0) {
          throw new Error(`Bahan/topping "${topping?.name || reqTop.id}" sedang habis atau tidak tersedia`);
        }

        const totalNeededForThisItem = reqTop.quantity * quantity;
        const nextTotalNeeded = (totalToppingDeduction.get(topping.id) || 0) + totalNeededForThisItem;

        if (nextTotalNeeded > Number(topping.stock)) {
          throw new Error(
            `Stok "${topping.name}" tidak mencukupi (tersisa ${topping.stock} porsi, diminta ${nextTotalNeeded} porsi)`
          );
        }

        totalToppingDeduction.set(topping.id, nextTotalNeeded);

        const unitTopPrice = Number(topping.price);
        const topSubtotal = unitTopPrice * reqTop.quantity;
        toppingsPerBowlTotal += topSubtotal;

        toppingsSnapshot.push({
          id: topping.id,
          name: topping.name,
          price: unitTopPrice,
          quantity: reqTop.quantity,
          subtotal: topSubtotal,
        });
      }

      const unitPrice = Number(menu.base_price) + toppingsPerBowlTotal;
      const subtotal = unitPrice * quantity;
      grandTotal += subtotal;

      preparedItems.push({
        menu_id: menu.id,
        broth_type: brothType,
        spicy_level: spicyLevel,
        item_note: itemNote,
        quantity,
        unit_price: unitPrice,
        subtotal,
        toppings_snapshot: JSON.stringify(toppingsSnapshot),
      });
    }

    for (const [toppingId, usedQty] of totalToppingDeduction.entries()) {
      await connection.query(
        `UPDATE toppings
         SET stock = GREATEST(0, stock - ?),
             is_available = IF(GREATEST(0, stock - ?) > 0, is_available, FALSE)
         WHERE id = ?`,
        [usedQty, usedQty, toppingId]
      );
    }

    let paymentProofUrl = null;
    let paymentStatus = 'UNPAID';

    if (normalizedPaymentMethod !== 'CASH' && req.file) {
      paymentProofUrl = await savePaymentProofImage(req.file, 'warung-seblak/payments');
      paymentStatus = 'WAITING_VERIFICATION';
    }

    let orderCode = generateOrderCode();
    let exists = true;
    while (exists) {
      const [rows] = await connection.query('SELECT id FROM orders WHERE order_code = ?', [orderCode]);
      if (rows.length === 0) {
        exists = false;
      } else {
        orderCode = generateOrderCode();
      }
    }

    const trimmedName = String(customer_name).trim();
    const trimmedPhone = String(customer_phone).trim();

    const [orderResult] = await connection.query(
      `INSERT INTO orders
        (order_code, customer_name, customer_phone, order_type, table_or_address, order_note,
         total_price, payment_method, payment_status, payment_proof_url, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
      [
        orderCode,
        trimmedName,
        trimmedPhone,
        normalizedOrderType,
        table_or_address ? String(table_or_address).trim() : null,
        order_note ? String(order_note).trim() : null,
        grandTotal,
        normalizedPaymentMethod,
        paymentStatus,
        paymentProofUrl,
      ]
    );

    const orderId = orderResult.insertId;

    for (const pItem of preparedItems) {
      await connection.query(
        `INSERT INTO order_items
          (order_id, menu_id, broth_type, spicy_level, item_note, quantity, unit_price, subtotal, toppings_snapshot)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderId,
          pItem.menu_id,
          pItem.broth_type,
          pItem.spicy_level,
          pItem.item_note,
          pItem.quantity,
          pItem.unit_price,
          pItem.subtotal,
          pItem.toppings_snapshot,
        ]
      );
    }

    await connection.commit();

    res.status(201).json({
      message: 'Pesanan berhasil dibuat',
      order: {
        order_code: orderCode,
        customer_name: trimmedName,
        order_type: normalizedOrderType,
        total_price: grandTotal,
        payment_method: normalizedPaymentMethod,
        payment_status: paymentStatus,
        payment_proof_url: paymentProofUrl,
        status: 'PENDING',
      },
    });
  } catch (error) {
    await connection.rollback();
    console.error('createOrder error:', error);
    res.status(400).json({ message: error.message || 'Gagal membuat pesanan' });
  } finally {
    connection.release();
  }
}

async function uploadPaymentProof(req, res) {
  const code = String(req.params.code || '').trim().toUpperCase();

  if (!code) {
    return res.status(400).json({ message: 'Kode pesanan wajib dimasukkan' });
  }

  if (!req.file) {
    return res.status(400).json({ message: 'File bukti pembayaran wajib diunggah' });
  }

  try {
    const [rows] = await db.query(
      'SELECT id, order_code, payment_method, payment_status FROM orders WHERE order_code = ? LIMIT 1',
      [code]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Pesanan dengan kode tersebut tidak ditemukan' });
    }

    const proofUrl = await savePaymentProofImage(req.file, 'warung-seblak/payments');

    await db.query(
      `UPDATE orders
       SET payment_proof_url = ?, payment_status = 'WAITING_VERIFICATION'
       WHERE id = ?`,
      [proofUrl, rows[0].id]
    );

    return res.json({
      message: 'Bukti pembayaran berhasil dikirim. Menunggu verifikasi admin.',
      payment_status: 'WAITING_VERIFICATION',
      payment_proof_url: proofUrl,
    });
  } catch (error) {
    console.error('uploadPaymentProof error:', error);
    return res.status(500).json({ message: error.message || 'Gagal mengunggah bukti pembayaran' });
  }
}

async function trackOrder(req, res) {
  const code = String(req.params.code || '').trim().toUpperCase();

  if (!code) {
    return res.status(400).json({ message: 'Kode pesanan wajib dimasukkan' });
  }

  try {
    const [orders] = await db.query(
      `SELECT id, order_code, customer_name, order_type, table_or_address, order_note,
              total_price, payment_method, payment_status, payment_proof_url,
              status, admin_note, created_at, updated_at
       FROM orders
       WHERE order_code = ?`,
      [code]
    );

    if (orders.length === 0) {
      return res.status(404).json({ message: 'Pesanan dengan kode tersebut tidak ditemukan' });
    }

    const order = orders[0];

    const [items] = await db.query(
      `SELECT oi.id, oi.broth_type, oi.spicy_level, oi.item_note, oi.quantity,
              oi.unit_price, oi.subtotal, oi.toppings_snapshot, m.name AS menu_name
       FROM order_items oi
       JOIN menus m ON oi.menu_id = m.id
       WHERE oi.order_id = ?`,
      [order.id]
    );

    res.json({
      order: {
        ...order,
        items,
      },
    });
  } catch (error) {
    console.error('trackOrder error:', error);
    res.status(500).json({ message: 'Gagal melacak pesanan' });
  }
}

module.exports = {
  getCatalog,
  createOrder,
  uploadPaymentProof,
  trackOrder,
};