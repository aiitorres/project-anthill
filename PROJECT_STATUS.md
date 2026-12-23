# PROJECT_STATUS

_Última actualización: 2026-12-23 · Fase actual: **4 completada** · Próxima: **Fase 5** (pendiente de autorización)_

## Roadmap por fases

| Fase | Contenido | Estado |
|---|---|---|
| **1. Núcleo + forrajeo** | Motor determinista, mundo, feromonas, obreras con FSM, metabolismo, mortalidad, renovación de alimento, estadísticas, UI de superficie | ✅ Completada |
| **2. Reina y ciclo de vida** | Reina (puesta según reservas), huevo → larva → pupa → adulta, nodrizas, exploradoras, asignación de castas según las necesidades de la colonia, nacimientos y estado de la reina en la UI | ✅ Completada |
| **3. Hormiguero subterráneo** | Rejilla subterránea, excavación por obreras, túneles, cámara real, cámaras de cría, almacenes, cámaras de descanso, zona de residuos (cadáveres), vista subterránea | ✅ Completada |
| **4. Ecosistema dinámico** | Ciclo día/noche, estaciones, clima (la lluvia borra feromonas; la temperatura afecta a la evaporación y la actividad), vegetación que produce alimento, agua | ✅ Completada |
| **5. Amenazas** | Depredadores, soldados, feromona de alarma, evasión de amenazas, colonias rivales con territorio y combate | ⏭ Siguiente (no se empieza sin autorización) |
| **6. UI y estadísticas avanzadas** | Zoom y desplazamiento, historial extendido, registro de eventos, guardar y cargar partida (serialización), exportar datos | Pendiente |
| **7. Escala y rendimiento** | Rejilla espacial, simulación en un Web Worker, presupuestos de rendimiento, comprobación de tipos en CI | Pendiente |

## ✅ Funcionalidades terminadas

### Fase 4 · Ecosistema dinámico

**Reloj y clima** (`ecosystem/climate.ts`, `systems/EnvironmentSystem.ts`)
- Nuevo sistema `environment`, el primero de cada tick: `environment → nest → behavior → metabolism → brood → mortality → corpses → pheromones → vegetation → stats`.
- **Día y noche**: luz entre las 6:00 y las 18:00, atenuada por nubes y lluvia.
- **Estaciones**: 10 días cada una (1 año = 40 días = 72 000 ticks). La partida empieza a mediados de primavera.
- **Temperatura**:
  - Aire: estacional (unos 26 °C a mitad del verano, unos 4 °C a mitad del invierno), con un ciclo diario de ±5 °C y más frío con nubes o lluvia.
  - Suelo, que es la del hormiguero: sigue la media estacional con 3 días de inercia, sin ciclo diario, y no baja de 5 °C.
- **Tiempo atmosférico**: episodios de despejado, nublado o lluvia (con intensidad) de 300 a 1200 ticks. La lluvia es más probable en otoño y primavera.
- **Humedad del suelo y charcos**: la lluvia los sube; el sol, el calor y el drenaje los bajan.

**Efectos reales del clima** (todos los factores valen 1 a 20 °C)
- **Metabolismo ectotermo**: el hambre, el gasto de energía y el envejecimiento escalan con la temperatura de la capa (aire fuera, suelo dentro). A 5 °C van 4 veces más lentos: la colonia pasa el invierno con sus reservas.
- **Velocidad**: con frío caminan más despacio (hasta el 30 %), por un multiplicador `ant.speedMul` que aplican todas las primitivas de movimiento.
- **Cría**: el desarrollo y el hambre de las larvas escalan con la temperatura del nido; en invierno, la cría casi se detiene.
- **Puesta**: escala con la temperatura del nido; **por debajo de 10 °C la reina no pone**. La tarjeta de la reina muestra cuánto la frena el frío.
- **Feromonas**: el calor acelera la evaporación y la lluvia la multiplica hasta por 7 (lava los rastros). Un charco borra la feromona de sus celdas.
- **Intemperie**: con tormenta (lluvia ≥ 0,75) o helada (≤ 0 °C), o atrapada en un charco, una hormiga fuera del nido pierde salud. Hay una nueva causa de muerte, `exposure` ("intemperie").

