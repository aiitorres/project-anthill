# Arquitectura de Project Anthill

## 1. Análisis de requisitos

| Requisito | Implicación técnica |
|---|---|
| Simulación funcional, no decorativa | El modelo corre sin UI (Node, pruebas, CLI). La UI solo lee el estado. |
| Comportamiento individual autónomo | Cada hormiga tiene una FSM; sin coordinación central. Los rastros y patrones de la colonia emergen de reglas locales. |
| Recursos limitados y renovables | El alimento se conserva (prueba de conservación de masa): solo lo crean las plantas, según la estación, la luz y el agua. |
| Feromonas que se disipan y responden al ambiente | Campos escalares con evaporación y difusión. El calor acelera la evaporación, la lluvia lava los rastros y los charcos los borran. |
| Ecosistema dinámico | Reloj ambiental con día/noche, estaciones, tiempo atmosférico y temperatura de aire y suelo. Los efectos son fisiológicos (metabolismo, velocidad, desarrollo, puesta) y de comportamiento (resguardarse), no decorativos. |
| Ciclo de vida real | La población solo crece por reproducción: la reina pone huevos con las reservas, las nodrizas crían a las larvas y la casta se decide al eclosionar según lo que necesite la colonia. Sin reina, la colonia se extingue. |
| Hormiguero subterráneo funcional | El espacio del nido es un recurso: los almacenes limitan las reservas, las cámaras de cría limitan la puesta y la colonia excava cámaras nuevas cuando se llenan. Las hormigas se desplazan de verdad por los túneles. |
| Amenazas que regulan a la colonia | Depredadores, colonias rivales y combate con reglas locales: la alarma recluta soldados, la amenaza percibida cambia la casta de las que nacen y las obreras huyen. Mismas reglas para todas las colonias. |
| Partidas largas que se guardan | El estado es serializable por diseño (entidades planas, FSM sin estado, un único RNG): guardar es copiar datos y cargar y seguir da exactamente la misma partida. |
| Crecimiento durante meses | Capas con dependencias en una sola dirección, sistemas enchufables, determinismo para depurar, pruebas por módulo. |

## 2. Capas y dependencias

```
            ┌──────────────────────────────┐
            │  ui/  (DOM, canvas, bucle)   │   solo lee el estado; lo cambia mediante comandos
            └──────────────┬───────────────┘
                           │
            ┌──────────────▼───────────────┐
            │  sim/  Simulation (composición, pipeline de sistemas)
            └──────────────┬───────────────┘
                           │
   ┌─────────────┬─────────┴───┬──────────────┬─────────────┐
   │ systems/    │ behavior/   │ ecosystem/   │ stats/      │
   │ (tick)      │ (FSM, IA,   │ (mundo, fero,│ (historial) │
   │             │  navegación)│  subsuelo)   │             │
   └──────┬──────┴──────┬──────┴──────┬───────┴─────────────┘
          └─────────────▼─────────────┘
                 entities/  (datos planos: Ant, Brood, Colony, castas; reglas puras)
                        │
                 core/  (rng, math, eventos) — sin dependencias
```

Reglas:
- `core/` no importa nada del proyecto.
- `entities/` y `ecosystem/` solo importan `core/` (y tipos de configuración).
- Los sistemas dependen de la **interfaz** `SimState`, no de la clase `Simulation`.
- Nada fuera de `ui/` toca el DOM. `ui/` nunca modifica entidades directamente.

## 3. Modelo de simulación

- **Tiempo**: paso fijo (tick). 1× = 30 ticks/s. 1 día = 1800 ticks.
- **Espacio**: dos capas.
  - **Superficie**: rejilla de 200×140 celdas para el terreno, el alimento y las feromonas.
  - **Subsuelo**: rejilla de 100×60 celdas en corte vertical; la fila 0 es la superficie y la entrada conecta con el nido de superficie.
  
  Cada hormiga tiene `layer` (`surface` o `underground`) y una posición continua en las coordenadas de esa capa.
- **Pipeline por tick** (orden fijo y determinista):
  `environment → nest → threats → behavior → combat → metabolism → brood → mortality → corpses → rivals → pheromones → vegetation → stats`
- **Determinismo**: toda la aleatoriedad pasa por `Rng` con semilla. Con la misma semilla se obtiene el mismo resultado (hay una prueba que lo comprueba).
- **Eventos**: `EventBus` tipado (`ant:born`, `ant:died`, `food:delivered`, `food:discovered`, `brood:laid`, `brood:stage`, `brood:eclosed`, `brood:died`, `queen:died`, `colony:extinct`…) para desacoplar estadísticas, registros y UI.

