# 41: Estadísticas públicas y rendimiento de la web

Pedido de Lucas del 16/12/2026: una página pública con las visitas, los replays vistos y un mapa por país, sin dar datos privados (el repo y el sitio son públicos), y avanzar pendientes de web y rendimiento.

## Estadísticas (`/stats`)
- [x] **Qué muestra**, para 7, 30, 90 o 365 días: visitantes, páginas vistas, replays vistos, replays subidos, partidas descargadas y cuentas; visitas por día; mapa y lista de países; dónde se miran los replays; partidas online más vistas (con jugadores); secciones, dispositivo e idioma. Cada gráfico se puede ver como tabla. Con más de 92 días de datos, los gráficos van por semana.
- [x] **Cómo cuenta**: el navegador avisa la *sección* (nunca la dirección de la página) y cada replay que termina de abrir, a `POST /api/visits`. El servidor suma uno a los totales del día (`daily_stats`). Contar desde el navegador deja afuera a casi todos los robots; los que corren JavaScript se descartan por su user agent.
- [x] **Visitantes únicos por día**: marca = HMAC(clave del día + `IP_HASH_SECRET`; dirección, navegador y qué hizo). La clave es al azar, y clave y marcas se borran en la limpieza de cada hora cuando el día (UTC) terminó. Cada marca es distinta según lo que se cuenta, así que tampoco se puede ver qué partidas miró un mismo visitante. Con una copia de la base no alcanza para probar direcciones: falta el secreto.
- [x] **País**: `CF-IPCountry`, solo si el pedido llegó por Cloudflare. Sin base de geolocalización ni pedidos a terceros.
- [x] **Mapa**: `tools/worldmap` dibuja un SVG estático (Natural Earth, proyección Equal Earth) y la página pinta cada país con `<use>`: no hay librería de mapas ni pesa en el JavaScript. Los países muy chicos (Singapur, Malta) son puntos.

### Lo que no se muestra
- Países con menos de 5 visitantes en el período: van sumados en "Otros países", junto con los desconocidos.
- Partidas con menos de 3 vistas, o con un jugador oculto (`HIDDEN_PROFILES`).
- Qué replays subidos se miran: solo cuántos.
- Nada de cada cuenta: solo cuántas hay y su evolución por semana.

### Para tener en cuenta
- "Visitantes" suma los de cada día: alguien que entra tres días cuenta tres veces. Es el precio de no poder reconocerlo.
- Las visitas empiezan de cero con el deploy. Las subidas y descargas anteriores se recuperaron de lo que seguía guardado (la migración las cuenta), así que son un mínimo.
- Los números los manda el navegador: alguien puede inflarlos a mano. Hay un tope por dirección (60 avisos por minuto y 1000 por día) y cada replay cuenta una vez por visitante y día.
- Se guardan dos años de totales.
- En el celular el pie no mostraba ningún enlace (tampoco Privacidad): ahora sí, salvo en el visor. Entre 760 y 960 px la barra de arriba se desbordaba: ahí se ocultan Estadísticas y GitHub, que están en el pie.
