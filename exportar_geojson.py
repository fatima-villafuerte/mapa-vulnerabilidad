"""
exportar_geojson.py
-------------------
Recorta cada capa shapefile a los límites de Yucatán,
simplifica la geometría para reducir peso y exporta
GeoJSONs listos para servir desde GitHub Pages.

Ejecutar UNA SOLA VEZ localmente:
    python exportar_geojson.py
"""

import geopandas as gpd
import os
import requests

# ── Configuración ──────────────────────────────────────────────────────────────
OUTPUT_DIR = "data"
os.makedirs(OUTPUT_DIR, exist_ok=True)

# Tolerancia de simplificación en grados (~0.001° ≈ 100m; ~0.005° ≈ 500m)
# Aumentar si los archivos siguen siendo muy grandes
SIMPLIFY_TOLERANCE = 0.002

# ── 1. Obtener límite de Yucatán ───────────────────────────────────────────────
print("Descargando límite de Yucatán...")
url_mexico = "https://raw.githubusercontent.com/angelnmara/geojson/master/mexicoHigh.json"
try:
    respuesta = requests.get(url_mexico, timeout=30)
    respuesta.raise_for_status()
    datos_geojson = respuesta.json()
    estados_mexico = gpd.GeoDataFrame.from_features(datos_geojson["features"])
    yucatan_shp = estados_mexico[estados_mexico['name'].str.contains('Yucat', case=False, na=False)]
    yucatan_shp = yucatan_shp.set_crs(epsg=4326)
    print("  -> ✓ Límite de Yucatán obtenido.")
except Exception as e:
    print(f"  -> ❌ Error al descargar Yucatán: {e}")
    exit(1)

# ── 2. Exportar límite de Yucatán ───────────────────────────────────────
yuc_out = os.path.join(OUTPUT_DIR, "yucatan_limite.geojson")
yucatan_shp[['geometry']].to_file(yuc_out, driver="GeoJSON")
print("  -> ✓ Exportado: yucatan_limite.geojson")

# ── 3. Definición de capas ─────────────────────────────────────────────────────
capas = [
    {
        "carpeta": "Cuencas_hidrologicas_que_cuentan_con_reserva",
        "salida":  "cuencas_hidrologicas.geojson",
        "campos":  None,               # None = exportar todos los campos
    },
    {
        "carpeta": "Disponibilidad_de_agua_por_acuifero",
        "salida":  "disponibilidad_acuifero.geojson",
        "campos":  None,
    },
    {
        "carpeta": "Edafologia",
        "salida":  "edafologia.geojson",
        "campos":  ["SUE1", "DESCRIPCIO"],   # sólo los campos necesarios para tooltips
    },
    {
        "carpeta": "UGAS_POETY_2023",
        "salida":  "ugas_poety.geojson",
        "campos":  None,
    },
    {
        "carpeta": "Uso de suelo y vegetación",
        "salida":  "uso_suelo_vegetacion.geojson",
        "campos":  None,
    },
]

# ── 4. Procesar cada capa ──────────────────────────────────────────────────────
for capa in capas:
    carpeta = capa["carpeta"]
    salida  = capa["salida"]
    campos  = capa["campos"]

    shp_file = None
    if os.path.exists(carpeta):
        for f in os.listdir(carpeta):
            if f.endswith(".shp"):
                shp_file = os.path.join(carpeta, f)
                break

    if not shp_file:
        print(f"⚠  No se encontró SHP en '{carpeta}', omitiendo.")
        continue

    print(f"\nProcesando: {carpeta} ...")
    try:
        gdf = gpd.read_file(shp_file)

        # Reproyectar a WGS84
        if gdf.crs is None:
            gdf = gdf.set_crs(epsg=4326)
        elif gdf.crs.to_epsg() != 4326:
            gdf = gdf.to_crs(epsg=4326)

        # Recortar a Yucatán
        gdf_cortado = gpd.clip(gdf, yucatan_shp)

        if gdf_cortado.empty:
            print("  -> ⚠  El SHP no intersecta con Yucatán.")
            continue

        # Seleccionar sólo los campos necesarios
        if campos:
            cols_existentes = [c for c in campos if c in gdf_cortado.columns]
            gdf_cortado = gdf_cortado[cols_existentes + ["geometry"]]

        # Simplificar geometría para reducir tamaño del archivo
        gdf_cortado["geometry"] = gdf_cortado["geometry"].simplify(
            SIMPLIFY_TOLERANCE, preserve_topology=True
        )
        # Eliminar geometrías nulas post-simplificación
        gdf_cortado = gdf_cortado[~gdf_cortado.geometry.is_empty]
        gdf_cortado = gdf_cortado.dropna(subset=["geometry"])

        # Exportar GeoJSON
        ruta_salida = os.path.join(OUTPUT_DIR, salida)
        gdf_cortado.to_file(ruta_salida, driver="GeoJSON")

        tamaño_mb = os.path.getsize(ruta_salida) / (1024 * 1024)
        print(f"  -> ✓ Exportado: {salida}  ({tamaño_mb:.2f} MB,  {len(gdf_cortado)} features)")

        if tamaño_mb > 5:
            print("     ⚠  Archivo mayor a 5 MB. Considera aumentar SIMPLIFY_TOLERANCE.")

    except Exception as e:
        print(f"  -> ❌ Error al procesar '{carpeta}': {e}")

print("\n✅ Proceso completado. GeoJSONs guardados en:", OUTPUT_DIR)
