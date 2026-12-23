# PROJECT_STATUS

_Última actualización: 2026-12-22 · Fase actual: **2 completada** · Próxima: **Fase 3**_

## Roadmap por fases

| Fase | Contenido | Estado |
|---|---|---|
| **1. Núcleo + forrajeo** | Motor determinista, mundo, feromonas, obreras con FSM, metabolismo, mortalidad, renovación de alimento, estadísticas, UI de superficie | ✅ Completada |
| **2. Reina y ciclo de vida** | Reina (puesta según reservas), huevo → larva → pupa → adulta, nodrizas, exploradoras, asignación de castas según las necesidades de la colonia, nacimientos y estado de la reina en la UI | ✅ Completada |
| **3. Hormiguero subterráneo** | Rejilla subterránea, excavación por obreras, túneles, cámara real, cámaras de cría, almacenes, cámaras de descanso, zona de residuos (cadáveres), vista subterránea | ⏭ Siguiente |
| **4. Ecosistema dinámico** | Ciclo día/noche, estaciones, clima (la lluvia borra feromonas; la temperatura afecta a la evaporación y la actividad), vegetación que produce alimento, agua | Pendiente |
| **5. Amenazas** | Depredadores, soldados, feromona de alarma, evasión de amenazas, colonias rivales con territorio y combate | Pendiente |
| **6. UI y estadísticas avanzadas** | Zoom y desplazamiento, historial extendido, registro de eventos, guardar y cargar partida (serialización), exportar datos | Pendiente |
| **7. Escala y rendimiento** | Rejilla espacial, simulación en un Web Worker, presupuestos de rendimiento, comprobación de tipos en CI | Pendiente |

## ✅ Funcionalidades terminadas

### Fase 2 · Reina y ciclo de vida

**Cría** (`entities/Brood.ts`, `systems/BroodSystem.ts`)
- Etapas huevo → larva → pupa → adulta (3, 6 y 5 días, configurables).
- Huevos y pupas no comen. Las larvas tienen hambre: en inanición pierden salud, **no crecen** y pueden morir.
- La partida empieza con algo de cría en etapas avanzadas.
- La eclosión cuenta como nacimiento real (`colony.births`, evento `brood:eclosed`).

**Reina** (`behavior/castes/queen.ts`)
- Es una `Ant` de casta `queen`, con salud, hambre, energía y una esperanza de vida de unos 400 días. Nunca sale del nido.
- FSM `lay ⇄ rest`. El ritmo de puesta es proporcional a las reservas por adulto y se satura en `queenMaxEggsPerDay` (6). Sin reservas no pone.
- Cada huevo cuesta `eggCost` de las reservas.
- La alimentan las nodrizas. Si su hambre es crítica (por ejemplo, porque no quedan nodrizas), come ella misma de las reservas.
- Cuando muere, la colonia se queda sin reina (`queenId = null`, evento `queen:died`) y no se elige otra.

**Nodrizas** (`behavior/castes/nurse.ts`)
- FSM `tend → feed → tend` y `rest`. Trabajan dentro del nido.
- Atienden primero a la reina si tiene hambre y, si no, a la larva más hambrienta. Dos nodrizas no atienden al mismo individuo.
- Llevan la comida desde las reservas (`Colony.take`) y devuelven lo que sobra (`Colony.putBack`), también si el objetivo desaparece o se agota el tiempo.

**Exploradoras** (`behavior/castes/scout.ts`)
- FSM `scout → report → scout`, con `goHomeToEat` y `rest`.
- `explorationBias` de 0,9, radio de detección de 6 celdas, más velocidad que las obreras y sin carga.
- Las fuentes que ya tienen rastro de comida se ignoran.
- Cuando encuentran una fuente nueva, la marcan con feromona al máximo, emiten `food:discovered` y vuelven al nido dejando un rastro de comida dos veces más intenso (`scoutMarkBoost`), que recluta a las obreras.

**Asignación de casta** (`entities/reproduction.ts`)
- Modelo de umbral de respuesta: P = s² / (s² + θ²).
- Estímulos: déficit de nodrizas (larvas / `nurseBroodRatio`, y al menos una si hay reina) y déficit de exploradoras (5 % de los adultos, el doble si las reservas por adulto son bajas). Si ninguna tarea responde, la adulta será obrera.

**Otros cambios**
- Colonia inicial: 1 reina, 70 obreras, 5 nodrizas y 4 exploradoras (80 adultas), más 14 individuos de cría.
- Nuevo sistema `brood` en el pipeline: `behavior → metabolism → brood → mortality → pheromones → foodRegrowth → stats`.
- `MortalitySystem` detecta la muerte de la reina y la extinción de la colonia (`colony:extinct`).
- Contabilidad del alimento ampliada: lo que dan las nodrizas y lo invertido en huevos cuentan como consumo, y la prueba de conservación lo incluye.
- `lifespanScale` en la configuración, para pruebas de varias generaciones.
- Determinismo: la huella del estado incluye la cría.
- Refactorización: lo que comparten las castas (`needsInterrupt`, `navigateHome`, `eatAtNest`, `makeRestState`, `stayInNest`) está ahora en `behavior/common.ts`.