**Comportamiento**
- Las obreras no salen a forrajear con lluvia (≥ 0,25) ni con menos de 6 °C. Si están fuera cuando empieza, pasan a **Resguardándose** (`shelter`), vuelven al nido y quedan en reserva, disponibles para excavar o retirar cadáveres. Cuando escampa, vuelven a salir.
- Las exploradoras, además, **solo salen con luz** (se orientan por la vista): de noche se resguardan.
- Las hormigas que vuelven con comida terminan su viaje aunque llueva.

**Agua** (`World`, `worldgen`)
- **Estanques** (3 por defecto): agua permanente e intransitable.
- **Hondonadas** (5) y **orillas** de los estanques: con la lluvia se encharcan, las zonas más hondas primero.
- Un charco es intransitable mientras dura, borra el rastro y conserva la comida que tenga debajo. Las hormigas atrapadas por la crecida nadan a la orilla y sufren daño.
- Las plantas junto a un estanque no sufren sequía y producen más.

**Vegetación** (`systems/VegetationSystem.ts`, sustituye a la renovación con tope de la Fase 1)
- 18 plantas en terreno firme, una cuarta parte en las orillas. Son la única fuente renovable de comida.
- Producción = `plantRate × luz × estación × agua`. Por estación: primavera ×1, verano ×1,3, otoño ×0,8 e invierno ×0,05. El agua es la humedad del suelo, o garantizada junto a un estanque.
- El alimento cae alrededor de la planta, hasta 40 unidades por planta y 1400 en el mundo. Se anuncia con `food:spawned`, así que la conservación de masa sigue comprobándose.
- Como las plantas están en sitios fijos, las obreras forman rastros estables hacia ellas.

**Interfaz**
- Reloj con hora, estación y día, icono y descripción del tiempo, y temperatura del aire y del nido. Al pasar el ratón, la humedad y el nivel de los charcos.
- Superficie:
  - estanques y charcos en azul, y las hondonadas más oscuras;
  - plantas como brotes que crecen con lo que han producido (pardos en invierno);
  - tinte nocturno según la luz y trazos de lluvia según su intensidad.
- Subterráneo: el cielo sobre el corte sigue la luz del día.
- Nueva gráfica **Historia · clima**: aire, nido y lluvia, con soporte de valores negativos (heladas). La gráfica de población añade las hormigas fuera del nido.
- Mortalidad con la causa "intemperie". Nuevo estado "Resguardándose" con su color.
- `node --run sim` añade estación, temperatura y tiempo.

**Pruebas** (100 en total, 18 nuevas en `tests/climate.test.ts`)
- Funciones puras: estaciones, luz, curvas de temperatura, factores a 20 °C, puesta nula con frío, evaporación por calor y lluvia, y agua para las plantas.
- Reloj: las cuatro estaciones en orden, y el suelo con menos amplitud térmica que el aire. Tiempo atmosférico por episodios y determinista.
- Feromonas: la lluvia y el calor las eliminan antes.
- Charcos: bloquean, borran el rastro, conservan la comida y se secan. Una hormiga atrapada nada a la orilla y sufre daño. La tormenta mata por exposición (causa `exposure`). El frío reduce la velocidad.
- Comportamiento: sin forrajeo con lluvia y vuelta al escampar; la obrera sorprendida por la lluvia se resguarda; las exploradoras solo salen con luz; el frío reduce el hambre, el desarrollo y la puesta.
- Vegetación: solo produce de día; la comida generada se anuncia; tope por planta; más en verano que en invierno y más junto al agua. El mundo generado tiene estanques, hondonadas y plantas.
- Integración en un año comprimido: la colonia y la reina pasan el invierno, la puesta invernal es mínima, vuelve a poner en primavera y casi no hay muertes por hambre.
- Las pruebas de comportamiento anteriores usan un clima estable (`STABLE_CLIMATE`, 20 °C y sin lluvia) para no depender del clima.
- Prueba de humo: reloj con estación, tiempo y temperatura, y gráfica de clima. Si el tiempo deja a todas las hormigas bajo tierra, omite el clic en superficie en vez de fallar.

**Comprobación manual**
- **Partida por defecto, 2 años** (80 días, semilla 1337):
  - la población crece de 80 a unas 160-180 adultas y se estabiliza, con la reina viva;
  - ninguna muerte por hambre, intemperie ni de cría;
  - en invierno no hay puesta, la cría se detiene y las reservas bajan (888 → 763 el primer invierno, 1110 → 1014 el segundo); en primavera vuelve la puesta y las reservas se recuperan.
