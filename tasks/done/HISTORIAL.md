# Historial

Lo hecho en cada sesión, de lo más nuevo a lo más viejo. Lo que falta está en [`PENDIENTES.md`](../PENDIENTES.md).

## Hecho el 25/12/2026
- **Voces al seleccionar y filas que se deslizan** ([62](./62-voces-y-filas-que-se-deslizan.md)): un clic en una unidad, un animal o un edificio reproduce su sonido del juego; construir y minar se oyen; las filas del puntaje y los paneles se deslizan al cambiar de orden; el panel de selección anda con la partida en pausa. El derrumbe animado de los edificios queda descartado.
- **Sonidos corregidos y orden por puntaje** ([61](./61-sonidos-y-orden-por-puntaje.md)): la oveja encontrada tiene su sonido del juego (no el del monje), las unidades gritan solo cuando su jugador las elimina, y el puntaje, los paneles y el video ordenan los equipos y sus jugadores por puntaje a medida que cambia. Margen sobre las banderitas de edad y el mismo número de equipo en todo el visor.

## Hecho el 24/12/2026
- **Ovejas y animales de pastoreo** ([60](./60-ovejas.md)): pasan al jugador que llega a verlos (a 3 casillas, como en el juego) o que les da una orden, y se pintan de su color; los animales que dan comida caminan y pastan con los gráficos del juego (`tools/sprites/animals.py`).
- **Interfaz más fiel al juego** ([59](./59-interfaz-fiel-al-juego.md)):
  - la barra muestra los aldeanos en cada recurso, los ociosos y el escudo de la edad;
  - el pergamino de abajo lleva el emblema de la civilización elegida;
  - el mapa usa el cursor del juego;
  - el minimapa tiene sus tres modos (color, gris y sin terreno);
  - el panel de selección del juego: un clic en una unidad, un edificio o una mina la marca en el suelo y muestra en el pergamino su retrato, su vida, sus valores (con las investigaciones de su dueño) y qué está haciendo.
- **Ambiente, trabajo y final** ([58](./58-ambiente-trabajo-y-final.md)): de fondo suena el suelo que se ve (pájaros, olas, viento, selva, nieve), los aldeanos a la vista golpean con hacha, pico o martillo, y el jugador elegido oye su victoria o su derrota (resultado online, o lo que dicen los abandonos). Siempre hay un jugador elegido en la lista (de entrada, el dueño de la partida): arriba del mapa van sus recursos, su población y su edad, y la cámara tiene botones para seguirlo, seguir la acción o quedar libre. La interfaz del visor se parece a la del juego, con sus gráficos (`tools/sprites/ui.py`): barra de recursos arriba, botones redondos, los controles abajo en pergamino con el minimapa en su marco (sus huecos prenden el puntaje y pasan por los paneles, que quedan sobre el minimapa sin caja) y el panel lateral plegable. vgmstream quedó instalado para el extractor.
- **Sonidos del juego** ([57](./57-sonidos-del-juego.md)): el visor suena como el juego. Las edades, las maravillas y los abandonos los oyen todos; las caídas, los derrumbes y los golpes, donde se mira; las unidades entrenadas, las obras, las investigaciones y los avisos de ataque, solo con la vista de ese jugador elegida (niebla o cámara). Música y sonidos vienen prendidos y arrancan con el primer clic. Los sonidos se sacan del juego con `tools/music/sounds.py`.
- **Prisma 8** ([56](./56-prisma-8.md)): consultas con `@prisma/orm-postgres`, una migración base en lugar de las 11 viejas y firma automática de la base de producción en el primer despliegue. Los logs ya no muestran los valores que Postgres pone en sus errores.
- **Repaso de pendientes** ([55](./55-repaso-de-pendientes.md)): mergeados #88 y #89 de Dependabot; el enlace del fixture 516585531 baja la copia que esperan los tests; `game-data.json` trae las piedras por tiro de cada mangonel, alcances mínimos y el ataque de los jabalíes; las páginas de murallas, puertas, torres y maravillas del atlas se parten por tipo. Se probaron y descartaron el mordisco del jabalí y las minas como obstáculo: empeoraban las bajas a tiempo.
- **Asedio como en el juego** ([54](./54-asedio.md)): los disparos vuelan y dañan donde caen (área, fuego amigo, saetas que atraviesan, esquivar), el trabuquete se arma y se desarma, alcances mínimos y máximos reales, y arietes pegados a la pared.
- **Recolección según la distancia** ([53](./53-recoleccion-por-distancia-y-celular.md)): lo que junta cada aldeano depende de lo lejos que tiene el depósito, y los que salen hacia un recurso agotado van al más cercano. Recursos inventados por jugador y minuto: 81 → 44.
- **Visor en celular** ([53](./53-recoleccion-por-distancia-y-celular.md)): controles siempre a la vista, distribución propia con el teléfono acostado y sin espacio vacío debajo. También se corrige el visor insertado en tamaños chicos.

