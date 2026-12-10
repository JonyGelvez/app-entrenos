// Vacío abdominal y Kegel: sesiones guiadas con temporizador y sonido.
import { I } from './iconos.js';
import { guardar, todos, nuevoId, getAjuste, setAjuste } from './db.js';
import { esc, pantallaEncendida } from './util.js';
import { pitido, vibrar, desbloquearAudio } from './sonido.js';
import { mmss, fechaLarga } from './sesion.js';
import { programar as programarRecordatorios } from './recordatorios.js';

export const CONFIG_VACIO = { reps: 5, objetivoSeg: 20, descansoSeg: 30 };
// Rutina express (para los días sin tiempo): tu Kegel de siempre y luego 3 vacíos.
const VACIOS_EXPRESS = 3;
const pasoExpress = (n, texto) => `<p class="pill paso-express">Rutina express · paso ${n} de 2: ${texto}</p>`;

// Valores iniciales basados en guías del NHS/NICE (ver plan). Todo es ajustable.
export const CONFIG_KEGEL = {
  modo: 'ambas',               // 'largas' | 'cortas' | 'ambas'
  largasContraer: 5, largasRelajar: 5, largasReps: 10,
  cortasContraer: 1, cortasRelajar: 2, cortasReps: 10,
  pausaEntreBloques: 10,
};

const SON = {
  contraer: () => { pitido({ frecuencia: 990, duracion: 0.18 }); vibrar(120); },
  relajar: () => { pitido({ frecuencia: 440, duracion: 0.25 }); vibrar([40, 60, 40]); },
  tic: () => pitido({ frecuencia: 700, duracion: 0.05, volumen: 0.12 }),
  meta: () => { pitido({ frecuencia: 1320, duracion: 0.12 }); pitido({ frecuencia: 1760, duracion: 0.2, retraso: 0.15 }); vibrar(200); },
  fin: () => { [0, 0.2, 0.4].forEach((r, i) => pitido({ frecuencia: 660 + i * 220, duracion: 0.2, retraso: r })); vibrar([200, 100, 200, 100, 400]); },
};

async function config(clave, base) {
  return { ...base, ...((await getAjuste(clave)) || {}) };
}

export async function historial(tipo) {
  return (await todos('guiadas')).filter((g) => g.tipo === tipo).sort((a, b) => b.inicio.localeCompare(a.inicio));
}

function campoNum(nombre, etiqueta, valor, sufijo, min = 1, max = 600) {
  return `
    <label class="ajuste">
      <span>${etiqueta}</span>
      <span class="ajuste-ctrl">
        <button type="button" class="mini" data-paso="-1" data-para="${nombre}" aria-label="Menos">${I('menos')}</button>
        <input type="number" inputmode="numeric" name="${nombre}" value="${valor}" min="${min}" max="${max}">
        <button type="button" class="mini" data-paso="1" data-para="${nombre}" aria-label="Más">${I('mas')}</button>
        <span class="muted suf">${sufijo}</span>
      </span>
    </label>`;
}

function leerConfig(form, base) {
  const c = { ...base };
  form.querySelectorAll('input[type=number]').forEach((i) => {
    const v = Math.round(Number(i.value));
    if (Number.isFinite(v) && v > 0) c[i.name] = Math.min(v, Number(i.max) || 600);
  });
  const modo = form.querySelector('input[name=modo]:checked');
  if (modo) c.modo = modo.value;
  return c;
}

function enlazarPasos(raiz) {
  raiz.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-paso]');
    if (!b) return;
    const inp = raiz.querySelector(`input[name="${b.dataset.para}"]`);
    inp.value = Math.max(Number(inp.min) || 1, Math.min(Number(inp.max) || 600, Number(inp.value || 0) + Number(b.dataset.paso)));
  });
}


