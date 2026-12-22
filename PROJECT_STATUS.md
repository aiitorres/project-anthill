# PROJECT_STATUS

_Última actualización: 2026-12-22 · Fase actual: **1 completada** · Próxima: **Fase 2**_

## Roadmap por fases

| Fase | Contenido | Estado |
|---|---|---|
| **1. Núcleo + forrajeo** | Motor determinista, mundo, feromonas, obreras con FSM, metabolismo, mortalidad, renovación de alimento, estadísticas, UI de superficie | ✅ Completada |
| **2. Reina y ciclo de vida** | Reina (puesta según reservas), huevo → larva → pupa → adulta, nodrizas, exploradoras, asignación de castas según las necesidades de la colonia, nacimientos y estado de la reina en la UI | ⏭ Siguiente |
| **3. Hormiguero subterráneo** | Rejilla subterránea, excavación por obreras, túneles, cámara real, cámaras de cría, almacenes, cámaras de descanso, zona de residuos (cadáveres), vista subterránea | Pendiente |
| **4. Ecosistema dinámico** | Ciclo día/noche, estaciones, clima (la lluvia borra feromonas; la temperatura afecta a la evaporación y la actividad), vegetación que produce alimento, agua | Pendiente |
| **5. Amenazas** | Depredadores, soldados, feromona de alarma, evasión de amenazas, colonias rivales con territorio y combate | Pendiente |
| **6. UI y estadísticas avanzadas** | Zoom y desplazamiento, historial extendido, registro de eventos, guardar y cargar partida (serialización), exportar datos | Pendiente |
| **7. Escala y rendimiento** | Rejilla espacial, simulación en un Web Worker, presupuestos de rendimiento, comprobación de tipos en CI | Pendiente |

## ✅ Funcionalidades terminadas (Fase 1)

**Núcleo**
- RNG con semilla (mulberry32) y estado serializable; simulación 100 % determinista.
- Bus de eventos tipado; pipeline de sistemas con orden fijo.
- Configuración centralizada (`src/sim/config.ts`).

**Ecosistema**
- Mundo en rejilla con rocas generadas proceduralmente y un nido despejado.
- Alimento por celda, **limitado** (tope `maxWorldFood`) y **renovable** (cada `foodSpawnInterval` ticks aparece un parche si hay menos comida que el tope).
- Feromonas `home` y `food` con depósito, tope por celda, **evaporación** exponencial y **difusión** que no atraviesa rocas; incluye un multiplicador ambiental preparado para el clima.

**Hormigas (casta obrera)**
- Atributos: id, edad, esperanza de vida individual, salud, energía, hambre, rol, estado, posición, rumbo, objetivo, carga y capacidad, memoria de reservas.
- FSM: `explore → collect → return → explore`, con interrupciones por necesidad (`rest`, `goHomeToEat`).
- Seguimiento de rastros con 3 sensores, detección directa de comida cercana y rastro con gradiente (`trailBudget`).
- Regreso al nido por integración de camino; el rastro solo ayuda cuando apunta hacia el nido.
- Rodeo de obstáculos (sondeo de direcciones con lado preferido y temporizador de rodeo).
- Alimentación desde las reservas del nido, la propia carga o directamente en la fuente.
- Metabolismo: hambre, gasto de energía, daño por inanición y regeneración.
- Mortalidad por inanición y por vejez; al morir, la carga cae al suelo.

**Estadísticas**
- Historial acotado que se compacta al llenarse sin perder el principio de la partida.
- Muestras: población, castas, actividad, reservas, comida en el mundo, entregas, nacimientos y muertes.

**Interfaz**
- Tema oscuro; vista de superficie en canvas con terreno, comida, feromonas (activables), nido y hormigas coloreadas por estado.
- Panel de la colonia (población, reservas, nacimientos, mortalidad por causa), distribución por castas, actividad, gráficas históricas de población y alimento.
- Inspector de una hormiga (clic en el mapa).
- Pausa, velocidades 1×/2×/5×/10×/20×, reinicio con semilla o semilla aleatoria, atajos de teclado.

