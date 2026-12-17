<!-- coderabbit-ai-generated:v1 -->

# 43 · Revisión de pendientes del 17/12/2026

## Qué quedó hecho

- **Niebla de guerra.** El parser expone `game.shared_exploration`. Con visión compartida, se ve la del equipo desde el inicio; si se desactivó, el visor toma la finalización estimada de Cartografía del jugador elegido. Los JSON anteriores conservan el comportamiento de siempre. Se guarda un punto de control cada 30 s y se acumula lo visto cada 10 s, incluso al volver atrás en el tiempo. El mapa, el minimapa y la selección usan la misma visibilidad.
- **Medición.** `tools/measure/objects.mjs` separa los proyectiles dibujados, y recorre los comandos de cada intervalo una sola vez para medir las murallas. Los tiros dibujados son una estimación visual; el contador del juego no separa proyectiles, edificios ni unidades.
- **Perfiles.** APM por partida y promedio sobre los replays online procesados de la lista cargada, con cantidad de partidas. Se usa el mismo criterio que el visor y se consultan solo los metadatos ya guardados. No se descarga ningún replay para mostrar el perfil. Un replay anterior puede sumar el dato la próxima vez que se actualice; si no hay muestra, no se muestra un promedio.
- **Replay privado.** Se puede pegar el enlace de gestión en una pestaña que ya tiene abierto el mismo replay. El navegador quita el token del fragmento como antes y cancela la consulta anterior al leer el enlace nuevo.
- **Pruebas reproducibles.** Se recuperaron once replays documentados y una partida de build order para el entorno local. Los archivos de replay y sus JSON siguen ignorados por Git. Next.js usa el `AGENTS.md` del repo sin generar otro durante el desarrollo.

## Validación y hallazgos

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:d5d76b46b936a9f6be605aab518e22e2d890468b539440e0f35afa95e514055f -->

La suite del parser, los tests de Node, lint, tipos, el build de Next.js y la API contra Postgres local pasaron. Se construyeron también las tres imágenes de Docker (parser, web y migraciones) en este sandbox después de instalar Buildx. El APM se comprobó con una partida online real en los dos idiomas.

<!-- /coderabbit-ai-generated:v1 -->

En Chromium se probó una subida real, la reproducción con niebla, el enlace privado en la misma pestaña y una ventana de 390 px. Los once replays documentados son save 68.9 y los diez que se inspeccionaron inicialmente tenían visión compartida; el caso sin visión compartida se probó con un replay sintético.

Gitleaks no detectó coincidencias en 147 commits sin merges del historial local. La auditoría npm no dio avisos en producción y dejó dos avisos de desarrollo por debajo del límite de CI. La auditoría Python no dio avisos en las dependencias publicadas; no cubre el código local del parser.

Los tres comandos `DE_107_B` en la muestra se refieren a centros urbanos que existían al empezar. En dos casos hay órdenes de entrenamiento o de punto de reunión cerca; el tercero no tiene otra orden al mismo edificio a ±35 s. No hay evidencia suficiente para asignarles un efecto.

## Asedio: experimento que se descartó

En Arabia (519012025), Black Forest (522595678) y Michi (526965921) se midieron dos maneras de preferir el asedio al asociar IDs. Se mantuvo la asociación anterior porque las dos deterioraron métricas de fidelidad:

| Medición | Base | Orden individual o grupal | Solo orden individual |
|---|---:|---:|---:|
| Bajas a tiempo | 82,2 % | 82,5 % | 81,0 % |
| Posición típica desde el minuto 40 | 6,09 casillas | 6,24 casillas | 6,12 casillas |
| Diferencia típica de stock desde el minuto 40 | 434 | 444 | 443 |

Las órdenes individuales daban una señal útil en un caso sintético, pero no bastó en las partidas reales. Los proyectiles dibujados solo explican una parte pequeña del desfase de objetos en estas partidas.

## Qué queda

| Bloque | Siguiente paso |
|---|---|
| Exactitud del motor | Para `object_totals`, usar intervalos donde las órdenes permiten identificar los candidatos y medir falsos positivos. El número de objetos y la posición siguen abiertos al final de las partidas. Para puntaje, Balística y caza, comparar con el juego en los mismos minutos antes de ajustar. |
| Gráficos y sonido | El extractor necesita los archivos del juego. También falta verificar el rendimiento del visor en un teléfono real y rehacer las capturas y el video; una ventana angosta en Chromium solo comprueba la disposición. |
| Análisis | Los build orders agregados por mapa, civilización y perfil necesitan una forma explícita de agrupar aperturas. El esquema de enlace de escritorio depende del repo de AoE2 Overlay. |
| Infraestructura | Turnstile, Resend, backups, DNS y los controles de GitHub y Dokploy siguen en [Pendientes](../PENDIENTES.md). La revisión local no verifica configuraciones de producción. |
| Parser | Falta un replay de un save distinto de 68.9 y los archivos específicos del reporte de aldeanos a oro. |
