// Recordatorios insistentes de Kegel (estilo Duolingo) y racha de días.
//
// Cómo funciona:
// - Solo en el APK: Android guarda alarmas que suenan aunque la app esté cerrada.
// - Cada vez que abres la app o terminas un Kegel, borramos los avisos pendientes
//   y volvemos a programar los de los próximos 14 días. Si hoy ya hiciste tu Kegel,
//   los avisos que faltaban de hoy no se programan: te deja en paz hasta mañana.
// - El último aviso del día te recuerda la racha que vas a perder.
import { todos, getAjuste, setAjuste } from './db.js';
import { esc } from './util.js';
import { I } from './iconos.js';
import { esNativo, Notificaciones, URL_DESCARGA } from './nativo.js';

export const CONFIG_REC = { activo: false, horas: ['09:00', '15:00', '21:00'] };
const DIAS = 14;          // días que se dejan programados por adelantado
const BASE_ID = 1000;     // ids 1000-1999 son de recordatorios (el 1 es "Entreno en curso")
const CANAL = 'recordatorios';

// ---------- Racha ----------

// Fecha local como texto, ej. "2026-12-10" (toISOString daría la fecha en UTC)
const claveDia = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function diasConKegel() {
  const g = await todos('guiadas');
  return new Set(g.filter((x) => x.tipo === 'kegel' && x.completo).map((x) => claveDia(new Date(x.inicio))));
}

// Días seguidos con al menos un Kegel completo. Si hoy aún no lo haces, la racha
// cuenta hasta ayer (todavía no la pierdes).
export async function estadoRacha() {
  const dias = await diasConKegel();
  const d = new Date();
  const hoy = dias.has(claveDia(d));
  if (!hoy) d.setDate(d.getDate() - 1);
  let racha = 0;
  while (dias.has(claveDia(d))) { racha++; d.setDate(d.getDate() - 1); }
  return { racha, hoy };
}

const diasTxt = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;

// ---------- Configuración ----------

export async function config() {
  return { ...CONFIG_REC, ...((await getAjuste('recordatorios')) || {}) };
}

// ---------- Mensajes ----------

function mensaje(i, total, racha) {
  if (i === 0) {
    return { title: 'Hora de tu Kegel', body: 'Son unos 3 minutos. Hazlo ya y no te molesto más hoy.', ruta: 'kegel' };
  }
  if (i === total - 1) {
    return {
      title: 'Último aviso de hoy',
      body: racha === null
        ? 'No dejes pasar el día: con la rutina express de 5 minutos basta.'
        : racha > 0
          ? `Tu racha de ${diasTxt(racha)} se pierde si hoy no haces tu Kegel. Con la rutina express basta.`
          : 'Aunque sea la rutina express: 5 minutos y empiezas racha nueva.',
      ruta: 'express',
    };
  }
  return { title: '¿Todavía sin Kegel?', body: 'Si no te da para todo, haz la rutina express de 5 minutos.', ruta: 'express' };
}

// ---------- Programar ----------

export async function programar() {
  if (!esNativo) return;
  try {
    const N = Notificaciones();
    // 1. Quitar los recordatorios que ya estaban programados
    const { notifications } = await N.getPending();
    const nuestras = notifications.filter((n) => n.id >= BASE_ID && n.id < BASE_ID + 1000);
    if (nuestras.length) await N.cancel({ notifications: nuestras.map((n) => ({ id: n.id })) });

    const c = await config();
    if (!c.activo || !c.horas.length) return;
    if ((await N.checkPermissions()).display !== 'granted') return;

    // 2. Programar los próximos días
    const { racha, hoy } = await estadoRacha();
    const horas = [...c.horas].sort();
    const ahora = Date.now();
    const lista = [];
    for (let d = 0; d < DIAS; d++) {
      if (d === 0 && hoy) continue; // hoy ya cumpliste
      horas.forEach((hhmm, i) => {
        const [h, m] = hhmm.split(':').map(Number);
        const f = new Date();
        f.setDate(f.getDate() + d);
        f.setHours(h, m, 0, 0);
        if (f.getTime() <= ahora + 30_000) return; // esa hora ya pasó
        // La racha que está en juego solo la sabemos para hoy
        const msg = mensaje(i, horas.length, d === 0 ? racha : null);
        lista.push({
          id: BASE_ID + d * 10 + i,
          title: msg.title,
          body: msg.body,
          channelId: CANAL,
          schedule: { at: f, allowWhileIdle: true },
          isExactNotification: false, // aproximada (puede llegar unos minutos tarde) para no pedir permisos de alarma
          extra: { ruta: msg.ruta },
        });
      });
    }
    if (lista.length) await N.schedule({ notifications: lista });
  } catch (e) {
    console.warn('No se pudieron programar los recordatorios', e);
  }
}

// Al abrir la app: canal de notificaciones, qué hacer al tocar un aviso y reprogramar.
export async function iniciar() {
  if (!esNativo) return;
  const N = Notificaciones();
  try {
    await N.createChannel({ id: CANAL, name: 'Recordatorios de Kegel', description: 'Avisos diarios hasta que hagas tu Kegel', importance: 4, vibration: true });
  } catch { /* ya existe */ }
  // Tocar una notificación abre la pantalla que trae en extra.ruta
  N.addListener('localNotificationActionPerformed', (a) => {
    const ruta = a?.notification?.extra?.ruta;
    if (ruta) location.hash = ruta;
  });
  await programar();
  // Al volver a la app (por ejemplo al día siguiente) se recalcula todo
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') programar();
  });
}

