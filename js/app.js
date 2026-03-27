/**
 * app.js — Mapa Interactivo Yucatán v2
 * Un solo GeoJSON (hexgrid_yucatan.geojson) con atributos
 * de todas las capas. El usuario elige qué capa colorea los hexágonos.
 */
'use strict';

// ── Definición de modos de visualización ──────────────────────────────────────
// Cada "modo" es una capa que colorea los hexágonos según un atributo.
// La clave `col` debe coincidir con las columnas en hexgrid_yucatan.geojson.
const MODES = [
  {
    id:    'cuencas',
    label: 'Cuencas Hidrológicas',
    col:   null,          // se detecta en runtime: primera col cuencas_*
    type:  'presence',    // hexágono con dato → color fijo; sin dato → gris
    color: '#1f78b4',
  },
  {
    id:    'acuifero',
    label: 'Disponibilidad Acuíferos',
    col:   null,
    type:  'presence',
    color: '#56b4e9',
  },
  {
    id:    'edafologia',
    label: 'Edafología',
    col:   'edafologia_sue1',   // primera letra determina el color
    type:  'edafologia',
    color: null,
  },
  {
    id:    'ugas',
    label: 'UGAS POETY 2023',
    col:   null,
    type:  'categorical',
    color: null,
  },
  {
    id:    'uso_suelo',
    label: 'Uso de Suelo',
    col:   null,
    type:  'uso_suelo',
    color: null,
  },
];

// Colores categóricos Edafología (por letra SUE1)
const EDAFOLOGIA_COLORS = {
  A:'#A5F2A5',B:'#FFB300',C:'#7B3F3E',E:'#A39000',G:'#FFC4FF',
  H:'#F4A27A',I:'#767676',J:'#C7F6FF',K:'#FFA500',L:'#C0FF00',
  N:'#006E72',O:'#009CA6',Q:'#CC00CC',R:'#CD7A8D',S:'#F0FFFF',
  T:'#FFA3FF',U:'#FF00FF',V:'#FFBCA1',W:'#C4BA00',X:'#FF7F00',
  Y:'#FFFF00',Z:'#FFFFD4',
};

// Color determinístico para categorías desconocidas
function catColor(str) {
  if (!str || str === 'null' || str === 'undefined') return null;
  let h = 0;
  for (const c of String(str)) h = c.charCodeAt(0) + ((h << 5) - h);
  return `hsl(${Math.abs(h) % 360},62%,52%)`;
}

// Colores Uso de Suelo (CONABIO) mapping robusto
const USO_SUELO_COLORS_MAP = [
  { key: 'acuicola', color: '#748A36', label: 'Acuícola' },
  { key: 'agricultura', color: '#FFFFFF', label: 'Agricultura' },
  { key: 'asentamientos', color: '#999999', label: 'Asentamientos humanos' },
  { key: 'bosque', color: '#55FF00', label: 'Bosque' },
  { key: 'chaparral', color: '#BCEE99', label: 'Chaparral' },
  { key: 'manglar', color: '#4C0073', label: 'Manglar' },
  { key: 'mezquital', color: '#FFAA77', label: 'Mezquital' },
  { key: 'matorral', color: '#FFAA00', label: 'Matorral' },
  { key: 'palmar', color: '#FF8C8C', label: 'Palmar' },
  { key: 'pastizal', color: '#E1E19A', label: 'Pastizal' },
  { key: 'popal', color: '#AA00FF', label: 'Popal' },
  { key: 'pradera', color: '#73B2FF', label: 'Pradera' },
  { key: 'sabanoide', color: '#8A00E6', label: 'Sabanoide' },
  { key: 'sabana', color: '#E8C9A3', label: 'Sabana' },
  { key: 'selva', color: '#8A008A', label: 'Selva' },
  { key: 'tular', color: '#26004C', label: 'Tular' },
  { key: 'urbana', color: '#737373', label: 'Zona urbana' },
  { key: 'vegetacion', color: '#EAEA9A', label: 'Vegetación' }
];

