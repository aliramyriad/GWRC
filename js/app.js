// ── State ──────────────────────────────────────────────────────────────────
let reports = JSON.parse(localStorage.getItem('gwrc_reports') || '[]');
let currentLat = null;
let currentLng = null;
let selectedCat = null;
let photoDataUrl = null;
let currentFilter = 'all';
let activeReportIdx = null;
let leafletMap = null;
let userLocMap = null;
let userLocMarker = null;

// ── Persistence ────────────────────────────────────────────────────────────
function saveReports() {
  localStorage.setItem('gwrc_reports', JSON.stringify(reports));
}

// ── Page navigation ────────────────────────────────────────────────────────
function showAdmin() {
  document.getElementById('userPage').classList.remove('active');
  document.getElementById('adminPage').classList.add('active');
}

function showUser() {
  document.getElementById('adminPage').classList.remove('active');
  document.getElementById('userPage').classList.add('active');
}

// ── Photo handling ─────────────────────────────────────────────────────────
function applyLocationFromExif(file) {
  if (typeof exifr === 'undefined' || !exifr.parse) return;

  exifr
    .parse(file, { gps: true })
    .then(exif => {
      if (!exif) return;
      const lat = exif.latitude;
      const lng = exif.longitude;
      if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        return;
      }
      currentLat = lat;
      currentLng = lng;
      showLocStatus('success', 'Location from photo (camera GPS): ' + lat.toFixed(4) + ', ' + lng.toFixed(4));
      try {
        if (typeof L !== 'undefined') {
          showUserLocationMap(lat, lng);
        }
      } catch (e) {
        console.error(e);
      }
    })
    .catch(() => {});
}

function handlePhoto(input) {
  const file = input.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = e => {
    photoDataUrl = e.target.result;
    const preview = document.getElementById('photoPreview');
    preview.src = photoDataUrl;
    preview.style.display = 'block';
    document.querySelector('.photo-upload .photo-upload-icon').style.display = 'none';
    document.querySelector('.photo-upload .photo-upload-text').style.display = 'none';
  };
  reader.readAsDataURL(file);

  applyLocationFromExif(file);
}

// ── Location ───────────────────────────────────────────────────────────────
function requestLocation() {
  document.getElementById('locationModal').classList.add('show');
}

function allowLocation() {
  document.getElementById('locationModal').classList.remove('show');

  if (!navigator.geolocation) {
    showLocStatus('skipped', 'Geolocation not supported on this device.');
    return;
  }

  // Browsers only expose geolocation on secure contexts (https, localhost, etc.) — not file:// or many http:// LAN URLs
  if (location.protocol === 'file:') {
    showLocStatus('skipped', 'Location does not work when you open this page as a file. Run a local server and open http://localhost (for example: python3 -m http.server).');
    return;
  }

  if (typeof window.isSecureContext === 'boolean' && !window.isSecureContext) {
    showLocStatus('skipped', 'This browser only allows location on https or http://localhost. Open the app at http://127.0.0.1 or localhost, not a raw IP like 192.168.x.x, unless you use https.');
    return;
  }

  showLocStatus('loading', 'Getting your location…');

  navigator.geolocation.getCurrentPosition(
    pos => {
      currentLat = pos.coords.latitude;
      currentLng = pos.coords.longitude;
      showLocStatus('success', 'Location captured: ' + currentLat.toFixed(4) + ', ' + currentLng.toFixed(4));
      try {
        if (typeof L !== 'undefined') {
          showUserLocationMap(currentLat, currentLng);
        }
      } catch (e) {
        console.error(e);
      }
    },
    err => {
      let msg = 'Could not get location. You can describe it in the notes.';
      if (err.code === 1) {
        msg = 'Location permission denied. Allow location for this site in your browser address bar or settings, then tap Share again.';
      } else if (err.code === 2) {
        msg = 'Location could not be determined. Check that location services are on, then try again.';
      } else if (err.code === 3) {
        msg = 'Location timed out. Try again (outdoors helps if GPS is weak).';
      }
      showLocStatus('skipped', msg);
    },
    {
      enableHighAccuracy: true,
      timeout: 25000,
      maximumAge: 60000
    }
  );
}

