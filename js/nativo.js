// Puente con Android cuando la app corre como APK (Capacitor).
// En el navegador (la PWA) todo esto queda apagado y la app funciona igual que antes.
//
// Dentro del APK, Capacitor deja un objeto global `window.Capacitor`.
// `registerPlugin('Nombre')` devuelve un objeto cuyos métodos llaman al código Android.

const cap = window.Capacitor;

export const esNativo = !!cap?.isNativePlatform?.();

const cache = {};
export function plugin(nombre) {
  if (!esNativo) return null;
  if (!cache[nombre]) cache[nombre] = cap.registerPlugin(nombre);
  return cache[nombre];
}

// Plugins oficiales que usamos
export const Notificaciones = () => plugin('LocalNotifications');
export const Archivos = () => plugin('Filesystem');
export const Compartir = () => plugin('Share');
// Nuestro plugin propio (android/app/src/main/java/.../NativoPlugin.java)
export const Nativo = () => plugin('Nativo');

// Repositorio donde GitHub Actions publica cada APK nuevo
export const REPO = 'JonyGelvez/app-entrenos';
export const URL_DESCARGA = `https://github.com/${REPO}/releases/latest`;
