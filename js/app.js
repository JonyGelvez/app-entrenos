import { abrirDB, contar, pedirPersistencia, getAjuste, setAjuste, ALMACENES } from './db.js';
import { I } from './iconos.js';
import { esc, copiarTexto, avisoEntrenoEnCurso } from './util.js';
import * as Ejercicios from './ejercicios.js';
import * as Sesion from './sesion.js';
import * as Rutinas from './rutinas.js';
import * as Guiadas from './guiadas.js';
import * as Progreso from './progreso.js';
import * as Exportar from './exportar.js';
import { desbloquearAudio } from './sonido.js';
import { cargarUnidad, cambiarUnidad, uPeso } from './unidades.js';
import * as Recordatorios from './recordatorios.js';
import { esNativo, REPO } from './nativo.js';

export const APP_VERSION = '1.5.0';

let vista = document.getElementById('vista');
const titulo = document.getElementById('titulo');

// ---------- Vistas ----------
// Cada ruta devuelve { html, titulo?, tab?, montar? }

const vistas = {
  async entrenar() {
    return { html: (await Recordatorios.tarjetaInicio()) + (await Sesion.vistaInicio()), montar: montarEntrenar };
  },

  async sesion(id) {
    return { html: await Sesion.vistaSesion(id), titulo: 'Entreno', tab: 'entrenar',
      montar: (v, recargar) => Sesion.montarSesion(v, id, recargar) };
  },

  async rutinas() {
    return { html: await Rutinas.vistaImportar(), titulo: 'Importar rutina', tab: 'entrenar', montar: Rutinas.montarImportar };
  },

  async vacio(modo) {
    return { html: await Guiadas.vistaVacio(modo), titulo: modo === 'express' ? 'Rutina express' : 'Vacío abdominal', tab: 'entrenar',
      montar: (v, recargar) => Guiadas.montarVacio(v, recargar, modo) };
  },

  async kegel() {
    return { html: await Guiadas.vistaKegel(), titulo: 'Kegel', tab: 'entrenar', montar: Guiadas.montarKegel };
  },

  // Rutina express de ~5 min: Kegel y después 3 vacíos (la abren los recordatorios)
  async express() {
    return { html: await Guiadas.vistaKegel('express'), titulo: 'Rutina express', tab: 'entrenar',
      montar: (v, recargar) => Guiadas.montarKegel(v, recargar, 'express') };
  },

  async ejercicios(accion, id) {
    if (accion === 'nuevo') return { html: await Ejercicios.vistaFormulario(null), titulo: 'Nuevo ejercicio', montar: montarFormEjercicio };
    if (accion === 'editar') return { html: await Ejercicios.vistaFormulario(id), titulo: 'Editar ejercicio', montar: montarFormEjercicio };
    return { html: await Ejercicios.vistaLista(), montar: montarListaEjercicios };
  },

  async progreso(sub, id) {
    if (sub === 'ej') {
      const ej = await (await import('./db.js')).obtener('ejercicios', id);
      return { html: await Progreso.vistaEjercicio(id), titulo: ej?.nombre || 'Progreso' };
    }
    return { html: await Progreso.vistaProgreso(), montar: montarProgreso };
  },

  async ajustes() {
    const persistente = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
    const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
    const usadoKB = est ? Math.round((est.usage || 0) / 1024) : '?';
    const conteos = await Promise.all(['sesiones', 'ejercicios', 'rutinas', 'guiadas'].map(async (a) => [a, await contar(a)]));
    const c = Object.fromEntries(conteos);
    const instalada = esNativo ? 'app Android (APK)' : window.matchMedia('(display-mode: standalone)').matches ? 'instalada' : 'en el navegador';
    const tarjetaRec = await Recordatorios.tarjetaAjustes();
    const primeraVez = await getAjuste('primerUso');
    const ultimo = await getAjuste('ultimoRespaldo');
    const diasDesde = ultimo ? Math.floor((Date.now() - new Date(ultimo)) / 864e5) : null;

    const u = uPeso();
    const html = `
      ${tarjetaRec}
      <section class="card">
        <h2>Unidad de peso</h2>
        <div class="fila" style="gap:8px;margin-top:8px">
          <button class="btn ${u === 'lb' ? 'btn-primario' : ''}" data-accion="unidad" data-unidad="lb" style="flex:1">Libras (lb)</button>
          <button class="btn ${u === 'kg' ? 'btn-primario' : ''}" data-accion="unidad" data-unidad="kg" style="flex:1">Kilos (kg)</button>
        </div>
        <p class="muted" style="margin-top:8px">Cambia cómo se ven y se escriben los pesos. Lo ya registrado se convierte solo.</p>
      </section>
      <section class="card">
        <h2>Respaldo en Google Drive</h2>
        <p>Guarda una copia completa. En el menú que aparece, elige <b>Drive</b> y la carpeta que quieras.</p>
        <p class="${diasDesde === null || diasDesde > 7 ? 'error' : 'muted'}">${ultimo ? `Último respaldo: hace ${diasDesde === 0 ? 'menos de un día' : `${diasDesde} ${diasDesde === 1 ? 'día' : 'días'}`}` : 'Aún no has hecho ningún respaldo.'}</p>
        <button class="btn btn-primario btn-bloque" data-accion="respaldar" style="margin-top:12px">${I('nube')} Respaldar ahora</button>
        <label class="btn btn-bloque archivo" style="margin-top:8px">
          ${I('restaurar')} Restaurar desde archivo
          <input type="file" accept="application/json,.json" data-accion="restaurar" hidden>
        </label>
        <p class="muted" style="margin-top:8px">Restaurar reemplaza todos los datos de este celular por los del archivo.</p>
      </section>
      <section class="card">
        <h2>Exportar</h2>
        <p>CSV con todos tus entrenos, vacío y Kegel. Se abre en Excel o Google Sheets.</p>
        <button class="btn btn-bloque" data-accion="csv" style="margin-top:12px">${I('archivo')} Exportar CSV</button>
        <button class="btn btn-bloque" data-accion="copiar-resumen" style="margin-top:8px">${I('copiar')} Copiar resumen para el chat</button>
      </section>
      <p class="muted centrado" data-estado ${avisoAjustes ? '' : 'hidden'}>${esc(avisoAjustes)}</p>
      <section class="card">
        <h2>Datos en este celular</h2>
        <p>${c.sesiones} entrenos · ${c.ejercicios} ejercicios · ${c.rutinas} rutinas · ${c.guiadas} sesiones de vacío y Kegel</p>
        <p class="muted">Almacenamiento protegido: ${persistente ? 'sí' : 'no'} · ${usadoKB} KB usados</p>
        ${persistente ? '' : '<button id="btn-persistir" class="btn btn-bloque" style="margin-top:12px">Proteger mis datos</button>'}
      </section>
      <section class="card">
        <h2>Acerca de</h2>
        <p>Versión ${APP_VERSION} · ${instalada}</p>
        <button class="btn btn-bloque" data-accion="forzar-actualizacion" style="margin-top:12px">${I('actualizar')} Buscar actualización</button>
        <p class="muted" style="margin-top:6px">${esNativo ? 'Si hay un APK nuevo, lo descargas e instalas encima. Tus datos no se tocan.' : 'Descarga la última versión de la app. Tus datos no se tocan.'}</p>
        ${primeraVez ? `<p class="muted">Usándola desde ${new Date(primeraVez).toLocaleDateString('es')}</p>` : ''}
      </section>`;
    avisoAjustes = '';
    return { montar: montarAjustes, html };
  },
};

