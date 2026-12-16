# 41: Estadísticas públicas y rendimiento de la web

Pedido de Lucas del 16/12/2026: una página pública con las visitas, los replays vistos y un mapa por país, sin dar datos privados (el repo y el sitio son públicos), y avanzar pendientes de web y rendimiento.

## Estadísticas (`/stats`)
- [x] **Qué muestra**, para 7, 30, 90 o 365 días: visitantes, páginas vistas, replays vistos, replays subidos, partidas descargadas y cuentas; visitas por día; mapa y lista de países; dónde se miran los replays; partidas online más vistas (con jugadores); secciones, dispositivo e idioma. Cada gráfico se puede ver como tabla. Con más de 92 días de datos, los gráficos van por semana.
- [x] **Cómo cuenta**: el navegador avisa la *sección* (nunca la dirección de la página) y cada partida online que termina de abrir, a `POST /api/visits`. Los replays subidos los cuenta el servidor al entregar sus datos, después del control de acceso: si los avisara el navegador, el total público delataría si existe un replay privado. El servidor suma uno a los totales del día (`daily_stats`). Contar desde el navegador deja afuera a casi todos los robots; los que corren JavaScript se descartan por su user agent. Los topes de visitas tienen su propia memoria, aparte de la de los intentos de login: muchas direcciones a la vez no pueden borrar esos.
- [x] **Visitantes únicos por día**: marca = HMAC(clave del día; qué hizo, dirección y navegador). La clave es al azar, cambia cada día (UTC) y vive solo en la memoria de la web: no llega a la base ni a los backups, y sin ella las marcas no dicen nada. Cada marca es distinta según lo que se cuenta, así que tampoco se puede ver qué partidas miró un mismo visitante. Las marcas se borran en la limpieza de cada hora cuando el día terminó. La marca y los totales se guardan en una sola sentencia.
- [x] **País**: `CF-IPCountry`, solo si el pedido llegó por Cloudflare. Sin base de geolocalización ni pedidos a terceros.
- [x] **Mapa**: `tools/worldmap` dibuja un SVG estático (Natural Earth, proyección Equal Earth) y la página pinta cada país con `<use>`: no hay librería de mapas ni pesa en el JavaScript. Los países muy chicos (Singapur, Malta) son puntos.

### Lo que no se muestra
- Países con menos de 5 visitantes en el período, o que nunca llegaron a 3 direcciones distintas en un mismo día (5 visitas en días distintos pueden ser una sola persona): van sumados en "Otros países", junto con los desconocidos.
- Partidas con menos de 3 vistas, o con un jugador oculto (`HIDDEN_PROFILES`).
- Qué replays subidos se miran: solo cuántos.
- Nada de cada cuenta: solo cuántas hay y su evolución por semana.

### Para tener en cuenta
- "Visitantes" suma los de cada día: alguien que entra tres días cuenta tres veces. Es el precio de no poder reconocerlo.
- Las visitas empiezan de cero con el deploy. Las subidas y descargas anteriores se recuperaron de lo que seguía guardado (la migración las cuenta), así que son un mínimo.
- Los números los manda el navegador: alguien puede inflarlos a mano. Hay un tope por dirección (60 avisos por minuto y 1000 por día), otro para todo el sitio (1200 por minuto; lo que pasa de ahí no se cuenta) y cada replay cuenta una vez por visitante y día. Los países y el ranking de partidas cuentan direcciones, no navegadores, porque el nombre del navegador se cambia fácil. Quien use muchas direcciones igual puede inflarlos: son una referencia, no una auditoría.
- Un deploy o reinicio cambia la clave: quien vuelve ese mismo día cuenta de nuevo. Eso no alcanza para nombrar un país: las 3 direcciones se cuentan por separado con cada clave (`country_run`). Con más de una instancia de la web habría que compartirla.
- Se guardan dos años de totales.
- En el celular el pie no mostraba ningún enlace (tampoco Privacidad): ahora sí, salvo en el visor. Entre 760 y 960 px la barra de arriba se desbordaba: ahí se ocultan Estadísticas y GitHub, que están en el pie.

## Rendimiento
- [x] **Portada en celular**. Medida con Lighthouse 13.8 (celular y red simulados, en esta máquina):

| | Antes | Ahora |
|---|---|---|
| Puntaje de rendimiento | 86 | 99 a 100 |
| Imagen principal visible (LCP) | 3,7 s | 1,9 s |
| Bloqueo del hilo principal | 230 ms | 30 a 100 ms |
| Peso de la página | 994 KB | 591 KB |

  - El arte de la portada tenía una versión de 960 px que no se usaba: `next/image` no escribe los tamaños con el optimizador apagado. `SizedImage` los escribe a mano, también para las capturas (copias de 720 px).
  - La portada cargaba el motor entero del visor solo por `formatTime`: ahora está en `packages/viewer/src/time.js` y el paquete declara `sideEffects: false`, así que cada página lleva solo lo que usa. Un módulo del paquete que haga algo al importarse rompería eso.
  - Las imágenes previas del video demo pasaron de 1280 a 960 px (la mitad de peso).
- [x] **Lighthouse en el CI** (`apps/web/lighthouserc.json`): portada, `/stats`, `/maps` y una guía, tres corridas cada una. Cortan el CI la accesibilidad, las buenas prácticas y el SEO por debajo de 95, los saltos de diseño, un LCP de más de 3,5 s y más de 900 KB por página; el puntaje de rendimiento solo avisa, porque varía con la máquina. Los informes no se suben a ningún lado.
- [x] **El visor tiene su región principal** (`role="main"`) para lectores de pantalla.

## Diálogo del GIF dentro de la web
- [x] Probado en Chrome con `519012025` (10:00 a 11:20 a 16×): GIF de 640×360, 50 cuadros y 2,8 MB en unos 2 s. El tope de 30 s bloquea el botón y cancelar no deja nada.
- [x] **Corregido**: el diálogo (también el de video) colgaba de su botón y, con la ventana a 1280 px, se salía por la derecha y por arriba. Ahora cuelga de la barra entera y su alto se ajusta a la ventana.
