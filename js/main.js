const formCita = document.getElementById('form-cita');
const fechaCita = document.getElementById('fecha');
const selectorServicio = document.getElementById('servicio');
const panelServicio = document.getElementById('detalle-servicio');
const tituloServicio = document.getElementById('detalle-servicio-titulo');
const descripcionServicio = document.getElementById('detalle-servicio-descripcion');
const botonCitaServicio = document.getElementById('detalle-servicio-cita');
const secciones = Array.from(document.querySelectorAll('main > section[id]'));
const menuMas = document.getElementById('mobile-more-menu');
const botonMenuMas = document.querySelector('.mobile-more-button');
const navbar = document.getElementById('app-navbar');
const footer = document.getElementById('app-footer');
const mensajeAcceso = document.getElementById('mensaje-acceso');
const modoDemoLiveServer = window.location.protocol === 'file:'
  || window.location.port !== '5001';
const claveReparacionesDemo = 'zapafix.reparaciones.demo';
let autenticado = false;
let tokenCSRF = '';

async function fetchProtegido(url, opciones) {
  const configuracion = Object.assign({}, opciones || {});
  const metodo = (configuracion.method || 'GET').toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(metodo)) {
    if (!tokenCSRF) {
      const respuestaToken = await fetch('/api/csrf-token');
      const datosToken = await respuestaToken.json();
      if (!respuestaToken.ok || !datosToken.ok || !datosToken.csrf_token) {
        throw new Error(datosToken.mensaje || 'No se pudo iniciar la protección de seguridad.');
      }
      tokenCSRF = datosToken.csrf_token;
    }

    const encabezados = new Headers(configuracion.headers || {});
    encabezados.set('X-CSRF-Token', tokenCSRF);
    configuracion.headers = encabezados;
  }

  const respuesta = await fetch(url, configuracion);
  const nuevoToken = respuesta.headers.get('X-CSRF-Token');
  if (nuevoToken) {
    tokenCSRF = nuevoToken;
  }
  return respuesta;
}

function mostrarSeccion(id, actualizarHistorial) {
  if (!autenticado) {
    id = 'acceso';
  } else if (id === 'acceso') {
    id = 'inicio';
  }

  const seccionActiva = secciones.find(function(seccion) {
    return seccion.id === id;
  });

  if (!seccionActiva) {
    return;
  }

  secciones.forEach(function(seccion) {
    seccion.hidden = seccion !== seccionActiva;
  });
  navbar.hidden = !autenticado;
  footer.hidden = !autenticado;
  document.body.classList.toggle('sin-sesion', !autenticado);

  document.querySelectorAll('.nav-links a[href^="#"], .mobile-nav a[href^="#"], .mobile-more-menu a[href^="#"]').forEach(function(enlace) {
    if (enlace.getAttribute('href') === '#' + id) {
      enlace.setAttribute('aria-current', 'page');
    } else {
      enlace.removeAttribute('aria-current');
    }
  });
  if (id === 'como-funciona' || id === 'contacto') {
    botonMenuMas.setAttribute('aria-current', 'page');
  } else {
    botonMenuMas.removeAttribute('aria-current');
  }

  if (actualizarHistorial && window.location.hash !== '#' + id) {
    window.history.pushState(null, '', '#' + id);
  }

  window.scrollTo({ top: 0, behavior: 'auto' });
  if (id === 'mis-reparaciones') {
    cargarMisReparaciones();
    cargarMisPedidos();
  }
  if (id === 'pago') {
    renderizarPago();
  }
}

document.addEventListener('click', function(e) {
  if (!(e.target instanceof Element)) {
    return;
  }
  const enlace = e.target.closest('a[href^="#"]');
  if (!enlace) {
    return;
  }

  const id = decodeURIComponent(enlace.getAttribute('href').slice(1));
  if (!secciones.some(function(seccion) { return seccion.id === id; })) {
    return;
  }

  e.preventDefault();
  mostrarSeccion(id, true);
  menuMas.hidden = true;
  botonMenuMas.setAttribute('aria-expanded', 'false');
});

botonMenuMas.addEventListener('click', function() {
  menuMas.hidden = !menuMas.hidden;
  botonMenuMas.setAttribute('aria-expanded', String(!menuMas.hidden));
});

