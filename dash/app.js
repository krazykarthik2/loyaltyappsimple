const API_BASE = window.location.origin.startsWith('http') ? window.location.origin : 'http://localhost:3000';

let dashToken = localStorage.getItem('dash_token') || '';

const savedTheme = localStorage.getItem('dash_theme') || 'system';
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('dash_theme', theme);
  document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.theme === theme);
  });
}
applyTheme(savedTheme);
document.querySelectorAll('.theme-btn').forEach(btn => {
  btn.addEventListener('click', () => applyTheme(btn.dataset.theme));
});

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (dashToken) headers['Authorization'] = `Bearer ${dashToken}`;
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// Auto-compress image locally and turn into standard PNG format
function compressToPng(file, maxSize = 512) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      let { width, height } = img;
      if (width > maxSize || height > maxSize) {
        if (width > height) {
          height = Math.round((height * maxSize) / width);
          width = maxSize;
        } else {
          width = Math.round((width * maxSize) / height);
          height = maxSize;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load image'));
    };
    img.src = url;
  });
}

// Tab switching
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${tab}`).classList.add('active');

    if (dashToken) {
      if (tab === 'dashboard') loadDashboard();
      if (tab === 'customers') loadCustomers();
      if (tab === 'styles') loadStyles();
      if (tab === 'settings') loadSettings();
    }
  });
});

// Auth
document.getElementById('dash-auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('dash-auth-error');
  errEl.textContent = '';
  const email = document.getElementById('dash-email').value;
  const password = document.getElementById('dash-password').value;
  try {
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    if (data.user.role !== 'admin') throw new Error('This account is not an admin');
    dashToken = data.token;
    localStorage.setItem('dash_token', dashToken);
    showProfile(data.user.email);
    loadDashboard();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById('dash-logout-btn').addEventListener('click', () => {
  dashToken = '';
  localStorage.removeItem('dash_token');
  document.getElementById('dash-auth-view').classList.remove('hidden');
  document.getElementById('dash-profile-view').classList.add('hidden');
});

function showProfile(email) {
  document.getElementById('dash-auth-view').classList.add('hidden');
  document.getElementById('dash-profile-view').classList.remove('hidden');
  document.getElementById('dash-prof-email').textContent = email;
}

async function initDash() {
  if (!dashToken) return;
  try {
    const me = await api('/api/auth/me');
    if (me.role !== 'admin') throw new Error('Not admin');
    showProfile(me.email);
    loadDashboard();
  } catch {
    dashToken = '';
    localStorage.removeItem('dash_token');
  }
}

// Dashboard
async function loadDashboard() {
  if (!dashToken) return;
  const data = await api('/api/admin/dashboard');
  document.getElementById('dash-maps').textContent = data.maps_redirects_count;
  document.getElementById('dash-feedbacks').textContent = data.private_feedbacks_count;
  document.getElementById('dash-cuts').textContent = data.total_cuts_given;
  document.getElementById('dash-free').textContent = data.free_cuts_given;
  document.getElementById('dash-rule').textContent = `Every ${data.n + 1}th cut is free`;

  const list = document.getElementById('dash-recent-cuts');
  if (data.recent_cuts.length === 0) {
    list.innerHTML = '<p class="muted">No cuts registered yet.</p>';
  } else {
    list.innerHTML = data.recent_cuts.map(c => `
      <div class="list-item">
        <div>
          <strong>${c.user_name || c.user_email}</strong>
          <div class="muted" style="font-size:0.78rem;">${c.user_email} • ${new Date(c.created_at + 'Z').toLocaleString()}</div>
        </div>
        <span style="display:flex; align-items:center; gap:0.35rem;">
          <span class="material-symbols-outlined" style="font-size:18px;">${c.is_free ? 'redeem' : 'content_cut'}</span>
          ${c.is_free ? 'Free Cut' : 'Paid Cut'}
        </span>
      </div>
    `).join('');
  }
}

// Customers
async function loadCustomers(q = '') {
  if (!dashToken) return;
  const customers = await api(`/api/admin/customers?q=${encodeURIComponent(q)}`);
  const list = document.getElementById('customers-list');
  if (customers.length === 0) {
    list.innerHTML = '<div class="card"><p class="muted">No customers found.</p></div>';
    return;
  }
  list.innerHTML = customers.map(c => `
    <div class="card">
      <div class="row-between">
        <div>
          <strong>${c.name || c.email}</strong>
          <div class="muted" style="font-size:0.8rem;">${c.email} • Code: ${c.referral_code}</div>
        </div>
        <div style="text-align:right; font-size:0.85rem;">
          <strong>${c.stars} stars</strong>
          <div class="muted">${c.total_cuts} cuts • ${c.free_cuts_claimed} free • ${c.referrals_count} refs</div>
        </div>
      </div>
      ${c.cuts.length ? `
        <div style="display:flex; gap:0.5rem; overflow-x:auto; margin-top:0.75rem;">
          ${c.cuts.map(cut => `
            <div style="min-width:90px; font-size:0.75rem; text-align:center;">
              ${cut.photo_data ? `<img src="${cut.photo_data}" style="width:72px; height:72px; object-fit:cover; border-radius:8px; border:1px solid var(--border);" />` : `<div style="width:72px; height:72px; border-radius:8px; border:1px dashed var(--border); display:flex; align-items:center; justify-content:center; margin:0 auto;" class="muted">No photo</div>`}
              <div style="margin-top:0.25rem;">${cut.is_free ? 'Free' : 'Paid'}</div>
              <div class="muted">${new Date(cut.created_at + 'Z').toLocaleDateString()}</div>
            </div>
          `).join('')}
        </div>
      ` : '<p class="muted" style="margin-top:0.5rem; font-size:0.8rem;">No cuts yet.</p>'}
    </div>
  `).join('');
}

document.getElementById('customer-search').addEventListener('input', (e) => {
  loadCustomers(e.target.value);
});

// Styles: Add, Edit, Delete with local PNG compression
async function loadStyles() {
  if (!dashToken) return;
  const styles = await api('/api/styles');
  const grid = document.getElementById('dash-styles-grid');
  grid.innerHTML = styles.map(s => `
    <div class="style-card">
      <img src="${s.image_url}" alt="${s.name}" loading="lazy" />
      <div class="style-info">
        <span class="style-name">${s.name}</span>
        <div style="display:flex; gap:0.3rem;">
          <button class="btn-ghost edit-style-btn" data-id="${s.id}" data-name="${s.name}" style="padding:0.2rem 0.5rem; font-size:0.75rem;">Edit</button>
          <button class="btn-ghost del-style-btn" data-id="${s.id}" style="padding:0.2rem 0.5rem; font-size:0.75rem;">Delete</button>
        </div>
      </div>
    </div>
  `).join('');

  grid.querySelectorAll('.edit-style-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.getElementById('edit-style-id').value = btn.dataset.id;
      document.getElementById('style-name').value = btn.dataset.name;
      document.getElementById('style-form-title').textContent = 'Edit Style';
      document.getElementById('style-submit-btn').textContent = 'Save Changes';
      document.getElementById('style-cancel-btn').classList.remove('hidden');
    });
  });

  grid.querySelectorAll('.del-style-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      await api(`/api/styles/${btn.dataset.id}`, { method: 'DELETE' });
      loadStyles();
    });
  });
}

function resetStyleForm() {
  document.getElementById('edit-style-id').value = '';
  document.getElementById('style-name').value = '';
  document.getElementById('style-file').value = '';
  document.getElementById('style-form-title').textContent = 'Add New Style';
  document.getElementById('style-submit-btn').textContent = 'Add Style';
  document.getElementById('style-cancel-btn').classList.add('hidden');
}

document.getElementById('style-cancel-btn').addEventListener('click', resetStyleForm);

document.getElementById('style-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!dashToken) return alert('Sign in as admin first.');
  const id = document.getElementById('edit-style-id').value;
  const name = document.getElementById('style-name').value;
  const file = document.getElementById('style-file').files[0];

  let image_data = null;
  if (file) {
    image_data = await compressToPng(file);
  } else if (!id) {
    return alert('Please choose an image file.');
  }

  if (id) {
    await api(`/api/styles/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ name, image_data })
    });
  } else {
    await api('/api/styles', {
      method: 'POST',
      body: JSON.stringify({ name, image_data })
    });
  }
  resetStyleForm();
  loadStyles();
});

// Settings
async function loadSettings() {
  if (!dashToken) return;
  const s = await api('/api/dash/settings');
  document.getElementById('setting-n').value = s.n;
  document.getElementById('setting-x').value = s.x;
  document.getElementById('setting-maps-url').value = s.maps_url || '';
}

document.getElementById('settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const n = Number(document.getElementById('setting-n').value);
  const x = Number(document.getElementById('setting-x').value);
  const maps_url = document.getElementById('setting-maps-url').value;
  await api('/api/dash/settings', {
    method: 'PUT',
    body: JSON.stringify({ n, x, maps_url })
  });
  document.getElementById('settings-msg').textContent = 'Settings saved.';
  setTimeout(() => (document.getElementById('settings-msg').textContent = ''), 2000);
});

initDash();
