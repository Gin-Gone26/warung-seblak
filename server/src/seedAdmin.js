const bcrypt = require('bcryptjs');
const db = require('./config/db');

async function seedAdmin() {
  const username = 'admin';
  const password = 'admin123';
  const name = 'Pemilik Warung Seblak';

  try {
    const hash = await bcrypt.hash(password, 10);
    await db.query(
      'INSERT INTO admins (username, password_hash, name) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash)',
      [username, hash, name]
    );
    console.log('Akun admin berhasil dibuat! Username: admin | Password: admin123');
    process.exit(0);
  } catch (error) {
    console.error('Gagal membuat admin:', error);
    process.exit(1);
  }
}

seedAdmin();