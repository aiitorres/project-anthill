import { App } from './App.ts';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 1337);
const root = document.getElementById('app');
if (!root) throw new Error('#app no encontrado');

const app = new App(root, Number.isFinite(seed) ? seed : 1337);
(window as unknown as { __anthill: App }).__anthill = app;
