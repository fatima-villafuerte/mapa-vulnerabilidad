"""
procesar_hexgrid.py
-------------------
Genera un mallado hexagonal recortado a Yucatán y le asigna
atributos de cada capa mediante join espacial.

Resultado: data/hexgrid_yucatan.geojson  (archivo único para el frontend)

Ejecutar UNA SOLA VEZ localmente:
    python procesar_hexgrid.py

Dependencias: geopandas, shapely, numpy, requests
(ya incluidas en el venv del proyecto)
"""

import geopandas as gpd
import numpy as np
import os
import requests
from shapely.geometry import Polygon

# ── Configuración ────────────────────────────────────────────────────────────
OUTPUT_DIR = "data"
os.makedirs(OUTPUT_DIR, exist_ok=True)

# Radio del hexágono en grados ≈ 0.05° lon ≈ ~5 km en Yucatán
# Un radio menor (0.05) crea un panal mucho más denso y detallado.
HEX_RADIUS_DEG = 0.05


# ── 1. Límite de Yucatán ─────────────────────────────────────────────────────
limite_path = os.path.join(OUTPUT_DIR, "yucatan_limite.geojson")

if os.path.exists(limite_path):
    print("Cargando límite de Yucatán desde archivo local...")
    yucatan = gpd.read_file(limite_path)
else:
    print("Descargando límite de Yucatán...")
    url = "https://raw.githubusercontent.com/angelnmara/geojson/master/mexicoHigh.json"
    resp = requests.get(url, timeout=30)
    resp.raise_for_status()
    estados = gpd.GeoDataFrame.from_features(resp.json()["features"])
    yucatan = estados[estados['name'].str.contains('Yucat', case=False, na=False)]
    yucatan = yucatan.set_crs(epsg=4326)
    yucatan[['geometry']].to_file(limite_path, driver='GeoJSON')

yucatan = yucatan.to_crs(epsg=4326)
yuc_union = yucatan.union_all() if hasattr(yucatan, 'union_all') else yucatan.unary_union
print(f"  -> ✓ Límite listo. Bbox: {yuc_union.bounds}")


# ── 2. Generar hexágonos (flat-top) ──────────────────────────────────────────
def hex_polygon(cx, cy, r):
    """Hexágono flat-top centrado en (cx, cy) con radio r (distancia al vértice)."""
    # 0, 60, 120, 180, 240, 300 grados
    angles = np.linspace(0, 2 * np.pi, 7)[:-1]
    xs = cx + r * np.cos(angles)
    ys = cy + r * np.sin(angles)
    return Polygon(zip(xs, ys))


def generate_hex_grid(bounds, radius):
    minx, miny, maxx, maxy = bounds
    # Dimensiones de la celda flat-top
    w = radius * 2          # ancho total
    h = radius * np.sqrt(3)  # alto total (punta a punta)
    dx = w * 0.75           # paso horizontal (columnas)
    dy = h                   # paso vertical (filas)

    hexagons = []
    col = 0
    x = minx - radius
    while x < maxx + radius:
        row = 0
        y_offset = (dy / 2) if col % 2 else 0
        y = miny - radius + y_offset
        while y < maxy + radius:
            hexagons.append(hex_polygon(x, y, radius))
            y += dy
            row += 1
        x += dx
        col += 1
    return hexagons


print("\nGenerando hexágonos...")
bounds = yuc_union.bounds
hexagons = generate_hex_grid(bounds, HEX_RADIUS_DEG)
hexgrid = gpd.GeoDataFrame(geometry=hexagons, crs="EPSG:4326")
hexgrid['hex_id'] = range(len(hexgrid))
print(f"  -> {len(hexgrid)} hexágonos antes de recortar.")

# Recortar a la forma de Yucatán (manteniendo los hexágonos enteros)
hexgrid = hexgrid[hexgrid.intersects(yuc_union)].copy()
# hexgrid['geometry'] = hexgrid.intersection(yuc_union) <- ELIMINADO para mantener panal perfecto
hexgrid = hexgrid.reset_index(drop=True)
hexgrid['hex_id'] = range(len(hexgrid))
print(f"  -> ✓ {len(hexgrid)} hexágonos tocan Yucatán (forma intacta).")


# ── 3. Helper: join espacial + primera coincidencia ──────────────────────────
def pick_label_column(gdf):
    """Elige la primera columna de texto útil (no geometría, no índice)."""
    skip = {'geometry', 'hex_id', 'index_right', 'index_left'}
    for col in gdf.columns:
        if col in skip:
            continue
        if gdf[col].dtype == object:
            return col
    # Si no hay texto, tomar la primera numérica
    for col in gdf.columns:
        if col not in skip and col != 'geometry':
            return col
    return None


