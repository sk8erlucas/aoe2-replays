<!-- coderabbit-ai-generated:v1 -->

# 44 · Aperturas, memoria del visor y capturas

## Aperturas registradas

Los perfiles y las páginas por mapa y civilización muestran las combinaciones más frecuentes entre las aperturas observadas. Cada muestra toma los primeros tres tipos distintos de edificios clave pedidos por un jugador humano, en partidas con la opción de edad inicial por defecto. Cuenta hasta pulsar Castillos, abandonar o llegar a 15 minutos. Las órdenes son lo que consta en el archivo: no aseguran que haya terminado la obra. Al elegir una combinación se abre el ejemplo más reciente, en la pestaña de build order y con el jugador seleccionado.

La serie se guarda en los metadatos de los replays públicos al importarlos o actualizarlos. Las páginas no descomprimen una partida ni descargan replays para calcular el resumen. La caché local del catálogo se invalida tras un guardado exitoso; el caché sigue siendo propio de cada proceso. Los resultados por mapa y civilización agrupan secuencias sin nombres de jugadores.

## Motor

- La asociación de IDs guarda dos filas de puntuación y un byte por decisión. La parte que crece con el producto de IDs por unidades usa aproximadamente un cuarto de la memoria anterior. Se conservan el redondeo y los desempates. En 519012025, 522595678 y 526965921 coincidieron las huellas de asociaciones, trayectorias, construcciones y stock. No se constató una reducción uniforme del tiempo total.
- El golpe de un petardo o barco de demolición también daña a enemigos dentro del radio de los datos del juego. Para un edificio se mide hasta su borde. Respeta las órdenes futuras, el control de bajas y el daño directo no se repite. No se estima fuego amigo. En Nomad 524507233 y Arabia 519012025 los medidores de objetos, bajas, posición y stock no mostraron cambios agregados; los casos del radio, la vida del blanco, quién queda fuera y cuándo no detona se cubren con pruebas sintéticas.

## Medios y parser

- Se renovaron las capturas del sitio, documentación e imagen para redes con una partida anonimizada. Las insignias de recursos del build order usan sprites de los atlas existentes. [Herramientas de capturas y video](../../tools/previews/README.md) queda en el repo y reproduce las variantes.
- Los replays 66.3 y 66.6 publicados por mgz se parsearon completos y tienen pruebas que se activan si el archivo está en `fixtures/`; no se guardan los replays en Git. Sigue pendiente verificar el primer save posterior a 68.9.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:3c822a5cd0942cbf5fdc62600d0d5cb290fee630115c78d7f8e84f18093fd574 -->

## Docker

Los archivos locales `.env` y `.env.*` se excluyeron del contexto de Docker. Antes, Next.js detectaba el archivo de desarrollo durante el build del contenedor. La imagen nueva construye sin ese archivo y recibe configuración al arrancar. Se comprobó que el usuario del contenedor lee los recursos de la web y que la imagen no trae archivos `.env`.

## Qué sigue abierto

<!-- /coderabbit-ai-generated:v1 -->

[Pendientes](../PENDIENTES.md) sigue siendo el inventario: quedan inferencias y comparaciones que requieren evidencia del juego, gráficos que dependen de una instalación de AoE2, colas con Shift después de recolectar, el enlace nativo al overlay y configuraciones para servicios externos. Los avisos de seguridad de dependencias y requisitos de despliegue se siguen comprobando en CI. La imagen para redes del sitio se actualizó; subirla a la configuración de GitHub sigue siendo una acción del repositorio publicado.
