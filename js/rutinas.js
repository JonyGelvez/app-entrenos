// Rutinas (plantillas) importadas pegando texto desde el chat.
import { I } from './iconos.js';
import { todos, obtener, guardar, borrar, nuevoId, setAjuste } from './db.js';
import { esc } from './util.js';
import { listarEjercicios } from './ejercicios.js';
import { leerPesoTexto, fmtPeso } from './unidades.js';
import { iniciarSesion, sesionActivaId } from './sesion.js';

export const EJEMPLO = `RUTINA: Full body A
DESCANSO: 90s
- Sentadillas | reps | 3x10-15 | 15lb | descanso 120s
- Flexiones | reps | 3x8-12
- Remo con botella | reps | 3x10-12 | 7kg
- Plancha | tiempo | 3x30s | descanso 45s
NOTA: Bajar en 3 segundos en sentadillas`;

const normal = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

// Interpreta el texto. Devuelve { nombre, descansoSeg, notas, items: [...] , errores }
export function interpretar(texto) {
  const res = { nombre: '', descansoSeg: null, notas: [], items: [], errores: [] };
  const lineas = String(texto).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  for (const [n, l] of lineas.entries()) {
    let m;
    if ((m = l.match(/^(rutina|nombre)\s*[:\-]\s*(.+)$/i))) { res.nombre = m[2].trim(); continue; }
    if ((m = l.match(/^descanso\s*[:\-]\s*(\d+)\s*(s|seg|segundos|min|m)?\b/i))) {
      res.descansoSeg = Number(m[1]) * (/^m/i.test(m[2] || '') ? 60 : 1);
      continue;
    }
    if ((m = l.match(/^(nota|notas)\s*[:\-]\s*(.+)$/i))) { res.notas.push(m[2].trim()); continue; }

    if (/^[-*•\d]/.test(l) && l.includes('|')) {
      const partes = l.replace(/^([-*•]|\d+[.)])\s*/, '').split('|').map((p) => p.trim());
      const nombre = partes[0];
      let tipo = null, series = 3, repsMin = null, repsMax = null, segundos = null, segMin = null, pesoKg = null, descansoSeg = null;
      for (const p of partes.slice(1)) {
        const q = normal(p);
        // descanso 90s, desc 2min, 60s de descanso
        if ((m = q.match(/^(?:descanso|desc)\s*[:=]?\s*(\d+)\s*(s|seg|segundos|min|m)?$/)) || (m = q.match(/^(\d+)\s*(s|seg|segundos|min|m)?\s*(?:de\s*)?descanso$/))) {
          descansoSeg = Number(m[1]) * (/^m/.test(m[2] || '') ? 60 : 1);
          continue;
        }
        if (q === 'reps' || q === 'repeticiones') { tipo = 'reps'; continue; }
        if (q === 'tiempo' || q === 'segundos') { tipo = 'tiempo'; continue; }
        // Peso: 15kg, 33lb, 33 lbs, 10,5 kilos, 25 libras (se guarda siempre en kg)
        const kg = leerPesoTexto(q);
        if (kg != null) { pesoKg = kg; continue; }
        // Rango de tiempo: 4x15-20s (objetivo = el máximo, se empieza por el mínimo)
        if ((m = q.match(/^(\d+)\s*x\s*(\d+)\s*(?:-|a)\s*(\d+)\s*(s|seg|segundos|min)$/))) {
          const f = m[4] === 'min' ? 60 : 1;
          series = Number(m[1]); segMin = Number(m[2]) * f; segundos = Number(m[3]) * f; tipo = tipo || 'tiempo'; continue;
        }
        // 3x30s, 3 x 45 seg, 3x1min
        if ((m = q.match(/^(\d+)\s*x\s*(\d+)\s*(s|seg|segundos|min)$/))) {
          series = Number(m[1]); segundos = Number(m[2]) * (m[3] === 'min' ? 60 : 1); tipo = tipo || 'tiempo'; continue;
        }
        // 3x10, 3x8-12
        if ((m = q.match(/^(\d+)\s*x\s*(\d+)\s*(?:-|a)\s*(\d+)$/))) { series = Number(m[1]); repsMin = Number(m[2]); repsMax = Number(m[3]); continue; }
        if ((m = q.match(/^(\d+)\s*x\s*(\d+)$/))) { series = Number(m[1]); repsMin = repsMax = Number(m[2]); continue; }
        // Nada coincidió: avisar en vez de ignorarlo en silencio
        if (q) res.errores.push(`Línea ${n + 1} (${nombre}): no entendí "${p}", se ignora.`);
      }
      if (!nombre) { res.errores.push(`Línea ${n + 1}: falta el nombre del ejercicio.`); continue; }
      tipo = tipo || (segundos ? 'tiempo' : 'reps');
      res.items.push({ nombre, tipo, series: Math.min(series, 10), repsMin, repsMax, segundos, segMin, pesoKg, descansoSeg });
      continue;
    }
    if (!res.nombre && !l.includes('|')) { res.nombre = l.replace(/^#+\s*/, ''); continue; }
    res.errores.push(`Línea ${n + 1} no reconocida: "${l}"`);
  }
  if (!res.items.length) res.errores.unshift('No encontré ejercicios. Cada uno va en una línea que empieza con "-" y usa "|" para separar.');
  if (!res.nombre) res.nombre = `Rutina ${new Date().toLocaleDateString('es')}`;
  return res;
}

// Guarda la rutina creando los ejercicios que no existan
export async function importar(texto) {
  const r = interpretar(texto);
  if (!r.items.length) throw new Error(r.errores.join('\n'));
  const existentes = await listarEjercicios();
  const porNombre = new Map(existentes.map((e) => [normal(e.nombre), e]));
  const ahora = new Date().toISOString();
  const items = [];
  for (const it of r.items) {
    let ej = porNombre.get(normal(it.nombre));
    if (!ej) {
      ej = { id: nuevoId(), nombre: it.nombre, tipo: it.tipo, usaPeso: !!it.pesoKg, notas: '', creado: ahora, editado: ahora };
      porNombre.set(normal(it.nombre), ej);
    }
    // El rango objetivo de la rutina se guarda en el ejercicio para las sugerencias
    if (it.repsMax) { ej.repsMin = it.repsMin; ej.repsMax = it.repsMax; }
    if (it.segundos) ej.objetivoSeg = it.segundos;
    if (it.pesoKg) ej.usaPeso = true;
    if (it.descansoSeg) ej.descansoSeg = it.descansoSeg;
    await guardar('ejercicios', ej);
    items.push({ ejercicioId: ej.id, series: it.series, repsMin: it.repsMin, repsMax: it.repsMax, segundos: it.segundos, segMin: it.segMin, pesoKg: it.pesoKg, descansoSeg: it.descansoSeg });
  }
  const rutina = { id: nuevoId(), nombre: r.nombre, descansoSeg: r.descansoSeg, notas: r.notas.join('\n'), items, texto, creado: ahora };
  await guardar('rutinas', rutina);
  return { rutina, avisos: r.errores };
}

export async function listarRutinas() {
  return (await todos('rutinas')).sort((a, b) => b.creado.localeCompare(a.creado));
}

export async function empezarRutina(id) {
  if (await sesionActivaId()) throw new Error('Ya tienes un entreno en curso. Termínalo o descártalo primero.');
  const r = await obtener('rutinas', id);
  const sesionId = await iniciarSesion();
  const ses = await obtener('sesiones', sesionId);
  ses.rutinaId = r.id;
  ses.notas = r.notas || '';
  if (r.descansoSeg) ses.descansoSeg = r.descansoSeg;
  ses.ejercicios = [];
  let n = 1;
  for (const it of r.items) {
    if (!ses.ejercicios.includes(it.ejercicioId)) ses.ejercicios.push(it.ejercicioId);
    for (let k = 0; k < it.series; k++) {
      await guardar('series', {
        id: nuevoId(), sesionId, ejercicioId: it.ejercicioId, n: n++,
        reps: null, segundos: null, pesoKg: it.pesoKg ?? null,
        objetivo: it.repsMin ? `${it.repsMin}${it.repsMax !== it.repsMin ? `-${it.repsMax}` : ''}` : (it.segundos ? `${it.segMin ? `${it.segMin}-` : ''}${it.segundos}s` : null),
        hecho: false, creado: new Date().toISOString(),
      });
    }
  }
  await guardar('sesiones', ses);
  await setAjuste('sesionActiva', sesionId);
  return sesionId;
}

export async function vistaImportar() {
  return `
    <form class="form" data-form="rutina">
      <p class="muted">Pega aquí la rutina que te paso en el chat. Los ejercicios que no tengas se crean solos.</p>
      <label>Texto de la rutina
        <textarea name="texto" rows="10" placeholder="${esc(EJEMPLO)}"></textarea>
      </label>
      <button type="button" class="btn" data-accion="pegar">${I('portapapeles')} Pegar del portapapeles</button>
      <div data-vista-previa></div>
      <p class="error" data-error hidden></p>
      <button class="btn btn-primario btn-bloque" type="submit">Importar rutina</button>
      <details class="card">
        <summary>Formato (para pedírmelo en el chat)</summary>
        <pre class="formato">${esc(EJEMPLO)}</pre>
        <p class="muted">Cada ejercicio: nombre | reps o tiempo | series x reps (o rango 8-12, o segundos 30s) | peso opcional en lb o kg (33lb, 15kg) | descanso opcional (p. ej. "descanso 90s"). DESCANSO arriba es el general; el de cada ejercicio manda sobre él.</p>
      </details>
    </form>`;
}

export function montarImportar(vista) {
  const form = vista.querySelector('[data-form=rutina]');
  const ta = form.querySelector('textarea');
  const previa = form.querySelector('[data-vista-previa]');
  const err = form.querySelector('[data-error]');

  const mostrarPrevia = () => {
    if (!ta.value.trim()) { previa.innerHTML = ''; return; }
    const r = interpretar(ta.value);
    previa.innerHTML = `
      <div class="card">
        <h2>${esc(r.nombre)}</h2>
        ${r.descansoSeg ? `<p>Descanso: ${r.descansoSeg} s</p>` : ''}
        ${r.items.map((i) => `<p>• ${esc(i.nombre)}: ${i.series} × ${i.tipo === 'tiempo' ? `${i.segMin ? `${i.segMin}-` : ''}${i.segundos ?? '?'} s` : `${i.repsMin ?? '?'}${i.repsMax && i.repsMax !== i.repsMin ? `-${i.repsMax}` : ''} reps`}${i.pesoKg ? ` · ${fmtPeso(i.pesoKg)}` : ''}${i.descansoSeg ? ` · descanso ${i.descansoSeg} s` : ''}</p>`).join('')}
        ${r.errores.length ? `<p class="error">Revisa: <br>${r.errores.map(esc).join('<br>')}</p>` : ''}
      </div>`;
  };
  ta.addEventListener('input', mostrarPrevia);

  form.querySelector('[data-accion=pegar]').addEventListener('click', async () => {
    try { ta.value = await navigator.clipboard.readText(); mostrarPrevia(); } catch { ta.focus(); }
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await importar(ta.value);
      location.hash = 'entrenar';
    } catch (e) {
      err.textContent = e.message;
      err.hidden = false;
    }
  });
  return () => {};
}

export async function borrarRutina(id) {
  await borrar('rutinas', id);
}