### Ciclo de vida (Fase 2)
```
 reina ──(reservas)──► huevo ──► larva ──► pupa ──► adulta
  ▲  pone huevos       3 días    6 días    5 días   casta según demanda
  │  (cuestan comida)            │ hambre:
  │                              │ la alimentan las nodrizas
  └─── las nodrizas la alimentan └ sin comida no crece y puede morir
```
- **Cría** (`entities/Brood.ts`): datos planos en su propia lista (`SimState.brood`), no en `ants`, porque no se mueve ni tiene FSM. `BroodSystem` la hace avanzar por las etapas, aplica el hambre de las larvas y hace eclosionar a las pupas.
- **Reina** (`behavior/castes/queen.ts`): una `Ant` de casta `queen` que no sale del nido. Su ritmo de puesta (`entities/reproduction.ts → eggsPerDay`) es proporcional a las reservas por adulto, con un tope diario. Cada huevo descuenta `eggCost` de las reservas. La colonia guarda `queenId`; cuando la reina muere pasa a `null` y no se elige otra.
- **Nodrizas** (`behavior/castes/nurse.ts`): sacan comida de las reservas (`Colony.take`), la llevan a la reina o a la larva más hambrienta que ninguna otra nodriza esté atendiendo, y devuelven lo que sobra (`Colony.putBack`).
- **Exploradoras** (`behavior/castes/scout.ts`): casi no siguen rastros, detectan comida desde más lejos y no cargan. Cuando encuentran una fuente sin rastro de comida, la marcan y vuelven al nido dejando un rastro de comida reforzado (`scoutMarkBoost`), que recluta a las obreras.
- **Asignación de casta** (`reproduction.ts → allocateCaste`): usa un modelo de umbral de respuesta, P = s² / (s² + θ²). El estímulo `s` es el déficit de nodrizas (larvas / `nurseBroodRatio`) o de exploradoras (`scoutFraction` de los adultos, el doble si las reservas por adulto son bajas). Si ninguna tarea responde, la adulta será obrera.
- **Contabilidad del alimento** (`Colony`): `take` y `putBack` solo mueven comida entre las reservas y la carga de una hormiga. Cuentan como consumo `withdraw` (adultas que comen de las reservas), `recordFieldMeal` (comer fuera del nido), `recordCare` (lo que dan las nodrizas) y `spendOnEgg`. La prueba de conservación de la comida lo comprueba todo junto.

### Hormiguero subterráneo (Fase 3)
```
 superficie ──── nido ─┐ entrada (fila 0)
 ══════════════════════╪═══════════════════════════
                       │ pozo
            Almacén ───┤          Residuos
                       ├──── Cría
       Descanso ───────┤
                     Real
```
- **Rejilla** (`ecosystem/Underground.ts`): cada celda es tierra, roca o excavada. `chamberOf` asigna celdas a cámaras, `plannedFor` marca las celdas planificadas sin excavar y `digProgress` guarda el trabajo acumulado.
- **Cámaras** (`Chamber`): disco de celdas más un túnel de acceso. Tipos: `royal`, `brood`, `storage`, `rest` y `waste`. Una cámara es utilizable (`complete`) cuando se han excavado todas sus celdas, túnel incluido.
- **Navegación** (`behavior/nestNav.ts`):
  - Campos de distancia (BFS en 4-vecindad sobre celdas excavadas), con caché por destino que se invalida al excavar (`Underground.version`).
  - `travel(ant, s, dest)` cambia de capa cuando hace falta: en superficie usa `navigateHome` hasta el nido y entra; bajo tierra sigue el campo hacia el destino; para salir sigue el campo de la entrada.
  - El paso hacia el centro de una celda vecina nunca pisa tierra, porque la unión de dos celdas vecinas es un rectángulo.
- **Planificador** (`ecosystem/nestPlanner.ts`, funciones puras):
  - `buildInitialNest`: pozo, cámara real, una cámara de cría y un almacén ya excavados; descanso y residuos quedan planificados.
  - `chambersNeeded`: decide qué cámaras faltan según la ocupación (umbral del 75 %, sin repetir planes en curso). Los almacenes solo se amplían hasta `storagePerAdult` por adulto, para no excavar sin fin cuando sobra comida.
  - `chooseSite`: busca, dentro de la franja de profundidad de cada tipo, un hueco que no se solape con otras cámaras y elige el que tiene el túnel más corto. `planTunnel` traza ese túnel con un BFS por tierra libre que rodea la roca.
