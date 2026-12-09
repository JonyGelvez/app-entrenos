// Historial, récords, gráficas y sugerencias de progresión.
import { I } from './iconos.js';
//
// Reglas de progresión (ver plan v1):
// - Doble progresión: cada ejercicio tiene un rango de reps (por defecto 8-12).
//   Se suben reps dentro del rango; al llegar al tope en todas las series se sube la dificultad.
// - Cuándo subir: ACSM (2009) recomienda subir la carga 2-10 % cuando se pueden hacer
//   1-2 reps por encima del objetivo. Aquí: tope del rango en todas las series durante
//   2 sesiones seguidas ("2 por 2").
// - Con carga fija (botella o peso corporal): +1 serie, tempo más lento o variante más difícil.
// - Por tiempo: todas las series en el objetivo 2 sesiones seguidas -> subir ~10 % (mín. 5 s).
import { todos, obtener } from './db.js';
import { aUnidad, fmtPeso, uPeso } from './unidades.js';
import { esc } from './util.js';
import { fechaLarga, mmss } from './sesion.js';

const REPS_MIN_DEF = 8;
const REPS_MAX_DEF = 12;

const fechaCorta = (iso) => new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short' });

// ---------- Datos ----------

export async function cargarDatos() {
  const ejercicios = await todos('ejercicios');
  const sesiones = (await todos('sesiones')).filter((s) => s.fin).sort((a, b) => a.inicio.localeCompare(b.inicio));
  const idsSes = new Set(sesiones.map((s) => s.id));
  const series = (await todos('series')).filter((s) => idsSes.has(s.sesionId) && (s.hecho || s.reps || s.segundos));
  const guiadas = await todos('guiadas');

  const porEj = new Map(ejercicios.map((e) => [e.id, { ej: e, hist: [] }]));
  for (const ses of sesiones) {
    const suyas = series.filter((x) => x.sesionId === ses.id);
    const ids = [...new Set(suyas.map((x) => x.ejercicioId))];
    for (const id of ids) {
      if (!porEj.has(id)) continue;
      const ss = suyas.filter((x) => x.ejercicioId === id).sort((a, b) => a.n - b.n);
      porEj.get(id).hist.push({
        sesionId: ses.id,
        fecha: ses.inicio,
        series: ss,
        maxReps: Math.max(0, ...ss.map((x) => x.reps || 0)),
        minReps: Math.min(...ss.map((x) => x.reps || 0)),
        totalReps: ss.reduce((a, x) => a + (x.reps || 0), 0),
        maxSeg: Math.max(0, ...ss.map((x) => x.segundos || 0)),
        minSeg: Math.min(...ss.map((x) => x.segundos || 0)),
        totalSeg: ss.reduce((a, x) => a + (x.segundos || 0), 0),
        maxKg: Math.max(0, ...ss.map((x) => x.pesoKg || 0)),
        volumen: ss.reduce((a, x) => a + (x.reps || 0) * (x.pesoKg || 0), 0),
      });
    }
  }
  return { ejercicios, sesiones, series, guiadas, porEj };
}

export function records(ej, hist) {
  const r = {
    maxReps: Math.max(0, ...hist.map((h) => h.maxReps)),
    maxSeg: Math.max(0, ...hist.map((h) => h.maxSeg)),
    maxKg: Math.max(0, ...hist.map((h) => h.maxKg)),
    maxVolumen: Math.max(0, ...hist.map((h) => h.volumen)),
    maxTotalReps: Math.max(0, ...hist.map((h) => h.totalReps)),
  };
  // ¿El último entreno batió algún récord?
  const nuevos = [];
  if (hist.length >= 2) {
    const ult = hist[hist.length - 1];
    const antes = hist.slice(0, -1);
    const best = (k) => Math.max(0, ...antes.map((h) => h[k]));
    if (ej.tipo === 'tiempo') { if (ult.maxSeg > best('maxSeg')) nuevos.push('segundos'); }
    else {
      if (ult.maxReps > best('maxReps')) nuevos.push('reps');
      if (ult.totalReps > best('totalReps')) nuevos.push('reps totales');
    }
    if (ult.maxKg > best('maxKg')) nuevos.push('peso');
    if (ult.volumen > 0 && ult.volumen > best('volumen')) nuevos.push('volumen');
  }
  r.nuevos = nuevos;
  return r;
}

