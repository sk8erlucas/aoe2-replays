# sprites

Extrae los gráficos de Age of Empires II: DE a atlas WebP + `manifest.json` para el visor (`apps/web/public/sprites/`). Hace falta tener el juego instalado; el resultado se commitea, así que solo se corre cuando cambia la lista de gráficos o una actualización del juego.

```sh
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt     # Linux/macOS: .venv/bin/python
.venv/Scripts/python extract.py --game "C:/Program Files (x86)/Steam/steamapps/common/AoE2DE" --out ../../apps/web/public/sprites
.venv/Scripts/python terrain.py --game "C:/Program Files (x86)/Steam/steamapps/common/AoE2DE" --out ../../apps/web/public/sprites
```

## Cómo funciona
- [`sld.py`](sld.py) decodifica los `.sld` de DE (bloques BC1 para color, BC4 para sombra y máscara de color de jugador). Formato: [documentación de openage](https://github.com/SFTtech/openage/blob/master/doc/media/sld-files.md), con dos correcciones comprobadas: los bits de capas se cuentan desde el más significativo (capa principal = `0x01`) y el quinto campo de la cabecera es su tamaño (16 o 14 bytes).
- [`extract.py`](extract.py) lee el archivo de datos del juego (`empires2_x2_p1.dat`, con [genieutils-py](https://github.com/SiegeEngineers/genieutils-py)) para saber qué gráfico usa cada civilización:
  - edificios por edad, siguiendo los efectos "mejorar unidad" de Feudal, Castillos e Imperial (cada civilización tiene su arquitectura);
  - centro urbano armado con sus partes (anexos) y desplazamientos;
  - aldeanos, explorador y unidades comunes: quieto (16 direcciones) y caminando (8 cuadros por dirección);
  - oficios de los aldeanos (`villagers` en el manifiesto), por sexo: trabajando, caminando con la herramienta y caminando con la carga (`carry`; los mineros de oro y de piedra llevan cada uno la suya, los constructores no cargan nada);
  - barcos: el casco (16 direcciones) y aparte las velas de cada arquitectura (`sails`, con su lugar en `sailAt`); muchas velas existen solo en la mitad de las direcciones;
  - peces: la animación del salto (`fish` en el manifiesto), con cuadros vacíos entre un salto y otro;
  - árboles, tocones, minas, arbustos, plantas y acantilados con todos sus cuadros, en el orden en que los numera el replay (`variant`), los 3 dibujos de cada casa, reliquias y animales.
- [`gaia.py`](gaia.py) actualiza solo los objetos del mapa (sin los animales) y las casas sobre lo que ya generó `extract.py`: unos 7 minutos en vez de 1,5 h. Mismos argumentos.
- [`ships.py`](ships.py) hace lo mismo con los barcos y los peces (unos 5 minutos). [`villagers.py`](villagers.py), con los oficios de los aldeanos (unos 5 minutos). Las tres usan [`merge.py`](merge.py), que conserva las páginas de todo lo demás.
- [`terrain.py`](terrain.py) pasa las texturas de terreno (`resources/_common/terrain/textures/2x/*.dds`, 128 texeles por lado de tile) a WebP de 32 texeles por tile en `terrain/`, y escribe `terrain.json` con qué textura usa cada ID de terreno (campo `name_2` del archivo de datos), cada cuántos tiles se repite y su color promedio. El visor proyecta la textura en isométrico y baja solo las que usa el mapa.
- [`gamedata.py`](gamedata.py) escribe `game-data.json`, los números que usa el motor del visor en vez de estimarlos: dónde y en cuánto se entrena cada unidad, su velocidad y el lugar que ocupa (`r`, en casillas desde el centro) (los trabuquetes son tipo 80 como los edificios, pero se entrenan en el castillo), tamaño y tiempo de construcción de cada edificio, tiempo y lugar de cada investigación y qué unidades mejora ("mejorar unidad": Lancero → Piquero), y el nombre en inglés de esas unidades mejoradas, de la tabla de textos del juego (las órdenes de un replay siempre nombran la unidad base). También los números de combate (vida, ataques y armaduras por clase, recarga, alcance, puntería) y los efectos que los cambian: los de cada investigación y los bonus de cada civilización (sus tecnologías ocultas, con la edad que esperan), para estimar cuándo mueren las unidades. Esos efectos incluyen también visión, velocidad y carga (Guardia del pueblo, Carretilla...), y se exporta la clase de cada edificio y cuánto carga cada aldeano según su tarea (`carry`), para la niebla y los viajes a depositar; y la curación: regeneración (`regen`, por minuto), adentro de un edificio (`heal`, por segundo) y la de los monjes (`heals`, por segundo); y cuántas casillas ocupan los acantilados, árboles y arbustos (`solid`), para los recorridos. Lo llama `extract.py`; para actualizar solo este archivo (unos segundos): `.venv/Scripts/python gamedata.py --game "<carpeta del juego>" --out ../../apps/web/public/sprites`.
- [`techicons.py`](techicons.py) arma `tech-icons.webp` (atlas de 48 px por ícono) y `tech-icons.json` con los íconos de las investigaciones (`widgetui/textures/ingame/tech/NNN_*.dds`, donde NNN es el `icon_id` de cada investigación en el archivo de datos; las edades usan `icons/age-N.png`). Los usa el panel de investigaciones del visor: `.venv/Scripts/python techicons.py --game "<carpeta del juego>" --out ../../apps/web/public/sprites`.
- `manifest.json` lleva las páginas, los cuadros, Gaia y los aldeanos; lo de cada civilización (edificios por edad, unidades, escombros) va en `civs/<id>.json`, y el visor baja solo las civilizaciones de la partida.
- Recorta, escala (0,75 → tiles de 64 px como el zoom cercano del visor) y empaqueta en páginas de hasta 4096 px. La máscara de color de jugador va en una imagen aparte (`*-mask.webp`) que el visor tiñe con el color de cada jugador.
- Las páginas de edificios van por arquitectura y edad (`b-west-age2`, `b-west-rubble`...): en pantalla un jugador muestra todos sus edificios en la misma edad, así que el navegador decodifica solo esa página. Antes había una página por arquitectura con todas las edades, de ~50 MB una vez decodificada, y eso no entraba en la memoria de un celular.
- Cada página se guarda también a media resolución en `low/` (lista `pagesLow` del manifiesto, mismas coordenadas divididas por 2). El visor las usa en calidad Media y Baja: un cuarto de la memoria.

El arte es de Microsoft, usado bajo las Game Content Usage Rules (ver `docs/LEGAL.md`). genieutils-py es LGPL-3.0 y solo se usa en esta herramienta, no se distribuye con la web.