// ---------- Pantallas ----------

// Tarjeta arriba de "Entrenar": racha, Kegel de hoy y rutina express
export async function tarjetaInicio() {
  const { racha, hoy } = await estadoRacha();
  const c = await config();
  const hecha = sessionStorage.getItem('expressHecho');
  sessionStorage.removeItem('expressHecho');
  return `
    <section class="card racha">
      <div class="fila">
        <div>
          <h2>${racha ? `Racha: ${diasTxt(racha)}` : 'Sin racha todavía'}</h2>
          <p class="${hoy ? 'muted' : 'error'}">${hecha ? '¡Rutina express hecha! Bien ahí.' : hoy ? 'Kegel de hoy: hecho' : 'Kegel de hoy: pendiente'}</p>
        </div>
        <span class="pill">${I('llama')}</span>
      </div>
      ${hoy ? '' : `<a class="btn btn-bloque" href="#express" style="margin-top:10px">${I('play')} Rutina express (5 min)</a>`}
      ${esNativo && !c.activo ? `<a class="mini enlace" href="#ajustes" style="display:inline-block;margin-top:8px">Activar recordatorios</a>` : ''}
    </section>`;
}

// Tarjeta en Ajustes
export async function tarjetaAjustes() {
  if (!esNativo) {
    return `
      <section class="card">
        <h2>Recordatorios</h2>
        <p>Los avisos diarios de Kegel solo funcionan en la app Android (APK), porque el navegador no puede avisarte con la app cerrada.</p>
        <p class="muted" style="margin-top:6px">Para pasar tus datos: toca <b>Respaldar ahora</b> aquí, instala el APK y allí usa <b>Restaurar desde archivo</b>.</p>
        <a class="btn btn-bloque" href="${URL_DESCARGA}" target="_blank" rel="noopener" style="margin-top:12px">${I('nube')} Descargar el APK</a>
      </section>`;
  }
  const c = await config();
  let permiso = 'prompt';
  try { permiso = (await Notificaciones().checkPermissions()).display; } catch { /* nada */ }
  const horas = [0, 1, 2].map((i) => c.horas[i] || '');
  return `
    <section class="card" data-recordatorios>
      <h2>Recordatorios de Kegel</h2>
      <p>Te aviso a estas horas hasta que hagas tu Kegel del día. Cuando lo haces, se callan hasta mañana.</p>
      ${permiso === 'denied' ? '<p class="error">Android tiene bloqueadas las notificaciones de esta app. Actívalas en Ajustes del celular → Apps → Mis Entrenos → Notificaciones.</p>' : ''}
      <div class="horas-rec">
        ${horas.map((h, i) => `<input type="time" name="hora${i}" value="${esc(h)}" aria-label="Hora ${i + 1}">`).join('')}
      </div>
      <p class="muted" style="margin-top:6px">Deja una hora vacía para no usarla. La última es el "último aviso".</p>
      <button class="btn ${c.activo ? '' : 'btn-primario'} btn-bloque" data-rec="activar" style="margin-top:12px">${c.activo ? 'Guardar horas' : `${I('check')} Activar recordatorios`}</button>
      ${c.activo ? `<button class="btn btn-bloque" data-rec="apagar" style="margin-top:8px">Apagar recordatorios</button>` : ''}
      <button class="btn btn-bloque" data-rec="probar" style="margin-top:8px">Probar un aviso (en 10 s)</button>
      <p class="muted" data-rec-estado hidden></p>
      <p class="muted" style="margin-top:6px">Si no te llegan, revisa que la batería no tenga "restringida" a Mis Entrenos.</p>
    </section>`;
}

export function montarAjustes(v, recargar) {
  const caja = v.querySelector('[data-recordatorios]');
  if (!caja) return;
  const estado = (t) => { const p = caja.querySelector('[data-rec-estado]'); p.textContent = t; p.hidden = false; };
  caja.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-rec]');
    if (!b) return;
    const N = Notificaciones();
    try {
      if (b.dataset.rec === 'apagar') {
        await setAjuste('recordatorios', { ...(await config()), activo: false });
        await programar();
        return recargar();
      }
      // Activar o probar: necesitamos permiso (Android 13+ lo pregunta)
      if ((await N.requestPermissions()).display !== 'granted') {
        return estado('Sin permiso de notificaciones no puedo avisarte.');
      }
      if (b.dataset.rec === 'probar') {
        await N.schedule({ notifications: [{
          id: BASE_ID + 999, title: 'Así se ve tu recordatorio', body: 'Tócalo para abrir la rutina express.',
          channelId: CANAL, schedule: { at: new Date(Date.now() + 10_000), allowWhileIdle: true },
          isExactNotification: false, extra: { ruta: 'express' },
        }] });
        return estado('Listo: cierra la app o bloquea el celular y espera unos segundos.');
      }
      const horas = [...caja.querySelectorAll('input[type=time]')].map((i) => i.value).filter(Boolean);
      if (!horas.length) return estado('Pon al menos una hora.');
      await setAjuste('recordatorios', { activo: true, horas: [...new Set(horas)].sort() });
      await programar();
      recargar();
    } catch (e) {
      estado(`Error: ${e.message}`);
    }
  });
}