window.addEventListener('popstate', function() {
  mostrarSeccion(window.location.hash.slice(1) || 'inicio', false);
  menuMas.hidden = true;
  botonMenuMas.setAttribute('aria-expanded', 'false');
});

function mostrarVistaAcceso(vista) {
  const formularios = {
    login: 'form-login',
    registro: 'form-registro',
    recuperar: 'form-recuperar',
    restablecer: 'form-restablecer'
  };
  const formularioActivo = document.getElementById(formularios[vista] || formularios.login);
  document.querySelectorAll('[data-auth-form]').forEach(function(formulario) {
    formulario.hidden = formulario !== formularioActivo;
  });
  mensajeAcceso.textContent = '';
  mensajeAcceso.className = 'auth-message';
}

document.querySelectorAll('[data-auth-view]').forEach(function(boton) {
  boton.addEventListener('click', function() {
    mostrarVistaAcceso(this.dataset.authView);
  });
});

function mostrarMensajeAcceso(texto, tipo) {
  mensajeAcceso.textContent = texto;
  mensajeAcceso.className = 'auth-message ' + tipo;
}

async function enviarFormularioAcceso(formulario, url, datosExtra, alCompletar) {
  const boton = formulario.querySelector('button[type="submit"]');
  const textoOriginal = boton.textContent;
  const datos = Object.fromEntries(new FormData(formulario).entries());
  Object.assign(datos, datosExtra || {});
  mostrarMensajeAcceso('', '');
  boton.disabled = true;
  boton.textContent = 'Procesando...';

  try {
    const respuesta = await fetchProtegido(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(datos)
    });
    const resultado = await respuesta.json();
    if (!respuesta.ok || !resultado.ok) {
      mostrarMensajeAcceso(resultado.mensaje || 'No se pudo completar la solicitud. Intentá de nuevo.', 'error');
      return;
    }
    alCompletar(resultado);
  } catch {
    mostrarMensajeAcceso('No se pudo conectar con el servidor. Intentá de nuevo.', 'error');
  } finally {
    boton.disabled = false;
    boton.textContent = textoOriginal;
  }
}

function activarSesion(usuario) {
  autenticado = true;
  const nombre = document.getElementById('nombre');
  if (nombre && usuario.nombre) {
    nombre.value = usuario.nombre;
  }
  mostrarSeccion('inicio', true);
  window.history.replaceState(null, '', '#inicio');
}

async function cargarMisReparaciones() {
  const lista = document.getElementById('lista-reparaciones');
  lista.replaceChildren();
  const estado = document.createElement('p');
  estado.className = 'estado-reparaciones';
  estado.textContent = 'Cargando tus solicitudes…';
  lista.append(estado);

  try {
    if (modoDemoLiveServer) {
      mostrarReparaciones(leerReparacionesDemo());
      return;
    }

    const respuesta = await fetch('/api/mis-reparaciones');
    const resultado = await respuesta.json();
    if (!respuesta.ok || !resultado.ok) {
      throw new Error(resultado.mensaje || 'No se pudieron cargar tus solicitudes.');
    }
    mostrarReparaciones(resultado.reparaciones);
  } catch (error) {
    lista.replaceChildren();
    const fallo = document.createElement('p');
    fallo.className = 'estado-reparaciones';
    fallo.textContent = error.message || 'No se pudieron cargar tus solicitudes. Intentá de nuevo.';
    lista.append(fallo);
  }
}

function mostrarEstadoPedidos(texto) {
  const lista = document.getElementById('lista-pedidos');
  lista.replaceChildren();
  const estado = document.createElement('p');
  estado.className = 'estado-reparaciones';
  estado.textContent = texto;
  lista.append(estado);
}

