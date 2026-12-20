import './style.css';
import { iniciarMenuComida } from './menu-comida.js';
import { iniciarRegistros } from './registros.js';
import { supabase } from './supabase.js';
import { iniciarAyuda } from './ayuda.js';
import { formatoFecha, iniciarHistorial } from './historial.js';

const $ = (id) => document.getElementById(id);
const form = $('form');
const lista = $('lista');
const estado = $('estado');

const MACROS = ['calorias', 'proteina_g', 'carbos_g', 'grasa_g'];

// Topes razonables por comida (deben coincidir con los max del HTML).
const LIMITES = {
  calorias: { max: 5000, nombre: 'Calorías', unidad: 'kcal' },
  proteina_g: { max: 500, nombre: 'Proteína', unidad: 'g' },
  carbos_g: { max: 500, nombre: 'Carbos', unidad: 'g' },
  grasa_g: { max: 500, nombre: 'Grasa', unidad: 'g' },
  fibra_g: { max: 500, nombre: 'Fibra', unidad: 'g' },
  azucar_g: { max: 500, nombre: 'Azúcar', unidad: 'g' },
  sodio_mg: { max: 20000, nombre: 'Sodio', unidad: 'mg' }
};

// Regresa un mensaje de error si el valor no es un número entre 0 y el tope.
function errorDeValor(k, valor) {
  const { max, nombre, unidad } = LIMITES[k];
  if (!Number.isFinite(valor) || valor < 0) return `${nombre} debe ser un número igual o mayor a 0.`;
  if (valor > max) return `${nombre} no puede pasar de ${max.toLocaleString('es-MX')} ${unidad}.`;
  return null;
}

let meta = null;

function fechaISO(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Medianoche local de hoy (o de `dias` días después).
function inicioDelDia(dias = 0) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + dias);
  return d;
}

