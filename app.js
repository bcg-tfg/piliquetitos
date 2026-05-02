// Lógica principal de la aplicación

const AppState = {
  stops: [],
  optimized: false,
  origin: null,
  dateKey: new Date().toISOString().split('T')[0]
};

// ─── UI TOAST ──────────────────────────────────────────────────────────
function showToast(msg) {
  const c = document.getElementById('toast-container');
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  c.appendChild(t); 
  requestAnimationFrame(() => t.classList.add('toast-visible'));
  setTimeout(() => { t.classList.remove('toast-visible'); setTimeout(() => t.remove(), 300); }, 3000);
}

// ─── INIT ──────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(err => console.log('SW Error:', err));
  }
  initFirebase();
  initMap();
  initGPS(
    loc => {
      AppState.origin = loc;
      const el = document.getElementById('gps-status');
      el.textContent = 'GPS: Conectado 🟢';
      el.className = 'text-xs font-semibold mt-0.5 text-green-600';
    },
    err => {
      const el = document.getElementById('gps-status');
      el.textContent = 'GPS: Sin acceso 🔴';
      el.className = 'text-xs font-semibold mt-0.5 text-red-500';
      showToast('Necesitas activar el GPS para optimizar la ruta');
    }
  );

  setupTabs();
  setupAutocomplete();
  setupForm();
  setupOCR();
  setupOptimization();
});

// ─── TABS ──────────────────────────────────────────────────────────────
function setupTabs() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('tab-active'));
      btn.classList.add('tab-active');
      const target = btn.dataset.tab;
      document.getElementById('panel-configurar').style.display = target === 'configurar' ? 'block' : 'none';
      document.getElementById('panel-enruta').style.display = target === 'enruta' ? 'block' : 'none';
      document.getElementById('bottom-bar').style.display = target === 'configurar' ? 'block' : 'none';
      if(target === 'enruta') setTimeout(invalidateMapSize, 200);
    });
  });

  document.getElementById('btn-nueva-ruta').addEventListener('click', () => {
    if(confirm('¿Empezar una nueva ruta? Se borrará la actual de la pantalla.')) {
      AppState.stops = []; AppState.optimized = false; 
      AppState.dateKey = new Date().toISOString().split('T')[0] + '-' + Date.now();
      renderConfigList();
      document.getElementById('lista-paradas-ruta').innerHTML = '';
      document.getElementById('route-summary').classList.add('hidden');
      document.querySelector('[data-tab="configurar"]').click();
      saveState();
    }
  });
}

// ─── AUTOCOMPLETE (PHOTON) ─────────────────────────────────────────────
let debounceTimer;
let currentSelection = null;

function setupAutocomplete() {
  const input = document.getElementById('input-direccion');
  const resultsContainer = document.getElementById('autocomplete-results');

  input.addEventListener('input', () => {
    currentSelection = null; // reset if user types
    clearTimeout(debounceTimer);
    const val = input.value.trim();
    if(val.length < 3) { resultsContainer.classList.add('hidden'); return; }

    debounceTimer = setTimeout(async () => {
      const results = await geocodePhotonAutocomplete(val);
      if(results.length === 0) { resultsContainer.classList.add('hidden'); return; }

      resultsContainer.innerHTML = results.map(r => `
        <div class="autocomplete-item" data-lat="${r.lat}" data-lon="${r.lon}" data-name="${r.name}">
          <p class="font-semibold text-sm text-slate-800">${r.name}</p>
        </div>
      `).join('');
      
      resultsContainer.classList.remove('hidden');

      resultsContainer.querySelectorAll('.autocomplete-item').forEach(item => {
        item.addEventListener('click', () => {
          input.value = item.dataset.name;
          currentSelection = {
            name: item.dataset.name,
            lat: parseFloat(item.dataset.lat),
            lon: parseFloat(item.dataset.lon)
          };
          resultsContainer.classList.add('hidden');
        });
      });
    }, 500);
  });

  // Hide when clicking outside
  document.addEventListener('click', (e) => {
    if(!input.contains(e.target) && !resultsContainer.contains(e.target)) {
      resultsContainer.classList.add('hidden');
    }
  });
}