## Hecho el 23/12/2026
- **El visor, más parecido al juego** ([48](./48-fidelidad-visual.md)): lomas con pendiente, bordes de terreno irregulares, árboles que caen al talarlos, edificios que arden y que se levantan desde el suelo, granjas por etapa, unidades que caen, pájaros en vuelo y golpes al ritmo de recarga del juego.
- **Mapa de lejos** ([48](./48-fidelidad-visual.md)): en mapas de selva todo el suelo se pintaba como bosque; ahora solo donde hay árboles.
- **Reliquias, comercio, tropas adentro y minimapa** ([49](./49-reliquias-comercio-y-minimapa.md)): el monje lleva la reliquia a la vista, las carretas vuelven cargadas, los edificios con tropas adentro muestran una bandera, el minimapa marca minas, arbustos y reliquias, y lo que está bajo el cursor se marca en el suelo.
- **Recursos iniciales** ([49](./49-reliquias-comercio-y-minimapa.md)): en Nomad y parecidos cada jugador arranca con el costo de un centro urbano de más, y los persas con 100 más; antes ese resto se repartía mal.
- **Unidades separadas** ([50](./50-unidades-separadas.md)): entre el 18 y el 41 % de las tropas se dibujaba encima de otra. Ahora cada una ocupa su lugar, como en el juego. Las piedras levantan polvo donde caen.
- **Gráficos del juego para lo que dibujábamos nosotros** ([51](./51-graficos-del-juego.md)): caída y cuerpo de cada unidad, barcos que se hunden, etapas de obra, puertas abiertas, monje con reliquia y aleteo de los pájaros. El extractor usa mucha menos memoria.
- **Fidelidad del juego** ([52](./52-fidelidad-del-juego.md)): escala, alturas y bordes de terreno exactos según los datos del juego; proyectiles, fuego, humo, banderas, nieve y estelas con sus gráficos; colores de jugador del juego; contorno de lo que queda detrás de un edificio, y el doble de cuadros al caminar, atacar y trabajar.
- **CI**: `mysql2` (llega con Prisma) actualizado por una vulnerabilidad que cortaba el CI, también en `main`.

## Hecho el 22/12/2026
- **Unidades que no caen** ([47](./47-visor-movil-y-sobrevivientes.md)): las que el motor no puede dejar caer todavía quedaban con 1 punto de vida y recibiendo golpes, a veces por minutos. Ahora quedan con un 20 % y los enemigos van por otro. Tiempo con la barra vacía en pie: 11 387 → 181 minutos-unidad en 8 partidas.
- **Barra del visor** ([47](./47-visor-movil-y-sobrevivientes.md)): dos filas, plegable (en celular arranca plegada), ajustes en un panel, panel lateral que se oculta (`B`) y botones de encendido y apagado que se ven distintos cuando están prendidos.

## Hecho el 21/12/2026 (segunda tanda)
- **Parser** ([46](./46-devolucion-del-coach.md)): abren las partidas de los saves 67.2 y 68.0 (faltaban todas las de febrero a septiembre de 2026), las de un jugador y las campañas. Probado con 137 grabaciones locales: antes abrían 45.
- **Visor** ([46](./46-devolucion-del-coach.md)): lo que queda en cada mina al pasar el cursor, ganador de los replays subidos según los abandonos, y menos bajas inventadas cuando no hay peleas. Se probaron y descartaron otras dos mejoras: empeoraban la posición.
- Dependabot: eslint 10.17.0, fflate 0.8.4 y @types/node 22.20.8.

## Hecho el 21/12/2026
- **Cuerpos y escombros en el medidor** ([45](./45-cuerpos-en-el-medidor.md)): `tools/measure/objects.mjs` cuenta lo que dejan los muertos, como el juego. Gran parte del error que mostraba al final de las partidas era de la medición. Se probó conservar a los aldeanos descartados por dudosos y no se incorporó: empeoraba la posición.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:9873a7e4deb177a6814b4e13de04aef5e090c82d24497ac1f0e9233118476c3b -->

## Correcciones de revisión del 17/12/2026

- **Replays guardados:** los errores temporales se reintentan; un fallo definitivo queda registrado aparte de la versión de datos guardados. La base impide que una versión anterior sobrescriba una posterior.
- **Visor:** las unidades eliminadas por daño de área no atacan después de caer en el mismo paso.
- **Docker:** el contexto del parser también excluye los archivos de entorno.