- **Clima de una partida** (semilla 1337, 1 año): 74 episodios de tiempo (31 de lluvia). Los charcos llegan a cubrir hasta 537 celdas y se secan. 146 hormigas sufrieron daño por intemperie, pero ninguna murió: se resguardan a tiempo. Las exploradoras no salen de noche, y las plantas produjeron unas 2900 unidades, más las de la orilla.
- **8 semillas con el ciclo de vida acelerado**, durante un año: ninguna hormiga dentro de la tierra ni atascada, y sin muertes de cría ni por hambre. Con obreras de solo 4 días de vida, la colonia llega a la primavera muy mermada (unas 5 adultas y la reina): es lo esperable con vidas tan cortas frente a un invierno de 10 días.

**Problemas encontrados y corregidos durante la fase**
- Las hondonadas se inundaban enteras con cualquier lluvia larga. Ajusté el ritmo de subida y drenaje de los charcos.
- Con vidas cortas (configuración de prueba acelerada), un invierno sin puesta extinguía la colonia, porque las obreras morían de vejez antes de la primavera. Ahora el envejecimiento también se ralentiza con el frío (edad fisiológica), como en los insectos reales.
- **Error de la Fase 3 que destapó el clima**: una exploradora que descansaba bajo tierra a mitad de un aviso lo reanudaba con la navegación de superficie y atravesaba la tierra. Ahora, bajo tierra, el aviso se da por entregado. Tiene prueba de regresión.

### Fase 3 · Hormiguero subterráneo

**Subsuelo** (`ecosystem/Underground.ts`)
- Rejilla de 100×60 celdas en corte vertical: tierra, roca (no se puede excavar) y excavada. La entrada está en la fila 0 y conecta con el nido de superficie.
- Cámaras de cinco tipos, cada una un disco con su túnel de acceso: **real**, **cría**, **almacén**, **descanso** y **residuos**.
- Campos de distancia (BFS) con caché por destino, que se invalidan al excavar.
- Las hormigas tienen capa (`layer`) y se mueven de verdad por los túneles; nada se teletransporta salvo el paso por la entrada.

**Planificador** (`ecosystem/nestPlanner.ts`)
- Nido inicial: pozo, cámara real, una cámara de cría y un almacén ya excavados. Descanso y residuos quedan planificados desde el principio, y son lo primero que excavan las obreras.
- Cada 300 ticks se revisa la ocupación y se planifican las cámaras que faltan (umbral del 75 %, como máximo 2 planes a la vez):
  - **residuos**: cuando se llenan de cadáveres;
  - **cría**: cuando no queda sitio para la cría;
  - **almacenes**: cuando están llenos, pero solo hasta 5 unidades de capacidad por adulto;
  - **descanso**: según la población.
- Ubicación: dentro de la franja de profundidad de cada tipo (la real, la más honda; residuos, cerca de la superficie), sin solaparse con otras cámaras, eligiendo el sitio con el túnel más corto. El túnel rodea la roca.

**Obreras: nuevas tareas** (`behavior/castes/worker.ts`)
- **Guardar** (`store`): al volver con comida bajan al almacén. Si está lleno, esperan allí con la carga hasta que haya sitio.
- **Reserva** (`idle`): si saben que los almacenes están llenos, no salen a forrajear; esperan en una cámara de descanso, disponibles para otras tareas.
- **Excavar** (`dig` y `haulSoil`): trabajan una celda del frente de excavación (como mucho 2 obreras por celda y 80 ticks de trabajo) y sacan cada carga de tierra al exterior, donde crece el montículo.
- **Retirar cadáveres** (`undertake` y `haulCorpse`): llevan los cadáveres del nido (y los de junto a la entrada) a la cámara de residuos, encadenando uno tras otro mientras queden.
- Reclutamiento con el mismo umbral de respuesta que la asignación de casta: el estímulo es el déficit de trabajadoras para cada tarea, que calcula `NestSystem`.
- Comer y descansar ocurren en su cámara: se come en el almacén y se recupera energía 3 veces más rápido en una cámara de descanso.

**Reina y cría en sus cámaras**
- La reina vive en la cámara real y pone allí los huevos. **No pone si las cámaras de cría están llenas.**
- Las nodrizas trasladan los huevos de la cámara real a una cámara de cría con sitio, van al almacén por comida (se llenan la boca y alimentan a varias larvas seguidas) y llevan comida a la reina.
- Las adultas nacen bajo tierra; obreras y exploradoras salen a la superficie.

