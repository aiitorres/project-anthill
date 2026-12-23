# Arquitectura de Project Anthill

## 1. Análisis de requisitos

| Requisito | Implicación técnica |
|---|---|
| Simulación funcional, no decorativa | El modelo corre sin UI (Node, pruebas, CLI). La UI solo lee el estado. |
| Comportamiento individual autónomo | Cada hormiga tiene una FSM; sin coordinación central. Los rastros y patrones de la colonia emergen de reglas locales. |
| Recursos limitados y renovables | El alimento se conserva (prueba de conservación de masa): solo aparece por reglas de renovación explícitas. |
| Feromonas que se disipan y responden al ambiente | Campos escalares con evaporación y difusión; multiplicador ambiental conectado al clima en la Fase 4. |
| Ciclo de vida real | La población solo crece por reproducción: la reina pone huevos con las reservas, las nodrizas crían a las larvas y la casta se decide al eclosionar según lo que necesite la colonia. Sin reina, la colonia se extingue. |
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
   │ (tick)      │ (FSM, IA)   │ (mundo, fero)│ (historial) │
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
- **Espacio**: rejilla de 200×140 celdas para el terreno, el alimento y las feromonas; las hormigas tienen posición continua.
- **Pipeline por tick** (orden fijo y determinista):
  `behavior → metabolism → brood → mortality → pheromones → foodRegrowth → stats`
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

### Comportamiento (IA)
- `StateMachine` genérica **sin estado propio**: el estado vive en la entidad (`ant.state`, `ant.stateTicks`), así que una sola instancia sirve a toda una casta y el estado se puede serializar.
- Cada casta tiene su archivo en `behavior/castes/` (`queen`, `worker`, `nurse` y `scout`) y se registra en `behavior/registry.ts`.
- `behavior/steering.ts` reúne las primitivas compartidas: sensores de feromona (3 antenas), giro hacia un objetivo, deambular, locomoción con rodeo de obstáculos y depósito de rastro.
- `behavior/common.ts` reúne lo que comparten las castas: umbrales fisiológicos, `needsInterrupt`, `navigateHome`, `eatAtNest`, el estado `rest` (`makeRestState`) y `stayInNest` para las castas que trabajan dentro del nido. Los ids de estado compartidos (`rest`, `goHomeToEat`) significan lo mismo en todas las castas.
- Las necesidades fisiológicas (energía y hambre) interrumpen la tarea en curso mediante `needsInterrupt`.

### Feromonas
- Dos campos: `home` (lo dejan las que exploran y sirve para volver) y `food` (lo dejan las que vuelven con carga y sirve para reclutar).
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
  sim/         config, SimState (contratos), Simulation (composición)
  entities/    Ant, Brood, Colony, castes, metabolism, reproduction
  behavior/    StateMachine, steering, common, registry, castes/<casta>.ts
  ecosystem/   World, PheromoneField, worldgen
  systems/     un archivo por sistema del pipeline
  stats/       StatsRecorder
  ui/          App, SimRunner, theme, dom, render/, panels/ (Stats, Queen, Inspector, Controls), charts/, styles.css
tests/         *.test.ts (node:test)
scripts/       dev-server, build, headless-run, ui-smoke
docs/          documentación técnica
```

## 6. Cómo extender

- **Nueva casta**: perfil en `entities/castes.ts`, FSM en `behavior/castes/<casta>.ts`, registro en `behavior/registry.ts`, colores de sus estados en `ui/theme.ts` y pruebas en `tests/`. Para que pueda nacer, hay que añadir su demanda a `casteDemand` y `allocateCaste`.
- **Nuevo sistema**: clase que implementa `System` en `systems/`, insertada en el pipeline de `Simulation` en el punto adecuado.
- **Nuevo campo de feromona**: añadir el tipo a `PheromoneKind`, sus parámetros en `config.pheromones` y su creación en `Simulation`. `PheromoneSystem` lo procesa automáticamente.
