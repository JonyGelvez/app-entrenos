import { abrirDB, contar, pedirPersistencia, getAjuste, setAjuste, ALMACENES } from './db.js';
import { esc } from './util.js';
import * as Ejercicios from './ejercicios.js';
import * as Sesion from './sesion.js';

export const APP_VERSION = '0.3.0';

let vista = document.getElementById('vista');
const titulo = document.getElementById('titulo');


// ---------- Vistas ----------

const vistas = {
  async entrenar() {
    return Sesion.vistaInicio();
  },

  async sesion(id) {
    return Sesion.vistaSesion(id);
  },

  async ejercicios(accion, id) {
    if (accion === 'nuevo') return Ejercicios.vistaFormulario(null);
    if (accion === 'editar') return Ejercicios.vistaFormulario(id);
    return Ejercicios.vistaLista();
  },

  async progreso() {
    return `
      <section class="card">
        <h2>Historial y progreso</h2>
        <p>Gráficas, récords y sugerencias de cuándo subir. Llega en el paso 7.</p>
      </section>`;
  },

  async ajustes() {
    const persistente = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
    const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
    const usadoKB = est ? Math.round((est.usage || 0) / 1024) : '?';
    const conteos = await Promise.all(ALMACENES.filter((a) => a !== 'ajustes').map(async (a) => `${a}: ${await contar(a)}`));
    const instalada = window.matchMedia('(display-mode: standalone)').matches;
    const primeraVez = await getAjuste('primerUso');

    return `
      <section class="card">
        <h2>Datos en este celular</h2>
        <p>Almacenamiento protegido: <strong>${persistente ? 'sí' : 'no'}</strong></p>
        <p>Espacio usado: ${usadoKB} KB</p>
        <p class="muted">${esc(conteos.join(' · '))}</p>
        ${persistente ? '' : '<button id="btn-persistir" class="btn btn-bloque" style="margin-top:12px">Proteger mis datos</button>'}
      </section>
      <section class="card">
        <h2>Respaldo</h2>
        <p>Exportar a CSV y copia en Google Drive llegan en el paso 8.</p>
      </section>
      <section class="card">
        <h2>Acerca de</h2>
        <p>Versión ${APP_VERSION} · ${instalada ? 'instalada' : 'en el navegador'}</p>
        ${primeraVez ? `<p class="muted">Usándola desde ${new Date(primeraVez).toLocaleDateString('es')}</p>` : ''}
      </section>`;
  },
};

const TITULOS = { entrenar: 'Entrenar', sesion: 'Entreno', ejercicios: 'Ejercicios', progreso: 'Progreso', ajustes: 'Ajustes' };

const SUBTITULOS = { nuevo: 'Nuevo ejercicio', editar: 'Editar ejercicio' };

let limpiar = () => {};
let turno = 0;

async function mostrar(hash, { mantenerScroll = false } = {}) {
  let [ruta, ...args] = (hash || '').split('/');
  if (!vistas[ruta]) ruta = 'entrenar';
  const miTurno = ++turno;
  titulo.textContent = SUBTITULOS[args[0]] || TITULOS[ruta];
  const tabRuta = ruta === 'sesion' ? 'entrenar' : ruta;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('activo', t.dataset.ruta === tabRuta));
  let html;
  try {
    html = await vistas[ruta](...args);
  } catch (err) {
    html = `<section class="card"><h2>Algo falló</h2><p>${esc(err.message)}</p></section>`;
  }
  if (miTurno !== turno) return; // llegó otra navegación mientras cargaba
  limpiar();
  limpiar = () => {};
  // Reemplazar el contenedor quita los listeners de la pantalla anterior
  const nueva = vista.cloneNode(false);
  vista.replaceWith(nueva);
  vista = nueva;
  const y = window.scrollY;
  vista.innerHTML = html;
  window.scrollTo(0, mantenerScroll ? y : 0);
  if (ruta === 'entrenar') limpiar = Sesion.montarInicio(vista);
  if (ruta === 'sesion') limpiar = Sesion.montarSesion(vista, args[0], () => mostrar(hash, { mantenerScroll: true }));
  enlazar();
}

function enlazar() {
  const formEj = vista.querySelector('[data-form=ejercicio]');
  if (formEj) {
    formEj.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const err = formEj.querySelector('[data-error]');
      try {
        const nuevoEj = await Ejercicios.guardarDesdeFormulario(formEj);
        const activa = await Sesion.sesionActivaId();
        if (location.hash.endsWith('/volver') && activa) {
          await Sesion.agregarEjercicioASesion(activa, nuevoEj);
          location.hash = `sesion/${activa}`;
        } else {
          location.hash = 'ejercicios';
        }
      } catch (e) {
        err.textContent = e.message;
        err.hidden = false;
      }
    });
    formEj.querySelector('[data-accion=borrar]')?.addEventListener('click', async (ev) => {
      const b = ev.currentTarget;
      if (b.dataset.confirmar !== 'si') {
        b.dataset.confirmar = 'si';
        b.textContent = 'Toca otra vez para confirmar';
        return;
      }
      await Ejercicios.borrarEjercicio(formEj.dataset.id);
      location.hash = 'ejercicios';
    });
  }
  vista.querySelector('[data-accion=basicos]')?.addEventListener('click', async () => {
    await Ejercicios.agregarBasicos();
    mostrar('ejercicios');
  });

  document.getElementById('btn-persistir')?.addEventListener('click', async () => {
    await pedirPersistencia();
    mostrar('ajustes');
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

function registrarSW() {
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
  if (!(await getAjuste('primerUso'))) {
    await setAjuste('primerUso', new Date().toISOString());
    pedirPersistencia();
  }
  actualizarRed();
  registrarSW();
  mostrar(location.hash.slice(1) || 'entrenar');
}

iniciar();
