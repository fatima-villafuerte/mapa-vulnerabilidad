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
    type:  'categorical',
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

// ── Mapa ─────────────────────────────────────────────────────────────────────
const map = L.map('map', { center: [20.8, -89.0], zoom: 8, zoomControl: true });

L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png', {
  attribution: '&copy; <a href="https://carto.com/">CARTO</a> &copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>',
  subdomains: 'abcd', maxZoom: 19,
}).addTo(map);

L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png', {
  subdomains: 'abcd', maxZoom: 19, pane: 'shadowPane',
}).addTo(map);

// ── Estado global ─────────────────────────────────────────────────────────────
let hexLayer   = null;   // L.GeoJSON con todos los hexágonos
let hexData    = null;   // GeoJSON raw guardado para re-estilizado
let activeMode = MODES[0].id;
let hexColumns = [];     // columnas disponibles en hexgrid

// ── Info panel ────────────────────────────────────────────────────────────────
const infoPanel = document.getElementById('info-panel');
const infoTitle = document.getElementById('info-title');
const infoBody  = document.getElementById('info-body');
document.getElementById('info-close').addEventListener('click', () => infoPanel.classList.add('hidden'));

function showInfo(props) {
  infoTitle.textContent = MODES.find(m => m.id === activeMode)?.label ?? 'Hexágono';
  const skip = new Set(['hex_id', 'geometry']);
  const entries = Object.entries(props ?? {})
    .filter(([k, v]) => !skip.has(k) && v != null && String(v) !== 'nan' && String(v) !== 'None')
    .slice(0, 12);
  infoBody.innerHTML = entries.length
    ? entries.map(([k, v]) => `<strong>${k}:</strong> ${v}`).join('<br>')
    : '<em>Sin datos para este hexágono.</em>';
  infoPanel.classList.remove('hidden');
}

// ── Resolver columnas auto-detectadas ─────────────────────────────────────────
function resolveColumns(columns) {
  hexColumns = columns;
  MODES.forEach(mode => {
    if (mode.col) return;  // ya definida explícitamente
    // buscar primera columna que empiece con mode.id
    const found = columns.find(c => c !== 'hex_id' && c.startsWith(mode.id + '_'));
    mode.col = found ?? null;
  });
}

// ── Función de estilo por hexágono ────────────────────────────────────────────
function getFeatureStyle(feature, mode) {
  if (!mode || !mode.col) {
    return { fillColor: '#2a2a2a', color: '#444', weight: 0.5, fillOpacity: 0.3, opacity: 0.5 };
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
  } else {
    fill = catColor(val);
  }

  if (!fill) {
    return { fillColor: '#1a1a2e', color: '#2d3561', weight: 0.4, fillOpacity: 0.15, opacity: 0.35 };
  }
  return { fillColor: fill, color: 'rgba(0,0,0,0.5)', weight: 0.6, fillOpacity: 0.75, opacity: 0.9 };
}

// ── Aplicar modo de visualización ─────────────────────────────────────────────
function applyMode(modeId) {
  activeMode = modeId;
  const mode = MODES.find(m => m.id === modeId);
  if (!hexLayer || !mode) return;

  hexLayer.eachLayer(layer => {
    const style = getFeatureStyle(layer.feature, mode);
    layer.setStyle(style);
  });

  // Actualizar sidebar
  document.querySelectorAll('.layer-item').forEach(el => {
    el.classList.toggle('active', el.dataset.mode === modeId);
  });

  // Actualizar leyenda
  renderLegend(mode);
}

// ── Leyenda ───────────────────────────────────────────────────────────────────
function renderLegend(mode) {
  const legend = document.getElementById('legend-body');
  if (!legend) return;

  if (mode.type === 'presence') {
    legend.innerHTML = `
      <div class="legend-row"><span class="legend-dot" style="background:${mode.color}"></span> Con datos</div>
      <div class="legend-row"><span class="legend-dot" style="background:#1a1a2e;border:1px solid #2d3561"></span> Sin datos</div>`;
    return;
  }

  if (mode.type === 'edafologia') {
    legend.innerHTML = Object.entries(EDAFOLOGIA_COLORS)
      .map(([k, v]) => `<div class="legend-row"><span class="legend-dot" style="background:${v}"></span>${k}</div>`)
      .join('');
    return;
  }

  // Categorical: recopilar valores únicos del hexLayer
  if (!hexData) return;
  const uniqueVals = [...new Set(
    hexData.features
      .map(f => f.properties?.[mode.col])
      .filter(v => v != null && v !== '' && v !== 'nan' && v !== 'None')
  )].slice(0, 15);

  legend.innerHTML = uniqueVals.length
    ? uniqueVals.map(v => `<div class="legend-row"><span class="legend-dot" style="background:${catColor(v)}"></span>${String(v).slice(0, 28)}</div>`).join('')
    : '<em style="font-size:11px;color:#8b949e">Sin categorías</em>';
}

// ── Construir sidebar ─────────────────────────────────────────────────────────
function buildSidebar() {
  const list = document.getElementById('layer-list');
  list.innerHTML = '<h2 class="section-title">Capas</h2>';

  MODES.forEach((mode, i) => {
    const item = document.createElement('div');
    item.className  = 'layer-item' + (i === 0 ? ' active' : '');
    item.dataset.mode = mode.id;

    const dot = document.createElement('span');
    dot.className = 'layer-dot';
    if (mode.type === 'edafologia') {
      dot.style.background = 'linear-gradient(135deg,#A5F2A5,#C7F6FF,#FFB300,#7B3F3E)';
    } else if (mode.type === 'presence') {
      dot.style.background = mode.color;
    } else {
      dot.style.background = 'linear-gradient(135deg,#dfc27d,#33a02c,#a6cee3)';
    }

    const name = document.createElement('span');
    name.className   = 'layer-name';
    name.textContent = mode.label;

    const radio = document.createElement('span');
    radio.className = 'layer-check';

    item.append(dot, name, radio);
    list.appendChild(item);

    item.addEventListener('click', () => applyMode(mode.id));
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
      style: feature => getFeatureStyle(feature, firstMode),
      onEachFeature(feature, layer) {
        layer.on({
          mouseover(e) {
            const m = MODES.find(x => x.id === activeMode);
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
            const m = MODES.find(x => x.id === activeMode);
            e.target.setStyle(getFeatureStyle(e.target.feature, m));
          },
          mousedown() {
            showInfo(feature.properties);
          },
          click() {
            showInfo(feature.properties);
          },
        });
      },
    }).addTo(map);

    // Fallback: también escuchar click al nivel del grupo
    hexLayer.on('click', e => {
      if (e.layer && e.layer.feature) showInfo(e.layer.feature.properties);
    });


    renderLegend(firstMode);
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
    }).addTo(map);
  })
  .catch(() => {});

// ── Colapsar sidebar ──────────────────────────────────────────────────────────
document.getElementById('sidebar-toggle').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('collapsed');
  setTimeout(() => map.invalidateSize(), 300);
});