function minigrafico(valores, etiqueta) {
  if (valores.length < 2) return '';
  const w = 300, h = 70, max = Math.max(...valores, 1);
  const pts = valores.map((v, i) => `${(i / (valores.length - 1)) * (w - 8) + 4},${h - 4 - (v / max) * (h - 14)}`).join(' ');
  return `<svg class="mini-graf" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(etiqueta)}">
    <polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
  </svg>`;
}

// =================== VACÍO ABDOMINAL ===================

export async function vistaVacio(modo) {
  const express = modo === 'express';
  const c = await config('configVacio', CONFIG_VACIO);
  if (express) c.reps = VACIOS_EXPRESS;
  const hist = await historial('vacio');
  const ult = hist.slice(0, 8);
  const mejores = hist.slice(0, 20).reverse().map((g) => Math.max(0, ...g.reps));
  const record = Math.max(0, ...hist.flatMap((g) => g.reps));

  return `
    <div class="guiada" data-guiada="vacio">
      ${express ? pasoExpress(2, `${VACIOS_EXPRESS} vacíos abdominales`) : ''}
      <div class="reloj" data-reloj>
        <div class="fase" data-fase>Listo</div>
        <div class="grande" data-tiempo>0</div>
        <div class="muted" data-info>Repetición 1 de ${c.reps}</div>
      </div>
      <div class="reps-hechas" data-hechas></div>
      <button class="btn btn-primario btn-bloque btn-xl" data-accion="principal">${I('play')} Empezar</button>
      <button class="btn btn-bloque" data-accion="terminar" hidden style="margin-top:8px">Terminar y guardar</button>

      <form class="card ajustes-guiada" data-config ${express ? 'hidden' : ''}>
        <h2>Ajustes</h2>
        ${campoNum('reps', 'Repeticiones', c.reps, 'reps', 1, 30)}
        ${campoNum('objetivoSeg', 'Objetivo por rep', c.objetivoSeg, 's', 1, 180)}
        ${campoNum('descansoSeg', 'Descanso', c.descansoSeg, 's', 3, 300)}
        <p class="muted">Cada rep cuenta sola hasta que toques <b>Soltar</b>. Suena un aviso al llegar al objetivo y al terminar el descanso empieza la siguiente.</p>
      </form>

      <h3 class="seccion">Historial ${record ? `· récord ${record} s` : ''}</h3>
      ${minigrafico(mejores, 'Mejor repetición por sesión')}
      ${ult.map((g) => `
        <div class="card compacta">
          <div class="fila"><span>${esc(fechaLarga(g.inicio))}</span><span class="pill">mejor ${Math.max(0, ...g.reps)} s</span></div>
          <p>${g.reps.map((s) => `${s} s`).join(' · ')}</p>
        </div>`).join('') || '<p class="muted">Aún no hay sesiones.</p>'}
    </div>`;
}

