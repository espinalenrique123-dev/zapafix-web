# ZapaFix

ZapaFix es un emprendimiento de reparación de calzado (costura, pegado de suela, cambio de tacón y limpieza). Esta es su página web: los clientes conocen los servicios, ven trabajos realizados, agendan citas y pagan sus reparaciones en línea.

> **Aclaración:** El pago y el comprobante son simulados con fines académicos (Incubadora IS-501, UNADECA).

## Tecnologías

- **Python** con **Flask** (servidor web y API)
- **SQL Server** (base de datos, conexión con `pyodbc`)
- HTML, CSS y JavaScript (página del cliente)

## Funciones

- **Registro e inicio de sesión:** cuentas con contraseña guardada como hash, límite de intentos y recuperación de contraseña por correo (opcional).
- **Agendar citas:** el cliente elige servicio y fecha; la cita se confirma luego por WhatsApp.
- **Mis reparaciones:** cada cliente ve el historial de sus citas.
- **Carrito:** se agregan servicios y cantidades; el total lo calcula el servidor.
- **Pago simulado:** se elige SINPE Móvil o efectivo contra entrega. No se piden ni se guardan datos bancarios.
- **Comprobante:** después del pago se genera un comprobante numerado (ZF-0001, ZF-0002…) con 30 días de garantía. Solo el dueño del pedido puede verlo.

## Estructura

```
server.py          Servidor Flask y API
database.sql       Crea la base ZapaFix y sus tablas
index.html         Página principal
factura.html       Plantilla del comprobante
css/  js/          Estilos y lógica del navegador
imagen/  video/    Recursos gráficos
configurar.bat     Instala dependencias y crea la base de datos
iniciar.bat        Inicia el servidor y abre el navegador
.env.example       Ejemplo de configuración
```

## Cómo instalarlo (Windows)

**Requisitos:** Python 3, SQL Server (por ejemplo, SQL Server Express), el controlador *ODBC Driver 18 for SQL Server* y `sqlcmd`.

1. **Descargar el proyecto**

   ```
   git clone https://github.com/espinalenrique123-dev/zapafix-web.git
   cd zapafix-web
   ```

2. **Configurar el archivo `.env`**

   Copiá `.env.example` como `.env` y poné el nombre de tu instancia de SQL Server:

   ```
   copy .env.example .env
   ```

   ```
   ZAPAFIX_SQL_INSTANCE=.\SQLEXPRESS
   ZAPAFIX_SQLSERVER_CONNECTION=DRIVER={ODBC Driver 18 for SQL Server};SERVER=.\SQLEXPRESS;DATABASE=ZapaFix;Trusted_Connection=yes;TrustServerCertificate=yes;
   ```

3. **Instalar dependencias y crear la base de datos**

   Opción rápida: ejecutá `configurar.bat` (instala `requirements.txt`, ejecuta `database.sql` y prueba la conexión).

   O a mano:

   ```
   py -m pip install -r requirements.txt
   sqlcmd -S .\SQLEXPRESS -E -C -f 65001 -i database.sql
   ```

4. **Iniciar la página**

   Ejecutá `iniciar.bat`. Levanta el servidor y abre http://127.0.0.1:5001 en el navegador.

## Notas

- El archivo `.env` no se sube a GitHub; cada persona crea el suyo a partir de `.env.example`.
- El número de WhatsApp de los botones se configura con `ZAPAFIX_WHATSAPP` en `.env` (en el ejemplo es ficticio: +506 0000-0000).
- La recuperación de contraseña por correo solo funciona si se configuran las variables `SMTP_*` en `.env`.
- Precios de ejemplo: ₡7 000 por servicio.

---

Proyecto académico — Incubadora IS-501, UNADECA.