async function cargarMisPedidos() {
  mostrarEstadoPedidos('Cargando tus compras…');
  if (modoDemoLiveServer) {
    mostrarEstadoPedidos('Tus compras se muestran al abrir la página desde el servidor de ZapaFix.');
    return;
  }

  try {
    const respuesta = await fetch('/api/mis-pedidos');
    const resultado = await respuesta.json();
    if (!respuesta.ok || !resultado.ok) {
      throw new Error(resultado.mensaje || 'No se pudieron cargar tus compras.');
    }
    if (resultado.pedidos.length === 0) {
      mostrarEstadoPedidos('Todavía no tenés compras. Agregá servicios al carrito y pagá para ver tu comprobante aquí.');
      return;
    }

    const lista = document.getElementById('lista-pedidos');
    lista.replaceChildren();
    resultado.pedidos.forEach(function(pedido) {
      const tarjeta = document.createElement('article');
      tarjeta.className = 'reparacion-item';

      const cabecera = document.createElement('div');
      cabecera.className = 'reparacion-cabecera';
      const titulo = document.createElement('h3');
      titulo.textContent = pedido.factura ? 'Comprobante ' + pedido.factura : 'Pedido sin comprobante';
      const total = document.createElement('span');
      total.className = 'reparacion-total';
      total.textContent = formatoColones(pedido.total);
      cabecera.append(titulo, total);

      const detalle = document.createElement('p');
      detalle.textContent = pedido.fecha + ' · ' + pedido.estado +
        (pedido.metodo_pago ? ' · ' + pedido.metodo_pago : '');
      tarjeta.append(cabecera, detalle);

      if (pedido.factura_url) {
        const enlace = document.createElement('a');
        enlace.className = 'btn-factura';
        enlace.href = pedido.factura_url;
        enlace.textContent = 'Ver comprobante';
        tarjeta.append(enlace);
      }
      lista.append(tarjeta);
    });
  } catch (error) {
    mostrarEstadoPedidos(error.message || 'No se pudieron cargar tus compras. Intentá de nuevo.');
  }
}

function leerReparacionesDemo() {
  const guardadas = localStorage.getItem(claveReparacionesDemo);
  if (!guardadas) {
    return [];
  }

  const reparaciones = JSON.parse(guardadas);
  if (!Array.isArray(reparaciones) || reparaciones.some(function(reparacion) {
    return !reparacion || typeof reparacion.servicio !== 'string' ||
      typeof reparacion.fecha !== 'string' ||
      (reparacion.nombre !== undefined && typeof reparacion.nombre !== 'string');
  })) {
    throw new Error('No se pudieron leer las solicitudes guardadas en este navegador.');
  }
  return reparaciones;
}

function mostrarReparaciones(reparaciones) {
  const lista = document.getElementById('lista-reparaciones');
  lista.replaceChildren();
  if (reparaciones.length === 0) {
    const vacio = document.createElement('p');
    vacio.className = 'estado-reparaciones';
    vacio.textContent = 'Todavía no tenés solicitudes de cita. Cuando agendés una, aparecerá aquí.';
    lista.append(vacio);
    return;
  }

  reparaciones.forEach(function(reparacion) {
    const tarjeta = document.createElement('article');
    tarjeta.className = 'reparacion-item';
    const titulo = document.createElement('h3');
    titulo.textContent = reparacion.servicio;
    const fecha = document.createElement('p');
    fecha.textContent = 'Fecha preferida: ' + formatearFecha(reparacion.fecha);
    tarjeta.append(titulo);
    if (reparacion.nombre) {
      const nombre = document.createElement('p');
      nombre.textContent = 'A nombre de: ' + reparacion.nombre;
      tarjeta.append(nombre);
    }
    tarjeta.append(fecha);
    lista.append(tarjeta);
  });
}

document.getElementById('form-login').addEventListener('submit', function(e) {
  e.preventDefault();
  if (modoDemoLiveServer) {
    activarSesion({ nombre: 'Cliente' });
    return;
  }
  enviarFormularioAcceso(this, '/api/login', null, function(resultado) {
    activarSesion(resultado.usuario);
  });
});

document.getElementById('form-registro').addEventListener('submit', function(e) {
  e.preventDefault();
  enviarFormularioAcceso(this, '/api/registro', null, function(resultado) {
    activarSesion(resultado.usuario);
  });
});

document.getElementById('form-recuperar').addEventListener('submit', function(e) {
  e.preventDefault();
  enviarFormularioAcceso(this, '/api/recuperacion', null, function(resultado) {
    mostrarMensajeAcceso(resultado.mensaje, 'ok');
  });
});

