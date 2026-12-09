import { todos, obtener, guardar, nuevoId, porIndice } from './db.js';
import { I } from './iconos.js';
import { esc } from './util.js';
import { uPeso } from './unidades.js';

export const TIPOS = {
  reps: 'Series y repeticiones',
  tiempo: 'Por tiempo (segundos)',
};

const BASICOS = [
  { nombre: 'Flexiones', tipo: 'reps', usaPeso: false },
  { nombre: 'Sentadillas', tipo: 'reps', usaPeso: true },
  { nombre: 'Remo con botella', tipo: 'reps', usaPeso: true },
  { nombre: 'Press de hombro con botella', tipo: 'reps', usaPeso: true },
  { nombre: 'Zancadas', tipo: 'reps', usaPeso: true },
  { nombre: 'Plancha', tipo: 'tiempo', usaPeso: false },
];

export async function listarEjercicios() {
  const lista = (await todos('ejercicios')).filter((e) => !e.archivado);
  return lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

export async function vistaLista() {
  const lista = await listarEjercicios();
  const items = lista.map((e) => `
    <a class="card item" href="#ejercicios/editar/${e.id}">
      <div class="fila">
        <h2>${esc(e.nombre)}</h2>
        <span class="pill">${e.tipo === 'tiempo' ? `${I('reloj')} tiempo` : `${I('repetir')} reps`}${e.usaPeso ? ` · ${uPeso()}` : ''}</span>
      </div>
      ${e.notas ? `<p>${esc(e.notas)}</p>` : ''}
    </a>`).join('');

  return `
    <a class="btn btn-primario btn-bloque" href="#ejercicios/nuevo">+ Nuevo ejercicio</a>
    <div style="height:12px"></div>
    ${items || `
      <section class="card">
        <h2>Aún no tienes ejercicios</h2>
        <p>Crea los tuyos o empieza con unos básicos para casa que luego puedes editar.</p>
        <button class="btn btn-bloque" data-accion="basicos" style="margin-top:12px">Agregar básicos</button>
      </section>`}`;
}

export async function vistaFormulario(id) {
  const e = id ? await obtener('ejercicios', id) : null;
  if (id && (!e || e.archivado)) return '<section class="card"><h2>No encontrado</h2><p>Ese ejercicio ya no existe.</p></section>';
  const v = e || { nombre: '', tipo: 'reps', usaPeso: false, notas: '' };
  const usado = e ? (await porIndice('series', 'ejercicioId', e.id)).length : 0;

  return `
    <form class="form" data-form="ejercicio" data-id="${e ? e.id : ''}">
      <label>Nombre
        <input name="nombre" required maxlength="60" value="${esc(v.nombre)}" placeholder="Ej.: Flexiones diamante" autocomplete="off">
      </label>

      <fieldset>
        <legend>¿Cómo lo mides?</legend>
        ${Object.entries(TIPOS).map(([k, t]) => `
          <label class="opcion"><input type="radio" name="tipo" value="${k}" ${v.tipo === k ? 'checked' : ''}> ${t}</label>`).join('')}
      </fieldset>

      <div class="dos">
        <label>Objetivo reps (mín.)
          <input type="number" inputmode="numeric" name="repsMin" min="1" max="200" value="${v.repsMin ?? ''}" placeholder="8">
        </label>
        <label>Objetivo reps (máx.)
          <input type="number" inputmode="numeric" name="repsMax" min="1" max="200" value="${v.repsMax ?? ''}" placeholder="12">
        </label>
      </div>
      <label>Objetivo en segundos (si es por tiempo)
        <input type="number" inputmode="numeric" name="objetivoSeg" min="1" max="3600" value="${v.objetivoSeg ?? ''}" placeholder="30">
      </label>
      <label>Descanso después de cada serie (segundos, opcional)
        <input type="number" inputmode="numeric" name="descansoSeg" min="5" max="600" value="${v.descansoSeg ?? ''}" placeholder="Igual que el entreno">
      </label>
      <p class="muted" style="margin:-8px 0 0">Los objetivos sirven para las sugerencias de progresión. Si no los pones, uso 8-12 reps.</p>

      <label class="opcion">
        <input type="checkbox" name="usaPeso" ${v.usaPeso ? 'checked' : ''}> Registrar peso (${uPeso()})
      </label>

      <label>Notas (opcional)
        <textarea name="notas" rows="3" maxlength="300" placeholder="Técnica, variante, cómo sujetar la botella...">${esc(v.notas || '')}</textarea>
      </label>

      <p class="error" data-error hidden></p>
      <button class="btn btn-primario btn-bloque" type="submit">${e ? 'Guardar cambios' : 'Crear ejercicio'}</button>
      ${e ? `<button class="btn btn-peligro btn-bloque" type="button" data-accion="borrar" style="margin-top:8px">Borrar ejercicio</button>
             ${usado ? `<p class="muted" style="margin-top:8px">Tiene ${usado} series registradas. Si lo borras, desaparece de la lista pero tu historial lo conserva.</p>` : ''}` : ''}
    </form>`;
}

const entero = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};

export async function guardarDesdeFormulario(form) {
  const datos = new FormData(form);
  const nombre = String(datos.get('nombre') || '').trim();
  if (!nombre) throw new Error('Escribe un nombre.');

  const id = form.dataset.id || null;
  const existentes = await listarEjercicios();
  const repetido = existentes.find((x) => x.id !== id && x.nombre.toLowerCase() === nombre.toLowerCase());
  if (repetido) throw new Error('Ya tienes un ejercicio con ese nombre.');
  const rMin = entero(datos.get('repsMin')), rMax = entero(datos.get('repsMax'));
  if (rMin && rMax && rMin > rMax) throw new Error('El mínimo de reps no puede ser mayor que el máximo.');

  const previo = id ? await obtener('ejercicios', id) : null;
  const idFinal = id || nuevoId();
  await guardar('ejercicios', {
    ...(previo || {}),
    id: idFinal,
    nombre,
    tipo: datos.get('tipo') === 'tiempo' ? 'tiempo' : 'reps',
    usaPeso: datos.get('usaPeso') === 'on',
    notas: String(datos.get('notas') || '').trim(),
    repsMin: entero(datos.get('repsMin')),
    repsMax: entero(datos.get('repsMax')) ?? entero(datos.get('repsMin')),
    objetivoSeg: entero(datos.get('objetivoSeg')),
    descansoSeg: entero(datos.get('descansoSeg')),
    creado: previo?.creado || new Date().toISOString(),
    editado: new Date().toISOString(),
  });
  return idFinal;
}

// No se elimina de verdad: se archiva para que el historial conserve su nombre.
export async function borrarEjercicio(id) {
  const e = await obtener('ejercicios', id);
  if (e) await guardar('ejercicios', { ...e, archivado: true, editado: new Date().toISOString() });
}

export async function agregarBasicos() {
  const existentes = new Set((await listarEjercicios()).map((e) => e.nombre.toLowerCase()));
  const ahora = new Date().toISOString();
  for (const b of BASICOS) {
    if (!existentes.has(b.nombre.toLowerCase())) {
      await guardar('ejercicios', { ...b, id: nuevoId(), notas: '', creado: ahora, editado: ahora });
    }
  }
}