export function montarVacio(vista, recargar, modo) {
  const express = modo === 'express';
  const raiz = vista.querySelector('[data-guiada=vacio]');
  const form = raiz.querySelector('[data-config]');
  enlazarPasos(form);
  const $ = (s) => raiz.querySelector(s);
  const btn = $('[data-accion=principal]');
  const btnFin = $('[data-accion=terminar]');

  let c = null;
  let estado = 'listo'; // listo | rep | descanso | fin
  let t0 = 0;
  let reps = [];
  let inicio = null;
  let timer = null;
  let ultimoSeg = -1;
  let metaSonada = false;
  let wake = null;

  const pintarHechas = () => {
    $('[data-hechas]').innerHTML = reps.map((s, i) => `<span class="pill">${i + 1}: ${s} s</span>`).join(' ');
  };

  const fase = (texto, clase) => {
    $('[data-fase]').textContent = texto;
    $('[data-reloj]').className = `reloj ${clase || ''}`;
  };

  const empezarRep = () => {
    estado = 'rep';
    t0 = Date.now();
    ultimoSeg = -1;
    metaSonada = false;
    SON.contraer();
    fase('Vacío: aguanta', 'activo');
    $('[data-info]').textContent = `Repetición ${reps.length + 1} de ${c.reps} · objetivo ${c.objetivoSeg} s`;
    btn.innerHTML = `${I('stop')} Soltar`;
  };

  const terminarRep = () => {
    const seg = Math.round((Date.now() - t0) / 1000);
    reps.push(seg);
    pintarHechas();
    SON.relajar();
    if (reps.length >= c.reps) return finalizar();
    estado = 'descanso';
    t0 = Date.now();
    ultimoSeg = -1;
    fase('Respira y descansa', 'descanso');
    btn.innerHTML = `${I('saltar')} Empezar ya`;
  };

  const finalizar = async () => {
    clearInterval(timer);
    estado = 'fin';
    if (reps.length) {
      await guardar('guiadas', { id: nuevoId(), tipo: 'vacio', inicio, fin: new Date().toISOString(), reps, config: c });
    }
    SON.fin();
    pantallaEncendida('vacio', false);
    if (express) {
      sessionStorage.setItem('expressHecho', '1');
      location.hash = 'entrenar';
    } else recargar();
  };

  const tic = () => {
    const seg = Math.floor((Date.now() - t0) / 1000);
    if (estado === 'rep') {
      $('[data-tiempo]').textContent = seg;
      if (seg !== ultimoSeg && seg > 0 && seg % 5 === 0 && seg < c.objetivoSeg) SON.tic();
      if (!metaSonada && seg >= c.objetivoSeg) { metaSonada = true; SON.meta(); fase('¡Objetivo! Sigue si puedes', 'meta'); }
    } else if (estado === 'descanso') {
      const resta = c.descansoSeg - seg;
      $('[data-tiempo]').textContent = Math.max(0, resta);
      $('[data-info]').textContent = `Siguiente: repetición ${reps.length + 1} de ${c.reps}`;
      if (resta !== ultimoSeg && resta > 0 && resta <= 3) SON.tic();
      if (resta <= 0) empezarRep();
      ultimoSeg = resta;
      return;
    }
    ultimoSeg = seg;
  };

  btn.addEventListener('click', async () => {
    desbloquearAudio();
    if (estado === 'listo') {
      c = leerConfig(form, CONFIG_VACIO);
      if (!express) await setAjuste('configVacio', c); // la express no cambia tus ajustes
      form.hidden = true;
      btnFin.hidden = false;
      inicio = new Date().toISOString();
      pantallaEncendida('vacio', true);
      timer = setInterval(tic, 200);
      empezarRep();
    } else if (estado === 'rep') {
      terminarRep();
    } else if (estado === 'descanso') {
      empezarRep();
    }
  });

  btnFin.addEventListener('click', () => {
    if (estado === 'rep') terminarRep();
    if (estado !== 'fin') finalizar();
  });

  return () => {
    clearInterval(timer);
    pantallaEncendida('vacio', false);
    // Si sale a mitad, se guarda lo hecho
    if (estado !== 'listo' && estado !== 'fin' && reps.length) {
      guardar('guiadas', { id: nuevoId(), tipo: 'vacio', inicio, fin: new Date().toISOString(), reps, config: c });
    }
  };
}

// =================== KEGEL ===================

function planKegel(c) {
  const fases = [];
  const bloque = (tipo, contraer, relajar, reps) => {
    for (let i = 1; i <= reps; i++) {
      fases.push({ tipo, nombre: 'Contrae', seg: contraer, rep: i, de: reps, clase: 'activo', son: 'contraer' });
      fases.push({ tipo, nombre: 'Relaja', seg: relajar, rep: i, de: reps, clase: 'descanso', son: 'relajar' });
    }
  };
  if (c.modo !== 'cortas') bloque('largas', c.largasContraer, c.largasRelajar, c.largasReps);
  if (c.modo === 'ambas') fases.push({ tipo: 'pausa', nombre: 'Pausa: siguen las cortas', seg: c.pausaEntreBloques, clase: 'descanso', son: 'relajar' });
  if (c.modo !== 'largas') bloque('cortas', c.cortasContraer, c.cortasRelajar, c.cortasReps);
  return fases;
}

