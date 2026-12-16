// Paso 3: registrar entrenos (sesiones con ejercicios y series).
import { I } from './iconos.js';
import { obtener, guardar, borrar, todos, porIndice, nuevoId, getAjuste, setAjuste } from './db.js';
import { esc, pantallaEncendida, avisoEntrenoEnCurso, quitarAvisoEntreno } from './util.js';
import { listarEjercicios } from './ejercicios.js';
import { avisoFin, avisoCorto, desbloquearAudio } from './sonido.js';
import { aUnidad, aKg, fmtPeso, uPeso } from './unidades.js';

const DESCANSOS = [15, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300];

// ---------- Utilidades ----------

const pad = (n) => String(n).padStart(2, '0');

export function mmss(seg) {
  seg = Math.max(0, Math.round(seg));
  const h = Math.floor(seg / 3600);
  const m = Math.floor((seg % 3600) / 60);
  const s = seg % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

// ISO -> valor para <input type="datetime-local"> en hora local
function aLocal(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fechaLarga(iso) {
  return new Date(iso).toLocaleString('es', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const num = (v) => {
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

function resumenSeries(series, ej) {
  if (!series.length) return '';
  return series.map((s) => {
    const base = ej?.tipo === 'tiempo' ? `${s.segundos ?? 0} s` : `${s.reps ?? 0}`;
    return s.pesoKg ? `${base} × ${fmtPeso(s.pesoKg)}` : base;
  }).join(' · ');
}

async function seriesDeSesion(sesionId) {
  const lista = await porIndice('series', 'sesionId', sesionId);
  return lista.sort((a, b) => a.n - b.n);
}

// Últimas series de un ejercicio en un entreno anterior ya terminado
async function anterior(ejercicioId, sesionActualId) {
  const series = await porIndice('series', 'ejercicioId', ejercicioId);
  const porSesion = new Map();
  for (const s of series) {
    if (s.sesionId === sesionActualId) continue;
    if (!porSesion.has(s.sesionId)) porSesion.set(s.sesionId, []);
    porSesion.get(s.sesionId).push(s);
  }
  let mejor = null;
  for (const [sid, lista] of porSesion) {
    const ses = await obtener('sesiones', sid);
    if (!ses || !ses.fin) continue;
    if (!mejor || ses.inicio > mejor.ses.inicio) mejor = { ses, lista: lista.sort((a, b) => a.n - b.n) };
  }
  return mejor;
}

// ---------- Sesiones ----------

export async function sesionActivaId() {
  const id = await getAjuste('sesionActiva');
  if (!id) return null;
  const s = await obtener('sesiones', id);
  return s && !s.fin ? id : null;
}

export async function iniciarSesion() {
  const existente = await sesionActivaId();
  if (existente) return existente;
  const id = nuevoId();
  await guardar('sesiones', {
    id,
    inicio: new Date().toISOString(),
    fin: null,
    notas: '',
    ejercicios: [],
    descansoSeg: (await getAjuste('descansoSeg')) || 90,
  });
  await setAjuste('sesionActiva', id);
  return id;
}

async function terminarSesion(id) {
  const ses = await obtener('sesiones', id);
  // Se descartan series vacías que no se marcaron
  for (const s of await seriesDeSesion(id)) {
    const vacia = !s.hecho && !s.reps && !s.segundos;
    if (vacia) await borrar('series', s.id);
  }
  const restantes = await seriesDeSesion(id);
  ses.ejercicios = ses.ejercicios.filter((e) => restantes.some((s) => s.ejercicioId === e));
  ses.fin = ses.fin || new Date().toISOString();
  await guardar('sesiones', ses);
  if ((await getAjuste('sesionActiva')) === id) await setAjuste('sesionActiva', null);
}

async function borrarSesion(id) {
  for (const s of await seriesDeSesion(id)) await borrar('series', s.id);
  await borrar('sesiones', id);
  if ((await getAjuste('sesionActiva')) === id) await setAjuste('sesionActiva', null);
}

// ---------- Texto de un entreno (para pegar en el chat) ----------

export async function entrenoTexto(id) {
  const ses = await obtener('sesiones', id);
  if (!ses) return '';
  const ejercicios = new Map((await todos('ejercicios')).map((e) => [e.id, e]));
  const series = (await seriesDeSesion(id)).filter((s) => s.hecho || s.reps || s.segundos);
  const fin = ses.fin ? new Date(ses.fin) : new Date();
  const min = Math.round((fin - new Date(ses.inicio)) / 60000);
  const fecha = new Date(ses.inicio).toLocaleString('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const rutina = ses.rutinaId ? await obtener('rutinas', ses.rutinaId) : null;

  const l = [`ENTRENO · ${fecha} · ${min} min${ses.fin ? '' : ' (en curso)'}`];
  if (rutina) l.push(`Rutina: ${rutina.nombre}`);
  if (ses.notas) l.push(`Notas: ${ses.notas}`);
  ses.ejercicios.forEach((ejId, i) => {
    const ej = ejercicios.get(ejId) || { nombre: 'Ejercicio borrado', tipo: 'reps' };
    const suyas = series.filter((s) => s.ejercicioId === ejId);
    if (!suyas.length) return;
    const tiempo = ej.tipo === 'tiempo';
    const obj = tiempo ? (ej.objetivoSeg ? `, objetivo ${ej.objetivoSeg} s` : '') : (ej.repsMax ? `, objetivo ${ej.repsMin}-${ej.repsMax}` : '');
    l.push('');
    l.push(`${i + 1}. ${ej.nombre} (${tiempo ? 'tiempo' : 'reps'}${obj})`);
    suyas.forEach((s, k) => {
      const valor = tiempo ? `${s.segundos ?? 0} s` : `${s.reps ?? 0} reps`;
      const extra = [s.pesoKg ? fmtPeso(s.pesoKg) : '', s.fallo ? 'al fallo' : '', s.hecho ? '' : 'sin marcar', s.nota || ''].filter(Boolean);
      l.push(`   S${k + 1}: ${valor}${extra.length ? ` · ${extra.join(' · ')}` : ''}`);
    });
    const nota = ses.notasEj?.[ejId];
    if (nota) l.push(`   Notas: ${nota}`);
  });
  if (l.length === 1 || !series.length) l.push('(sin series registradas)');
  return l.join('\n');
}

// ---------- Pantalla "Entrenar" ----------

export async function vistaInicio() {
  const activa = await sesionActivaId();
  const ejercicios = new Map((await todos('ejercicios')).map((e) => [e.id, e]));
  const terminadas = (await todos('sesiones'))
    .filter((s) => s.fin)
    .sort((a, b) => b.inicio.localeCompare(a.inicio))
    .slice(0, 10);

  const tarjetas = await Promise.all(terminadas.map(async (s) => {
    const series = await seriesDeSesion(s.id);
    const nombres = s.ejercicios.map((e) => ejercicios.get(e)?.nombre || 'Ejercicio borrado');
    const min = Math.round((new Date(s.fin) - new Date(s.inicio)) / 60000);
    return `
      <a class="card item" href="#sesion/${s.id}">
        <div class="fila"><h2>${esc(fechaLarga(s.inicio))}</h2><span class="pill">${min} min</span></div>
        <div class="fila"><p>${series.length} series · ${esc(nombres.join(', ') || 'Sin ejercicios')}</p>
          <button class="mini" data-copiar-entreno="${s.id}" aria-label="Copiar este entreno">${I('copiar')}</button></div>
      </a>`;
  }));

  const rutinas = (await todos('rutinas')).sort((a, b) => b.creado.localeCompare(a.creado));
  const listaRutinas = rutinas.map((r) => `
    <div class="card compacta">
      <div class="fila">
        <div>
          <h2>${esc(r.nombre)}</h2>
          <p>${r.items.map((i) => esc(ejercicios.get(i.ejercicioId)?.nombre || '?')).join(', ')}</p>
        </div>
        <span class="acciones">
          <button class="mini" data-accion="borrar-rutina" data-id="${r.id}" aria-label="Borrar rutina">${I('basura')}</button>
          ${activa ? '' : `<button class="mini acento" data-accion="empezar-rutina" data-id="${r.id}" aria-label="Empezar rutina">${I('play')}</button>`}
        </span>
      </div>
    </div>`).join('');

  return `
    ${activa
      ? `<a class="btn btn-primario btn-bloque btn-xl" href="#sesion/${activa}">${I('play')} Continuar entreno</a>`
      : `<button class="btn btn-primario btn-bloque btn-xl" data-accion="iniciar">${I('play')} Entreno libre</button>`}
    <p class="error" data-error hidden></p>

    <div class="atajos">
      <a class="card item atajo" href="#vacio"><span class="ico">${I('aire')}</span><span>Vacío abdominal</span></a>
      <a class="card item atajo" href="#kegel"><span class="ico">${I('pulso')}</span><span>Kegel</span></a>
    </div>

    <div class="fila seccion-fila">
      <h3 class="seccion">Mis rutinas</h3>
      <a class="mini enlace" href="#rutinas/importar">+ Importar</a>
    </div>
    ${listaRutinas || '<p class="muted">Pega una rutina del chat con "+ Importar" y empiézala con un toque.</p>'}

    <h3 class="seccion">Últimos entrenos</h3>
    ${tarjetas.join('') || '<p class="muted">Todavía no hay entrenos terminados.</p>'}`;
}

export function montarInicio(vista) {
  vista.querySelector('[data-accion=iniciar]')?.addEventListener('click', async () => {
    desbloquearAudio();
    const id = await iniciarSesion();
    location.hash = `sesion/${id}`;
  });
  return () => {};
}

// ---------- Pantalla de una sesión ----------

let recienTerminada = null;

export async function vistaSesion(id) {
  const ses = await obtener('sesiones', id);
  const banner = recienTerminada === id;
  recienTerminada = null;
  if (!ses) return '<section class="card"><h2>No encontrado</h2><p>Ese entreno ya no existe.</p></section>';
  const ejercicios = new Map((await todos('ejercicios')).map((e) => [e.id, e]));
  const series = await seriesDeSesion(id);
  const activa = !ses.fin;

  const total = ses.ejercicios.length;
  const bloques = await Promise.all(ses.ejercicios.map(async (ejId, pos) => {
    const ej = ejercicios.get(ejId) || { nombre: 'Ejercicio borrado', tipo: 'reps', usaPeso: true };
    const suyas = series.filter((s) => s.ejercicioId === ejId);
    const prev = await anterior(ejId, id);
    const tiempo = ej.tipo === 'tiempo';
    const conPeso = ej.usaPeso || suyas.some((s) => s.pesoKg);

    const filas = suyas.map((s, i) => {
      const ant = prev?.lista[i];
      const antTxt = ant ? `Anterior: ${tiempo ? `${ant.segundos ?? 0} s` : (ant.reps ?? 0)}${ant.pesoKg ? ` × ${fmtPeso(ant.pesoKg)}` : ''}${ant.fallo ? ' · fallo' : ''}` : '';
      return `
      <div class="serie-bloque ${s.fallo ? 'fallo' : ''}" data-serie="${s.id}">
        <div class="serie ${s.hecho ? 'hecho' : ''}">
          <span class="n">${i + 1}</span>
          ${conPeso ? `<input inputmode="decimal" data-campo="pesoKg" value="${aUnidad(s.pesoKg) ?? ''}" placeholder="${aUnidad(ant?.pesoKg) ?? uPeso()}" aria-label="Peso en ${uPeso()}">` : '<span></span>'}
          <div class="valor">
            <input inputmode="numeric" data-campo="${tiempo ? 'segundos' : 'reps'}" value="${(tiempo ? s.segundos : s.reps) ?? ''}" placeholder="${esc(s.objetivo || (tiempo ? 'seg' : 'reps'))}" aria-label="${tiempo ? 'Segundos' : 'Repeticiones'}">
            ${tiempo ? `<button class="mini" data-accion="crono" aria-label="Cronómetro">${I('reloj')}</button>` : ''}
          </div>
          <button class="check" data-accion="check" aria-label="Marcar serie hecha">${I('check')}</button>
        </div>
        <div class="serie-sub">
          <span class="ant">${esc(antTxt)}</span>
          <button class="chip ${s.fallo ? 'on' : ''}" data-accion="fallo" aria-pressed="${!!s.fallo}">${I('llama')} Fallo</button>
          <button class="chip ${s.nota ? 'on' : ''}" data-accion="nota-serie" aria-label="Nota de la serie">${I('nota')}</button>
          <button class="chip borrar" data-accion="borrar-serie" aria-label="Borrar serie">${I('basura')}</button>
        </div>
        <input class="nota-serie" data-texto-serie="nota" value="${esc(s.nota || '')}" placeholder="Nota de esta serie (técnica, molestia...)" ${s.nota ? '' : 'hidden'}>
      </div>`;
    }).join('');

    const descEj = ej.descansoSeg || null;
    return `
      <section class="card ej" data-ej="${ejId}">
        <div class="fila">
          <h2>${esc(ej.nombre)}</h2>
          <div class="ej-botones">
            <button class="mini" data-accion="mover-ej" data-dir="-1" aria-label="Subir ejercicio" ${pos === 0 ? 'disabled' : ''}>${I('arriba')}</button>
            <button class="mini" data-accion="mover-ej" data-dir="1" aria-label="Bajar ejercicio" ${pos === total - 1 ? 'disabled' : ''}>${I('abajo')}</button>
            <button class="mini" data-accion="quitar-ej" aria-label="Quitar ejercicio">${I('x')}</button>
          </div>
        </div>
        ${ej.repsMax ? `<p class="anterior">Objetivo: ${ej.repsMin}${ej.repsMax !== ej.repsMin ? `-${ej.repsMax}` : ''} reps</p>` : ''}
        ${tiempo && ej.objetivoSeg ? `<p class="anterior">Objetivo: ${ej.objetivoSeg} s</p>` : ''}
        <div class="fila ej-opciones">
          <label class="desc-ej">${I('descanso')} Descanso
            <select data-descanso-ej="${ejId}">
              <option value="">Igual que el entreno</option>
              ${DESCANSOS.map((d) => `<option value="${d}" ${d === descEj ? 'selected' : ''}>${mmss(d)}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="serie cabecera">
          <span>Serie</span><span>${conPeso ? (uPeso() === 'lb' ? 'Lb' : 'Kg') : ''}</span><span>${tiempo ? 'Segundos' : 'Reps'}</span><span></span>
        </div>
        ${filas}
        <button class="btn btn-bloque" data-accion="agregar-serie">+ Serie</button>
        <input class="nota-ej" data-nota-ej="${ejId}" value="${esc(ses.notasEj?.[ejId] || '')}" placeholder="Notas de ${esc(ej.nombre)} en este entreno">
      </section>`;
  }));

  const lista = await listarEjercicios();
  const opciones = lista.map((e) => `
    <button class="opcion-ej" data-accion="elegir-ej" data-id="${e.id}">
      <span>${esc(e.nombre)}</span><span class="muted">${e.tipo === 'tiempo' ? I('reloj') : I('repetir')}</span>
    </button>`).join('');

  return `
    ${banner ? `<section class="card terminado">
      <h2>${I('hecho')} Entreno terminado</h2>
      <p>Cópialo y pégalo en el chat de rutinas para planear el siguiente.</p>
      <button class="btn btn-primario btn-bloque" data-copiar-entreno="${id}" style="margin-top:12px">${I('copiar')} Copiar este entreno</button>
    </section>` : ''}
    <section class="card" data-sesion="${id}">
      <label class="campo">Fecha y hora
        <input type="datetime-local" data-campo-sesion="inicio" value="${aLocal(ses.inicio)}">
      </label>
      <div class="fila" style="margin-top:12px">
        <span class="muted">${activa ? 'Duración' : 'Duró'}</span>
        <span class="num" data-duracion>${mmss(((activa ? Date.now() : new Date(ses.fin)) - new Date(ses.inicio)) / 1000)}</span>
      </div>
      <label class="campo" style="margin-top:12px">Descanso entre series
        <select data-campo-sesion="descansoSeg">
          ${DESCANSOS.map((d) => `<option value="${d}" ${d === ses.descansoSeg ? 'selected' : ''}>${mmss(d)}</option>`).join('')}
        </select>
      </label>
    </section>

    ${bloques.join('') || '<p class="muted" style="text-align:center">Agrega tu primer ejercicio.</p>'}

    <button class="btn btn-bloque" data-accion="abrir-selector">+ Agregar ejercicio</button>

    <div class="selector" data-selector hidden>
      <div class="selector-caja">
        <div class="fila"><h2>Elegir ejercicio</h2><button class="mini" data-accion="cerrar-selector" aria-label="Cerrar">${I('x')}</button></div>
        <div class="selector-lista">${opciones || '<p class="muted">No tienes ejercicios todavía.</p>'}</div>
        <a class="btn btn-bloque" href="#ejercicios/nuevo/volver">Crear ejercicio nuevo</a>
      </div>
    </div>

    <label class="campo" style="margin-top:16px">Notas
      <textarea rows="2" data-campo-sesion="notas" placeholder="Cómo te sentiste, energía, molestias...">${esc(ses.notas || '')}</textarea>
    </label>

    <div style="height:16px"></div>
    ${activa
      ? '<button class="btn btn-primario btn-bloque" data-accion="terminar">Terminar entreno</button>'
      : '<a class="btn btn-primario btn-bloque" href="#entrenar">Listo</a>'}
    <button class="btn btn-bloque" data-copiar-entreno="${id}" style="margin-top:8px">${I('copiar')} Copiar este entreno</button>
    <button class="btn btn-peligro btn-bloque" data-accion="borrar-sesion" style="margin-top:8px">${activa ? 'Descartar entreno' : 'Borrar entreno'}</button>`;
}

// Estado de temporizadores (sobrevive a cambios de pantalla)
const crono = { serieId: null, inicio: 0 };

export function montarSesion(vista, id, recargar) {
  let intervalo = null;

  const ses = () => obtener('sesiones', id);

  const cabecera = document.getElementById('cabecera-extra');
  let inicioSes = null;
  let activaSes = false;

  const pintarDuracion = () => {
    if (!inicioSes) return;
    const t = mmss(((activaSes ? Date.now() : finSes) - inicioSes) / 1000);
    if (cabecera) { cabecera.innerHTML = `${I('reloj')}<span>${t}</span>`; cabecera.hidden = false; }
    const dur = vista.querySelector('[data-duracion]');
    if (dur) dur.textContent = t;
  };
  let finSes = 0;
  ses().then((s) => {
    if (!s) return;
    inicioSes = new Date(s.inicio).getTime();
    activaSes = !s.fin;
    finSes = s.fin ? new Date(s.fin).getTime() : 0;
    pintarDuracion();
    if (activaSes) avisoEntrenoEnCurso(id, s.inicio);
  });

  const tic = () => {
    pintarDuracion();
    if (crono.serieId) {
      const inp = vista.querySelector(`[data-serie="${crono.serieId}"] [data-campo=segundos]`);
      if (inp) inp.value = Math.floor((Date.now() - crono.inicio) / 1000);
    }
  };
  intervalo = setInterval(tic, 1000);

  // Cambios en campos de series
  vista.addEventListener('change', async (ev) => {
    const t = ev.target;
    const fila = t.closest('[data-serie]');
    if (fila && t.dataset.textoSerie) {
      const s = await obtener('series', fila.dataset.serie);
      if (!s) return;
      s.nota = t.value.trim();
      await guardar('series', s);
      fila.querySelector('[data-accion=nota-serie]')?.classList.toggle('on', !!s.nota);
      return;
    }
    if (t.dataset.notaEj) {
      const s = await ses();
      s.notasEj = { ...(s.notasEj || {}), [t.dataset.notaEj]: t.value.trim() };
      await guardar('sesiones', s);
      return;
    }
    if (t.dataset.descansoEj) {
      const ej = await obtener('ejercicios', t.dataset.descansoEj);
      if (ej) { ej.descansoSeg = t.value ? Number(t.value) : null; await guardar('ejercicios', ej); }
      return;
    }
    if (fila && t.dataset.campo) {
      const s = await obtener('series', fila.dataset.serie);
      if (!s) return;
      s[t.dataset.campo] = valorCampo(t, s);
      await guardar('series', s);
      return;
    }
    const campo = t.dataset.campoSesion;
    if (campo) {
      const s = await ses();
      if (campo === 'inicio') {
        const d = new Date(t.value);
        if (isNaN(d)) return;
        s.inicio = d.toISOString();
      } else if (campo === 'descansoSeg') {
        s.descansoSeg = Number(t.value);
        await setAjuste('descansoSeg', s.descansoSeg);
      } else {
        s[campo] = t.value;
      }
      await guardar('sesiones', s);
    }
  });

  const descansar = async (ejercicioId) => {
    const sesion = await ses();
    if (sesion.fin) return;
    const ej = await obtener('ejercicios', ejercicioId);
    iniciarDescanso(ej?.descansoSeg || sesion.descansoSeg || 90);
  };

  vista.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-accion]');
    if (!b) return;
    desbloquearAudio();
    const accion = b.dataset.accion;
    const bloque = b.closest('[data-ej]');
    const fila = b.closest('[data-serie]');
    const selector = vista.querySelector('[data-selector]');

    if (accion === 'abrir-selector') { selector.hidden = false; return; }
    if (accion === 'cerrar-selector') { selector.hidden = true; return; }

    if (accion === 'elegir-ej') {
      await agregarEjercicioASesion(id, b.dataset.id);
      recargar();
      return;
    }

    if (accion === 'agregar-serie') {
      await nuevaSerie(id, bloque.dataset.ej);
      recargar();
      return;
    }

    if (accion === 'fallo') {
      const s = await obtener('series', fila.dataset.serie);
      leerFila(fila, s);
      s.fallo = !s.fallo;
      await guardar('series', s);
      b.classList.toggle('on', s.fallo);
      b.setAttribute('aria-pressed', s.fallo);
      fila.classList.toggle('fallo', s.fallo);
      return;
    }

    if (accion === 'borrar-serie') {
      // Primer toque pide confirmar; el segundo borra la serie
      if (!confirmar(b)) return;
      if (crono.serieId === fila.dataset.serie) { crono.serieId = null; pantallaEncendida('crono-serie', false); }
      await borrar('series', fila.dataset.serie);
      recargar();
      return;
    }

    if (accion === 'nota-serie') {
      const inp = fila.querySelector('[data-texto-serie]');
      if (inp.hidden) { inp.hidden = false; inp.focus(); } else if (!inp.value) inp.hidden = true;
      return;
    }

    if (accion === 'check') {
      const s = await obtener('series', fila.dataset.serie);
      leerFila(fila, s);
      // Si la dejó vacía y hay objetivo de la rutina, se usa el objetivo
      if (!s.hecho && s.objetivo) {
        const n = parseInt(s.objetivo, 10);
        if (s.objetivo.endsWith('s') && !s.segundos) s.segundos = n;
        else if (!s.objetivo.endsWith('s') && !s.reps) s.reps = n;
        const inp = fila.querySelector('[data-campo=reps], [data-campo=segundos]');
        if (inp && !inp.value) inp.value = s.objetivo.endsWith('s') ? s.segundos : s.reps;
      }
      if (crono.serieId === s.id) pararCrono(fila, s);
      s.hecho = !s.hecho;
      await guardar('series', s);
      fila.querySelector('.serie').classList.toggle('hecho', s.hecho);
      if (s.hecho) {
        avisoCorto();
        await descansar(s.ejercicioId);
      }
      return;
    }

    if (accion === 'crono') {
      const s = await obtener('series', fila.dataset.serie);
      if (crono.serieId === s.id) {
        await pararCrono(fila, s);
        s.hecho = true;
        await guardar('series', s);
        fila.querySelector('.serie').classList.add('hecho');
        avisoCorto();
        await descansar(s.ejercicioId);
      } else {
        if (crono.serieId) return; // solo un cronómetro a la vez
        crono.serieId = s.id;
        crono.inicio = Date.now();
        pantallaEncendida('crono-serie', true);
        b.innerHTML = I('stop');
        b.classList.add('activo');
        avisoCorto();
      }
      return;
    }

    if (accion === 'mover-ej') {
      // Intercambia el ejercicio con el de arriba o el de abajo. El orden vive en
      // ses.ejercicios (un arreglo de ids), así que basta con cambiar dos posiciones.
      const s = await ses();
      const ejId = bloque.dataset.ej;
      const i = s.ejercicios.indexOf(ejId);
      const j = i + Number(b.dataset.dir);
      if (i < 0 || j < 0 || j >= s.ejercicios.length) return;
      [s.ejercicios[i], s.ejercicios[j]] = [s.ejercicios[j], s.ejercicios[i]];
      await guardar('sesiones', s);
      // Que el ejercicio movido quede en el mismo lugar de la pantalla (la vista "lo sigue")
      const yAntes = bloque.getBoundingClientRect().top;
      await recargar();
      const movido = document.querySelector(`.card.ej[data-ej="${CSS.escape(ejId)}"]`);
      if (movido) {
        window.scrollBy(0, movido.getBoundingClientRect().top - yAntes);
        movido.classList.add('recien-movido');
        setTimeout(() => movido.classList.remove('recien-movido'), 700);
      }
      return;
    }

    if (accion === 'quitar-ej') {
      if (!confirmar(b)) return;
      const s = await ses();
      s.ejercicios = s.ejercicios.filter((e) => e !== bloque.dataset.ej);
      await guardar('sesiones', s);
      for (const x of await seriesDeSesion(id)) if (x.ejercicioId === bloque.dataset.ej) await borrar('series', x.id);
      recargar();
      return;
    }

    if (accion === 'terminar') {
      if (crono.serieId) { crono.serieId = null; pantallaEncendida('crono-serie', false); }
      pararDescanso();
      quitarAvisoEntreno();
      await terminarSesion(id);
      recienTerminada = id;
      await recargar();
      window.scrollTo(0, 0); // al terminar, subir para ver el aviso y el botón Copiar
      return;
    }

    if (accion === 'borrar-sesion') {
      if (!confirmar(b)) return;
      pararDescanso();
      if (crono.serieId) { crono.serieId = null; pantallaEncendida('crono-serie', false); }
      if (activaSes) quitarAvisoEntreno();
      await borrarSesion(id);
      location.hash = 'entrenar';
    }
  });

  // Al volver a la app, retomar el cronómetro de una serie si seguía corriendo
  if (crono.serieId) {
    const btn = vista.querySelector(`[data-serie="${crono.serieId}"] [data-accion=crono]`);
    if (btn) { btn.innerHTML = I('stop'); btn.classList.add('activo'); }
  }

  return () => {
    clearInterval(intervalo);
    if (cabecera) cabecera.hidden = true;
  };
}

// El peso se escribe en lb (o kg) pero se guarda en kg
function valorCampo(inp, s) {
  const v = num(inp.value);
  return inp.dataset.campo === 'pesoKg' ? aKg(v, s.pesoKg) : v;
}

// Toma los valores escritos en la fila (por si el guardado de 'change' aún no terminó)
function leerFila(fila, s) {
  fila.querySelectorAll('input[data-campo]').forEach((inp) => { s[inp.dataset.campo] = valorCampo(inp, s); });
}

async function pararCrono(fila, s) {
  leerFila(fila, s);
  s.segundos = Math.floor((Date.now() - crono.inicio) / 1000);
  crono.serieId = null;
  pantallaEncendida('crono-serie', false);
  await guardar('series', s);
  const inp = fila.querySelector('[data-campo=segundos]');
  if (inp) inp.value = s.segundos;
  const btn = fila.querySelector('[data-accion=crono]');
  if (btn) { btn.innerHTML = I('reloj'); btn.classList.remove('activo'); }
}

function confirmar(b) {
  if (b.dataset.confirmar === 'si') return true;
  b.dataset.confirmar = 'si';
  b.dataset.htmlOriginal = b.innerHTML;
  b.textContent = b.classList.contains('mini') || b.classList.contains('chip') ? '¿Borrar?' : 'Toca otra vez para confirmar';
  setTimeout(() => {
    if (b.isConnected) { b.dataset.confirmar = ''; b.innerHTML = b.dataset.htmlOriginal; }
  }, 4000);
  return false;
}

// Agrega un ejercicio a la sesión con una primera serie
export async function agregarEjercicioASesion(sesionId, ejercicioId) {
  const s = await obtener('sesiones', sesionId);
  if (!s) return;
  if (!s.ejercicios.includes(ejercicioId)) s.ejercicios.push(ejercicioId);
  await guardar('sesiones', s);
  const ya = (await seriesDeSesion(sesionId)).some((x) => x.ejercicioId === ejercicioId);
  if (!ya) await nuevaSerie(sesionId, ejercicioId);
}

// Crea una serie copiando los valores de la última del mismo ejercicio
async function nuevaSerie(sesionId, ejercicioId) {
  const todas = await seriesDeSesion(sesionId);
  const suyas = todas.filter((s) => s.ejercicioId === ejercicioId);
  let base = suyas[suyas.length - 1];
  if (!base) {
    const prev = await anterior(ejercicioId, sesionId);
    base = prev?.lista[0];
  }
  const ej = await obtener('ejercicios', ejercicioId);
  await guardar('series', {
    id: nuevoId(),
    sesionId,
    ejercicioId,
    n: todas.length ? Math.max(...todas.map((s) => s.n)) + 1 : 1,
    reps: base?.reps ?? null,
    segundos: base?.segundos ?? null,
    pesoKg: base?.pesoKg ?? (ej?.usaPeso && ej?.pesoDefecto ? ej.pesoDefecto : null),
    hecho: false,
    creado: new Date().toISOString(),
  });
}

// ---------- Barra de descanso ----------

const descanso = { fin: 0, total: 0, intervalo: null };
let barra = null;

function crearBarra() {
  if (barra) return barra;
  barra = document.createElement('div');
  barra.className = 'descanso';
  barra.hidden = true;
  barra.innerHTML = `
    <span>Descanso</span>
    <span class="num" data-restante>0:00</span>
    <button class="mini" data-d="-15">-15</button>
    <button class="mini" data-d="15">+15</button>
    <button class="mini" data-d="saltar">Saltar</button>
    <div class="progreso-desc" data-progreso-desc></div>`;
  barra.addEventListener('click', (ev) => {
    const d = ev.target.closest('[data-d]')?.dataset.d;
    if (!d) return;
    if (d === 'saltar') return pararDescanso();
    descanso.fin += Number(d) * 1000;
    descanso.total = Math.max(descanso.total + Number(d), 1);
    pintarDescanso();
  });
  document.body.appendChild(barra);
  return barra;
}

function pintarDescanso() {
  const restante = (descanso.fin - Date.now()) / 1000;
  barra.querySelector('[data-restante]').textContent = mmss(Math.ceil(restante));
  const total = Math.max(1, descanso.total || 1);
  barra.querySelector('[data-progreso-desc]').style.width = `${Math.max(0, Math.min(100, (restante / total) * 100))}%`;
  if (restante <= 0) {
    avisoFin();
    pararDescanso();
  }
}

export function iniciarDescanso(seg) {
  crearBarra();
  descanso.fin = Date.now() + seg * 1000;
  descanso.total = seg;
  barra.hidden = false;
  clearInterval(descanso.intervalo);
  descanso.intervalo = setInterval(pintarDescanso, 250);
  pintarDescanso();
}

export function pararDescanso() {
  clearInterval(descanso.intervalo);
  descanso.intervalo = null;
  if (barra) barra.hidden = true;
}