- **NestSystem** (primer sistema de cada tick): actualiza las capacidades (`colony.storageCapacity`), planifica cada `nestPlanInterval` ticks y publica en `SimState.nestStatus` la demanda de tareas: el frente de excavación, las excavadoras deseadas y los cadáveres pendientes. Las obreras la leen para decidir.
- **Tareas de obrera**: `store` (guardar en el almacén; si está lleno, esperar con la carga), `idle` (reserva en el nido cuando los almacenes están llenos), `dig` y `haulSoil` (excavar una celda del frente y sacar la tierra), y `undertake` y `haulCorpse` (llevar cadáveres a residuos). El reclutamiento (`recruitTask`) usa el mismo umbral de respuesta que la asignación de casta.
- **Cadáveres** (`entities/Corpse.ts`, `CorpseSystem`): cada muerte deja uno, que se descompone tras `corpseDecayTicks`. Los que están dentro del nido contaminan a la cría de su cámara (`corpseContaminationDamage`), y por eso se retiran.
- **Regulación que emerge del espacio**: almacenes llenos → las obreras se quedan en reserva y no forrajean; las reservas están acotadas → la puesta se ajusta; cría sin sitio → la reina no pone → se excava una cámara de cría.

### Ecosistema dinámico (Fase 4)
- **Clima** (`ecosystem/climate.ts`): funciones puras más el estado `Environment` (datos planos en `SimState.environment`).
  - Reloj: 1 día = 1800 ticks; 4 estaciones de `daysPerSeason` días (10 por defecto: 1 año = 40 días). La partida empieza a mediados de primavera (`startYearFraction`).
  - Luz: seno diurno entre las 6:00 y las 18:00, atenuado por nubes y lluvia.
  - Temperatura del aire: media estacional (máxima a mitad del verano), más un ciclo diario (máxima hacia las 15:00) y el efecto del tiempo. Temperatura del suelo: tiende a la media estacional con inercia (`soilLagDays`) y nunca baja de `soilTempMin`. Es la temperatura del hormiguero.
  - Tiempo atmosférico: episodios de despejado, nublado o lluvia (con intensidad), de duración aleatoria. La probabilidad de lluvia depende de la estación.
  - Humedad del suelo y nivel de los charcos: suben con la lluvia y bajan con el sol y el drenaje.
- **Referencia de 20 °C**: todos los factores valen 1 a 20 °C.
  - `metabolicFactor(T)` escala el hambre, el gasto de energía, el **envejecimiento** (edad fisiológica), el desarrollo de la cría y el hambre de las larvas. Se usa la temperatura de la capa: el aire en superficie y el suelo bajo tierra.
  - `speedFactor(T)` fija `ant.speedMul`, que aplican `moveForward` y `stepToward`.
  - `layingFactor(Tsuelo)` escala la puesta: por debajo de 10 °C la reina no pone (invierno).
  - `evaporationFactor` multiplica la evaporación de feromonas: el calor la sube y la lluvia la multiplica (`rainWash`).
- **EnvironmentSystem** (primer sistema): avanza el reloj y el tiempo, y emite `env:season`, `env:weather` y `env:flood`. También recalcula la inundación cada 30 ticks y fija la velocidad de cada hormiga. Las hormigas en superficie a la intemperie con tormenta o helada, o atrapadas por un charco, pierden salud (causa de muerte `exposure`); las atrapadas nadan hacia la orilla.
- **Agua** (`World`):
  - `obstacles` distingue roca (1) y estanque (2, agua permanente).
  - `depth` marca las zonas bajas: hondonadas y orillas de los estanques.
  - `flooded` marca las celdas encharcadas: se inunda una celda si `depth > 1 − nivel`, las más hondas primero.
  - Un charco es intransitable mientras dura, borra la feromona y conserva la comida que haya debajo.
- **Vegetación** (`VegetationSystem`, sustituye a la renovación de la Fase 1):
  - Las plantas se generan en el mundo, una cuarta parte en la orilla de los estanques.
  - Cada planta acumula `plantRate × luz × estación × agua` y deja caer alimento a su alrededor, hasta `plantMaxFood` por planta y `maxWorldFood` en total.
  - No produce de noche y casi nada en invierno; la sequía la reduce, salvo junto al agua.