const TITULOS = { entrenar: 'Entrenar', ejercicios: 'Ejercicios', progreso: 'Progreso', ajustes: 'Ajustes' };

let limpiar = () => {};
let turno = 0;
let avisoAjustes = '';

async function mostrar(hash, { mantenerScroll = false } = {}) {
  let [ruta, ...args] = (hash || '').split('/');
  if (!vistas[ruta]) ruta = 'entrenar';
  const miTurno = ++turno;
  let res;
  try {
    res = await vistas[ruta](...args);
  } catch (err) {
    console.error(err);
    res = { html: `<section class="card"><h2>Algo falló</h2><p>${esc(err.message)}</p></section>` };
  }
  if (miTurno !== turno) return; // llegó otra navegación mientras cargaba
  try { limpiar(); } catch { /* nada */ }
  limpiar = () => {};
  titulo.textContent = res.titulo || TITULOS[ruta];
  const tab = res.tab || ruta;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('activo', t.dataset.ruta === tab));
  // Guardar la posición ANTES de vaciar la pantalla: con la página vacía el navegador ya la pone en 0
  const y = window.scrollY;
  // Reemplazar el contenedor quita los listeners de la pantalla anterior
  const nueva = vista.cloneNode(false);
  vista.replaceWith(nueva);
  vista = nueva;
  vista.innerHTML = res.html;
  window.scrollTo(0, mantenerScroll ? y : 0);
  if (res.montar) limpiar = res.montar(vista, () => mostrar(hash, { mantenerScroll: true })) || (() => {});
}

// ---------- Comportamiento de cada pantalla ----------

function mostrarError(v, msg) {
  const err = v.querySelector('[data-error]');
  if (err) { err.textContent = msg; err.hidden = false; }
}

function confirmar(b, texto = 'Toca otra vez para confirmar') {
  if (b.dataset.confirmar === 'si') return true;
  b.dataset.confirmar = 'si';
  const orig = b.innerHTML;
  b.textContent = texto;
  setTimeout(() => { if (b.isConnected) { b.dataset.confirmar = ''; b.innerHTML = orig; } }, 4000);
  return false;
}

