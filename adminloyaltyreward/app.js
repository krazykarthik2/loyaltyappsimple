const API_BASE = window.location.origin.startsWith('http') ? window.location.origin : 'http://localhost:3000';

let adminToken = localStorage.getItem('admin_token') || '';
let capturedPhotoData = '';
let camStream = null;

// Theme customization
const savedAccent = localStorage.getItem('admin_accent');
if (savedAccent) document.documentElement.style.setProperty('--accent', savedAccent);
document.querySelectorAll('.swatch').forEach(btn => {
  btn.addEventListener('click', () => {
    const color = btn.dataset.color;
    document.documentElement.style.setProperty('--accent', color);
    localStorage.setItem('admin_accent', color);
  });
});

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (adminToken) headers['Authorization'] = `Bearer ${adminToken}`;
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// Tab switching
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${tab}`).classList.add('active');

    if (adminToken) {
      if (tab === 'review') loadReviews();
      if (tab === 'styles') loadStyles();
    }
  });
});

// Admin Auth
document.getElementById('admin-auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('admin-auth-error');
  errEl.textContent = '';
  const email = document.getElementById('admin-email').value;
  const password = document.getElementById('admin-password').value;

  try {
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    if (data.user.role !== 'admin') throw new Error('This account is not an admin');
    adminToken = data.token;
    localStorage.setItem('admin_token', adminToken);
    showAdminProfile(data.user.email);
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById('admin-logout-btn').addEventListener('click', () => {
  adminToken = '';
  localStorage.removeItem('admin_token');
  document.getElementById('admin-auth-view').classList.remove('hidden');
  document.getElementById('admin-profile-view').classList.add('hidden');
});

function showAdminProfile(email) {
  document.getElementById('admin-auth-view').classList.add('hidden');
  document.getElementById('admin-profile-view').classList.remove('hidden');
  document.getElementById('admin-prof-email').textContent = email;
}

async function initAdmin() {
  if (!adminToken) return;
  try {
    const me = await api('/api/auth/me');
    if (me.role !== 'admin') throw new Error('Not admin');
    showAdminProfile(me.email);
  } catch {
    adminToken = '';
    localStorage.removeItem('admin_token');
  }
}

// Reviews
async function loadReviews() {
  if (!adminToken) return;
  const data = await api('/api/admin/reviews');
  document.getElementById('rev-maps-count').textContent = data.maps_redirects_count;

  const list = document.getElementById('rev-feedback-list');
  if (data.feedbacks.length === 0) {
    list.innerHTML = '<p class="muted">No private feedbacks yet.</p>';
  } else {
    list.innerHTML = data.feedbacks.map(f => `
      <div class="list-item" style="flex-direction:column; align-items:flex-start;">
        <div class="row-between" style="width:100%;">
          <strong>${f.user_email}</strong>
          <span>${'★'.repeat(f.rating)}${'☆'.repeat(5 - f.rating)}</span>
        </div>
        <p>${f.feedback}</p>
        <span class="muted" style="font-size:0.75rem;">${new Date(f.created_at + 'Z').toLocaleString()}</span>
      </div>
    `).join('');
  }
}

// Styles: view and favorite only
async function loadStyles() {
  const grid = document.getElementById('admin-styles-grid');
  if (!adminToken) {
    grid.innerHTML = '<p class="muted">Please sign in on the Account tab to view styles.</p>';
    return;
  }
  const styles = await api('/api/styles');
  grid.innerHTML = styles.map(s => `
    <div class="style-card">
      <img src="${s.image_url}" alt="${s.name}" loading="lazy" />
      <div class="style-info">
        <span class="style-name">${s.name}</span>
        <button class="fav-btn ${s.is_favorite ? 'active' : ''}" data-id="${s.id}" title="Favorite">★</button>
      </div>
    </div>
  `).join('');

  grid.querySelectorAll('.fav-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      await api(`/api/styles/${btn.dataset.id}/favorite`, { method: 'POST' });
      loadStyles();
    });
  });
}

// Cuts: 4-step wizard
let activeQrLookup = null;

function showCutStep(step) {
  [1, 2, 3, 4].forEach(n => {
    document.getElementById(`cut-step-${n}`).classList.toggle('hidden', n !== step);
  });
}

const videoEl = document.getElementById('cam-video');
const canvasEl = document.getElementById('cam-canvas');
const previewEl = document.getElementById('photo-preview');
const placeholderEl = document.getElementById('cam-placeholder');

document.getElementById('scan-qr-cam-btn').addEventListener('click', async () => {
  if (!camStream) {
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      videoEl.srcObject = camStream;
    } catch (err) {
      return alert('Camera unavailable for QR scan. Please enter the QR token.');
    }
  }
  const scanInterval = setInterval(() => {
    if (!videoEl.videoWidth) return;
    canvasEl.width = videoEl.videoWidth;
    canvasEl.height = videoEl.videoHeight;
    const ctx = canvasEl.getContext('2d');
    ctx.drawImage(videoEl, 0, 0);
    const imgData = ctx.getImageData(0, 0, canvasEl.width, canvasEl.height);
    if (window.jsQR) {
      const code = jsQR(imgData.data, imgData.width, imgData.height);
      if (code && code.data) {
        document.getElementById('qr-token-input').value = code.data;
        clearInterval(scanInterval);
      }
    }
  }, 400);
});

document.getElementById('lookup-qr-btn').addEventListener('click', async () => {
  const errEl = document.getElementById('qr-lookup-error');
  errEl.textContent = '';
  if (!adminToken) {
    errEl.textContent = 'Please sign in as admin on the Account tab first.';
    return;
  }
  const token = document.getElementById('qr-token-input').value.trim();
  try {
    activeQrLookup = await api('/api/admin/cuts/lookup', {
      method: 'POST',
      body: JSON.stringify({ token })
    });
    document.getElementById('photo-customer-email').textContent = `Customer: ${activeQrLookup.user_email}`;
    showCutStep(2);
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById('back-to-qr-btn').addEventListener('click', () => {
  showCutStep(1);
});

document.getElementById('start-cam-btn').addEventListener('click', async () => {
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    videoEl.srcObject = camStream;
    videoEl.classList.remove('hidden');
    previewEl.classList.add('hidden');
    placeholderEl.classList.add('hidden');
  } catch (err) {
    alert('Camera unavailable: ' + err.message);
  }
});

function goToCompareStep() {
  document.getElementById('compare-current').src = capturedPhotoData;
  const prevImg = document.getElementById('compare-previous');
  const noPrev = document.getElementById('no-prev-photo');
  if (activeQrLookup && activeQrLookup.previous_photo) {
    prevImg.src = activeQrLookup.previous_photo;
    prevImg.classList.remove('hidden');
    noPrev.classList.add('hidden');
  } else {
    prevImg.classList.add('hidden');
    noPrev.classList.remove('hidden');
  }
  showCutStep(3);
}

document.getElementById('capture-photo-btn').addEventListener('click', () => {
  if (!camStream) return alert('Start camera first.');
  canvasEl.width = videoEl.videoWidth || 320;
  canvasEl.height = videoEl.videoHeight || 240;
  canvasEl.getContext('2d').drawImage(videoEl, 0, 0);
  capturedPhotoData = canvasEl.toDataURL('image/jpeg', 0.7);
  goToCompareStep();
});

document.getElementById('go-back-btn').addEventListener('click', () => {
  capturedPhotoData = '';
  showCutStep(2);
});

document.getElementById('authorize-cut-btn').addEventListener('click', async () => {
  const errEl = document.getElementById('cut-error-msg');
  errEl.textContent = '';
  try {
    const res = await api('/api/admin/cuts/register', {
      method: 'POST',
      body: JSON.stringify({ token: activeQrLookup.token, photo_data: capturedPhotoData })
    });
    document.getElementById('cut-success-type').textContent = res.is_free ? 'Free Cut 🎉' : 'Normal Cut ✂️';
    document.getElementById('cut-success-detail').textContent = res.message;
    document.getElementById('qr-token-input').value = '';
    capturedPhotoData = '';
    activeQrLookup = null;
    showCutStep(4);
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById('new-cut-btn').addEventListener('click', () => {
  showCutStep(1);
});

initAdmin();
