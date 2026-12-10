// Copia los archivos de la app web a www/, que es lo que Capacitor mete dentro del APK.
// La PWA publicada sigue sirviéndose desde la raíz del repo; www/ no se sube a git.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const ARCHIVOS = ['index.html', 'manifest.webmanifest', 'css', 'js', 'icons'];

rmSync('www', { recursive: true, force: true });
mkdirSync('www');
for (const a of ARCHIVOS) cpSync(a, `www/${a}`, { recursive: true });

// Solo en el APK: cargar el núcleo de Capacitor antes que la app, para que
// exista Capacitor.registerPlugin (lo usa js/nativo.js).
cpSync('node_modules/@capacitor/core/dist/capacitor.js', 'www/js/capacitor.js');
const html = readFileSync('www/index.html', 'utf8');
const conCap = html.replace('<script type="module" src="js/app.js">', '<script src="js/capacitor.js"></script>\n  <script type="module" src="js/app.js">');
if (conCap === html) throw new Error('No encontré el <script> de app.js en index.html');
writeFileSync('www/index.html', conCap);

console.log('Web copiada a www/');
