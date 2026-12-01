export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Copia texto al portapapeles; si no se puede, abre el menú de compartir.
export async function copiarTexto(texto) {
  try { await navigator.clipboard.writeText(texto); return 'copiado'; } catch { /* sin permiso */ }
  if (navigator.share) {
    try { await navigator.share({ text: texto }); return 'compartido'; } catch { /* cancelado */ }
  }
  return null;
}

// ---------- Pantalla encendida (Wake Lock) ----------
// Se pide mientras haya al menos un motivo activo (cronómetro de plancha, vacío, Kegel)
// y se vuelve a pedir si el sistema la suelta al cambiar de app y volver.
const motivos = new Set();
let bloqueo = null;

async function pedirBloqueo() {
  if (!motivos.size || bloqueo || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    bloqueo = await navigator.wakeLock.request('screen');
    bloqueo.addEventListener('release', () => { bloqueo = null; });
  } catch { bloqueo = null; }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') pedirBloqueo();
});

export function pantallaEncendida(motivo, activa) {
  if (activa) motivos.add(motivo); else motivos.delete(motivo);
  if (motivos.size) pedirBloqueo();
  else if (bloqueo) { const b = bloqueo; bloqueo = null; b.release().catch(() => {}); }
}

// ---------- Notificación de entreno en curso ----------
export async function avisoEntrenoEnCurso(sesionId, inicioISO, { pedirPermiso = false } = {}) {
  try {
    if (!('Notification' in window) || !navigator.serviceWorker) return;
    if (pedirPermiso && Notification.permission === 'default') await Notification.requestPermission();
    if (Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker.ready;
    const hora = new Date(inicioISO).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
    await reg.showNotification('🏋️ Entreno en curso', {
      body: `Desde las ${hora}. Toca para volver al entreno.`,
      tag: 'entreno-en-curso',
      renotify: false,
      silent: true,
      requireInteraction: true,
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      data: { url: `./#sesion/${sesionId}` },
    });
  } catch { /* sin notificaciones */ }
}

export async function quitarAvisoEntreno() {
  try {
    const reg = await navigator.serviceWorker?.ready;
    const ns = (await reg?.getNotifications({ tag: 'entreno-en-curso' })) || [];
    ns.forEach((n) => n.close());
  } catch { /* nada */ }
}
