/**
 * Prueba de humo de la interfaz en un Chrome real (headless):
 * arranca el servidor, carga la página, verifica que la simulación avanza,
 * que los paneles muestran datos, pausa/velocidad/reinicio e inspector, y
 * que no hay errores en consola. Guarda una captura.
 *
 * Requiere playwright-core (no es dependencia del proyecto). Rutas:
 *   PLAYWRIGHT_CORE (por defecto la instalación global de @playwright/cli)
 *   CHROME_PATH     (por defecto /usr/bin/google-chrome-stable)
 * Uso: node --run check:ui -- [ruta-captura.png]
 */
import { createRequire } from 'node:module';
import { startDevServer } from './dev-server.ts';

const require = createRequire(import.meta.url);
const pwPath = process.env.PLAYWRIGHT_CORE ?? '/usr/lib/node_modules/@playwright/cli/node_modules/playwright-core';
const { chromium } = require(pwPath) as typeof import('playwright-core');

const shot = process.argv[2] ?? 'ui-smoke.png';
const port = 5199;
const server = await startDevServer(port);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome-stable' });
const errors: string[] = [];
let failed = false;

function check(cond: boolean, msg: string): void {
  console.log(`${cond ? '✔' : '✖'} ${msg}`);
  if (!cond) failed = true;
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 860 } });
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${port}/?seed=1337`);
  await page.waitForFunction(() => (window as any).__anthill?.simulation.tick > 60, null, { timeout: 10000 });

  const tick = () => page.evaluate(() => (window as any).__anthill.simulation.tick as number);
  check((await tick()) > 60, 'la simulación avanza en el navegador');

  await page.click('.segmented .seg:nth-child(5)');
  const t0 = await tick();
  await page.waitForTimeout(1000);
  const t1 = await tick();
  check(t1 - t0 > 200, `velocidad 20× ejecuta muchos ticks (${t1 - t0} en 1 s)`);

  await page.keyboard.press('Space');
  const p0 = await tick();
  await page.waitForTimeout(400);
  check((await tick()) === p0, 'la pausa detiene la simulación');
  await page.keyboard.press('Space');

  const pop = await page.textContent('.metric-grid .metric:nth-child(1) .metric-value');
  check(pop === '80', `panel de población muestra datos (${pop})`);
  const bars = await page.locator('.bar-row').count();
  check(bars >= 2, `barras de castas y actividad presentes (${bars})`);
  const queen = await page.textContent('.queen-status');
  check(queen?.startsWith('Viva') ?? false, `tarjeta de la reina (${queen})`);
  const broodText = await page.textContent('.card:has(.card-title:text-is("Cría"))');
  check(/Huevos[\s\S]*Larvas[\s\S]*Pupas/.test(broodText ?? ''), 'panel de cría por etapa');
  const casteRows = await page.locator('.card:has(.card-title:text-is("Distribución por castas")) .bar-row').count();
  check(casteRows === 4, `cuatro castas en la distribución (${casteRows})`);

  // Inspector: clic sobre la posición de una hormiga.
  const target = await page.evaluate(() => {
    const app = (window as any).__anthill;
    app.runner.paused = true;
    const ant = app.simulation.ants[0];
    const canvas = document.querySelector('canvas.surface') as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    const w = app.simulation.world;
    const scale = Math.min(r.width / w.width, r.height / w.height);
    const ox = (r.width - w.width * scale) / 2;
    const oy = (r.height - w.height * scale) / 2;
    return { x: r.left + ox + ant.x * scale, y: r.top + oy + ant.y * scale, id: ant.id };
  });
  await page.mouse.click(target.x, target.y);
  const inspector = await page.textContent('.inspector-body');
  check(inspector?.includes('#') ?? false, 'el inspector muestra la hormiga seleccionada');
  check(inspector?.includes('Reina') ?? false, 'la primera hormiga es la reina y el inspector la identifica');
  await page.evaluate(() => ((window as any).__anthill.runner.paused = false));

  await page.waitForTimeout(1500);
  await page.screenshot({ path: shot });
  console.log(`captura: ${shot}`);

  await page.keyboard.press('r');
  check((await tick()) < 60, 'reiniciar (R) vuelve al tick inicial');

  check(errors.length === 0, `sin errores de consola${errors.length ? ': ' + errors.join(' | ') : ''}`);
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