- **Revisión posterior:** los asediadores destruidos por daño de área dejan de atacar en ese paso. Los errores al buscar copias alternativas se reintentan y cada registro de partida tiene una identidad para que una actualización tardía no altere un reemplazo.

- **Reintentos y catálogo:** los fallos de memoria del parser se reintentan y las lecturas del catálogo esperan a que termine una consulta en curso antes de lanzar otra.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:24ee9774a4974a9f0272cb9fdbecd83c3ecea092a5901b1f7f8f416d9978e96c -->

- **Catálogo inmediato:** cada proceso actualiza solo los grupos afectados al guardar, reprocesar o completar los resultados de una partida, sin volver a leer ni agrupar las 5.000 partidas por cada escritura. La consulta completa sigue renovándose cada diez minutos.

- **Carreras de catálogo y resultados:** las escrituras tardías se contrastan después de una recarga; si falla la consulta, se conserva la copia disponible y se reintenta. Los resultados se guardan solo para la misma partida y si no han cambiado desde la lectura.

<!-- /coderabbit-ai-generated:v1 -->

- **Descargas y reintentos:** si una copia falla temporalmente se prueban las otras; el límite de tamaño configurable del parser no impide un intento posterior.

## Hecho el 17/12/2026 (segunda tanda)

<!-- /coderabbit-ai-generated:v1 -->
- **Aperturas registradas** ([44](./44-aperturas-y-visor.md)): perfiles, mapas y civilizaciones comparan las primeras órdenes de construcción y abren el build order de cada ejemplo.
- **Visor y medios** ([44](./44-aperturas-y-visor.md)): menos memoria al asociar IDs, daño cercano de petardos y barcos de demolición, capturas con la orientación actual y herramienta para grabar el navegador.
- **Parser** ([44](./44-aperturas-y-visor.md)): replays 66.3 y 66.6 de prueba, sin versionarlos en el repo.

## Hecho el 17/12/2026
- **Revisión de pendientes** ([43](./43-revision-de-pendientes.md)): niebla conforme a la configuración registrada, medición de proyectiles, evaluación de dos heurísticas de asedio y APM de los replays online procesados. Se recuperaron los fixtures de prueba que faltaban y se corrigió la apertura de enlaces de gestión en la misma pestaña.

## Hecho el 16/12/2026 (segunda tanda)
- **Economía del motor** ([42](./42-economia-y-peleas.md)): recolección y costos según mejoras y civilización, comercio de carretas y barcos, viajes a depositar que rodean edificios y jabalíes que persiguen al aldeano. Pasado el minuto 40, la diferencia típica con los recursos reales baja de 423 a 240. Medidor nuevo: `tools/measure/stock.mjs`.
- **Peleas** ([42](./42-economia-y-peleas.md)): los soldados van a buscar al que les pega desde lejos, la altura cuenta, y las unidades convertidas siguen con su dueño nuevo.

## Hecho el 16/12/2026
- **Estadísticas públicas en `/stats`** ([41](./41-estadisticas-y-rendimiento.md)): visitas, replays vistos, mapa de visitantes por país, partidas más vistas, secciones, dispositivo, idioma, subidas, descargas y cuentas. Medición propia, sin cookies ni terceros, y solo con totales por día.
- **Portada más liviana en celular** ([41](./41-estadisticas-y-rendimiento.md)): la imagen principal aparece en 1,9 s en vez de 3,7 s (red móvil simulada). Lighthouse corre en el CI.
- **Diálogo de video y GIF** ([41](./41-estadisticas-y-rendimiento.md)): se salía de la ventana por la derecha y por arriba; ahora entra siempre. El GIF quedó probado dentro de la web.

## Hecho el 11/12/2026
- **Caminos que abren los onagros** ([40](./40-onagros-y-caminos-en-el-bosque.md)): los onagros mandados a un árbol lo voltean (antes el motor los tomaba por aldeanos talando), también al pelear, y las órdenes de caminar sobre árboles muestran los caminos ya abiertos. Falta reconocer a los entrenados en la partida que solo hacen clic en árboles y nunca atacan el suelo: pueden seguir pareciendo aldeanos.
- **Peleas** ([40](./40-onagros-y-caminos-en-el-bosque.md)): disparar al suelo lastima a los enemigos que están ahí, y cada unidad pelea con su tipo mejorado.

