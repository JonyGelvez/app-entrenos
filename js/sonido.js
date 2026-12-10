// Pitidos con Web Audio (sin archivos de sonido) y vibración si está disponible.
import { esNativo, Nativo } from './nativo.js';

let ctx = null;

function contexto() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// Llamar desde un toque del usuario para que el navegador permita sonar después.
export function desbloquearAudio() {
  try { contexto(); } catch { /* sin audio */ }
}

export function pitido({ frecuencia = 880, duracion = 0.15, volumen = 0.3, retraso = 0 } = {}) {
  try {
    const c = contexto();
    const t = c.currentTime + retraso;
    const osc = c.createOscillator();
    const gan = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = frecuencia;
    gan.gain.setValueAtTime(0.0001, t);
    gan.gain.exponentialRampToValueAtTime(volumen, t + 0.01);
    gan.gain.exponentialRampToValueAtTime(0.0001, t + duracion);
    osc.connect(gan).connect(c.destination);
    osc.start(t);
    osc.stop(t + duracion + 0.02);
  } catch { /* sin audio */ }
}

export function vibrar(patron) {
  // En el APK vibra Android directamente; en el navegador, la API web
  if (esNativo) { Nativo().vibrar({ patron: [].concat(patron) }).catch(() => {}); return; }
  try { navigator.vibrate?.(patron); } catch { /* sin vibración */ }
}

// Aviso de fin de descanso: tres pitidos.
export function avisoFin() {
  pitido({ frecuencia: 880, retraso: 0 });
  pitido({ frecuencia: 880, retraso: 0.25 });
  pitido({ frecuencia: 1320, duracion: 0.35, retraso: 0.5 });
  vibrar([200, 100, 200]);
}

export function avisoCorto() {
  pitido({ frecuencia: 660, duracion: 0.08, volumen: 0.2 });
}
