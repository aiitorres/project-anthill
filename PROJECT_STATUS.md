# PROJECT_STATUS

_Última actualización: 2026-12-22 · Fase actual: **3 completada** · Próxima: **Fase 4**_

## Roadmap por fases

| Fase | Contenido | Estado |
|---|---|---|
| **1. Núcleo + forrajeo** | Motor determinista, mundo, feromonas, obreras con FSM, metabolismo, mortalidad, renovación de alimento, estadísticas, UI de superficie | ✅ Completada |
| **2. Reina y ciclo de vida** | Reina (puesta según reservas), huevo → larva → pupa → adulta, nodrizas, exploradoras, asignación de castas según las necesidades de la colonia, nacimientos y estado de la reina en la UI | ✅ Completada |
| **3. Hormiguero subterráneo** | Rejilla subterránea, excavación por obreras, túneles, cámara real, cámaras de cría, almacenes, cámaras de descanso, zona de residuos (cadáveres), vista subterránea | ✅ Completada |
| **4. Ecosistema dinámico** | Ciclo día/noche, estaciones, clima (la lluvia borra feromonas; la temperatura afecta a la evaporación y la actividad), vegetación que produce alimento, agua | ⏭ Siguiente |
| **5. Amenazas** | Depredadores, soldados, feromona de alarma, evasión de amenazas, colonias rivales con territorio y combate | Pendiente |
| **6. UI y estadísticas avanzadas** | Zoom y desplazamiento, historial extendido, registro de eventos, guardar y cargar partida (serialización), exportar datos | Pendiente |
| **7. Escala y rendimiento** | Rejilla espacial, simulación en un Web Worker, presupuestos de rendimiento, comprobación de tipos en CI | Pendiente |

## ✅ Funcionalidades terminadas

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
- Nuevo sistema `brood` en el pipeline (desde la Fase 3: `nest → behavior → metabolism → brood → mortality → corpses → pheromones → foodRegrowth → stats`).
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
- Día/noche, estaciones, clima, vegetación y agua (Fase 4).
- Depredadores, colonias rivales, defensa y evasión de amenazas (Fase 5).
- Zoom y desplazamiento, guardar y cargar partida, registro de eventos (Fase 6).
- Posibles ampliaciones fuera del roadmap actual: vuelos nupciales y reinas nuevas, polietismo por edad, varias entradas al hormiguero, remodelación o abandono de cámaras.

## 🐞 Errores conocidos y limitaciones
| # | Descripción | Gravedad |
|---|---|---|
| 1 | **No hay comprobación de tipos**: el entorno no tiene npm/tsc. Node elimina los tipos sin verificarlos. El `tsconfig.json` está listo para `tsc --noEmit` en cuanto haya npm. | Media |
| 2 | **Navegación subterránea omnisciente**: bajo tierra las hormigas siguen campos BFS, como si conocieran el mapa del nido. No hay feromonas subterráneas, ni congestión (los túneles tienen 1 celda de ancho y las hormigas se cruzan sin chocar), y hay una sola entrada. | Baja |
| 3 | Las reservas pueden **superar la capacidad en unas décimas**: `putBack` (sobrantes de las nodrizas, comida de las que mueren bajo tierra) no comprueba el límite, porque esa comida ya estaba dentro. Es intencionado para conservar la masa; la UI puede mostrar, por ejemplo, 222,6/222. | Baja |
| 4 | Con la comida que sobra en el mundo por defecto, **la mayoría de las obreras pasa mucho tiempo en reserva** (unas 150-210 de 228 bajo tierra al día 60). Es la regulación esperada; la Fase 4, con estaciones y escasez, hará que el forrajeo varíe. | Informativa |
| 5 | **El espacio subterráneo es finito** (100×60): cuando no hay sitio para una cámara, no se planifica y no hay ningún aviso en la UI. Las cámaras no se remodelan ni se abandonan. | Baja |
| 6 | Rendimiento: unos 2350 ticks/s en la partida por defecto de 60 días (mejora frente a la Fase 2, porque las obreras en reserva cuestan poco). `findAnt`, `findBrood` y `findCorpse`, y la búsqueda de objetivos de nodrizas y retiradoras, siguen siendo lineales. Se optimizará con índices en la Fase 7. | Baja |
| 7 | Sincronización: las hormigas creadas a la vez actúan en oleadas, y se nota en la primera ola de muertes por vejez. | Baja |
| 8 | La reina come sola de las reservas si su hambre es crítica, aunque esté lejos del almacén. Es una simplificación que representa la trofalaxia con cualquier obrera. Y sigue el error 6 de la Fase 2: muere de hambre en aproximadamente un día sin comida. | Baja |
| 9 | Los cadáveres de la superficie lejos del nido solo se descomponen. El montículo de tierra es un contador visual, sin efecto en el mundo. | Informativa |
| 10 | El rodeo de obstáculos en superficie es heurístico: no está garantizado con rocas muy cóncavas. | Baja |

**Corregido en la Fase 3**: el error 2 de la Fase 2 (reservas que crecían sin límite) y el error 7 (la cría casi no se veía: ahora tiene su propia vista).

No hay errores críticos abiertos.

## ➡️ Próxima fase: Fase 4 · Ecosistema dinámico
1. Reloj ambiental: ciclo día/noche (1 día = 1800 ticks) y estaciones, con un nuevo sistema `EnvironmentSystem` al principio de la secuencia de cada tick.
2. Temperatura y actividad: el frío reduce la velocidad y la actividad de forrajeo; el calor acelera la evaporación de las feromonas (`PheromoneSystem.evaporationMultiplier` ya está preparado para eso).
3. Lluvia: borra o diluye las feromonas de superficie y obliga a resguardarse en el nido (las obreras en reserva ya existen).
4. Vegetación que produce alimento según la estación, en lugar de la renovación con tope de la Fase 1 (`FoodRegrowthSystem`).
5. Agua: charcos o fuentes que las hormigas evitan o aprovechan.
6. Interfaz: indicador de hora, estación y clima, tinte nocturno en el mapa y gráficas con la estacionalidad.
7. Pruebas: ciclos, efecto del clima en las feromonas, producción estacional, conservación de la comida con vegetación y supervivencia de la colonia a un invierno.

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
