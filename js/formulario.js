// Pantallas del reporte diario: elegir sede y fecha, y llenar el formulario.
// El formulario se construye una vez y se actualiza por partes para no perder el teclado ni la posición.
import { h, plural, formatearFecha } from './util.js';
import { LIMITES, fechasPermitidas, nuevoReporte, nuevaActividad, compararCodigos, reporteId, totalPersonal, validarParaEnvio } from './reporte.js';

const sinTildes = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ---------- Nuevo reporte: sede y fecha ----------
export function pantallaNuevo({ raiz, cat, hoy, locales, enviados, cabecera, nota, alCancelar, alAbrir }) {
  const activas = cat.sedes.filter((s) => s.estado === 'activa').sort((a, b) => a.orden - b.orden);
  const selSede = h('select', { id: 'sede' }, activas.map((s) => h('option', { value: s.sede_id }, `${s.sede_id}: ${s.nombre}`)));
  const selFecha = h('select', { id: 'fecha' },
    fechasPermitidas(hoy).map((f, i) => h('option', { value: f }, i === 0 ? `${formatearFecha(f)} (hoy)` : formatearFecha(f))));
  const msg = h('div');
  const btn = h('button', { class: 'primario', type: 'button' }, 'Continuar');
  btn.addEventListener('click', () => {
    const id = reporteId(selSede.value, selFecha.value);
    const local = locales.find((r) => r.reporte_id === id);
    if (local) { alAbrir(local); return; }
    if (enviados.has(id)) {
      msg.replaceChildren(nota('Ya existe un reporte enviado de esa sede y fecha. Editar reportes enviados se activa en un paso posterior.', 'aviso'));
      return;
    }
    alAbrir(nuevoReporte(selSede.value, selFecha.value));
  });
  raiz.replaceChildren(
    cabecera('Nuevo reporte', h('button', { onclick: alCancelar }, 'Cancelar')),
    h('main', { class: 'contenido' },
      activas.length ? null : nota('No tienes sedes activas para reportar. Avisa a la oficina.', 'aviso'),
      h('div', { class: 'campo' }, h('label', { for: 'sede' }, 'Sede'), selSede),
      h('div', { class: 'campo' }, h('label', { for: 'fecha' }, 'Fecha del reporte'), selFecha),
      h('p', { class: 'vacio' }, `Puedes reportar hoy y los ${LIMITES.dias_atras} días anteriores.`),
      msg, activas.length ? btn : null));
}

