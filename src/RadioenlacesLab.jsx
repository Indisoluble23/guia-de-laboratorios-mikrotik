import React, { useState } from 'react';
import { IMG } from './simEngine';

const NOISE_FLOOR_DBM = -117;

const CHAIN_NODES = [
  {
    step: 1,
    id: 'router-proveedor',
    stage: 'ptp',
    name: 'PROVEEDOR (.1)',
    model: 'hAP lite TC (RB941-2nD-TC)',
    img: IMG.hap,
    band: '10.0.0.1/24 (+ Servidor .7)',
    badgeTone: 'sky',
    role: 'Borde ISP, NAT y puerto a FTP / Issabel PBX',
    interfaces: 'WAN: ether1 (NAT masquerade) · bridge1 (ether2 → EMISOR1, ether3 → Servidor 10.0.0.7/24)',
    detail: 'Aloja la puerta de enlace 10.0.0.1/24 y conecta en ether3 al servidor 10.0.0.7 (FTP e Issabel VoIP PBX).',
    nextLink: { type: 'utp', label: 'Cable UTP (ether2 → ether1 EMISOR1)' },
  },
  {
    step: 2,
    id: 'ldf5-emisor',
    stage: 'ptp',
    name: 'EMISOR1 (.2)',
    model: 'LDF 5 · RBLDF-5nD (Level 3)',
    img: IMG.ldf5,
    band: '10.0.0.2/24 · PtP 5180 MHz',
    badgeTone: 'violet',
    role: 'Transmisor troncal Punto a Punto',
    interfaces: 'bridge1 (ether1 + wlan1) · wlan1 en mode=bridge · SSID=ENLACE_TRONCAL',
    detail: 'Licencia Level 3 permite 1 enlace PtP en mode=bridge sobre canal UNII-1 no-DFS (5180 MHz).',
    nextLink: { type: 'rf-ptp', label: 'Enlace RF PtP 5 GHz (5180 MHz · WPA2-AES)' },
  },
  {
    step: 3,
    id: 'ldf5-receptor',
    stage: 'ptp',
    name: 'RECEPTOR1 (.3)',
    model: 'LDF 5 · RBLDF-5nD (Level 3)',
    img: IMG.ldf5,
    band: '10.0.0.3/24 · PtP → ether2',
    badgeTone: 'violet',
    role: 'Receptor troncal Punto a Punto',
    interfaces: 'bridge1 (wlan1 + ether1) · wlan1 en mode=station-bridge',
    detail: 'Recibe el enlace troncal de 5180 MHz y entrega conectividad por cable al puerto ether2 del OMNITIK.',
    nextLink: { type: 'utp', label: 'Cable UTP (ether1 → ether2 OMNITIK)' },
  },
  {
    step: 4,
    id: 'omnitik-ptmp',
    stage: 'ptmp',
    name: 'OMNITIK (.4)',
    model: 'OmniTIK 5 ac (Level 4)',
    img: IMG.omnitik,
    band: '10.0.0.4/24 · PtMP 5745 MHz',
    badgeTone: 'violet',
    role: 'Radiobase Punto a Multipunto 360° (7.5 dBi)',
    interfaces: 'bridge1 (ether2 + wlan1) · wlan1 en mode=ap-bridge (default-forwarding=no)',
    detail: 'Recibe el backhaul en ether2 (tal como exige la guía WinBox del PDF) y emite SSID OMNITIK_PTMP en 5745 MHz.',
    nextLink: { type: 'rf-ptmp', label: 'Enlace RF PtMP 5 GHz (5745 MHz · 360°)' },
  },
  {
    step: 5,
    id: 'ldf5-cliente',
    stage: 'ptmp',
    name: 'RECEPTOR2-CPE (.5)',
    model: 'LDF 5 · RBLDF-5nD (Level 3)',
    img: IMG.ldf5,
    band: '10.0.0.5/24 · CPE 5 GHz',
    badgeTone: 'violet',
    role: 'Estación suscriptora exterior',
    interfaces: 'L2: bridge1 (wlan1 + ether1) station-bridge · L3 alt.: wlan1 station + ether1 192.168.50.1/24',
    detail: 'Apuntado al OMNITIK en 5745 MHz; desciende por cable Ethernet hacia ether1 de ROUTER_LOCAL.',
    nextLink: { type: 'utp', label: 'Cable UTP bajada CPE (ether1 → ether1 ROUTER_LOCAL)' },
  },
  {
    step: 6,
    id: 'router-local',
    stage: 'ptmp',
    name: 'ROUTER_LOCAL (.6)',
    model: 'hAP lite TC (RB941-2nD-TC)',
    img: IMG.hap,
    band: '10.0.0.6/24 · Wi-Fi 2.4 GHz',
    badgeTone: 'emerald',
    role: 'AP interior 2.4 GHz y acceso PC-Local',
    interfaces: 'L2 PDF: bridge1 (ether1 + ether2 + wlan1 ap-bridge) 10.0.0.6/24 · L3 alt.: WAN 192.168.50.2 / LAN 192.168.88.1',
    detail: 'En modo L2 del laboratorio extiende 10.0.0.0/24 hasta PC-Local (.20); en modo L3 crea subred propia con NAT.',
    nextLink: null,
  },
];

