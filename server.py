from email.message import EmailMessage
from contextlib import contextmanager
from functools import wraps
import hashlib
import os
import re
import secrets
import smtplib
import ssl
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote
from uuid import uuid4

from flask import Flask, abort, jsonify, redirect, render_template, request, send_from_directory, session
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
import pyodbc
from werkzeug.security import check_password_hash, generate_password_hash

def cargar_archivo_env(ruta=Path(__file__).with_name('.env')):
    """Lee las variables del archivo .env (si existe) sin pisar las que ya estén definidas."""
    if not ruta.is_file():
        return
    for linea in ruta.read_text(encoding='utf-8-sig').splitlines():
        linea = linea.strip()
        if not linea or linea.startswith('#') or '=' not in linea:
            continue
        nombre, valor = linea.split('=', 1)
        nombre = nombre.strip()
        valor = valor.strip()
        if len(valor) >= 2 and valor[0] == valor[-1] and valor[0] in '"\'':
            valor = valor[1:-1]
        os.environ.setdefault(nombre, valor)


cargar_archivo_env()

app = Flask(__name__, template_folder='.', static_folder=None)
limiter = Limiter(
    key_func=get_remote_address,
    app=app,
    storage_uri='memory://'
)


@app.errorhandler(429)
def solicitud_demasiado_frecuente(error):
    return jsonify({
        'ok': False,
        'mensaje': 'Demasiados intentos. Esperá un momento antes de volver a probar.'
    }), 429


def cargar_clave_secreta():
    clave_configurada = os.environ.get('ZAPAFIX_SECRET_KEY')
    if clave_configurada:
        if len(clave_configurada.encode('utf-8')) < 32:
            raise RuntimeError('ZAPAFIX_SECRET_KEY debe tener al menos 32 bytes.')
        return clave_configurada

    carpeta_datos = Path(os.environ.get('LOCALAPPDATA', Path.home() / 'AppData' / 'Local'))
    archivo_clave = carpeta_datos / 'ZapaFix' / 'session-key'
    try:
        archivo_clave.parent.mkdir(parents=True, exist_ok=True)
        try:
            with archivo_clave.open('x', encoding='ascii') as archivo:
                archivo.write(secrets.token_hex(32))
        except FileExistsError:
            pass
        clave = archivo_clave.read_text(encoding='ascii').strip()
    except OSError as error:
        raise RuntimeError(
            f'No se pudo leer o guardar la clave de sesión en {archivo_clave}.'
        ) from error

    if len(clave) != 64:
        raise RuntimeError(
            f'La clave de sesión en {archivo_clave} no es válida; no la borres mientras haya sesiones activas.'
        )
    return clave


app.secret_key = cargar_clave_secreta()
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE='Lax',
    SESSION_COOKIE_SECURE=os.environ.get('ZAPAFIX_COOKIE_SECURE', '').lower() == 'true',
    TEMPLATES_AUTO_RELOAD=True
)