function montarEntrenar(v, recargar) {
  v.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-accion]');
    if (!b) return;
    desbloquearAudio();
    try {
      if (b.dataset.accion === 'iniciar' || b.dataset.accion === 'empezar-rutina') {
        // Pedir permiso de notificación aquí, porque es un toque del usuario
        const id = b.dataset.accion === 'iniciar' ? await Sesion.iniciarSesion() : await Rutinas.empezarRutina(b.dataset.id);
        await avisoEntrenoEnCurso(id, new Date().toISOString(), { pedirPermiso: true });
        location.hash = `sesion/${id}`;
      } else if (b.dataset.accion === 'borrar-rutina') {
        if (!confirmar(b, '¿Seguro?')) return;
        await Rutinas.borrarRutina(b.dataset.id);
        recargar();
      }
    } catch (e) {
      mostrarError(v, e.message);
    }
  });
}

function montarListaEjercicios(v, recargar) {
  v.querySelector('[data-accion=basicos]')?.addEventListener('click', async () => {
    await Ejercicios.agregarBasicos();
    recargar();
  });
}

function montarFormEjercicio(v) {
  const formEj = v.querySelector('[data-form=ejercicio]');
  if (!formEj) return;
  formEj.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const nuevoEj = await Ejercicios.guardarDesdeFormulario(formEj);
      const activa = await Sesion.sesionActivaId();
      if (location.hash.endsWith('/volver') && activa) {
        await Sesion.agregarEjercicioASesion(activa, nuevoEj);
        location.hash = `sesion/${activa}`;
      } else {
        history.length > 1 ? history.back() : (location.hash = 'ejercicios');
      }
    } catch (e) {
      mostrarError(formEj, e.message);
    }
  });
  formEj.querySelector('[data-accion=borrar]')?.addEventListener('click', async (ev) => {
    if (!confirmar(ev.currentTarget)) return;
    await Ejercicios.borrarEjercicio(formEj.dataset.id);
    location.hash = 'ejercicios';
  });
}

async function copiarResumen() {
  return !!(await copiarTexto(await Progreso.resumenTexto()));
}

// Botones "Copiar este entreno" en cualquier pantalla (también dentro de tarjetas enlace)
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-copiar-entreno]');
  if (!b) return;
  ev.preventDefault();
  ev.stopPropagation();
  const r = await copiarTexto(await Sesion.entrenoTexto(b.dataset.copiarEntreno));
  const orig = b.dataset.htmlOriginal || b.innerHTML;
  b.dataset.htmlOriginal = orig;
  b.innerHTML = r === 'copiado' ? (b.classList.contains('mini') ? I('check') : `${I('check')} Copiado, pégalo en el chat`) : r ? I('check') : 'No se pudo copiar';
  setTimeout(() => { if (b.isConnected) b.innerHTML = orig; }, 2500);
}, true);

function montarProgreso(v) {
  v.querySelector('[data-accion=copiar-resumen]')?.addEventListener('click', async () => {
    const ok = await copiarResumen(v);
    const p = v.querySelector('[data-copiado]');
    p.textContent = ok ? 'Copiado. Pégalo en el chat para que revisemos tu progreso.' : 'No se pudo copiar en este navegador.';
    p.hidden = false;
  });
}

function montarAjustes(v, recargar) {
  Recordatorios.montarAjustes(v, recargar);
  const estado = (msg) => {
    const p = v.querySelector('[data-estado]');
    p.textContent = msg;
    p.hidden = false;
  };
  v.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-accion]');
    if (!b) return;
    try {
      if (b.dataset.accion === 'unidad') {
        await cambiarUnidad(b.dataset.unidad);
        recargar();
      } else if (b.dataset.accion === 'respaldar') {
        const r = await Exportar.respaldar();
        if (r !== 'cancelado') {
          avisoAjustes = r === 'compartido' ? 'Respaldo enviado. Si elegiste Drive, ya está guardado allí.' : 'Respaldo descargado en tu carpeta de Descargas. Súbelo a Drive para tenerlo seguro.';
          recargar();
        }
      } else if (b.dataset.accion === 'forzar-actualizacion') {
        if (esNativo) {
          b.textContent = 'Buscando...';
          const hay = await buscarApkNuevo();
          b.innerHTML = `${I('actualizar')} Buscar actualización`;
          if (!hay) estado(hay === false ? 'Ya tienes la última versión.' : 'No pude revisar: ¿tienes internet?');
          return;
        }
        b.textContent = 'Actualizando...';
        await forzarActualizacion();
      } else if (b.dataset.accion === 'csv') {
        await Exportar.exportarCSV();
      } else if (b.dataset.accion === 'copiar-resumen') {
        estado((await copiarResumen(v)) ? 'Resumen copiado. Pégalo en el chat.' : 'No se pudo copiar en este navegador.');
      }
    } catch (e) {
      estado(`Error: ${e.message}`);
    }
  });
  v.querySelector('input[data-accion=restaurar]').addEventListener('change', async (ev) => {
    const f = ev.target.files?.[0];
    if (!f) return;
    try {
      avisoAjustes = await Exportar.restaurar(f);
      await cargarUnidad(); // el respaldo trae su propia unidad
      await Recordatorios.programar(); // la racha y los ajustes de avisos vienen en el respaldo
      recargar();
    } catch (e) {
      estado(e.message);
    }
  });
  document.getElementById('btn-persistir')?.addEventListener('click', async () => {
    await pedirPersistencia();
    recargar();
  });
}

