# Fase 8: Experiencia de juego

Objetivo: que ver un replay se sienta **lo más parecido posible a mirar la partida en el juego**: cada edificio y unidad con su aspecto real (por civilización y edad), animaciones, recursos que se agotan, interfaz de espectador. Se hace por etapas; cada una tiene que dejar el visor mejor que antes.

> 30/11/2026: cerrado. Quedan las granjas con el gráfico del juego y los sonidos (bancos de Wwise), en [`PENDIENTES.md`](../PENDIENTES.md). El chat y los avisos de edad sobre el mapa, como en el juego, están desde el 30/11/2026.

## Límite que no cambia
El replay guarda **solo las órdenes de los jugadores**. El juego vuelve a simular todo con su motor, que es cerrado. Todo lo que mostramos más allá de las órdenes (por dónde camina una unidad, cuánto recolectó, quién ganó un combate) es una **estimación**. La meta es que la estimación se vea y se sienta como el juego, y marcar en la interfaz lo que es aproximado.

## Gráficos: dos caminos
| Camino | Qué es | Distribución | Estado legal |
|---|---|---|---|
| **A. Sprites propios** | Arte propio que imita el estilo del juego (isométrico, misma escala y proporciones, paleta parecida) | Va en el repo y en la web, MIT/CC | Seguro |
| **B. Gráficos del juego del usuario** | El navegador lee los archivos de gráficos de **la instalación del propio usuario** (por ejemplo `resources/_common/drs/graphics/*.sld`) y los decodifica localmente. Nosotros no subimos ni servimos esos archivos | No se distribuyen: cada usuario usa su copia | A confirmar con las [reglas de contenido de Microsoft](../../docs/LEGAL.md) |

**Decisión (27/10/2026):** se usan **los gráficos del juego** bajo las Game Content Usage Rules (ver `docs/LEGAL.md`). Falta elegir cómo llegan al navegador:
- **B1. Extraídos y servidos por nosotros**: un script convierte los sprites del juego (SLD) a atlas PNG/WebP una vez y la web los sirve. Funciona para todos, pesa en el servidor (hay que elegir solo lo necesario).
- **B2. Desde la instalación del usuario**: el navegador los lee de la carpeta del juego. No pesa en el servidor, pero solo funciona en Chrome/Edge y para quien tenga el juego.

Elegido: **B1** con un subconjunto (edificios y unidades principales, por arquitectura), y las formas propias actuales como respaldo mientras cargan.

## Etapas

### Etapa 1: base (hecha)
- [x] Vista isométrica 2:1 con relieve
- [x] Cámara cercana con seguimiento, minimapa
- [x] Formas simples: edificios con techo, granjas planas, unidades, árboles, oro, piedra, bayas
- [x] Recursos que se agotan: árboles talados (dejan tocón), minas y bayas agotadas, según las órdenes de recolección