document.getElementById('form-restablecer').addEventListener('submit', function(e) {
  e.preventDefault();
  const token = new URLSearchParams(window.location.search).get('token');
  enviarFormularioAcceso(this, '/api/restablecer', { token: token }, function(resultado) {
    window.history.replaceState(null, '', '#acceso');
    mostrarVistaAcceso('login');
    mostrarMensajeAcceso(resultado.mensaje, 'ok');
  });
});

document.querySelectorAll('[data-cerrar-sesion]').forEach(function(boton) {
  boton.addEventListener('click', async function() {
    if (modoDemoLiveServer) {
      autenticado = false;
      window.history.replaceState(null, '', '#acceso');
      mostrarSeccion('acceso', false);
      mostrarVistaAcceso('login');
      return;
    }
    try {
      const respuesta = await fetchProtegido('/api/logout', { method: 'POST' });
      if (!respuesta.ok) {
        throw new Error('No se pudo cerrar la sesión.');
      }
      autenticado = false;
      window.history.replaceState(null, '', '#acceso');
      mostrarSeccion('acceso', false);
      mostrarVistaAcceso('login');
    } catch (error) {
      window.alert(error.message || 'No se pudo cerrar la sesión. Intentá de nuevo.');
    }
  });
});

async function iniciarAplicacion() {
  mostrarSeccion('acceso', false);
  const token = new URLSearchParams(window.location.search).get('token');
  if (token) {
    mostrarVistaAcceso('restablecer');
  }
  if (modoDemoLiveServer) {
    mostrarVistaAcceso('login');
    return;
  }

  try {
    const respuesta = await fetch('/api/sesion');
    if (!respuesta.ok) {
      throw new Error('No se pudo verificar la sesión.');
    }
    const resultado = await respuesta.json();
    if (resultado.autenticado) {
      autenticado = true;
      const seccionInicial = window.location.hash.slice(1);
      const destino = secciones.some(function(seccion) { return seccion.id === seccionInicial; }) && seccionInicial !== 'acceso'
        ? seccionInicial
        : 'inicio';
      mostrarSeccion(destino, false);
      const nombre = document.getElementById('nombre');
      if (nombre && resultado.usuario.nombre) {
        nombre.value = resultado.usuario.nombre;
      }
      window.history.replaceState(null, '', '#' + destino);
    } else if (!token) {
      mostrarVistaAcceso('login');
    }
  } catch {
    mostrarMensajeAcceso('No se pudo verificar la sesión con el servidor. Revisá que la página esté abierta desde la aplicación.', 'error');
  }
}

iniciarAplicacion();