// Devuelve { nivel: 'subir'|'casi'|'seguir'|'mantener'|'nuevo', titulo, texto }
export function sugerencia(ej, hist) {
  if (!hist.length) return { nivel: 'nuevo', titulo: 'Sin datos', texto: 'Registra tu primer entreno con este ejercicio.' };
  const ult = hist[hist.length - 1];
  const pen = hist[hist.length - 2];

  if (ej.tipo === 'tiempo') {
    const obj = ej.objetivoSeg || null;
    if (!obj) {
      const meta = Math.max(ult.maxSeg + 5, Math.round(ult.maxSeg * 1.1));
      return { nivel: 'seguir', titulo: `Apunta a ${meta} s`, texto: `Tu mejor serie fue ${ult.maxSeg} s. Ponle un objetivo en el ejercicio para afinar las sugerencias.` };
    }
    const enObj = (h) => h.series.length && h.minSeg >= obj;
    if (enObj(ult) && pen && enObj(pen)) {
      const nuevo = Math.max(obj + 5, Math.round(obj * 1.1), ult.minSeg);
      return { nivel: 'subir', titulo: `Sube a ${nuevo} s`, texto: `Aguantaste ${obj} s en todas las series dos sesiones seguidas. Sube el objetivo un 10 % (mín. 5 s) o pasa a una variante más difícil.` };
    }
    if (enObj(ult)) return { nivel: 'casi', titulo: 'Repite y subimos', texto: `Llegaste a ${obj} s en todas las series. Si lo repites la próxima vez, toca subir.` };
    return { nivel: 'seguir', titulo: `Objetivo ${obj} s`, texto: `Tu serie más corta fue ${ult.minSeg} s. Sigue sumando segundos hasta llegar a ${obj} s en todas.` };
  }

  const rMin = ej.repsMin || REPS_MIN_DEF;
  const rMax = ej.repsMax || REPS_MAX_DEF;
  const alTope = (h) => h.series.length && h.minReps >= rMax;
  const mismoPeso = !pen || ult.maxKg === pen.maxKg;

  if (alTope(ult) && pen && alTope(pen) && mismoPeso) {
    const opciones = [];
    if (ej.usaPeso && ult.maxKg) {
      // ~5 % del peso actual, redondeado a pasos de 1 lb o 0,5 kg
      const paso = uPeso() === 'lb' ? 1 : 0.5;
      const sube = Math.max(paso, Math.round((aUnidad(ult.maxKg) * 0.05) / paso) * paso);
      opciones.push(`subir peso un 2-10 % (≈ +${sube} ${uPeso()}) y volver a ${rMin} reps`);
    }
    if (ult.series.length < 5) opciones.push(`añadir 1 serie (${ult.series.length + 1} en total)`);
    opciones.push('bajar en 3 segundos (tempo lento)');
    opciones.push(`pasar a una variante más difícil y volver a ${rMin} reps`);
    return {
      nivel: 'subir',
      titulo: '¡Toca subir!',
      texto: `Hiciste ${rMax}+ reps en todas las series dos sesiones seguidas (regla 2 por 2). Elige una: ${opciones.join('; ')}.`,
    };
  }
  if (alTope(ult)) return { nivel: 'casi', titulo: 'Repite y subimos', texto: `Llegaste a ${rMax} reps en todas las series. Si lo repites la próxima sesión, toca subir la dificultad.` };
  if (pen && ult.totalReps < pen.totalReps * 0.9 && mismoPeso) {
    return { nivel: 'mantener', titulo: 'Mantén', texto: `Hiciste ${ult.totalReps} reps totales frente a ${pen.totalReps} la vez anterior. Mantén el objetivo y cuida descanso, sueño y comida.` };
  }
  const meta = Math.min(rMax, Math.max(rMin, ult.minReps + 1));
  return { nivel: 'seguir', titulo: `Apunta a ${meta} reps`, texto: `Rango ${rMin}-${rMax}. Intenta sumar 1 rep en tus series más flojas hasta llegar a ${rMax} en todas.` };
}

// ---------- Gráfico SVG ----------