## Hecho el 10/12/2026 (segunda tanda)
- **Onagros que abren el bosque** ([39](./39-onagros-caza-y-granjas.md)): atacar el suelo ahora lleva al asedio a su alcance y dispara ahí; los onagros voltean los árboles de su explosión, como en el juego. Los soldados mandados a un árbol ya no talan.
- **Caza con arco** ([39](./39-onagros-caza-y-granjas.md)): los cazadores bajan al jabalí (y al alce y la morsa de Michi) a flechazos antes de comerlo, con el gráfico del juego, y el animal caído se ve como cadáver. El centro urbano también le dispara, y los aldeanos que salen sobre el punto de reunión van a cazarlo.
- **Granjas que desaparecían** ([39](./39-onagros-caza-y-granjas.md)): la estimación de edificios caídos ya no tumba granjas con gente trabajando, y los que sobran al terminar una granja encolada van a la siguiente.

## Hecho el 10/12/2026
- **Un grupo en formación se junta antes de salir** ([38](./38-formaciones-colas-y-reliquias.md)): toma la forma alrededor de donde está y sale cuando llega el último; los que van adelante quedan en la primera fila.
- **Colas con Shift después de atacar una unidad** ([38](./38-formaciones-colas-y-reliquias.md)): lo encolado espera a que el objetivo caiga; antes el soldado dejaba la pelea enseguida.
- **Reliquias** ([38](./38-formaciones-colas-y-reliquias.md)): los monjes las llevan al monasterio (también con órdenes encoladas), dan oro en el stock estimado, desaparecen del mapa mientras las llevan y se cuentan en la pestaña Resumen.

## Hecho el 09/12/2026 (tercera tanda)
- **Formaciones al paso del más lento y aldeanos con su carga** ([37](./37-formaciones-y-cargas.md)): un grupo en formación camina junto a la velocidad del más lento, y los aldeanos van al punto de depósito con el gráfico del juego cargando lo que juntaron (`tools/sprites/villagers.py`).

## Hecho el 09/12/2026 (segunda tanda)
- **GIF para compartir** ([36](./36-gif-y-ordenes.md)): el diálogo del video ahora también hace GIF animados (sin sonido, 360p o 480p, hasta 30 s), con un codificador propio y sin dependencias nuevas. Funciona aunque el navegador no pueda hacer video.
- **Murallas encoladas con Shift** ([36](./36-gif-y-ordenes.md)): el aldeano termina lo que está construyendo y sigue con la próxima; antes la anterior quedaba en cimientos. Los tramos sin terminar bajan del 48,8 % al 42,4 %.
- **Formaciones, exploración automática y puertas trabadas** ([36](./36-gif-y-ordenes.md)): los grupos llegan en línea, escalonados, en caja o en flanco según lo que eligió el jugador; el explorador en automático recorre el mapa en espiral; una puerta trabada no abre ni para su bando y lleva un candado.

## Hecho el 09/12/2026
- **Proyectiles según quién dispara** ([35](./35-proyectiles-y-puntaje.md)): piedras que giran y dejan sombra (mangoneles, onagros, dromones), rocas grandes (trabuquetes), virotes, balas de cañón con humo, balas de pólvora y fuego. Antes todo el asedio tiraba una bolita negra. Arietes y monjes ya no disparan.
- **Puntaje sobre el mapa** ([35](./35-proyectiles-y-puntaje.md)), abajo a la derecha como en el juego, con el promedio de cada equipo. Prendido por defecto, se oculta con el botón "Puntaje" o la tecla P. También sale en el video.
- **Trabuquetes** que se pliegan y despliegan a pedido, y **monjes** que caminan hasta el herido más cercano que ven ([35](./35-proyectiles-y-puntaje.md)).

## Hecho el 08/12/2026 (cuarta tanda)
- **Mapas de agua** ([34](./34-mapas-de-agua.md)): los barcos se ven con su casco y sus velas (antes, como milicias) y no salen del agua. Los transportes llevan gente, los pesqueros pescan y los barcos pelean solos.
- **Tocones y escombros** ([34](./34-mapas-de-agua.md)): duran lo que en el juego (3 minutos y 1 minuto) o hasta que se construye encima.
- **Comisión de los tributos** según Acuñación y Banca.

## Hecho el 08/12/2026 (tercera tanda)
- **Abrir una partida larga** ([33](./33-motor-rapido-y-ordenes.md)): el motor tarda la mitad y ya no congela la página: simula en tandas y muestra una barra de avance.
- **Órdenes que faltaban** ([33](./33-motor-rapido-y-ordenes.md)): cancelar de a 5 con Shift (antes salían unidades que nunca existieron), aldeanos que van a depositar cuando se lo piden y trabuquetes desplegados al disparar.
- **ELO en los replays subidos**, sacado del propio replay.

