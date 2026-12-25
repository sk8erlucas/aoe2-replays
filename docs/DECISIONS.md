# Decisiones y preguntas abiertas

## Decididas
- Nombre: **AoE2 Replays**.
- Objetivo: herramienta de análisis (visor + estadísticas + build orders).
- Procesamiento: parseo en servidor, visor en el navegador.
- Servidores: más de uno, separados por responsabilidad (ver `ARCHITECTURE.md`): web Next.js y parser en Python.
- Licencia: MIT.
- Stack web: Next.js + Postgres + Prisma.
- Replays subidos con cuenta (cuando exista "Mis replays"): no expiran mientras exista la cuenta, con un tope de 200 por cuenta. Se borran con la cuenta. Decidido el 09/11/2026.
- Partidas online: se borran a los 90 días de la última vez que alguien las miró. Si se vuelve a abrir una y Microsoft todavía la tiene, se descarga de nuevo. Decidido el 09/11/2026.
- Correo transaccional (recuperar la contraseña, verificar el email): **Resend**.
- Cuentas con email y contraseña propias (scrypt y sesiones en Postgres), sin Auth.js: decidido el 09/11/2026 para que funcionen sin claves de terceros. Ver [`tasks/done/13-cuentas.md`](../tasks/done/13-cuentas.md).
- Replays privados; se comparten solo si el enlace se hace público.
- Se guarda solo el JSON del parser comprimido con gzip (~230 KB para el replay de ejemplo, frente a 2,7 MB sin comprimir), nunca el `.aoe2record`. Metadatos (mapa, jugadores, duración) en columnas para listar.
- Replays anónimos: vencen a los 30 días (`REPLAY_TTL_DAYS`) y pesan hasta 30 MB. Confirmado el 19/11/2026.
- Límite provisional: 20 subidas por IP por hora; la IP se guarda solo como HMAC.
- La cuenta no es obligatoria para subir.
- Sin planes de pago. **Sin publicidad** (19/11/2026, confirmado el 20/11/2026): las reglas de Microsoft para contenido de fans limitan el uso comercial. Se puede sumar un enlace de donaciones más adelante.
- Primero un prototipo con gráficos simples; mejora continua.
- Código abierto; cada pull request se evalúa antes de aceptarse.
- Monorepo (un solo repo con `apps/`, `services/`, `packages/`), con un contenedor por servicio. Se despliegan por separado aunque compartan repo; el contrato JSON y sus tipos quedan versionados juntos.
- Repo privado mientras se desarrolla.
- Diseño de la web: **pergamino ilustrado** (papel, tinta, Cinzel + Montserrat, botones de bronce). Guía en `docs/DESIGN.md`. El mapa del visor no sigue esa estética: apunta a parecerse al juego.
- Experiencia del visor: simular la partida lo más parecido posible al juego, por etapas (`tasks/done/08-experiencia-de-juego.md`). Se usan los gráficos y el arte del juego bajo las Game Content Usage Rules de Microsoft (ver `docs/LEGAL.md`). Los sprites se extraen una vez del juego y los sirve la web (opción B1).
- Contexto para IA: el visor ofrece la partida como texto para pegar en una IA (resumen ~15 mil tokens o completo), en lugar del JSON crudo, que es casi todo mapa y objetos de Gaia.
- Partidas online (hecho): buscar jugadores con aoe2companion y reproducir sus partidas descargando el replay de Microsoft (`tasks/done/09-partidas-online.md`). Se guardan una vez por número de partida y son públicas; los replays subidos a mano siguen privados.
- Parser: se sigue con `mgz` parcheado; `aoe2rec` (Rust) queda descartado (12/11/2026). Anda con todos los replays probados (4v4, partida completa y 1v1 en el build 188329) y mantener dos parsers duplicaría el trabajo con cada versión del juego. Se reconsidera solo si se quiere parsear en el navegador (WASM).
- Portada con hero (arte oficial del juego), cómo funciona, subida, funciones y preguntas frecuentes.
- Partidas online guardadas con un parser anterior (`MATCH_PARSER_REVISION` en `apps/web/src/lib/matches.ts`) se vuelven a bajar de Microsoft y a procesar solas al abrirlas, mientras Microsoft tenga el replay. Decidido el 19/11/2026 para que las viejas tengan los recursos reales.
- Nombre: queda **AoE2 Replays**, con el aviso de "no afiliado" siempre visible (Lucas, 20/11/2026).
- Repo público pronto: README público, `CONTRIBUTING.md`, sin replays ni datos personales en los archivos.
- Estadísticas de visitas propias y públicas en `/stats`, sin cookies ni servicios de terceros (Plausible y Umami quedan descartados): vistas y visitantes únicos por día, con una clave que cambia cada día y no se guarda; los países con pocos visitantes (menos de 5 en el período, o menos de 3 en su mejor día) van juntos en "Otros países". Decidido el 16/12/2026 (Lucas). Ver [`tasks/done/41-estadisticas-y-rendimiento.md`](../tasks/done/41-estadisticas-y-rendimiento.md).
- **Sin derrumbe animado de los edificios** (Lucas, 25/12/2026): no suma lo suficiente para lo que cuesta (los gráficos pesan 3,4 GB en el juego y habría que elegir cuáles). Quedan los escombros, el polvo y el sonido.

## Abiertas
- ¿Idiomas de la web: español, inglés o ambos?
- ¿Dónde se aloja el repo (GitHub personal o una organización)?
- ¿Dominio y hosting definitivos?
