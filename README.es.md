# My Bank para Home Assistant

🇬🇧 [Leer en inglés](https://github.com/Patafoin/ha-my-bank/blob/main/README.md) · 🇫🇷 [Leer en francés](https://github.com/Patafoin/ha-my-bank/blob/main/README.fr.md) · 🇩🇪 [Leer en alemán](https://github.com/Patafoin/ha-my-bank/blob/main/README.de.md)

[![Marketplace (HACS)](https://img.shields.io/badge/Marketplace%20%28HACS%29-default-41BDF5.svg)](https://hacs.xyz/)
[![Validación](https://github.com/Patafoin/ha-my-bank/actions/workflows/validate.yml/badge.svg)](https://github.com/Patafoin/ha-my-bank/actions/workflows/validate.yml)
[![Pruebas](https://github.com/Patafoin/ha-my-bank/actions/workflows/tests.yml/badge.svg)](https://github.com/Patafoin/ha-my-bank/actions/workflows/tests.yml)

Gestión financiera personal en Home Assistant, como en los programas de finanzas personales para ordenador: cuentas con tres saldos, movimientos liquidados y conciliados, desgloses, transferencias, categorías jerárquicas, movimientos programados, presupuestos y gastos compartidos entre amigos: desde una tarjeta del panel, en el móvil, en cualquier lugar.

![Panel](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/card-dashboard.png)

💬 Preguntas, comentarios e ideas: [debate en el foro de Home Assistant Community](https://community.home-assistant.io/t/my-bank-personal-bookkeeping-in-home-assistant-accounts-budgets-charts-scheduled-shared-expenses-100-local/1029114).

> La integración y las tarjetas están disponibles en **inglés, francés, alemán y español**; los mensajes del servidor dependen de las traducciones disponibles en el repositorio de My Bank API. La interfaz sigue el idioma de Home Assistant.

## Funcionamiento

My Bank consta de dos partes:

| Parte | Qué es | Cómo se instala |
|---|---|---|
| **My Bank API** | El servidor: almacena tus datos en una base de datos SQLite local, calcula saldos y presupuestos, genera movimientos programados y crea una copia de seguridad cada noche | **Aplicación** de Home Assistant (antes, *complemento*; Home Assistant OS / Supervised) o un contenedor **Docker** |
| **My Bank** (este repositorio) | La integración y sus tarjetas Lovelace: sensores, servicios e interfaz de usuario | **Marketplace (HACS)** |

La integración es un cliente ligero: todas las reglas (saldos, contrapartidas de las transferencias, cálculos de presupuestos…) están en el servidor. Tus datos nunca salen de tu red.

## Requisitos

- Home Assistant **2026.2 o posterior** y [Marketplace (HACS)](https://hacs.xyz/) para instalar la integración. Probado en 2026.2.3 y 2026.10.0.
- Para el servidor, puedes usar:
  - **Home Assistant OS** o una instalación **Supervised**, en un sistema de 64 bits (amd64 o aarch64, por ejemplo, Raspberry Pi 4/5 con la imagen de 64 bits), para usar la aplicación; probado en Home Assistant OS 18.3;
  - o **Docker** en cualquier equipo de 64 bits de tu red (amd64 o arm64), para instalaciones de Home Assistant Container / Core.

## Instalación

### 1. El servidor

**Home Assistant OS / Supervised — aplicación (recomendada)**

[![Añade el repositorio de aplicaciones a Home Assistant.](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FPatafoin%2Fha-addons)

También puedes hacerlo manualmente: Ajustes → **Aplicaciones** → **Instalar aplicación** → ⋮ → **Repositorios**; añade `https://github.com/Patafoin/ha-addons`. Después, instala **My Bank API** e inícialo. Eso es todo: la aplicación crea un token de acceso para Home Assistant y se anuncia automáticamente.

> En las versiones de Home Assistant anteriores al cambio de nombre, las aplicaciones se llaman **complementos** (Ajustes → Complementos → Tienda de complementos).

**Home Assistant Container / Core — Docker**

Primero, genera el token de acceso, una cadena aleatoria larga que Home Assistant usará para comunicarse con el servidor:

```bash
openssl rand -hex 32
# or: python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```

Ponlo en `MYBANK_API_TOKEN` abajo y guárdalo: lo introducirás en Home Assistant en el paso 3.

```yaml
# compose.yaml
services:
  my-bank-api:
    image: ghcr.io/patafoin/my-bank-api:latest
    container_name: my-bank-api
    restart: unless-stopped
    ports:
      - "9931:8000"
    volumes:
      - ./data:/data
      - ./backups:/backups
    environment:
      TZ: Europe/Paris
      MYBANK_API_TOKEN: "paste-the-generated-token-here"
```

```bash
docker compose up -d
curl http://localhost:9931/api/v1/health   # the server answers
```

El token se almacena como hash en la base de datos. Cambia la variable y reinicia para sustituirlo; elimínala para revocarlo. Si prefieres no guardar el token en `compose.yaml`, omite `MYBANK_API_TOKEN` y crea uno dentro del contenedor: `docker exec my-bank-api my-bank token create ha` (solo se muestra una vez).

Si Home Assistant se ejecuta en la misma máquina con `network_mode: host`, publica el puerto solo en la interfaz local (`"127.0.0.1:9931:8000"`) e indica `http://127.0.0.1:9931` en el paso 3: el servidor deja de ser accesible desde el resto de la red. La documentación interactiva de la API (`/docs`) está desactivada por defecto; añade `MYBANK_DOCS: "true"` para consultarla.

Consulta el [README de My Bank API](https://github.com/Patafoin/my-bank-api) para ver todos los ajustes.

### 2. La integración

[![Abre este repositorio en el Marketplace (HACS).](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=Patafoin&repository=ha-my-bank&category=integration)

Ajustes → **Marketplace**, busca **My Bank** y selecciona **Instalar**. Antes de Home Assistant 2026.11, haz la misma búsqueda en **HACS**, descarga **My Bank** y reinicia Home Assistant.

Si la búsqueda no lo encuentra, añade el repositorio por su enlace: en el Marketplace, añadir desde un enlace → `https://github.com/Patafoin/ha-my-bank`; en HACS, ⋮ → **Repositorios personalizados** → la misma URL, tipo **Integración**.

### 3. Conéctalos

- **Con la aplicación**: en Ajustes → Dispositivos y servicios aparecerá **My Bank** como integración detectada. Pulsa **Configurar** → **Enviar**.
- **Con Docker**: Ajustes → Dispositivos y servicios → **Añadir integración** → **My Bank**; después, introduce la URL del servidor (por ejemplo, `http://192.168.1.10:9931`) y el token generado en el paso 1.

![Configuración](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/config-flow.png)

### 4. Añade la tarjeta

La tarjeta se registra automáticamente (no hay que añadir ningún recurso). Edita un panel → **Añadir tarjeta** → **My Bank**.

Si las tarjetas no aparecen en el selector después de instalar o actualizar, fuerza la recarga de la página (Ctrl+F5) o borra la caché de la aplicación Companion. Las tarjetas personalizadas están al final del selector; también puedes buscar «bank».

## Las tarjetas

### `custom:my-bank-card` — todo, con una pestaña por tema

| Pestaña (clave `sections`) | Contenido |
|---|---|
| `dashboard` | Saldos de todas las cuentas y presupuesto del mes actual |
| `transactions` | Movimientos de una cuenta con saldo acumulado; filtros (que se pueden guardar como predeterminados); añadir, editar, desglosar y transferir; liquidar (☐/☑) y conciliar (🔓/🔒) con un clic; un asistente de conciliación (todas las fechas, solo movimientos no conciliados) destaca el movimiento que explica una diferencia de saldo, y en rojo uno liquidado probablemente registrado con el signo contrario (gasto registrado como ingreso o al revés); adjuntar un justificante (un enlace, o un archivo guardado por el servidor) a un movimiento, que se abre con un clic (📎); una fecha límite de pago opcional, con los movimientos impagados marcados en rojo y los que vencen pronto en naranja — ver [Fechas límite de pago](#fechas-límite-de-pago); marcar varios movimientos (Mayús+clic para un rango) para cambiar a la vez su categoría, clase, beneficiario o estado (liquidado, conciliado); descargar la lista mostrada en CSV; búsqueda en todas las cuentas del perfil a la vez |
| `accounts` | Cuentas (corriente, ahorro, tarjeta, efectivo…), moneda, saldo inicial, cierre, una cuenta predeterminada; orden alfabético por defecto, u orden propio (▲/▼), usado en todas las listas de cuentas |
| `categories` / `tags` | Árbol de categorías (ingresos / gastos / ahorro) y clases, un segundo eje de análisis; consulta [Categorías y clases](#categorías-y-clases) |
| `payees` | Beneficiarios con categoría predeterminada |
| `budgets` | Presupuesto mensual por cuenta: previsto frente a real, diferencia y copia de un presupuesto anterior; un botón **Auto** rellena los meses de una categoría a partir de sus movimientos programados |
| `recurrences` | Movimientos programados (periódicos o a plazos), próximos vencimientos y generación automática; agrupados por categoría, filtros por cuenta, categoría, beneficiario y concepto |
| `shares` | Gastos compartidos de un grupo (vacaciones…): quién paga la próxima vez y quién debe a quién al final |
| `help` | Ayuda integrada, una ficha breve por tema: primeros pasos, conceptos, operaciones, importar un extracto, liquidación y conciliación, cuentas y saldos, categorías y clases, planificación, presupuestos, inicio de mes, gastos compartidos, perfiles, tarjetas pequeñas, acceso y sensores |

```yaml
type: custom:my-bank-card
sections:        # optional: omit to show every tab
  - dashboard
  - transactions
```

Asigna a cada instancia de la tarjeta sus propios `sections` para crear, por ejemplo, una vista solo para operaciones o una vista de configuración.

Los saldos del banner de la pestaña Operaciones se pueden elegir, ordenar y destacar (editor visual, o `balances` / `balances_emphasis`). Claves: `total` (previsto), `month_end` (previsto a fin de mes), `with_budget` (fin de mes más lo que queda del presupuesto del mes en curso), `pointed` (banco, liquidado), `reconciled` (conciliado).

```yaml
balances:            # opcional: saldos mostrados, en este orden (por defecto: los cinco)
  - month_end
  - pointed
balances_emphasis:   # opcional: saldos destacados
  - month_end
```

| Movimientos | Presupuestos |
|---|---|
| ![Movimientos](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/card-transactions.png) | ![Presupuestos](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/card-budgets.png) |

| Movimientos programados | Gastos compartidos |
|---|---|
| ![Movimientos programados](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/card-schedules.png) | ![Gastos compartidos](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/card-shares.png) |

### Tarjetas pequeñas para un panel móvil

<img src="https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/mobile-cards.png" alt="Panel del móvil" width="320" align="right">

| Tarjeta | Opciones |
|---|---|
| `custom:my-bank-balance-card` | `account_id`, `balances`, `balances_emphasis` — los saldos de una cuenta (por defecto: previsto en grande, banco, conciliado), mismas claves que la tarjeta principal |
| `custom:my-bank-entry-card` | `account_id`, `fields` — entrada rápida, con campos rellenados a partir del beneficiario; el botón «Todos los campos» muestra los campos ocultos |
| `custom:my-bank-budget-card` | `budget_id`, `levels`, `period` (`month`, `previous`, `cumul`, `all`), `collapse_level` |
| `custom:my-bank-budget-trend-card` | `budget_id`, `period` (`12months`, `6months`, `year`, `last_year`, `budget`), `kinds` (`income`, `expense`, `savings`) — cumplimiento del presupuesto mes a mes (real / previsto en %, una línea por tipo, 100 % discontinuo); los meses fuera del presupuesto elegido salen de otro presupuesto de la misma cuenta |
| `custom:my-bank-balance-history-card` | `account_ids`, `period` — historial de saldos (gráfico de líneas) de una o varias cuentas, misma moneda; una tarjeta = un gráfico, combina varias tarjetas para separar cuentas de escalas o monedas distintas; eje de importes con la línea del cero resaltada, saldo final en la leyenda, al pasar el ratón (o tocar) se lee el saldo de cada cuenta ese día |
| `custom:my-bank-upcoming-charge-card` | `account_ids`, `horizon` — operaciones ya registradas (con fecha posterior a hoy) y vencimientos aún no registrados (mismo verde / rojo, más claro), por semana o por mes según el horizonte; ingresos por encima del eje, gastos por debajo, etiqueta = saldo del periodo |
| `custom:my-bank-category-spending-card` | `account_ids`, `period` (`month`, `previous`, `3months`, `6months`, `12months`, `year`), `display` (`bars` o `pie`), `other_percent` — gastos por categoría. Barras: el importe más alto equivale al 100 %. Gráfico circular: las categorías por debajo del `other_percent` % del total (3 por defecto, 0 para desactivarlo) se agrupan en «Otros»; al pasar el ratón o tocar una sección se ve su importe y, en «Otros», la lista de categorías |
| `custom:my-bank-share-card` | — gastos compartidos |
| `custom:my-bank-transactions-card` | `balances`, `balances_emphasis` — solo la pestaña Operaciones de la tarjeta principal (mismo código) |

Todas las tarjetas tienen un editor visual.

<br clear="right">

**Tarjetas de gráficos** — historial de saldos, cumplimiento del presupuesto, próximas operaciones y vencimientos, y gastos por categoría:

![Tarjetas de gráficos](https://raw.githubusercontent.com/Patafoin/ha-my-bank/main/docs/images/chart-cards.png)

## Categorías y clases

My Bank ofrece dos formas de clasificar un movimiento: la **categoría** y la **clase**. No cumplen la misma función.

**La categoría: para qué se usó el dinero; úsala primero.** Responde a «¿en qué se gastó (o para qué se recibió) este dinero?»: Alimentación, Vivienda, Combustible… Todo se organiza en torno a ella:
- los **presupuestos** (previsto frente a real por categoría),
- la tarjeta de **gastos por categoría**,
- el árbol de ingresos / gastos / ahorro y sus subcategorías,
- la **categoría predeterminada** de los beneficiarios, que rellena el formulario de entrada.

Un movimiento sin categoría no aparece en ninguno de estos apartados.

**La clase: un eje adicional y opcional para el análisis.** Responde a otra pregunta: «¿para quién o para qué?». Sirve para analizar: agrupar movimientos de distintas categorías o dividir una categoría. Las clases no tienen presupuesto; se usan principalmente para filtrar la lista de movimientos, que muestra el total.

**Ejemplo: dos coches**

| Movimiento | Categoría | Clase |
|---|---|---|
| Repostaje, 60 € | Combustible | Vehículo A |
| Repostaje, 45 € | Combustible | Vehículo B |
| Revisión, 180 € | Mantenimiento del vehículo | Vehículo A |

- La categoría **Combustible** incluye los 105 € de combustible en el presupuesto y en la tarjeta de gastos, sea cual sea el coche.
- La clase **Vehículo A** indica cuánto cuesta ese coche (240 €, incluido el combustible y el mantenimiento): filtra la lista de movimientos por esta clase. Con Categoría = Combustible y Clase = Vehículo A, solo verás el combustible de ese coche.

Evita asignar solo una clase sin categoría: el análisis por coche seguiría funcionando, pero esos gastos desaparecerían del presupuesto y de la tarjeta de gastos por categoría. Evita también crear las categorías «Combustible vehículo A» y «Combustible vehículo B»: multiplicarían las líneas del presupuesto para representar algo que la clase ya permite analizar.

**En resumen**: asigna siempre una categoría. Añade una clase cuando quieras hacer seguimiento de un objeto, un proyecto o una persona en varias categorías. En un movimiento desglosado, cada línea tiene su propia categoría y su propia clase.

## Meses que empiezan el día de cobro

Por defecto, los meses siguen el calendario. Si cobras otro día, **Inicio de mes** (pestañas Operaciones y Presupuestos) hace que tus meses empiecen ese día:

- **una regla general**: el día, en el mes anterior (25: enero va del 25 de diciembre al 24 de enero) o en el propio mes;
- **una fecha propia para un mes**, cuando la nómina llega antes o después: en el mismo panel, o al modificar la operación de la nómina, **Hacer que … empiece en esta fecha**. Cobros el 25 de noviembre, el 18 de diciembre y el 25 de enero: enero va del 18 de diciembre al 24 de enero, como un solo mes.

Los presupuestos, los saldos a fin de mes, la lista de operaciones y las tarjetas de gráficos se adaptan, y las fechas aparecen junto al nombre del mes. No se modifica ninguna operación. Cambiar una fecha también redistribuye lo real de los presupuestos pasados. El registro automático sigue contando desde el día 1 del mes del calendario. El ajuste pertenece al perfil. El día 1 restablece los meses del calendario.

Servicios: `my_bank.list_periods` (también devuelve las fechas del mes anterior, actual y siguiente), `update_period_settings`, `set_period_start`. Requiere My Bank API 0.16.0.

## Perfiles

Un perfil es un conjunto separado de cuentas, categorías, clases y beneficiarios — por ejemplo uno por persona del hogar. Solo sirve para separar, no para controlar el acceso (el acceso sigue configurándose por usuario de Home Assistant, en las opciones de la integración).

- Toda instalación empieza con un perfil; los datos existentes le pertenecen. Con un solo perfil, nada cambia en las tarjetas.
- **Ajustes → Dispositivos y servicios → My Bank → Configurar → Perfiles**: cambiar el nombre de un perfil o añadir uno (empieza vacío). A partir de dos perfiles, estas opciones se abren con un menú: **Eliminar un perfil** elimina un perfil y todos sus datos (cuentas, movimientos, operaciones programadas, presupuestos, categorías, clases, beneficiarios) tras dos confirmaciones.
- A partir de dos perfiles, unos botones en la parte superior de `custom:my-bank-card` (y de la tarjeta de movimientos) cambian de un perfil a otro. El navegador recuerda la elección. Todo lo que la tarjeta muestra y crea pertenece entonces al perfil elegido.
- Las tarjetas pequeñas configuradas con una cuenta usan el perfil de esa cuenta; las demás siguen el perfil elegido en la tarjeta principal.
- Los movimientos, las operaciones programadas y los presupuestos siguen el perfil de su cuenta. Una transferencia solo une dos cuentas del mismo perfil. Los medios de pago y los gastos compartidos son comunes a todos los perfiles.
- Requiere My Bank API 0.12.0 o posterior.

## Fechas límite de pago

Un movimiento puede tener una **fecha límite de pago** opcional (vacía por defecto: entonces nada cambia). Un movimiento programado puede fijarla en cada movimiento que genera, como un número de días después de su fecha (0 = el mismo día; vacío = sin fecha límite).

Mientras no esté liquidado (☑), un movimiento con fecha límite se marca:

- en **naranja** unos días antes de su fecha límite — cuántos se fija en las opciones de la integración (Ajustes → Dispositivos y servicios → My Bank → Configurar, **Fechas límite de pago**, 7 días por defecto);
- en **rojo**, como impagado, una vez pasada la fecha límite.

Los avisos aparecen en la tarjeta de saldos y en los recuadros del panel (número y total por cuenta), y en la pestaña Movimientos: un aviso lista los movimientos por pagar de la cuenta, incluso fuera del periodo mostrado, cada uno con un botón para liquidarlo, y las filas llevan una etiqueta de color. `my_bank.list_due_transactions` devuelve la misma lista para las automatizaciones (por ejemplo, una notificación de recordatorio). Requiere My Bank API 0.10.0.

## Importar extractos bancarios

**Importar**, en la pestaña Movimientos, lee un extracto descargado de la web del banco — CSV, OFX/QFX, CAMT.053, MT940 o QIF — en la cuenta mostrada, tantas veces como se quiera:

- primero una **vista previa**, no se guarda nada antes de **Importar**: cada línea es nueva, ya importada (se omite: volver a importar un extracto que se solapa nunca crea duplicados) o coincide con un movimiento introducido a mano — mismo importe, fechas separadas unos pocos días como mucho (7 por defecto, ajustable en el panel de importación). Ese movimiento se completa y se puntea en lugar de duplicarse;
- las líneas nuevas llegan con un **beneficiario y una categoría** propuestos, según los conceptos bancarios ya importados (se ignoran los números como fechas o números de factura: `ADEUDO ACME ENERGIA FRA 12345` se reconoce el mes siguiente como `… FRA 67890`), o si no según un beneficiario existente cuyo nombre aparece en el concepto. Se cambian en la vista previa; lo que se corrige se reutiliza la vez siguiente;
- el mismo extracto importado de nuevo en otro formato (el OFX y luego el CSV) también se reconoce: esas líneas aparecen como ya importadas y se omiten, salvo que elijas **Crear de todos modos**;
- la vista previa agrupa las columnas del **archivo importado** (fecha, concepto del banco, importe) y las del **movimiento en My Bank** (concepto introducido, beneficiario, categoría), con la acción en medio;
- las columnas de un CSV se deducen (fecha, importe o cargo/abono, concepto…) y pueden elegirse a mano; la elección se recuerda para la cuenta;
- cuando el archivo da el saldo final (OFX, CAMT.053, MT940), la vista previa lo compara con el saldo punteado tras la importación;
- bajo la vista previa, **En My Bank, ausentes del extracto** lista los movimientos de la cuenta en las fechas del extracto que ninguna línea del archivo reconoce (un duplicado introducido a mano, un movimiento punteado demasiado pronto, un importe mal introducido), con su total: cuando todo el extracto ya está en la cuenta pero el saldo no cuadra, la diferencia está ahí (My Bank API 0.15.0);
- una importación se puede **deshacer** (enseguida, o desde la lista de importaciones anteriores): lo creado se elimina y lo completado vuelve a su estado anterior.

El concepto del banco se conserva en cada movimiento importado (información emergente, y lo busca el filtro de texto).

**Ajuste de saldo**: en la ayuda a la conciliación, **Ajustar saldo** registra un movimiento por la diferencia restante (comisiones, intereses, tarjeta prepago sin extracto que importar) para que el saldo punteado sea igual al introducido. Servicio: `my_bank.adjust_balance`. El **saldo inicial** de una cuenta y su fecha se ajustan en la ficha de la cuenta.

Requiere My Bank API 0.14.0. Servicios: `my_bank.preview_bank_import`, `import_bank_statement`, `list_import_batches`, `delete_import_batch`, `get_import_settings`, `update_import_settings`.

## Entidades

En una instalación nueva no se crea ningún sensor: elige los que quieras publicar en las opciones de la integración (Ajustes → Dispositivos y servicios → My Bank → Configurar). El estado de un sensor lo puede leer **cualquier** usuario de Home Assistant, sea cual sea su acceso a My Bank: publica solo lo que uses en automatizaciones o paneles; las tarjetas no necesitan ningún sensor. Una cuenta creada más adelante no se publica hasta que la eliges.

- **Un sensor por cuenta**: estado = saldo total (incluidos los movimientos con fecha futura), en la moneda propia de la cuenta; atributos `solde_pointe` (liquidado), `solde_rapproche` (conciliado), `account_id`, `kind`, `closed`, `is_default`. Se actualiza cada 5 minutos y después de cada cambio.
- **Movimientos programados que terminan** (`sensor.scheduled_transactions_ending` en una instalación en inglés; el ID de la entidad sigue el idioma de Home Assistant cuando se añade la integración): número de movimientos programados cuya última ocurrencia cae dentro de los próximos 30 días, con la lista en los atributos; útil para una automatización de notificaciones.

## Servicios

Se puede crear, modificar o eliminar cada objeto desde automatizaciones y scripts: `my_bank.create_transaction`, `create_transfer`, `set_transaction_state`, `create_schedule`, `set_budget_lines`, `add_shared_expense`… (más de 50 servicios; consulta **Herramientas de desarrollador → Acciones**). Los servicios de lectura (`list_accounts`, `search_transactions`, `list_due_transactions`, `get_budget_report`…) devuelven datos mediante `response_variable`.

```yaml
action: my_bank.create_transaction
data:
  account_id: 1
  date: "2026-10-09"
  amount: "-12.50"
  payee_name: Bakery
  category_id: 5
```

## Idiomas

Las tarjetas, los diálogos de configuración y los servicios siguen el idioma de Home Assistant: inglés, francés, alemán o español (inglés para cualquier otro idioma). Los mensajes del servidor dependen de las traducciones disponibles en el repositorio de My Bank API, que es independiente de este repositorio; aquí no se añade la traducción al español de los mensajes del servidor. En una instalación nueva, los métodos de pago predeterminados que crea el servidor se renombran según los idiomas que admita My Bank API.

## Actualización

Actualiza la integración con el Marketplace (HACS) y el servidor desde Ajustes → Aplicaciones (o con `docker compose pull`). Si el servidor es demasiado antiguo para la integración, Home Assistant muestra un aviso de reparación.

## Importar desde MS Comptes Bancaires

El servidor importa las exportaciones QIF y CSV de beneficiarios de MS Comptes Bancaires; consulta el [README de My Bank API](https://github.com/Patafoin/my-bank-api).

## Seguridad

Mantén My Bank API en tu red local. No lo expongas nunca a Internet: el acceso remoto se realiza a través de Home Assistant, que ya se encarga de la autenticación.

El acceso a My Bank se configura **por usuario de Home Assistant** en las opciones de la integración (Ajustes → Dispositivos y servicios → My Bank → Configurar): para cada usuario que no es administrador, **Sin acceso**, **Solo lectura** o **Lectura y escritura**, más un nivel para los usuarios creados más adelante. Sin acceso, las tarjetas muestran un mensaje en lugar de los datos; la lectura también abre los justificantes en archivo. En una instalación nueva, los usuarios no administradores no tienen acceso. Los administradores siempre tienen acceso completo (de todos modos pueden cambiar las opciones), y las automatizaciones y scripts iniciados por Home Assistant no están limitados.

Los sensores son la excepción: Home Assistant envía el estado de todas las entidades a cualquier usuario conectado. Ver [Entidades](#entidades): publica solo los sensores necesarios.

## Traducciones

Se agradece cualquier contribución para añadir o corregir un idioma:

- Textos de Home Assistant (configuración, servicios y reparaciones): `custom_components/my_bank/translations/<lang>.json`, con `strings.json` como fuente en inglés.
- Tarjetas: el diccionario `I18N` al final de `custom_components/my_bank/www/my-bank-card.js`, cuyas claves son los textos en francés de la tarjeta.
- Mensajes del servidor: `src/my_bank_api/i18n_messages.py` en [my-bank-api](https://github.com/Patafoin/my-bank-api).

Las pruebas verifican las traducciones de Home Assistant para todas las claves y marcadores de posición de origen, y que los diccionarios de las tarjetas estén completos en inglés, alemán y español.

## Licencia

MIT