- **Comportamiento**: `canForage` (sin lluvia apreciable ni frío) y `canScout` (además, con luz). Las obreras no salen si no se cumple; si están fuera, pasan a `shelter` (estado común, `makeShelterState`) y luego a la reserva. Las exploradoras se resguardan de noche.
- **Regulación que emerge**: en invierno la colonia vive de lo almacenado, porque no se forrajea ni se pone y el metabolismo es lento. En primavera se reactiva la puesta, y las plantas y la humedad marcan cuánto alimento hay.

### Amenazas (Fase 5)
```
 araña: prowl ──presa──► hunt ──la agarra──► (combate) ──la mata──► eat ──saciada/herida/lluvia──► leave
 obrera: ve araña / huele alarma ──► flee (deja alarma hacia el nido) ──► retoma su tarea
 soldado: guard ──alarma──► respond (sube el gradiente) ──ve la amenaza──► attack ──► guard
```
- **Colonias**: `s.ants` = colonia propia (id 1); `s.rivals[i]` = `RivalColony` (id 2+i) con sus `ants`, `pheromones`, `nest`, `food` y `deaths`. `sim/colonies.ts`: `forEachAnt`, `findAnyAnt`, `nestOf`, `pheromonesOf`, `inOwnNest`, `addThreat`.
- **ThreatSystem** (antes del comportamiento): reconstruye `surfaceIndex` (`ecosystem/SpatialIndex.ts`), hace llegar arañas según la estación, ejecuta su IA y hace decaer la amenaza de cada colonia.
- **Percepción y huida** (`behavior/threat.ts`): `senseDanger` (araña a la vista o alarma por encima del umbral) → `flee`; `layAlarm` deja un rastro con `alarmBudget` decreciente.
- **Defensa** (`makeDefenderStates`): FSM común `guard/respond/attack` para las soldados de cualquier colonia.
- **Combate** (después del comportamiento): `ant.foe = {kind, id}` marca un combate trabado. `BehaviorSystem` deja quietas a las trabadas (o las hace huir si están malheridas); `CombatSystem` traba enfrentamientos nuevos entre colonias, aplica el daño (`attack` × `armor`), deja alarma, sube la amenaza, mata arañas (su cuerpo queda como alimento) y registra al atacante. `MortalitySystem` asigna la causa (`predation`/`combat`) y emite `combat:kill`.
- **Reproducción**: `casteDemand` incluye soldados = adultos × (`soldierFraction` + `soldierThreatFraction` × min(1, amenaza)) − soldados existentes.
- **Rivales** (`behavior/castes/rival.ts`, `RivalSystem`): forrajeo con sus feromonas, nacimientos pagados con sus reservas, extinción.
- **Conservación**: `sim.foodLedger()` suma mundo, reservas, carga y consumo de todas las colonias.

### Guardar, cámara y registro (Fase 6)
- **Partida guardada** (`sim/snapshot.ts`): `Simulation.toSnapshot()` produce un objeto JSON con todo el estado; `Simulation.fromSnapshot(data)` crea una simulación vacía (`restoring: true`: sin colonias ni pasos iniciales) y la rellena. Las rejillas tipadas van como bytes en base64 (`encodeArray` / `decodeInto`). Lo que se reconstruye solo no se guarda: el índice espacial, las cachés de navegación (por versión del hormiguero) y los oyentes de la UI.
- **Estado interno de sistemas y clases**: un sistema con estado propio implementa `onRestore(s)` para reconstruirlo; `World.recount(foodTotal)`, `Underground.restoreMeta`, `PheromoneField.refreshActive` y `StatsRecorder.importState` restauran los campos privados.
- **Regla para el futuro**: todo estado nuevo debe vivir en datos planos de `SimState` o restaurarse en `fromSnapshot`/`onRestore`. La prueba de ida y vuelta (estado completo tras seguir simulando) detecta lo que se olvide.
- **Formato**: `format: 'anthill-save'`, `version` (sube si cambia la estructura) y `validateSnapshot`. Comprimido con gzip (`gzipText` / `gunzipText`, que también acepta JSON plano).
- **Cámara** (`ui/render/Camera.ts`): zoom, centro y escala de ajuste; `screenToWorld` / `worldToScreen`, `zoomAt` (punto fijo), `panBy`, `centerOn`, con límites. Cada renderizador tiene su cámara y aplica `setTransform(scale, …, offsetX, offsetY)`.
- **Registro de eventos** (`stats/EventLog.ts`): se suscribe al `EventBus` y guarda entradas `{tick, category, text}`; la UI filtra por categoría.