def join_layer(hexgrid_in, geojson_path, prefix, cols=None):
    """
    Hace sjoin del GeoJSON al hexgrid.
    - prefix: prefijo para las columnas resultantes (ej. 'cuencas')
    - cols: lista explícita de columnas a extraer (None = auto-detectar)
    Devuelve hexgrid con columnas nuevas prefix_<col>.
    """
    if not os.path.exists(geojson_path):
        print(f"  -> ⚠  No encontrado: {geojson_path}")
        return hexgrid_in

    layer = gpd.read_file(geojson_path)
    if layer.crs and layer.crs.to_epsg() != 4326:
        layer = layer.to_crs(epsg=4326)

    # Seleccionar columnas de interés
    if cols:
        cols_exist = [c for c in cols if c in layer.columns]
    else:
        candidate = pick_label_column(layer)
        cols_exist = [candidate] if candidate else []

    if not cols_exist:
        print(f"  -> ⚠  Sin columnas útiles en {geojson_path}")
        return hexgrid_in

    keep = cols_exist + ['geometry']
    layer_slim = layer[keep].copy()

    # Join espacial; usar centroide del hexágono para mayor velocidad
    hex_centroids = hexgrid_in[['hex_id', 'geometry']].copy()
    hex_centroids['geometry'] = hex_centroids.geometry.centroid

    joined = gpd.sjoin(hex_centroids, layer_slim, how='left', predicate='within')
    # Si el centroide no cae dentro de ningún polígono, probar intersects
    missing = joined[joined[cols_exist[0]].isna()]['hex_id'].tolist()
    if missing:
        missing_hexes = hexgrid_in[hexgrid_in['hex_id'].isin(missing)][['hex_id', 'geometry']]
        joined2 = gpd.sjoin(missing_hexes, layer_slim, how='left', predicate='intersects')
        joined2 = joined2[~joined2['hex_id'].duplicated(keep='first')]
        for c in cols_exist:
            joined.loc[joined['hex_id'].isin(missing), c] = joined2.set_index('hex_id')[c].reindex(
                joined.loc[joined['hex_id'].isin(missing), 'hex_id'].values).values

    # Eliminar duplicados (hexágonos que intersectan varios polígonos)
    joined = joined[~joined['hex_id'].duplicated(keep='first')]

    # Agregar columnas al hexgrid principal
    for c in cols_exist:
        col_name = f"{prefix}_{c.lower()}"
        hexgrid_in = hexgrid_in.merge(
            joined[['hex_id', c]].rename(columns={c: col_name}),
            on='hex_id', how='left'
        )

    n_filled = hexgrid_in[f"{prefix}_{cols_exist[0].lower()}"].notna().sum()
    print(f"  -> ✓ {n_filled} / {len(hexgrid_in)} hexágonos con datos de '{prefix}'")
    return hexgrid_in


# ── 4. Unir cada capa ────────────────────────────────────────────────────────
print("\nUniendo capas al hexgrid...")

hexgrid = join_layer(hexgrid, "data/cuencas_hidrologicas.geojson",
                     prefix="cuencas", cols=["CUENCA"])

hexgrid = join_layer(hexgrid, "data/disponibilidad_acuifero.geojson",
                     prefix="acuifero", cols=["NOM_ACUI"])

hexgrid = join_layer(hexgrid, "data/edafologia.geojson",
                     prefix="edafologia", cols=["SUE1", "DESCRIPCIO"])

hexgrid = join_layer(hexgrid, "data/ugas_poety.geojson",
                     prefix="ugas", cols=["Nombre_uga", "Politica", "clave_uga"])

hexgrid = join_layer(hexgrid, "data/uso_suelo_vegetacion.geojson",
                     prefix="uso_suelo", cols=["DESCRIPCIO"])

# ── 5. Exportar ───────────────────────────────────────────────────────────────
out_path = os.path.join(OUTPUT_DIR, "hexgrid_yucatan.geojson")
# Convertir columnas problemáticas a string para serialización JSON
for col in hexgrid.columns:
    if col == 'geometry':
        continue
    if hexgrid[col].dtype not in ['float64', 'int64', 'object']:
        hexgrid[col] = hexgrid[col].astype(str)

hexgrid.to_file(out_path, driver='GeoJSON')
size_mb = os.path.getsize(out_path) / (1024 * 1024)
print(f"\n✅ Exportado: {out_path}  ({size_mb:.2f} MB,  {len(hexgrid)} hexágonos)")
print("Columnas:", [c for c in hexgrid.columns if c != 'geometry'])
