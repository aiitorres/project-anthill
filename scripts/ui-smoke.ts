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
  // 80 iniciales; a 20× puede haber eclosionado ya alguna pupa.
  check(Number(pop) >= 80 && Number(pop) < 120, `panel de población muestra datos (${pop})`);
  const bars = await page.locator('.bar-row').count();
  check(bars >= 2, `barras de castas y actividad presentes (${bars})`);
  const queen = await page.textContent('.queen-status');
  check(queen?.startsWith('Viva') ?? false, `tarjeta de la reina (${queen})`);
  const broodText = await page.textContent('.card:has(.card-title:text-is("Cría"))');
  check(/Huevos[\s\S]*Larvas[\s\S]*Pupas/.test(broodText ?? ''), 'panel de cría por etapa');
  const casteRows = await page.locator('.card:has(.card-title:text-is("Distribución por castas")) .bar-row').count();
  check(casteRows === 5, `cinco castas en la distribución, con soldados (${casteRows})`);

  const threatCard = await page.textContent('.card:has(.card-title:text-is("Amenazas"))');
  check(/Amenaza[\s\S]*Soldados[\s\S]*Arañas[\s\S]*Colonia rival/.test(threatCard ?? ''), 'tarjeta de amenazas');
  const conflictCard = await page.locator('.card:has(.card-title:text-is("Historia · conflicto")) canvas').count();
  check(conflictCard === 1, 'gráfica de conflicto');
  const toggles = await page.locator('.overlay-toggles .toggle').count();
  check(toggles === 4, `interruptores de rastros, alarma y territorio (${toggles})`);

  const weather = await page.textContent('.weather');
  check(/(Primavera|Verano|Otoño|Invierno) \d+ · .* °C \(nido -?\d+ °C\)/.test(weather ?? ''), `reloj con estación, tiempo y temperatura (${weather})`);
  const climateCard = await page.locator('.card:has(.card-title:text-is("Historia · clima")) canvas').count();
  check(climateCard === 1, 'gráfica de clima');

  const nestCard = await page.textContent('.card.nest');
  check(/Almacenes[\s\S]*Residuos/.test(nestCard ?? ''), 'panel del hormiguero con las cámaras');

  // Inspector: clic sobre una hormiga de la vista activa.
  const clickAnt = async (layer: 'surface' | 'underground', caste?: string) => {
    const target = await page.evaluate(
      ([layer, caste]) => {
        const app = (window as any).__anthill;
        app.runner.paused = true;
        const sim = app.simulation;
        const ant = sim.ants.find((a: any) => a.layer === layer && (!caste || a.caste === caste));
        const canvas = document.querySelector('canvas.surface') as HTMLCanvasElement;
        const r = canvas.getBoundingClientRect();
        const g = layer === 'surface' ? sim.world : sim.underground;
        const k = layer === 'surface' ? 1 : 0.98;
        const scale = Math.min(r.width / g.width, r.height / g.height) * k;
        const ox = (r.width - g.width * scale) / 2;
        const oy = (r.height - g.height * scale) / 2;
        if (!ant) return null;
        return { x: r.left + ox + ant.x * scale, y: r.top + oy + ant.y * scale };
      },
      [layer, caste] as const,
    );
    if (!target) return null;
    await page.mouse.click(target.x, target.y);
    return page.textContent('.inspector-body');
  };
  const surfaceInspect = await clickAnt('surface');
  if (surfaceInspect === null) {
    // Con lluvia o frío puede no haber nadie fuera: es comportamiento real, no un fallo.
    console.log('· sin hormigas en superficie ahora mismo (clima): se omite el clic en superficie');
  } else {
    check(surfaceInspect.includes('Superficie'), 'el inspector muestra una hormiga de superficie');
  }

  // Una hormiga rival también se puede inspeccionar.
  const rivalTarget = await page.evaluate(() => {
    const app = (window as any).__anthill;
    app.runner.paused = true;
    const sim = app.simulation;
    const ant = sim.rivals[0]?.ants[0];
    if (!ant) return null;
    const canvas = document.querySelector('canvas.surface') as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    const g = sim.world;
    const scale = Math.min(r.width / g.width, r.height / g.height);
    return { x: r.left + (r.width - g.width * scale) / 2 + ant.x * scale, y: r.top + (r.height - g.height * scale) / 2 + ant.y * scale };
  });
  if (rivalTarget) {
    await page.mouse.click(rivalTarget.x, rivalTarget.y);
    const rivalInspect = await page.textContent('.inspector-body');
    check(rivalInspect?.includes('Rival') ?? false, 'el inspector muestra una hormiga rival');
  }

  await page.click('.view-tabs .tab:nth-child(2)');
  check((await page.evaluate(() => (window as any).__anthill.currentView)) === 'underground', 'pestaña Subterráneo');
  const queenInspect = await clickAnt('underground', 'queen');
  check(
    (queenInspect?.includes('Reina') && queenInspect.includes('cámara real')) ?? false,
    'en la vista subterránea se inspecciona a la reina en la cámara real',
  );
  await page.evaluate(() => ((window as any).__anthill.runner.paused = false));
  await page.waitForTimeout(1200);
  const ugShot = shot.replace(/\.png$/, '') + '-subterraneo.png';
  await page.screenshot({ path: ugShot });
  console.log(`captura: ${ugShot}`);
  await page.keyboard.press('v');
  check((await page.evaluate(() => (window as any).__anthill.currentView)) === 'surface', 'la tecla V vuelve a Superficie');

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
