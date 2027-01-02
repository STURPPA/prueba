# Puente FlyWithFer · Microsoft Flight Simulator 2020

Lleva la posición del avión del simulador a FlyWithFer, en el mismo PC o en el celular.

## Instalar (una sola vez)

1. Instala **Node.js** versión LTS desde https://nodejs.org (siguiente, siguiente, finalizar).
2. Descomprime esta carpeta donde quieras (por ejemplo en el Escritorio).

## Usar

1. Abre **Microsoft Flight Simulator 2020** y entra a un vuelo.
2. Haz doble clic en **iniciar.bat**. La primera vez instala lo necesario (tarda un minuto) y te pide la dirección de tu FlyWithFer (la de Vercel, por ejemplo `https://prueba-one-umber.vercel.app`). Se guarda en `config.json`.
3. **En el mismo PC:** abre FlyWithFer en Chrome o Edge → Perfil → activa «Microsoft Flight Simulator».
   **En el celular:** conéctalo a la misma wifi y abre la dirección que muestra el puente, por ejemplo `http://192.168.1.20:8765/simulador`.
4. Arriba en FlyWithFer verás «MSFS» en verde cuando lleguen los datos.

Si Windows pregunta por el firewall, permite el acceso en **redes privadas** (lo necesita el celular).

## Plan de vuelo

En FlyWithFer, arma la ruta (con SID, STAR o IAC si quieres) → «Plan para Flight Simulator (.PLN)». En el simulador, en el mapa mundial, usa **Cargar / Load** y elige el archivo. Los puntos de los procedimientos van como puntos de usuario con su posición exacta.

## Probar sin el simulador

`iniciar.bat --simular` envía un avión de prueba que vuela en círculos sobre Santiago.

## Notas

- Usa SimConnect, que viene incluido en el simulador; no hay que instalar nada en él.
- Datos enviados 5 veces por segundo: latitud, longitud, altitud, velocidad sobre el suelo, track, rumbo, velocidad vertical y velocidad indicada.
- Puerto: 8765 (se cambia en `config.json`).

## Si algo falla

- La ventana ya no se cierra sola: muestra el error y espera una tecla.
- Lo que muestra el puente queda en `puente.log`, y la instalación en `instalacion.log`, en la misma carpeta. Si algo no funciona, envía esos archivos.
- Abre `iniciar.bat` desde la carpeta descomprimida, no desde dentro del .zip.
