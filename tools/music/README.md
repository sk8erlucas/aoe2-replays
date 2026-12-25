# tools/music

Saca la música de partida y los sonidos de una instalación de Age of Empires II: DE para los botones "Música" y "Sonidos" del visor (`apps/web/public/music` y `apps/web/public/sounds`). Igual que `tools/sprites`, necesita el juego instalado y no se incluye en la web.

El audio del juego está en paquetes de Wwise (`wwise/*.pck`). Las pistas de música son los `.wem` más grandes de `Base.pck` (~4 MB, 4–5 minutos), en Wwise Opus (códec `0x3041`): paquetes Opus pegados uno tras otro, con sus tamaños en el bloque `seek`. `wem2ogg.py` los envuelve en Ogg Opus sin recomprimir, y ffmpeg los pasa a AAC (lo reproduce cualquier navegador). Sin dependencias: Python y ffmpeg.

```sh
GAME="C:/Program Files (x86)/Steam/steamapps/common/AoE2DE"
python pck.py "$GAME/wwise/Base.pck" 20                 # los archivos más grandes
python extract.py "$GAME/wwise/Base.pck" out/wem 3000000
python wem2ogg.py out/wem/253623142.wem out/253623142.ogg
ffmpeg -i out/253623142.ogg -c:a aac -b:a 96k -movflags +faststart -map_metadata -1 ../../apps/web/public/music/track-01.m4a
```

Los IDs no dicen el nombre de la pista; se eligieron por duración y volumen (arrancan con música desde el primer segundo). Las pistas son © Microsoft, usadas bajo las Game Content Usage Rules: registrar cualquier archivo nuevo en `apps/web/public/images/CREDITS.md`.

Pistas actuales: `track-01` ← 253623142, `02` ← 156706476, `03` ← 897910924, `04` ← 903478877, `05` ← 434677469, `06` ← 255716020.

## Sonidos

`sounds.py` arma `apps/web/public/sounds`: cinco archivos AAC con muchos sonidos pegados (`ui`, `units`, `combat`, `voices` y `ambience`; uno por pedido, y cada sonido en una posición conocida) y `sounds.json`, que dice dónde empieza cada uno y qué evento corresponde a cada unidad, edificio y aviso de la interfaz.

- **Qué suena para cada cosa**: el archivo de datos del juego (`empires2_x2_p1.dat`) trae los eventos de Wwise de cada unidad (al entrenarla, el de su gráfico de ataque, el de su gráfico de muerte y el de seleccionarla) y de cada edificio (al terminarlo, al derrumbarse y al seleccionarlo). Son iguales para todas las civilizaciones: el idioma de las voces lo resuelve Wwise adentro.
- **El trabajo de los aldeanos**: el sonido del gráfico de trabajo de cada oficio (leñador, minero, constructor, cazador) y cuánto dura ese gráfico (1,5 s en todos): un golpe por vuelta. Los de minar y construir están grabados mucho más bajo que el hacha: se suben hasta su mismo pico (`WORK_PEAK`). Agricultores y recolectoras no tienen.
- **El ambiente** (`forest`, `plains`, `jungle`, `Ocean`, `lake`, `Desert`, `Snow`) y la victoria y la derrota (`play_victory`, `play_defeat`) también salieron por su nombre.
- **Los avisos de la interfaz** (edad, investigación, ataque, maravillas...) no están en ese archivo. El ID de un evento de Wwise es el hash FNV-1 de su nombre en minúsculas, y los nombres (`Play_Age_Up`, `Play_Technology_Researched`, `Play_Under_Attack`...) aparecieron probando con fuerza bruta los identificadores del ejecutable del juego y de `widgetui/*.json`.
- **Del evento al audio**: `bank.py` lee los bancos de Wwise (versión 172) y sigue Evento → Acción "Play" → Sonido o contenedor → `.wem`. La mayoría está embebida en el banco y en Wwise Vorbis (`0xFFFF`), que `wem2ogg.py` no sabe convertir: se decodifica con [vgmstream](https://github.com/vgmstream/vgmstream) (licencia ISC, herramienta aparte, no se incluye en el repo ni en la web).
- **Tamaño**: hasta 3 variantes de cada golpe y caída (2,5 s como mucho), 2 de cada entrenamiento y obra (3 s), 3 de cada selección (3 s), una de cada aviso (6 s) y 6 de cada ambiente (10 s, a 32 kbps); se recorta el silencio y se pasa a AAC mono de 48 kbps. Hoy: ~4,3 MB entre los cinco (el ambiente, 1 MB, se baja último).

```sh
# vgmstream: bajar vgmstream-win64.zip de sus releases (r2168 o más nuevo), descomprimirlo en una carpeta
# propia (por ejemplo %LOCALAPPDATA%\Programs\vgmstream) y agregarla al PATH; si no, pasar --vgmstream
../sprites/.venv/Scripts/python sounds.py   # Linux/macOS: ../sprites/.venv/bin/python
```

Necesita el entorno de `tools/sprites` (genieutils-py, para leer el archivo de datos), ffmpeg y `apps/web/public/sprites/game-data.json` (qué unidades y edificios conoce el visor). Qué sonido se oye cuándo, y quién lo oye, lo decide el visor (`packages/viewer/src/sounds.js`).