export function grafico(puntos, { unidad = '', etiqueta = '' } = {}) {
  if (puntos.length < 2) return '<p class="muted">Necesitas al menos 2 entrenos para ver la gráfica.</p>';
  const W = 340, H = 170, L = 34, R = 10, T = 14, B = 26;
  const ys = puntos.map((p) => p.y);
  let min = Math.min(...ys), max = Math.max(...ys);
  if (min === max) { min = Math.max(0, min - 1); max = max + 1; }
  const pad = (max - min) * 0.1;
  min = Math.max(0, min - pad); max = max + pad;
  const x = (i) => L + (i / (puntos.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const linea = puntos.map((p, i) => `${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ');
  const area = `${L},${H - B} ${linea} ${x(puntos.length - 1).toFixed(1)},${H - B}`;
  const redondo = (v) => (Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
  const gy = [min, (min + max) / 2, max];
  return `
    <svg class="grafico" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(etiqueta)}">
      ${gy.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="g-linea"/><text x="${L - 6}" y="${y(v) + 4}" class="g-txt" text-anchor="end">${redondo(v)}</text>`).join('')}
      <polygon points="${area}" class="g-area"/>
      <polyline points="${linea}" class="g-serie"/>
      ${puntos.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.y)}" r="${p.record ? 5 : 3.5}" class="${p.record ? 'g-rec' : 'g-punto'}"><title>${esc(fechaCorta(p.x))}: ${p.y}${unidad}</title></circle>`).join('')}
      <text x="${L}" y="${H - 6}" class="g-txt">${esc(fechaCorta(puntos[0].x))}</text>
      <text x="${W - R}" y="${H - 6}" class="g-txt" text-anchor="end">${esc(fechaCorta(puntos[puntos.length - 1].x))}</text>
    </svg>`;
}

function conRecords(valores) {
  let best = -Infinity;
  return valores.map((p) => {
    const record = p.y > best;
    if (record) best = p.y;
    return { ...p, record };
  });
}

const ETIQUETA = { subir: `${I('arriba')} Subir`, casi: `${I('llama')} Casi`, seguir: `${I('derecha')} Seguir`, mantener: `${I('igual')} Mantener`, nuevo: '·' };

// ---------- Vistas ----------

export async function vistaProgreso() {
  const { sesiones, porEj, guiadas } = await cargarDatos();
  const ahora = Date.now();
  const dias = (n) => sesiones.filter((s) => ahora - new Date(s.inicio) < n * 864e5).length;

  const conHist = [...porEj.values()].filter((x) => x.hist.length);
  const orden = { subir: 0, casi: 1, mantener: 2, seguir: 3, nuevo: 4 };
  const items = conHist.map((x) => ({ ...x, sug: sugerencia(x.ej, x.hist), rec: records(x.ej, x.hist) }))
    .sort((a, b) => orden[a.sug.nivel] - orden[b.sug.nivel] || a.ej.nombre.localeCompare(b.ej.nombre, 'es'));

  const vacio = guiadas.filter((g) => g.tipo === 'vacio');
  const kegel = guiadas.filter((g) => g.tipo === 'kegel');
  const vacioRec = Math.max(0, ...vacio.flatMap((g) => g.reps));
  const kegelSemana = kegel.filter((g) => ahora - new Date(g.inicio) < 7 * 864e5).length;

  const historial = [...sesiones].reverse().slice(0, 30);
  const nombres = new Map([...porEj.values()].map((x) => [x.ej.id, x.ej.nombre]));

  return `
    <div class="stats">
      <div class="card stat"><span class="num">${dias(7)}</span><span class="muted">entrenos 7 días</span></div>
      <div class="card stat"><span class="num">${dias(30)}</span><span class="muted">entrenos 30 días</span></div>
      <div class="card stat"><span class="num">${sesiones.length}</span><span class="muted">en total</span></div>
    </div>

    <button class="btn btn-bloque" data-accion="copiar-resumen">${I('copiar')} Copiar resumen para el chat</button>
    <p class="muted centrado" data-copiado hidden>Copiado. Pégalo en el chat para que revisemos tu progreso.</p>

    <h3 class="seccion">Por ejercicio</h3>
    ${items.map((x) => `
      <a class="card item" href="#progreso/ej/${x.ej.id}">
        <div class="fila">
          <h2>${esc(x.ej.nombre)}</h2>
          <span class="pill nivel-${x.sug.nivel}">${ETIQUETA[x.sug.nivel]}</span>
        </div>
        <p><b>${esc(x.sug.titulo)}</b> · récord ${x.ej.tipo === 'tiempo' ? `${x.rec.maxSeg} s` : `${x.rec.maxReps} reps`}${x.rec.maxKg ? ` · ${fmtPeso(x.rec.maxKg)}` : ''}${x.rec.nuevos.length ? ` · ${I('trofeo')} récord` : ''}</p>
      </a>`).join('') || '<p class="muted">Cuando termines entrenos verás aquí tu progreso por ejercicio.</p>'}

    <h3 class="seccion">Vacío y Kegel</h3>
    <div class="atajos">
      <a class="card item atajo" href="#vacio"><span class="ico">${I('aire')}</span><span>Vacío</span><span class="muted">${vacio.length} ${vacio.length === 1 ? 'sesión' : 'sesiones'}${vacioRec ? ` · récord ${vacioRec} s` : ''}</span></a>
      <a class="card item atajo" href="#kegel"><span class="ico">${I('pulso')}</span><span>Kegel</span><span class="muted">${kegelSemana} esta semana</span></a>
    </div>

    <h3 class="seccion">Historial</h3>
    ${historial.map((s) => `
      <a class="card item compacta" href="#sesion/${s.id}">
        <div class="fila"><span>${esc(fechaLarga(s.inicio))}</span><span class="pill">${mmss((new Date(s.fin) - new Date(s.inicio)) / 1000)}</span></div>
        <div class="fila"><p>${esc(s.ejercicios.map((e) => nombres.get(e) || '?').join(', ') || 'Sin ejercicios')}</p>
          <button class="mini" data-copiar-entreno="${s.id}" aria-label="Copiar este entreno">${I('copiar')}</button></div>
      </a>`).join('') || '<p class="muted">Sin entrenos todavía.</p>'}`;
}

export async function vistaEjercicio(id) {
  const { porEj } = await cargarDatos();
  const x = porEj.get(id) || { ej: await obtener('ejercicios', id), hist: [] };
  if (!x.ej) return '<section class="card"><p>Ejercicio no encontrado.</p></section>';
  const { ej, hist } = x;
  const sug = sugerencia(ej, hist);
  const rec = records(ej, hist);
  const tiempo = ej.tipo === 'tiempo';

  const principal = conRecords(hist.map((h) => ({ x: h.fecha, y: tiempo ? h.maxSeg : h.maxReps })));
  const total = conRecords(hist.map((h) => ({ x: h.fecha, y: tiempo ? h.totalSeg : h.totalReps })));
  const volumen = conRecords(hist.filter((h) => h.volumen).map((h) => ({ x: h.fecha, y: Math.round(aUnidad(h.volumen)) })));
  const peso = conRecords(hist.filter((h) => h.maxKg).map((h) => ({ x: h.fecha, y: aUnidad(h.maxKg) })));

  return `
    <div class="card sugerencia nivel-${sug.nivel}">
      <span class="pill nivel-${sug.nivel}">${ETIQUETA[sug.nivel]}</span>
      <h2>${esc(sug.titulo)}</h2>
      <p>${esc(sug.texto)}</p>
    </div>

    <div class="stats">
      ${tiempo
        ? `<div class="card stat"><span class="num">${rec.maxSeg}</span><span class="muted">mejor serie (s)</span></div>`
        : `<div class="card stat"><span class="num">${rec.maxReps}</span><span class="muted">máx. reps</span></div>
           <div class="card stat"><span class="num">${rec.maxTotalReps}</span><span class="muted">reps en un día</span></div>`}
      ${rec.maxKg ? `<div class="card stat"><span class="num">${aUnidad(rec.maxKg)}</span><span class="muted">máx. ${uPeso()}</span></div>` : ''}
      ${rec.maxVolumen ? `<div class="card stat"><span class="num">${Math.round(aUnidad(rec.maxVolumen))}</span><span class="muted">volumen (${uPeso()}×reps)</span></div>` : ''}
    </div>
    ${rec.nuevos.length ? `<p class="centrado record">${I('trofeo')} Nuevo récord en el último entreno: ${esc(rec.nuevos.join(', '))}</p>` : ''}

    <section class="card"><h2>${tiempo ? 'Mejor serie (segundos)' : 'Máximo de reps en una serie'}</h2>${grafico(principal, { unidad: tiempo ? ' s' : ' reps', etiqueta: 'Mejor serie por entreno' })}</section>
    <section class="card"><h2>${tiempo ? 'Segundos totales' : 'Reps totales'} por entreno</h2>${grafico(total, { unidad: tiempo ? ' s' : ' reps', etiqueta: 'Total por entreno' })}</section>
    ${peso.length ? `<section class="card"><h2>Peso (${uPeso()})</h2>${grafico(peso, { unidad: ` ${uPeso()}`, etiqueta: 'Peso máximo' })}</section>` : ''}
    ${volumen.length ? `<section class="card"><h2>Volumen (${uPeso()} × reps)</h2>${grafico(volumen, { etiqueta: 'Volumen' })}</section>` : ''}

    <h3 class="seccion">Entrenos</h3>
    ${[...hist].reverse().map((h) => `
      <a class="card item compacta" href="#sesion/${h.sesionId}">
        <div class="fila"><span>${esc(fechaLarga(h.fecha))}</span></div>
        <p>${h.series.map((s) => `${tiempo ? `${s.segundos ?? 0} s` : (s.reps ?? 0)}${s.pesoKg ? `×${fmtPeso(s.pesoKg, '')}` : ''}`).join(' · ')}</p>
      </a>`).join('') || '<p class="muted">Sin entrenos con este ejercicio.</p>'}
    <a class="btn btn-bloque" href="#ejercicios/editar/${ej.id}" style="margin-top:8px">Editar ejercicio y objetivos</a>`;
}

// ---------- Resumen en texto para pegar en el chat ----------

export async function resumenTexto(diasAtras = 28) {
  const { sesiones, porEj, guiadas } = await cargarDatos();
  const desde = Date.now() - diasAtras * 864e5;
  const recientes = sesiones.filter((s) => new Date(s.inicio) >= desde);
  const l = [];
  l.push(`RESUMEN DE ENTRENOS (últimos ${diasAtras} días) · generado ${new Date().toLocaleDateString('es')}`);
  l.push(`Entrenos: ${recientes.length} (${(recientes.length / (diasAtras / 7)).toFixed(1)} por semana). Total histórico: ${sesiones.length}.`);
  l.push('');
  for (const { ej, hist } of porEj.values()) {
    const rec = hist.filter((h) => new Date(h.fecha) >= desde);
    if (!rec.length) continue;
    const tiempo = ej.tipo === 'tiempo';
    const r = records(ej, hist);
    const s = sugerencia(ej, hist);
    const objetivo = tiempo ? (ej.objetivoSeg ? ` | objetivo ${ej.objetivoSeg}s` : '') : ` | objetivo ${ej.repsMin || REPS_MIN_DEF}-${ej.repsMax || REPS_MAX_DEF}`;
    l.push(`• ${ej.nombre} (${tiempo ? 'tiempo' : 'reps'}${objetivo})`);
    for (const h of rec.slice(-4)) {
      l.push(`  ${fechaCorta(h.fecha)}: ${h.series.map((x) => `${tiempo ? `${x.segundos ?? 0}s` : (x.reps ?? 0)}${x.pesoKg ? `x${fmtPeso(x.pesoKg, '')}` : ''}`).join(', ')}`);
    }
    l.push(`  Récord: ${tiempo ? `${r.maxSeg}s` : `${r.maxReps} reps`}${r.maxKg ? `, ${fmtPeso(r.maxKg)}` : ''}. App sugiere: ${s.titulo}.`);
  }
  const vac = guiadas.filter((g) => g.tipo === 'vacio' && new Date(g.inicio) >= desde).sort((a, b) => a.inicio.localeCompare(b.inicio));
  if (vac.length) {
    l.push('');
    l.push(`• Vacío abdominal: ${vac.length} ${vac.length === 1 ? 'sesión' : 'sesiones'}. Mejor rep: ${Math.max(...vac.flatMap((g) => g.reps))}s.`);
    for (const g of vac.slice(-3)) l.push(`  ${fechaCorta(g.inicio)}: ${g.reps.map((x) => `${x}s`).join(', ')}`);
  }
  const keg = guiadas.filter((g) => g.tipo === 'kegel' && new Date(g.inicio) >= desde).sort((a, b) => a.inicio.localeCompare(b.inicio));
  if (keg.length) {
    const u = keg[keg.length - 1];
    l.push('');
    l.push(`• Kegel: ${keg.length} ${keg.length === 1 ? 'sesión' : 'sesiones'} (${(keg.length / (diasAtras / 7)).toFixed(1)} por semana). Última config: largas ${u.config.largasContraer}s/${u.config.largasRelajar}s x${u.config.largasReps}, cortas ${u.config.cortasContraer}s/${u.config.cortasRelajar}s x${u.config.cortasReps}.`);
  }
  return l.join('\n');
}