### Etapa 3: gráficos del juego (camino B)
- [x] Resolver lo legal (decidido: Game Content Usage Rules)
- [x] Elegir B1 (servidos) o B2 (instalación del usuario): **B1**
- [x] Extractor (`tools/sprites`, Python): leer los `.sld` de `resources/_common/drs/graphics` (la instalación de desarrollo tiene 7.797 archivos, 8,5 GB), decodificar sus capas (color DXT1, sombra, máscara de color de jugador) y exportar cuadros
- [x] Subconjunto inicial: 19 edificios por civilización y edad (incluido el centro urbano por partes), aldeanos, explorador y unidades comunes (quietos y caminando), árboles, minas, arbustos, reliquias y animales
- [x] Animaciones de trabajo de los aldeanos: talar, minar oro y piedra, recolectar bayas y construir (y caminar con la herramienta), según la actividad que estima el motor
- [x] Granjeros: quien construye una granja la trabaja hasta su próxima orden (como en el juego); las granjas se dibujan debajo de las unidades
- [x] Caza, pastoreo y ataque (estimados): una orden sobre un animal es caza o pastoreo si la da un aldeano; sobre una unidad o edificio de otro equipo, un ataque de duración fija (`ATTACK_HOLD_MS`, el replay no dice quién ganó). Animaciones de cazador, pastor y ataque de cada unidad
- [x] Ayudar a construir: una orden sobre un edificio propio sin terminar; los edificios puestos durante la partida se identifican por el punto donde se hizo clic
- [~] Muertes en combate: no están en el replay. Hoy se estiman sin datos de vida ni daño: cae la unidad mandada a pelear (o a terreno enemigo) que no recibe más órdenes, la que sobra por el límite de población y todo lo de quien abandona. Falta: estimar con vida y daño de los datos del juego
- [x] Granjas con la textura de granja del juego
- [x] Terreno con las texturas del juego (`tools/sprites/terrain.py`): proyectadas en isométrico, en bloques cacheados a la resolución del zoom; de lejos, los bosques con color de copa porque los árboles no se dibujan
- [x] Transiciones suaves entre terrenos (cada terreno se repinta con una máscara difuminada; el juego usa máscaras por vecinos en `terrain/blends`, que quedarían más fieles) y agua que se mueve con el tiempo de juego
- [x] Generar atlas WebP + JSON (cuadros, anclas, 8 direcciones) en `apps/web/public/sprites/`, registrados en `CREDITS.md`
- [x] Teñir con el color del jugador usando la máscara (en el navegador, por color)
- [x] Cargar los atlas en `render.js` (`SpriteSet`, carga por página) con las formas actuales como respaldo
- [x] Muros con su forma según los tramos vecinos (diagonales, horizontal, vertical, pilar)
- [x] Edificios y unidades borrados por su dueño (`DELETE`): desaparecen y los edificios dejan escombros del juego
- [~] Edificios destruidos en combate (no están en el replay): estimados desde el 16/11/2026 ([19](./19-unidades-y-edificios-destruidos.md)). Falta: puertas abiertas/cerradas
- [x] Centro urbano armado con sus anexos en el eje correcto (también resolvía las piezas negras del sudeste asiático)
- [x] Puertas sobre muros: reemplazan los tramos que ocupan
- [x] Todos los edificios construibles del juego (puertas, trampas de peces, edificios únicos); los gráficos contenedores incluyen su propio gráfico (arreglaba la herrería de varias civilizaciones)
- [ ] Granjas: usan otro formato de gráfico (no SLD); hoy se dibujan planas
- [x] Unidades militares: el motor vincula los edificios construidos durante la partida con los IDs que usan las colas (según dónde se entrena cada unidad, del archivo de datos del juego), así las unidades salen del edificio correcto con su tipo, tiempo de entrenamiento y velocidad reales
- [x] Líneas militares completas, asedio, monjes y barcos en los sprites; las unidades únicas usan el sprite de una unidad común de su clase
- [x] Sprites propios de las unidades únicas de cada civilización (todas las unidades entrenables, 8 direcciones y menos cuadros fuera de las 45 comunes)
- Camino B2 (descartado por ahora, se eligió B1): leer los gráficos de la instalación del usuario con la File System Access API, decodificar en un Web Worker con caché en IndexedDB e interruptor "gráficos propios / de mi juego". El formato SLD ya lo resuelve `tools/sprites`.