export async function vistaKegel(modo) {
  const express = modo === 'express';
  const c = await config('configKegel', CONFIG_KEGEL);
  const hist = await historial('kegel');
  const hoy = new Date().toDateString();
  const deHoy = hist.filter((g) => new Date(g.inicio).toDateString() === hoy).length;
  const largas = hist.slice(0, 20).reverse().map((g) => g.config?.largasContraer && g.completadas?.largas ? g.config.largasContraer : 0).filter(Boolean);

  const modos = { ambas: 'Largas y cortas', largas: 'Solo largas', cortas: 'Solo cortas' };
  return `
    <div class="guiada" data-guiada="kegel">
      ${express ? pasoExpress(1, 'Kegel') : ''}
      <div class="reloj" data-reloj>
        <div class="fase" data-fase>Listo</div>
        <div class="grande" data-tiempo>–</div>
        <div class="muted" data-info>Hoy: ${deHoy} ${deHoy === 1 ? 'sesión' : 'sesiones'} (recomendado unas 3)</div>
        <div class="barra-prog"><div data-prog></div></div>
      </div>
      <button class="btn btn-primario btn-bloque btn-xl" data-accion="principal">${I('play')} Empezar</button>
      <button class="btn btn-bloque" data-accion="terminar" hidden style="margin-top:8px">Terminar y guardar</button>

      <form class="card ajustes-guiada" data-config ${express ? 'hidden' : ''}>
        <h2>Ajustes</h2>
        <fieldset class="modos">
          ${Object.entries(modos).map(([k, t]) => `<label class="opcion"><input type="radio" name="modo" value="${k}" ${c.modo === k ? 'checked' : ''}> ${t}</label>`).join('')}
        </fieldset>
        <h3>Largas</h3>
        ${campoNum('largasContraer', 'Contraer', c.largasContraer, 's', 1, 60)}
        ${campoNum('largasRelajar', 'Relajar', c.largasRelajar, 's', 1, 60)}
        ${campoNum('largasReps', 'Repeticiones', c.largasReps, 'reps', 1, 50)}
        <h3>Cortas</h3>
        ${campoNum('cortasContraer', 'Contraer', c.cortasContraer, 's', 1, 10)}
        ${campoNum('cortasRelajar', 'Relajar', c.cortasRelajar, 's', 1, 30)}
        ${campoNum('cortasReps', 'Repeticiones', c.cortasReps, 'reps', 1, 50)}
        ${campoNum('pausaEntreBloques', 'Pausa entre bloques', c.pausaEntreBloques, 's', 1, 120)}
        <p class="muted">Pitido agudo: contrae. Pitido grave: relaja del todo. Si sientes dolor o molestias, consulta a un profesional de salud.</p>
      </form>

      <h3 class="seccion">Historial</h3>
      ${minigrafico(largas, 'Segundos de contracción larga por sesión')}
      ${hist.slice(0, 8).map((g) => `
        <div class="card compacta">
          <div class="fila"><span>${esc(fechaLarga(g.inicio))}</span>${g.completo ? '<span class="pill">completa</span>' : '<span class="pill">parcial</span>'}</div>
          <p>${g.completadas.largas ? `${g.completadas.largas} largas de ${g.config.largasContraer} s` : ''}${g.completadas.largas && g.completadas.cortas ? ' · ' : ''}${g.completadas.cortas ? `${g.completadas.cortas} cortas` : ''}</p>
        </div>`).join('') || '<p class="muted">Aún no hay sesiones.</p>'}
    </div>`;
}

