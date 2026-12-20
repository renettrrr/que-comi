const MS_PRESION = 450;
const TOLERANCIA_PX = 10;
const MARGEN_PX = 8;

// Menú flotante de una comida (Editar / Copiar). Se abre al mantener presionada
// la burbuja en pantallas táctiles, o con clic derecho en computadora.
// buscar(id) regresa la comida; editar(comida) abre el formulario.
export function iniciarMenuComida({ lista, buscar, editar, avisar }) {
  const menu = document.getElementById('menu-comida');
  const opciones = [...menu.querySelectorAll('button')];

  let comida = null;
  let burbuja = null;
  let presion = null; // { timer, x, y } mientras el dedo sigue abajo
  let abiertoConDedo = false;

  function cerrar({ devolverFoco = false } = {}) {
    if (menu.hidden) return;
    menu.hidden = true;
    burbuja?.classList.remove('burbuja-activa');
    if (devolverFoco) burbuja?.querySelector('.burbuja-texto')?.focus({ preventScroll: true });
    burbuja = null;
  }

  function abrir(elemento, x, y) {
    const encontrada = buscar(elemento.dataset.id);
    if (!encontrada) return;
    cerrar();
    comida = encontrada;
    burbuja = elemento;
    burbuja.classList.add('burbuja-activa');
    menu.hidden = false;
    // Junto al dedo o cursor, sin salirse de la pantalla.
    const { offsetWidth: ancho, offsetHeight: alto } = menu;
    const limitar = (v, max) => Math.max(MARGEN_PX, Math.min(v, max - MARGEN_PX));
    menu.style.left = `${limitar(x, window.innerWidth - ancho)}px`;
    menu.style.top = `${limitar(y, window.innerHeight - alto)}px`;
    opciones[0].focus({ preventScroll: true });
  }

  function cancelarPresion() {
    clearTimeout(presion?.timer);
    presion = null;
  }

  // ---------- Mantener presionado (iOS no dispara "contextmenu") ----------
  lista.addEventListener('pointerdown', (e) => {
    cancelarPresion();
    abiertoConDedo = false;
    const elemento = e.target.closest('.burbuja');
    if (e.pointerType === 'mouse' || !e.isPrimary || !elemento || e.target.closest('.burbuja-borrar')) return;
    const { clientX: x, clientY: y } = e;
    presion = {
      x,
      y,
      timer: setTimeout(() => {
        presion = null;
        abiertoConDedo = true;
        abrir(elemento, x, y);
      }, MS_PRESION)
    };
  });
  lista.addEventListener('pointermove', (e) => {
    if (presion && Math.hypot(e.clientX - presion.x, e.clientY - presion.y) > TOLERANCIA_PX) cancelarPresion();
  });
  for (const tipo of ['pointerup', 'pointercancel']) lista.addEventListener(tipo, cancelarPresion);
  // Al soltar el dedo no debe contar como un toque sobre el menú recién abierto.
  lista.addEventListener('touchend', (e) => {
    if (abiertoConDedo && e.cancelable) e.preventDefault();
    abiertoConDedo = false;
  });

  // ---------- Clic derecho (y la presión larga de Android) ----------
  lista.addEventListener('contextmenu', (e) => {
    const elemento = e.target.closest('.burbuja');
    if (!elemento) return;
    e.preventDefault();
    if (abiertoConDedo) return; // ya lo abrió el temporizador
    if (presion) abiertoConDedo = true;
    cancelarPresion();
    abrir(elemento, e.clientX, e.clientY);
  });

  // Teclado: Enter sobre la descripción. Los clics normales (detail > 0) no abren nada.
  lista.addEventListener('click', (e) => {
    const texto = e.target.closest('.burbuja-texto');
    if (!texto || e.detail !== 0) return;
    const r = texto.getBoundingClientRect();
    abrir(texto.closest('.burbuja'), r.left, r.bottom);
  });

  // ---------- Opciones ----------
  menu.addEventListener('click', async (e) => {
    const accion = e.target.closest('button')?.dataset.accion;
    if (!accion) return;
    const elegida = comida;
    cerrar({ devolverFoco: accion === 'copiar' });
    if (accion === 'editar') {
      editar(elegida);
      return;
    }
    try {
      await navigator.clipboard.writeText(elegida.descripcion);
      avisar('Descripción copiada.');
    } catch {
      avisar('No se pudo copiar el texto.');
    }
  });

  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cerrar({ devolverFoco: true });
    else if (e.key === 'Tab') cerrar();
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const paso = e.key === 'ArrowDown' ? 1 : -1;
      const i = opciones.indexOf(document.activeElement);
      opciones[(i + paso + opciones.length) % opciones.length].focus();
    } else return;
    e.preventDefault();
  });
  menu.addEventListener('contextmenu', (e) => e.preventDefault());

  document.addEventListener('pointerdown', (e) => {
    if (!menu.contains(e.target)) cerrar();
  });
  window.addEventListener('scroll', () => cerrar(), { passive: true });
  window.addEventListener('resize', () => cerrar());
}