## Hecho el 08/12/2026 (segunda tanda)
- **Datos del replay que no se leían** ([32](./32-datos-sin-leer.md)): el dibujo exacto de cada árbol, mina y casa, la cámara de quien grabó, los ELO, los puntos de reunión de varios edificios, los aldeanos que se refugian y las unidades que salen de a una de un edificio. De 100 a 200 árboles fantasma por partida ya no están.
- **En el visor**: acantilados, plantas y tocones del juego, bengalas en el mapa y el minimapa, y la cámara "Lo que miraba…", también para el video.
- **IDs mejor vinculados**: los nacimientos que contó el juego dicen cuándo se creó cada unidad. A menos de 10 s del momento real, el 88 % (antes 59 %).

## Hecho el 08/12/2026
- **Edificios como obstáculos** ([31](./31-edificios-y-resultados.md)): las unidades rodean edificios y acantilados, las puertas abren solo para su bando y los árboles talados abren paso. Caminando a través de un edificio queda el 0,7 % (antes 12,7 %).
- **% de victorias** por civilización y por mapa, y **partidas destacadas** de ELO alto en la portada ([31](./31-edificios-y-resultados.md)). El resultado de cada partida se guarda al abrirla.

## Hecho el 07/12/2026
- **Unidades encimadas** ([30](./30-unidades-encimadas.md)): en las peleas cada unidad ocupa el lugar que tiene en el juego y rodea al objetivo. De las que atacan quietas, encima de otra queda el 0,4 % (antes 39 %).
- **Bajas contadas por el juego** ([29](./29-peleas-y-bajas.md)): los cuerpos que cuenta cada `sync` dicen cuántas unidades perdió cada jugador y cuándo. Las muertes del motor siguen esa cuenta: a tiempo el 87 % (antes 33 %). Los edificios de una base arrasada también caen.
- **Peleas** ([29](./29-peleas-y-bajas.md)): al caer su objetivo las unidades siguen con el próximo, atacar a un enemigo sin ID conocido ya no es caminar, el asedio dispara solo y cada unidad pelea a su alcance.
- **Datos exactos en los `sync`** ([28](./28-datos-exactos-del-juego.md)): identificados cinco números más por jugador (cantidad de objetos, suma de tipos, de IDs y de posiciones, y recursos que llevan). El parser los da en `object_totals`, y `tools/measure/objects.mjs` mide el motor contra ellos.
- **Murallas como en el juego** ([28](./28-datos-exactos-del-juego.md)): forma de las diagonales, sin tramos sobre árboles, minas o edificios, y en su casilla (estaban media corridas). Cantidad exacta de tramos en 38 de 43 intervalos medidos (antes 22). Una muralla trazada donde un edificio ya había caído por asedio tampoco deja un hueco.

## Hecho el 06/12/2026 (tercera tanda)
- **Páginas por mapa y por civilización** ([10](./10-seo-y-redes.md)): `/maps`, `/maps/<mapa>`, `/civs` y `/civs/<civ>`, con cantidad, duración mediana, lo más jugado y las últimas partidas guardadas, sin nombres de jugadores. Salen de las últimas 5000 partidas, con 10 minutos de caché. Con menos de 3 partidas no van al sitemap y llevan `noindex`.
- **Imágenes de vista previa** ([10](./10-seo-y-redes.md)): la partida muestra su minimapa (terreno y comienzos, `src/lib/minimap.ts`) y el jugador, sus civilizaciones más jugadas.
- **Revisión de seguridad de las cuentas** ([11](./11-apertura-publica.md), [13](./13-cuentas.md)): hecha sobre sesiones, permisos, límites, favoritos, seguidos y avisos. Lo que se corrigió: los límites cuentan IPv6 por /64; los intentos de subida que fallan también cuentan (3 por cada subida permitida); muchas direcciones juntas ya no reinician los límites de todos; volver a entrar cierra la sesión anterior del navegador; un perfil oculto no se puede vincular ni trae avisos, y tampoco se abre escribiendo su número con ceros adelante; dos cuentas no pueden quedarse con el mismo replay a la vez.
- **CLI del parser**: avisa `error [memory_limit]` cuando no alcanza la memoria.
- **`PRUEBAS.md` eliminado**: ya no se lleva la lista de pruebas a mano. Los planes terminados lo siguen nombrando.

