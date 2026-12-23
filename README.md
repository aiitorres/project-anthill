# Project Anthill

[![CI](https://github.com/aiitorres/project-anthill/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aiitorres/project-anthill/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%E2%89%A5%2023.6-5fa04e?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Web Worker](https://img.shields.io/badge/simulaci%C3%B3n-Web%20Worker-6b4a2b)

Simulación autónoma de una colonia de hormigas. Cada hormiga decide por sí misma
con una máquina de estados, sus necesidades y lo que percibe a su alrededor; los
rastros de forrajeo de la colonia **emergen** de esas reglas locales, sin estar
programados.
<img width="1852" height="956" alt="image" src="https://github.com/user-attachments/assets/77a4e0ef-87c4-4c93-8367-5d01ef3692ec" />
La colonia tiene una reina que pone huevos según las reservas. Las nodrizas crían
a las larvas, las exploradoras descubren y marcan comida nueva y las obreras la
recolectan. Cada adulta recibe su casta al eclosionar, según lo que necesite la
colonia en ese momento.

Bajo tierra, la colonia excava su hormiguero según lo que necesite: cámara real,
cámaras de cría, almacenes de capacidad limitada, cámaras de descanso y una zona
de residuos adonde se llevan los cadáveres. La pestaña "Subterráneo" lo muestra
en corte vertical.
<img width="1848" height="956" alt="image" src="https://github.com/user-attachments/assets/d1aebd86-c15c-458a-af02-443e0dbf2110" />
El mundo cambia con el tiempo: hay día y noche, estaciones, lluvia que borra los
rastros y encharca las zonas bajas, y temperaturas que aceleran o aletargan a las
hormigas. La comida la producen las plantas según la estación, la luz y el agua.
En invierno la colonia deja de forrajear y de criar, y vive de lo que almacenó.
<img width="1853" height="964" alt="image" src="https://github.com/user-attachments/assets/8446bc1e-ce44-4e8d-ab23-20f46298154d" />



Hay peligros: arañas que cazan en superficie y una colonia rival que compite por
la comida y defiende su territorio. Quien es atacada deja feromona de alarma; las
obreras huyen y las soldados acuden y combaten. Cuanto más amenazada se siente la
colonia, más soldados cría.
<img width="1452" height="828" alt="image" src="https://github.com/user-attachments/assets/5fe9e49d-0dd0-4558-97e2-57ae90b5a72e" />

La simulación corre en un Web Worker (hilo aparte), así que la interfaz sigue fluida incluso a 100×; con `?worker=0` corre en el hilo principal.

## Requisitos
- Node.js ≥ 23.6 (desarrollado con Node 26). **Sin dependencias**: no hace falta `npm install`.

## Comandos
| Comando | Qué hace |
|---|---|
| `node --run dev` | Servidor de desarrollo → http://localhost:5173 (`?seed=N` para fijar el mundo) |
| `node --run test` | Pruebas automatizadas |
| `node --run sim -- --ticks 72000 --seed 7` | Simulación sin interfaz con tabla de evolución (72 000 ticks = 1 año) |
| `node --run sim -- --ticks 18000 --profile` | Igual, con el tiempo de cada sistema del pipeline |
| `node --run sim -- --ticks 72000 --save p.anthill.gz` | Igual, y guarda la partida al terminar (`--load` la continúa; se abre en la interfaz) |
| `node --run build` | Build estático en `dist/` |
| `node --run check:ui -- captura.png` | Prueba de humo en Chrome real (requiere playwright-core; ver el script) |

## Controles
`Espacio` pausa · `1`–`7` velocidad (1×–100×) · `V` alterna superficie / subterráneo · `R` reiniciar · clic en una hormiga para inspeccionarla · `Esc` deseleccionar.

Cámara: rueda o `+`/`-` para el zoom · arrastrar para desplazar · `0` mapa completo · `F` seguir a la hormiga seleccionada.

Partida (menú **Partida**): `Ctrl+S` guardar en el navegador · `Ctrl+O` cargar · descargar y abrir archivos `.anthill.gz` · exportar las estadísticas a CSV.

## Documentación
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): arquitectura, capas y cómo extender.
- [PROJECT_STATUS.md](PROJECT_STATUS.md): estado, pendientes, errores conocidos y roadmap.