// Valor para <input type="datetime-local">, en hora local.
function fechaHoraLocal(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${fechaISO(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmt(n) {
  return Math.round(Number(n) || 0).toLocaleString('es-MX');
}

function hora(iso) {
  return new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
}

// Comidas de hoy en memoria, para poder quitar una sin volver a consultar.
let comidasHoy = [];
let hoyCargado = false;

function totalesHoy() {
  return Object.fromEntries(MACROS.map((k) => [k, comidasHoy.reduce((s, c) => s + (Number(c[k]) || 0), 0)]));
}

function render(comidas, { scroll = true } = {}) {
  comidasHoy = comidas;
  const tot = totalesHoy();

  $('tot-calorias').textContent = fmt(tot.calorias);
  $('tot-proteina').textContent = fmt(tot.proteina_g);
  $('tot-carbos').textContent = fmt(tot.carbos_g);
  $('tot-grasa').textContent = fmt(tot.grasa_g);
  renderBarras(tot);

  const suma = (k) => comidas.reduce((s, c) => s + (Number(c[k]) || 0), 0);
  $('tot-fibra').textContent = `${fmt(suma('fibra_g'))} g`;
  $('tot-azucar').textContent = `${fmt(suma('azucar_g'))} g`;
  $('tot-sodio').textContent = `${fmt(suma('sodio_mg'))} mg`;

  lista.replaceChildren(
    ...comidas.map((c) => {
      const li = document.createElement('li');
      li.className = c.fuente === 'ia' ? 'burbuja burbuja-ia' : 'burbuja';
      li.dataset.id = c.id;
      const parrafo = document.createElement('p');
      const texto = document.createElement('button');
      texto.type = 'button';
      texto.className = 'burbuja-texto';
      texto.setAttribute('aria-haspopup', 'menu');
      texto.textContent = c.descripcion;
      parrafo.append(texto);
      const macros = document.createElement('span');
      macros.className = 'burbuja-macros';
      macros.textContent = c.calorias != null
        ? `${fmt(c.calorias)} kcal · P ${fmt(c.proteina_g)}g · C ${fmt(c.carbos_g)}g · G ${fmt(c.grasa_g)}g`
        : 'sin macros';
      const pie = document.createElement('span');
      pie.className = 'burbuja-pie';
      pie.textContent = `${hora(c.fecha_hora)}${c.fuente === 'ia' ? ' · IA' : ''}`;
      const borrar = document.createElement('button');
      borrar.type = 'button';
      borrar.className = 'burbuja-borrar';
      borrar.dataset.id = c.id;
      borrar.setAttribute('aria-label', `Eliminar «${c.descripcion}»`);
      borrar.title = 'Eliminar';
      borrar.textContent = '✕';
      li.append(borrar, parrafo, macros, pie);
      return li;
    })
  );
  $('vacio').hidden = comidas.length > 0;
  if (scroll) lista.lastElementChild?.scrollIntoView({ block: 'end' });
}

lista.addEventListener('click', async (e) => {
  const boton = e.target.closest('.burbuja-borrar');
  if (!boton) return;
  const comida = comidasHoy.find((c) => c.id === boton.dataset.id);
  if (!comida || !confirm(`¿Eliminar «${comida.descripcion}»?`)) return;

  boton.disabled = true;
  const { data, error } = await supabase.from('comidas').delete().eq('id', comida.id).select('id');
  if (error || !data?.length) {
    boton.disabled = false;
    estado.textContent = `No se pudo eliminar: ${error?.message ?? 'la comida ya no existe'}`;
    return;
  }
  estado.textContent = '';
  if (editando?.id === comida.id) limpiarFormulario();
  render(comidasHoy.filter((c) => c.id !== comida.id), { scroll: false });
});

iniciarMenuComida({
  lista,
  buscar: (id) => comidasHoy.find((c) => c.id === id),
  editar: (comida) => editarComida(comida),
  avisar: (mensaje) => { estado.textContent = mensaje; }
});

function renderBarras(tot) {
  for (const tarjeta of document.querySelectorAll('.stat')) {
    const k = tarjeta.dataset.macro;
    const barra = tarjeta.querySelector('.barra');
    const objetivo = Number(meta?.[k]);
    const conMeta = objetivo > 0;
    barra.hidden = !conMeta;
    const pct = conMeta ? Math.round((tot[k] / objetivo) * 100) : 0;
    tarjeta.querySelector('.stat-pct').textContent = conMeta ? `${pct}%` : '';
    tarjeta.querySelector('.stat-meta').textContent =
      k === 'calorias'
        ? `/ ${conMeta ? fmt(objetivo) + ' ' : ''}kcal`
        : `${conMeta ? `/ ${fmt(objetivo)}` : ''} g`;
    tarjeta.classList.toggle('excedido', pct > 100);
    if (!conMeta) continue;

    const pista = barra.querySelector('.barra-pista');
    pista.setAttribute('aria-valuenow', Math.min(pct, 100));
    pista.setAttribute('aria-valuetext', `${pct}%`);
    barra.querySelector('.barra-relleno').style.width = `${Math.min(pct, 100)}%`;
  }
}

// ---------- Carrusel de resumen (solo pantallas chicas) ----------
// El panel de micronutrientes es uno solo: en escritorio va junto al chat y en
// celular se mueve al carrusel, después de las 4 tarjetas.
const pantallaChica = matchMedia('(max-width: 900px)'); // igual que en style.css
const carrusel = $('carrusel');
const puntos = [...$('puntos').children];

function acomodarMicros() {
  if (pantallaChica.matches) carrusel.append($('panel-micros'));
  else form.before($('panel-micros'));
}
pantallaChica.addEventListener('change', acomodarMicros);
acomodarMicros();

carrusel.addEventListener('scroll', () => {
  const recorrido = carrusel.scrollWidth - carrusel.clientWidth;
  const activo = carrusel.scrollLeft > recorrido / 2 ? 1 : 0;
  puntos.forEach((p, i) => p.toggleAttribute('aria-current', i === activo));
}, { passive: true });
puntos.forEach((p, i) => p.addEventListener('click', () => {
  carrusel.scrollTo({ left: i * carrusel.scrollWidth });
}));

function renderPastillaMeta() {
  const objetivo = Number(meta?.calorias);
  $('pastilla-meta').classList.toggle('inactiva', !(objetivo > 0));
  $('meta-texto').textContent = objetivo > 0 ? `Meta activa: ${fmt(objetivo)} kcal` : 'Sin meta activa';
}

// Meta vigente en una fecha: la más reciente que ya había empezado ese día.
function consultarMeta(fecha) {
  return supabase
    .from('metas')
    .select('calorias, proteina_g, carbos_g, grasa_g')
    .lte('vigente_desde', fecha)
    .order('vigente_desde', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
}

async function cargarMeta() {
  const { data, error } = await consultarMeta(fechaISO(new Date()));
  if (error) {
    estado.textContent = `Error al cargar la meta: ${error.message}`;
    renderPastillaMeta();
    return;
  }
  meta = data;
  renderPastillaMeta();
}

async function cargarHoy() {
  const { data, error } = await supabase
    .from('comidas')
    .select('*')
    .gte('fecha_hora', inicioDelDia().toISOString())
    .lt('fecha_hora', inicioDelDia(1).toISOString())
    .order('fecha_hora', { ascending: true });

  if (error) {
    estado.textContent = `Error al cargar: ${error.message}`;
    return;
  }
  hoyCargado = true;
  render(data);
}

// ---------- Fecha de la comida y modo edición ----------

// Comida que se está editando, o null si se va a registrar una nueva.
let editando = null;
let guardando = false;

// Sin valor, la comida se guarda con el momento exacto en que se envía.
function ponerFecha(valor) {
  $('fecha-hora').value = valor;
  $('fecha-campo').hidden = !valor;
  $('fecha-abrir').hidden = Boolean(valor);
}

// Deja el formulario listo para registrar una comida nueva "ahora".
function limpiarFormulario() {
  form.reset();
  microsEtiqueta = {};
  $('guardar-campos').hidden = true;
  if (editando) form.querySelector('details.macros').open = false;
  editando = null;
  $('editando').hidden = true;
  $('fecha-ahora').hidden = false;
  $('enviar').textContent = 'Enviar';
  ponerFecha('');
}

// Mientras se guarda, el formulario no se reutiliza: se limpiaría al terminar.
function ocupado() {
  if (guardando) estado.textContent = 'Espera a que termine de guardarse la comida anterior.';
  return guardando;
}

// Con el formulario abierto la página puede quedar corta en celular: se baja
// hasta que se vean la descripción y el botón de guardar.
function mostrarFormulario() {
  form.scrollIntoView({ block: 'end' });
}

function editarComida(comida) {
  if (ocupado()) return;
  limpiarFormulario();
  editando = comida;
  $('texto').value = comida.descripcion;
  for (const k of MACROS) form.elements[k].value = comida[k] ?? '';
  ponerFecha(fechaHoraLocal(new Date(comida.fecha_hora)));
  $('fecha-ahora').hidden = true;
  $('editando-texto').textContent = `Editando «${comida.descripcion}»`;
  $('editando').hidden = false;
  $('enviar').textContent = 'Guardar';
  form.querySelector('details.macros').open = true;
  estado.textContent = '';
  // En pantallas táctiles no se enfoca: el teclado taparía los macros.
  if (matchMedia('(pointer: fine)').matches) $('texto').focus({ preventScroll: true });
  mostrarFormulario();
}

// Desde el historial: mismo formulario, con la fecha de ese día.
function agregarEnDia(fecha) {
  if (ocupado()) return;
  limpiarFormulario();
  // Hoy se registra "ahora"; otro día, a mediodía (la hora se puede cambiar).
  if (fecha !== fechaISO(new Date())) ponerFecha(`${fecha}T12:00`);
  estado.textContent = '';
  $('texto').focus({ preventScroll: true });
  mostrarFormulario();
}

$('fecha-abrir').addEventListener('click', () => {
  ponerFecha(fechaHoraLocal(new Date()));
  $('fecha-hora').focus();
});
$('fecha-ahora').addEventListener('click', () => {
  ponerFecha('');
  $('fecha-abrir').focus();
});
$('cancelar-edicion').addEventListener('click', () => {
  if (ocupado()) return;
  limpiarFormulario();
  estado.textContent = '';
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (guardando) return;
  const fd = new FormData(form);
  const descripcion = fd.get('descripcion').trim();
  if (!descripcion) return;

  const macrosManual = {};
  let tieneManual = false;
  for (const k of MACROS) {
    const v = fd.get(k).trim();
    if (v === '') continue;
    const valor = Number(v);
    const error = errorDeValor(k, valor);
    if (error) {
      estado.textContent = error;
      form.querySelector('details.macros').open = true;
      form.elements[k].focus();
      return;
    }
    macrosManual[k] = valor;
    tieneManual = true;
  }

  // { fecha_hora } si se eligió una fecha; vacío para usar el momento actual.
  const valorFecha = $('fecha-hora').value;
  const cuando = valorFecha ? { fecha_hora: new Date(valorFecha).toISOString() } : {};

  guardando = true;
  $('enviar').disabled = true;
  try {
    // Macros con los que quedó guardada la comida (para alimentos_custom).
    let macrosUsados;
    let aviso = '';

    if (editando) {
      estado.textContent = 'Guardando cambios…';
      // El campo no tiene segundos: si no se tocó, se conserva la hora original.
      const mismaFecha = valorFecha === fechaHoraLocal(new Date(editando.fecha_hora));
      const { data, error } = await supabase
        .from('comidas')
        .update({
          descripcion,
          ...microsEtiqueta,
          ...Object.fromEntries(MACROS.map((k) => [k, macrosManual[k] ?? null])),
          ...(mismaFecha ? {} : cuando)
        })
        .eq('id', editando.id)
        .select('id');
      if (error || !data.length) {
        estado.textContent = `No se pudo guardar: ${error?.message ?? 'la comida ya no existe'}`;
        return;
      }
      macrosUsados = tieneManual ? macrosManual : null;
      aviso = 'Cambios guardados.';
    } else if (tieneManual) {
      estado.textContent = 'Guardando…';
      const { error } = await supabase
        .from('comidas')
        .insert({ descripcion, fuente: 'custom', ...cuando, ...microsEtiqueta, ...macrosManual });
      if (error) {
        estado.textContent = `Error al guardar: ${error.message}`;
        return;
      }
      macrosUsados = macrosManual;
    } else {
      estado.textContent = 'Buscando en tus alimentos…';
      const { alimento, error: errorBusqueda } = await buscarAlimento(descripcion);
      if (errorBusqueda) {
        estado.textContent = `Error al buscar alimentos: ${errorBusqueda.message}`;
        return;
      }

      if (alimento) {
        const macrosAlimento = Object.fromEntries(MACROS.map((k) => [k, alimento[k]]));
        const { error } = await supabase.from('comidas').insert({ descripcion, fuente: 'custom', ...cuando, ...macrosAlimento });
        if (error) {
          estado.textContent = `Error al guardar: ${error.message}`;
          return;
        }
        // Ya existe como alimento: no se vuelve a guardar aunque el checkbox esté marcado.
        macrosUsados = null;
        aviso = `Usé tu alimento guardado «${alimento.nombre}».`;
      } else {
        estado.textContent = 'Estimando con IA…';
        const { data, error } = await supabase.functions.invoke('estimar-comida', { body: { descripcion, ...cuando } });
        if (error || data?.error) {
          estado.textContent = `Error al estimar: ${error?.message || data?.error}`;
          return;
        }
        macrosUsados = data?.comida;
      }
    }

    if (fd.get('guardar_alimento') && macrosUsados) {
      const { error } = await supabase.from('alimentos_custom').insert({
        nombre: fd.get('alimento_nombre').trim() || descripcion,
        porcion: fd.get('alimento_porcion').trim() || null,
        ...Object.fromEntries(MACROS.map((k) => [k, macrosUsados[k] ?? null]))
      });
      aviso = error
        ? `La comida se guardó, pero no el alimento: ${error.message}`
        : 'Comida guardada y alimento agregado a tus alimentos.';
    }

    // Si quedó en otro día no aparece en la lista de hoy: se avisa dónde está.
    const dia = valorFecha.slice(0, 10);
    if (dia && dia !== fechaISO(new Date())) {
      const nombreDia = formatoFecha(dia, { weekday: 'long', day: 'numeric', month: 'long' });
      aviso = `${aviso} Quedó registrada el ${nombreDia}.`.trim();
    }
    estado.textContent = aviso;
    limpiarFormulario();
    $('texto').focus();
    cargarHoy();
  } finally {
    guardando = false;
    $('enviar').disabled = false;
  }
});

// Los macros manuales se abren hacia abajo: se baja la página para que se vean.
form.querySelector('details.macros').addEventListener('toggle', (e) => {
  if (e.target.open) mostrarFormulario();
});

$('guardar-alimento').addEventListener('change', (e) => {
  $('guardar-campos').hidden = !e.target.checked;
  if (e.target.checked) mostrarFormulario();
});

// ---------- Leer etiqueta nutrimental desde una foto ----------

// Fibra, azúcar y sodio de la última etiqueta leída. El formulario no tiene
// campos para ellos, así que se agregan a la comida al guardarla.
let microsEtiqueta = {};

const CAMPOS_ETIQUETA = {
  alimento_nombre: 'nombre',
  alimento_porcion: 'porcion',
  calorias: 'calorias',
  proteina_g: 'proteina_g',
  carbos_g: 'carbos_g',
  grasa_g: 'grasa_g'
};

// La API lee mejor y más rápido imágenes de ~1568 px por lado; las fotos del
// celular pesan varios MB, así que se reducen y se mandan como JPEG.
async function fotoABase64(archivo, maxLado = 1568) {
  const bitmap = await createImageBitmap(archivo);
  const escala = Math.min(1, maxLado / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return dataUrl.slice(dataUrl.indexOf(',') + 1);
}

// Para respuestas no-2xx, supabase-js solo da un mensaje genérico;
// el detalle que manda la función viene en el cuerpo de la respuesta.
async function mensajeDeError(error, data) {
  if (data?.error) return data.error;
  try {
    const cuerpo = await error.context.json();
    if (cuerpo?.error) return cuerpo.error;
  } catch {
    // sin cuerpo JSON
  }
  return error?.message ?? 'error desconocido';
}

function limpiarCamposEtiqueta() {
  for (const campo of Object.keys(CAMPOS_ETIQUETA)) form.elements[campo].value = '';
  microsEtiqueta = {};
}

$('leer-etiqueta').addEventListener('click', () => $('foto-etiqueta').click());

$('foto-etiqueta').addEventListener('change', async (e) => {
  const archivo = e.target.files[0];
  e.target.value = ''; // permite volver a elegir la misma foto
  if (!archivo) return;

  const boton = $('leer-etiqueta');
  boton.disabled = true;
  estado.textContent = 'Leyendo etiqueta…';
  try {
    const imagen = await fotoABase64(archivo);
    const { data, error } = await supabase.functions.invoke('leer-etiqueta', {
      body: { imagen, media_type: 'image/jpeg' }
    });
    if (error || data?.error) {
      limpiarCamposEtiqueta();
      estado.textContent = `No se pudo leer la etiqueta: ${await mensajeDeError(error, data)}`;
      return;
    }

    const etiqueta = data.etiqueta;
    for (const [campo, clave] of Object.entries(CAMPOS_ETIQUETA)) {
      form.elements[campo].value = etiqueta[clave] ?? '';
    }
    // Los micros no tienen campo en el formulario: se descartan los que salgan de rango.
    microsEtiqueta = Object.fromEntries(
      ['fibra_g', 'azucar_g', 'sodio_mg']
        .filter((k) => etiqueta[k] != null && !errorDeValor(k, etiqueta[k]))
        .map((k) => [k, etiqueta[k]])
    );
    if (!$('texto').value.trim() && etiqueta.nombre) $('texto').value = etiqueta.nombre;

    $('guardar-alimento').checked = true;
    $('guardar-campos').hidden = false;
    form.querySelector('details.macros').open = true;
    estado.textContent = 'Etiqueta leída. Revisa los valores y envía.';
    mostrarFormulario();
  } catch (err) {
    limpiarCamposEtiqueta();
    estado.textContent = `No se pudo leer la etiqueta: ${err.message}`;
  } finally {
    boton.disabled = false;
  }
});

// Busca un alimento guardado cuyo nombre contenga el texto (sin distinguir mayúsculas).
// Si hay varios, prefiere la coincidencia exacta y luego el nombre más corto.
async function buscarAlimento(texto) {
  const patron = `%${texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const { data, error } = await supabase
    .from('alimentos_custom')
    .select('nombre, calorias, proteina_g, carbos_g, grasa_g')
    .ilike('nombre', patron)
    .limit(20);
  if (error) return { error };

  const t = texto.toLowerCase();
  const alimento = data.find((a) => a.nombre.toLowerCase() === t)
    ?? data.sort((a, b) => a.nombre.length - b.nombre.length)[0];
  return { alimento };
}

iniciarHistorial({ consultarMeta, fechaISO, fmt, agregarEnDia, cargarRegistros: iniciarRegistros({ fmt }) });

// Últimas comidas para que el asistente pueda revisarlas, con la hora local.
async function ultimasComidas() {
  const { data, error } = await supabase
    .from('comidas')
    .select('fecha_hora, descripcion, fuente, calorias, proteina_g, carbos_g, grasa_g')
    .order('fecha_hora', { ascending: false })
    .limit(30);
  if (error) return null;
  return data.map(({ fecha_hora, ...c }) => ({
    ...c,
    fecha: fechaHoraLocal(new Date(fecha_hora)).replace('T', ' ')
  }));
}

iniciarAyuda({
  contexto: async () => ({
    hoy: hoyCargado ? { totales: totalesHoy(), meta } : null,
    comidas: await ultimasComidas()
  }),
  mensajeDeError
});

$('fecha').textContent = new Date().toLocaleDateString('es-MX', {
  weekday: 'long', day: 'numeric', month: 'long'
});
// El splash dura al menos 1.2 s y como máximo 2 s, aunque los datos tarden más.
const SPLASH_MIN_MS = 1200;
const SPLASH_MAX_MS = 2000;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function ocultarSplash() {
  const splash = $('splash');
  if (!splash) return;
  splash.classList.add('oculto');
  splash.addEventListener('transitionend', () => splash.remove(), { once: true });
}

const carga = cargarMeta().then(cargarHoy);
Promise.race([
  Promise.all([carga, esperar(SPLASH_MIN_MS)]),
  esperar(SPLASH_MAX_MS)
]).finally(ocultarSplash);