document.querySelectorAll('.btn-servicio').forEach(function(boton) {
  boton.addEventListener('click', function() {
    const servicio = this.dataset.servicio;
    selectorServicio.value = servicio;
    tituloServicio.textContent = servicio;
    descripcionServicio.textContent = this.dataset.descripcion;
    botonCitaServicio.dataset.servicio = servicio;
    panelServicio.hidden = false;
    panelServicio.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
});

botonCitaServicio.addEventListener('click', function() {
  selectorServicio.value = this.dataset.servicio;
});

// Los botones "Agendar…" de Trabajos realizados dejan elegido su servicio en el formulario.
document.querySelectorAll('[data-servicio-cita]').forEach(function(enlace) {
  enlace.addEventListener('click', function() {
    selectorServicio.value = this.dataset.servicioCita;
  });
});

const claveCarrito = 'zapafix.carrito';
const panelCarrito = document.getElementById('carrito-panel');
const fondoCarrito = document.querySelector('.carrito-fondo');
const listaCarrito = document.getElementById('carrito-lista');
const totalCarrito = document.getElementById('carrito-total');
let carrito = [];

try {
  carrito = JSON.parse(localStorage.getItem(claveCarrito) || '[]');
} catch {
  carrito = [];
}

if (!Array.isArray(carrito)) {
  carrito = [];
}

function guardarCarrito() {
  localStorage.setItem(claveCarrito, JSON.stringify(carrito));
  renderizarCarrito();
}

function formatoColones(valor) {
  // Mismo formato que la portada, el logo y el comprobante: ₡7,000
  return '₡' + Number(valor).toLocaleString('en-US');
}

function renderizarCarrito() {
  listaCarrito.replaceChildren();
  let cantidadTotal = 0;
  let total = 0;

  if (carrito.length === 0) {
    const vacio = document.createElement('p');
    vacio.className = 'carrito-vacio';
    vacio.textContent = 'Tu carrito está vacío.';
    listaCarrito.append(vacio);
  } else {
    carrito.forEach(function(item, indice) {
      cantidadTotal += item.cantidad;
      total += item.precio * item.cantidad;

      const fila = document.createElement('article');
      fila.className = 'carrito-item';

      const informacion = document.createElement('div');
      const titulo = document.createElement('h3');
      titulo.textContent = item.nombre;
      const precio = document.createElement('p');
      precio.className = 'carrito-item-precio';
      precio.textContent = formatoColones(item.precio);
      informacion.append(titulo, precio);

      const eliminar = document.createElement('button');
      eliminar.type = 'button';
      eliminar.className = 'carrito-cerrar';
      eliminar.textContent = '×';
      eliminar.setAttribute('aria-label', 'Eliminar ' + item.nombre);
      eliminar.addEventListener('click', function() {
        carrito.splice(indice, 1);
        guardarCarrito();
      });

      const cantidad = document.createElement('div');
      cantidad.className = 'carrito-cantidad';
      const quitar = document.createElement('button');
      quitar.type = 'button';
      quitar.textContent = '−';
      quitar.setAttribute('aria-label', 'Reducir cantidad');
      quitar.addEventListener('click', function() {
        item.cantidad -= 1;
        if (item.cantidad <= 0) {
          carrito.splice(indice, 1);
        }
        guardarCarrito();
      });
      const numero = document.createElement('span');
      numero.textContent = item.cantidad;
      const agregar = document.createElement('button');
      agregar.type = 'button';
      agregar.textContent = '+';
      agregar.setAttribute('aria-label', 'Aumentar cantidad');
      agregar.addEventListener('click', function() {
        item.cantidad += 1;
        guardarCarrito();
      });
      cantidad.append(quitar, numero, agregar);

      fila.append(informacion, eliminar, cantidad);
      listaCarrito.append(fila);
    });
  }

  totalCarrito.textContent = formatoColones(total);
  document.querySelectorAll('[data-contador-carrito]').forEach(function(contador) {
    contador.textContent = cantidadTotal;
  });
  document.getElementById('btn-finalizar-compra').disabled = carrito.length === 0;
}

function abrirCarrito() {
  panelCarrito.classList.add('abierto');
  panelCarrito.setAttribute('aria-hidden', 'false');
  fondoCarrito.hidden = false;
}

function cerrarCarrito() {
  panelCarrito.classList.remove('abierto');
  panelCarrito.setAttribute('aria-hidden', 'true');
  fondoCarrito.hidden = true;
}

document.querySelectorAll('[data-agregar-carrito]').forEach(function(boton) {
  boton.addEventListener('click', function() {
    const nombre = this.dataset.agregarCarrito;
    const precio = Number(this.dataset.precio);
    const existente = carrito.find(function(item) {
      return item.nombre === nombre;
    });
    if (existente) {
      existente.cantidad += 1;
    } else {
      carrito.push({ nombre: nombre, precio: precio, cantidad: 1 });
    }
    guardarCarrito();
    abrirCarrito();
  });
});

document.querySelectorAll('[data-abrir-carrito]').forEach(function(boton) {
  boton.addEventListener('click', abrirCarrito);
});
document.querySelectorAll('[data-cerrar-carrito]').forEach(function(boton) {
  boton.addEventListener('click', cerrarCarrito);
});

document.addEventListener('keydown', function(evento) {
  if (evento.key === 'Escape') {
    cerrarCarrito();
  }
});

// El botón "Pagar" del carrito lleva a la pantalla de pago simulado.
document.getElementById('btn-finalizar-compra').addEventListener('click', function() {
  if (carrito.length === 0) {
    return;
  }
  cerrarCarrito();
  mostrarSeccion('pago', true);
});

const formPago = document.getElementById('form-pago');
const resumenPago = document.getElementById('pago-resumen');
const mensajePago = document.getElementById('mensaje-pago');
const botonConfirmarPago = document.getElementById('btn-confirmar-pago');

function renderizarPago() {
  resumenPago.replaceChildren();
  mensajePago.textContent = '';
  mensajePago.className = '';

  if (carrito.length === 0) {
    const vacio = document.createElement('p');
    vacio.className = 'pago-vacio';
    vacio.textContent = 'Tu carrito está vacío. Agregá un servicio para poder pagar.';
    resumenPago.append(vacio);
    botonConfirmarPago.disabled = true;
    return;
  }

  let total = 0;
  carrito.forEach(function(item) {
    const subtotal = item.precio * item.cantidad;
    total += subtotal;
    const linea = document.createElement('div');
    linea.className = 'pago-linea';
    const descripcion = document.createElement('span');
    descripcion.textContent = item.cantidad + ' × ' + item.nombre;
    const monto = document.createElement('span');
    monto.textContent = formatoColones(subtotal);
    linea.append(descripcion, monto);
    resumenPago.append(linea);
  });

  const filaTotal = document.createElement('div');
  filaTotal.className = 'pago-total';
  const etiqueta = document.createElement('span');
  etiqueta.textContent = 'Total a pagar';
  const montoTotal = document.createElement('strong');
  montoTotal.textContent = formatoColones(total);
  filaTotal.append(etiqueta, montoTotal);
  resumenPago.append(filaTotal);
  botonConfirmarPago.disabled = false;
}

formPago.addEventListener('submit', async function(e) {
  e.preventDefault();
  if (carrito.length === 0) {
    renderizarPago();
    return;
  }
  const metodo = formPago.querySelector('input[name="metodo_pago"]:checked');
  if (!metodo) {
    mensajePago.textContent = 'Elegí un método de pago.';
    mensajePago.className = 'error';
    return;
  }
  if (modoDemoLiveServer) {
    mensajePago.textContent = 'El pago necesita el servidor de ZapaFix. Abrí la página con iniciar.bat.';
    mensajePago.className = 'error';
    return;
  }

  const textoOriginal = botonConfirmarPago.textContent;
  botonConfirmarPago.disabled = true;
  botonConfirmarPago.textContent = 'Procesando pago...';
  mensajePago.textContent = '';
  mensajePago.className = '';

  try {
    const respuesta = await fetchProtegido('/api/pedidos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        metodo_pago: metodo.value,
        articulos: carrito.map(function(item) {
          return { servicio: item.nombre, cantidad: item.cantidad };
        })
      })
    });
    const resultado = await respuesta.json();
    if (!respuesta.ok || !resultado.ok) {
      throw new Error(resultado.mensaje || 'No se pudo registrar el pago. Intentá de nuevo.');
    }

    carrito = [];
    localStorage.removeItem(claveCarrito);
    renderizarCarrito();
    formPago.reset();
    mensajePago.textContent = 'Pago registrado. Abriendo tu comprobante ' + resultado.factura + '…';
    mensajePago.className = 'ok';
    window.location.href = resultado.factura_url;
  } catch (error) {
    mensajePago.textContent = error.message || 'No se pudo registrar el pago. Intentá de nuevo.';
    mensajePago.className = 'error';
    botonConfirmarPago.disabled = false;
    botonConfirmarPago.textContent = textoOriginal;
  }
});