**Interfaz**
- Tarjeta de la **reina**: estado, salud, hambre, edad y esperanza de vida, huevos puestos y ritmo de puesta actual. Si muere, muestra el día de su muerte y, si llega el caso, el de la extinción.
- Tarjeta de **cría**: barras por etapa, larvas hambrientas y muertes por etapa.
- **Nacimientos** reales, con los huevos puestos. La mortalidad incluye las muertes de cría.
- Gráfica de población con la serie de **cría**.
- En el mapa: cría dentro del nido (huevos, larvas, que se ven rojizas si pasan hambre, y pupas), reina más grande con halo y colores para los nuevos estados.
- El inspector distingue los objetivos de tipo larva y reina.
- `node --run sim` muestra castas, reina, cría por etapa, huevos, nacimientos y muertes.

**Pruebas** (63 en total, 22 nuevas en `tests/lifecycle.test.ts`)
- Desarrollo completo de huevo a adulta, larvas que mueren de hambre y no crecen, y huevos y pupas sin hambre.
- Ritmo de puesta proporcional y saturado; la reina pone gastando reservas y los huevos quedan dentro del nido; sin reservas no pone; come sola si su hambre es crítica; su muerte detiene la puesta.
- La nodriza alimenta a las larvas y a la reina, no atiende un objetivo ya atendido y devuelve la comida si el objetivo desaparece.
- La exploradora descubre y marca fuentes, ignora las conocidas, no carga y deja un rastro más intenso que el de una obrera.
- Asignación de casta: la fórmula, la demanda, la mayoría de nodrizas cuando hay déficit y solo obreras cuando no lo hay.
- Dinámica de población: conservación de la comida con cría, renovación estable de la población durante 3 generaciones y extinción de la colonia sin reina.
- Prueba de humo en Chrome: tarjeta de la reina, panel de cría, las 4 castas y la reina en el inspector.

**Comprobación manual de la dinámica**
- Partida por defecto durante 60 días: la población pasa de 80 a unas 220 adultas y se estabiliza. El relevo generacional empieza hacia el día 28 y no muere cría.
- Ciclo acelerado con 10 semillas: unas 75 adultas, nacimientos ≈ muertes y la reina viva en todas.
- Escasez total de comida: la puesta se detiene al agotarse las reservas y la colonia se extingue.

### Fase 1 · Núcleo + forrajeo

**Núcleo**
- RNG con semilla (mulberry32) y estado serializable; simulación 100 % determinista.
- Bus de eventos tipado; pipeline de sistemas con orden fijo.
- Configuración centralizada (`src/sim/config.ts`).

**Ecosistema**
- Mundo en rejilla con rocas generadas proceduralmente y un nido despejado.
- Alimento por celda, **limitado** (tope `maxWorldFood`) y **renovable** (cada `foodSpawnInterval` ticks aparece un parche si hay menos comida que el tope).
- Feromonas `home` y `food` con depósito, tope por celda, **evaporación** exponencial y **difusión** que no atraviesa rocas; incluye un multiplicador ambiental preparado para el clima.

**Obreras**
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

**Interfaz**
- Tema oscuro; vista de superficie en canvas con terreno, comida, feromonas (activables), nido y hormigas coloreadas por estado.
- Panel de la colonia, distribución por castas, actividad, gráficas históricas e inspector de una hormiga (clic en el mapa).
- Pausa, velocidades 1×/2×/5×/10×/20×, reinicio con semilla o semilla aleatoria, atajos de teclado.

**Herramientas**
- `node --run test`, `node --run check:ui`, `node --run sim` y `node --run build`.

## ⏳ Funcionalidades pendientes
- Soldados (Fase 5): su perfil **no** está registrado y el código lanza un error si se intenta crearlos.
- Hormiguero subterráneo: cámaras (real, de cría, almacenes), excavación y vista subterránea. Por ahora la cría y la reina viven en el círculo del nido de superficie.
- Cadáveres y zona de residuos: las hormigas muertas desaparecen sin más.
- Día/noche, estaciones, clima, vegetación y agua.
- Depredadores, colonias rivales, defensa y evasión de amenazas.
- Zoom y desplazamiento (el nido se ve muy pequeño), guardar y cargar partida.
- Vuelos nupciales y reinas nuevas (no están en el roadmap actual; quedan como posible ampliación).