const SCENARIO_CONFIGS = {
  scenarioA: {
    id: 'scenarioA',
    badge: 'Escenario A · Recomendado entre equipos MikroTik',
    title: 'Puente Transparente Capa 2 con station-bridge',
    rationale:
      'station-bridge es una extensión propietaria de MikroTik (disponible en el paquete clásico wireless de RouterOS v6/v7 y en wifi v7.13+ entre radios MikroTik) que emplea tramas 802.11 de 4 direcciones MAC (RA, TA, DA, SA). Esto permite transportar de forma nativa múltiples direcciones MAC detrás de ether1 dentro del mismo segmento IP (10.0.0.0/24) sin doble NAT ni traducción ARP.',
    winboxSteps: [
      {
        title: '1. Crear perfil de seguridad WPA2-AES',
        v3: 'Menú Wireless > pestaña Security Profiles > botón [+]: Name=perfil-enlace, Mode=dynamic keys, marcar únicamente WPA2 PSK y Unicast/Group Ciphers=aes ccm. Ingresar WPA2 Pre-Shared Key.',
        v4: 'Panel izquierdo Wireless > Security Profiles > New: Name=perfil-enlace, Mode=dynamic-keys, Authentication Types=WPA2 PSK, Ciphers=aes-ccm y clave compartida idéntica al Emisor/OmniTik.',
      },
      {
        title: '2. Configurar wlan1 en mode=station-bridge',
        v3: 'Wireless > WiFi Interfaces > doble clic en wlan1 > pestaña Wireless (activar Advanced Mode): Mode=station bridge, Band=5GHz-A/N (o 5GHz-A/N/AC), Frequency=5180 (misma del AP), SSID=ENLACE_TRONCAL, Security Profile=perfil-enlace.',
        v4: 'Wireless > WiFi Interfaces > wlan1: desplegar vista avanzada, ajustar Mode=station-bridge, Band=5ghz-a/n, Frequency=5180, SSID=ENLACE_TRONCAL y Security Profile=perfil-enlace. Aplicar y habilitar interfaz.',
      },
      {
        title: '3. Crear bridge1 y unir puertos físicos + inalámbricos',
        v3: 'Menú Bridge > pestaña Bridge > [+]: Name=bridge1. Luego ir a pestaña Ports > [+] y añadir Interface=ether1 (Bridge=bridge1) y repetir para Interface=wlan1 (Bridge=bridge1).',
        v4: 'Bridge > Bridges > New (Name=bridge1). Cambiar a Bridge > Ports > New para asociar tanto ether1 como wlan1 dentro de bridge1.',
      },
      {
        title: '4. Asignar IP de gestión sobre bridge1 (nunca en esclavas)',
        v3: 'IP > Addresses > [+]: Address=10.0.0.3/24, Interface=bridge1 (o en IP > DHCP Client > [+] elegir Interface=bridge1). Jamás asignar la IP sobre ether1 o wlan1 una vez puenteadas.',
        v4: 'IP > Addresses > New (Interface=bridge1, Address=10.0.0.3/24) o IP > DHCP Client > New sobre Interface=bridge1 para administración remota.',
      },
    ],
    cliV6: `# RouterOS v6 (paquete wireless clásico) — LDF 5 en station-bridge (Capa 2)
/system identity set name=LDF5-RECEPTOR-L2

/interface bridge
add name=bridge1 protocol-mode=rstp comment="Puente transparente L2"

/interface wireless security-profiles
add name=perfil-enlace mode=dynamic-keys authentication-types=wpa2-psk \\
    unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="Teleco2UMSS2026"

/interface wireless
set [ find default-name=wlan1 ] disabled=no mode=station-bridge band=5ghz-a/n \\
    channel-width=20/40mhz-Ce frequency=5180 ssid="ENLACE_TRONCAL" \\
    security-profile=perfil-enlace wireless-protocol=802.11

/interface bridge port
add bridge=bridge1 interface=ether1
add bridge=bridge1 interface=wlan1

# Gestión L3 SIEMPRE sobre el maestro bridge1 (nunca sobre wlan1 ni ether1)
/ip address
add address=10.0.0.3/24 interface=bridge1 comment="IP Gestion LDF5"
/ip route
add dst-address=0.0.0.0/0 gateway=10.0.0.1`,
    cliV7: `# RouterOS v7 — LDF 5 (RBLDF-5nD usa paquete wireless; en AC con wifi v7.13+ ver nota al pie)
/system identity set name=LDF5-RECEPTOR-L2-V7

/interface bridge
add name=bridge1 protocol-mode=rstp

/interface wireless security-profiles
add name=perfil-enlace mode=dynamic-keys authentication-types=wpa2-psk \\
    unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="Teleco2UMSS2026"

/interface wireless
set [ find default-name=wlan1 ] disabled=no mode=station-bridge band=5ghz-a/n \\
    channel-width=20/40mhz-Ce frequency=5180 ssid="ENLACE_TRONCAL" \\
    security-profile=perfil-enlace

/interface bridge port
add bridge=bridge1 interface=ether1
add bridge=bridge1 interface=wlan1

/ip dhcp-client
add interface=bridge1 disabled=no

# Nota driver moderno wifi-qcom (v7.13+ contra AP MikroTik wifi):
# /interface wifi set wifi1 configuration.mode=station-bridge configuration.ssid="ENLACE_TRONCAL" \\
#     security.authentication-types=wpa2-psk security.passphrase="Teleco2UMSS2026" disabled=no`,
  },
  scenarioB1: {
    id: 'scenarioB1',
    badge: 'Opción B1 · Recomendada sin station-bridge (Enrutado L3)',
    title: 'Cliente CPE Enrutado Capa 3 con mode=station',
    rationale:
      'Cuando el radio usa drivers wifiwave2 / wifi-qcom antiguos o se conecta a un AP de otro fabricante (Ubiquiti, Cambium, TP-Link), el estándar IEEE 802.11 opera con tramas de solo 3 direcciones MAC: si metes wlan1 (mode=station) en un bridge, el AP rechaza las MACs detrás de ether1. La solución limpia y escalable es separar dominios L3: wlan1 como WAN y ether1 como LAN enrutada.',
    winboxSteps: [
      {
        title: '1. No crear bridge entre wlan1 y ether1',
        v3: 'En Bridge > Ports verificar que wlan1 y ether1 NO estén unidos en ningún bridge (si existe configuración por defecto, eliminar los puertos del bridge).',
        v4: 'Bridge > Ports: asegurarse de que wlan1 y ether1 permanezcan como interfaces independientes Capa 3.',
      },
      {
        title: '2. Configurar wlan1 como interfaz WAN en mode=station',
        v3: 'Wireless > WiFi Interfaces > wlan1: Mode=station, Band=5GHz-A/N, Frequency=5745 (UNII-3 no-DFS), SSID=OMNITIK_PTMP, Security Profile=perfil-enlace. Luego en IP > DHCP Client > [+] elegir Interface=wlan1 (Add Default Route=yes).',
        v4: 'Wireless (o WiFi) > wlan1/wifi1: Mode=station, Frequency=5745, SSID=OMNITIK_PTMP y perfil WPA2-PSK. En IP > DHCP Client > New asociar directamente Interface=wlan1 (o IP fija 10.0.0.5/24).',
      },
      {
        title: '3. Configurar ether1 como LAN independiente con DHCP Server',
        v3: 'IP > Addresses > [+]: Address=192.168.50.1/24, Interface=ether1. Después ir a IP > DHCP Server > botón DHCP Setup seleccionando DHCP Server Interface=ether1.',
        v4: 'IP > Addresses > New: Address=192.168.50.1/24 en Interface=ether1. Ejecutar IP > DHCP Server > DHCP Setup sobre ether1 para entregar IPs al router o PC interior.',
      },
      {
        title: '4. Activar NAT masquerade hacia wlan1 (o rutas estáticas)',
        v3: 'IP > Firewall > pestaña NAT > [+]: pestaña General Chain=srcnat, Out. Interface=wlan1; pestaña Action elegir Action=masquerade.',
        v4: 'IP > Firewall > NAT > New: Chain=srcnat, Out. Interface=wlan1 y Action=masquerade (o declarar ruta estática de retorno 192.168.50.0/24 en el router superior si se desea evitar NAT).',
      },
    ],
    cliV6: `# RouterOS v6 — Opción B1: CPE Enrutado Capa 3 (mode=station sin bridge)
/system identity set name=LDF5-CPE-L3

/interface wireless security-profiles
add name=perfil-enlace mode=dynamic-keys authentication-types=wpa2-psk \\
    unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="Teleco2UMSS2026"

# 1) wlan1 actúa como WAN estándar IEEE 802.11 (3 direcciones MAC) en canal UNII-3 no-DFS
/interface wireless
set [ find default-name=wlan1 ] disabled=no mode=station band=5ghz-a/n \\
    channel-width=20/40mhz-Ce frequency=5745 ssid="OMNITIK_PTMP" security-profile=perfil-enlace

/ip dhcp-client
add interface=wlan1 add-default-route=yes use-peer-dns=yes disabled=no

# 2) ether1 actúa como LAN independiente hacia el domicilio
/ip address
add address=192.168.50.1/24 interface=ether1 comment="LAN CPE L3"

/ip pool
add name=pool-cpe ranges=192.168.50.10-192.168.50.100
/ip dhcp-server
add name=dhcp-cpe interface=ether1 address-pool=pool-cpe disabled=no
/ip dhcp-server network
add address=192.168.50.0/24 gateway=192.168.50.1 dns-server=8.8.8.8,1.1.1.1

# 3) Traducción NAT de salida por la interfaz inalámbrica
/ip firewall nat
add chain=srcnat out-interface=wlan1 action=masquerade comment="NAT salida RF"`,
    cliV7: `# RouterOS v7 (compatible con driver moderno wifi-qcom / wifiwave2 y wireless clásico)
/system identity set name=LDF5-CPE-L3-V7

# Si el equipo usa paquete wifi moderno (802.11ac Wave2):
/interface wifi
set [ find default-name=wifi1 ] disabled=no \\
    channel.frequency=5745 configuration.mode=station configuration.ssid="OMNITIK_PTMP" \\
    security.authentication-types=wpa2-psk security.passphrase="Teleco2UMSS2026"

# (En RBLDF-5nD con paquete wireless clásico reemplazar wifi1 por wlan1 con mode=station)

/ip dhcp-client
add interface=wifi1 disabled=no

/ip address
add address=192.168.50.1/24 interface=ether1

/ip pool
add name=pool-cpe ranges=192.168.50.10-192.168.50.100
/ip dhcp-server
add name=dhcp-cpe interface=ether1 address-pool=pool-cpe disabled=no
/ip dhcp-server network
add address=192.168.50.0/24 gateway=192.168.50.1 dns-server=8.8.8.8,1.1.1.1

/ip firewall nat
add chain=srcnat out-interface=wifi1 action=masquerade`,
  },
  scenarioB2: {
    id: 'scenarioB2',
    badge: 'Opción B2 · Compatibilidad L2 limitada',
    title: 'Puente con traducción MAC usando mode=station-pseudobridge',
    rationale:
      'station-pseudobridge permite unir wlan1 y ether1 dentro de bridge1 contra cualquier AP estándar de 3 direcciones MAC, emulando un puente Capa 2 mediante una tabla interna de traducción MAC-a-IP (ARP NAT) que sustituye la MAC origen de los paquetes salientes por la MAC propia de wlan1.',
    warning:
      'Advertencia técnica (ARP NAT): station-pseudobridge mantiene mapeo fiable para UN solo host detrás de ether1. Con múltiples clientes DHCP simultáneos (porque DHCP usa tramas broadcast antes de tener IP asignada), tráfico IPv6 o protocolos L2 no-IP (PPPoE múltiple, VLANs con varias MACs), ocurren colisiones de tabla y pérdida de sesiones. Úselo únicamente para conectar un único router WAN o un solo equipo final cuando sea imposible enrutar en Capa 3.',
    winboxSteps: [
      {
        title: '1. Configurar wlan1 en mode=station-pseudobridge',
        v3: 'Wireless > WiFi Interfaces > wlan1 > pestaña Wireless (Advanced Mode activo): seleccionar Mode=station pseudobridge, Frequency=5745 (UNII-3 no-DFS), SSID=OMNITIK_PTMP y Security Profile=perfil-enlace.',
        v4: 'Wireless > WiFi Interfaces > wlan1: desplegar opciones avanzadas y fijar Mode=station-pseudobridge, Frequency=5745 con el SSID OMNITIK_PTMP y perfil WPA2-PSK del AP.',
      },
      {
        title: '2. Unir wlan1 y ether1 en bridge1',
        v3: 'Bridge > Bridge > [+]: crear bridge1. En Bridge > Ports > [+] agregar Interface=ether1 y Interface=wlan1 asociados a bridge1.',
        v4: 'Bridge > Bridges > New (bridge1) y en Bridge > Ports > New incorporar ether1 y wlan1.',
      },
      {
        title: '3. Conectar un único dispositivo o WAN detrás de ether1',
        v3: 'IP > DHCP Client (o IP fija de gestión) sobre Interface=bridge1. Conectar en ether1 únicamente la boca WAN ether1 del Router Local (1 sola MAC hacia el pseudobridge).',
        v4: 'IP > Addresses / DHCP Client sobre bridge1, verificando que detrás de ether1 exista una sola MAC activa (ej. puerto WAN del router domiciliario).',
      },
    ],
    cliV6: `# RouterOS v6 — Opción B2: Compatibilidad L2 con station-pseudobridge
/system identity set name=LDF5-PSEUDOBRIDGE

/interface bridge
add name=bridge1 protocol-mode=none comment="Pseudobridge L2 (1 sola MAC recomendada)"

/interface wireless security-profiles
add name=perfil-enlace mode=dynamic-keys authentication-types=wpa2-psk \\
    unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="Teleco2UMSS2026"

/interface wireless
set [ find default-name=wlan1 ] disabled=no mode=station-pseudobridge band=5ghz-a/n \\
    channel-width=20/40mhz-Ce frequency=5745 ssid="OMNITIK_PTMP" security-profile=perfil-enlace

/interface bridge port
add bridge=bridge1 interface=ether1
add bridge=bridge1 interface=wlan1

/ip dhcp-client
add interface=bridge1 disabled=no`,
    cliV7: `# RouterOS v7 (paquete wireless clásico; NO disponible en driver wifi-qcom Wave2)
/system identity set name=LDF5-PSEUDOBRIDGE-V7

/interface bridge
add name=bridge1 protocol-mode=none

/interface wireless security-profiles
add name=perfil-enlace mode=dynamic-keys authentication-types=wpa2-psk \\
    unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="Teleco2UMSS2026"

/interface wireless
set [ find default-name=wlan1 ] disabled=no mode=station-pseudobridge band=5ghz-a/n \\
    channel-width=20/40mhz-Ce frequency=5745 ssid="OMNITIK_PTMP" security-profile=perfil-enlace

/interface bridge port
add bridge=bridge1 interface=ether1
add bridge=bridge1 interface=wlan1

/ip dhcp-client
add interface=bridge1 disabled=no`,
  },
};