renderizarCarrito();

const tamanoMaximoFoto = 10 * 1024 * 1024;
document.querySelectorAll('.foto-input').forEach(function(input) {
  input.addEventListener('change', function() {
    const archivo = this.files && this.files[0];
    if (!archivo) {
      return;
    }

    const figura = this.closest('figure');
    const mensaje = figura.querySelector('.foto-mensaje');
    mensaje.textContent = '';
    if (!archivo.type.startsWith('image/')) {
      mensaje.textContent = 'Elegí un archivo de imagen.';
      this.value = '';
      return;
    }
    if (archivo.size > tamanoMaximoFoto) {
      mensaje.textContent = 'La imagen debe pesar 10 MB o menos.';
      this.value = '';
      return;
    }

    const imagen = figura.querySelector('.foto-seleccionada');
    const marcador = figura.querySelector('.foto-pendiente');
    const boton = figura.querySelector('.btn-foto');
    if (imagen.dataset.url) {
      URL.revokeObjectURL(imagen.dataset.url);
    }

    const url = URL.createObjectURL(archivo);
    imagen.onerror = function() {
      const urlAnterior = this.dataset.url;
      this.onerror = null;
      this.removeAttribute('src');
      this.hidden = true;
      delete this.dataset.url;
      marcador.hidden = false;
      boton.textContent = 'Agregar foto';
      mensaje.textContent = 'No se pudo abrir la imagen. Probá con otro archivo.';
      input.value = '';
      if (urlAnterior) {
        URL.revokeObjectURL(urlAnterior);
      }
    };
    imagen.src = url;
    imagen.dataset.url = url;
    imagen.alt = figura.closest('.trabajo').querySelector('h3').textContent + ': ' +
      figura.querySelector('figcaption').textContent.toLowerCase();
    imagen.hidden = false;
    marcador.hidden = true;
    boton.textContent = 'Cambiar foto';
    mensaje.textContent = 'Vista previa lista. No se guarda al recargar la página.';
  });
});

