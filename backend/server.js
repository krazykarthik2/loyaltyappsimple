const express = require('express');
const cors = require('cors');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Bonjour } = require('bonjour-service');
const { db, hashPassword, verifyPassword } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const TOKEN_SECRET = process.env.TOKEN_SECRET || 'barber-loyalty-local-secret-key';
const UPLOADS_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});

// Serve uploaded PNGs and Dash app at root
app.use('/uploads', express.static(UPLOADS_DIR));
app.use('/', express.static(path.join(__dirname, '..', 'dash')));

function savePngFromDataUrl(dataUrl) {
  const match = /^data:image\/png;base64,(.+)$/.exec(dataUrl || '');
  if (!match) return null;
  const filename = `style-${crypto.randomBytes(6).toString('hex')}.png`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), Buffer.from(match[1], 'base64'));
  return `/uploads/${filename}`;
}

function getSetting(key, fallback) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? Number(row.value) : fallback;
}

function signToken(payload) {
  const withExp = { ...payload, exp: Date.now() + 24 * 60 * 60 * 1000 };
  const data = Buffer.from(JSON.stringify(withExp)).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function authMiddleware(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const payload = verifyToken(token);
  if (!payload) return res.status(401).json({ error: 'Unauthorized' });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.id);
  if (!user) return res.status(401).json({ error: 'User not found' });
  req.user = user;
  next();
}

