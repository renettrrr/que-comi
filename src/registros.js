import { supabase } from './supabase.js';

const PAGINA = 50;

const COLUMNAS = ['calorias', 'proteina_g', 'carbos_g', 'grasa_g'];

const $ = (id) => document.getElementById(id);

// Tabla con todas las comidas, de la más reciente a la más antigua.
// Regresa cargar(), que la pide de nuevo desde el principio.
export function iniciarRegistros({ fmt }) {
  const cuerpo = $('registros-cuerpo');
  const tabla = $('registros-tabla');
  const aviso = $('registros-estado');
  const mas = $('registros-mas');

  // Cambia con cada carga; una respuesta vieja que llegue tarde se ignora.
  let turno = 0;

  function formatoDia(iso) {
    const d = new Date(iso);
    const opciones = { day: 'numeric', month: 'short' };
    if (d.getFullYear() !== new Date().getFullYear()) opciones.year = '2-digit';
    return d.toLocaleDateString('es-MX', opciones).replaceAll(' de ', ' ');
  }

  function crearFila(c) {
    const tr = document.createElement('tr');
    const fecha = document.createElement('td');
    fecha.className = 'reg-fecha';
    fecha.textContent = formatoDia(c.fecha_hora);

    // Se corta a dos líneas; al tocarla se ve completa.
    const desc = document.createElement('td');
    const texto = document.createElement('button');
    texto.type = 'button';
    texto.className = 'reg-texto';
    texto.textContent = c.descripcion;
    texto.setAttribute('aria-expanded', 'false');
    desc.append(texto);

    tr.append(fecha, desc);
    for (const k of COLUMNAS) {
      const td = document.createElement('td');
      td.className = 'reg-num';
      td.textContent = c[k] == null ? '—' : fmt(c[k]);
      tr.append(td);
    }
    return tr;
  }

  async function pedir(desde) {
    const mio = ++turno;
    mas.disabled = true;
    aviso.textContent = 'Cargando…';
    // Se pide una de más para saber si queda otra página.
    const { data, error } = await supabase
      .from('comidas')
      .select('id, fecha_hora, descripcion, calorias, proteina_g, carbos_g, grasa_g')
      .order('fecha_hora', { ascending: false })
      .order('id')
      .range(desde, desde + PAGINA);
    if (mio !== turno) return;
    mas.disabled = false;
    if (error) {
      aviso.textContent = `Error al cargar las comidas: ${error.message}`;
      mas.textContent = 'Reintentar';
      mas.hidden = false;
      return;
    }
    cuerpo.append(...data.slice(0, PAGINA).map(crearFila));
    tabla.hidden = cuerpo.childElementCount === 0;
    mas.textContent = 'Cargar más';
    mas.hidden = data.length <= PAGINA;
    aviso.textContent = tabla.hidden ? 'Todavía no tienes comidas registradas.' : '';
  }

  cuerpo.addEventListener('click', (e) => {
    const texto = e.target.closest('tr')?.querySelector('.reg-texto');
    if (!texto) return;
    const abierto = texto.classList.toggle('abierto');
    texto.setAttribute('aria-expanded', String(abierto));
  });
  mas.addEventListener('click', () => pedir(cuerpo.childElementCount));

  return function cargar() {
    cuerpo.replaceChildren();
    tabla.hidden = true;
    mas.hidden = true;
    return pedir(0);
  };
}