const INITIAL_MATERIALS = [
  {
    id: 'los',
    material: 'Línea de vista libre (LOS)',
    refRssi: -54,
    refCcq: 99,
    physics: 'Referencia despejada sin obstrucción en la primera Zona de Fresnel.',
  },
  {
    id: 'pvc-3mm',
    material: 'Lámina de PVC (3 mm)',
    refRssi: -57,
    refCcq: 94,
    physics: 'Dieléctrico plástico seco de baja constante dieléctrica; atenuación leve.',
  },
  {
    id: 'madera-13mm',
    material: 'Tabla de Madera (13 mm)',
    refRssi: -62,
    refCcq: 86,
    physics: 'Absorción moderada en 5 GHz proporcional a la densidad y humedad de la fibra.',
  },
  {
    id: 'vidrio-4mm',
    material: 'Vidrio plano (4 mm)',
    refRssi: -64,
    refCcq: 82,
    physics: 'Reflexión especular parcial y cambio de fase al atravesar la lámina.',
  },
  {
    id: 'rejilla-h',
    material: 'Rejilla metálica — varillas Horizontales',
    refRssi: -67,
    refCcq: 76,
    physics: 'Polarización cruzada respecto al campo eléctrico VERTICAL del LDF 5: deja pasar mayor energía que la rejilla vertical.',
  },
  {
    id: 'rejilla-v',
    material: 'Rejilla metálica — varillas Verticales',
    refRssi: -75,
    refCcq: 68,
    physics: 'Varillas paralelas al vector E vertical del LDF 5 inducen corrientes que reflejan y atenúan fuertemente el haz.',
  },
  {
    id: 'placa-metal-2mm',
    material: 'Placa metálica sólida (2 mm)',
    refRssi: -83,
    refCcq: 58,
    physics: 'Bloqueo directo casi total; la señal residual llega solo por difracción de bordes y rebotes en paredes del aula.',
  },
];