function fechaLocalISO() {
  const hoy = new Date();
  const zonaLocal = new Date(hoy.getTime() - hoy.getTimezoneOffset() * 60000);
  return zonaLocal.toISOString().slice(0, 10);
}

fechaCita.min = fechaLocalISO();

formCita.addEventListener('submit', async function(e) {
  e.preventDefault();

  const datos = {
    nombre: document.getElementById('nombre').value.trim(),
    whatsapp: document.getElementById('whatsapp').value.trim(),
    servicio: document.getElementById('servicio').value,
    fecha: fechaCita.value
  };
  const mensaje = document.getElementById('mensaje-form');
  const boton = formCita.querySelector('button[type="submit"]');
  const textoOriginal = boton.textContent;

  mensaje.textContent = '';
  mensaje.className = '';
  boton.disabled = true;
  boton.textContent = 'Enviando...';

  try {
    if (modoDemoLiveServer) {
      const reparaciones = leerReparacionesDemo();
      reparaciones.unshift({
        nombre: datos.nombre,
        servicio: datos.servicio,
        fecha: datos.fecha
      });
      localStorage.setItem(claveReparacionesDemo, JSON.stringify(reparaciones));
      mensaje.textContent = 'Solicitud de prueba guardada en este navegador; no se envió al negocio.';
      mensaje.className = 'ok';
      formCita.reset();
      fechaCita.min = fechaLocalISO();
      await cargarMisReparaciones();
      return;
    }

    const res = await fetchProtegido('/api/cita', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(datos)
    });
    const data = await res.json();

    if (!res.ok || !data.ok) {
      mensaje.textContent = '⚠️ ' + (data.mensaje || 'No se pudo agendar la cita. Revisá los datos e intentá de nuevo.');
      mensaje.className = 'error';
      return;
    }

    mensaje.textContent = '✅ ' + data.mensaje;
    mensaje.className = 'ok';
    formCita.reset();
    fechaCita.min = fechaLocalISO();
    // Actualiza "Mis reparaciones" para que la nueva cita aparezca sin recargar.
    await cargarMisReparaciones();
  } catch (error) {
    // Error de conexión: avisar claramente y conservar los datos para reintentar.
    mensaje.textContent = '⚠️ No se pudo conectar con el servidor. Tu cita no se guardó; revisá que ZapaFix esté abierto e intentá de nuevo.';
    mensaje.className = 'error';
  } finally {
    boton.disabled = false;
    boton.textContent = textoOriginal;
  }
});

// Muestra la fecha de la cita en español (ej.: viernes, 6 de noviembre de 2026).
// Acepta "2026-11-06" o el formato HTTP que envía Flask ("Fri, 06 Nov 2026 00:00:00 GMT").
function formatearFecha(valor) {
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(valor) ? new Date(valor + 'T00:00:00Z') : new Date(valor);
  if (Number.isNaN(fecha.getTime())) {
    return valor;
  }
  return fecha.toLocaleDateString('es-CR', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}