**Cadáveres** (`entities/Corpse.ts`, `systems/CorpseSystem.ts`)
- Cada muerte, de adulta o de larva, deja un cadáver, que se descompone en 6 días.
- **Higiene**: cada cadáver sin retirar en una cámara daña a la cría de esa cámara. Retirarlos tiene efecto real.
- Si una hormiga muere bajo tierra con comida, la comida vuelve a las reservas. Si llevaba un huevo o un cadáver, lo deja donde muere.

**Regulación que emerge del espacio** (corrige el error conocido 2 de la Fase 2)
- La partida por defecto llega al día 60 con unas 1300 unidades de reserva, frente a unas 12 800 en la Fase 2: las reservas quedan acotadas por la capacidad de los almacenes.
- Con los almacenes llenos, gran parte de las obreras pasa a la reserva y el forrajeo baja.
- La población sigue creciendo (unas 228 adultas al día 60) y el hormiguero crece con ella: 12 cámaras al día 60.

**Interfaz**
- Pestañas **Superficie | Subterráneo** (tecla `V`). La vista subterránea muestra el corte con la tierra, la roca, los túneles y las cámaras coloreadas por tipo con su etiqueta, las celdas planificadas con su progreso, los almacenes llenándose, la cría, los cadáveres, las hormigas (con comida o tierra) y la reina.
- Tarjeta **Hormiguero**: ocupación por tipo de cámara (almacenes, cría, descanso y residuos), excavaciones en curso, celdas restantes, excavadoras, tierra sacada y cadáveres.
- En superficie: solo se ven las hormigas que están fuera, más el montículo de tierra y los cadáveres.
- El inspector indica dónde está cada hormiga (superficie, túnel o cámara) y qué carga lleva. Se puede seleccionar en cualquiera de las dos vistas.
- `node --run sim` añade columnas de cámaras, tierra, cadáveres y hormigas bajo tierra.

**Pruebas** (83 en total, 20 nuevas en `tests/nest.test.ts`)
- Rejilla: excavación, invalidación de campos, completado de cámaras, BFS con celdas inalcanzables y frente de excavación.
- Planificador: el nido inicial está conectado; las cámaras nuevas no se solapan y quedan conectadas; el túnel rodea la roca; y `chambersNeeded`, incluido que no amplía almacenes sobrados ni repite planes.
- Excavación: una obrera excava y saca la tierra; varias completan las cámaras, la capacidad aumenta y cada celda excavada es una carga de tierra.
- Almacenes: límite de capacidad; la obrera espera con la carga y guarda cuando hay sitio; reserva en el nido y vuelta al forrajeo.
- La reina no pone con la cría al completo; las nodrizas trasladan los huevos.
- Cadáveres: se retiran a residuos y se descomponen; los que no se retiran contaminan a la cría.
- La cámara de descanso multiplica la recuperación.
- Integración: ninguna hormiga ni cría queda dentro de la tierra, el nido crece, las reservas no superan la capacidad, la comida se conserva y la simulación es determinista.
- Pruebas de la Fase 2 adaptadas a las cámaras (reina en la cámara real, nodrizas que van al almacén).
- Prueba de humo: panel del hormiguero, pestaña Subterráneo, la reina inspeccionada en la cámara real y la tecla `V`.

**Comprobación manual**: 8 semillas con el ciclo acelerado durante 12 días: ninguna hormiga dentro de la tierra ni atascada en una tarea, sin muertes de cría, nacimientos ≈ muertes, población estable en unas 75 adultas y la reina viva.

**Problemas encontrados y corregidos durante la fase**
- Al principio la colonia planificaba almacenes sin fin, porque la comida sobra. Ahora los almacenes se dimensionan por adulto (`storagePerAdult`).
- Con los viajes reales al almacén, las nodrizas no daban abasto y morían larvas. Lo resolví con que la nodriza alimente a varias larvas por viaje y con una nodriza por cada 4 larvas (antes 6).
- Las olas de muertes dejaban cadáveres en la cámara de cría y contaminaban a las pupas. Ahora pueden retirarlos hasta 5 obreras, que encadenan cadáveres.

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
- Nuevo sistema `brood` en el pipeline (secuencia actual, desde la Fase 4: `environment → nest → behavior → metabolism → brood → mortality → corpses → pheromones → vegetation → stats`).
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
- Alimento por celda, **limitado** (tope `maxWorldFood`) y **renovable** (en la Fase 1, un parche nuevo cada cierto tiempo; desde la Fase 4, lo producen las plantas).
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
- Depredadores, colonias rivales, defensa y evasión de amenazas (Fase 5).
- Zoom y desplazamiento, guardar y cargar partida, registro de eventos (Fase 6).
- Posibles ampliaciones fuera del roadmap actual: vuelos nupciales y reinas nuevas, polietismo por edad, varias entradas al hormiguero, remodelación o abandono de cámaras.