// ---------- Selector de ítem contractual ----------
function abrirSelectorItem(items, actual, alElegir) {
  const cerrar = () => ov.remove();
  const buscar = h('input', { type: 'search', class: 'buscar', placeholder: 'Buscar por código o descripción', 'aria-label': 'Buscar ítem' });
  const lista = h('div', { class: 'lista-items' });
  const pintar = () => {
    const q = sinTildes(buscar.value.trim());
    const res = items.filter((i) => !q || sinTildes(`${i.codigo_item} ${i.descripcion}`).includes(q));
    lista.replaceChildren(...(res.length ? res.map((i) => h('button', {
      class: 'item-op' + (i.codigo_item === actual ? ' activo' : ''), type: 'button',
      onclick: () => { cerrar(); alElegir(i); },
    }, h('span', { class: 'codigo' }, i.codigo_item), h('span', { class: 'desc' }, i.descripcion),
      h('span', { class: 'unidad' }, i.unidad || '')))
      : [h('p', { class: 'vacio' }, 'Ningún ítem coincide con la búsqueda.')]));
  };
  buscar.addEventListener('input', pintar);
  const ov = h('div', { class: 'selector', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Elegir ítem contractual' },
    h('div', { class: 'selector-barra' }, h('strong', null, 'Ítem contractual'),
      h('button', { class: 'secundario pequeno', type: 'button', onclick: cerrar }, 'Cerrar')),
    buscar, lista);
  document.body.append(ov);
  pintar();
  buscar.focus();
}

// ---------- Formulario ----------
// fotos: { agregar(archivo, reporte, actividad) -> { foto_id }, miniatura(foto_id) -> Blob|null, quitar(foto_id) }
export function pantallaFormulario({ raiz, reporte, cat, cabecera, nota, guardar, borrar, salir, fotos }) {
  const sede = cat.sedes.find((s) => s.sede_id === reporte.sede_id);
  const items = cat.items.filter((i) => i.sede_id === reporte.sede_id).sort((a, b) => compararCodigos(a.codigo_item, b.codigo_item));
  const estadoGuardado = h('span', { class: 'sub' }, 'Borrador guardado en este celular');
  let temporizador = null, sucio = false;

  async function vaciar() {
    clearTimeout(temporizador);
    if (!sucio) return;
    sucio = false;
    reporte.guardado_en = Date.now();
    await guardar(reporte);
    estadoGuardado.textContent = 'Borrador guardado en este celular';
  }
  const marcar = () => { sucio = true; estadoGuardado.textContent = 'Guardando…'; clearTimeout(temporizador); temporizador = setTimeout(vaciar, 600); actualizarRevision(); };
  const procesos = new Set();                 // fotos que se están comprimiendo
  const progresos = new Map();                // actividad_id -> texto de avance
  const avisosFotos = new Map();              // actividad_id -> mensajes
  const urlsTarjeta = new Map();              // actividad_id -> direcciones temporales de miniaturas
  const soltarUrls = (id) => { (urlsTarjeta.get(id) || []).forEach((u) => URL.revokeObjectURL(u)); urlsTarjeta.delete(id); };
  const soltarTodas = () => [...urlsTarjeta.keys()].forEach(soltarUrls);
  const alOcultar = () => { if (document.visibilityState === 'hidden') vaciar(); };
  document.addEventListener('visibilitychange', alOcultar);
  window.addEventListener('pagehide', vaciar);
  const terminar = async (accion) => {
    await Promise.all([...procesos]);         // no se sale con una foto a medio guardar
    await vaciar();
    soltarTodas();
    document.removeEventListener('visibilitychange', alOcultar);
    window.removeEventListener('pagehide', vaciar);
    await accion();
  };

  // Clima
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Clima' });
  const pintarClima = () => chips.replaceChildren(...cat.clima.map((c) => h('button', {
    type: 'button', class: 'chip' + (reporte.clima === c ? ' activo' : ''), 'aria-pressed': String(reporte.clima === c),
    onclick: () => { reporte.clima = c; pintarClima(); marcar(); },
  }, c)));
  pintarClima();

  // Personal por cargo
  const total = h('strong', null, '');
  const actualizarTotal = () => { total.textContent = `Total de personal: ${totalPersonal(reporte)}`; };
  const filaCargo = (cargo) => {
    const inp = h('input', { type: 'text', inputmode: 'numeric', pattern: '[0-9]*', maxlength: '3', class: 'cantidad', 'aria-label': `Cantidad de ${cargo}` });
    const valor = () => Number(reporte.personal[cargo]) || 0;
    const fijar = (n, reescribir) => {
      n = Math.max(0, Math.min(999, n));
      if (n === 0) delete reporte.personal[cargo]; else reporte.personal[cargo] = n;
      if (reescribir) inp.value = String(n);
      actualizarTotal(); marcar();
    };
    inp.value = String(valor());
    inp.addEventListener('input', () => {
      const limpio = inp.value.replace(/\D/g, '').slice(0, 3);
      if (inp.value !== limpio) inp.value = limpio;
      fijar(parseInt(limpio, 10) || 0, false);
    });
    inp.addEventListener('blur', () => { inp.value = String(valor()); });
    return h('div', { class: 'cargo' }, h('span', { class: 'cargo-nombre' }, cargo),
      h('div', { class: 'paso' },
        h('button', { type: 'button', 'aria-label': `Quitar uno de ${cargo}`, onclick: () => fijar(valor() - 1, true) }, '−'),
        inp,
        h('button', { type: 'button', 'aria-label': `Agregar uno de ${cargo}`, onclick: () => fijar(valor() + 1, true) }, '+')));
  };

  // Observaciones
  const obs = h('textarea', { rows: '3', maxlength: String(LIMITES.observaciones), 'aria-label': 'Observaciones', placeholder: 'Novedades, pendientes, visitas…' });
  obs.value = reporte.observaciones || '';
  const contObs = h('span', { class: 'sub' }, '');
  const cuentaObs = () => { contObs.textContent = `${obs.value.length} de ${LIMITES.observaciones}`; };
  obs.addEventListener('input', () => { reporte.observaciones = obs.value; cuentaObs(); marcar(); });
  cuentaObs();

  // Actividades
  const contAct = h('div', { class: 'actividades' });
  const btnAgregar = h('button', { class: 'secundario', type: 'button', onclick: () => { reporte.actividades.push(nuevaActividad()); pintarActividades(); marcar(); } }, 'Agregar actividad');
  const repintarTarjeta = (a) => {
    const i = reporte.actividades.indexOf(a);
    if (i < 0 || !contAct.children[i]) return;
    soltarUrls(a.actividad_id);
    contAct.children[i].replaceWith(tarjeta(a, i));
  };
  const motivo = (e) => (e && e.message === 'imagen_no_valida' ? 'no es una imagen válida'
    : e && e.message === 'foto_muy_grande' ? 'pesa demasiado'
    : e && e.name === 'QuotaExceededError' ? 'falta espacio en el celular' : 'no se pudo procesar');
  async function agregarFotos(a, archivos) {
    if (!archivos.length || progresos.has(a.actividad_id)) return;
    const cupo = Math.max(0, LIMITES.fotosActividad - a.fotos.length);
    const lista = archivos.slice(0, cupo);
    const trabajo = (async () => {
      const problemas = [];
      if (archivos.length > lista.length) problemas.push(`Solo caben ${LIMITES.fotosActividad} fotos por actividad; se omitieron ${archivos.length - lista.length}.`);
      for (let k = 0; k < lista.length; k++) {
        progresos.set(a.actividad_id, `Procesando foto ${k + 1} de ${lista.length}…`);
        repintarTarjeta(a);
        try {
          const { foto_id } = await fotos.agregar(lista[k], reporte, a);
          if (!reporte.actividades.includes(a)) { await fotos.quitar(foto_id); continue; }   // la actividad se quitó mientras tanto
          a.fotos.push({ foto_id, orden: a.fotos.length + 1 });
          marcar();
        } catch (e) {
          problemas.push(`«${lista[k].name || 'foto'}»: ${motivo(e)}.`);
        }
      }
      progresos.delete(a.actividad_id);
      avisosFotos.set(a.actividad_id, problemas);
      repintarTarjeta(a);
    })();
    procesos.add(trabajo);
    try { await trabajo; } finally { procesos.delete(trabajo); }
  }
  async function quitarFoto(a, k) {
    if (!window.confirm('¿Quitar esta foto?')) return;
    const [f] = a.fotos.splice(k, 1);
    a.fotos.forEach((x, n) => { x.orden = n + 1; });
    await fotos.quitar(f.foto_id);
    repintarTarjeta(a); marcar();
  }
  function seccionFotos(a) {
    const urls = []; urlsTarjeta.set(a.actividad_id, urls);
    const ocupada = progresos.has(a.actividad_id);
    const grilla = h('div', { class: 'fotos-grilla' });
    a.fotos.forEach((f, k) => {
      const img = h('img', { class: 'foto-mini', alt: `Foto ${k + 1} de la actividad ${reporte.actividades.indexOf(a) + 1}` });
      fotos.miniatura(f.foto_id).then((blob) => {
        if (blob && urlsTarjeta.get(a.actividad_id) === urls) { const u = URL.createObjectURL(blob); urls.push(u); img.src = u; }
      }).catch(() => {});
      grilla.append(h('div', { class: 'foto-celda' }, img,
        h('button', { type: 'button', class: 'foto-quitar', 'aria-label': `Quitar foto ${k + 1}`, onclick: () => quitarFoto(a, k) }, '×')));
    });
    const entrada = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'oculto',
      onchange: (ev) => { const lista = [...ev.target.files]; ev.target.value = ''; agregarFotos(a, lista); } });
    if (ocupada || a.fotos.length >= LIMITES.fotosActividad) entrada.disabled = true;
    const etiqueta = h('label', { class: 'boton-etiqueta' + (entrada.disabled ? ' desactivado' : '') },
      ocupada ? progresos.get(a.actividad_id) : a.fotos.length >= LIMITES.fotosActividad ? 'Máximo de fotos alcanzado' : (a.fotos.length ? 'Agregar más fotos' : 'Agregar fotos'),
      entrada);
    const avisos = (avisosFotos.get(a.actividad_id) || []).map((t) => nota(t, 'aviso'));
    return h('div', { class: 'fotos' },
      h('p', { class: 'sub' }, `Fotos: ${a.fotos.length} de ${LIMITES.fotosActividad}. Necesitas al menos una.`),
      a.fotos.length ? grilla : null, etiqueta, ...avisos);
  }

  const tarjeta = (a, i) => {
    const txt = h('textarea', { rows: '3', maxlength: String(LIMITES.textoActividad), 'aria-label': `Descripción de la actividad ${i + 1}`, placeholder: '¿Qué se hizo?' });
    txt.value = a.texto;
    txt.addEventListener('input', () => { a.texto = txt.value; marcar(); });
    const item = items.find((x) => x.codigo_item === a.codigo_item);
    const btnItem = h('button', { class: 'item-actual' + (a.codigo_item ? '' : ' vacio-item'), type: 'button',
      onclick: () => abrirSelectorItem(items, a.codigo_item, (x) => { a.codigo_item = x.codigo_item; pintarActividades(); marcar(); }) },
      a.codigo_item
        ? [h('span', { class: 'codigo' }, a.codigo_item), h('span', { class: 'desc' }, item ? item.descripcion : 'Ítem que ya no está en la lista'), h('span', { class: 'unidad' }, item ? item.unidad || '' : '')]
        : 'Elegir ítem contractual');
    const quitar = () => {
      const conDatos = a.texto.trim() || a.codigo_item || a.fotos.length;
      if (conDatos && !window.confirm(`¿Quitar la actividad ${i + 1}?`)) return;
      const quitadas = a.fotos.map((f) => f.foto_id);
      reporte.actividades.splice(i, 1);
      soltarUrls(a.actividad_id);
      quitadas.forEach((id) => fotos.quitar(id));
      pintarActividades(); marcar();
    };
    return h('section', { class: 'actividad' },
      h('div', { class: 'actividad-cab' }, h('h3', null, `Actividad ${i + 1}`),
        h('button', { class: 'secundario pequeno', type: 'button', onclick: quitar }, 'Quitar')),
      txt, btnItem,
      seccionFotos(a));
  };
  function pintarActividades() {
    soltarTodas();
    contAct.replaceChildren(...reporte.actividades.map(tarjeta));
    btnAgregar.disabled = reporte.actividades.length >= LIMITES.actividades;
    btnAgregar.textContent = reporte.actividades.length >= LIMITES.actividades ? `Máximo ${LIMITES.actividades} actividades` : 'Agregar actividad';
  }
  pintarActividades(); actualizarTotal();

  const revision = h('div', { id: 'revision' });
  function actualizarRevision() {
    const faltas = validarParaEnvio(reporte, cat);
    revision.replaceChildren(faltas.length
      ? nota('Para poder enviar este reporte falta:', 'aviso', h('ul', { class: 'faltas' }, faltas.map((t) => h('li', null, t))))
      : nota('Listo para enviar. El botón de enviar se activa en el siguiente paso.', 'ok'));
  }
  actualizarRevision();

  const eliminar = async () => {
    if (!window.confirm('¿Eliminar este borrador? No se puede recuperar.')) return;
    sucio = false; clearTimeout(temporizador);
    await terminar(async () => { await borrar(reporte); await salir(false); });
  };

  raiz.replaceChildren(
    cabecera(`${reporte.sede_id}${sede ? `: ${sede.nombre}` : ''}`, h('button', { onclick: () => terminar(() => salir(true)) }, 'Guardar y salir')),
    h('main', { class: 'contenido' },
      h('div', { class: 'resumen' }, h('div', null, h('div', { class: 'estado' }, formatearFecha(reporte.fecha)), estadoGuardado)),
      h('section', { class: 'bloque' }, h('h2', null, 'Clima'), chips),
      h('section', { class: 'bloque' }, h('h2', null, 'Personal por cargo'), ...cat.cargos.map(filaCargo), total),
      h('section', { class: 'bloque' }, h('h2', null, 'Observaciones'), obs, contObs),
      h('h2', { class: 'titulo-seccion' }, 'Actividades'),
      contAct, btnAgregar, revision,
      h('button', { class: 'peligro', type: 'button', onclick: eliminar }, 'Eliminar borrador')));
}