const FIELD_CHECKLIST = [
  {
    id: 'chk-ess',
    title: 'Asociación RF (running / connected to ess)',
    detail: 'En Wireless > Interfaces aparece la bandera R (Running) y en Wireless > Registration figura la MAC remota con uptime estable y tasas MCS negociadas.',
  },
  {
    id: 'chk-ping',
    title: 'Ping continuo sin pérdida de tramas',
    detail: 'Ejecutar /ping 10.0.0.1 count=20 desde el Router Local verificando packet-loss=0% y tiempos estables (< 3–5 ms en cadena completa).',
  },
  {
    id: 'chk-traceroute',
    title: 'Diferencia de saltos en Traceroute (Capa 2 vs. Capa 3)',
    detail: 'En modo L2 del PDF (station-bridge, red única 10.0.0.0/24), PC-Local (.20) alcanza al servidor 10.0.0.7 en 1 salto directo y a 8.8.8.8 vía 10.0.0.1; en modo L3 (sin station-bridge) aparecen los saltos extra 192.168.88.1 y 192.168.50.1.',
  },
  {
    id: 'chk-btest',
    title: 'Prueba de capacidad con Tools > Bandwidth Test',
    detail: 'Medir throughput real (Direction=receive/transmit, Protocol=tcp y udp) vigilando Resources > CPU Load (el generador TCP interno puede saturar la CPU del hAP lite antes que el aire).',
  },
  {
    id: 'chk-services',
    title: 'Servicios aplicados hacia el Servidor .7 (10.0.0.7): FTP y Telefonía VoIP',
    detail: 'Validar transferencia sostenida de archivos contra el servidor FTP (10.0.0.7 conectado en ether3 de PROVEEDOR) y llamadas SIP/RTP en central Issabel PBX (10.0.0.7) con softphones Linphone sin cortes ni jitter.',
  },
];

const COMMON_ERRORS = [
  {
    id: 'err-dfs',
    badge: 'Error RF #1 · Frecuencia',
    title: 'Dejar frequency=auto y sufrir cortes por radar DFS',
    desc: 'En 5 GHz, frequency=auto suele caer en canales DFS (5260–5700 MHz), obligando a esperas CAC de 60 s (o 10 min en weather-radar) y desconexiones súbitas ante falsos positivos. Fije canales limpios sin DFS en UNII-1 (5180–5240 MHz) o UNII-3 (5745–5825 MHz).',
  },
  {
    id: 'err-txpower',
    badge: 'Error RF #2 · Saturación en aula',
    title: 'Potencia Tx por defecto a 2 metros de distancia',
    desc: 'Con los LDF 5 enfrentados en mesa de laboratorio, la potencia máxima produce RSSI de -15 a -30 dBm que satura el amplificador LNA receptor y desploma el CCQ. Reduzca tx-power (2 a 5 dBm con all-rates-fixed) para mantener RSSI entre -50 y -65 dBm.',
  },
  {
    id: 'err-slave-ip',
    badge: 'Error L2 #3 · Bridge Slave',
    title: 'Asignar IP a interfaz esclava u olvidar ether1 en el bridge',
    desc: 'Cuando wlan1 y ether1 pertenecen a bridge1, toda IP o DHCP Client debe configurarse sobre bridge1 (ponerla en wlan1 o ether1 genera rutas inválidas/en rojo). Asimismo, olvidar añadir ether1 en Bridge > Ports deja aislado al equipo conectado por cable.',
  },
];