## Hecho el 06/12/2026 (segunda tanda)
- **Curación en el visor**: las barras de vida ahora también suben. Con los números del juego (`game-data.json`): adentro de un edificio (centro urbano y torres 0,1/s, castillo 0,2/s, monasterio 1,5/s; Medicina herbal ×6), al lado de un monje quieto (2,5/s), regeneración propia (Berserker, bonus de civilización) y aldeanos que reparan edificios (12,5/s), asedio y barcos (la cuarta parte). Estimado: cuánto suma cada aldeano de más (la mitad) y a qué distancia cura solo un monje (4 casillas). No se modela lo que cuesta reparar ni que el monje camine hasta el herido. Medido en 6 partidas: 192 unidades y edificios recuperan vida, y el motor tarda lo mismo.
- **Centros urbanos con vida y ataque**: el terminado (109) no estaba en `game-data.json`, así que los del comienzo no perdían vida ni hacían daño con sus flechas. Cambia poco quién muere; las muertes que el motor estima y una orden posterior desmiente no bajaron (de 1435 a unas 1470 en las 6 partidas).
- **Tapires y carpinchos**: el 03/12 quedaron con nombre y comida, pero el tapir no estaba en la lista de los que se atraen de a uno ni el carpincho en la de los que se arrean.
- **Build order más de guía** ([27](./27-build-order-y-overlay.md)): cada paso dice de qué a qué pasan los aldeanos ("3 nuevos a madera, 5 de ovejas a caza") y cuándo se atrae un jabalí. También en lo que se exporta a AoE2 Overlay (son notas: el formato no cambia).
- **Paneles configurables** ([18](./18-visores-de-partida.md)): el engranaje del panel elige qué pestañas se ven y en qué orden, y un modo compacto sin nombres (en celulares, por defecto). Se guarda en el navegador y vale para el video.
- **Límites por visitante detrás de Cloudflare** ([11](./11-apertura-publica.md)): la web está detrás de Cloudflare y los límites por IP contaban la dirección que ve el proxy, la de Cloudflare: muchos visitantes podían compartir un límite. `src/lib/clientIp.ts` usa `CF-Connecting-IP` solo si el pedido viene de sus rangos publicados.
- **Tests de la API** ([13](./13-cuentas.md)): seguir y vincular jugadores, avisos, búsqueda y descarga de partidas, con Microsoft y aoe2companion falsos.
- **Despliegue más cerrado** ([11](./11-apertura-publica.md)): `parser` y `web` con sistema de archivos de solo lectura, sin capacidades ni escalada de privilegios y con `healthcheck`; tope de memoria por proceso del parser (448 MB; un replay grande usa unos 165); HSTS de 180 días; los errores de Prisma van al log sin los datos de la consulta; CodeQL en GitHub Actions. Probado en contenedores locales con esas restricciones, sin construir las imágenes.
- **Limpieza de `tasks/`**: los planes 10, 11, 13 y 27 pasaron a `done/`; lo abierto quedó en `PENDIENTES.md` y `PRUEBAS.md`, y lo hecho, en este archivo.

## Hecho el 06/12/2026
- **Tests de la API en el CI** ([13](./13-cuentas.md)): `npm run test:api` levanta el build contra un Postgres de prueba, con un parser falso y sin salida a internet. 20 tests: subida y sus límites, replay privado igual a uno inexistente, vencimiento y limpieza, cuentas, sesiones, pedidos desde otro sitio, reclamo de replays, favoritos y borrado de cuenta; también las direcciones de partidas, el visor insertado y las guías.
- **Direcciones legibles** ([10](./10-seo-y-redes.md)): `/m/522595678-black-forest-4v4`. Los enlaces viejos redirigen y conservan el momento.
- **Visor para insertar en otros sitios** ([10](./10-seo-y-redes.md)): `/embed/m/<id>`, con el código en el menú Compartir. Es lo único que se puede poner en un `<iframe>`.
- **Guías** ([10](./10-seo-y-redes.md)): `/guides`, tres guías cortas en español e inglés.
- El menú Compartir ya no se corta contra el borde derecho.

## Hecho el 05/12/2026
- **Build order paso a paso** ([27](./27-build-order-y-overlay.md)): pestaña "Build order" en el panel del visor con la apertura de cada jugador, un paso cada 15, 30 o 60 s o por aldeano: aldeanos por tarea (estimado), lo que cambió y las órdenes agrupadas (exactas); la hora salta a ese momento y el paso actual se resalta. Cálculo en `buildOrder.js` (`buildOrderSteps`), con tests.
- **Exportar a AoE2 Overlay**: "Abrir en AoE2 Overlay" manda la apertura (hasta Feudal, Castillos o un minuto) a la página de importación del overlay, comprimida en el fragmento del link; también copiar o descargar el JSON en el formato de la comunidad. Del lado del overlay, la rama `feat/importar-desde-replays` agrega `/estrategias/importar`.