export function montarKegel(vista, recargar, modo) {
  const express = modo === 'express';
  const raiz = vista.querySelector('[data-guiada=kegel]');
  const form = raiz.querySelector('[data-config]');
  enlazarPasos(form);
  const $ = (s) => raiz.querySelector(s);
  const btn = $('[data-accion=principal]');
  const btnFin = $('[data-accion=terminar]');

  let c, fases, i = -1, finFase = 0, pausadoResta = null, timer = null, inicio = null, wake = null, ultimo = -1, guardado = false;
  const hechas = { largas: 0, cortas: 0 };
  let total = 0;

  const entrar = (idx) => {
    i = idx;
    if (i >= fases.length) return finalizar(true);
    const f = fases[i];
    finFase = Date.now() + f.seg * 1000;
    ultimo = -1;
    SON[f.son]();
    $('[data-fase]').textContent = f.nombre;
    $('[data-reloj]').className = `reloj ${f.clase}`;
    $('[data-info]').textContent = f.tipo === 'pausa' ? '' : `${f.tipo === 'largas' ? 'Largas' : 'Cortas'} · ${f.rep} de ${f.de}`;
  };

  const tic = () => {
    if (pausadoResta !== null) return;
    const resta = (finFase - Date.now()) / 1000;
    const f = fases[i];
    $('[data-tiempo]').textContent = Math.max(0, Math.ceil(resta));
    const hecho = fases.slice(0, i).reduce((a, x) => a + x.seg, 0) + (f.seg - Math.max(0, resta));
    $('[data-prog]').style.width = `${Math.min(100, (hecho / total) * 100)}%`;
    if (resta <= 0) {
      if (f.nombre === 'Contrae') hechas[f.tipo]++;
      entrar(i + 1);
    }
  };

  const finalizar = async (completo) => {
    clearInterval(timer);
    timer = null;
    pantallaEncendida('kegel', false);
    if (!guardado && (hechas.largas || hechas.cortas)) {
      guardado = true;
      await guardar('guiadas', { id: nuevoId(), tipo: 'kegel', inicio, fin: new Date().toISOString(), config: c, completadas: { ...hechas }, completo: !!completo, ...(express ? { express: true } : {}) });
      // Si ya cumpliste hoy, los recordatorios de hoy se cancelan
      programarRecordatorios();
    }
    SON.fin();
    // En la rutina express, al terminar el Kegel sigue el vacío
    if (express && completo) location.hash = 'vacio/express';
    else recargar();
  };

  btn.addEventListener('click', async () => {
    desbloquearAudio();
    if (!timer && i === -1) {
      c = leerConfig(form, CONFIG_KEGEL);
      if (!express) await setAjuste('configKegel', c);
      fases = planKegel(c);
      total = fases.reduce((a, f) => a + f.seg, 0);
      form.hidden = true;
      btnFin.hidden = false;
      inicio = new Date().toISOString();
      pantallaEncendida('kegel', true);
      // Cuenta atrás de 3 s para prepararse
      fases.unshift({ tipo: 'pausa', nombre: 'Prepárate', seg: 3, clase: '', son: 'tic' });
      total += 3;
      timer = setInterval(tic, 100);
      btn.innerHTML = `${I('pausa')} Pausa`;
      entrar(0);
    } else if (pausadoResta === null) {
      pausadoResta = finFase - Date.now();
      btn.innerHTML = `${I('play')} Seguir`;
      $('[data-fase]').textContent = 'En pausa';
    } else {
      finFase = Date.now() + pausadoResta;
      pausadoResta = null;
      btn.innerHTML = `${I('pausa')} Pausa`;
      $('[data-fase]').textContent = fases[i].nombre;
    }
  });

  btnFin.addEventListener('click', () => finalizar(false));

  return () => {
    clearInterval(timer);
    pantallaEncendida('kegel', false);
    if (!guardado && (hechas.largas || hechas.cortas)) {
      guardado = true;
      guardar('guiadas', { id: nuevoId(), tipo: 'kegel', inicio, fin: new Date().toISOString(), config: c, completadas: { ...hechas }, completo: false });
    }
  };
}