function getColorUsoSuelo(str) {
  if (!str || str === 'null' || str === 'undefined') return null;
  const s = String(str).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  for (const mapping of USO_SUELO_COLORS_MAP) {
    if (s.includes(mapping.key)) return mapping.color;
  }
  return catColor(str);
}

// ── Mapa ─────────────────────────────────────────────────────────────────────
const map = L.map('map', { center: [20.8, -89.0], zoom: 8, zoomControl: true, tap: false });

L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png', {
  attribution: '&copy; <a href="https://carto.com/">CARTO</a> &copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>',
  subdomains: 'abcd', maxZoom: 19,
}).addTo(map);

L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png', {
  subdomains: 'abcd', maxZoom: 19, pane: 'shadowPane', interactive: false
}).addTo(map);

// ── Estado global ─────────────────────────────────────────────────────────────
let hexLayer    = null;   // L.GeoJSON con todos los hexágonos
let hexData     = null;   // GeoJSON raw
let activeModes = new Set([MODES[0].id]); // Capas activas concurrentemente
let hexColumns  = [];     // columnas disponibles en hexgrid

// ── Info panel ────────────────────────────────────────────────────────────────
const infoPanel = document.getElementById('info-panel');
const infoTitle = document.getElementById('info-title');
const infoBody  = document.getElementById('info-body');
document.getElementById('info-close').addEventListener('click', () => infoPanel.classList.add('hidden'));

function showInfo(props) {
  const titleModes = MODES.filter(m => activeModes.has(m.id)).map(m => m.label);
  infoTitle.textContent = titleModes.length ? titleModes.join(' + ') : 'Información del área';

  let html = '';
  // Recorrer todas las capas activas y mostrar los atributos de cada una
  MODES.filter(m => activeModes.has(m.id)).forEach(mode => {
    if (!mode.foundCols) return;
    const modeEntries = mode.foundCols
      .map(col => [col.replace(mode.id + '_', '').toUpperCase(), props[col]])
      .filter(([k, v]) => v != null && String(v) !== 'nan' && String(v) !== 'None');

    if (modeEntries.length > 0) {
      html += `<div style="margin-top:10px;border-bottom:1px solid #444;padding-bottom:2px;color:#58a6ff;font-size:12px;"><strong>${mode.label}</strong></div>`;
      modeEntries.forEach(([k, v]) => {
        html += `<div style="font-size:11.5px;margin-top:3px;"><span style="color:#aaa">${k}:</span> ${v}</div>`;
      });
    }
  });

  infoBody.innerHTML = html || '<em style="font-size:12px;">Sin datos para las capas seleccionadas en esta ubicación.</em>';
  infoPanel.classList.remove('hidden');
}

// ── Resolver columnas auto-detectadas ─────────────────────────────────────────
function resolveColumns(columns) {
  hexColumns = columns;
  MODES.forEach(mode => {
    mode.foundCols = columns.filter(c => c !== 'hex_id' && c.startsWith(mode.id + '_'));
    if (!mode.col && mode.foundCols.length > 0) {
      mode.col = mode.foundCols[0];
    }
  });
}

// ── Función de estilo por hexágono ────────────────────────────────────────────
function getFeatureStyle(feature, mode) {
  if (!mode || !mode.col) {
    return { fillColor: '#2a2a2a', color: '#2d3561', weight: 0.5, fillOpacity: 0.1, opacity: 0.35 };
  }
  const val = feature.properties?.[mode.col];
  const isEmpty = val == null || val === '' || val === 'nan' || val === 'None';

  let fill;
  if (isEmpty) {
    fill = null; // sin dato → transparente
  } else if (mode.type === 'presence') {
    fill = mode.color;
  } else if (mode.type === 'edafologia') {
    const letter = String(val).trim().charAt(0).toUpperCase();
    fill = EDAFOLOGIA_COLORS[letter] ?? catColor(val);
  } else if (mode.type === 'uso_suelo') {
    fill = getColorUsoSuelo(val);
  } else {
    fill = catColor(val);
  }

  if (!fill) {
    return { fillColor: '#1a1a2e', color: '#2d3561', weight: 0.4, fillOpacity: 0.15, opacity: 0.35 };
  }
  return { fillColor: fill, color: 'rgba(0,0,0,0.5)', weight: 0.6, fillOpacity: 0.75, opacity: 0.9 };
}