document.querySelectorAll('.tab').forEach((t) =>
  t.addEventListener('click', () => {
    if (location.hash.slice(1) === t.dataset.ruta) mostrar(t.dataset.ruta);
    else location.hash = t.dataset.ruta;
  })
);
window.addEventListener('hashchange', () => mostrar(location.hash.slice(1)));

// ---------- Estado de red ----------

const pillRed = document.getElementById('estado-red');
const actualizarRed = () => { pillRed.hidden = navigator.onLine; };
window.addEventListener('online', actualizarRed);
window.addEventListener('offline', actualizarRed);

// ---------- Actualizaciones ----------

// Borra solo los archivos de la app guardados (no la base de datos) y recarga desde internet.
async function forzarActualizacion() {
  if (!navigator.onLine) throw new Error('Necesitas internet para actualizar.');
  const regs = (await navigator.serviceWorker?.getRegistrations?.()) || [];
  await Promise.all(regs.map((r) => r.unregister()));
  const claves = await caches.keys();
  await Promise.all(claves.map((k) => caches.delete(k)));
  location.reload();
}

// "1.10.0" vs "1.9.2" → 1 (mayor), 0 (igual) o -1 (menor), comparando número por número
function compararVersiones(x, y) {
  const a = x.split('.').map(Number), b = y.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0) ? 1 : -1;
  }
  return 0;
}

// En el APK las versiones nuevas llegan como APK: revisamos la última publicada en GitHub.
// Devuelve true si hay una nueva (y muestra el aviso), false si no, null si no se pudo revisar.
async function buscarApkNuevo() {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: 'no-store' });
    if (!r.ok) return null;
    const rel = await r.json();
    const ultima = String(rel.tag_name || '').replace(/^v/, '');
    const apk = rel.assets?.find((a) => a.name.endsWith('.apk'));
    if (!apk || compararVersiones(ultima, APP_VERSION) <= 0) return false;
    const aviso = document.getElementById('aviso-actualizacion');
    aviso.querySelector('span').textContent = `Hay una versión nueva (${ultima}).`;
    const btn = document.getElementById('btn-actualizar');
    btn.textContent = 'Descargar';
    // Abrir una dirección de fuera hace que Android la abra en el navegador, que descarga el APK
    btn.onclick = () => { location.href = apk.browser_download_url; };
    aviso.hidden = false;
    return true;
  } catch {
    return null;
  }
}

function registrarSW() {
  if (esNativo) return; // dentro del APK los archivos ya vienen incluidos
  if (!('serviceWorker' in navigator)) return;
  const aviso = document.getElementById('aviso-actualizacion');
  // Si la página ya estaba controlada, cualquier service worker nuevo es una actualización.
  // En la primera visita no hay nada que actualizar.
  const yaControlada = !!navigator.serviceWorker.controller;
  let pidioActualizar = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (pidioActualizar) location.reload();
  });

  navigator.serviceWorker.register('sw.js').then((reg) => {
    const ofrecer = (sw) => {
      aviso.hidden = false;
      document.getElementById('btn-actualizar').onclick = () => {
        pidioActualizar = true;
        sw.postMessage('activar');
      };
    };
    if (reg.waiting && yaControlada) ofrecer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const nuevo = reg.installing;
      nuevo?.addEventListener('statechange', () => {
        if (nuevo.state === 'installed' && yaControlada) ofrecer(nuevo);
      });
    });
    // Buscar versión nueva cada vez que se vuelve a la app
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update();
    });
  });
}

// ---------- Inicio ----------

async function iniciar() {
  await abrirDB();
  await cargarUnidad();
  if (!(await getAjuste('primerUso'))) {
    await setAjuste('primerUso', new Date().toISOString());
    pedirPersistencia();
  }
  actualizarRed();
  registrarSW();
  mostrar(location.hash.slice(1) || 'entrenar');
  if (esNativo) {
    Recordatorios.iniciar();
    if (navigator.onLine) buscarApkNuevo();
  }
}

iniciar();