**Pruebas y herramientas**
- 41 pruebas (`node --run test`): núcleo, feromonas, mundo, generación del mundo, FSM, locomoción, cada transición de la obrera, metabolismo, mortalidad, determinismo, forrajeo emergente, **conservación de masa del alimento**, renovación con tope, estadísticas y reloj de la UI.
- Prueba de humo en Chrome real (`node --run check:ui`): la simulación avanza, la velocidad, la pausa, los paneles, el inspector y el reinicio funcionan, sin errores de consola.
- Simulación headless con tabla (`node --run sim`).
- Build estático (`node --run build`), verificado en el navegador.

## ⏳ Funcionalidades pendientes
- Castas: reina, exploradoras, soldados y nodrizas (sus perfiles **no** están registrados; el código lanza un error si se intenta crearlas).
- Reproducción, cría, y el estado de la reina en la UI.
- Hormiguero subterráneo, construcción y vista subterránea.
- Día/noche, estaciones, clima, vegetación, agua.
- Depredadores, colonias rivales, defensa y evasión de amenazas.
- Zoom y desplazamiento, guardar y cargar partida.

## 🐞 Errores conocidos y limitaciones
| # | Descripción | Gravedad |
|---|---|---|
| 1 | **No hay comprobación de tipos**: el entorno no tiene npm/tsc. Node elimina los tipos sin verificarlos. El `tsconfig.json` está listo para `tsc --noEmit` en cuanto haya npm. | Media |
| 2 | Las reservas crecen sin límite: en la Fase 1 nada las consume a gran escala (la reina y las larvas llegan en la Fase 2). Es lo esperado. | Baja (esperado) |
| 3 | Rendimiento: unos 3000 ticks/s con 80 hormigas. La evaporación y la difusión recorren todas las celdas en cada tick. Es suficiente para 20×, pero hay que optimizar antes de llegar a miles de hormigas (Fase 7). | Baja |
| 4 | Las hormigas creadas a la vez tienden a sincronizarse (oleadas de "vuelve a comer" o "descansa"). | Baja |
| 5 | El rodeo de obstáculos es heurístico: no hubo muertes por hambre en 7 semillas probadas, pero no está garantizado con rocas muy cóncavas. | Baja |
| 6 | "Nacimientos" siempre vale 0: es real, todavía no hay reproducción. | Informativa |

No hay errores críticos abiertos.

## ➡️ Próxima fase: Fase 2 · Reina y ciclo de vida
1. Entidad `Brood` (huevo, larva, pupa) con desarrollo y necesidad de alimento.
2. Reina: pone huevos a un ritmo proporcional a las reservas y tiene su propio estado de salud.
3. Nodrizas: FSM para alimentar larvas desde las reservas.
4. Exploradoras: alta `explorationBias`, sin carga, marcan hallazgos.
5. Asignación de casta al eclosionar según las necesidades de la colonia (umbrales de respuesta).
6. UI: tarjeta de la reina, nacimientos y cría por etapa.
7. Pruebas: ciclo de vida completo, equilibrio poblacional y muerte de la colonia sin reina.

## 🏛 Decisiones arquitectónicas
1. **Simulación sin DOM, UI de solo lectura.** Permite pruebas, ejecución headless y, en el futuro, un Web Worker.
2. **Determinismo estricto** (un único RNG con semilla y orden de iteración estable), para reproducir errores con una semilla.
3. **Entidades como datos planos y comportamiento en FSM sin estado.** Las entidades se pueden serializar (guardar y cargar) y una FSM sirve a toda una casta.
4. **Los sistemas dependen de la interfaz `SimState`**, no de la clase `Simulation`, para evitar ciclos.
5. **Sin dependencias, TypeScript con sintaxis borrable** ejecutado por Node. Restricciones: sin `enum` ni propiedades en parámetros, y con `import type`.
6. **El registro de castas solo incluye lo implementado.** No hay castas "de mentira": crear una casta sin comportamiento lanza un error.
7. **Integración de camino como guía principal para volver al nido.** El campo `home` acumula tráfico, no distancia, y seguirlo a ciegas dejaba a hormigas atrapadas hasta morir de hambre (error encontrado y corregido en esta fase).
8. **Conservación de masa del alimento**, verificada por una prueba: la comida solo entra por la renovación y solo sale al ser consumida.
9. **Historial de estadísticas con compactación** (descarta 1 de cada 2 muestras y duplica el intervalo) para partidas largas con memoria acotada.