## Hecho el 03/12/2026
- **Órdenes con Shift**: el parser lee si `MOVE`, `ORDER` y `BUILD` se dieron con Shift (`queued: true`, un byte que `mgz` salteaba; ver el [README del parser](../../services/parser/README.md)). En el motor (`#holdQueued`, `unit.shiftQueue`): un aldeano que construye y tiene una orden encolada la hace cuando termina (casa y después árboles), un aldeano que encola varias casas las construye una tras otra (las siguientes quedan como cimientos hasta que llega), un tramo de camino encolado sale cuando termina el anterior, y el asedio que encola varios edificios pasa al siguiente cuando cae el primero (la regla del asalto ya no adelanta esos). Medido: de los aldeanos con "construir y después Shift", seguían construyendo 5 s después 19 de 72 antes y 69 ahora (en `522595678`, 16 → 142 de 144); los edificios a los que no iba nadie bajaron de 145 a 48, de 98 a 24 y de 91 a 6 en tres partidas, sin cambiar lo que tarda el motor. Las partidas online guardadas se vuelven a parsear al abrirlas (`MATCH_PARSER_REVISION` 4); los replays subidos antes no traen el dato y siguen como antes (la regla de los 3 s entre construcciones).
- **Barras de vida**, como en el juego: sobre las unidades y edificios que perdieron vida en las peleas que estima el motor (`Replay.healthAt`, `health` en `stateAt`), y sobre los edificios en obra. Selector "Vida" en la barra del visor (heridos, todos o ninguno), tecla `H`, guardado en el navegador y también en el video; el tooltip muestra el % (estimado). Nada se cura todavía: monjes, regeneración y la guarnición quedan en **Peleas**.
- **Animales que desaparecían antes de tiempo** (reporte de la partida `525175086`): los cazadores que terminan su animal ya no se pasan solos a uno que el jugador nombra en una orden más de 10 s después (lo lleva a casa o manda a alguien a comerlo entonces), y ese animal tampoco se pudre mientras (`#laterUse`, `LATER_USE_MS`). Medido en 6 partidas: de 94 animales que el motor sacaba antes de que una orden los use a 27, y esos por segundos, no minutos (en `525175086`: de 16 a 2; un cerdo se comía a las 2:55 y el jugador lo arreaba a las 6:17 y lo comía a las 10:57).
- **Tapir, carpincho, guanaco y serpiente** (animales nuevos sin nombre en aocref): el tapir es un jabalí (75 de vida, ataca, 340 de comida) pero el motor no lo reconocía y los cazadores iban solos al siguiente tapir vivo. Nombres en el parser (`reference.py`) y en `LEGEND_FIXES` para las partidas ya guardadas; el carpincho se arrea como las ovejas.

## Hecho el 02/12/2026
- **`/p/<id>` y `/m/<id>` desde el servidor** ([10](./10-seo-y-redes.md)): la página del jugador llega con el perfil, los rankings, lo que más juega y las últimas 20 partidas en el HTML (las fechas se escriben en el navegador, con su zona horaria). La de la partida llega con el mapa, la descripción y los jugadores con enlace a su perfil, que se ven mientras carga el visor. Si aoe2companion falla al armarla, el navegador la pide como antes.
- **CI**: `npm audit` fallaba por un aviso crítico de `cross-spawn` (≤ 7.0.6, vía Prisma y ESLint); el lockfile sube a 7.1.2, y `typescript-eslint` a 8.74 por un aviso moderado de `minimatch`.
- **Castillos y torres contra edificios**: el que su jugador manda a tirarle a un edificio enemigo (con vida en los datos del juego) le saca vida con sus flechas, las de la guarnición incluidas, hasta que cae o recibe otra orden (`#orderShooters`, `#autoFight`); las flechas se dibujan hasta entonces, no solo 25 s. Medido en `522846419` y `522363603`: hay 8 y 0 órdenes así, todas de castillos sobre murallas, y no cambia cuántos edificios caen (116 y 59) ni lo que tarda el motor: el jugador cambia de muralla cada uno o dos segundos y esas murallas ya caían por la regla del asalto (castillo sobre muralla). Se nota con órdenes largas sobre casas, torres o centros urbanos.

## Hecho el 30/11/2026
- **Chat y avisos sobre el mapa**, como en el juego: abajo a la izquierda, arriba del minimapa, cada línea con la hora, la muestra de color y el nombre del jugador; lo que escriben (con "(equipo)" si fue al equipo), cuando cada uno llega a una edad (exacto con los avisos del juego, estimado sin ellos) y cuando abandona. Cada línea dura unos 10 s reales a cualquier velocidad y se desvanece. Botón "Chat" y tecla `C`, guardado en el navegador; si está prendido sale también en el video. Cálculo en `notices.js` (`messageFeed`, `visibleFeed`, `feedWindow`), con tests.
- **Planes cerrados**: 08 (experiencia de juego), 18 (visores) y 26 (vida y muertes) pasaron a [`done/`](./); lo abierto está en esta lista.

