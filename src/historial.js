import { supabase } from './supabase.js';

const DIAS = 7;

// Proteína va primero: es la barra principal.
const BARRAS = [
  { k: 'proteina_g', nombre: 'Proteína', unidad: 'g' },
  { k: 'calorias', nombre: 'Calorías', unidad: '' },
  { k: 'carbos_g', nombre: 'Carbos', unidad: 'g' },
  { k: 'grasa_g', nombre: 'Grasa', unidad: 'g' }
];

const $ = (id) => document.getElementById(id);

function crear(tag, clase, texto) {
  const el = document.createElement(tag);
  if (clase) el.className = clase;
  if (texto != null) el.textContent = texto;
  return el;
}

// A mediodía, para que la zona horaria nunca cambie el día.
export function formatoFecha(iso, opciones) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString('es-MX', opciones).replace(',', '');
}

// Menú ☰: lista de los últimos 7 días y detalle de cada uno con sus barras.
// consultarMeta(fecha) regresa { data, error } con la meta vigente en esa fecha.
// cargarRegistros() llena la tabla de todas las comidas.
// agregarEnDia(fecha) prepara el formulario para registrar una comida de ese día.
export function iniciarHistorial({ consultarMeta, fechaISO, fmt, agregarEnDia, cargarRegistros }) {
  const menu = $('menu');
  const lista = $('historial-lista');
  const detalle = $('historial-detalle');
  const aviso = $('historial-estado');
  const volver = $('menu-volver');
  const titulo = $('menu-titulo');
  const ayuda = $('ayuda');
  const registros = $('registros');
  const pie = $('menu-pie');

  // Cambia con cada navegación; una respuesta vieja que llegue tarde se ignora.
  let turno = 0;
  let botonAbierto = null;

  function ultimosDias() {
    return Array.from({ length: DIAS }, (_, i) => {
      const d = new Date();
      d.setHours(12, 0, 0, 0);
      d.setDate(d.getDate() - i);
      return fechaISO(d);
    });
  }

  function mostrarLista() {
    turno++;
    detalle.hidden = true;
    ayuda.hidden = true;
    registros.hidden = true;
    volver.hidden = true;
    lista.hidden = false;
    pie.hidden = false;
    titulo.textContent = 'Últimos 7 días';
    aviso.textContent = '';
    menu.scrollTop = 0;
    botonAbierto?.focus();
    botonAbierto = null;
  }

  function abrirSeccion(seccion, nombre, boton) {
    turno++;
    botonAbierto = boton;
    lista.hidden = true;
    pie.hidden = true;
    volver.hidden = false;
    seccion.hidden = false;
    titulo.textContent = nombre;
    aviso.textContent = '';
    menu.scrollTop = 0;
  }

  function abrirRegistros() {
    abrirSeccion(registros, 'Todo lo registrado', $('abrir-registros'));
    volver.focus();
    cargarRegistros();
  }

  function abrirAyuda() {
    abrirSeccion(ayuda, 'Ayuda', $('abrir-ayuda'));
    $('ayuda-texto').focus({ preventScroll: true });
    // Si ya había conversación, se retoma en lo último.
    menu.scrollTop = menu.scrollHeight;
  }

  async function cargarLista() {
    botonAbierto = null;
    mostrarLista();
    const mio = turno;
    lista.replaceChildren();
    aviso.textContent = 'Cargando…';
    const dias = ultimosDias();
    const { data, error } = await supabase
      .from('resumenes_diarios')
      .select('fecha, total_calorias, total_proteina_g, total_carbos_g, total_grasa_g')
      .gte('fecha', dias.at(-1))
      .lte('fecha', dias[0]);
    if (mio !== turno) return;
    if (error) {
      aviso.textContent = `Error al cargar los días: ${error.message}`;
      return;
    }
    aviso.textContent = '';

    const porFecha = new Map(data.map((r) => [r.fecha, r]));
    lista.replaceChildren(
      ...dias.map((fecha) => {
        const resumen = porFecha.get(fecha);
        const boton = crear('button', resumen ? 'dia' : 'dia dia-vacio');
        boton.type = 'button';
        boton.append(
          crear('span', 'dia-fecha', formatoFecha(fecha, { weekday: 'short', day: 'numeric', month: 'short' }).replace(' de ', ' ')),
          crear('span', 'dia-kcal', resumen ? `${fmt(resumen.total_calorias)} kcal` : 'Sin registros')
        );
        boton.addEventListener('click', () => abrirDia(fecha, resumen, boton));
        const li = crear('li');
        li.append(boton);
        return li;
      })
    );
  }

  async function abrirDia(fecha, resumen, boton) {
    const mio = ++turno;
    botonAbierto = boton;
    lista.hidden = true;
    pie.hidden = true;
    volver.hidden = false;
    volver.focus();
    detalle.hidden = false;
    detalle.replaceChildren();
    titulo.textContent = formatoFecha(fecha, { weekday: 'long', day: 'numeric', month: 'long' });
    aviso.textContent = 'Cargando…';

    const { data: meta, error } = await consultarMeta(fecha);
    if (mio !== turno) return;
    if (error) {
      aviso.textContent = `Error al cargar la meta: ${error.message}`;
      return;
    }
    aviso.textContent = meta ? '' : 'No había una meta vigente ese día.';
    renderDetalle(fecha, resumen, meta);
  }

  function renderDetalle(fecha, resumen, meta) {
    const macros = BARRAS.map((b) => {
      const valor = Number(resumen?.[`total_${b.k}`]) || 0;
      const objetivo = Number(meta?.[b.k]) || 0;
      return { ...b, valor, objetivo, razon: objetivo > 0 ? valor / objetivo : 0 };
    });

    // Las unidades son distintas, así que la altura es el avance contra la meta.
    // Todas comparten escala (las líneas quedan alineadas); arriba de 200% se topa.
    const escala = Math.min(2, Math.max(1.25, ...macros.map((m) => m.razon * 1.08)));

    const grafica = crear('div', 'grafica');
    for (const m of macros) {
      const conMeta = m.objetivo > 0;
      const cumplida = conMeta && m.valor >= m.objetivo;
      const col = crear('div', 'col');
      col.classList.toggle('col-principal', m.k === 'proteina_g');
      col.classList.toggle('cumplida', cumplida);

      const pista = crear('div', 'col-pista');
      pista.setAttribute('aria-hidden', 'true');
      const barra = crear('div', 'col-barra');
      barra.style.height = `${Math.min(m.razon / escala, 1) * 100}%`;
      pista.append(barra);
      if (conMeta) {
        const linea = crear('div', 'col-meta');
        linea.style.bottom = `${100 / escala}%`;
        pista.append(linea);
      }

      // Si al redondear parece igual a la meta pero no llegó, se muestra el decimal.
      const casi = conMeta && !cumplida && Math.round(m.valor) >= Math.round(m.objetivo);
      const valor = crear('span', 'col-valor', casi ? String(Math.floor(m.valor * 10) / 10) : fmt(m.valor));
      if (m.unidad) valor.append(crear('small', '', ` ${m.unidad}`));
      col.append(
        // Hacia abajo: 99.6% no debe leerse como meta cumplida.
        crear('span', 'col-pct', conMeta ? `${cumplida ? '✓ ' : ''}${Math.floor(m.razon * 100)}%` : '—'),
        pista,
        crear('span', 'col-nombre', m.nombre),
        valor,
        crear('span', 'col-objetivo', conMeta ? `meta ${fmt(m.objetivo)}` : 'sin meta')
      );
      grafica.append(col);
    }

    const leyenda = crear('p', 'leyenda');
    leyenda.append(crear('span', 'leyenda-linea'), 'Meta vigente ese día');

    const agregar = crear('button', 'agregar-dia', '+ Agregar comida de este día');
    agregar.type = 'button';
    agregar.addEventListener('click', () => {
      menu.close();
      agregarEnDia(fecha);
    });
    detalle.replaceChildren(grafica, leyenda, agregar);
  }

  $('abrir-menu').addEventListener('click', () => {
    menu.showModal();
    cargarLista();
  });
  $('menu-cerrar').addEventListener('click', () => menu.close());
  $('abrir-registros').addEventListener('click', abrirRegistros);
  $('abrir-ayuda').addEventListener('click', abrirAyuda);
  volver.addEventListener('click', () => {
    // Si se salió antes de que cargaran los días, se vuelven a pedir.
    if (lista.childElementCount) mostrarLista();
    else cargarLista();
  });
  // Clic en el fondo oscuro (el contenido vive dentro de .menu-caja).
  menu.addEventListener('click', (e) => {
    if (e.target === menu) menu.close();
  });
  menu.addEventListener('close', () => turno++);
}