### Rendimiento y Web Worker (Fase 7)
```
 hilo principal (ui/)                         Web Worker (worker/sim.worker.ts)
 ┌──────────────────────────┐   ToWorker    ┌──────────────────────────────┐
 │ App ── SimHost ──────────┼──────────────►│ Simulation (la real)         │
 │        (WorkerHost)      │ new/load/     │ SimRunner: avanza a la       │
 │ espejo: Simulation que   │ control/save  │ velocidad pedida             │
 │ nunca avanza; applyState │◄──────────────┤ captureFrame ~30 veces/s     │
 │ renderizadores y paneles │  FromWorker   │ guardar: toSnapshot + gzip   │
 └──────────────────────────┘ frame/saved   └──────────────────────────────┘
```
- **`SimHost`** (`ui/host/SimHost.ts`): `LocalHost` (simulación en el hilo principal) o `WorkerHost` (espejo + worker). La UI usa `host.sim`, `paused`, `setSpeed`, `reset`, `load` y `save`.
- **Estado entre hilos**: `captureFrame(history, full)` devuelve un `StateData` (la estructura de la partida guardada con rejillas tipadas); `postMessage` hace la copia. `applyState` lo escribe en el espejo, en su sitio.
- **Generaciones**: cada `new`/`load` incrementa `gen`; los estados con otra generación se descartan.
- **Perfil**: `sim.enableProfiling()` acumula ms por sistema en `sim.profile`.
- **Índices**: `IdIndex` (búsquedas por id), `SpatialIndex` (vecindad; se vacían solo las cubetas usadas) y `colonyIndexes` por colonia (`nearestEnemy`).
- **Feromonas**: caja envolvente por campo y vecinos precalculados por máscara (caché compartida).

### Comportamiento (IA)
- `StateMachine` genérica **sin estado propio**: el estado vive en la entidad (`ant.state`, `ant.stateTicks`), así que una sola instancia sirve a toda una casta y el estado se puede serializar.
- Cada casta tiene su archivo en `behavior/castes/` (`queen`, `worker`, `nurse`, `scout` y `soldier`; `rival` para las colonias rivales) y se registra en `behavior/registry.ts`.
- `behavior/steering.ts` reúne las primitivas compartidas: sensores de feromona (3 antenas), giro hacia un objetivo, deambular, locomoción con rodeo de obstáculos y depósito de rastro.
- `behavior/common.ts` reúne lo que comparten las castas: umbrales fisiológicos, `needsInterrupt`, comer en el almacén (`eatAtStores`, `makeGoHomeToEat`), el descanso con bonificación en cámara (`makeRestState`), el resguardo (`makeShelterState`) y el reclutamiento para tareas (`recruitTask`). Los ids de estado compartidos (`rest`, `goHomeToEat` y `shelter`) significan lo mismo en todas las castas.
- `behavior/nestNav.ts`: navegación entre capas y dentro del hormiguero (`travel`, `followField`, `loiterIn`, `navigateHome`).
- Las cargas que no son comida (tierra, cadáver, huevo) van en `ant.cargo`. La comida sigue en `ant.carrying`, que es lo que cuenta la conservación de masa.
- Las necesidades fisiológicas (energía y hambre) interrumpen la tarea en curso mediante `needsInterrupt`.

### Feromonas
- Tres campos por colonia: `home` (lo dejan las que exploran y sirve para volver; el de una rival marca su territorio), `food` (lo dejan las que vuelven con carga y sirve para reclutar) y `alarm` (muy volátil; lo deja quien recibe daño o huye).
- La intensidad depositada decae con la distancia recorrida desde el origen (`trailBudget`), lo que genera un gradiente.
- La integración de camino es la guía principal para volver al nido; el rastro `home` solo se sigue si apunta aproximadamente hacia el nido (decisión documentada en PROJECT_STATUS).

## 4. Tecnologías

| Elección | Motivo |
|---|---|
| **TypeScript** (sintaxis borrable) | Tipos para un proyecto de larga vida. |
| **Node ≥ 23.6 con type stripping nativo** | Ejecuta `.ts` sin compilador ni dependencias. El entorno no tiene npm, y no depender de él es una ventaja: no hay `node_modules` que mantener. |
| **Canvas 2D** | Basta para miles de entidades a 60 fps con dibujo por lotes; más simple que WebGL. Se puede migrar el renderizador sin tocar la simulación. |
| **DOM nativo** para paneles | Pocos widgets; un framework no compensa todavía. |
| **`node:test`** | Ejecutor de pruebas incluido en Node. |
| **playwright-core** (opcional, global) | Prueba de humo en un Chrome real. |