// ─── AÑADIR PARADA ─────────────────────────────────────────────────────
function setupForm() {
  document.getElementById('form-parada').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('input-direccion');
    const urgent = document.getElementById('toggle-urgente').checked;
    const btn = document.getElementById('btn-add-stop');
    
    let loc = currentSelection;
    const addr = input.value.trim();
    if(!addr) return;

    if (!loc) {
      btn.disabled = true; btn.textContent = '⏳ BUSCANDO...';
      loc = await geocodeNominatim(addr);
      btn.disabled = false; btn.textContent = '+ AÑADIR DIRECCIÓN';
    }

    if(!loc) return showToast('Dirección no encontrada. Sé más específico.');

    AppState.stops.push({ 
      id: Date.now().toString(), 
      address: loc.name, 
      urgent, 
      lat: loc.lat, 
      lon: loc.lon, 
      status: 'pendiente',
      incidenceNote: ''
    });
    
    AppState.optimized = false;
    input.value = ''; document.getElementById('toggle-urgente').checked = false;
    currentSelection = null;
    
    renderConfigList();
    saveState();
  });
}

// ─── GESTION LISTA CONFIGURAR ──────────────────────────────────────────
window.removeStop = (id) => {
  AppState.stops = AppState.stops.filter(s => s.id !== id);
  renderConfigList(); saveState();
};

function renderConfigList() {
  document.getElementById('stop-count').textContent = AppState.stops.length;
  document.getElementById('btn-optimizar').disabled = AppState.stops.length === 0;
  
  const html = AppState.stops.map((s, i) => `
    <div class="stop-card-config">
      <div class="stop-number">${i+1}</div>
      <div class="flex-1 min-w-0">
        <p class="stop-address truncate">${s.address}</p>
        ${s.urgent?'<span class="badge-urgente">URGENTE</span>':''}
      </div>
      <button onclick="removeStop('${s.id}')" class="btn-remove">X</button>
    </div>
  `).join('');
  document.getElementById('lista-paradas-config').innerHTML = html;
}

// ─── OCR TESSERACT ─────────────────────────────────────────────────────
function setupOCR() {
  const cameraInput = document.getElementById('ocr-camera-input');
  if (!cameraInput) return;

  cameraInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const statusEl = document.getElementById('ocr-status');
    const textEl = document.getElementById('ocr-status-text');
    statusEl.classList.remove('hidden');
    textEl.textContent = 'Analizando imagen...';

    try {
      const result = await Tesseract.recognize(file, 'spa+eng', {
        logger: m => {
          if (m.status === 'recognizing text') textEl.textContent = `Leyendo... ${Math.round(m.progress * 100)}%`;
        }
      });
      
      const address = extractAddressFromText(result.data.text);
      if (address) {
        document.getElementById('input-direccion').value = address;
        textEl.textContent = '✅ Dirección extraída';
        showToast('Dirección detectada');
      } else {
        textEl.textContent = '⚠️ No se detectó dirección';
      }
    } catch (err) {
      textEl.textContent = '❌ Error OCR';
    }
    setTimeout(() => statusEl.classList.add('hidden'), 4000);
    cameraInput.value = '';
  });
}

function extractAddressFromText(text) {
  if (!text || text.trim().length < 5) return null;
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 3);
  const patterns = [
    /\b(calle|c\/|cl\.?|avda?\.?|avenida|plaza|pl\.?|paseo|ps\.?|camino|carretera|cr\.?|urb\.?)\s+.{3,40}\s+\d{1,3}/i,
    /\b\d{5}\b.{0,40}/i
  ];
  for (const line of lines) {
    for (const pattern of patterns) {
      if (pattern.test(line)) return line.replace(/[|\\{}[\]<>]/g, '').trim().substring(0, 80);
    }
  }
  return null;
}

// ─── OPTIMIZACION ORS ──────────────────────────────────────────────────
function setupOptimization() {
  document.getElementById('btn-optimizar').addEventListener('click', async () => {
    if(!AppState.origin) return showToast('Esperando ubicación GPS para el punto de origen...');
    const btn = document.getElementById('btn-optimizar');
    btn.disabled = true; btn.innerHTML = '⏳ CALCULANDO RUTA...';

    try {
      const { orderedStops, distanceKm } = await optimizeRouteWithORS(AppState.stops, AppState.origin);
      AppState.stops = orderedStops; 
      AppState.optimized = true;

      document.getElementById('route-summary-text').textContent = `${orderedStops.length} paradas · ${distanceKm} km`;
      document.getElementById('route-summary').classList.remove('hidden');

      saveState();
      renderRouteList();
      document.querySelector('[data-tab="enruta"]').click();
      showToast('Ruta optimizada correctamente');
    } catch(e) {
      showToast('Error conectando con OpenRouteService');
    } finally {
      btn.disabled = false; btn.innerHTML = '📍 CALCULAR RUTA';
    }
  });
}