function skipLocation() {
  document.getElementById('locationModal').classList.remove('show');
  showLocStatus('skipped', 'Location skipped — please describe the location in the notes.');
}

function showLocStatus(type, msg) {
  const el = document.getElementById('locStatus');
  el.className = 'loc-status ' + type;
  el.textContent = msg;
}

function hideUserLocationMap() {
  const wrap = document.getElementById('user-loc-map-wrap');
  if (wrap) {
    wrap.classList.remove('show');
    wrap.setAttribute('aria-hidden', 'true');
  }
  if (userLocMarker && userLocMap) {
    userLocMap.removeLayer(userLocMarker);
    userLocMarker = null;
  }
  if (userLocMap) {
    userLocMap.remove();
    userLocMap = null;
  }
}

function showUserLocationMap(lat, lng) {
  const wrap = document.getElementById('user-loc-map-wrap');
  wrap.classList.add('show');
  wrap.setAttribute('aria-hidden', 'false');

  const pinIcon = L.divIcon({
    html: '<div style="background:#00573F;width:22px;height:22px;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3)"></div>',
    className: '',
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });

  if (!userLocMap) {
    userLocMap = L.map('user-loc-map', { zoomControl: true }).setView([lat, lng], 16);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap'
    }).addTo(userLocMap);
  } else {
    userLocMap.setView([lat, lng], 16);
  }

  if (userLocMarker) userLocMap.removeLayer(userLocMarker);
  userLocMarker = L.marker([lat, lng], { icon: pinIcon })
    .addTo(userLocMap)
    .bindPopup('Your report location');

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (userLocMap) userLocMap.invalidateSize();
    });
  });
}

// ── Category selection ─────────────────────────────────────────────────────
function selectCat(btn, cat) {
  document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('selected'));
  btn.classList.add('selected');
  selectedCat = cat;
}

// ── Report submission ──────────────────────────────────────────────────────
function submitReport() {
  if (!selectedCat) {
    alert('Please select a category.');
    return;
  }

  const ref = 'GW-' + Date.now().toString().slice(-6);
  const report = {
    id: ref,
    category: selectedCat,
    description: document.getElementById('descInput').value,
    photo: photoDataUrl,
    lat: currentLat,
    lng: currentLng,
    status: 'New',
    date: new Date().toLocaleDateString('en-NZ', {
      day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    })
  };

  reports.unshift(report);
  saveReports();

  document.getElementById('refNum').textContent = ref;
  document.getElementById('reportForm').style.display = 'none';
  document.getElementById('successScreen').classList.add('show');
}

function newReport() {
  currentLat = null;
  currentLng = null;
  selectedCat = null;
  photoDataUrl = null;
  hideUserLocationMap();

  document.getElementById('reportForm').style.display = 'block';
  document.getElementById('successScreen').classList.remove('show');
  document.getElementById('photoPreview').style.display = 'none';
  document.querySelector('.photo-upload .photo-upload-icon').style.display = 'flex';
  document.querySelector('.photo-upload .photo-upload-text').style.display = 'block';
  document.getElementById('photoInput').value = '';
  document.getElementById('descInput').value = '';
  document.getElementById('locStatus').className = 'loc-status';
  document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('selected'));
}

// ── Admin login ────────────────────────────────────────────────────────────
// TODO: Replace with a real backend authentication system before deploying
const ADMIN_USERNAME = 'admin';
const ADMIN_PASSWORD = 'admin123';

function doLogin() {
  const u = document.getElementById('loginUser').value;
  const p = document.getElementById('loginPass').value;

  if (u === ADMIN_USERNAME && p === ADMIN_PASSWORD) {
    document.getElementById('adminLogin').style.display = 'none';
    document.getElementById('adminDash').style.display = 'block';
    renderAdminDash();
  } else {
    document.getElementById('loginErr').style.display = 'block';
  }
}

// ── Admin dashboard ────────────────────────────────────────────────────────
function renderAdminDash() {
  updateStats();
  renderMap();
  renderReports();
}

