<div align="center">

# Project Anthill

**Simulación autónoma y emergente de una colonia de hormigas en TypeScript puro.**

[![CI](https://github.com/aiitorres/project-anthill/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aiitorres/project-anthill/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%E2%89%A5%2023.6-5fa04e?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Web Worker](https://img.shields.io/badge/simulaci%C3%B3n-Web%20Worker-6b4a2b)
![Dependencies](https://img.shields.io/badge/dependencias-0-brightgreen)

<br>

<img width="1852" height="956" alt="Vista general de la superficie" src="https://github.com/user-attachments/assets/77a4e0ef-87c4-4c93-8367-5d01ef3692ec" />

</div>

---

Cada hormiga decide por sí misma mediante una máquina de estados, sus necesidades y lo que percibe a su alrededor. Los rastros de forrajeo y el comportamiento de la colonia **emergen** de esas reglas locales, sin estar programados.

> [!NOTE]
> La simulación corre en un **Web Worker** (hilo aparte), manteniendo la interfaz fluida incluso a **100×**. Puedes añadir `?worker=0` a la URL para ejecutarla en el hilo principal.

## Características principales

### Castas y organización social
La colonia tiene una **reina** que pone huevos según las reservas disponibles. Cada adulta recibe su casta al eclosionar, adaptándose dinámicamente a lo que necesite la colonia en ese momento:
- **Nodrizas:** cuidan y crían a las larvas.
- **Exploradoras:** descubren y marcan nuevas fuentes de comida.
- **Obreras:** recolectan recursos y mantienen la colonia.
- **Soldados:** acuden a la señal de alarma para defender el territorio.

### Hormiguero subterráneo dinámico
Bajo tierra, la colonia excava su propio hormiguero según sus necesidades: cámara real, cámaras de cría, almacenes de capacidad limitada, cámaras de descanso y una zona de residuos adonde llevan los cadáveres. La pestaña **Subterráneo** permite inspeccionarlo en corte vertical.

<p align="center">
  <img width="1845" height="949" alt="Vista subterránea en corte vertical" src="https://github.com/user-attachments/assets/63dcca40-4f7a-4226-99d3-7eda3a6d246b" />
</p>

### Mundo vivo y estaciones
El entorno cambia constantemente con ciclos de día y noche, estaciones del año, lluvias que borran rastros y encharcan las zonas bajas, y temperaturas que aceleran o aletargan a las hormigas.
- La comida es producida por las plantas según la estación, la luz y el agua.
- En **invierno**, la colonia detiene el forrajeo y la cría para sobrevivir de sus reservas almacenadas.

### Peligros, alarma y combate
La superficie está habitada por **arañas** cazadoras y una **colonia rival** que compite por los recursos y defiende su territorio. Cuando una hormiga es atacada, libera feromona de alarma: las obreras huyen y las soldados acuden a combatir. Cuanto más amenazada se siente la colonia, mayor proporción de soldados cría.

<p align="center">
  <img width="1452" height="828" alt="Combate y peligros en superficie" src="https://github.com/user-attachments/assets/5fe9e49d-0dd0-4558-97e2-57ae90b5a72e" />
</p>

---

## Requisitos y uso

- **Node.js ≥ 23.6** *(desarrollado con Node 26)*
- **Cero dependencias:** no hace falta ejecutar `npm install`.

| Comando | Descripción |
| :--- | :--- |
| `node --run dev` | Inicia el servidor de desarrollo en `http://localhost:5173` (`?seed=N` para fijar el mundo) |
| `node --run test` | Ejecuta las pruebas automatizadas |
| `node --run sim -- --ticks 72000 --seed 7` | Simulación sin interfaz con tabla de evolución (`72 000 ticks` = 1 año) |
| `node --run sim -- --ticks 18000 --profile` | Igual que el anterior, mostrando el tiempo de cada sistema del pipeline |
| `node --run sim -- --ticks 72000 --save p.anthill.gz` | Simula y guarda la partida al terminar (`--load` la continúa; se abre en la UI) |
| `node --run build` | Genera el build estático en `dist/` |
| `node --run check:ui -- captura.png` | Prueba de humo en Chrome real *(requiere `playwright-core`; ver el script)* |

---

## Controles

| Acción | Tecla / Control |
| :--- | :--- |
| **Pausar / Reanudar** | <kbd>Espacio</kbd> |
| **Velocidad (1× – 100×)** | <kbd>1</kbd> – <kbd>7</kbd> |
| **Alternar Superficie / Subterráneo** | <kbd>V</kbd> |
| **Reiniciar simulación** | <kbd>R</kbd> |
| **Inspeccionar hormiga** | `Clic` sobre ella |
| **Deseleccionar** | <kbd>Esc</kbd> |
| **Zoom** | `Rueda del ratón` o <kbd>+</kbd> / <kbd>-</kbd> |
| **Mover cámara** | `Arrastrar` |
| **Ver mapa completo** | <kbd>0</kbd> |
| **Seguir hormiga seleccionada** | <kbd>F</kbd> |
| **Guardar / Cargar (navegador)** | <kbd>Ctrl</kbd>+<kbd>S</kbd> / <kbd>Ctrl</kbd>+<kbd>O</kbd> |

> [!TIP]
> Desde el menú **Partida** también puedes descargar y abrir archivos `.anthill.gz`, además de exportar las estadísticas a **CSV**.

---

## Documentación

- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — Arquitectura, capas y cómo extender el proyecto.
- **[PROJECT_STATUS.md](PROJECT_STATUS.md)** — Estado actual, tareas pendientes, errores conocidos y roadmap.