### Etapa 4: simulación más fiel
- [x] Actualizar el home con imágenes del nuevo motor gráfico (capturas rehechas el 30/10/2026)
- [x] Recorridos alrededor de obstáculos (18/11/2026): A* en la grilla de tiles, sin pisar el agua y rodeando bosques; barcos solo por agua. Falta: edificios, acantilados y árboles talados ([21](./21-recorridos-constructores-y-paneles.md))
- [x] Viajes a depositar recursos (21/11/2026, [24](./24-niebla-viajes-y-video.md)): el aldeano junta una carga y la lleva al campamento, molino o centro urbano más cercano, y vuelve. Solo cómo se ve: lo juntado ya cuenta esas caminatas
- [x] Recolección con más fuentes: punto de reunión en recursos, órdenes a granjas, caza y pastoreo. Desde el 21/11/2026 lo que trae cada animal, árbol, mina y arbusto sale del juego (`gaia` en `game-data.json`: jabalina 300, alce 380...) y se reconocen los arbustos de ananá y las gallinas
- [~] Usar la cola de producción real: las investigaciones ocupan la cola del edificio y las colas con varios edificios elegidos se reparten entre ellos (16/11/2026). Las cancelaciones sí están en el replay y se aplican desde el 20/11/2026 ([23](./23-recursos-cancelaciones-y-exactitud.md)), con la cola de 15 y la población
- [x] Mejoras de unidades (18/11/2026): al terminar una investigación las unidades cambian de tipo (Lancero → Piquero → Alabardero), con el tiempo de investigación del juego ([20](./20-aldeanos-parados-y-visor.md))
- [x] Edificios: tiempo de construcción según cantidad de constructores (16/11/2026): n aldeanos construyen a (n + 2) / 3 la velocidad de uno, como en el juego; cada uno suma desde que recibe la orden. No se descuentan los que se van a otra cosa
- [x] Destrucción de edificios y muerte de unidades cuando hay evidencia: `DELETE`, muertes estimadas de unidades y edificios arrasados o con cimientos encima (16/11/2026, [19](./19-unidades-y-edificios-destruidos.md))
- [x] Revisar `DE_TRANSFORM` y `GAME` con partidas completas: `GAME` son comandos internos al inicio (16 y 19, uno de cada por jugador) y `DE_TRANSFORM` llega en ráfagas sobre el mismo objeto; ninguno es una orden del jugador (fuera del APM y del contexto para IA). Detener (`STOP`) frena a la unidad; seguir y guardia la llevan hasta el objetivo; ataque en movimiento y patrulla, hasta el punto

### Etapa 5: interfaz de espectador
- [~] Barra de jugadores como la del juego: el panel de jugadores (`V`) ya tiene recursos (total exacto), población, edad, ejército y aldeanos ([22](./22-puertas-abandonos-y-pestanas.md), [23](./23-recursos-cancelaciones-y-exactitud.md)). Falta el puntaje
- [~] Panel de producción: qué está entrenando/investigando cada uno. Hechas las investigaciones en curso del jugador seguido y los aldeanos por tarea (18/11/2026, [21](./21-recorridos-constructores-y-paneles.md))
- [x] Banderas de avance de edad en la línea de tiempo: una por jugador y edad en la llegada estimada (`Replay.ageMarks()`), apiladas en filas cuando se superponen; clic para ir a ese momento
- [x] Niebla de guerra opcional por jugador (21/11/2026, [24](./24-niebla-viajes-y-video.md)): selector "Niebla" en la barra; lo que veía ese jugador y su equipo con la visión de cada unidad y edificio del juego. Negro lo nunca visto, oscuro lo ya visto; los enemigos fuera de la vista no se dibujan (tampoco en el minimapa)
- [x] **Música de fondo** (12/11/2026): botón "♪ Música" en la barra del visor (`MusicControl.tsx`) con seis pistas del juego en orden aleatorio, volumen guardado en el navegador; no arranca sola y los archivos (`public/music`, AAC 96 kbps, ~3 MB cada uno) se bajan recién al activarla. Extraídas con [`tools/music`](../../tools/music). Plan original:
  - Pistas de la banda sonora del juego (bajo las Game Content Usage Rules, registradas en `CREDITS.md`) o música libre como alternativa.
  - Que **no arranque sola** (los navegadores bloquean el audio automático y molesta): botón de música en la barra de controles, con volumen y silencio recordados en el navegador.
  - Pistas en archivos comprimidos (Opus/OGG o MP3, ~128 kbps) cargadas solo al activar la música; lista que pasa de una pista a otra.
  - Opcional: pistas según la civilización del jugador seguido o el momento de la partida.
- [ ] Sonidos del juego (efectos: construir, avanzar de edad, chat) con el mismo control de volumen. Los efectos están en bancos de Wwise (`.bnk`/`.wem`): hace falta una herramienta para extraerlos, como `tools/music`
- [x] Atajos de teclado para el espectador (botón `?` en la barra, o la tecla `?`): espacio, ← → (Mayús: 30 s), Inicio/Fin, `[` `]` velocidad, `+` `−`, WASD, `F` cámara automática, `1`–`8` seguir jugador, `M` mapa completo. No se activan escribiendo ni con Ctrl/Alt

## Cómo se integra
`packages/viewer/src/render.js` separa cámara y dibujo. Los métodos `#drawBuilding`, `#drawUnit`, `#drawResource`, `#drawStump` y la capa de terreno se reemplazan por versiones con sprites sin tocar la cámara, el motor ni el análisis.