function evaluateLinkHealth(rssi, ccq) {
  if (!Number.isFinite(rssi) || !Number.isFinite(ccq)) {
    return { label: 'Sin lectura', cls: 'bg-slate-800 text-slate-300 border-slate-700' };
  }
  if (rssi > -40) {
    return { label: 'Saturación (> -40 dBm)', cls: 'bg-amber-950/70 text-amber-300 border-amber-700/60' };
  }
  if (rssi >= -65 && ccq >= 90) {
    return { label: 'Óptimo', cls: 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60' };
  }
  if (rssi >= -73 && ccq >= 75) {
    return { label: 'Aceptable', cls: 'bg-sky-950/70 text-sky-300 border-sky-700/60' };
  }
  return { label: 'Degradado', cls: 'bg-rose-950/70 text-rose-300 border-rose-700/60' };
}

export default function RadioenlacesLab({ lessonId }) {
  const [mainTab, setMainTab] = useState('A'); // 'A' | 'B'
  const [subOptionB, setSubOptionB] = useState('scenarioB1'); // 'scenarioB1' | 'scenarioB2'
  const [viewMode, setViewMode] = useState('winbox'); // 'winbox' | 'cli'
  const [winboxVer, setWinboxVer] = useState('v3'); // 'v3' | 'v4'
  const [rosVer, setRosVer] = useState('v6'); // 'v6' | 'v7'
  const [copiedKey, setCopiedKey] = useState('');
  const [distanceKm, setDistanceKm] = useState(1.2);
  const [freqGhz, setFreqGhz] = useState(() => (lessonId === 'm4-ptmp-omnitik' ? 5.745 : 5.18));

  const [measurements, setMeasurements] = useState(() =>
    INITIAL_MATERIALS.map((m) => ({
      id: m.id,
      rssi: String(m.refRssi),
      ccq: String(m.refCcq),
    }))
  );

  const [checkedItems, setCheckedItems] = useState({
    'chk-ess': true,
    'chk-ping': false,
    'chk-traceroute': false,
    'chk-btest': false,
    'chk-services': false,
  });

  const activeStage = lessonId === 'm4-ptmp-omnitik' ? 'ptmp' : 'ptp';
  const activeConfig =
    mainTab === 'A' ? SCENARIO_CONFIGS.scenarioA : SCENARIO_CONFIGS[subOptionB];
  const activeCliText = rosVer === 'v6' ? activeConfig.cliV6 : activeConfig.cliV7;

  const losEntry = measurements.find((m) => m.id === 'los');
  const losRssiNum = losEntry ? Number(losEntry.rssi) : -54;

  // Radio de primera zona de Fresnel (metros): r = 17.32 * sqrt(d_km / (4 * f_GHz))
  const fresnelRadius = (17.32 * Math.sqrt(distanceKm / (4 * freqGhz))).toFixed(2);
  const fresnelClear60 = (Number(fresnelRadius) * 0.6).toFixed(2);

  const handleCopyCli = async () => {
    const key = `${activeConfig.id}-${rosVer}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeCliText);
      }
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? '' : prev));
      }, 2000);
    } catch {
      setCopiedKey(key);
    }
  };

  const handleMeasurementChange = (id, field, value) => {
    setMeasurements((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const handleResetMeasurements = () => {
    setMeasurements(
      INITIAL_MATERIALS.map((m) => ({
        id: m.id,
        rssi: String(m.refRssi),
        ccq: String(m.refCcq),
      }))
    );
  };

  const handleClearMeasurements = () => {
    setMeasurements(
      INITIAL_MATERIALS.map((m) => ({
        id: m.id,
        rssi: '',
        ccq: '',
      }))
    );
  };

  const toggleCheck = (id) => {
    setCheckedItems((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const badgeToneClasses = {
    sky: 'bg-sky-950/70 text-sky-300 border-sky-700/60',
    violet: 'bg-violet-950/70 text-violet-300 border-violet-700/60',
    emerald: 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60',
  };

  return (
    <div className="space-y-6">
      {/* =================================================================== */}
      {/* BLOQUE A: Cadena completa del radioenlace (6 nodos)                 */}
      {/* =================================================================== */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-700/60 bg-violet-950/60 px-2.5 py-0.5 text-xs font-medium text-violet-300">
              Bloque A · Arquitectura Extremo a Extremo (6 Nodos)
            </span>
            <h3 className="mt-1.5 text-base font-semibold text-white">
              Cadena Completa del Laboratorio: Troncal PtP (LDF 5) + Distribución PtMP (OmniTik) + Abonado
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Secuencia real de equipos del laboratorio de Telecomunicaciones 2 (UMSS), combinando enlaces exteriores en 5 GHz y acceso local en 2.4 GHz.
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-300">
            Foco lección actual:{' '}
            <span className="font-semibold text-sky-300">
              {activeStage === 'ptp' ? 'Tramo 1–3 (.1 a .3 · Enlace PtP)' : 'Tramo 4–6 (.4 a .6 · PtMP OmniTik + CPE)'}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-sky-800/60 bg-sky-950/35 p-3 text-xs text-slate-300 leading-relaxed">
          <strong className="text-sky-300">Nota de estandarización respecto a los PDFs de clase:</strong>{' '}
          En los apuntes originales (<code className="text-slate-200">CONFIGURACIÓN_DE_LA_RED.pdf</code> y <code className="text-slate-200">Radio enlace omni.pdf</code>) se empleó direccionamiento <code className="text-slate-200">10.0.0.0/8</code> (o el bloque público <code className="text-slate-200">200.0.0.0/8</code> en Gestión 2/2024) y canal <code className="text-slate-200">5500 MHz</code>. En esta guía se conserva exactamente la numeración de hosts <strong className="text-white">.1 (PROVEEDOR) a .6 (ROUTER_LOCAL) + .7 (Servidor FTP / Issabel VoIP)</strong> estandarizada sobre <strong className="text-emerald-300">10.0.0.0/24 (RFC 1918)</strong> y frecuencias fijas <strong className="text-violet-300">no-DFS (5180 MHz PtP / 5745 MHz PtMP)</strong> para evitar bloqueos de 1 a 10 minutos por detección de radar CAC e interferencia co-canal.
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {CHAIN_NODES.map((node) => {
            const isHighlighted = node.stage === activeStage;
            return (
              <div
                key={node.id}
                className={`rounded-xl border p-3.5 flex flex-col justify-between transition-colors ${
                  isHighlighted
                    ? 'border-violet-600/70 bg-slate-950/90 shadow-sm shadow-violet-950/40'
                    : 'border-slate-800 bg-slate-950/60'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-violet-600 text-xs font-bold text-white">
                        {node.step}
                      </span>
                      {node.name}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-xs font-medium ${
                        badgeToneClasses[node.badgeTone]
                      }`}
                    >
                      {node.band}
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="h-14 w-14 shrink-0 rounded-lg border border-slate-800 bg-slate-900/90 p-1.5 flex items-center justify-center">
                      <img
                        src={node.img}
                        alt={node.model}
                        className="max-h-full max-w-full object-contain"
                        loading="lazy"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-sky-300 truncate">{node.model}</div>
                      <div className="text-xs text-slate-300">{node.role}</div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-800/90 bg-slate-900/80 px-2.5 py-2 text-xs font-mono text-slate-200">
                    {node.interfaces}
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{node.detail}</p>
                </div>

                {node.nextLink && (
                  <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between text-xs">
                    <span className="text-slate-400">Siguiente salto:</span>
                    <span
                      className={`font-medium ${
                        node.nextLink.type === 'utp' ? 'text-sky-300' : 'text-violet-300'
                      }`}
                    >
                      {node.nextLink.type === 'utp' ? '⚡ ' : '📡 '}
                      {node.nextLink.label}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* =================================================================== */}
      {/* BLOQUE B: Selector Interactivo — Doble Configuración del LDF 5      */}
      {/* =================================================================== */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-4">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-700/60 bg-sky-950/60 px-2.5 py-0.5 text-xs font-medium text-sky-300">
            Bloque B · Doble Configuración del LDF 5 (Receptor PtP / CPE Cliente PtMP)
          </span>
          <h3 className="text-base font-semibold text-white">
            Selector Interactivo: Puente Capa 2 (station-bridge) vs. Alternativas sin station-bridge
          </h3>
          <p className="text-xs text-slate-400">
            Compara la configuración transparente propietaria de MikroTik frente a escenarios con driver wifi-qcom / wifiwave2 o APs de terceros donde el estándar IEEE 802.11 usa tramas de 3 direcciones MAC.
          </p>
        </div>

        {/* Pestañas principales Escenario A vs Escenario B */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setMainTab('A')}
            className={`rounded-xl border p-3 text-left transition-colors ${
              mainTab === 'A'
                ? 'border-violet-500 bg-violet-950/40 text-white'
                : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-violet-300">
                Pestaña 1 · Escenario A
              </span>
              <span className="rounded bg-violet-600/30 px-2 py-0.5 text-xs text-violet-200">
                Capa 2 Transparente
              </span>
            </div>
            <div className="mt-1 text-sm font-semibold">Con station-bridge (4 direcciones MAC)</div>
            <div className="mt-0.5 text-xs text-slate-400">
              Mismo segmento IP (10.0.0.0/24) sin doble NAT entre equipos MikroTik.
            </div>
          </button>

          <button
            type="button"
            onClick={() => setMainTab('B')}
            className={`rounded-xl border p-3 text-left transition-colors ${
              mainTab === 'B'
                ? 'border-sky-500 bg-sky-950/40 text-white'
                : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-sky-300">
                Pestaña 2 · Escenario B
              </span>
              <span className="rounded bg-sky-600/30 px-2 py-0.5 text-xs text-sky-200">
                Sin station-bridge
              </span>
            </div>
            <div className="mt-1 text-sm font-semibold">Alternativa L3 (station) o station-pseudobridge</div>
            <div className="mt-0.5 text-xs text-slate-400">
              Para drivers wifiwave2 / wifi-qcom o cuando el AP central no es MikroTik.
            </div>
          </button>
        </div>

        {/* Sub-selector en Escenario B */}
        {mainTab === 'B' && (
          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-2.5">
            <div className="text-xs text-slate-300 leading-relaxed">
              <strong className="text-sky-300">¿Por qué falla un bridge normal con mode=station?</strong>{' '}
              El estándar IEEE 802.11 envía solo 3 direcciones MAC en la cabecera inalámbrica; el AP espera que todo tráfico provenga exclusivamente de la MAC de <code className="text-sky-300">wlan1</code>. Elige una de las dos soluciones disponibles:
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSubOptionB('scenarioB1')}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  subOptionB === 'scenarioB1'
                    ? 'border-sky-500 bg-sky-600/25 text-white'
                    : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                }`}
              >
                Opción B1 (Recomendada): Enrutado L3 con mode=station + NAT
              </button>
              <button
                type="button"
                onClick={() => setSubOptionB('scenarioB2')}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  subOptionB === 'scenarioB2'
                    ? 'border-amber-500 bg-amber-600/20 text-amber-100'
                    : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                }`}
              >
                Opción B2 (Compatibilidad L2): mode=station-pseudobridge
              </button>
            </div>
          </div>
        )}

        {/* Fundamento y advertencias del escenario activo */}
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-medium text-violet-300">{activeConfig.badge}</span>
              <h4 className="text-sm font-semibold text-white">{activeConfig.title}</h4>
            </div>
            {/* Controles WinBox vs CLI */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setViewMode('winbox')}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  viewMode === 'winbox'
                    ? 'bg-violet-600 text-white'
                    : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                Pasos WinBox (v3 y v4)
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cli')}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  viewMode === 'cli'
                    ? 'bg-sky-600 text-white'
                    : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                Comandos CLI (RouterOS v6 y v7)
              </button>
            </div>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">{activeConfig.rationale}</p>

          {activeConfig.warning && (
            <div className="rounded-lg border border-amber-700/70 bg-amber-950/50 p-3 text-xs text-amber-200 leading-relaxed">
              <strong className="font-semibold text-amber-300">Limitación crítica de protocolo: </strong>
              {activeConfig.warning}
            </div>
          )}

          {viewMode === 'winbox' ? (
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-medium text-slate-400">
                  Selecciona versión de interfaz gráfica WinBox:
                </span>
                <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-0.5">
                  <button
                    type="button"
                    onClick={() => setWinboxVer('v3')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      winboxVer === 'v3' ? 'bg-violet-600 text-white' : 'text-slate-300'
                    }`}
                  >
                    WinBox v3 (Clásico)
                  </button>
                  <button
                    type="button"
                    onClick={() => setWinboxVer('v4')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      winboxVer === 'v4' ? 'bg-violet-600 text-white' : 'text-slate-300'
                    }`}
                  >
                    WinBox v4 (Nuevo UI)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {activeConfig.winboxSteps.map((st) => (
                  <div
                    key={st.title}
                    className="rounded-lg border border-slate-800 bg-slate-900/80 p-3 space-y-1.5"
                  >
                    <div className="text-xs font-semibold text-sky-300">{st.title}</div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {winboxVer === 'v3' ? st.v3 : st.v4}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-0.5">
                  <button
                    type="button"
                    onClick={() => setRosVer('v6')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      rosVer === 'v6' ? 'bg-sky-600 text-white' : 'text-slate-300'
                    }`}
                  >
                    RouterOS v6
                  </button>
                  <button
                    type="button"
                    onClick={() => setRosVer('v7')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      rosVer === 'v7' ? 'bg-sky-600 text-white' : 'text-slate-300'
                    }`}
                  >
                    RouterOS v7
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleCopyCli}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700/70 bg-emerald-950/60 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-900/50 transition-colors"
                >
                  {copiedKey === `${activeConfig.id}-${rosVer}`
                    ? '✓ Script copiado al portapapeles'
                    : 'Copiar comandos CLI'}
                </button>
              </div>

              <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/95 p-3.5 text-xs font-mono text-emerald-300 leading-relaxed">
                {activeCliText}
              </pre>
            </div>
          )}
        </div>
      </section>

      {/* =================================================================== */}
      {/* BLOQUE C: Práctica de Campo RF, Alineación y Tabla Editable         */}
      {/* =================================================================== */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-5">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-700/60 bg-emerald-950/60 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
            Bloque C · Práctica de Campo RF, Alineación y Medición con Materiales
          </span>
          <h3 className="mt-1.5 text-base font-semibold text-white">
            Apuntamiento Físico, Registro Editable de Atenuación y Verificación de Servicios
          </h3>
        </div>

        {/* C.1 Apuntamiento Scan / Align y tabla de métricas */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-violet-300">
              1. Procedimiento de Apuntamiento (Scan &amp; Align)
            </h4>
            <ul className="space-y-2 text-xs text-slate-300 leading-relaxed">
              <li>
                <strong className="text-white">Wireless &gt; Scan:</strong> Permite descubrir la MAC, canal, SSID y nivel preliminar de señal del Emisor u OmniTik antes de asociar, además de identificar interferencia co-canal.
              </li>
              <li>
                <strong className="text-white">Wireless &gt; Align (Audio Beep):</strong> Con la MAC remota filtrada y <code className="text-sky-300">Audio Monitor</code> activado, el LDF 5 emite pitidos cuya cadencia aumenta al mejorar el RSSI, permitiendo ajustar azimut y elevación en mástil o plato parabólico sin mirar la pantalla.
              </li>
              <li>
                <strong className="text-white">Wireless &gt; Registration:</strong> Una vez enlazado, monitoree en tiempo real <code className="text-sky-300">Signal Strength</code>, <code className="text-sky-300">Signal To Noise</code>, <code className="text-sky-300">Tx/Rx Rate</code> y <code className="text-sky-300">Tx/Rx CCQ</code>.
              </li>
            </ul>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-sky-300">
              Rangos Objetivo en Wireless &gt; Registration
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-1.5 pr-2">Métrica</th>
                    <th className="py-1.5 pr-2">Valor Óptimo</th>
                    <th className="py-1.5">Interpretación Técnica</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-slate-300">
                  <tr>
                    <td className="py-1.5 pr-2 font-mono text-white">RSSI</td>
                    <td className="py-1.5 pr-2 text-emerald-300 font-medium">-50 a -65 dBm</td>
                    <td className="py-1.5 text-slate-400">
                      Si es &gt; -40 dBm satura el receptor; &lt; -75 dBm cae modulación MCS.
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-2 font-mono text-white">SNR</td>
                    <td className="py-1.5 pr-2 text-emerald-300 font-medium">&gt; 20 dB (ideal &gt; 25 dB)</td>
                    <td className="py-1.5 text-slate-400">
                      Margen sobre el piso de ruido ({NOISE_FLOOR_DBM} dBm ref. en aula).
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-2 font-mono text-white">Tx/Rx CCQ</td>
                    <td className="py-1.5 pr-2 text-emerald-300 font-medium">&gt; 90 %</td>
                    <td className="py-1.5 text-slate-400">
                      Calidad efectiva sin reintentos por multitrayecto o Fresnel obstruida.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* C.1.b Calculadora de Primera Zona de Fresnel (5 GHz) */}
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-violet-300">
                Calculadora de Primera Zona de Fresnel (5 GHz)
              </h4>
              <p className="text-xs text-slate-400">
                Fórmula: <code className="text-slate-200">r = 17.32 × √(d_km / (4 × f_GHz))</code> · Se exige al menos un <strong className="text-emerald-300">60 % libre de obstáculos</strong> para evitar pérdidas por difracción y caída de CCQ.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setFreqGhz(5.18)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-mono transition-colors ${
                  Math.abs(freqGhz - 5.18) < 0.01
                    ? 'border-violet-500 bg-violet-600/25 text-violet-200'
                    : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                }`}
              >
                5.180 GHz (PtP UNII-1)
              </button>
              <button
                type="button"
                onClick={() => setFreqGhz(5.745)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-mono transition-colors ${
                  Math.abs(freqGhz - 5.745) < 0.01
                    ? 'border-sky-500 bg-sky-600/25 text-sky-200'
                    : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                }`}
              >
                5.745 GHz (PtMP UNII-3)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
            <label className="block rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs text-slate-300 space-y-1.5">
              <div className="flex justify-between">
                <span>Distancia del enlace (km)</span>
                <span className="font-mono font-semibold text-white">{distanceKm.toFixed(1)} km</span>
              </div>
              <input
                type="range"
                min="0.2"
                max="15"
                step="0.2"
                value={distanceKm}
                onChange={(e) => setDistanceKm(Number(e.target.value))}
                className="w-full accent-violet-400"
              />
            </label>

            <label className="block rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs text-slate-300 space-y-1.5">
              <div className="flex justify-between">
                <span>Frecuencia portadora (GHz)</span>
                <span className="font-mono font-semibold text-white">{freqGhz.toFixed(3)} GHz</span>
              </div>
              <input
                type="range"
                min="5.15"
                max="5.85"
                step="0.005"
                value={freqGhz}
                onChange={(e) => setFreqGhz(Number(e.target.value))}
                className="w-full accent-sky-400"
              />
            </label>

            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
                <div className="text-xs text-slate-400">Radio 1.ª Zona (100%)</div>
                <div className="mt-0.5 font-mono text-base font-bold text-violet-300">
                  {fresnelRadius} m
                </div>
              </div>
              <div className="rounded-lg border border-emerald-800/50 bg-emerald-950/30 p-2.5">
                <div className="text-xs text-slate-300">Despeje mín. (60%)</div>
                <div className="mt-0.5 font-mono text-base font-bold text-emerald-300">
                  {fresnelClear60} m
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* C.2 Tabla interactiva editable de materiales */}
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-white">
                2. Tabla Interactiva de Registro en Aula — Atenuación por Materiales (5 GHz)
              </h4>
              <p className="text-xs text-slate-400">
                Edita tus lecturas medidas de <code className="text-sky-300">RSSI (dBm)</code> y{' '}
                <code className="text-sky-300">CCQ (%)</code>; el sistema recalcula automáticamente{' '}
                <code className="text-emerald-300">SNR = RSSI - ({NOISE_FLOOR_DBM})</code> y la pérdida respecto a LOS.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleResetMeasurements}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                Cargar valores de referencia
              </button>
              <button
                type="button"
                onClick={handleClearMeasurements}
                className="rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:text-slate-200"
              >
                Vaciar campos
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-violet-800/50 bg-violet-950/30 p-3 text-xs text-slate-300 leading-relaxed">
            <strong className="text-violet-300">Fenómeno de Polarización Cruzada (Rejilla Horizontal vs. Vertical):</strong>{' '}
            La antena integrada del LDF 5 posee <strong className="text-white">polarización lineal vertical</strong> (campo eléctrico oscilando verticalmente). Al interponer la <strong className="text-white">rejilla con varillas verticales</strong>, los conductores son paralelos al vector campo eléctrico E, induciendo corrientes superficiales que reflejan la onda. En cambio, con las <strong className="text-white">varillas horizontales</strong> (perpendiculares al vector E / polarización cruzada), se inducen muchas menos corrientes y la señal atraviesa la rejilla con menor atenuación.
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-3">Material / Obstáculo</th>
                  <th className="py-2 pr-3">Ref. Lab (RSSI / CCQ)</th>
                  <th className="py-2 pr-3">RSSI Medido (dBm)</th>
                  <th className="py-2 pr-3">CCQ Medido (%)</th>
                  <th className="py-2 pr-3">SNR = RSSI - (-117)</th>
                  <th className="py-2 pr-3">Δ Atenuación</th>
                  <th className="py-2">Estado Enlace</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {INITIAL_MATERIALS.map((mat) => {
                  const row = measurements.find((m) => m.id === mat.id) || { rssi: '', ccq: '' };
                  const parsedRssi = row.rssi === '' ? NaN : Number(row.rssi);
                  const parsedCcq = row.ccq === '' ? NaN : Number(row.ccq);
                  const snr = Number.isFinite(parsedRssi) ? parsedRssi - NOISE_FLOOR_DBM : null;
                  const deltaLoss =
                    Number.isFinite(parsedRssi) && Number.isFinite(losRssiNum)
                      ? losRssiNum - parsedRssi
                      : null;
                  const health = evaluateLinkHealth(parsedRssi, parsedCcq);

                  return (
                    <tr key={mat.id} className="align-top">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-white">{mat.material}</div>
                        <div className="text-xs text-slate-400 mt-0.5 max-w-xs">{mat.physics}</div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-400 whitespace-nowrap">
                        {mat.refRssi} dBm · {mat.refCcq}%
                      </td>
                      <td className="py-2.5 pr-3">
                        <input
                          type="number"
                          step="1"
                          min="-115"
                          max="0"
                          aria-label={`RSSI medido para ${mat.material}`}
                          value={row.rssi}
                          onChange={(e) => handleMeasurementChange(mat.id, 'rssi', e.target.value)}
                          placeholder="-60"
                          className="w-24 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-xs text-white focus:border-sky-500 focus:outline-none"
                        />
                      </td>
                      <td className="py-2.5 pr-3">
                        <input
                          type="number"
                          step="1"
                          min="0"
                          max="100"
                          aria-label={`CCQ medido para ${mat.material}`}
                          value={row.ccq}
                          onChange={(e) => handleMeasurementChange(mat.id, 'ccq', e.target.value)}
                          placeholder="95"
                          className="w-20 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-xs text-white focus:border-sky-500 focus:outline-none"
                        />
                      </td>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-sky-300 whitespace-nowrap">
                        {snr !== null ? `${snr} dB` : '—'}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-300 whitespace-nowrap">
                        {mat.id === 'los'
                          ? '0 dB (Base)'
                          : deltaLoss !== null
                          ? `${deltaLoss > 0 ? `-${deltaLoss}` : `+${Math.abs(deltaLoss)}`} dB`
                          : '—'}
                      </td>
                      <td className="py-2.5 whitespace-nowrap">
                        <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${health.cls}`}>
                          {health.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* C.3 Verificación, Servicios (FTP + VoIP) y Errores Comunes */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-white">
                3. Checklist de Verificación y Servicios sobre el Enlace
              </h4>
              <span className="text-xs font-mono text-emerald-300">
                {Object.values(checkedItems).filter(Boolean).length}/{FIELD_CHECKLIST.length} validados
              </span>
            </div>

            <div className="space-y-2">
              {FIELD_CHECKLIST.map((item) => {
                const done = Boolean(checkedItems[item.id]);
                return (
                  <label
                    key={item.id}
                    className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${
                      done
                        ? 'border-emerald-700/60 bg-emerald-950/30'
                        : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={done}
                      onChange={() => toggleCheck(item.id)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-900 text-emerald-500"
                    />
                    <div className="text-xs leading-relaxed">
                      <div className={`font-semibold ${done ? 'text-emerald-300' : 'text-white'}`}>
                        {item.title}
                      </div>
                      <div className="text-slate-400 mt-0.5">{item.detail}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
            <h4 className="text-sm font-semibold text-white">
              Errores Frecuentes en Mesa de Laboratorio (Troubleshooting)
            </h4>
            <div className="space-y-2.5">
              {COMMON_ERRORS.map((err) => (
                <div
                  key={err.id}
                  className="rounded-lg border border-rose-900/50 bg-rose-950/20 p-3 space-y-1"
                >
                  <span className="inline-block rounded bg-rose-950/80 px-2 py-0.5 text-xs font-medium text-rose-300">
                    {err.badge}
                  </span>
                  <div className="text-xs font-semibold text-white">{err.title}</div>
                  <p className="text-xs text-slate-300 leading-relaxed">{err.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