## Hecho el 26/11/2026
- **Vida de los edificios**: caen cuando sus atacantes les sacan la vida, con la armadura del juego; la regla del asalto queda de respaldo ([26](./26-vida-y-muertes.md)).
- **Flechas con guarnición**: cada unidad adentro de un castillo, torre o centro urbano suma una flecha.
- **Perfiles ocultos** a pedido del jugador (`HIDDEN_PROFILES`, ver [DEPLOY](../../docs/DEPLOY.md)): sin página, búsqueda, vista previa, sitemap ni seguidores; sus partidas siguen. La página de privacidad explica cómo pedirlo.
- **APM del momento** en la pestaña Resumen del panel ([18](./18-visores-de-partida.md)).
- **Lo que más juega cada jugador** en su perfil: civilizaciones y mapas con partidas y % de victorias, sobre las partidas cargadas.

## Hecho el 25/11/2026
- **Limpieza de `tasks/`**: 14 planes con poco pendiente pasaron a `done/`; lo abierto quedó en esta lista y las pruebas en `PRUEBAS.md` (eliminado el 06/12/2026).
- **Mejoras del juego en la niebla y los viajes**: `game-data.json` trae ahora los efectos de visión, velocidad y carga, la clase de los edificios y lo que carga cada aldeano (los cazadores, 35). `Replay.attributeAt` los aplica: con Guardia y Patrulla del pueblo las torres y edificios ven más lejos, las edades suben la visión de exploradores y puestos, y con Carretilla y Carro de mano los aldeanos cargan más y caminan más rápido al depositar.
- **Descripción de las partidas** para buscadores y redes: mapa, modo, tamaño, duración, jugadores con ELO y ganadores ([10](./10-seo-y-redes.md)).
- **Velocidad con mejoras**: las unidades caminan con su velocidad del momento, con las mejoras de su jugador y los bonus de su civilización (Carretilla, Carro de mano, Crianza, Escuderos...) y la de su tipo mejorado.
- **Puntajes estimados**: pestaña "Puntaje" en el panel (militar, economía, tecnología y sociedad) ([18](./18-visores-de-partida.md)).
- **Jugadores en el sitemap** ([10](./10-seo-y-redes.md)).
- **Cimientos planificados** para todos los edificios: ya estaba desde el plan 21 (la obra arranca cuando llega el primer constructor).
- **Licencias de las dependencias** revisadas y registradas en [LEGAL](../../docs/LEGAL.md) ([11](./11-apertura-publica.md)).

## Antes del 25/11/2026
Lo hecho en cada sesión está en su plan:
- 22/11/2026: vida y muertes ([26](./26-vida-y-muertes.md)); bosques, flechas y soldados ([25](./25-bosques-flechas-y-soldados.md)); mapa explorado y video ([24](./24-niebla-viajes-y-video.md)).
- 21/11/2026: niebla, viajes a depositar y video ([24](./24-niebla-viajes-y-video.md)).
- 20/11/2026: recursos por tipo, cancelaciones y población ([23](./23-recursos-cancelaciones-y-exactitud.md)).
- 19/11/2026: puertas, abandonos y pestañas ([22](./22-puertas-abandonos-y-pestanas.md)).
- 18/11/2026: recorridos, constructores y paneles ([21](./21-recorridos-constructores-y-paneles.md)); mejoras de unidades y visor ([20](./20-aldeanos-parados-y-visor.md)).
- 16/11/2026: unidades que faltan y edificios destruidos ([19](./19-unidades-y-edificios-destruidos.md)).
- 13/11/2026: murallas, jabalíes y granjas ([17](./17-murallas-jabalies-granjas.md)).
- 12/11/2026: exportar a video ([05](./05-video.md)), música, parser cerrado ([01](./01-parser.md)), plan de la web cerrado ([03](./03-web.md)).
- 11/11/2026: orientación, chat e IA ([15](./15-orientacion-chat-y-herramientas.md)); animales e IDs ([16](./16-animales-ids-y-video.md)); Next 16 ([12](./12-next-16.md)); favoritos ([13](./13-cuentas.md)).
- 10/11/2026: calidad gráfica y celulares ([14](./14-calidad-grafica.md)).
- 09/11/2026: cuentas ([13](./13-cuentas.md)).
- Antes: preparación, parser, prototipo, web, análisis, comunidad, diseño y partidas online ([`done/`](./)).
