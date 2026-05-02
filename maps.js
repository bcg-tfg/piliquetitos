const ORS_API_KEY = "eyJvcmciOiI1YjNjZTM1OTc4NTExMTAwMDFjZjYyNDgiLCJpZCI6ImU0MDZmMTM4NzViMDQ1MDE4ODdhNTMyYmI2MWE0NTMzIiwiaCI6Im11cm11cjY0In0=";

let map;
let markersLayer;
let routeLayer;

window.initMap = function() {
  map = L.map('map', {zoomControl: false}).setView([40.41, -3.70], 6);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', { 
    attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    subdomains: 'abcd',
    maxZoom: 20
  }).addTo(map);
  markersLayer = L.layerGroup().addTo(map);
}

window.invalidateMapSize = function() {
  if (map) map.invalidateSize();
}

window.initGPS = function(onSuccess, onError) {
  if (!navigator.geolocation) return onError('Navegador no soporta GPS');
  
  navigator.geolocation.watchPosition(
    pos => onSuccess({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
    err => onError(err),
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

/** 
 * Autocompletado usando Photon API (Komoot / OSM)
 * Es gratis, no requiere API key y devuelve datos geográficos.
 */
window.geocodePhotonAutocomplete = async function(query) {
  if (!query || query.length < 3) return [];
  try {
    const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=5&lat=40.4&lon=-3.7`);
    const data = await res.json();
    return data.features.map(f => {
      const p = f.properties;
      // Construir nombre amigable
      const nameParts = [p.name, p.street, p.housenumber, p.city, p.state].filter(Boolean);
      // Eliminar duplicados simples
      const uniqueName = [...new Set(nameParts)].join(', ');
      
      return {
        name: uniqueName || 'Dirección',
        lat: f.geometry.coordinates[1],
        lon: f.geometry.coordinates[0]
      };
    });
  } catch (err) {
    console.error('Photon error:', err);
    return [];
  }
}

/** Geocoding genérico con Nominatim si se pega texto manual */
window.geocodeNominatim = async function(address) {
  try {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(address)}&format=json&limit=1&countrycodes=es`;
    const res = await fetch(url, { headers: { 'User-Agent': 'SmartRouteApp/1.0' } });
    const data = await res.json();
    if (data && data.length > 0) {
      return {
        name: data[0].display_name.split(',').slice(0, 2).join(','),
        lat: parseFloat(data[0].lat),
        lon: parseFloat(data[0].lon)
      };
    }
  } catch (err) { console.error('Nominatim error', err); }
  return null;
}

/** Optimización ORS VROOM y trazado */
window.optimizeRouteWithORS = async function(stops, origin) {
  try {
    const jobs = stops.map((s, i) => ({ id: i + 1, location: [s.lon, s.lat] }));
    const vehicles = [{ id: 1, profile: "driving-car", start: [origin.lon, origin.lat] }];
    
    const resOpt = await fetch('https://api.openrouteservice.org/optimization', {
      method: 'POST', 
      headers: { 'Authorization': ORS_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobs, vehicles })
    });
    
    if (!resOpt.ok) throw new Error('ORS Optimization Failed');
    const dataOpt = await resOpt.json();
    
    const ordered = [];
    let orderIndex = 1;
    dataOpt.routes[0].steps.forEach(step => {
      if(step.type === 'job') { 
        const s = stops[step.id - 1]; 
        s.order = orderIndex++; 
        ordered.push(s); 
      }
    });

    const waypoints = [[origin.lon, origin.lat], ...ordered.map(s => [s.lon, s.lat])];
    const resDir = await fetch('https://api.openrouteservice.org/v2/directions/driving-car/geojson', {
      method: 'POST', 
      headers: { 'Authorization': ORS_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ coordinates: waypoints })
    });
    
    const geoJson = await resDir.json();

    drawRoute(geoJson, waypoints, ordered);

    const km = (geoJson.features[0].properties.summary.distance / 1000).toFixed(1);
    
    return { orderedStops: ordered, distanceKm: km };
  } catch (err) {
    console.error('ORS Error:', err);
    throw err;
  }
}

function drawRoute(geoJson, waypoints, ordered) {
  if(routeLayer) map.removeLayer(routeLayer);
  markersLayer.clearLayers();
  
  routeLayer = L.geoJSON(geoJson, { style: { color: '#2563EB', weight: 6, opacity: 0.8 } }).addTo(map);
  
  // Marcador Origen
  const startHtml = `<div class="w-8 h-8 rounded-full bg-slate-800 text-white flex items-center justify-center font-bold border-2 border-white shadow-md">S</div>`;
  const startIcon = L.divIcon({ html: startHtml, className: '', iconSize: [32, 32], iconAnchor: [16, 16] });
  L.marker([waypoints[0][1], waypoints[0][0]], { icon: startIcon }).addTo(markersLayer);

  // Marcadores Paradas
  ordered.forEach(s => {
    const isUrgent = s.urgent ? 'bg-red-50 text-red-600 border-red-200' : 'bg-brand-50 text-brand-600 border-brand-200';
    const html = `<div class="w-10 h-10 rounded-full border-2 shadow-md flex items-center justify-center font-bold text-lg ${isUrgent}">${s.order}</div>`;
    const icon = L.divIcon({ html: html, className: '', iconSize: [40, 40], iconAnchor: [20, 20] });
    L.marker([s.lat, s.lon], { icon }).addTo(markersLayer);
  });
  
  map.fitBounds(routeLayer.getBounds(), { padding: [30, 30] });
}
