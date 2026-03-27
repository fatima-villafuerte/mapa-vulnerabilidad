/**
 * app.js — Mapa Interactivo Yucatán
 * Leaflet.js + Turf.js | VanillaJS
 */

'use strict';

// ── Configuración de capas ─────────────────────────────────────────────────
const LAYERS_CONFIG = [
  {
    id:    'cuencas',
    label: 'Cuencas Hidrológicas',
    file:  'data/cuencas_hidrologicas.geojson',
    color: '#1f78b4',
    type:  'solid',
  },
  {
    id:    'acuifero',
    label: 'Disponibilidad Acuíferos',
    file:  'data/disponibilidad_acuifero.geojson',
    color: '#a6cee3',
    type:  'solid',
  },
  {
    id:    'edafologia',
    label: 'Edafología',
    file:  'data/edafologia.geojson',
    color: null,
    type:  'edafologia',
  },
  {
    id:    'ugas',
    label: 'UGAS POETY 2023',
    file:  'data/ugas_poety.geojson',
    color: '#dfc27d',
    type:  'solid',
  },
  {
    id:    'uso_suelo',
    label: 'Uso de Suelo y Vegetación',
    file:  'data/uso_suelo_vegetacion.geojson',
    color: '#33a02c',
    type:  'solid',
  },
];

// Colores categóricos de Edafología (por primera letra de SUE1)
const EDAFOLOGIA_COLORS = {
  'A': '#A5F2A5', 'B': '#FFB300', 'C': '#7B3F3E', 'E': '#A39000',
  'G': '#FFC4FF', 'H': '#F4A27A', 'I': '#767676', 'J': '#C7F6FF',
  'K': '#FFA500', 'L': '#C0FF00', 'N': '#006E72', 'O': '#009CA6',
  'Q': '#CC00CC', 'R': '#CD7A8D', 'S': '#F0FFFF', 'T': '#FFA3FF',
  'U': '#FF00FF', 'V': '#FFBCA1', 'W': '#C4BA00', 'X': '#FF7F00',
  'Y': '#FFFF00', 'Z': '#FFFFD4',
};

// ── Inicializar mapa ────────────────────────────────────────────────────────
const map = L.map('map', {
  center: [20.8, -89.0],
  zoom: 8,
  zoomControl: true,
  attributionControl: true,
});

// Tile base oscuro
L.tileLayer(
  'https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png',
  {
    attribution: '&copy; <a href="https://carto.com/">CARTO</a> &copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>',
    subdomains: 'abcd',
    maxZoom: 19,
  }
).addTo(map);

// Etiquetas de ciudades sobre las capas
L.tileLayer(
  'https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png',
  { subdomains: 'abcd', maxZoom: 19, pane: 'shadowPane' }
).addTo(map);

// ── Estado ──────────────────────────────────────────────────────────────────
const leafletLayers = {};
let hexLayer = null;
let loadedCount = 0;
const totalLayers = LAYERS_CONFIG.length + 1; // +1 límite Yucatán

// ── Estilos ─────────────────────────────────────────────────────────────────
function solidStyle(color) {
  return { fillColor: color, color: 'rgba(0,0,0,0.45)', weight: 0.8, fillOpacity: 0.65 };
}

function edafologiaStyle(feature) {
  const clave = String(feature.properties?.SUE1 ?? '').trim();
  const letra = clave.charAt(0).toUpperCase();
  const fill  = EDAFOLOGIA_COLORS[letra] ?? '#d3d3d3';
  return { fillColor: fill, color: 'rgba(0,0,0,0.35)', weight: 0.5, fillOpacity: 0.75 };
}

function highlightStyle() {
  return { weight: 2, color: '#58a6ff', fillOpacity: 0.85 };
}

// ── Info panel ──────────────────────────────────────────────────────────────
const infoPanel = document.getElementById('info-panel');
const infoTitle = document.getElementById('info-title');
const infoBody  = document.getElementById('info-body');

document.getElementById('info-close').addEventListener('click', () => {
  infoPanel.classList.add('hidden');
});

function showInfo(layerLabel, props) {
  infoTitle.textContent = layerLabel;
  const entries = Object.entries(props ?? {})
    .filter(([k]) => k !== 'geometry')
    .slice(0, 8);
  infoBody.innerHTML = entries.length
    ? entries.map(([k, v]) => `<strong>${k}:</strong> ${v ?? '—'}`).join('<br>')
    : '<em>Sin atributos disponibles.</em>';
  infoPanel.classList.remove('hidden');
}