function adminMiddleware(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

function getUserCutStats(userId) {
  const n = getSetting('n', 4);
  const x = getSetting('x', 28);
  const lastCut = db.prepare('SELECT created_at FROM cuts WHERE user_id = ? ORDER BY created_at DESC LIMIT 1').get(userId);
  let daysSinceLastCut = null;
  let shouldNotifyCut = false;
  if (lastCut) {
    const diffMs = Date.now() - new Date(lastCut.created_at + 'Z').getTime();
    daysSinceLastCut = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
    shouldNotifyCut = daysSinceLastCut >= x;
  } else {
    shouldNotifyCut = true;
  }
  return { n, x, daysSinceLastCut, shouldNotifyCut };
}

// --- AUTH ROUTES ---
app.post('/api/auth/register', (req, res) => {
  const { name, email, password, referral_code } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }
  const cleanEmail = email.trim().toLowerCase();
  const displayName = (name && name.trim()) ? name.trim() : cleanEmail.split('@')[0];
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.trim().toLowerCase());
  if (existing) {
    return res.status(409).json({ error: 'Email already registered' });
  }

  let referredById = null;
  if (referral_code && referral_code.trim()) {
    const referrer = db.prepare('SELECT * FROM users WHERE referral_code = ?').get(referral_code.trim().toUpperCase());
    if (!referrer) {
      return res.status(400).json({ error: 'Invalid referral code' });
    }
    referredById = referrer.id;
  }

  const newCode = 'BRB' + crypto.randomBytes(3).toString('hex').toUpperCase();
  const result = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, referral_code, referred_by)
    VALUES (?, ?, ?, 'user', ?, ?)
  `).run(displayName, cleanEmail, hashPassword(password), newCode, referredById);

  if (referredById) {
    const referrer = db.prepare('SELECT referrals_count, stars FROM users WHERE id = ?').get(referredById);
    const newRefCount = referrer.referrals_count + 1;
    // 2 referrals = 1 star
    const earnedStar = newRefCount % 2 === 0 ? 1 : 0;
    db.prepare('UPDATE users SET referrals_count = ?, stars = stars + ? WHERE id = ?')
      .run(newRefCount, earnedStar, referredById);
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
  const token = signToken({ id: user.id, role: user.role });
  const stats = getUserCutStats(user.id);
  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      referral_code: user.referral_code,
      referrals_count: user.referrals_count,
      stars: user.stars,
      total_cuts: user.total_cuts,
      free_cuts_claimed: user.free_cuts_claimed,
      ...stats
    }
  });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.trim().toLowerCase());
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  const token = signToken({ id: user.id, role: user.role });
  const stats = getUserCutStats(user.id);
  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      referral_code: user.referral_code,
      referrals_count: user.referrals_count,
      stars: user.stars,
      total_cuts: user.total_cuts,
      free_cuts_claimed: user.free_cuts_claimed,
      ...stats
    }
  });
});

app.get('/api/auth/me', authMiddleware, (req, res) => {
  const u = req.user;
  const stats = getUserCutStats(u.id);
  res.json({
    id: u.id,
    email: u.email,
    role: u.role,
    referral_code: u.referral_code,
    referrals_count: u.referrals_count,
    stars: u.stars,
    total_cuts: u.total_cuts,
    free_cuts_claimed: u.free_cuts_claimed,
    free_cut_available: u.stars >= stats.n,
    ...stats
  });
});

// --- STYLES ROUTES ---
app.get('/api/styles', authMiddleware, (req, res) => {
  const styles = db.prepare(`
    SELECT s.*,
      CASE WHEN uf.user_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite
    FROM styles s
    LEFT JOIN user_favorites uf ON uf.style_id = s.id AND uf.user_id = ?
    ORDER BY is_favorite DESC, LOWER(s.name) ASC
  `).all(req.user.id);
  res.json(styles);
});

app.post('/api/styles/:id/favorite', authMiddleware, (req, res) => {
  const styleId = Number(req.params.id);
  const exists = db.prepare('SELECT 1 FROM user_favorites WHERE user_id = ? AND style_id = ?').get(req.user.id, styleId);
  if (exists) {
    db.prepare('DELETE FROM user_favorites WHERE user_id = ? AND style_id = ?').run(req.user.id, styleId);
    return res.json({ is_favorite: false });
  } else {
    db.prepare('INSERT INTO user_favorites (user_id, style_id) VALUES (?, ?)').run(req.user.id, styleId);
    return res.json({ is_favorite: true });
  }
});

app.post('/api/styles', authMiddleware, adminMiddleware, (req, res) => {
  const { name, image_data, image_url, description } = req.body || {};
  if (!name || (!image_data && !image_url)) {
    return res.status(400).json({ error: 'Name and image are required' });
  }
  const storedPath = image_data ? savePngFromDataUrl(image_data) : image_url.trim();
  if (!storedPath) {
    return res.status(400).json({ error: 'Invalid PNG image data' });
  }
  const result = db.prepare('INSERT INTO styles (name, image_url, description) VALUES (?, ?, ?)')
    .run(name.trim(), storedPath, (description || '').trim());
  const style = db.prepare('SELECT * FROM styles WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json(style);
});

app.put('/api/styles/:id', authMiddleware, adminMiddleware, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM styles WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Style not found' });
  const { name, image_data } = req.body || {};
  const nextName = name && name.trim() ? name.trim() : existing.name;
  let nextUrl = existing.image_url;
  if (image_data) {
    const storedPath = savePngFromDataUrl(image_data);
    if (!storedPath) return res.status(400).json({ error: 'Invalid PNG image data' });
    nextUrl = storedPath;
  }
  db.prepare('UPDATE styles SET name = ?, image_url = ? WHERE id = ?').run(nextName, nextUrl, id);
  res.json(db.prepare('SELECT * FROM styles WHERE id = ?').get(id));
});

app.delete('/api/styles/:id', authMiddleware, adminMiddleware, (req, res) => {
  db.prepare('DELETE FROM styles WHERE id = ?').run(Number(req.params.id));
  res.json({ deleted: true });
});

// --- REVIEWS ROUTES ---
app.post('/api/reviews', authMiddleware, (req, res) => {
  const { rating, feedback } = req.body || {};
  const numRating = Number(rating);
  if (!numRating || numRating < 1 || numRating > 5) {
    return res.status(400).json({ error: 'Rating must be between 1 and 5' });
  }
  const redirected = numRating >= 4 ? 1 : 0;
  if (!redirected && (!feedback || !feedback.trim())) {
    return res.status(400).json({ error: 'Please provide feedback for ratings below 4 stars' });
  }
  db.prepare('INSERT INTO reviews (user_id, rating, redirected_to_maps, feedback) VALUES (?, ?, ?, ?)')
    .run(req.user.id, numRating, redirected, redirected ? '' : feedback.trim());

  const mapsRow = db.prepare('SELECT value FROM settings WHERE key = ?').get('maps_url');
  const mapsUrl = mapsRow ? mapsRow.value : 'https://www.google.com/maps/search/?api=1&query=Barber+Shop';
  res.json({
    redirected_to_maps: Boolean(redirected),
    maps_url: redirected ? mapsUrl : null
  });
});

// --- CUTS & QR ROUTES ---
app.get('/api/cuts', authMiddleware, (req, res) => {
  const cuts = db.prepare('SELECT id, is_free, created_at FROM cuts WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);
  const stats = getUserCutStats(req.user.id);
  res.json({
    cuts,
    stars: req.user.stars,
    free_cut_available: req.user.stars >= stats.n,
    ...stats
  });
});

app.post('/api/cuts/qr', authMiddleware, (req, res) => {
  const token = 'CUT-' + crypto.randomBytes(8).toString('hex').toUpperCase();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString(); // 10 min
  db.prepare('INSERT INTO qr_tokens (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, req.user.id, expiresAt);
  const n = getSetting('n', 4);
  res.json({
    token,
    expires_at: expiresAt,
    free_cut_available: req.user.stars >= n,
    stars: req.user.stars,
    n
  });
});

// --- ADMIN ROUTES ---
app.get('/api/admin/dashboard', authMiddleware, adminMiddleware, (req, res) => {
  const mapsRedirects = db.prepare('SELECT COUNT(*) as c FROM reviews WHERE redirected_to_maps = 1').get().c;
  const privateFeedbacksCount = db.prepare('SELECT COUNT(*) as c FROM reviews WHERE redirected_to_maps = 0').get().c;
  const totalCutsGiven = db.prepare('SELECT COUNT(*) as c FROM cuts').get().c;
  const freeCutsGiven = db.prepare('SELECT COUNT(*) as c FROM cuts WHERE is_free = 1').get().c;
  const totalUsers = db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'user'").get().c;
  const recentCuts = db.prepare(`
    SELECT c.id, c.is_free, c.created_at, u.name as user_name, u.email as user_email, (c.photo_data != '') as has_photo
    FROM cuts c
    JOIN users u ON u.id = c.user_id
    ORDER BY c.created_at DESC
    LIMIT 10
  `).all();

  res.json({
    maps_redirects_count: mapsRedirects,
    private_feedbacks_count: privateFeedbacksCount,
    total_cuts_given: totalCutsGiven,
    free_cuts_given: freeCutsGiven,
    total_users: totalUsers,
    n: getSetting('n', 4),
    x: getSetting('x', 28),
    recent_cuts: recentCuts
  });
});

app.get('/api/admin/customers', authMiddleware, adminMiddleware, (req, res) => {
  const q = (req.query.q || '').trim().toLowerCase();
  const customers = db.prepare(`
    SELECT id, name, email, referral_code, referrals_count, stars, total_cuts, free_cuts_claimed, created_at
    FROM users
    WHERE role = 'user' AND (LOWER(name) LIKE ? OR LOWER(email) LIKE ?)
    ORDER BY created_at DESC
    LIMIT 50
  `).all(`%${q}%`, `%${q}%`);

  const cutsStmt = db.prepare('SELECT id, is_free, photo_data, created_at FROM cuts WHERE user_id = ? ORDER BY created_at DESC LIMIT 10');
  const withHistory = customers.map(c => ({
    ...c,
    cuts: cutsStmt.all(c.id)
  }));
  res.json(withHistory);
});

app.get('/api/admin/reviews', authMiddleware, adminMiddleware, (req, res) => {
  const mapsRedirects = db.prepare('SELECT COUNT(*) as c FROM reviews WHERE redirected_to_maps = 1').get().c;
  const feedbacks = db.prepare(`
    SELECT r.id, r.rating, r.feedback, r.created_at, u.email as user_email
    FROM reviews r
    JOIN users u ON u.id = r.user_id
    WHERE r.redirected_to_maps = 0
    ORDER BY r.created_at DESC
  `).all();
  res.json({ maps_redirects_count: mapsRedirects, feedbacks });
});

app.post('/api/admin/cuts/lookup', authMiddleware, adminMiddleware, (req, res) => {
  const { token } = req.body || {};
  if (!token || !token.trim()) {
    return res.status(400).json({ error: 'QR token is required' });
  }
  const qr = db.prepare('SELECT * FROM qr_tokens WHERE token = ?').get(token.trim());
  if (!qr) return res.status(404).json({ error: 'Invalid QR token' });
  if (qr.used) return res.status(400).json({ error: 'QR token has already been used' });
  if (new Date(qr.expires_at).getTime() < Date.now()) {
    return res.status(400).json({ error: 'QR token has expired' });
  }
  const customer = db.prepare('SELECT id, name, email, stars FROM users WHERE id = ?').get(qr.user_id);
  if (!customer) return res.status(404).json({ error: 'Customer not found' });

  const lastCut = db.prepare(`
    SELECT photo_data, created_at FROM cuts
    WHERE user_id = ? AND photo_data != ''
    ORDER BY created_at DESC LIMIT 1
  `).get(customer.id);

  res.json({
    token: qr.token,
    user_name: customer.name || customer.email,
    user_email: customer.email,
    previous_photo: lastCut ? lastCut.photo_data : ''
  });
});

app.get('/api/admin/cuts/last-photo', authMiddleware, adminMiddleware, (req, res) => {
  const row = db.prepare(`
    SELECT c.photo_data, c.created_at, u.email as user_email
    FROM cuts c
    JOIN users u ON u.id = c.user_id
    WHERE c.photo_data != ''
    ORDER BY c.created_at DESC
    LIMIT 1
  `).get();
  res.json(row || { photo_data: '', user_email: '' });
});

app.get('/api/dash/settings', authMiddleware, adminMiddleware, (req, res) => {
  const mapsRow = db.prepare('SELECT value FROM settings WHERE key = ?').get('maps_url');
  res.json({
    n: getSetting('n', 4),
    x: getSetting('x', 28),
    maps_url: mapsRow ? mapsRow.value : 'https://www.google.com/maps/search/?api=1&query=Barber+Shop'
  });
});

app.put('/api/dash/settings', authMiddleware, adminMiddleware, (req, res) => {
  const { n, x, maps_url } = req.body || {};
  if (n !== undefined && Number(n) >= 1) {
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('n', String(Math.floor(Number(n))));
  }
  if (x !== undefined && Number(x) >= 1) {
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('x', String(Math.floor(Number(x))));
  }
  if (maps_url !== undefined && maps_url.trim()) {
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('maps_url', maps_url.trim());
  }
  const mapsRow = db.prepare('SELECT value FROM settings WHERE key = ?').get('maps_url');
  res.json({
    n: getSetting('n', 4),
    x: getSetting('x', 28),
    maps_url: mapsRow ? mapsRow.value : 'https://www.google.com/maps/search/?api=1&query=Barber+Shop'
  });
});

app.post('/api/admin/cuts/register', authMiddleware, adminMiddleware, (req, res) => {
  const { token, photo_data } = req.body || {};
  if (!photo_data || !photo_data.startsWith('data:image/')) {
    return res.status(400).json({ error: 'Customer photo must be captured before scanning QR' });
  }
  if (!token || !token.trim()) {
    return res.status(400).json({ error: 'QR token is required' });
  }

  const qr = db.prepare('SELECT * FROM qr_tokens WHERE token = ?').get(token.trim());
  if (!qr) return res.status(404).json({ error: 'Invalid QR token' });
  if (qr.used) return res.status(400).json({ error: 'QR token has already been used' });
  if (new Date(qr.expires_at).getTime() < Date.now()) {
    return res.status(400).json({ error: 'QR token has expired' });
  }

  const customer = db.prepare('SELECT * FROM users WHERE id = ?').get(qr.user_id);
  if (!customer) return res.status(404).json({ error: 'Customer not found' });

  const n = getSetting('n', 4);
  const isFree = customer.stars >= n ? 1 : 0;

  db.prepare('UPDATE qr_tokens SET used = 1 WHERE token = ?').run(qr.token);
  db.prepare('INSERT INTO cuts (user_id, is_free, photo_data, registered_by_admin_id) VALUES (?, ?, ?, ?)')
    .run(customer.id, isFree, photo_data, req.user.id);

  if (isFree) {
    db.prepare('UPDATE users SET stars = stars - ?, free_cuts_claimed = free_cuts_claimed + 1, total_cuts = total_cuts + 1 WHERE id = ?')
      .run(n, customer.id);
  } else {
    db.prepare('UPDATE users SET stars = stars + 1, total_cuts = total_cuts + 1 WHERE id = ?')
      .run(customer.id);
  }

  const updated = db.prepare('SELECT name, email, stars, total_cuts, free_cuts_claimed FROM users WHERE id = ?').get(customer.id);
  const displayName = updated.name || updated.email;
  res.json({
    success: true,
    is_free: Boolean(isFree),
    customer: updated,
    message: isFree
      ? `Free cut applied for ${displayName}! (${n} stars redeemed)`
      : `Paid cut registered for ${displayName}. (+1 star)`
  });
});

app.listen(PORT, () => {
  console.log(`Loyalty Reward backend running at http://localhost:${PORT}`);
  console.log(`Dash App:  http://localhost:${PORT}/`);
  try {
    const bonjour = new Bonjour();
    bonjour.publish({ name: 'barberloyalty', type: 'http', port: Number(PORT), host: 'barberloyalty.local' });
    console.log(`mDNS active: http://barberloyalty.local:${PORT}/`);
  } catch (err) {
    console.log('mDNS publish skipped:', err.message);
  }
});