@app.after_request
def evitar_cache_durante_desarrollo(respuesta):
    respuesta.headers['Cache-Control'] = 'no-store'
    respuesta.headers['X-Content-Type-Options'] = 'nosniff'
    respuesta.headers['X-Frame-Options'] = 'DENY'
    respuesta.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    respuesta.headers['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=()'
    token_csrf = session.get('csrf_token')
    if token_csrf:
        respuesta.headers['X-CSRF-Token'] = token_csrf
    return respuesta


@app.before_request
def validar_token_csrf():
    if request.method not in {'POST', 'PUT', 'PATCH', 'DELETE'}:
        return None

    token_sesion = session.get('csrf_token')
    token_solicitud = request.headers.get('X-CSRF-Token', '')
    if not token_sesion or not token_solicitud or not secrets.compare_digest(token_sesion, token_solicitud):
        return jsonify({
            'ok': False,
            'mensaje': 'La sesión de seguridad venció. Recargá la página e intentá de nuevo.'
        }), 400
    return None


# La cadena de conexión se define en el archivo .env (ver .env.example).
SQLSERVER_CONNECTION = os.environ.get('ZAPAFIX_SQLSERVER_CONNECTION', '')
# Número de WhatsApp del negocio para los botones de la página (solo dígitos, con código de país).
WHATSAPP_NEGOCIO = re.sub(r'\D', '', os.environ.get('ZAPAFIX_WHATSAPP', '')) or '50600000000'
EMAIL_PATTERN = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')
SERVICIOS_CARRITO = {
    'Costura': 7000,
    'Pegado de suela': 7000,
    'Cambio de tacón': 7000,
    'Limpieza': 7000
}
# Pago simulado: solo se guarda el método elegido, nunca datos bancarios.
METODOS_PAGO = {
    'sinpe': 'SINPE Móvil',
    'efectivo': 'Efectivo contra entrega'
}
ESTADO_PAGADO = 'Pagado'
DIAS_GARANTIA = 30
# Costa Rica usa UTC-6 todo el año (sin horario de verano).
ZONA_COSTA_RICA = timezone(timedelta(hours=-6))
MESES = (
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
    'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
)
PEDIDO_ID_PATTERN = re.compile(r'^[0-9a-f]{32}$')


@contextmanager
def conectar_db():
    if not SQLSERVER_CONNECTION:
        raise RuntimeError(
            'Configurá la variable ZAPAFIX_SQLSERVER_CONNECTION antes de iniciar Flask.'
        )
    conexion = pyodbc.connect(SQLSERVER_CONNECTION)
    try:
        yield conexion
        conexion.commit()
    finally:
        conexion.close()


def fila_como_dict(cursor):
    fila = cursor.fetchone()
    if fila is None:
        return None
    return dict(zip((columna[0] for columna in cursor.description), fila))


@app.errorhandler(pyodbc.Error)
def error_sql_server(error):
    app.logger.exception('Error al comunicarse con SQL Server: %s', error)
    return jsonify({
        'ok': False,
        'mensaje': 'No se pudo conectar con SQL Server. Verificá la instancia, el controlador ODBC y la base ZapaFix.'
    }), 503


def usuario_requerido(funcion):
    @wraps(funcion)
    def envoltura(*args, **kwargs):
        if not session.get('usuario_id'):
            return jsonify({'ok': False, 'mensaje': 'Iniciá sesión para continuar.'}), 401
        return funcion(*args, **kwargs)
    return envoltura


def hora_costa_rica(fecha_utc):
    """Convierte una fecha UTC guardada en SQL Server (sin zona) a hora de Costa Rica."""
    return fecha_utc.replace(tzinfo=timezone.utc).astimezone(ZONA_COSTA_RICA)


def fecha_en_texto(fecha):
    return f'{fecha.day} de {MESES[fecha.month - 1]} de {fecha.year}'


def fecha_corta(fecha):
    return fecha.strftime('%d/%m/%Y')


def formato_colones(monto):
    return f'₡{monto:,}'


def numero_factura(numero):
    return f'ZF-{numero:04d}'


def email_valido(email):
    return isinstance(email, str) and len(email) <= 254 and EMAIL_PATTERN.fullmatch(email) is not None


def hash_token(token):
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


def enviar_correo_recuperacion(email, enlace):
    configuracion = {
        'host': os.environ.get('SMTP_HOST'),
        'usuario': os.environ.get('SMTP_USER'),
        'password': os.environ.get('SMTP_PASSWORD'),
        'remitente': os.environ.get('SMTP_FROM')
    }
    if not all(configuracion.values()):
        raise RuntimeError('Falta configurar SMTP_HOST, SMTP_USER, SMTP_PASSWORD y SMTP_FROM.')

    try:
        puerto = int(os.environ.get('SMTP_PORT', '587'))
    except ValueError as error:
        raise RuntimeError('SMTP_PORT debe ser un número válido.') from error

    mensaje = EmailMessage()
    mensaje['Subject'] = 'Restablecé tu contraseña de ZapaFix'
    mensaje['From'] = configuracion['remitente']
    mensaje['To'] = email
    mensaje.set_content(
        'Recibimos una solicitud para cambiar la contraseña de tu cuenta ZapaFix.\n\n'
        f'Usá este enlace dentro de los próximos 30 minutos:\n{enlace}\n\n'
        'Si no solicitaste el cambio, podés ignorar este correo.'
    )

    contexto = ssl.create_default_context()
    with smtplib.SMTP(configuracion['host'], puerto, timeout=15) as servidor:
        servidor.ehlo()
        servidor.starttls(context=contexto)
        servidor.ehlo()
        servidor.login(configuracion['usuario'], configuracion['password'])
        servidor.send_message(mensaje)

@app.route('/')
def index():
    return render_template('index.html', whatsapp=WHATSAPP_NEGOCIO)


@app.route('/css/<path:filename>')
def servir_css(filename):
    return send_from_directory(os.path.join(app.root_path, 'css'), filename)


@app.route('/js/<path:filename>')
def servir_javascript(filename):
    return send_from_directory(os.path.join(app.root_path, 'js'), filename)


@app.route('/imagen/<path:filename>')
def servir_imagen(filename):
    return send_from_directory(os.path.join(app.root_path, 'imagen'), filename)


@app.route('/video/<path:filename>')
def servir_video(filename):
    return send_from_directory(os.path.join(app.root_path, 'video'), filename)


@app.route('/api/sesion')
def consultar_sesion():
    if not session.get('usuario_id'):
        return jsonify({'ok': True, 'autenticado': False})
    return jsonify({
        'ok': True,
        'autenticado': True,
        'usuario': {
            'nombre': session.get('usuario_nombre', ''),
            'email': session.get('usuario_email', '')
        }
    })


@app.route('/api/csrf-token')
def obtener_token_csrf():
    token_csrf = session.get('csrf_token')
    if not token_csrf:
        token_csrf = secrets.token_urlsafe(32)
        session['csrf_token'] = token_csrf
    return jsonify({'ok': True, 'csrf_token': token_csrf})


@app.route('/api/health')
def comprobar_estado():
    with conectar_db() as conexion:
        conexion.cursor().execute('SELECT 1')
    return jsonify({'ok': True})


@app.route('/api/registro', methods=['POST'])
def registrar_usuario():
    datos = request.get_json(silent=True)
    if not isinstance(datos, dict):
        return jsonify({'ok': False, 'mensaje': 'Ingresá los datos de tu cuenta.'}), 400

    nombre = datos.get('nombre')
    email = datos.get('email')
    password = datos.get('password')
    if not isinstance(nombre, str) or not isinstance(email, str) or not isinstance(password, str):
        return jsonify({'ok': False, 'mensaje': 'Completá todos los campos.'}), 400

    nombre = nombre.strip()
    email = email.strip().lower()
    if not nombre or len(nombre) > 100:
        return jsonify({'ok': False, 'mensaje': 'Ingresá un nombre válido (máximo 100 caracteres).'}), 400
    if not email_valido(email):
        return jsonify({'ok': False, 'mensaje': 'Ingresá un correo electrónico válido.'}), 400
    if len(password) < 8 or len(password) > 128:
        return jsonify({'ok': False, 'mensaje': 'La contraseña debe tener entre 8 y 128 caracteres.'}), 400

    try:
        with conectar_db() as conexion:
            cursor = conexion.cursor()
            cursor.execute(
                'INSERT INTO dbo.usuarios (nombre, email, password_hash) '
                'OUTPUT INSERTED.id VALUES (?, ?, ?)',
                (nombre, email, generate_password_hash(password))
            )
            usuario_id = cursor.fetchone()[0]
    except pyodbc.IntegrityError as error:
        if '2627' not in str(error) and '2601' not in str(error):
            raise
        return jsonify({'ok': False, 'mensaje': 'Ya existe una cuenta con ese correo.'}), 409

    session.clear()
    session['csrf_token'] = secrets.token_urlsafe(32)
    session['usuario_id'] = usuario_id
    session['usuario_nombre'] = nombre
    session['usuario_email'] = email
    return jsonify({'ok': True, 'usuario': {'nombre': nombre, 'email': email}})


@app.route('/api/login', methods=['POST'])
@limiter.limit('5 per minute')
def iniciar_sesion():
    datos = request.get_json(silent=True)
    if not isinstance(datos, dict):
        return jsonify({'ok': False, 'mensaje': 'Ingresá tu correo y contraseña.'}), 400

    email = datos.get('email')
    password = datos.get('password')
    if not isinstance(email, str) or not isinstance(password, str):
        return jsonify({'ok': False, 'mensaje': 'Ingresá tu correo y contraseña.'}), 400

    email = email.strip().lower()
    with conectar_db() as conexion:
        cursor = conexion.cursor()
        cursor.execute(
            'SELECT id, nombre, email, password_hash FROM dbo.usuarios WHERE email = ?',
            (email,)
        )
        usuario = fila_como_dict(cursor)

    if not usuario or not check_password_hash(usuario['password_hash'], password):
        return jsonify({'ok': False, 'mensaje': 'El correo o la contraseña no son correctos.'}), 401

    session.clear()
    session['csrf_token'] = secrets.token_urlsafe(32)
    session['usuario_id'] = usuario['id']
    session['usuario_nombre'] = usuario['nombre']
    session['usuario_email'] = usuario['email']
    return jsonify({'ok': True, 'usuario': {'nombre': usuario['nombre'], 'email': usuario['email']}})


@app.route('/api/logout', methods=['POST'])
def cerrar_sesion():
    session.clear()
    session['csrf_token'] = secrets.token_urlsafe(32)
    return jsonify({'ok': True})


@app.route('/api/recuperacion', methods=['POST'])
@limiter.limit('3 per hour')
def solicitar_recuperacion():
    datos = request.get_json(silent=True)
    email = datos.get('email') if isinstance(datos, dict) else None
    if not email_valido(email):
        return jsonify({'ok': False, 'mensaje': 'Ingresá un correo electrónico válido.'}), 400

    variables_correo = ('SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM')
    if any(not os.environ.get(variable) for variable in variables_correo):
        app.logger.error('La recuperación de contraseña requiere la configuración SMTP.')
        return jsonify({
            'ok': False,
            'mensaje': 'La recuperación por correo aún no está configurada en el servidor.'
        }), 503
    try:
        int(os.environ.get('SMTP_PORT', '587'))
    except ValueError:
        app.logger.error('SMTP_PORT debe ser un número válido.')
        return jsonify({'ok': False, 'mensaje': 'La configuración de correo del servidor no es válida.'}), 503

    email = email.strip().lower()
    with conectar_db() as conexion:
        cursor = conexion.cursor()
        cursor.execute(
            'SELECT id FROM dbo.usuarios WHERE email = ?',
            (email,)
        )
        usuario = fila_como_dict(cursor)

    mensaje_exito = 'Si existe una cuenta con ese correo, recibirás un enlace para restablecer la contraseña.'
    if not usuario:
        return jsonify({'ok': True, 'mensaje': mensaje_exito})

    token = secrets.token_urlsafe(32)
    token_digest = hash_token(token)
    expira = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(minutes=30)
    with conectar_db() as conexion:
        cursor = conexion.cursor()
        cursor.execute(
            'INSERT INTO dbo.tokens_recuperacion (token_hash, usuario_id, expira) VALUES (?, ?, ?)',
            (token_digest, usuario['id'], expira)
        )

    enlace = f'{request.url_root}?token={quote(token)}#restablecer'
    try:
        enviar_correo_recuperacion(email, enlace)
    except (OSError, smtplib.SMTPException, RuntimeError) as error:
        with conectar_db() as conexion:
            conexion.cursor().execute(
                'DELETE FROM dbo.tokens_recuperacion WHERE token_hash = ?',
                (token_digest,)
            )
        app.logger.exception('No se pudo enviar el correo de recuperación: %s', error)
        return jsonify({
            'ok': False,
            'mensaje': 'No se pudo enviar el correo. Revisá la configuración SMTP del servidor.'
        }), 503

    return jsonify({'ok': True, 'mensaje': mensaje_exito})


@app.route('/api/restablecer', methods=['POST'])
def restablecer_password():
    datos = request.get_json(silent=True)
    token = datos.get('token') if isinstance(datos, dict) else None
    password = datos.get('password') if isinstance(datos, dict) else None
    if not isinstance(token, str) or not isinstance(password, str):
        return jsonify({'ok': False, 'mensaje': 'El enlace no es válido. Solicitá uno nuevo.'}), 400
    if len(password) < 8 or len(password) > 128:
        return jsonify({'ok': False, 'mensaje': 'La contraseña debe tener entre 8 y 128 caracteres.'}), 400

    token_digest = hash_token(token)
    with conectar_db() as conexion:
        cursor = conexion.cursor()
        cursor.execute(
            'SELECT usuario_id, expira FROM dbo.tokens_recuperacion WHERE token_hash = ?',
            (token_digest,)
        )
        registro = fila_como_dict(cursor)
        ahora_utc = datetime.now(timezone.utc).replace(tzinfo=None)
        if not registro or registro['expira'] < ahora_utc:
            cursor.execute(
                'DELETE FROM dbo.tokens_recuperacion WHERE token_hash = ?',
                (token_digest,)
            )
            return jsonify({'ok': False, 'mensaje': 'El enlace venció o ya fue utilizado. Solicitá uno nuevo.'}), 400
        cursor.execute(
            'UPDATE dbo.usuarios SET password_hash = ? WHERE id = ?',
            (generate_password_hash(password), registro['usuario_id'])
        )
        cursor.execute(
            'DELETE FROM dbo.tokens_recuperacion WHERE token_hash = ?',
            (token_digest,)
        )

    return jsonify({'ok': True, 'mensaje': 'Contraseña actualizada. Ya podés iniciar sesión.'})


@app.route('/api/cita', methods=['POST'])
@usuario_requerido
def agendar_cita():
    datos = request.get_json(silent=True)
    if not isinstance(datos, dict):
        return jsonify({'ok': False, 'mensaje': 'La solicitud debe incluir datos válidos.'}), 400

    campos = ('nombre', 'whatsapp', 'servicio', 'fecha')
    if any(not isinstance(datos.get(campo), str) for campo in campos):
        return jsonify({'ok': False, 'mensaje': 'Todos los campos son requeridos.'}), 400

    nombre = datos['nombre'].strip()
    whatsapp = datos['whatsapp'].strip()
    servicio = datos['servicio'].strip()
    fecha = datos['fecha'].strip()

    if not all([nombre, whatsapp, servicio, fecha]):
        return jsonify({'ok': False, 'mensaje': 'Todos los campos son requeridos'}), 400

    if len(nombre) > 100 or len(whatsapp) > 40:
        return jsonify({'ok': False, 'mensaje': 'Revisá el nombre y el número de WhatsApp.'}), 400

    servicios_validos = {'Costura', 'Pegado de suela', 'Cambio de tacón', 'Limpieza'}
    if servicio not in servicios_validos:
        return jsonify({'ok': False, 'mensaje': 'Seleccioná un servicio válido.'}), 400

    try:
        fecha_cita = datetime.strptime(fecha, '%Y-%m-%d').date()
    except ValueError:
        return jsonify({'ok': False, 'mensaje': 'Seleccioná una fecha válida.'}), 400

    if fecha_cita < date.today():
        return jsonify({'ok': False, 'mensaje': 'La fecha no puede ser anterior a hoy.'}), 400

    with conectar_db() as conexion:
        conexion.cursor().execute(
            'INSERT INTO dbo.citas '
            '(id, nombre, whatsapp, servicio, fecha, cliente_email, usuario_id) '
            'VALUES (?, ?, ?, ?, ?, ?, ?)',
            (
                uuid4().hex,
                nombre,
                whatsapp,
                servicio,
                fecha_cita,
                session.get('usuario_email', '').lower(),
                session['usuario_id']
            )
        )
    return jsonify({
        'ok': True,
        'mensaje': 'Solicitud recibida. La fecha queda pendiente de coordinación y confirmación por WhatsApp.'
    })


@app.route('/api/pedidos', methods=['POST'])
@usuario_requerido
def crear_pedido():
    """Pago simulado: guarda el pedido como pagado y emite su comprobante."""
    datos = request.get_json(silent=True)
    articulos = datos.get('articulos') if isinstance(datos, dict) else None
    metodo_pago = datos.get('metodo_pago') if isinstance(datos, dict) else None
    if metodo_pago not in METODOS_PAGO:
        return jsonify({'ok': False, 'mensaje': 'Elegí un método de pago: SINPE Móvil o efectivo contra entrega.'}), 400
    if not isinstance(articulos, list) or not articulos or len(articulos) > len(SERVICIOS_CARRITO):
        return jsonify({'ok': False, 'mensaje': 'El carrito está vacío o no es válido.'}), 400

    cantidades = {}
    for articulo in articulos:
        if not isinstance(articulo, dict):
            return jsonify({'ok': False, 'mensaje': 'Hay un artículo inválido en el carrito.'}), 400
        servicio = articulo.get('servicio')
        cantidad = articulo.get('cantidad')
        if servicio not in SERVICIOS_CARRITO:
            return jsonify({'ok': False, 'mensaje': 'El carrito contiene un servicio no disponible.'}), 400
        if isinstance(cantidad, bool) or not isinstance(cantidad, int) or not 1 <= cantidad <= 99:
            return jsonify({'ok': False, 'mensaje': 'La cantidad debe estar entre 1 y 99.'}), 400
        if servicio in cantidades:
            return jsonify({'ok': False, 'mensaje': 'El carrito repite un mismo servicio.'}), 400
        cantidades[servicio] = cantidad

    # El total se calcula con los precios del servidor, nunca con los del navegador.
    total = sum(SERVICIOS_CARRITO[servicio] * cantidad for servicio, cantidad in cantidades.items())
    pedido_id = uuid4().hex
    # Todo ocurre en una sola transacción: si algo falla, no queda ni pedido ni factura.
    with conectar_db() as conexion:
        cursor = conexion.cursor()
        cursor.execute(
            'SELECT nombre FROM dbo.usuarios WHERE id = ?',
            (session['usuario_id'],)
        )
        usuario = fila_como_dict(cursor)
        if not usuario:
            session.clear()
            return jsonify({'ok': False, 'mensaje': 'Iniciá sesión para continuar.'}), 401

        cursor.execute(
            'INSERT INTO dbo.pedidos (id, usuario_id, total, estado, metodo_pago, pagado_en) '
            'VALUES (?, ?, ?, ?, ?, SYSUTCDATETIME())',
            (pedido_id, session['usuario_id'], total, ESTADO_PAGADO, metodo_pago)
        )
        cursor.executemany(
            'INSERT INTO dbo.detalle_pedido (pedido_id, servicio, cantidad, precio_unitario) '
            'VALUES (?, ?, ?, ?)',
            [
                (pedido_id, servicio, cantidad, SERVICIOS_CARRITO[servicio])
                for servicio, cantidad in cantidades.items()
            ]
        )
        # Consecutivo sin huecos: el bloqueo evita que dos pagos simultáneos
        # reciban el mismo número.
        cursor.execute(
            'SELECT ISNULL(MAX(numero), 0) + 1 FROM dbo.facturas WITH (UPDLOCK, HOLDLOCK)'
        )
        numero = cursor.fetchone()[0]
        cursor.execute(
            'INSERT INTO dbo.facturas (numero, pedido_id, cliente_nombre) VALUES (?, ?, ?)',
            (numero, pedido_id, usuario['nombre'])
        )

    return jsonify({
        'ok': True,
        'pedido_id': pedido_id,
        'factura': numero_factura(numero),
        'factura_url': f'/factura/{pedido_id}',
        'total': total,
        'mensaje': 'Pago registrado.'
    }), 201


@app.route('/api/mis-pedidos')
@usuario_requerido
def consultar_mis_pedidos():
    with conectar_db() as conexion:
        cursor = conexion.cursor()
        cursor.execute(
            'SELECT p.id, p.total, p.estado, p.metodo_pago, p.registrado, f.numero '
            'FROM dbo.pedidos AS p '
            'LEFT JOIN dbo.facturas AS f ON f.pedido_id = p.id '
            'WHERE p.usuario_id = ? ORDER BY p.registrado DESC',
            (session['usuario_id'],)
        )
        filas = cursor.fetchall()

    pedidos = []
    for fila in filas:
        pagado = fila.numero is not None
        pedidos.append({
            'id': fila.id,
            'fecha': fecha_en_texto(hora_costa_rica(fila.registrado)),
            'total': fila.total,
            'estado': fila.estado,
            'metodo_pago': METODOS_PAGO.get(fila.metodo_pago, ''),
            'factura': numero_factura(fila.numero) if pagado else None,
            'factura_url': f'/factura/{fila.id}' if pagado else None
        })
    return jsonify({'ok': True, 'pedidos': pedidos})


@app.route('/factura/<pedido_id>')
def ver_factura(pedido_id):
    if not session.get('usuario_id'):
        return redirect('/')
    if not PEDIDO_ID_PATTERN.fullmatch(pedido_id):
        abort(404)

    with conectar_db() as conexion:
        cursor = conexion.cursor()
        # Filtrar también por usuario_id: solo el dueño del pedido puede ver su factura.
        # Si el pedido es de otra persona se responde 404, sin revelar que existe.
        cursor.execute(
            'SELECT p.total, p.metodo_pago, p.pagado_en, f.numero, f.cliente_nombre '
            'FROM dbo.pedidos AS p '
            'INNER JOIN dbo.facturas AS f ON f.pedido_id = p.id '
            'WHERE p.id = ? AND p.usuario_id = ?',
            (pedido_id, session['usuario_id'])
        )
        pedido = fila_como_dict(cursor)
        if not pedido:
            abort(404)
        cursor.execute(
            'SELECT servicio, cantidad, precio_unitario FROM dbo.detalle_pedido '
            'WHERE pedido_id = ? ORDER BY servicio',
            (pedido_id,)
        )
        detalle = cursor.fetchall()

    pagado_local = hora_costa_rica(pedido['pagado_en'])
    garantia_hasta = pagado_local.date() + timedelta(days=DIAS_GARANTIA)
    return render_template(
        'factura.html',
        numero=numero_factura(pedido['numero']),
        fecha=fecha_corta(pagado_local),
        hora=pagado_local.strftime('%H:%M'),
        cliente=pedido['cliente_nombre'],
        metodo_pago=METODOS_PAGO.get(pedido['metodo_pago'], pedido['metodo_pago']),
        lineas=[
            {
                'servicio': fila.servicio,
                'cantidad': fila.cantidad,
                'precio': formato_colones(fila.precio_unitario),
                'subtotal': formato_colones(fila.precio_unitario * fila.cantidad)
            }
            for fila in detalle
        ],
        total=formato_colones(pedido['total']),
        dias_garantia=DIAS_GARANTIA,
        garantia_hasta=fecha_corta(garantia_hasta)
    )


@app.route('/api/mis-reparaciones')
@usuario_requerido
def consultar_mis_reparaciones():
    email = session.get('usuario_email', '').lower()
    with conectar_db() as conexion:
        cursor = conexion.cursor()
        cursor.execute(
            'SELECT id, nombre, servicio, fecha, registrado '
            'FROM dbo.citas WHERE LOWER(cliente_email) = ? ORDER BY registrado DESC',
            (email,)
        )
        citas_usuario = [
            {
                'id': fila.id,
                'nombre': fila.nombre,
                'servicio': fila.servicio,
                'fecha': fila.fecha.isoformat(),
                'registrado': fila.registrado.isoformat()
            }
            for fila in cursor.fetchall()
        ]
    return jsonify({'ok': True, 'reparaciones': citas_usuario})


if __name__ == '__main__':
    if not SQLSERVER_CONNECTION:
        raise RuntimeError(
            'Configurá ZAPAFIX_SQLSERVER_CONNECTION antes de iniciar el servidor.'
        )
    app.run(
        host='127.0.0.1',
        port=5001,
        debug=os.environ.get('FLASK_DEBUG', '').lower() == 'true'
    )