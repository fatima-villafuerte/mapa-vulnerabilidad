import geopandas as gpd
import folium
import os
import requests

# 1. Obtener la geometría de Yucatán
print("Descargando geometría de Yucatán...")
url_mexico = "https://raw.githubusercontent.com/angelnmara/geojson/master/mexicoHigh.json"

try:
    respuesta = requests.get(url_mexico)
    respuesta.raise_for_status() 
    datos_geojson = respuesta.json()
    estados_mexico = gpd.GeoDataFrame.from_features(datos_geojson["features"])
    yucatan_shp = estados_mexico[estados_mexico['name'].str.contains('Yucat', case=False, na=False)]
    yucatan_shp = yucatan_shp.set_crs(epsg=4326)
except Exception as e:
    print(f"❌ Error al descargar el límite de Yucatán: {e}")
    exit()

# 2. Inicializar el mapa interactivo
m = folium.Map(location=[20.8, -89.0], zoom_start=8, control_scale=True)

# 3. Diccionarios de colores
# Colores generales para las capas de un solo color
colores_generales = {
    "Cuencas_hidrolOgicas_que_cuentan_con_reserva": "#1f78b4",
    "Disponibilidad_de_agua_por_acuifero": "#a6cee3",
    "UGAS_POETY_2023": "#dfc27d",
    "Uso de suelo y vegetación": "#33a02c"
}

# Diccionario ESPECÍFICO extraído de tu imagen para Edafología
colores_edafologia = {
    'A': '#A5F2A5', 'B': '#FFB300', 'C': '#7B3F3E', 'E': '#A39000',
    'G': '#FFC4FF', 'H': '#F4A27A', 'I': '#767676', 'J': '#C7F6FF',
    'K': '#FFA500', 'L': '#C0FF00', 'N': '#006E72', 'O': '#009CA6',
    'Q': '#CC00CC', 'R': '#CD7A8D', 'S': '#F0FFFF', 'T': '#FFA3FF',
    'U': '#FF00FF', 'V': '#FFBCA1', 'W': '#C4BA00', 'X': '#FF7F00',
    'Y': '#FFFF00', 'Z': '#FFFFD4'
}

# 4. Procesar cada capa y cortarla
carpetas = [
    "Cuencas_hidrolOgicas_que_cuentan_con_reserva",
    "Disponibilidad_de_agua_por_acuifero",
    "Edafologia",
    "UGAS_POETY_2023",
    "Uso de suelo y vegetación"
]

for carpeta in carpetas:
    shp_file = None
    if os.path.exists(carpeta):
        for file in os.listdir(carpeta):
            if file.endswith('.shp'):
                shp_file = os.path.join(carpeta, file)
                break
                
    if shp_file:
        print(f"Procesando: {carpeta}...")
        try:
            gdf = gpd.read_file(shp_file)
            
            if gdf.crs != "EPSG:4326":
                gdf = gdf.to_crs(epsg=4326)
                
            gdf_cortado = gpd.clip(gdf, yucatan_shp)
            
            if not gdf_cortado.empty:
                nombre_capa = carpeta.replace("_", " ")
                
                # --- LÓGICA ESPECIAL PARA EDAFOLOGÍA ---
                if carpeta == "Edafologia":
                    # Definimos cómo se pintará cada polígono basado en la columna SUE1
                    def estilo_edafologia(feature):
                        # Extraemos la letra de la columna SUE1 (si es null, usamos string vacío)
                        clave = str(feature['properties'].get('SUE1', '')).strip()
                        # Tomamos la primera letra por si acaso viene como "A " o "A1"
                        letra = clave[:1].upper() if clave else ''
                        # Buscamos el color en el diccionario, si no existe lo pintamos gris claro
                        color_asignado = colores_edafologia.get(letra, '#d3d3d3')
                        
                        return {
                            'fillColor': color_asignado,
                            'color': 'black',
                            'weight': 0.5,
                            'fillOpacity': 0.8
                        }
                    
                    folium.GeoJson(
                        gdf_cortado,
                        name=nombre_capa,
                        style_function=estilo_edafologia,
                        # Agregamos tooltips (etiquetas al pasar el mouse)
                        tooltip=folium.GeoJsonTooltip(
                            fields=['SUE1', 'DESCRIPCIO'], 
                            aliases=['Clave Suelo:', 'Descripción:'],
                            localize=True
                        )
                    ).add_to(m)
                    print(f"  -> ✓ Capa '{nombre_capa}' agregada con colores categorizados.")
                
                # --- LÓGICA PARA LAS DEMÁS CAPAS ---
                else:
                    color_hex = colores_generales.get(carpeta, '#cccccc')
                    folium.GeoJson(
                        gdf_cortado,
                        name=nombre_capa,
                        tooltip=nombre_capa,
                        style_function=lambda feature, c=color_hex: {
                            'fillColor': c,
                            'color': 'black',
                            'weight': 1,
                            'fillOpacity': 0.6
                        }
                    ).add_to(m)
                    print(f"  -> ✓ Capa '{nombre_capa}' agregada con éxito.")
            else:
                print(f"  -> ⚠ Advertencia: El SHP en {carpeta} no intersecta con Yucatán.")
        except Exception as e:
            print(f"  -> ❌ Error al procesar {carpeta}: {e}")
    else:
        print(f"⚠ No se encontró la carpeta '{carpeta}' o no contiene un archivo .shp válido.")

# 5. Añadir el control de capas y guardar
folium.LayerControl().add_to(m)

nombre_salida = "mapa_yucatan_final.html"
m.save(nombre_salida)
print(f"\n¡Proceso finalizado! Se ha creado el archivo: {nombre_salida}")