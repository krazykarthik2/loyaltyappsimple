const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const path = require('node:path');

const db = new DatabaseSync(path.join(__dirname, 'loyalty.db'));

db.exec(`
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL DEFAULT '',
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    referral_code TEXT UNIQUE NOT NULL,
    referred_by INTEGER,
    referrals_count INTEGER NOT NULL DEFAULT 0,
    stars INTEGER NOT NULL DEFAULT 0,
    total_cuts INTEGER NOT NULL DEFAULT 0,
    free_cuts_claimed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS styles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    image_url TEXT NOT NULL,
    description TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS user_favorites (
    user_id INTEGER NOT NULL,
    style_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, style_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (style_id) REFERENCES styles(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    rating INTEGER NOT NULL,
    redirected_to_maps INTEGER NOT NULL DEFAULT 0,
    feedback TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS cuts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    is_free INTEGER NOT NULL DEFAULT 0,
    photo_data TEXT DEFAULT '',
    registered_by_admin_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS qr_tokens (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(derived, 'hex'));
}

function seed() {
  try {
    db.exec("ALTER TABLE users ADD COLUMN name TEXT NOT NULL DEFAULT ''");
  } catch {}
  db.prepare("UPDATE users SET name = 'Barber Admin' WHERE email = 'admin@barber.local' AND name = ''").run();
  db.prepare("UPDATE users SET name = 'Karthik' WHERE email = 'user@barber.local' AND name = ''").run();

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  insertSetting.run('n', '4');   // Every n=4 stars -> next cut is free (every 5th cut)
  insertSetting.run('x', '28');  // Notify every x=28 days without a cut

  const adminExists = db.prepare('SELECT id FROM users WHERE email = ?').get('admin@barber.local');
  if (!adminExists) {
    db.prepare(`
      INSERT INTO users (email, password_hash, role, referral_code)
      VALUES (?, ?, 'admin', ?)
    `).run('admin@barber.local', hashPassword('admin123'), 'ADMIN01');
  }

  const userExists = db.prepare('SELECT id FROM users WHERE email = ?').get('user@barber.local');
  if (!userExists) {
    const res = db.prepare(`
      INSERT INTO users (email, password_hash, role, referral_code, referrals_count, stars, total_cuts, free_cuts_claimed)
      VALUES (?, ?, 'user', ?, 2, 3, 2, 0)
    `).run('user@barber.local', hashPassword('user123'), 'BARBER01');
    const userId = res.lastInsertRowid;

    // Seed 2 past cuts so timeline & days-since-last-cut are immediately visible
    db.prepare(`INSERT INTO cuts (user_id, is_free, created_at) VALUES (?, 0, datetime('now', '-65 days'))`).run(userId);
    db.prepare(`INSERT INTO cuts (user_id, is_free, created_at) VALUES (?, 0, datetime('now', '-30 days'))`).run(userId);
  }

  const styleCount = db.prepare('SELECT COUNT(*) as c FROM styles').get().c;
  if (styleCount === 0) {
    const defaultStyles = [
      { name: 'Buzz Cut', url: 'https://images.unsplash.com/photo-1599351431202-1e0f0137899a?w=400&h=400&fit=crop', desc: 'Clean, ultra-short uniform clipper cut.' },
      { name: 'Classic Pompadour', url: 'https://images.unsplash.com/photo-1621605815971-fbc98d665033?w=400&h=400&fit=crop', desc: 'Voluminous swept-back top with tapered sides.' },
      { name: 'Crew Cut', url: 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=400&h=400&fit=crop', desc: 'Timeless short sides with slightly longer top.' },
      { name: 'French Crop', url: 'https://images.unsplash.com/photo-1593702275687-f8b402bf1fb5?w=400&h=400&fit=crop', desc: 'Textured top with a clean blunt fringe.' },
      { name: 'High Skin Fade', url: 'https://images.unsplash.com/photo-1605497788044-5a32c7078486?w=400&h=400&fit=crop', desc: 'Sharp high fade blending down to the skin.' },
      { name: 'Low Taper Fade', url: 'https://images.unsplash.com/photo-1585747860715-2ba37e788b70?w=400&h=400&fit=crop', desc: 'Subtle taper around the ears and neckline.' },
      { name: 'Mid Drop Fade', url: 'https://images.unsplash.com/photo-1622286342621-4bd786c2447c?w=400&h=400&fit=crop', desc: 'Curved fade dropping behind the ear.' },
      { name: 'Modern Mullet', url: 'https://images.unsplash.com/photo-1534297635766-a262cdcb8ce4?w=400&h=400&fit=crop', desc: 'Textured crown with tapered sides and longer back.' },
      { name: 'Quiff', url: 'https://images.unsplash.com/photo-1519345182560-3f2917c472ef?w=400&h=400&fit=crop', desc: 'Lifted front volume with neat sides.' },
      { name: 'Side Part', url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=400&h=400&fit=crop', desc: 'Crisp hard or natural part for a sharp look.' },
      { name: 'Slick Back', url: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=400&h=400&fit=crop', desc: 'Smoothly combed back with medium-to-high shine.' },
      { name: 'Textured Fringe', url: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=400&h=400&fit=crop', desc: 'Choppy layers falling forward over the forehead.' }
    ];
    const insertStyle = db.prepare('INSERT INTO styles (name, image_url, description) VALUES (?, ?, ?)');
    for (const s of defaultStyles) {
      insertStyle.run(s.name, s.url, s.desc);
    }
  }
}

seed();

module.exports = { db, hashPassword, verifyPassword };
