const API_BASE = window.location.origin.startsWith('http') ? window.location.origin : 'http://localhost:3000';

let authToken = localStorage.getItem('user_token') || '';
let authMode = 'login';
let selectedRating = 0;

// Theme customization
const savedAccent = localStorage.getItem('user_accent');
if (savedAccent) document.documentElement.style.setProperty('--accent', savedAccent);
document.querySelectorAll('.swatch').forEach(btn => {
  btn.addEventListener('click', () => {
    const color = btn.dataset.color;
    document.documentElement.style.setProperty('--accent', color);
    localStorage.setItem('user_accent', color);
  });
});

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (authToken) headers['Authorization'] = `Bearer ${authToken}`;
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

    if (authToken) {
      if (tab === 'styles') loadStyles();
      if (tab === 'cut') loadCuts();
      if (tab === 'account') loadProfile();
    }
  });
});

// Auth mode toggle
document.getElementById('mode-login').addEventListener('click', () => {
  authMode = 'login';
  document.getElementById('mode-login').classList.add('active');
  document.getElementById('mode-register').classList.remove('active');
  document.getElementById('referral-field').classList.add('hidden');
  document.getElementById('auth-submit').textContent = 'Sign In';
});

document.getElementById('mode-register').addEventListener('click', () => {
  authMode = 'register';
  document.getElementById('mode-register').classList.add('active');
  document.getElementById('mode-login').classList.remove('active');
  document.getElementById('referral-field').classList.remove('hidden');
  document.getElementById('auth-submit').textContent = 'Create Account';
});

document.getElementById('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('auth-error');
  errEl.textContent = '';
  const email = document.getElementById('auth-email').value;
  const password = document.getElementById('auth-password').value;
  const referral_code = document.getElementById('auth-referral').value;

  try {
    const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
    const data = await api(endpoint, {
      method: 'POST',
      body: JSON.stringify({ email, password, referral_code })
    });
    authToken = data.token;
    localStorage.setItem('user_token', authToken);
    renderProfile(data.user);
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById('logout-btn').addEventListener('click', () => {
  authToken = '';
  localStorage.removeItem('user_token');
  document.getElementById('auth-view').classList.remove('hidden');
  document.getElementById('profile-view').classList.add('hidden');
});

document.getElementById('copy-ref-btn').addEventListener('click', () => {
  const code = document.getElementById('prof-ref-code').textContent;
  navigator.clipboard?.writeText(code);
  document.getElementById('copy-ref-btn').textContent = 'Copied!';
  setTimeout(() => (document.getElementById('copy-ref-btn').textContent = 'Copy'), 1500);
});

async function loadProfile() {
  if (!authToken) return;
  try {
    const user = await api('/api/auth/me');
    renderProfile(user);
  } catch {
    authToken = '';
    localStorage.removeItem('user_token');
  }
}

function renderProfile(user) {
  document.getElementById('auth-view').classList.add('hidden');
  document.getElementById('profile-view').classList.remove('hidden');
  document.getElementById('prof-email').textContent = user.email;
  document.getElementById('prof-stars').textContent = user.stars;
  document.getElementById('prof-star-rule').textContent = `${user.n || 4} stars = 1 free cut`;
  document.getElementById('prof-referrals').textContent = user.referrals_count;
  document.getElementById('prof-cuts').textContent = user.total_cuts;
  document.getElementById('prof-free-cuts').textContent = `${user.free_cuts_claimed} free claimed`;
  document.getElementById('prof-ref-code').textContent = user.referral_code;
}

// Styles
async function loadStyles() {
  const grid = document.getElementById('styles-grid');
  if (!authToken) {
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

// Google Review
document.querySelectorAll('#star-rating button').forEach(btn => {
  btn.addEventListener('click', async () => {
    selectedRating = Number(btn.dataset.star);
    document.querySelectorAll('#star-rating button').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.star) <= selectedRating);
    });

    const statusEl = document.getElementById('review-status');
    statusEl.textContent = '';

    if (!authToken) {
      statusEl.textContent = 'Please sign in on the Account tab first.';
      return;
    }

    if (selectedRating >= 4) {
      document.getElementById('feedback-box').classList.add('hidden');
      const res = await api('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({ rating: selectedRating })
      });
      document.getElementById('maps-box').classList.remove('hidden');
      document.getElementById('maps-link').href = res.maps_url;
      window.open(res.maps_url, '_blank');
    } else {
      document.getElementById('maps-box').classList.add('hidden');
      document.getElementById('feedback-box').classList.remove('hidden');
    }
  });
});

document.getElementById('submit-feedback-btn').addEventListener('click', async () => {
  const feedback = document.getElementById('feedback-text').value;
  const statusEl = document.getElementById('review-status');
  try {
    await api('/api/reviews', {
      method: 'POST',
      body: JSON.stringify({ rating: selectedRating, feedback })
    });
    document.getElementById('feedback-text').value = '';
    document.getElementById('feedback-box').classList.add('hidden');
    statusEl.textContent = 'Thank you! Your private feedback has been sent to the admin.';
  } catch (err) {
    statusEl.textContent = err.message;
  }
});

// Cuts & Timeline
function timeAgo(isoStr) {
  const diffMs = Date.now() - new Date(isoStr + 'Z').getTime();
  const days = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  if (days === 0) return 'Today';
  if (days === 1) return '1 day ago';
  return `${days} days ago`;
}

async function loadCuts() {
  if (!authToken) return;
  const data = await api('/api/cuts');

  const reminderEl = document.getElementById('cut-reminder');
  if (data.shouldNotifyCut) {
    reminderEl.classList.remove('hidden');
    document.getElementById('cut-reminder-text').textContent =
      data.daysSinceLastCut === null
        ? `Ready for your first cut! We remind you every ${data.x} days.`
        : `It's been ${data.daysSinceLastCut} days since your last cut (reminder every ${data.x} days). Time for a trim!`;
  } else {
    reminderEl.classList.add('hidden');
  }

  const pct = Math.min(100, Math.round((data.stars / data.n) * 100));
  document.getElementById('cut-progress-fill').style.width = `${pct}%`;
  document.getElementById('cut-progress-text').textContent =
    `${data.stars} / ${data.n} stars toward your free cut`;
  document.getElementById('free-cut-badge').classList.toggle('hidden', !data.free_cut_available);

  const timelineEl = document.getElementById('cut-timeline');
  if (data.cuts.length === 0) {
    timelineEl.innerHTML = '<p class="muted">No cuts recorded yet.</p>';
  } else {
    timelineEl.innerHTML = data.cuts.map(c => `
      <div class="timeline-item ${c.is_free ? 'free' : ''}">
        <strong>${timeAgo(c.created_at)}</strong>
        <span class="muted"> • ${c.is_free ? 'Free Cut 🎉' : 'Paid Cut'}</span>
        <div class="muted" style="font-size:0.75rem;">${new Date(c.created_at + 'Z').toLocaleDateString()}</div>
      </div>
    `).join('');
  }
}

document.getElementById('register-cut-btn').addEventListener('click', async () => {
  if (!authToken) return alert('Please sign in first.');
  const data = await api('/api/cuts/qr', { method: 'POST' });
  document.getElementById('qr-modal').classList.remove('hidden');
  document.getElementById('qr-token-text').textContent = data.token;
  const container = document.getElementById('qr-container');
  container.innerHTML = '';
  if (window.QRCode) {
    new QRCode(container, { text: data.token, width: 160, height: 160 });
  }
});

// Initial load
loadProfile();
loadCuts();