## 🐞 Errores conocidos y limitaciones
| # | Descripción | Gravedad |
|---|---|---|
| 1 | **No hay comprobación de tipos**: el entorno no tiene npm/tsc. Node elimina los tipos sin verificarlos. El `tsconfig.json` está listo para `tsc --noEmit` en cuanto haya npm. | Media |
| 2 | **Las reservas siguen creciendo** en la partida por defecto (unas 12 800 al día 60). La población está limitada por el ritmo máximo de puesta (6 al día, con equilibrio en unas 220 adultas) y no por la comida, que sobra. Se corregirá con almacenes de capacidad limitada (Fase 3) y con la producción estacional de alimento (Fase 4), o subiendo `queenMaxEggsPerDay`. | Baja |
| 3 | Rendimiento: unos 2200 ticks/s con 80 hormigas y unos 1800 con 220. Coste dominado por las feromonas (recorren todas las celdas). Además, en la Fase 2 `findAnt`, `findBrood` y la búsqueda de larvas de las nodrizas son lineales. Suficiente para 20×. Se optimizará con índices en la Fase 7. | Baja |
| 4 | Sincronización: las hormigas creadas a la vez actúan en oleadas. Ahora se nota también en la **primera ola de muertes por vejez** (hacia el día 28, porque las 80 iniciales nacen con edad 0). Los nacimientos posteriores la van suavizando. | Baja |
| 5 | El rodeo de obstáculos es heurístico: no está garantizado con rocas muy cóncavas. | Baja |
| 6 | La reina usa el mismo modelo de inanición que las obreras: sin nada de comida muere en aproximadamente un día, cuando una reina real aguanta semanas. Se podría dar a cada casta su propio daño por inanición. | Baja |
| 7 | La cría se coloca en el círculo del nido de superficie y casi no se ve sin zoom. Se resolverá con la vista subterránea (Fase 3) y el zoom (Fase 6). | Informativa |

**Corregido en la Fase 2**: `MetabolismSystem` regeneraba la salud de una hormiga con salud ≤ 0 antes de que `MortalitySystem` la procesara, así que en la práctica una hormiga a punto de morir podía "revivir". Lo descubrieron las pruebas de muerte de la reina. Ahora la regeneración no se aplica a una salud agotada, ni en adultas ni en cría.

No hay errores críticos abiertos.

## ➡️ Próxima fase: Fase 3 · Hormiguero subterráneo
1. Rejilla subterránea separada de la superficie (tierra, túnel, cámara) y una entrada que las conecte.
2. Excavación por obreras: nueva tarea con demanda propia (añadirla a `casteDemand` como tarea, no como casta).
3. Tipos de cámara: real (reina), de cría (huevos, larvas y pupas), almacén (reservas con **capacidad limitada**, que corrige el error conocido 2), de descanso y de residuos.
4. Trasladar la reina, la cría y las reservas a sus cámaras; las nodrizas trabajarán bajo tierra.
5. Cadáveres: llevarlos a la zona de residuos.
6. Vista subterránea en la UI (pestaña junto a "Superficie").
7. Pruebas: excavación, conectividad de túneles, capacidad de almacenes y traslado de la cría.

## 🏛 Decisiones arquitectónicas
1. **Simulación sin DOM, UI de solo lectura.** Permite pruebas, ejecución headless y, en el futuro, un Web Worker.
2. **Determinismo estricto** (un único RNG con semilla y orden de iteración estable), para reproducir errores con una semilla.
3. **Entidades como datos planos y comportamiento en FSM sin estado.** Las entidades se pueden serializar (guardar y cargar) y una FSM sirve a toda una casta.
4. **Los sistemas dependen de la interfaz `SimState`**, no de la clase `Simulation`, para evitar ciclos. En la Fase 2 `SimState` incorpora las operaciones que necesitan los comportamientos (`spawnAnt`, `addBrood`, `findAnt`, `findBrood`).
5. **Sin dependencias, TypeScript con sintaxis borrable** ejecutado por Node. Restricciones: sin `enum` ni propiedades en parámetros, y con `import type`.
6. **El registro de castas solo incluye lo implementado.** No hay castas "de mentira": crear una casta sin comportamiento lanza un error.
7. **Integración de camino como guía principal para volver al nido.** El campo `home` acumula tráfico, no distancia, y seguirlo a ciegas dejaba a hormigas atrapadas hasta morir de hambre.
8. **Conservación de masa del alimento**, verificada por una prueba: la comida solo entra por la renovación y solo sale al ser consumida.
9. **Historial de estadísticas con compactación** (descarta 1 de cada 2 muestras y duplica el intervalo) para partidas largas con memoria acotada.
10. **La cría es una entidad separada de `Ant`** (Fase 2). No se mueve ni tiene FSM. Mezclarla con las adultas obligaría a todos los sistemas a filtrarla y la incluiría en los recuentos de población.
11. **La reina es una `Ant` con su propia FSM**, no un sistema global. Así comparte metabolismo, mortalidad, inspector y estadísticas con el resto. El estado reproductivo (`layProgress`, `eggsLaid`, `queenId`) vive en `Colony`, porque pertenece a la colonia y sobrevive a la reina en las estadísticas.
12. **La casta se fija al eclosionar** (Fase 2), según los umbrales de respuesta. Las adultas no cambian de casta: el polietismo por edad, el cambio de tarea con la edad, queda como posible ampliación.
13. **La comida transportada no cuenta como consumida.** `take` y `putBack` mueven la comida entre las reservas y la carga de una hormiga, y solo se registra el consumo cuando alguien come. Así, una nodriza que muere con comida en la boca la deja en el suelo, como una obrera.
14. **Las reglas de reproducción son funciones puras** (`eggsPerDay`, `casteDemand`, `allocateCaste`), probadas sin montar una simulación completa.