function getPrimaryColorMode() {
  // El color del mapa es pintado por la capa activa más alta en la jerarquía (orden del menú)
  return MODES.find(m => activeModes.has(m.id));
}

// ── Aplicar modo de visualización ─────────────────────────────────────────────
function applyModes() {
  if (!hexLayer) return;
  const primaryMode = getPrimaryColorMode();

  hexLayer.eachLayer(layer => {
    const style = getFeatureStyle(layer.feature, primaryMode);
    layer.setStyle(style);
  });

  // Actualizar UI del sidebar
  document.querySelectorAll('.layer-item').forEach(el => {
    el.classList.toggle('active', activeModes.has(el.dataset.mode));
  });

  // Actualizar leyenda (sólo la principal)
  renderLegend(primaryMode);
}

// ── Leyenda ───────────────────────────────────────────────────────────────────
function renderLegend(mode) {
  const legend = document.getElementById('legend-body');
  if (!legend) return;

  if (!mode) {
    legend.innerHTML = '<em style="font-size:11px;color:#8b949e">Ninguna capa activa</em>';
    return;
  }

  if (mode.type === 'presence') {
    legend.innerHTML = `
      <div class="legend-row" style="margin-bottom:6px;font-style:italic;color:#fff">${mode.label}</div>
      <div class="legend-row"><span class="legend-dot" style="background:${mode.color}"></span> Con datos</div>
      <div class="legend-row"><span class="legend-dot" style="background:#1a1a2e;border:1px solid #2d3561"></span> Sin datos</div>`;
    return;
  }

  if (mode.type === 'edafologia') {
    legend.innerHTML = `
      <div class="legend-row" style="margin-bottom:6px;font-style:italic;color:#fff">${mode.label}</div>
      ` + Object.entries(EDAFOLOGIA_COLORS)
      .map(([k, v]) => `<div class="legend-row"><span class="legend-dot" style="background:${v}"></span>${k}</div>`)
      .join('');
    return;
  }

  if (mode.type === 'uso_suelo') {
    legend.innerHTML = `
      <div class="legend-row" style="margin-bottom:6px;font-style:italic;color:#fff">${mode.label}</div>
      ` + USO_SUELO_COLORS_MAP
      .map(m => `<div class="legend-row"><span class="legend-dot" style="background:${m.color}"></span>${m.label}</div>`)
      .join('');
    return;
  }

  // Categorical: recopilar valores únicos del hexLayer
  if (!hexData) return;
  const uniqueVals = [...new Set(
    hexData.features
      .map(f => f.properties?.[mode.col])
      .filter(v => v != null && String(v) !== 'nan' && String(v) !== 'None' && v.trim() !== '')
  )]
  .sort()
  .slice(0, 15);

  legend.innerHTML = `
    <div class="legend-row" style="margin-bottom:6px;font-style:italic;color:#fff">${mode.label}</div>
    ` + (uniqueVals.length
    ? uniqueVals.map(v => `<div class="legend-row"><span class="legend-dot" style="background:${catColor(v)}"></span><div style="text-overflow:ellipsis;overflow:hidden;white-space:nowrap">${String(v).slice(0, 45)}</div></div>`).join('')
    : '<em style="font-size:11px;color:#8b949e">Sin categorías en esta capa</em>');
}