// ── Cargar capa GeoJSON ─────────────────────────────────────────────────────
function loadLayer(cfg) {
  fetch(cfg.file)
    .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then(geojson => {
      const layer = L.geoJSON(geojson, {
        style: cfg.type === 'edafologia' ? edafologiaStyle : () => solidStyle(cfg.color),
        onEachFeature(feature, flayer) {
          flayer.on({
            mouseover(e) {
              e.target.setStyle(highlightStyle());
              if (!L.Browser.ie && !L.Browser.opera && !L.Browser.edge) e.target.bringToFront();
            },
            mouseout(e) { layer.resetStyle(e.target); },
            click()     { showInfo(cfg.label, feature.properties); },
          });
        },
      }).addTo(map);

      leafletLayers[cfg.id] = layer;
      addLayerItem(cfg, true);
      incrementLoader();
    })
    .catch(err => {
      console.warn(`[${cfg.id}] No se pudo cargar ${cfg.file}:`, err.message);
      addLayerItem(cfg, false);
      incrementLoader();
    });
}

// ── Límite de Yucatán (sólo borde) ─────────────────────────────────────────
let yucatanBbox = null;

fetch('data/yucatan_limite.geojson')
  .then(r => r.json())
  .then(geojson => {
    L.geoJSON(geojson, {
      style: { fillColor: 'transparent', color: '#58a6ff', weight: 2, dashArray: '6 4', fillOpacity: 0 },
    }).addTo(map);
    yucatanBbox = turf.bbox(geojson);
    buildHexGrid();
    incrementLoader();
  })
  .catch(() => {
    yucatanBbox = [-90.5, 19.5, -86.7, 21.7];
    buildHexGrid();
    incrementLoader();
  });

// ── Mallado hexagonal ───────────────────────────────────────────────────────
function buildHexGrid(cellSizeKm = 40) {
  if (hexLayer) { map.removeLayer(hexLayer); hexLayer = null; }

  const bbox = yucatanBbox ?? [-90.5, 19.5, -86.7, 21.7];
  const grid = turf.hexGrid(bbox, cellSizeKm, { units: 'kilometers' });

  hexLayer = L.geoJSON(grid, {
    style: { fillColor: 'transparent', color: '#58a6ff', weight: 1, fillOpacity: 0, opacity: 0.35 },
    onEachFeature(feature, flayer) {
      flayer.on('click', () => showInfo('Hexágono', feature.properties));
    },
  });

  if (document.getElementById('hex-toggle').checked) hexLayer.addTo(map);
}

// ── Controles mallado ───────────────────────────────────────────────────────
document.getElementById('hex-toggle').addEventListener('change', e => {
  if (!hexLayer) return;
  e.target.checked ? hexLayer.addTo(map) : map.removeLayer(hexLayer);
});

document.getElementById('hex-size').addEventListener('change', e => {
  buildHexGrid(parseInt(e.target.value, 10));
});

// ── Sidebar dinámico ────────────────────────────────────────────────────────
const layerList = document.getElementById('layer-list');

function addLayerItem(cfg, ok) {
  const item  = document.createElement('div');
  item.className = 'layer-item' + (ok ? ' active' : '');
  item.id = `item-${cfg.id}`;

  const dot = document.createElement('span');
  dot.className = 'layer-dot';
  dot.style.background = cfg.type === 'edafologia'
    ? 'linear-gradient(135deg,#A5F2A5,#C7F6FF,#FFB300,#7B3F3E)'
    : (cfg.color ?? '#888');

  const name  = document.createElement('span');
  name.className = 'layer-name';
  name.textContent = cfg.label;

  const check = document.createElement('span');
  check.className = 'layer-check';

  item.append(dot, name, check);
  layerList.appendChild(item);

  if (!ok) {
    item.style.opacity = '0.4';
    item.title = 'Archivo GeoJSON no encontrado';
    return;
  }

  item.addEventListener('click', () => {
    const layer = leafletLayers[cfg.id];
    if (!layer) return;
    if (map.hasLayer(layer)) {
      map.removeLayer(layer);
      item.classList.remove('active');
    } else {
      layer.addTo(map);
      item.classList.add('active');
    }
  });
}

// ── Contador de carga ────────────────────────────────────────────────────────
const loading = document.getElementById('loading');
function incrementLoader() {
  loadedCount++;
  if (loadedCount >= totalLayers) loading.classList.add('hidden');
}

// ── Colapsar sidebar ─────────────────────────────────────────────────────────
document.getElementById('sidebar-toggle').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('collapsed');
  setTimeout(() => map.invalidateSize(), 300);
});

// ── Arrancar ──────────────────────────────────────────────────────────────────
LAYERS_CONFIG.forEach(loadLayer);
