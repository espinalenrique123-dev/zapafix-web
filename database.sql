IF DB_ID(N'ZapaFix') IS NULL
BEGIN
    CREATE DATABASE [ZapaFix];
END;
GO

USE [ZapaFix];
GO

IF OBJECT_ID(N'dbo.usuarios', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.usuarios (
        id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        nombre NVARCHAR(100) NOT NULL,
        email NVARCHAR(254) NOT NULL UNIQUE,
        password_hash NVARCHAR(255) NOT NULL,
        creado DATETIME2 NOT NULL CONSTRAINT DF_usuarios_creado DEFAULT SYSUTCDATETIME()
    );
END;
GO

IF OBJECT_ID(N'dbo.tokens_recuperacion', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.tokens_recuperacion (
        token_hash CHAR(64) NOT NULL PRIMARY KEY,
        usuario_id INT NOT NULL,
        expira DATETIME2 NOT NULL,
        CONSTRAINT FK_tokens_recuperacion_usuarios
            FOREIGN KEY (usuario_id) REFERENCES dbo.usuarios(id) ON DELETE CASCADE
    );
END;
GO

IF OBJECT_ID(N'dbo.citas', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.citas (
        id NVARCHAR(32) NOT NULL PRIMARY KEY,
        nombre NVARCHAR(100) NOT NULL,
        whatsapp NVARCHAR(40) NOT NULL,
        servicio NVARCHAR(50) NOT NULL,
        fecha DATE NOT NULL,
        registrado DATETIME2 NOT NULL CONSTRAINT DF_citas_registrado DEFAULT SYSUTCDATETIME(),
        cliente_email NVARCHAR(254) NOT NULL,
        usuario_id INT NULL,
        CONSTRAINT FK_citas_usuarios
            FOREIGN KEY (usuario_id) REFERENCES dbo.usuarios(id)
    );
END;
GO

IF COL_LENGTH(N'dbo.citas', N'usuario_id') IS NULL
BEGIN
    ALTER TABLE dbo.citas ADD usuario_id INT NULL;
END;
GO

UPDATE citas
SET usuario_id = usuarios.id
FROM dbo.citas AS citas
INNER JOIN dbo.usuarios AS usuarios
    ON usuarios.email = citas.cliente_email
WHERE citas.usuario_id IS NULL;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.foreign_keys
    WHERE name = N'FK_citas_usuarios'
      AND parent_object_id = OBJECT_ID(N'dbo.citas')
)
BEGIN
    ALTER TABLE dbo.citas
        WITH CHECK ADD CONSTRAINT FK_citas_usuarios
        FOREIGN KEY (usuario_id) REFERENCES dbo.usuarios(id);
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'IX_citas_usuario_id_registrado'
      AND object_id = OBJECT_ID(N'dbo.citas')
)
BEGIN
    CREATE INDEX IX_citas_usuario_id_registrado
        ON dbo.citas (usuario_id, registrado DESC);
END;
GO

IF OBJECT_ID(N'dbo.pedidos', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.pedidos (
        id NVARCHAR(32) NOT NULL PRIMARY KEY,
        usuario_id INT NOT NULL,
        total INT NOT NULL,
        estado NVARCHAR(40) NOT NULL
            CONSTRAINT DF_pedidos_estado DEFAULT N'Pendiente de confirmación',
        registrado DATETIME2 NOT NULL
            CONSTRAINT DF_pedidos_registrado DEFAULT SYSUTCDATETIME(),
        CONSTRAINT CK_pedidos_total CHECK (total >= 0),
        CONSTRAINT FK_pedidos_usuarios
            FOREIGN KEY (usuario_id) REFERENCES dbo.usuarios(id)
    );
END;
GO

IF OBJECT_ID(N'dbo.detalle_pedido', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.detalle_pedido (
        pedido_id NVARCHAR(32) NOT NULL,
        servicio NVARCHAR(50) NOT NULL,
        cantidad INT NOT NULL,
        precio_unitario INT NOT NULL,
        CONSTRAINT PK_detalle_pedido PRIMARY KEY (pedido_id, servicio),
        CONSTRAINT CK_detalle_pedido_cantidad CHECK (cantidad BETWEEN 1 AND 99),
        CONSTRAINT CK_detalle_pedido_precio CHECK (precio_unitario >= 0),
        CONSTRAINT FK_detalle_pedido_pedidos
            FOREIGN KEY (pedido_id) REFERENCES dbo.pedidos(id) ON DELETE CASCADE
    );
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'IX_pedidos_usuario_id_registrado'
      AND object_id = OBJECT_ID(N'dbo.pedidos')
)
BEGIN
    CREATE INDEX IX_pedidos_usuario_id_registrado
        ON dbo.pedidos (usuario_id, registrado DESC);
END;
GO

-- Pago simulado: metodo de pago y fecha del pago en cada pedido.
-- Valores guardados sin tildes (sinpe / efectivo / Pagado); los textos con
-- tildes se muestran desde la aplicacion.
IF COL_LENGTH(N'dbo.pedidos', N'metodo_pago') IS NULL
BEGIN
    ALTER TABLE dbo.pedidos ADD metodo_pago NVARCHAR(20) NULL;
END;
GO

IF COL_LENGTH(N'dbo.pedidos', N'pagado_en') IS NULL
BEGIN
    ALTER TABLE dbo.pedidos ADD pagado_en DATETIME2 NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE name = N'CK_pedidos_metodo_pago'
      AND parent_object_id = OBJECT_ID(N'dbo.pedidos')
)
BEGIN
    ALTER TABLE dbo.pedidos
        WITH CHECK ADD CONSTRAINT CK_pedidos_metodo_pago
        CHECK (metodo_pago IS NULL OR metodo_pago IN (N'sinpe', N'efectivo'));
END;
GO

-- Comprobantes: numero consecutivo (ZF-0001, ZF-0002...) uno por pedido pagado.
-- El numero lo asigna la aplicacion dentro de la misma transaccion del pago
-- (MAX + 1 con bloqueo) para que no queden huecos en la numeracion.
IF OBJECT_ID(N'dbo.facturas', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.facturas (
        numero INT NOT NULL PRIMARY KEY,
        pedido_id NVARCHAR(32) NOT NULL,
        cliente_nombre NVARCHAR(100) NOT NULL,
        emitida DATETIME2 NOT NULL
            CONSTRAINT DF_facturas_emitida DEFAULT SYSUTCDATETIME(),
        CONSTRAINT CK_facturas_numero CHECK (numero > 0),
        CONSTRAINT UQ_facturas_pedido UNIQUE (pedido_id),
        CONSTRAINT FK_facturas_pedidos
            FOREIGN KEY (pedido_id) REFERENCES dbo.pedidos(id)
    );
END;
GO