Restricción de sintaxis (por el type stripping): nada de `enum`, `namespace` ni propiedades en parámetros del constructor; los imports de tipos usan `import type` y las rutas llevan la extensión `.ts`. El `tsconfig.json` impone estas reglas (`erasableSyntaxOnly`, `verbatimModuleSyntax`).

## 5. Estructura de carpetas

```
index.html
src/
  core/        rng, math, events                 (base, sin dependencias)
  sim/         config, SimState (contratos), Simulation (composición), SimRunner (reloj), IdIndex, colonies (ayudas por colonia), snapshot (partida guardada y estado entre hilos)
  entities/    Ant, Brood, Corpse, Colony, RivalColony, Predator, castes, metabolism, reproduction
  behavior/    StateMachine, steering, nestNav, common, threat, registry, castes/<casta>.ts
  ecosystem/   World, PheromoneField, SpatialIndex, worldgen, Underground, nestPlanner, climate
  systems/     un archivo por sistema del pipeline
  stats/       StatsRecorder, EventLog, export (CSV)
  worker/      sim.worker (Web Worker de la simulación), protocol (mensajes)
  ui/          App, theme, dom, host/ (SimHost: local o worker), render/ (Camera, Surface, Underground), panels/ (Stats, Queen, Nest, Inspector, Controls, EventLog), charts/, styles.css
tests/         *.test.ts (node:test); support/ (adaptador del worker para Node)
.github/       CI (pruebas, build, perfil; tsc informativo)
scripts/       dev-server, build, headless-run, ui-smoke
docs/          documentación técnica
```

## 6. Cómo extender

- **Nueva casta**: perfil en `entities/castes.ts`, FSM en `behavior/castes/<casta>.ts`, registro en `behavior/registry.ts`, colores de sus estados en `ui/theme.ts` y pruebas en `tests/`. Para que pueda nacer, hay que añadir su demanda a `casteDemand` y `allocateCaste`.
- **Nuevo sistema**: clase que implementa `System` en `systems/`, insertada en el pipeline de `Simulation` en el punto adecuado.
- **Nuevo tipo de cámara**: añadirlo a `ChamberKind`, su franja de profundidad en `DEPTH_BANDS`, su capacidad por celda en `perCell`, su criterio en `chambersNeeded` y su color en `CHAMBER_COLORS`.
- **Nueva tarea de obrera**: sus estados en `castes/worker.ts`, su demanda en `NestStatus` (que calcula `NestSystem`) y su rama en `recruitTask`.
- **Nuevo efecto del clima**: una función pura en `climate.ts` (probada en `tests/climate.test.ts`), aplicada en el sistema que corresponda y leyendo `s.environment`. Si depende de un dato nuevo del entorno, ese dato se añade a `Environment` y lo actualiza `EnvironmentSystem`.
- **Nuevo campo de feromona**: añadir el tipo a `PheromoneKind`, sus parámetros en `config.pheromones` y su creación en `Simulation`. `PheromoneSystem` lo procesa automáticamente.
- **Nueva amenaza**: una entidad plana en `entities/`, su IA en `ThreatSystem` (o un sistema propio antes de `behavior`), que las hormigas la perciban en `nearestThreat`/`locate` (`behavior/threat.ts`) y, si combate, un `Foe.kind` nuevo resuelto en `CombatSystem`.
- **Nuevo estado de simulación**: en datos planos de una entidad o de `SimState`. Si vive en una clase o en un sistema (cachés, contadores privados), hay que guardarlo en `toSnapshot` y restaurarlo en `fromSnapshot` u `onRestore`; si cambia la estructura del archivo, se sube `SAVE_VERSION`. La prueba de `tests/persistence.test.ts` debe seguir pasando.
- **Nuevo evento en el registro**: una línea en `EventLog.attach` con su categoría.
- **Optimizar**: perfilar con `node --run sim -- --profile` (o `node --cpu-prof`), cambiar y comprobar que la tabla de `headless-run` es idéntica a la de antes; si el cambio altera resultados a propósito, documentarlo como cambio de comportamiento, no como optimización.
- **Nuevo mensaje al worker**: añadirlo a `worker/protocol.ts`, atenderlo en `sim.worker.ts` y exponerlo en `SimHost` (con su equivalente en `LocalHost`).