// ── Construir sidebar ─────────────────────────────────────────────────────────
function buildSidebar() {
  const list = document.getElementById('layer-list');
  list.innerHTML = '<h2 class="section-title">Capas</h2>';

  MODES.forEach(mode => {
    const item = document.createElement('div');
    item.className  = 'layer-item' + (activeModes.has(mode.id) ? ' active' : '');
    item.dataset.mode = mode.id;

    const dot = document.createElement('span');
    dot.className = 'layer-dot';
    if (mode.type === 'edafologia' || mode.type === 'uso_suelo') {
      dot.style.background = 'linear-gradient(135deg,#A5F2A5,#C7F6FF,#FFB300,#7B3F3E)';
    } else if (mode.type === 'presence') {
      dot.style.background = mode.color;
    } else {
      dot.style.background = 'linear-gradient(135deg,#dfc27d,#33a02c,#a6cee3)';
    }

    const name = document.createElement('span');
    name.className   = 'layer-name';
    name.textContent = mode.label;

    const radio = document.createElement('div');
    // We treat it as a checkbox visually and logically
    radio.className = 'layer-check';
    radio.innerHTML = `
      <style>
        .check-box { width: 16px; height: 16px; border: 1px solid var(--border); border-radius: 4px; display: inline-block; background: transparent; transition: 0.2s; position: relative;}
        .layer-item.active .check-box { background: var(--accent); border-color: var(--accent); }
        .layer-item.active .check-box::after { content: ''; position: absolute; left: 4px; top: 1px; width: 4px; height: 8px; border: solid white; border-width: 0 2px 2px 0; transform: rotate(45deg); }
      </style>
      <span class="check-box"></span>
    `;

    item.append(dot, name, radio);
    list.appendChild(item);

    item.addEventListener('click', () => {
      if (activeModes.has(mode.id)) {
         activeModes.delete(mode.id);
      } else {
         activeModes.add(mode.id);
      }
      applyModes();
    });
  });
}

// ── Cargar hexgrid ────────────────────────────────────────────────────────────
const loading = document.getElementById('loading');

fetch('data/hexgrid_yucatan.geojson')
  .then(r => {
    if (!r.ok) throw new Error(`HTTP ${r.status}: data/hexgrid_yucatan.geojson no encontrado.\nEjecuta primero: python procesar_hexgrid.py`);
    return r.json();
  })
  .then(geojson => {
    hexData = geojson;

    // Detectar columnas disponibles
    const sampleProps = geojson.features[0]?.properties ?? {};
    resolveColumns(Object.keys(sampleProps));

    buildSidebar();

    const firstMode = MODES[0];

    hexLayer = L.geoJSON(geojson, {
      style: feature => getFeatureStyle(feature, getPrimaryColorMode()),
      onEachFeature(feature, layer) {
        layer.on({
          mouseover(e) {
            const m = getPrimaryColorMode();
            const base = getFeatureStyle(e.target.feature, m);
            e.target.setStyle({
              ...base,
              weight: 2.5,
              color: '#58a6ff',
              fillOpacity: Math.min(1, (base.fillOpacity ?? 0.3) + 0.2),
            });
            e.target.getElement && (e.target.getElement().style.cursor = 'pointer');
            if (!L.Browser.ie && !L.Browser.opera && !L.Browser.edge) e.target.bringToFront();
          },
          mouseout(e) {
            const m = getPrimaryColorMode();
            e.target.setStyle(getFeatureStyle(e.target.feature, m));
          },
          click(e) {
            console.log("Clic detectado en capa individual:", feature.properties);
            showInfo(feature.properties);
          },
        });
      },
    }).addTo(map);

    // Fallback: también escuchar click al nivel del grupo
    hexLayer.on('click', e => {
      console.log("Clic detectado en grupo general:", e.layer?.feature?.properties);
      if (e.layer && e.layer.feature) showInfo(e.layer.feature.properties);
    });


    renderLegend(getPrimaryColorMode());
    loading.classList.add('hidden');
  })
  .catch(err => {
    loading.innerHTML = `<p style="color:#ff6b6b;padding:20px;text-align:center">${err.message}</p>`;
    console.error(err);
  });

// ── Límite de Yucatán ─────────────────────────────────────────────────────────
fetch('data/yucatan_limite.geojson')
  .then(r => r.ok ? r.json() : null)
  .then(gj => {
    if (!gj) return;
    L.geoJSON(gj, {
      style: { fillColor:'transparent', color:'#58a6ff', weight:2, dashArray:'6 4', fillOpacity:0 },
      interactive: false, // <-- IMPORTANTE: no bloquear clics del panal
    }).addTo(map);
  })
  .catch(() => {});

// ── Colapsar sidebar ──────────────────────────────────────────────────────────
document.getElementById('sidebar-toggle').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('collapsed');
  setTimeout(() => map.invalidateSize(), 300);
});
