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

  // Fase 7: la simulación corre en un Web Worker; a 100× va fluida.
  check((await page.evaluate(() => (window as any).__anthill.host.mode)) === 'worker', 'la simulación corre en un Web Worker');
  await page.keyboard.press('7');
  await page.waitForTimeout(300);
  const f0 = await tick();
  const fpsStart = await page.evaluate(() => performance.now());
  const frames = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let n = 0;
        const t0 = performance.now();
        const f = () => (performance.now() - t0 < 1000 ? (n++, requestAnimationFrame(f)) : resolve(n));
        requestAnimationFrame(f);
      }),
  );
  const f1 = await tick();
  void fpsStart;
  check(f1 - f0 > 1500, `velocidad 100× en el worker (${f1 - f0} ticks en ~1 s)`);
  check(frames > 40, `la interfaz sigue fluida a 100× (${frames} fps)`);
  await page.keyboard.press('5');

  await page.keyboard.press('Space');
  await page.waitForTimeout(200); // el último estado del worker llega al pausar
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
    // Con el worker la pausa es asíncrona: pausar y esperar al estado final antes de apuntar.
    await page.evaluate(() => ((window as any).__anthill.host.paused = true));
    await page.waitForTimeout(250);
    const target = await page.evaluate(
      ([layer, caste]) => {
        const app = (window as any).__anthill;
        app.host.paused = true;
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
    app.host.paused = true;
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
  await page.evaluate(() => ((window as any).__anthill.host.paused = false));
  await page.waitForTimeout(1200);
  const ugShot = shot.replace(/\.png$/, '') + '-subterraneo.png';
  await page.screenshot({ path: ugShot });
  console.log(`captura: ${ugShot}`);
  await page.keyboard.press('v');
  check((await page.evaluate(() => (window as any).__anthill.currentView)) === 'surface', 'la tecla V vuelve a Superficie');

  // ── Fase 6: cámara ──
  const cam = () =>
    page.evaluate(() => {
      const c = (window as any).__anthill.renderer.camera;
      return { zoom: c.zoom as number, cx: c.cx as number, cy: c.cy as number };
    });
  const box = (await page.locator('canvas.surface').boundingBox())!;
  const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(0, -600);
  await page.waitForTimeout(150);
  const zoomed = await cam();
  check(zoomed.zoom > 1.5, `la rueda acerca la vista (zoom ${zoomed.zoom.toFixed(2)})`);
  await page.mouse.down();
  await page.mouse.move(mid.x + 120, mid.y + 60, { steps: 6 });
  await page.mouse.up();
  const panned = await cam();
  check(panned.cx < zoomed.cx && panned.cy < zoomed.cy, 'arrastrar desplaza la vista');
  const zoomText = await page.textContent('.camera-controls .zoom');
  check(/\d+ %/.test(zoomText ?? '') && zoomText !== '100 %', `indicador de zoom (${zoomText})`);
  await page.keyboard.press('0');
  check((await cam()).zoom === 1, 'la tecla 0 vuelve a ver el mapa completo');

  // Seguir a una hormiga (F): la cámara se centra en ella.
  await page.evaluate(() => {
    const app = (window as any).__anthill;
    const sim = app.simulation;
    app.selectedId = (sim.ants.find((a: any) => a.layer === 'surface' && a.caste !== 'queen') ?? sim.ants[0]).id;
    app.host.paused = false;
  });
  await page.keyboard.press('f');
  await page.waitForTimeout(600);
  const follow = await page.evaluate(() => {
    const app = (window as any).__anthill;
    const ant = app.simulation.ants.find((a: any) => a.id === app.selectedId);
    const c = (app.currentView === 'surface' ? app.renderer : app.underground).camera;
    return ant ? { d: Math.hypot(c.cx - ant.x, c.cy - ant.y), zoom: c.zoom, following: app.following } : null;
  });
  check(!!follow && follow.following && follow.zoom >= 3 && follow.d < 3, `seguir centra la cámara en la hormiga (${JSON.stringify(follow)})`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('0');
  if ((await page.evaluate(() => (window as any).__anthill.currentView)) !== 'surface') await page.keyboard.press('v');

  // ── Fase 6: guardar y cargar ──
  const pause = (v: boolean) => page.evaluate((v) => ((window as any).__anthill.host.paused = v), v);
  const fp = () => page.evaluate(() => (window as any).__anthill.simulation.fingerprint() as string);
  await pause(true);
  await page.waitForTimeout(250); // el worker envía el estado exacto en que se detuvo
  const savedFp = await fp();
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => !!localStorage.getItem('anthill:save'), null, { timeout: 5000 });
  check(true, 'Ctrl+S guarda la partida en el navegador');
  await pause(false);
  await page.waitForTimeout(700);
  check((await fp()) !== savedFp, 'la partida sigue avanzando tras guardar');
  await pause(true);
  await page.waitForTimeout(250);
  await page.keyboard.press('Control+o');
  await page.waitForFunction((f) => (window as any).__anthill.simulation.fingerprint() === f, savedFp, { timeout: 5000 });
  check(true, 'Ctrl+O recupera exactamente el estado guardado');
  check(((await page.textContent('.toast')) ?? '').includes('Partida cargada'), 'aviso de partida cargada');

  // Descargar y volver a abrir el archivo; exportar CSV.
  const menuItem = async (text: string) => {
    await page.click('.menu > summary');
    await page.click(`.menu-item:text-is("${text}")`);
  };
  const [dl] = await Promise.all([page.waitForEvent('download'), menuItem('Descargar partida…')]);
  const file = `${shot}.anthill.gz`;
  await dl.saveAs(file);
  check(dl.suggestedFilename().endsWith('.anthill.gz'), `descarga la partida (${dl.suggestedFilename()})`);
  await page.keyboard.press('r');
  await page.setInputFiles('.menu input[type=file]', file);
  await page.waitForFunction((f) => (window as any).__anthill.simulation.fingerprint() === f, savedFp, { timeout: 5000 });
  check(true, 'abrir el archivo descargado restaura la partida');
  const [csvDl] = await Promise.all([page.waitForEvent('download'), menuItem('Exportar estadísticas (CSV)')]);
  const csvPath = `${shot}.csv`;
  await csvDl.saveAs(csvPath);
  const csv = (await import('node:fs')).readFileSync(csvPath, 'utf8');
  const lines = csv.trim().split('\n');
  check(lines[0]!.startsWith('day,tick,population') && lines.length > 2, `CSV de estadísticas (${lines.length} filas)`);

  // ── Fase 6: registro, rango, castas ──
  const chips = await page.locator('.card.events .chip').count();
  const logItems = await page.locator('.card.events .event-log li').count();
  check(chips === 4 && logItems >= 1, `registro de eventos con filtros (${chips} filtros, ${logItems} entradas)`);
  await page.click('.card.events .chip:has-text("Clima")');
  await page.waitForTimeout(400);
  check((await page.locator('.card.events .chip.active').count()) === 3, 'un filtro se puede desactivar');
  await page.click('.range-select .seg:text-is("2 d")');
  check((await page.locator('.range-select .seg.active').textContent()) === '2 d', 'selector de rango de las gráficas');
  const casteChart = await page.locator('.card:has(.card-title:text-is("Historia · castas")) canvas').count();
  check(casteChart === 1, 'gráfica por castas');
  await pause(false);

  // Captura con zoom sobre el nido.
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(0, -500);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: shot.replace(/\.png$/, '-zoom.png') });
  await page.keyboard.press('0');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: shot });
  console.log(`captura: ${shot}`);

  await page.keyboard.press('r');
  check((await tick()) < 60, 'reiniciar (R) vuelve al tick inicial');

  // Modo local (?worker=0): la simulación en el hilo principal sigue funcionando.
  await page.goto(`http://127.0.0.1:${port}/?seed=1337&worker=0`);
  await page.waitForFunction(() => (window as any).__anthill?.simulation.tick > 60, null, { timeout: 10000 });
  check((await page.evaluate(() => (window as any).__anthill.host.mode)) === 'local', 'modo local (?worker=0) funciona');

  check(errors.length === 0, `sin errores de consola${errors.length ? ': ' + errors.join(' | ') : ''}`);
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