// ─── GESTION LISTA EN RUTA E INCIDENCIAS ───────────────────────────────
window.setStatus = (id, status) => {
  const stop = AppState.stops.find(s => s.id === id);
  if(!stop) return;
  stop.status = status;
  
  if (status === 'incidencia') {
    // Si se marca como incidencia, mostramos el cuadro de texto asociado a esta card
    const noteDiv = document.getElementById(`incidence-box-${id}`);
    if(noteDiv) noteDiv.classList.remove('hidden');
  } else {
    // Ocultar si cambia a pendiente o entregado
    const noteDiv = document.getElementById(`incidence-box-${id}`);
    if(noteDiv) noteDiv.classList.add('hidden');
  }
  
  saveState();
  renderRouteList(); // Re-render to update classes, but we need to preserve inputs. 
                     // Wait, re-rendering will clear the typed incidence note.
                     // A better approach is to not re-render everything, just update the DOM of that card.
};

// To avoid losing typed focus when re-rendering, let's make a smart DOM update
window.setStatusUI = (id, status) => {
  const stop = AppState.stops.find(s => s.id === id);
  if(!stop) return;
  stop.status = status;
  
  const card = document.getElementById(`route-card-${id}`);
  if(!card) return;

  // Update card opacity
  if(status === 'entregado') card.classList.add('delivered');
  else card.classList.remove('delivered');

  // Update status dot
  const dot = card.querySelector('.status-dot');
  dot.className = `status-dot ${status === 'pendiente' ? 'status-pending' : status === 'entregado' ? 'status-delivered' : 'status-incident'}`;

  // Update buttons
  const btns = card.querySelectorAll('.status-btn');
  btns[0].className = `status-btn ${status === 'pendiente' ? 'active-pending' : ''}`;
  btns[1].className = `status-btn ${status === 'entregado' ? 'active-delivered' : ''}`;
  btns[2].className = `status-btn ${status === 'incidencia' ? 'active-incident' : ''}`;

  // Toggle Incidence Box
  const box = document.getElementById(`incidence-box-${id}`);
  if (status === 'incidencia') box.classList.remove('hidden');
  else box.classList.add('hidden');

  saveState();
};

window.saveIncidence = (id) => {
  const stop = AppState.stops.find(s => s.id === id);
  if(!stop) return;
  const input = document.getElementById(`incidence-input-${id}`);
  stop.incidenceNote = input.value.trim();
  saveState();
  showToast('Nota de incidencia guardada');
};

function renderRouteList() {
  const html = AppState.stops.map(s => {
    const navUrl = `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`;
    const showIncidence = s.status === 'incidencia' ? '' : 'hidden';
    const note = s.incidenceNote || '';

    return `
    <div class="stop-card ${s.status === 'entregado' ? 'delivered' : ''}" id="route-card-${s.id}">
      <div class="flex items-start gap-3 mb-4">
        <div class="stop-number shadow-sm w-9 h-9" style="${s.urgent?'background:#FEF2F2;color:#DC2626':''}">${s.order||'-'}</div>
        <div class="flex-1 mt-1 min-w-0">
          <p class="font-bold text-base leading-tight text-slate-800">${s.address}</p>
          ${s.urgent?'<span class="badge-urgente">URGENTE</span>':''}
        </div>
        <span class="status-dot ${s.status==='pendiente'?'status-pending':s.status==='entregado'?'status-delivered':'status-incident'}"></span>
      </div>
      
      <div class="flex gap-2 mb-3">
        <button class="status-btn ${s.status==='pendiente'?'active-pending':''}" onclick="setStatusUI('${s.id}','pendiente')">⏳ Pend.</button>
        <button class="status-btn ${s.status==='entregado'?'active-delivered':''}" onclick="setStatusUI('${s.id}','entregado')">✅ Entreg.</button>
        <button class="status-btn ${s.status==='incidencia'?'active-incident':''}" onclick="setStatusUI('${s.id}','incidencia')">⚠️ Fallo</button>
      </div>

      <!-- Cuadro de texto para incidencias -->
      <div id="incidence-box-${s.id}" class="${showIncidence} mb-3 bg-red-50 p-2 rounded-lg border border-red-200">
        <textarea id="incidence-input-${s.id}" placeholder="¿Por qué ha fallado?" class="w-full text-sm p-2 rounded border border-red-300 focus:outline-none focus:border-red-500" rows="2">${note}</textarea>
        <button onclick="saveIncidence('${s.id}')" class="mt-1 w-full text-xs font-bold text-red-700 bg-red-200 py-1.5 rounded">GUARDAR NOTA</button>
      </div>
      
      <a href="${navUrl}" target="_blank" class="btn-navigate">🧭 NAVEGAR</a>
    </div>
    `;
  }).join('');
  document.getElementById('lista-paradas-ruta').innerHTML = html;
}

function saveState() {
  saveFirebaseState(AppState.dateKey, AppState.stops);
}