function updateStats() {
  document.getElementById('statTotal').textContent = reports.length;
  document.getElementById('statOpen').textContent = reports.filter(r => r.status === 'New' || r.status === 'In Progress').length;
  document.getElementById('statResolved').textContent = reports.filter(r => r.status === 'Resolved').length;
}

// ── Map ────────────────────────────────────────────────────────────────────
function renderMap() {
  if (!leafletMap) {
    leafletMap = L.map('admin-map', { zoomControl: true }).setView([-41.2865, 174.7762], 10);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors'
    }).addTo(leafletMap);
  } else {
    leafletMap.eachLayer(layer => {
      if (layer instanceof L.Marker) leafletMap.removeLayer(layer);
    });
  }

  const located = reports.filter(r => r.lat && r.lng);
  located.forEach(r => {
    const num = reports.indexOf(r) + 1;
    const icon = L.divIcon({
      html: '<div style="background:#00573F;color:#fff;border-radius:50%;width:28px;height:28px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:500;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.3)">' + num + '</div>',
      className: '',
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    });
    L.marker([r.lat, r.lng], { icon })
      .addTo(leafletMap)
      .bindPopup('<b>' + r.category + '</b><br>' + r.date);
  });

  if (located.length > 0) {
    const bounds = L.latLngBounds(located.map(r => [r.lat, r.lng]));
    leafletMap.fitBounds(bounds, { padding: [40, 40] });
  }
}

// ── Reports list ───────────────────────────────────────────────────────────
function renderReports() {
  const list = document.getElementById('reportsList');
  const filtered = currentFilter === 'all'
    ? reports
    : reports.filter(r => r.status === currentFilter);

  if (filtered.length === 0) {
    list.innerHTML = '<div class="empty-state">No reports yet</div>';
    return;
  }

  list.innerHTML = filtered.map(r => {
    const idx = reports.indexOf(r);
    const badgeClass = r.status === 'New' ? 'badge-new'
      : r.status === 'In Progress' ? 'badge-progress'
      : 'badge-resolved';
    const thumb = r.photo
      ? '<img class="report-thumb" src="' + r.photo + '" alt="">'
      : '<div class="report-thumb-placeholder">🌿</div>';

    return (
      '<div class="report-row" onclick="openDetail(' + idx + ')">' +
        thumb +
        '<div class="report-info">' +
          '<div class="report-cat">' + r.category + '</div>' +
          '<div class="report-meta">' + r.id + ' · ' + r.date + (r.lat ? ' · 📍 Located' : '') + '</div>' +
        '</div>' +
        '<span class="report-badge ' + badgeClass + '">' + r.status + '</span>' +
      '</div>'
    );
  }).join('');
}

function filterReports(filter, btn) {
  currentFilter = filter;
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderReports();
}

// ── Report detail panel ────────────────────────────────────────────────────
function openDetail(idx) {
  activeReportIdx = idx;
  const r = reports[idx];

  document.getElementById('dp-cat').textContent = r.category;
  document.getElementById('dp-img-wrap').innerHTML = r.photo
    ? '<img src="' + r.photo + '" alt="Report photo">'
    : '';
  document.getElementById('dp-rows').innerHTML =
    '<div class="detail-row"><span>Reference</span><span>' + r.id + '</span></div>' +
    '<div class="detail-row"><span>Date</span><span>' + r.date + '</span></div>' +
    '<div class="detail-row"><span>Location</span><span>' + (r.lat ? r.lat.toFixed(4) + ', ' + r.lng.toFixed(4) : 'Not provided') + '</span></div>' +
    '<div class="detail-row"><span>Notes</span><span>' + (r.description || '—') + '</span></div>';

  document.getElementById('dp-status').value = r.status;
  document.getElementById('detailOverlay').classList.add('show');
}

function closeDetail() {
  document.getElementById('detailOverlay').classList.remove('show');
}

function updateStatus() {
  if (activeReportIdx === null) return;
  reports[activeReportIdx].status = document.getElementById('dp-status').value;
  saveReports();
  updateStats();
  renderReports();
}