## 🐞 Errores conocidos y limitaciones
| # | Descripción | Gravedad |
|---|---|---|
| 1 | **No hay comprobación de tipos**: el entorno no tiene npm/tsc. Node elimina los tipos sin verificarlos. El `tsconfig.json` está listo para `tsc --noEmit` en cuanto haya npm. | Media |
| 2 | **Navegación subterránea omnisciente**: bajo tierra las hormigas siguen campos BFS, como si conocieran el mapa del nido. No hay feromonas subterráneas, ni congestión (los túneles tienen 1 celda de ancho y las hormigas se cruzan sin chocar), y hay una sola entrada. | Baja |
| 3 | Las reservas pueden **superar la capacidad en unas décimas**: `putBack` (sobrantes de las nodrizas, comida de las que mueren bajo tierra) no comprueba el límite, porque esa comida ya estaba dentro. Es intencionado para conservar la masa; la UI puede mostrar, por ejemplo, 222,6/222. | Baja |
| 4 | **La comida apenas escasea**: las plantas y los parches iniciales mantienen unas 700-1100 unidades en el mundo, y la comida del suelo no se estropea. El forrajeo lo limita sobre todo la capacidad de los almacenes y, ahora, el clima, no la escasez. Una ampliación natural: que la comida del suelo se pudra o la coman otros animales (Fase 5). | Informativa |
| 5 | **El espacio subterráneo es finito** (100×60): cuando no hay sitio para una cámara, no se planifica y no hay ningún aviso en la UI. Las cámaras no se remodelan ni se abandonan. | Baja |
| 6 | Rendimiento: unos 1840 ticks/s en la partida por defecto de 2 años (unos 2350 en la Fase 3: el entorno, la inundación y la vegetación cuestan algo). `findAnt`, `findBrood` y `findCorpse`, y la búsqueda de objetivos de nodrizas y retiradoras, siguen siendo lineales. Se optimizará con índices en la Fase 7. | Baja |
| 7 | Sincronización: las hormigas creadas a la vez actúan en oleadas, y se nota en la primera ola de muertes por vejez. | Baja |
| 8 | La reina come sola de las reservas si su hambre es crítica, aunque esté lejos del almacén. Es una simplificación que representa la trofalaxia con cualquier obrera. Y sigue el error 6 de la Fase 2: muere de hambre en aproximadamente un día sin comida. | Baja |
| 9 | Los cadáveres de la superficie lejos del nido solo se descomponen. El montículo de tierra es un contador visual, sin efecto en el mundo. | Informativa |
| 10 | El rodeo de obstáculos en superficie es heurístico: no está garantizado con rocas muy cóncavas, ni con charcos que crecen alrededor de una hormiga. | Baja |
| 11 | **El clima es uniforme en todo el mapa** (no hay microclimas, sombra ni viento), y **la lluvia no afecta al subsuelo**: el hormiguero no se inunda. | Baja |
| 12 | **El agua no se bebe**: no hay sed; el agua actúa como obstáculo, como peligro (charcos) y como fuente de riego para las plantas. | Informativa |
| 13 | La **edad es fisiológica**: avanza más despacio con frío. El inspector y la tarjeta de la reina muestran esa edad, que con frío va por detrás del calendario. | Informativa |
| 14 | Una hormiga atrapada por la crecida nada en línea recta hacia la celda seca más cercana. Si hay roca justo en medio, puede quedarse quieta en el agua (y sufrir daño) hasta que el charco baje. No se ha visto en las pruebas. | Baja |
| 15 | La noche solo afecta directamente a las exploradoras; a las obreras, a través de la temperatura (las noches frías las aletargan o las retienen). | Informativa |

**Corregido en la Fase 3**: el error 2 de la Fase 2 (reservas que crecían sin límite) y el error 7 (la cría casi no se veía: ahora tiene su propia vista).

