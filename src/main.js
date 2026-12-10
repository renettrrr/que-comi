import './style.css';
import { supabase } from './supabase.js';

const $ = (id) => document.getElementById(id);
const form = $('form');
const lista = $('lista');
const estado = $('estado');

const MACROS = ['calorias', 'proteina_g', 'carbos_g', 'grasa_g'];

function inicioDelDia() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function fmt(n) {
  return Math.round(Number(n) || 0).toLocaleString('es-MX');
}

function hora(iso) {
  return new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
}

function render(comidas) {
  const tot = Object.fromEntries(MACROS.map((k) => [k, 0]));
  for (const c of comidas) for (const k of MACROS) tot[k] += Number(c[k]) || 0;

  $('tot-calorias').textContent = fmt(tot.calorias);
  $('tot-proteina').textContent = fmt(tot.proteina_g);
  $('tot-carbos').textContent = fmt(tot.carbos_g);
  $('tot-grasa').textContent = fmt(tot.grasa_g);

  lista.replaceChildren(
    ...comidas.map((c) => {
      const li = document.createElement('li');
      li.className = 'burbuja';
      const texto = document.createElement('p');
      texto.textContent = c.descripcion;
      const meta = document.createElement('span');
      meta.className = 'burbuja-meta';
      const macros = c.calorias != null
        ? `${fmt(c.calorias)} kcal · P ${fmt(c.proteina_g)} · C ${fmt(c.carbos_g)} · G ${fmt(c.grasa_g)}`
        : 'sin macros';
      const fuente = c.fuente === 'ia' ? ' · IA' : '';
      meta.textContent = `${hora(c.fecha_hora)} · ${macros}${fuente}`;
      li.append(texto, meta);
      return li;
    })
  );
  $('vacio').hidden = comidas.length > 0;
  lista.lastElementChild?.scrollIntoView({ block: 'end' });
}

async function cargarHoy() {
  const { data, error } = await supabase
    .from('comidas')
    .select('*')
    .gte('fecha_hora', inicioDelDia().toISOString())
    .order('fecha_hora', { ascending: true });

  if (error) {
    estado.textContent = `Error al cargar: ${error.message}`;
    return;
  }
  render(data);
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(form);
  const descripcion = fd.get('descripcion').trim();
  if (!descripcion) return;

  const macrosManual = {};
  let tieneManual = false;
  for (const k of MACROS) {
    const v = fd.get(k);
    if (v !== '') {
      macrosManual[k] = Number(v);
      tieneManual = true;
    }
  }

  $('enviar').disabled = true;

  if (tieneManual) {
    estado.textContent = 'Guardando…';
    const { error } = await supabase.from('comidas').insert({ descripcion, fuente: 'custom', ...macrosManual });
    $('enviar').disabled = false;
    if (error) {
      estado.textContent = `Error al guardar: ${error.message}`;
      return;
    }
  } else {
    estado.textContent = 'Estimando con IA…';
    const { data, error } = await supabase.functions.invoke('estimar-comida', { body: { descripcion } });
    $('enviar').disabled = false;
    if (error || data?.error) {
      estado.textContent = `Error al estimar: ${error?.message || data?.error}`;
      return;
    }
  }

  estado.textContent = '';
  form.reset();
  $('texto').focus();
  cargarHoy();
});

$('fecha').textContent = new Date().toLocaleDateString('es-MX', {
  weekday: 'long', day: 'numeric', month: 'long'
});
cargarHoy();