**Corregido en la Fase 4**: una exploradora que descansaba bajo tierra a mitad de un aviso atravesaba la tierra al reanudarlo (error latente de la Fase 3; con prueba de regresión).

No hay errores críticos abiertos.

## ➡️ Próxima fase: Fase 5 · Amenazas (no se empieza sin autorización)
1. **Feromona de alarma**: un tercer campo (`alarm`), de evaporación rápida, que deja quien detecta una amenaza o recibe daño. Atrae a las soldados y hace huir a las demás.
2. **Soldados**: registrar su perfil y su FSM (patrullar, acudir a la alarma, combatir, volver), con su demanda en `casteDemand`/`allocateCaste`, que crecerá cuando haya amenazas recientes.
3. **Depredadores** (por ejemplo, arañas o pájaros): una entidad nueva con su propio comportamiento (cazar hormigas en superficie, mejor de día) y un sistema que los genera según la estación. Las hormigas los evitan.
4. **Combate**: daño, salud y muerte por ataque (nueva causa de muerte), con cadáveres que se retiran igual que ahora.
5. **Colonias rivales**: una segunda colonia con su propio nido, feromonas propias y territorio. Disputa por las plantas y combate en las fronteras.
6. **Interfaz**: amenazas en el mapa, alarma visible, soldados en la distribución por castas y registro de ataques.
7. **Pruebas**: alarma (depósito, evaporación y respuesta), soldados que acuden y combaten, huida de las obreras, depredación, que una colonia sin defensa pierda más hormigas, y determinismo con dos colonias.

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
15. **El hormiguero es una segunda capa, no una extensión del mapa de superficie** (Fase 3). Cada hormiga tiene `layer` y coordenadas de su capa; la única conexión es la entrada. Mantiene las feromonas y el terreno de superficie intactos, y permite dos vistas independientes.
16. **Navegación subterránea por campos de distancia con caché** (Fase 3). Un BFS por destino (tipo de cámara, celda o entrada), que se recalcula solo cuando se excava. Es barato (6000 celdas) y garantiza que ninguna hormiga atraviese la tierra.
17. **El espacio regula a la colonia** (Fase 3). Los almacenes limitan las reservas, las cámaras de cría limitan la puesta y la colonia excava según su ocupación. Es la forma de que las reservas no crezcan sin límite sin añadir reglas artificiales.
18. **Las reservas siguen siendo un total por colonia** (Fase 3). La capacidad la dan las cámaras de almacén, y para guardar o sacar comida hay que ir físicamente a una de ellas, pero no se lleva la cuenta de cuánta comida hay en cada cámara. Simplifica la contabilidad (la conservación de masa no cambia) sin perder el efecto espacial.
19. **Las tareas de obrera se reclutan con el mismo umbral de respuesta que las castas** (Fase 3). `NestSystem` publica la demanda y cada obrera decide localmente en puntos de decisión (al guardar, en reserva, al sacar tierra). No hay asignación central.
20. **Las pruebas no deben depender de coordenadas que caigan en tierra por casualidad.** Los helpers `inChamber` y `chamberPoint` colocan a las entidades en celdas excavadas reales.
21. **El clima es un estado plano más funciones puras** (Fase 4). `Environment` vive en `SimState`; `climate.ts` contiene las curvas (temperatura, luz, factores) sin acceso al estado, y `EnvironmentSystem` las aplica. Se pueden probar aisladas y la UI solo lee.
22. **20 °C es la referencia neutra** (Fase 4): todos los factores climáticos valen 1 a esa temperatura. Así, las pruebas de comportamiento usan `STABLE_CLIMATE` y no cambian al añadir el clima.
23. **El clima actúa por mecanismos fisiológicos, no por reglas especiales** (Fase 4). El frío escala el metabolismo, el envejecimiento, el desarrollo, la puesta y la velocidad. La supervivencia invernal emerge de eso y de las reservas, sin ningún "modo invierno" programado.
24. **La comida solo la crean las plantas** (Fase 4), y se anuncia con `food:spawned` para la contabilidad de masa. La comida de una celda encharcada se conserva; no se pierde.
25. **El agua reutiliza `obstacles`** (Fase 4): 1 = roca, 2 = estanque, y una máscara `flooded` para los charcos temporales. `isBlocked` los trata igual, así que todos los comportamientos los evitan sin cambiar su código. La feromona no se difunde por el agua.
