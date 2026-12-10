import React, { useMemo, useState } from 'react';

const MODULE_META = {
  1: {
    id: 1,
    code: 'M1',
    short: 'Fundamentos y hAP lite',
    title: 'Módulo 1 · Fundamentos y Puesta en Marcha (hAP lite TC)',
    badgeCls: 'bg-sky-950/80 text-sky-300 border-sky-700/60',
    pillActiveCls: 'bg-sky-500/20 border-sky-400 text-sky-200',
  },
  2: {
    id: 2,
    code: 'M2',
    short: 'Estático, RIP v2 y OSPF',
    title: 'Módulo 2 · Enrutamiento Estático, RIP v2 y OSPF',
    badgeCls: 'bg-amber-950/80 text-amber-300 border-amber-700/60',
    pillActiveCls: 'bg-amber-500/20 border-amber-400 text-amber-200',
  },
  3: {
    id: 3,
    code: 'M3',
    short: 'VLAN 802.1Q (hAP lite)',
    title: 'Módulo 3 · VLAN IEEE 802.1Q con Dos hAP lite TC (Bridge VLAN Filtering)',
    badgeCls: 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60',
    pillActiveCls: 'bg-emerald-500/20 border-emerald-400 text-emerald-200',
  },
  4: {
    id: 4,
    code: 'M4',
    short: 'Radioenlaces PtP/PtMP',
    title: 'Módulo 4 · Radioenlaces 5 GHz (LDF 5 y OmniTik)',
    badgeCls: 'bg-violet-950/80 text-violet-300 border-violet-700/60',
    pillActiveCls: 'bg-violet-500/20 border-violet-400 text-violet-200',
  },
  5: {
    id: 5,
    code: 'M5',
    short: 'HotSpot y Automatización',
    title: 'Módulo 5 · HotSpot, Portal Cautivo, Tickets y Scripts',
    badgeCls: 'bg-rose-950/80 text-rose-300 border-rose-700/60',
    pillActiveCls: 'bg-rose-500/20 border-rose-400 text-rose-200',
  },
  6: {
    id: 6,
    code: 'M6',
    short: 'Voz sobre IP (VoIP)',
    title: 'Módulo 6 · Voz sobre IP (VoIP): VirtualBox, Linux/Issabel PBX y Softphones',
    badgeCls: 'bg-cyan-950/80 text-cyan-300 border-cyan-700/60',
    pillActiveCls: 'bg-cyan-500/20 border-cyan-400 text-cyan-200',
  },
};

const QUICK_CHIPS = [
  'masquerade',
  'target-scope',
  'OSPF',
  'PVID',
  'station-bridge',
  'CCQ',
  'Fresnel',
  'limit-uptime',
  'SIP 5060',
];

const GLOSSARY_TERMS = [
  // =========================================================================
  // MÓDULO 1: Fundamentos y hAP lite TC
  // =========================================================================
  {
    id: 'm1-mac-winbox',
    moduleId: 1,
    en: 'MAC-WinBox (Layer 2 Management)',
    es: 'Conexión WinBox por Dirección MAC (Capa 2)',
    definition:
      'Mecanismo propio de MikroTik que permite descubrir y administrar un router directamente mediante tramas Ethernet de Capa 2 (haciendo clic en su dirección MAC en la pestaña Neighbors), incluso si el equipo está recién reseteado y no tiene ninguna dirección IP configurada.',
    where: 'WinBox > Neighbors (clic en la columna MAC Address) | CLI: /tool mac-server mac-winbox print',
  },
  {
    id: 'm1-no-default-config',
    moduleId: 1,
    en: 'No Default Configuration',
    es: 'Reinicio en Blanco (Sin Configuración de Fábrica)',
    definition:
      'Opción al resetear RouterOS que borra absolutamente todas las reglas, IPs, bridges y servidores DHCP preinstalados de fábrica, dejando el router como un lienzo limpio para construir el laboratorio desde cero sin reglas ocultas.',
    where: 'WinBox: System > Reset Configuration > marcar "No Default Configuration" | CLI: /system reset-configuration no-defaults=yes',
  },
  {
    id: 'm1-bridge',
    moduleId: 1,
    en: 'Bridge (Layer 2 Virtual Switch)',
    es: 'Puente Virtual de Capa 2',
    definition:
      'Interfaz lógica que une varios puertos físicos (por ejemplo ether2, ether3, ether4 y el Wi-Fi wlan1) para que actúen como un mismo switch dentro de una sola red local (mismo dominio de broadcast y misma subred IP).',
    where: 'WinBox: Bridge > Bridge > [+] | CLI: /interface bridge add name=bridge1',
  },
  {
    id: 'm1-slave-port',
    moduleId: 1,
    en: 'Slave Port (Flag S)',
    es: 'Puerto Esclavo de un Bridge',
    definition:
      'Cualquier interfaz física o inalámbrica agregada dentro de un Bridge pasa a ser "esclava" (bandera S). Regla de oro: nunca asignes direcciones IP ni servidores/clientes DHCP a un puerto esclavo; debes asignarlos siempre a la interfaz maestra bridge1.',
    where: 'WinBox: Bridge > Ports > [+] | CLI: /interface bridge port add bridge=bridge1 interface=ether2',
  },
  {
    id: 'm1-wan-lan',
    moduleId: 1,
    en: 'WAN vs. LAN (Wide vs. Local Area Network)',
    es: 'Red Externa (Proveedor/Internet) vs. Red Local Interna',
    definition:
      'WAN es la puerta del router que mira hacia afuera (el módem del ISP o red universitaria, típicamente ether1). LAN es la red privada interna bajo tu control donde se conectan tus PCs y celulares (típicamente bridge1 con ether2–4 y wlan1).',
    where: 'WinBox: Interfaces (comentarios WAN/LAN) e Interface > Interface List | CLI: /interface set ether1 comment="WAN"',
  },
  {
    id: 'm1-dhcp-client',
    moduleId: 1,
    en: 'DHCP Client (Status: bound)',
    es: 'Cliente DHCP Automático (Estado: vinculado)',
    definition:
      'Servicio que solicita automáticamente una dirección IP, máscara, puerta de enlace (Default Route) y servidores DNS al proveedor conectado en el puerto WAN. Cuando muestra estado "bound", el router ya recibió IP válida.',
    where: 'WinBox: IP > DHCP Client > [+] (Interface=ether1) | CLI: /ip dhcp-client add interface=ether1 disabled=no',
  },
  {
    id: 'm1-dhcp-server',
    moduleId: 1,
    en: 'DHCP Server (Pool, Lease, Gateway, DNS)',
    es: 'Servidor DHCP (Rango de IPs, Concesión, Puerta de Enlace y DNS)',
    definition:
      'Servicio en la LAN que reparte configuración IP automática a las PCs y móviles. Usa un IP Pool (rango de IPs disponibles), registra cada préstamo temporal como un Lease y anuncia a los clientes quién es su Gateway y su servidor DNS.',
    where: 'WinBox: IP > DHCP Server > botón DHCP Setup (Interface=bridge1) | CLI: /ip dhcp-server setup',
  },
  {
    id: 'm1-nat-masquerade',
    moduleId: 1,
    en: 'Source NAT (chain=srcnat, action=masquerade)',
    es: 'Traducción de Dirección de Origen / Enmascaramiento',
    definition:
      'Reescribe la IP privada de los equipos de tu LAN (ej. 192.168.88.10) reemplazándola por la IP WAN del router al salir hacia Internet, y recuerda la conexión para devolver la respuesta al equipo correcto. Sin masquerade, el router tiene Internet pero las PCs de la LAN no navegan.',
    where: 'WinBox: IP > Firewall > NAT > [+] (Chain=srcnat, Out. Interface=ether1, Action=masquerade) | CLI: /ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
  },
  {
    id: 'm1-dstnat',
    moduleId: 1,
    en: 'Port Forwarding (chain=dstnat, action=dst-nat)',
    es: 'Redirección de Puertos de Entrada (Destination NAT)',
    definition:
      'Proceso inverso al masquerade: permite que conexiones entrantes desde la WAN a un puerto específico del router (ej. TCP 8080 o 80) se redirijan hacia la IP privada interna de un servidor local dentro de la LAN.',
    where: 'WinBox: IP > Firewall > NAT > [+] (Chain=dstnat, Dst. Port, Action=dst-nat, To Addresses) | CLI: /ip firewall nat add chain=dstnat protocol=tcp dst-port=80 action=dst-nat to-addresses=192.168.88.50',
  },
  {
    id: 'm1-dns',
    moduleId: 1,
    en: 'DNS Cache (allow-remote-requests)',
    es: 'Sistema de Nombres de Dominio y Caché DNS del Router',
    definition:
      'Traduce nombres legibles (como umss.edu.bo) a direcciones IP numéricas. Al activar Allow Remote Requests, el propio MikroTik actúa como servidor/caché DNS local para los dispositivos de la LAN acelerando consultas repetidas.',
    where: 'WinBox: IP > DNS (Servers=8.8.8.8,1.1.1.1 y marcar Allow Remote Requests) | CLI: /ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
  },
  {
    id: 'm1-security-profile',
    moduleId: 1,
    en: 'Security Profile (WPA2-PSK / AES-CCM)',
    es: 'Perfil de Seguridad Inalámbrica',
    definition:
      'Plantilla donde se define la contraseña y cifrado del Wi-Fi antes de asignarla a una interfaz wlan. Se utiliza WPA2-PSK con cifrado por hardware AES-CCM (evitando TKIP y WPA1 por ser inseguros y reducir el rendimiento 802.11n/ac).',
    where: 'WinBox: Wireless > Security Profiles > [+] | CLI: /interface wireless security-profiles add name=perfil1 mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="ClaveSegura123"',
  },
  {
    id: 'm1-admin-distance',
    moduleId: 1,
    en: 'Administrative Distance (Distance / AD)',
    es: 'Distancia Administrativa (Confiabilidad de una Ruta)',
    definition:
      'Número del 0 al 255 que decide qué origen de ruta es más confiable cuando existen varias rutas hacia exactamente el mismo prefijo destino: Conectada = 0, Estática = 1, OSPF = 110, RIP = 120. Siempre gana el número más pequeño.',
    where: 'WinBox: IP > Routes (columna Distance) | CLI: /ip route print',
  },
  {
    id: 'm1-lpm',
    moduleId: 1,
    en: 'Longest Prefix Match (LPM)',
    es: 'Regla de Coincidencia del Prefijo Más Largo',
    definition:
      'Regla fundamental del enrutamiento IP: antes de mirar métricas o distancias administrativas, el router siempre elige la ruta activa cuya máscara sea más específica (ej. /28 gana sobre /24, y /24 gana siempre sobre la ruta por defecto 0.0.0.0/0).',
    where: 'WinBox: IP > Routes (evaluación automática del kernel de reenvío) | CLI: /ip route check <ip-destino>',
  },
  {
    id: 'm1-ecmp',
    moduleId: 1,
    en: 'ECMP (Equal-Cost Multi-Path)',
    es: 'Enrutamiento Multipaso de Igual Costo',
    definition:
      'Cuando una ruta tiene dos o más gateways activos con idéntico prefijo y costo/distancia, el router reparte los flujos de conexiones salientes entre ambos caminos y mantiene redundancia automática si uno cae.',
    where: 'WinBox: IP > Routes (varios Gateways en una misma ruta o dos rutas OSPF de igual costo) | CLI: /ip route add dst-address=0.0.0.0/0 gateway=10.0.12.2,10.0.13.3',
  },
  {
    id: 'm1-check-gateway',
    moduleId: 1,
    en: 'Check Gateway (ping / arp)',
    es: 'Monitoreo de Vigencia del Gateway',
    definition:
      'Sondea cada 10 segundos al gateway configurado mediante paquetes ICMP (ping) o consultas ARP. Si deja de responder tras dos intentos fallidos, desactiva esa ruta (pasa a unreachable) permitiendo que entre en acción una ruta flotante de respaldo.',
    where: 'WinBox: IP > Routes > doble clic en ruta > Check Gateway: ping | CLI: /ip route add dst-address=0.0.0.0/0 gateway=10.0.12.2 check-gateway=ping',
  },
  {
    id: 'm1-torch',
    moduleId: 1,
    en: 'Torch (Real-Time Traffic Analyzer)',
    es: 'Inspector de Tráfico en Tiempo Real',
    definition:
      'Herramienta de diagnóstico en vivo que muestra qué direcciones IP origen/destino, protocolos, puertos y VLANs están consumiendo ancho de banda exactamente en este instante sobre una interfaz.',
    where: 'WinBox: Tools > Torch (seleccionar Interface y presionar Start) | CLI: /tool torch interface=ether1',
  },
  {
    id: 'm1-bonding',
    moduleId: 1,
    en: 'Bonding (balance-rr / Link Aggregation)',
    es: 'Agregación y Redundancia de Enlaces Físicos',
    definition:
      'Combina dos o más cables Ethernet físicos entre dos equipos en una sola interfaz lógica bonding1 para sumar capacidad y tolerar el corte de un cable. El modo balance-rr reparte paquetes en turno rotativo (round-robin).',
    where: 'WinBox: Interfaces > pestaña Bonding > [+] (Slaves=ether2,ether3, Mode=balance-rr) | CLI: /interface bonding add name=bonding1 slaves=ether2,ether3 mode=balance-rr',
  },
  {
    id: 'm1-ttl',
    moduleId: 1,
    en: 'TTL (Time To Live)',
    es: 'Tiempo de Vida (Contador de Saltos del Paquete IP)',
    definition:
      'Contador en la cabecera IP (usualmente inicia en 64 o 128) que disminuye en 1 cada vez que el paquete atraviesa un router (Capa 3). Los switches/bridges (Capa 2) NO descuentan TTL. Si llega a 0 por un bucle, el router descarta el paquete y avisa "TTL exceeded".',
    where: 'WinBox: Tools > Ping (columna TTL) | CLI: /ping 8.8.8.8',
  },

  // =========================================================================
  // MÓDULO 2: Enrutamiento Estático, RIP v2 y OSPF
  // =========================================================================
  {
    id: 'm2-vlsm',
    moduleId: 2,
    en: 'VLSM Subnetting (Variable Length Subnet Mask)',
    es: 'Subneteo con Máscara de Longitud Variable',
    definition:
      'Técnica para dividir un bloque IP principal en subredes de distintos tamaños a medida según la cantidad real de hosts (por ejemplo /26 para 60 PCs, /28 para 14 equipos y /30 para enlaces punto a punto entre 2 routers), evitando desperdiciar direcciones IP.',
    where: 'WinBox: IP > Addresses (asignación de prefijos /24, /26, /30) | CLI: /ip address add address=10.0.12.1/30 interface=ether2',
  },
  {
    id: 'm2-static-floating',
    moduleId: 2,
    en: 'Static Route vs. Floating Static Route',
    es: 'Ruta Estática Principal vs. Ruta Estática Flotante',
    definition:
      'Una ruta estática se escribe manualmente (Distance=1 por defecto). Una ruta flotante es una segunda ruta estática hacia el mismo destino pero con mayor Distancia Administrativa (ej. Distance=2): permanece dormida de respaldo y solo "flota" a activa si la ruta principal cae.',
    where: 'WinBox: IP > Routes > [+] (Principal Distance=1 check-gateway=ping; Flotante Distance=2) | CLI: /ip route add dst-address=192.168.4.0/24 gateway=10.0.13.3 distance=2',
  },
  {
    id: 'm2-routing-loop',
    moduleId: 2,
    en: 'Routing Loop',
    es: 'Bucle de Enrutamiento',
    definition:
      'Falla donde dos o más routers se reenvían mutuamente el mismo paquete de ida y vuelta sin llegar al destino (por tablas estáticas desincronizadas tras un corte de cable) hasta agotar el contador TTL.',
    where: 'Diagnóstico en WinBox: Tools > Traceroute (direcciones repetidas A ⇄ B) | CLI: /tool traceroute 8.8.8.8',
  },
  {
    id: 'm2-recursive-routing',
    moduleId: 2,
    en: 'Recursive Static Routing (scope / target-scope)',
    es: 'Ruteo Estático Recursivo (Sondeo Extremo a Extremo)',
    definition:
      'Técnica avanzada en MikroTik donde la ruta principal no vigila la IP del router vecino inmediato, sino una IP lejana final (ej. 8.8.8.8 o la LAN destino) resolviendo el siguiente salto mediante los atributos scope y target-scope. Así detecta cortes varios saltos más adelante y evita bucles en topologías en anillo.',
    where: 'WinBox: IP > Routes > pestaña General (Scope=10, Target Scope=11, Check Gateway=ping) | CLI: /ip route add dst-address=8.8.8.8/32 gateway=10.0.24.2 scope=10; /ip route add dst-address=0.0.0.0/0 gateway=8.8.8.8 target-scope=11 check-gateway=ping',
  },
  {
    id: 'm2-rip-v1-v2',
    moduleId: 2,
    en: 'RIP v1 (Classful) vs. RIP v2 (Classless / VLSM)',
    es: 'Protocolo de Información de Enrutamiento v1 vs. v2',
    definition:
      'Protocolo dinámico de vector distancia. RIP v1 es obsoleto porque no envía la máscara de subred (classful, por broadcast). RIP v2 envía la máscara en cada anuncio (soporta subneteo VLSM y CIDR), usa multicast 224.0.0.9 y admite autenticación.',
    where: 'WinBox v6: Routing > RIP > Interfaces (Receive=v2, Send=v2) | CLI v6: /routing rip interface add interface=ether2 receive=v2 send=v2 | CLI v7: /routing rip instance add name=rip1 afi=ipv4',
  },
  {
    id: 'm2-hop-count',
    moduleId: 2,
    en: 'Hop Count (Max 15 Hops)',
    es: 'Métrica por Conteo de Saltos de RIP',
    definition:
      'RIP elige el camino que atraviese menos routers (cada router suma 1 salto), sin importar si un enlace es de 10 Mbps o 1 Gbps. Su máximo válido es 15 saltos; una distancia de 16 significa "infinito / destino inalcanzable" para frenar bucles.',
    where: 'WinBox: Routing > RIP > Routes (columna Metric) | CLI: /ip route print where rip',
  },
  {
    id: 'm2-triggered-updates',
    moduleId: 2,
    en: 'Triggered Updates',
    es: 'Actualizaciones Disparadas Inmediatas',
    definition:
      'Mecanismo por el cual un router RIP anuncia de inmediato un cambio cuando cae o sube una interfaz, sin esperar el temporizador periódico normal de 30 segundos, acelerando la convergencia de la red.',
    where: 'Automático en el motor RIP de RouterOS al cambiar el estado Running de una interfaz | CLI: /routing rip neighbor print',
  },
  {
    id: 'm2-distribute-default',
    moduleId: 2,
    en: 'Distribute Default / Originate Default',
    es: 'Inyección Dinámica de Ruta por Defecto (0.0.0.0/0)',
    definition:
      'Configuración que se activa únicamente en el router de borde con salida a Internet (ej. R4) para que anuncie automáticamente la salida 0.0.0.0/0 a todos los demás routers del anillo mediante RIP u OSPF.',
    where: 'WinBox: Routing > OSPF > Instances (Distribute Default: always as type 1) | CLI v6: /routing ospf instance set default distribute-default=always-as-type-1 | CLI v7: originate-default=always',
  },
  {
    id: 'm2-ospf',
    moduleId: 2,
    en: 'OSPF (Open Shortest Path First)',
    es: 'Protocolo Abierto del Camino Más Corto Primero',
    definition:
      'Protocolo de enrutamiento dinámico estándar empresarial de "Estado de Enlace" (Distancia Administrativa 110). A diferencia de RIP, cada router conoce el mapa completo de la topología, converge en pocos segundos, no tiene límite de 15 saltos y elige rutas según el ancho de banda/costo.',
    where: 'WinBox: Routing > OSPF | CLI v6: /routing ospf | CLI v7: /routing ospf instance',
  },
  {
    id: 'm2-loopback',
    moduleId: 2,
    en: 'Loopback Interface (/32)',
    es: 'Interfaz Virtual Loopback Siempre Activa',
    definition:
      'En MikroTik se crea como un Bridge vacío (sin puertos físicos asociados) con una IP /32 (ej. 10.255.255.1/32). Como no depende de ningún cable físico que pueda desconectarse, nunca cae y sirve como identidad estable para OSPF y gestión remota.',
    where: 'WinBox: Bridge > [+] (Name=loopback) + IP > Addresses (10.255.255.1/32) | CLI: /interface bridge add name=loopback; /ip address add address=10.255.255.1/32 interface=loopback',
  },
  {
    id: 'm2-router-id',
    moduleId: 2,
    en: 'Router ID (RID)',
    es: 'Identificador Único del Router en OSPF',
    definition:
      'Nombre numérico de 32 bits con formato IPv4 (ej. 10.255.255.1) que identifica de manera irrepetible a cada router dentro del dominio OSPF. Buena práctica obligatoria: fijarlo manualmente igual a la IP de su interfaz loopback.',
    where: 'WinBox: Routing > OSPF > Instances > default (Router ID) | CLI v6: /routing ospf instance set [find default=yes] router-id=10.255.255.1',
  },
  {
    id: 'm2-backbone-area',
    moduleId: 2,
    en: 'Backbone Area (0.0.0.0 / Area 0)',
    es: 'Área Troncal Cero de OSPF',
    definition:
      'Área central obligatoria de toda red OSPF (identificada como 0.0.0.0). En redes de tamaño pequeño y mediano todos los routers se conectan en el área backbone; si existen múltiples áreas, todas deben interconectarse a través de ella.',
    where: 'WinBox: Routing > OSPF > Networks (Area=backbone) | CLI v6: /routing ospf network add network=10.0.12.0/24 area=backbone | CLI v7: /routing ospf area add name=backbone area-id=0.0.0.0',
  },
  {
    id: 'm2-ospf-states',
    moduleId: 2,
    en: 'OSPF Neighbor States (Init, ExStart, Full)',
    es: 'Estados de Vecindad y Sincronización OSPF',
    definition:
      'Fases por las que pasan dos routers vecinos: Init (recibió paquetes Hello), ExStart/Exchange (negocian maestro/esclavo e intercambian resúmenes de base de datos; si se traba en ExStart suele haber problema de MTU) y Full (bases de datos 100% sincronizadas y rutas instaladas).',
    where: 'WinBox: Routing > OSPF > Neighbors (columna State=Full) | CLI: /routing ospf neighbor print',
  },
  {
    id: 'm2-lsa',
    moduleId: 2,
    en: 'LSA (Link-State Advertisement)',
    es: 'Anuncio de Estado de Enlace',
    definition:
      'Paquete informativo que cada router OSPF inunda a sus vecinos describiendo sus enlaces activos, subredes conectadas y costos. Todos los routers guardan estos LSA en una base de datos idéntica (LSDB).',
    where: 'WinBox: Routing > OSPF > LSA | CLI: /routing ospf lsa print',
  },
  {
    id: 'm2-spf-dijkstra',
    moduleId: 2,
    en: 'SPF Algorithm (Dijkstra)',
    es: 'Algoritmo del Camino Más Corto Primero (Dijkstra)',
    definition:
      'Cálculo matemático que ejecuta cada router sobre su mapa de enlaces (LSDB), poniéndose a sí mismo como raíz del árbol para hallar la ruta libre de bucles con menor suma total de Cost hacia cada subred destino.',
    where: 'Ejecución automática en OSPF al cambiar cualquier LSA | Ver resultado en IP > Routes (bandera DAo)',
  },
  {
    id: 'm2-ospf-cost',
    moduleId: 2,
    en: 'OSPF Cost Metric',
    es: 'Métrica de Costo Acumulado de Interfaz',
    definition:
      'Valor numérico asignado a cada interfaz OSPF (en MikroTik por defecto Cost=10). OSPF suma los costos de todas las interfaces de salida a lo largo del trayecto; subir el Cost de un enlace hace que el tráfico prefiera automáticamente otro camino de menor costo.',
    where: 'WinBox: Routing > OSPF > Interfaces (Cost=10) | CLI v6: /routing ospf interface add interface=ether2 cost=50 | CLI v7: /routing ospf interface-template add interfaces=ether2 cost=50',
  },
  {
    id: 'm2-as-type-1-2',
    moduleId: 2,
    en: 'External Metric: as-type-1 vs. as-type-2',
    es: 'Rutas Externas OSPF Tipo 1 vs. Tipo 2',
    definition:
      'Define cómo se calcula el costo de rutas redistribuidas (como Internet 0.0.0.0/0): as-type-1 SUMA el costo externo más el costo interno para llegar al router de borde (más preciso en anillos); as-type-2 muestra solo el costo externo fijo sin sumar el trayecto interno.',
    where: 'WinBox: Routing > OSPF > Instances (Distribute Default: always-as-type-1) | CLI: distribute-default=always-as-type-1',
  },
  {
    id: 'm2-network-type',
    moduleId: 2,
    en: 'OSPF Network Type (broadcast, point-to-point, nbma)',
    es: 'Tipo de Red de Interfaz OSPF',
    definition:
      'Ajusta cómo hablan los vecinos en un enlace: broadcast elige un Designated Router (DR/BDR, típico en switches multipunto); point-to-point (ptp) omite la elección de DR formando adyacencia más rápida en cables directos entre 2 routers; nbma usa vecinos declarados manualmente sin multicast.',
    where: 'WinBox: Routing > OSPF > Interfaces > Network Type | CLI v6: network-type=point-to-point | CLI v7: type=ptp',
  },

  // =========================================================================
  // MÓDULO 3: VLAN 802.1Q con Dos hAP lite TC (Trunk + Bridge VLAN Filtering)
  // =========================================================================
  {
    id: 'm3-8021q',
    moduleId: 3,
    en: 'IEEE 802.1Q (VLAN Tagging)',
    es: 'Estándar de Etiquetado de Redes Virtuales (VLAN)',
    definition:
      'Estándar que inserta una etiqueta de 4 bytes (con un número VLAN ID del 1 al 4094) dentro de la trama Ethernet, permitiendo transportar varias redes independientes y aisladas (ej. Administración, Docentes, Estudiantes) por un mismo cable físico.',
    where: 'WinBox: Interfaces > pestaña VLAN > [+] (VLAN ID=1001, Interface=ether1) | CLI: /interface vlan add name=VLAN1001 vlan-id=1001 interface=ether1',
  },
  {
    id: 'm3-trunk-access',
    moduleId: 3,
    en: 'Trunk Port vs. Access Port',
    es: 'Enlace Troncal vs. Puerto de Acceso Final',
    definition:
      'Un puerto Trunk transporta simultáneamente tráfico de múltiples VLANs con sus etiquetas 802.1Q intactas (conecta Router ↔ Switch o Switch ↔ AP). Un puerto Access pertenece a una sola VLAN y entrega tráfico sin etiqueta hacia dispositivos finales (PCs, impresoras) que no entienden etiquetas VLAN.',
    where: 'WinBox: Bridge > VLANs (Trunk en Tagged) y Bridge > Ports (Access con PVID) | CLI: /interface bridge vlan',
  },
  {
    id: 'm3-pvid',
    moduleId: 3,
    en: 'PVID (Port VLAN ID)',
    es: 'Identificador de VLAN Nativa del Puerto de Entrada',
    definition:
      'Número de VLAN que el switch le estampa automáticamente al tráfico que ENTRA sin etiqueta (untagged) por un puerto de acceso (por ejemplo, PVID=1001 clasifica todo lo que envíe una PC conectada en ese puerto dentro de la VLAN 1001).',
    where: 'WinBox: Bridge > Ports > doble clic en puerto > pestaña VLAN > PVID: 1001 | CLI: /interface bridge port add bridge=SWITCH interface=ether2 pvid=1001',
  },
  {
    id: 'm3-tagged-untagged',
    moduleId: 3,
    en: 'Tagged vs. Untagged Egress',
    es: 'Salida Etiquetada vs. Salida Desetiquetada',
    definition:
      'Define cómo SALE la trama por cada puerto del switch: en puertos Tagged la trama conserva su etiqueta 802.1Q (enlaces troncales e interfaz CPU del bridge si gestiona L3); en puertos Untagged el switch retira la etiqueta antes de entregarla a la PC o cliente Wi-Fi.',
    where: 'WinBox: Bridge > pestaña VLANs > [+] (Tagged=ether1, Untagged=ether2,wlan1) | CLI: /interface bridge vlan add bridge=SWITCH vlan-ids=1001 tagged=ether1 untagged=ether2,wlan1',
  },
  {
    id: 'm3-router-on-a-stick',
    moduleId: 3,
    en: 'Router-on-a-Stick',
    es: 'Enrutamiento Inter-VLAN sobre un Único Troncal',
    definition:
      'Arquitectura donde un router crea varias subinterfaces virtuales VLAN (ej. VLAN1001, VLAN1002, VLAN1003) sobre un solo puerto físico troncal (ether1), actuando como puerta de enlace, servidor DHCP y firewall central para todas las VLANs del switch.',
    where: 'WinBox: Interfaces > VLAN + IP > Addresses (una IP gateway por cada subinterfaz VLAN) | CLI: /interface vlan add name=VLAN1001 vlan-id=1001 interface=ether1',
  },
  {
    id: 'm3-interface-list',
    moduleId: 3,
    en: 'Interface List',
    es: 'Lista de Agrupación Lógica de Interfaces',
    definition:
      'Permite agrupar varias interfaces bajo un solo nombre (por ejemplo lista "VLANS" que agrupa VLAN1001, VLAN1002 y VLAN1003). Así puedes escribir una única regla de Firewall limpia en vez de decenas de combinaciones individuales.',
    where: 'WinBox: Interfaces > pestaña Interface List > Lists / [+ ] | CLI: /interface list add name=VLANS; /interface list member add list=VLANS interface=VLAN1001',
  },
  {
    id: 'm3-intervlan-isolation',
    moduleId: 3,
    en: 'Inter-VLAN Isolation (chain=forward, action=drop)',
    es: 'Aislamiento Estricto entre VLANs en el Firewall',
    definition:
      'Por defecto un router MikroTik enruta libremente entre todas sus subinterfaces VLAN conectadas. Para que una VLAN no pueda ver a otra (pero todas salgan a Internet), se bloquea en chain=forward todo paquete que entre desde la lista VLANS y quiera salir hacia la misma lista VLANS.',
    where: 'WinBox: IP > Firewall > Filter Rules > [+] (Chain=forward, In. Interface List=VLANS, Out. Interface List=VLANS, Action=drop) | CLI: /ip firewall filter add chain=forward in-interface-list=VLANS out-interface-list=VLANS action=drop',
  },
  {
    id: 'm3-bridge-vs-switch-chip',
    moduleId: 3,
    en: 'Bridge VLAN Filtering (hAP lite TC Layer 2 Switch/AP)',
    es: 'Filtrado 802.1Q Unificado en el Bridge (Puertos Ethernet + Wi-Fi VAP)',
    definition:
      'Método estándar y moderno de RouterOS para convertir un segundo hAP lite TC (RB941-2nD-TC) en un switch/AP gestionable 802.1Q. En su procesador QCA9533 el filtrado por Bridge se ejecuta en CPU, lo cual permite agrupar en la misma tabla de VLANs tanto los puertos físicos (ether1 Trunk y ether2–4 Access) como las interfaces inalámbricas virtuales (wlan1–3).',
    where: 'WinBox: Bridge > SWITCH > pestaña VLAN > marcar VLAN Filtering (siempre al final) | CLI: /interface bridge set SWITCH vlan-filtering=yes',
  },
  {
    id: 'm3-vap',
    moduleId: 3,
    en: 'VAP (Virtual Access Point)',
    es: 'Punto de Acceso Inalámbrico Virtual',
    definition:
      'Permite emitir múltiples nombres de red Wi-Fi (SSIDs) independientes usando una sola tarjeta de radio física (wlan1 como Master Interface), asociando cada SSID virtual (wlan2, wlan3) a una VLAN distinta con su propia contraseña.',
    where: 'WinBox: Wireless > WiFi Interfaces > [+] > Virtual (Master Interface=wlan1, SSID) | CLI: /interface wireless add master-interface=wlan1 name=wlan2 ssid="WIFI-VLAN1002"',
  },

  // =========================================================================
  // MÓDULO 4: Radioenlaces PtP/PtMP, LDF 5 y OmniTik
  // =========================================================================
  {
    id: 'm4-ptp-ptmp',
    moduleId: 4,
    en: 'PtP (Point-to-Point) vs. PtMP (Point-to-Multipoint)',
    es: 'Enlace Punto a Punto vs. Punto a Multipunto',
    definition:
      'PtP une exactamente dos antenas direccionales enfrentadas entre sí como un "cable invisible" troncal de alta capacidad (ej. dos LDF 5 con plato parabólico). PtMP usa una radiobase central omnidireccional o sectorial (ej. OmniTik 360°) que atiende simultáneamente a múltiples antenas cliente (CPE).',
    where: 'Arquitectura RF: PtP usa mode=bridge ↔ station-bridge (5180 MHz); PtMP usa mode=ap-bridge ↔ múltiples CPEs (5745 MHz)',
  },
  {
    id: 'm4-ros-licenses',
    moduleId: 4,
    en: 'RouterOS License Level 3 vs. Level 4',
    es: 'Niveles de Licencia de RouterOS (CPE vs. Radiobase AP)',
    definition:
      'Determina qué roles inalámbricos permite el equipo: Level 3 (incluido en CPEs como LDF 5) permite ser cliente (station / station-bridge) o emisor PtP de 1 solo cliente (mode=bridge), pero NO permite crear puntos de acceso multipunto. Level 4 (incluido en OmniTik y hAP lite) habilita mode=ap-bridge para múltiples clientes.',
    where: 'WinBox: System > License (fila Level) | CLI: /system license print',
  },
  {
    id: 'm4-mode-bridge',
    moduleId: 4,
    en: 'Wireless Mode: mode=bridge',
    es: 'Modo Emisor Punto a Punto (1 Cliente)',
    definition:
      'Modo de punto de acceso exclusivo para enlaces troncales Punto a Punto (aceptado desde licencia Level 3). Actúa como el extremo transmisor/maestro al que se asocia una única estación receptora.',
    where: 'WinBox: Wireless > wlan1 > Wireless > Mode: bridge | CLI: /interface wireless set wlan1 mode=bridge',
  },
  {
    id: 'm4-mode-ap-bridge',
    moduleId: 4,
    en: 'Wireless Mode: mode=ap-bridge',
    es: 'Modo Punto de Acceso Multipunto',
    definition:
      'Modo de radiobase o router Wi-Fi doméstico (requiere licencia Level 4 o superior) capaz de aceptar decenas de estaciones clientes conectadas al mismo tiempo (usado en el OmniTik 5 GHz y en el Wi-Fi local 2.4 GHz del hAP lite).',
    where: 'WinBox: Wireless > wlan1 > Wireless > Mode: ap bridge | CLI: /interface wireless set wlan1 mode=ap-bridge',
  },
  {
    id: 'm4-station-bridge',
    moduleId: 4,
    en: 'Wireless Mode: mode=station-bridge (4-MAC Frame)',
    es: 'Modo Cliente Puente Transparente Capa 2',
    definition:
      'Extensión de MikroTik para enlaces entre equipos RouterOS que utiliza tramas 802.11 de 4 direcciones MAC (receptor, transmisor, destino final y origen original). Permite meter wlan1 y ether1 en un bridge1 pasando cualquier cantidad de dispositivos detrás del receptor en la misma red IP sin doble NAT.',
    where: 'WinBox: Wireless > wlan1 > Mode: station bridge + Bridge > Ports (wlan1 y ether1) | CLI: /interface wireless set wlan1 mode=station-bridge',
  },
  {
    id: 'm4-mode-station',
    moduleId: 4,
    en: 'Wireless Mode: mode=station (Standard 3-MAC L3)',
    es: 'Modo Cliente Estándar IEEE 802.11 (Enrutado Capa 3)',
    definition:
      'Modo cliente Wi-Fi universal que emplea tramas estándar de 3 direcciones MAC. Como el AP solo acepta la MAC propia de wlan1, NO se debe meter en un bridge con ether1; en su lugar, wlan1 se configura como WAN y ether1 como una subred LAN separada con enrutamiento o NAT.',
    where: 'WinBox: Wireless > wlan1 > Mode: station (sin bridge, con IP/DHCP en wlan1 y NAT masquerade) | CLI: /interface wireless set wlan1 mode=station',
  },
  {
    id: 'm4-station-pseudobridge',
    moduleId: 4,
    en: 'Wireless Mode: mode=station-pseudobridge (ARP NAT)',
    es: 'Modo Pseudopuente con Traducción de MAC',
    definition:
      'Solución de emergencia para puentear Capa 2 contra un AP que no soporta station-bridge: traduce internamente las direcciones MAC usando una tabla MAC-IP (ARP NAT). Funciona bien para 1 solo equipo detrás de ether1, pero falla o sufre colisiones con múltiples clientes DHCP simultáneos o IPv6.',
    where: 'WinBox: Wireless > wlan1 > Advanced Mode > Mode: station pseudobridge | CLI: /interface wireless set wlan1 mode=station-pseudobridge',
  },
  {
    id: 'm4-wireless-vs-wifiqcom',
    moduleId: 4,
    en: 'Classic wireless vs. wifi-qcom / wifiwave2 Driver',
    es: 'Driver Clásico Wireless vs. Paquete Moderno WiFi en RouterOS v7',
    definition:
      'En RouterOS v6 y equipos MIPSBE (como LDF 5 RBLDF-5nD) se usa el paquete clásico wireless (/interface wireless). En equipos 802.11ac Wave2 / 802.11ax con RouterOS v7 se usa el nuevo menú WiFi (/interface wifi con driver wifi-qcom), donde station-bridge solo es compatible a partir de v7.13+ contra otro AP MikroTik wifi.',
    where: 'WinBox: System > Packages (wireless vs. wifi-qcom) | CLI: /interface wireless vs. /interface wifi',
  },
  {
    id: 'm4-rssi',
    moduleId: 4,
    en: 'RSSI / Signal Strength (dBm)',
    es: 'Indicador de Intensidad de Señal Recibida',
    definition:
      'Potencia de radiofrecuencia recibida medida en decibelios respecto a 1 milivatio (valores negativos: más cerca de 0 es más fuerte). En enlaces reales el rango óptimo es -50 a -65 dBm; señales más fuertes que -40 dBm (en aula a poca distancia) saturan el receptor y señales menores a -75 dBm vuelven lento e inestable el enlace.',
    where: 'WinBox: Wireless > Registration (columna Signal Strength) | CLI: /interface wireless registration-table print stats',
  },
  {
    id: 'm4-noise-floor',
    moduleId: 4,
    en: 'Noise Floor (dBm)',
    es: 'Piso de Ruido Radioeléctrico',
    definition:
      'Nivel de ruido térmico e interferencia electromagnética ambiente presente en el canal aunque nadie transmita datos útiles (típicamente entre -100 y -117 dBm en canales limpios de 5 GHz). Mientras más negativo (ej. -115 dBm frente a -92 dBm), más limpio está el canal.',
    where: 'WinBox: Wireless > wlan1 > pestaña Status (Noise Floor) | CLI: /interface wireless monitor wlan1',
  },
  {
    id: 'm4-snr',
    moduleId: 4,
    en: 'SNR (Signal-to-Noise Ratio, dB)',
    es: 'Relación Señal a Ruido',
    definition:
      'Diferencia en decibelios entre la señal recibida y el piso de ruido: SNR = RSSI - Noise Floor (ej. -54 dBm - (-117 dBm) = 63 dB). Debe superar al menos 20–25 dB para sostener velocidades altas sin errores.',
    where: 'WinBox: Wireless > Registration / Status (Signal To Noise) | CLI: /interface wireless monitor wlan1',
  },
  {
    id: 'm4-ccq',
    moduleId: 4,
    en: 'Tx/Rx CCQ (Client Connection Quality, %)',
    es: 'Calidad Efectiva de Conexión Inalámbrica',
    definition:
      'Porcentaje (0–100%) que mide qué tan limpio y eficiente es realmente el enlace comparando el ancho de banda efectivo logrado frente al máximo teórico sin retransmisiones. Un radioenlace sano exige CCQ > 90%; puede haber buen RSSI pero pésimo CCQ si hay rebotes metálicos, saturación o Zona de Fresnel obstruida.',
    where: 'WinBox: Wireless > Registration / Status (Tx/Rx CCQ) | CLI: /interface wireless monitor wlan1',
  },
  {
    id: 'm4-mcs',
    moduleId: 4,
    en: 'MCS (Modulation and Coding Scheme)',
    es: 'Esquema de Modulación y Codificación (Tasas de Datos)',
    definition:
      'Índice (MCS 0 a MCS 15/9) que combina el tipo de modulación digital (BPSK, QPSK, 16-QAM, 64-QAM, 256-QAM) y corrección de errores. Si el SNR o el CCQ bajan por un obstáculo, el radio reduce automáticamente su MCS (baja los Mbps) para no cortar la conexión.',
    where: 'WinBox: Wireless > Registration (Tx/Rx Rate) y pestaña HT MCS | CLI: /interface wireless registration-table print',
  },
  {
    id: 'm4-fresnel',
    moduleId: 4,
    en: 'First Fresnel Zone (60% Clearance)',
    es: 'Primera Zona de Fresnel (Despeje del 60%)',
    definition:
      'Volumen tridimensional con forma de balón de rugby alrededor de la línea visual directa entre dos antenas por donde viaja la energía de RF: r = 17.32 × √(d_km / (4 × f_GHz)). Aunque las antenas "se vean", si árboles o edificios invaden más del 40% (dejando menos del 60% despejado), las ondas reflejadas cancelan la señal y hunden el CCQ.',
    where: 'Cálculo de ingeniería previo al montaje de torres/mástiles (ver Calculadora de Fresnel en Módulo 4)',
  },
  {
    id: 'm4-polarization',
    moduleId: 4,
    en: 'Vertical Linear Polarization vs. Cross-Polarization',
    es: 'Polarización Lineal Vertical vs. Polarización Cruzada',
    definition:
      'Orientación geométrica en que oscila el campo eléctrico de la onda (en el LDF 5 es lineal vertical). Si el emisor y receptor tienen polarizaciones perpendiculares (cruzadas, 90°), se pierden ~20 dB. Por la misma física, una rejilla de varillas verticales bloquea mucho más al LDF 5 que una rejilla de varillas horizontales.',
    where: 'Montaje físico del LDF 5 (nivel y orientación vertical de la etiqueta UP) y prueba de materiales en aula',
  },
  {
    id: 'm4-dfs-cac',
    moduleId: 4,
    en: 'DFS Channels & CAC (Dynamic Frequency Selection)',
    es: 'Selección Dinámica de Frecuencia y Espera por Radar',
    definition:
      'Normativa en subbandas intermedias de 5 GHz (5260–5700 MHz) compartidas con radares meteorológicos y aeronáuticos. Antes de transmitir, el AP queda mudo 1 a 10 minutos escuchando radares (tiempo CAC) y cambia o corta el canal si detecta pulsos. En laboratorio fije canales sin DFS: UNII-1 (5180–5240 MHz) o UNII-3 (5745–5825 MHz).',
    where: 'WinBox: Wireless > wlan1 > Frequency: 5180 o 5745 (evitar frequency=auto) | CLI: /interface wireless info country-info bolivia',
  },
  {
    id: 'm4-scan-align',
    moduleId: 4,
    en: 'Scan & Align (Audio Beep)',
    es: 'Escaneo de Redes y Herramienta Acústica de Alineación',
    definition:
      'Scan inspecciona todas las redes presentes en el aire para verificar canal, SSID y señal antes de conectar. Align emite pitidos audibles desde el parlante interno del equipo cuya velocidad sube cuando mejora el RSSI, facilitando apuntar el plato en una torre sin mirar la laptop.',
    where: 'WinBox: Wireless > wlan1 > botones Scan... y Align... (marcar Audio Monitor) | CLI: /interface wireless align wlan1',
  },
  {
    id: 'm4-default-forward',
    moduleId: 4,
    en: 'Default Forward',
    es: 'Reenvío Directo entre Clientes del Mismo AP',
    definition:
      'Cuando viene activado por defecto en un AP multipunto (OmniTik), permite que un CPE cliente se comunique directamente en Capa 2 con otro vecino conectado al mismo AP. En redes ISP/PtMP debe DESACTIVARSE para aislar a los abonados entre sí y reducir tormentas de broadcast en el aire.',
    where: 'WinBox: Wireless > wlan1 > desmarcar Default Forward | CLI: /interface wireless set wlan1 default-forwarding=no',
  },
  {
    id: 'm4-access-list',
    moduleId: 4,
    en: 'Wireless Access List',
    es: 'Lista de Control de Acceso y Umbral de Señal RF',
    definition:
      'Reglas en el AP que filtran qué clientes pueden asociarse según su dirección MAC y su rango de señal (ej. signal-range=-78..120), expulsando automáticamente estaciones con señal paupérrima (-85 dBm) que degradarían el tiempo de aire de toda la celda PtMP.',
    where: 'WinBox: Wireless > pestaña Access List > [+] | CLI: /interface wireless access-list add interface=wlan1 signal-range=-78..120 authentication=yes forwarding=no',
  },
  {
    id: 'm4-simple-queues',
    moduleId: 4,
    en: 'Simple Queues (max-limit & Airtime Protection)',
    es: 'Colas Simples de Control de Ancho de Banda',
    definition:
      'Limitan la velocidad máxima de subida y bajada (Max Limit, ej. 10M/20M) por IP o subred de cada cliente CPE para garantizar reparto justo del espectro compartido (airtime) en el OmniTik.',
    where: 'WinBox: Queues > pestaña Simple Queues > [+] (Target=10.0.0.5/32, Max Limit) | CLI: /queue simple add name="CPE1" target=10.0.0.5/32 max-limit=10M/20M',
  },
  {
    id: 'm4-bandwidth-test',
    moduleId: 4,
    en: 'Bandwidth Test (TCP / UDP)',
    es: 'Generador y Medidor Integrado de Capacidad MikroTik',
    definition:
      'Herramienta nativa entre dos equipos RouterOS para medir el caudal máximo en Mbps (en recepción, transmisión o ambos, usando UDP o TCP). Nota importante: ejecutarlo desde el mismo router pequeño consume mucha CPU; vigile System > Resources para no confundir límite de CPU con límite de antena.',
    where: 'WinBox: Tools > Bandwidth Test (Test To, Protocol=udp/tcp, Direction) | CLI: /tool bandwidth-test 10.0.0.1 protocol=tcp direction=both',
  },

  // =========================================================================
  // MÓDULO 5: HotSpot, Portal Cautivo y Automatización
  // =========================================================================
  {
    id: 'm5-captive-portal',
    moduleId: 5,
    en: 'Captive Portal',
    es: 'Portal Cautivo de Autenticación Web',
    definition:
      'Sistema que intercepta todo intento de navegación de un usuario recién conectado al Wi-Fi abierto (o cableado) bloqueando su salida a Internet hasta que ingrese credenciales válidas o escanee un ticket QR en una página web de inicio de sesión.',
    where: 'WinBox: IP > Hotspot > botón Hotspot Setup | CLI: /ip hotspot setup',
  },
  {
    id: 'm5-server-vs-profile',
    moduleId: 5,
    en: 'HotSpot Server vs. Server Profile',
    es: 'Instancia del Servidor HotSpot vs. Perfil del Servidor',
    definition:
      'El HotSpot Server vincula el servicio a una interfaz concreta (ej. bridge1) y define su pool de IPs y cuántos dispositivos por MAC acepta. El Server Profile define la identidad y comportamiento del portal web: su IP, nombre DNS, carpeta HTML y métodos de login permitidos.',
    where: 'WinBox: IP > Hotspot > pestañas Servers y Server Profiles | CLI: /ip hotspot y /ip hotspot profile',
  },
  {
    id: 'm5-dns-name',
    moduleId: 5,
    en: 'HotSpot DNS Name',
    es: 'Nombre de Dominio Local del Portal Cautivo',
    definition:
      'Dirección amigable con formato FQDN (ej. portal.lab.local o cafegabela.com) que el propio MikroTik resuelve internamente hacia la IP del HotSpot para mostrar la página de login y codificar enlaces directos de auto-login en códigos QR.',
    where: 'WinBox: IP > Hotspot > Server Profiles > General > DNS Name | CLI: /ip hotspot profile set hsprof1 dns-name="portal.lab.local"',
  },
  {
    id: 'm5-html-directory',
    moduleId: 5,
    en: 'HTML Directory',
    es: 'Directorio de Plantillas Web del Portal',
    definition:
      'Carpeta almacenada en la memoria interna del router (menú Files, ej. hotspot o flash/hotspot) que contiene los archivos login.html, status.html y estilos CSS personalizables con el logo e instrucciones del negocio o campus.',
    where: 'WinBox: Files (arrastrar carpeta) e IP > Hotspot > Server Profiles > HTML Directory | CLI: /ip hotspot profile set hsprof1 html-directory=hotspot',
  },
  {
    id: 'm5-login-methods',
    moduleId: 5,
    en: 'Login Methods (HTTP CHAP, HTTP PAP, Cookie, MAC Cookie)',
    es: 'Métodos de Inicio de Sesión HotSpot',
    definition:
      'HTTP CHAP envía la contraseña cifrada mediante hash MD5 con desafío; HTTP PAP la envía en texto claro (suele habilitarse cuando se usan URLs de login automático por código QR http://dns/login?username=...&password=...); Cookie y MAC Cookie recuerdan al móvil para no pedirle clave de nuevo si apaga la pantalla.',
    where: 'WinBox: IP > Hotspot > Server Profiles > pestaña Login | CLI: /ip hotspot profile set hsprof1 login-by=http-chap,http-pap,cookie',
  },
  {
    id: 'm5-walled-garden',
    moduleId: 5,
    en: 'Walled Garden & IP Bindings',
    es: 'Jardín Vallado (Sitios Libres) y Exenciones por MAC/IP',
    definition:
      'Walled Garden es una lista blanca de páginas web o servidores a los que los clientes pueden acceder GRATIS antes de iniciar sesión (ej. portal institucional o pasarela de pago). IP Bindings (type=bypassed) permite que impresoras, cámaras o servidores salten por completo el portal cautivo.',
    where: 'WinBox: IP > Hotspot > pestañas Walled Garden e IP Bindings | CLI: /ip hotspot walled-garden y /ip hotspot ip-binding add mac-address=... type=bypassed',
  },
  {
    id: 'm5-user-profile',
    moduleId: 5,
    en: 'HotSpot User Profile',
    es: 'Perfil de Categoría de Usuarios / Tickets',
    definition:
      'Plantilla que agrupa las condiciones comerciales o académicas de un tipo de ficha (por ejemplo "Ficha-1Hora" o "Ficha-1Dia"): velocidad máxima asignada, dispositivos permitidos por ficha, tiempos de inactividad y scripts al iniciar sesión.',
    where: 'WinBox: IP > Hotspot > pestaña User Profiles > [+] | CLI: /ip hotspot user profile add name="1Hora" shared-users=1 rate-limit="6M/6M"',
  },
  {
    id: 'm5-shared-users',
    moduleId: 5,
    en: 'Shared Users: 1',
    es: 'Restricción de Sesiones Simultáneas por Ficha',
    definition:
      'Parámetro dentro del User Profile que define cuántos dispositivos pueden usar el mismo usuario/ticket al mismo tiempo. Fijarlo en Shared Users=1 impide que quien compró una ficha comparta la contraseña o el código QR con varios celulares a la vez.',
    where: 'WinBox: IP > Hotspot > User Profiles > General > Shared Users: 1 | CLI: /ip hotspot user profile set "1Hora" shared-users=1',
  },
  {
    id: 'm5-rate-limit',
    moduleId: 5,
    en: 'Rate Limit (rx/tx)',
    es: 'Límite Dinámico de Velocidad por Usuario HotSpot',
    definition:
      'Define el techo de ancho de banda de subida/bajada para cada usuario autenticado (ej. 5M/10M). Cada vez que alguien inicia sesión, RouterOS crea y elimina automáticamente una cola Simple Queue dinámica exclusiva para ese dispositivo.',
    where: 'WinBox: IP > Hotspot > User Profiles > General > Rate Limit (rx/tx) | CLI: /ip hotspot user profile set "1Hora" rate-limit="5M/10M"',
  },
  {
    id: 'm5-keepalive-timeout',
    moduleId: 5,
    en: 'Keepalive Timeout',
    es: 'Tiempo de Detección de Cliente Ausente',
    definition:
      'Tiempo que espera el HotSpot haciendo sondeos antes de cerrar automáticamente la sesión activa de un celular que se alejó de la cobertura Wi-Fi sin presionar "Cerrar sesión", liberando su cupo de Shared Users.',
    where: 'WinBox: IP > Hotspot > User Profiles > Keepalive Timeout (ej. 00:02:00) | CLI: /ip hotspot user profile set "1Hora" keepalive-timeout=2m',
  },
  {
    id: 'm5-mikrotik-api',
    moduleId: 5,
    en: 'MikroTik API (TCP Port 8728 / Ticket Generators)',
    es: 'Interfaz de Programación de Aplicaciones de RouterOS',
    definition:
      'Servicio nativo en el puerto TCP 8728 (8729 con SSL) que permite a aplicaciones externas (como generadores de fichas y códigos QR estilo WireNext o Mikhmon) conectarse al router para crear lotes de usuarios y perfiles de forma masiva.',
    where: 'WinBox: IP > Services > api (Port 8728, restringir Available From a la LAN) | CLI: /ip service enable api',
  },
  {
    id: 'm5-continuous-vs-paused',
    moduleId: 5,
    en: 'Continuous Time vs. Paused Time (uptime vs. limit-uptime)',
    es: 'Tiempo Corrido de Calendario vs. Tiempo Pausable de Consumo',
    definition:
      'En Tiempo Pausado (nativo con limit-uptime=1h), el reloj solo descuenta minutos mientras el cliente está conectado (puede usar 20 min hoy y 40 min mañana). En Tiempo Continuo (controlado con script al primer login), una ficha de 24 horas vence exactamente 24 horas calendario después de activarse, esté conectado o no.',
    where: 'WinBox: IP > Hotspot > Users > Limits (Limit Uptime) vs. User Profiles > Scripts (On Login) | CLI: /ip hotspot user add name="u1" limit-uptime=1h',
  },
  {
    id: 'm5-system-scripts',
    moduleId: 5,
    en: 'System > Scripts',
    es: 'Scripts de Automatización en Lenguaje RouterOS',
    definition:
      'Programas escritos en el lenguaje nativo de MikroTik para automatizar tareas administrativas, como estampar en el comentario de una ficha la fecha/hora exacta de su primer inicio de sesión o eliminar usuarios caducados y desconectarlos de Active.',
    where: 'WinBox: System > Scripts > [+] | CLI: /system script add name="limpiar-expirados" source={...}',
  },
  {
    id: 'm5-system-scheduler',
    moduleId: 5,
    en: 'System > Scheduler',
    es: 'Programador Periódico de Tareas (Cron de RouterOS)',
    definition:
      'Ejecuta comandos o scripts de manera automática cada cierto intervalo de tiempo (por ejemplo Interval=00:05:00 cada 5 minutos) para revisar qué fichas de tiempo continuo ya cumplieron su fecha de vencimiento y darlas de baja.',
    where: 'WinBox: System > Scheduler > [+] (Interval=00:05:00, On Event=limpiar-expirados) | CLI: /system scheduler add name="cada-5m" interval=5m on-event="limpiar-expirados"',
  },
  {
    id: 'm5-sntp-client',
    moduleId: 5,
    en: 'SNTP / NTP Client',
    es: 'Cliente de Sincronización de Fecha y Hora de Red',
    definition:
      'Los routers MikroTik económicos (hAP lite, LDF 5, OmniTik) NO tienen pila interna de reloj en placa: al apagarse vuelven a 1970 o a su fecha de compilación. Activar SNTP Client junto a System > Clock (Time Zone) es indispensable para que los scripts de vencimiento de fichas HotSpot y los logs funcionen con hora real.',
    where: 'WinBox: System > SNTP Client (Enabled=yes, Primary/Secondary NTP) + System > Clock | CLI: /system ntp client set enabled=yes',
  },

  // =========================================================================
  // MÓDULO 6: Voz sobre IP (VoIP) con VirtualBox, Linux/Issabel y Softphones
  // =========================================================================
  {
    id: 'm6-virtualbox-bridged',
    moduleId: 6,
    en: 'VirtualBox Bridged Adapter',
    es: 'Adaptador de Red en Modo Puente (Bridged)',
    definition:
      'Modo de red del hipervisor VirtualBox que conecta la tarjeta virtual de Linux/Issabel directamente en Capa 2 a la tarjeta Ethernet física de la PC anfitriona. A diferencia de NAT (10.0.2.15), permite que la VM obtenga una IP real de la LAN del router MikroTik (192.168.10.10/24) y sea alcanzable desde laptops y celulares Wi-Fi.',
    where: 'VirtualBox: Configuración > Red > Adaptador 1 > Conectado a: Adaptador Puente (Modo Promiscuo: Permitir todo)',
  },
  {
    id: 'm6-nmtui-netplan',
    moduleId: 6,
    en: 'nmtui / netplan (Static IP Configuration)',
    es: 'Herramientas de Configuración de IP Estática en Linux y Ubuntu',
    definition:
      'Utilidades de consola para fijar una dirección IP permanente (ej. 192.168.10.10/24) en la central telefónica para que nunca cambie al renovarse el DHCP: nmtui ofrece menús interactivos sobre NetworkManager (CentOS/Issabel), mientras que netplan aplica archivos YAML declarativos (/etc/netplan/*.yaml) en Ubuntu Server.',
    where: 'Consola root Issabel/CentOS: nmtui y systemctl restart network | Ubuntu: sudo nano /etc/netplan/01-voip.yaml y sudo netplan apply',
  },
  {
    id: 'm6-issabel-asterisk',
    moduleId: 6,
    en: 'Issabel PBX (Asterisk Engine)',
    es: 'Central Telefónica IP Issabel basada en Motor Asterisk',
    definition:
      'Distribución Linux de comunicaciones unificadas que integra el motor de conmutación telefónica Asterisk con base de datos MariaDB y un panel web HTTPS para gestionar extensiones SIP, buzones de voz, grabación de llamadas y colas sin editar archivos de texto manualmente.',
    where: 'Panel Web: https://192.168.10.10 (System > Dashboard > Processes Status) | CLI Linux: systemctl status asterisk y asterisk -rvvv',
  },
  {
    id: 'm6-sip-5060',
    moduleId: 6,
    en: 'SIP (Session Initiation Protocol · UDP/TCP 5060)',
    es: 'Protocolo de Iniciación de Sesiones (Puerto 5060)',
    definition:
      'Protocolo de señalización encargado de registrar los teléfonos en la central (REGISTER), iniciar el timbrado de una llamada (INVITE), negociar parámetros SDP (200 OK / ACK) y colgar (BYE). Importante: SIP solo establece y controla la llamada; no transporta la voz.',
    where: 'Issabel / Linphone: Puerto estándar UDP 5060 (5061 para TLS) | MikroTik: IP > Firewall > Service Ports (desactivar sip ALG)',
  },
  {
    id: 'm6-rtp-ports',
    moduleId: 6,
    en: 'RTP (Real-time Transport Protocol · UDP 10000–20000)',
    es: 'Protocolo de Transporte de Audio y Video en Tiempo Real',
    definition:
      'Protocolo que transporta los paquetes reales de voz y video digitalizados sobre UDP una vez que SIP estableció la llamada. En Asterisk/Issabel utiliza por defecto el rango de puertos dinámicos UDP 10000 al 20000.',
    where: 'CLI Asterisk: asterisk -rx "rtp show settings" | Firewall Linux: ufw allow 10000:20000/udp | WinBox: Tools > Torch',
  },
  {
    id: 'm6-sip-extension-secret',
    moduleId: 6,
    en: 'SIP Extension & Secret',
    es: 'Número de Interno Telefónico y Contraseña de Autenticación SIP',
    definition:
      'User Extension es el número interno marcable dentro de la central (ej. 100 laptop, 101 celular, 102 celular2), mientras que secret es la clave compartida con la que el softphone responde al desafío criptográfico de Asterisk para autorizar su registro.',
    where: 'Issabel Web: PBX > PBX Configuration > Basic > Extensions > Generic SIP Device (User Extension, Display Name, secret) + Apply Config',
  },
  {
    id: 'm6-dtmf-rfc2833',
    moduleId: 6,
    en: 'DTMF Mode (RFC 2833)',
    es: 'Envío de Tonos de Teclado Numérico fuera de Banda de Audio',
    definition:
      'Estándar que transmite los dígitos pulsados durante una llamada activa (por ejemplo "marque 1 para soporte") como eventos especiales dentro del flujo RTP en lugar de sonido puro, evitando que la compresión de audio distorsione los tonos de menú IVR.',
    where: 'Issabel Web: PBX > Extensions > Device Options > dtmfmode: rfc2833',
  },
  {
    id: 'm6-codecs-voip',
    moduleId: 6,
    en: 'Códecs G.711 (ulaw / alaw), GSM & H.264',
    es: 'Algoritmos de Codificación y Compresión de Voz y Video',
    definition:
      'Convierten el audio y video analógico en paquetes digitales: G.711 (ulaw y alaw, 64 kbps) entrega máxima fidelidad de voz en redes LAN; GSM (~13 kbps) ahorra ancho de banda en enlaces limitados; H.264 y VP8 habilitan videollamadas SIP entre softphones.',
    where: 'Issabel Web: PBX > Tools > Asterisk SIP Settings (Audio Codecs: ulaw, alaw, gsm; Video Support: Enabled, h264, vp8)',
  },
  {
    id: 'm6-one-way-audio-nat',
    moduleId: 6,
    en: 'One-Way Audio & SIP NAT',
    es: 'Falla de Audio en un Solo Sentido y Traducción NAT en SIP/SDP',
    definition:
      'Ocurre cuando la llamada timbra y conecta por SIP (UDP 5060), pero uno o ambos usuarios no escuchan nada porque el mensaje SDP anunció una IP inalcanzable o un firewall bloquea los puertos RTP (UDP 10000–20000). Se corrige declarando Static IP, Local Networks y nat=yes en Issabel.',
    where: 'Issabel Web: Asterisk SIP Settings (NAT=yes, Static IP=192.168.10.10, Local Networks=192.168.10.0/255.255.255.0) + nat=yes en cada extensión',
  },
  {
    id: 'm6-softphone-linphone',
    moduleId: 6,
    en: 'Softphone (Linphone / MicroSIP)',
    es: 'Teléfono IP por Software para Computadora y Smartphone',
    definition:
      'Aplicación cliente en PC (Windows/Linux) o móvil (Android/iOS) que emula un teléfono VoIP físico usando micrófono, parlantes y cámara del dispositivo para registrarse contra el dominio SIP de Issabel (192.168.10.10) sobre transporte UDP 5060.',
    where: 'Linphone: Asistente > Usar una cuenta SIP (Usuario: 100/101, Dominio SIP: 192.168.10.10, Transporte: UDP) > botón USE y punto verde activo',
  },
  {
    id: 'm6-ftp-voip-validation',
    moduleId: 6,
    en: 'FTP & VoIP Service Validation',
    es: 'Validación de Servicios en Red: Caudal TCP (FTP) y Tiempo Real (VoIP)',
    definition:
      'Pruebas complementarias de calidad de experiencia sobre la red del laboratorio: mientras FTP mide el caudal TCP sostenido transfiriendo archivos grandes, las llamadas VoIP entre extensiones de Issabel PBX y Linphone validan baja latencia, ausencia de jitter y pérdida cero de paquetes UDP en tiempo real.',
    where: 'Pruebas extremo a extremo en la LAN 192.168.10.0/24 (o a través de radioenlaces) vigilando asterisk -rx "sip show peers" y Tools > Torch',
  },
];

export default function LabGlossary({ moduleId = null, compact = false, onOpenModule = null }) {
  const [selectedMod, setSelectedMod] = useState(moduleId || 'all');
  const [query, setQuery] = useState('');
  const [expandedCompact, setExpandedCompact] = useState(true);

  const effectiveMod = compact && moduleId ? moduleId : selectedMod;

  const filteredTerms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GLOSSARY_TERMS.filter((item) => {
      if (effectiveMod !== 'all' && item.moduleId !== Number(effectiveMod)) return false;
      if (!q) return true;
      return (
        item.en.toLowerCase().includes(q) ||
        item.es.toLowerCase().includes(q) ||
        item.definition.toLowerCase().includes(q) ||
        item.where.toLowerCase().includes(q)
      );
    });
  }, [effectiveMod, query]);

  const countsByModule = useMemo(() => {
    const map = { all: GLOSSARY_TERMS.length, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    for (const t of GLOSSARY_TERMS) map[t.moduleId] += 1;
    return map;
  }, []);

  // =========================================================================
  // VISTA COMPACTA (Integrada dentro de cada lección del Módulo 1 al 6)
  // =========================================================================
  if (compact) {
    const meta = MODULE_META[moduleId] || MODULE_META[1];
    return (
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-mono font-semibold ${meta.badgeCls}`}>
              Glosario {meta.code} ({countsByModule[meta.id]} términos)
            </span>
            <h3 className="text-sm font-semibold text-white">
              Conceptos clave del {meta.title.split('·')[1]?.trim() || `Módulo ${meta.id}`}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Filtrar en ${meta.code} (ej. ${meta.id === 6 ? 'SIP, RTP, Bridged' : meta.id === 4 ? 'CCQ, station-bridge' : meta.id === 3 ? 'PVID, Trunk' : 'término o CLI'})...`}
              aria-label={`Filtrar términos del Módulo ${meta.id}`}
              className="w-56 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setExpandedCompact((v) => !v)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-600 hover:text-white"
            >
              {expandedCompact ? 'Minimizar' : `Mostrar (${filteredTerms.length})`}
            </button>
          </div>
        </div>

        {expandedCompact && (
          <>
            {filteredTerms.length === 0 ? (
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs text-slate-400">
                No se encontraron términos en este módulo para &ldquo;{query}&rdquo;.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[430px] overflow-y-auto pr-1">
                {filteredTerms.map((t) => (
                  <article
                    key={t.id}
                    className="rounded-lg border border-slate-800 bg-slate-950/90 p-3 flex flex-col justify-between gap-2"
                  >
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-white">{t.en}</div>
                      <div className="text-xs font-medium text-sky-300">{t.es}</div>
                      <p className="text-xs text-slate-300 leading-relaxed pt-0.5">{t.definition}</p>
                    </div>
                    <div className="rounded border border-slate-800/90 bg-slate-900/90 px-2 py-1.5 font-mono text-xs text-emerald-300 break-words">
                      {t.where}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    );
  }

  // =========================================================================
  // VISTA COMPLETA (Pestaña superior "Glosario Técnico")
  // =========================================================================
  return (
    <div className="space-y-5">
      {/* Cabecera y buscador instantáneo */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 to-slate-950 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5 max-w-3xl">
            <span className="inline-block rounded-full border border-sky-500/30 bg-sky-500/15 px-2.5 py-0.5 font-mono text-xs text-sky-300">
              Referencia Progresiva Desde Cero · Telecomunicaciones 2 (UMSS)
            </span>
            <h1 className="text-xl sm:text-2xl font-bold text-white">
              Glosario Técnico Completo de los 6 Laboratorios (MikroTik &amp; VoIP)
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Diccionario práctico en inglés y español pensado para principiantes: explica qué significa cada concepto en la vida real y muestra exactamente en qué menú de WinBox o comando RouterOS CLI se configura.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-center shrink-0">
            <div className="text-xs text-slate-400">Mostrando</div>
            <div className="font-mono text-xl font-bold text-sky-300">
              {filteredTerms.length}/{GLOSSARY_TERMS.length}
            </div>
            <div className="text-xs text-slate-400">términos técnicos</div>
          </div>
        </div>

        {/* Barra de búsqueda */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar término en inglés/español, sigla, explicación o comando CLI (ej. CCQ, PVID, station-bridge, masquerade, Dijkstra)..."
              aria-label="Buscar término en el glosario técnico"
              className="flex-1 min-w-[260px] rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                Limpiar búsqueda
              </button>
            )}
          </div>

          {/* Accesos rápidos */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-slate-400 mr-1">Búsquedas rápidas:</span>
            {QUICK_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => setQuery((prev) => (prev.toLowerCase() === chip.toLowerCase() ? '' : chip))}
                className={`rounded-md border px-2 py-0.5 font-mono text-xs transition ${
                  query.toLowerCase() === chip.toLowerCase()
                    ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                    : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                }`}
              >
                {chip}
              </button>
            ))}
          </div>
        </div>

        {/* Filtro por Módulo 1 a 5 */}
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={() => setSelectedMod('all')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              selectedMod === 'all'
                ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
            }`}
          >
            Todos los módulos ({countsByModule.all})
          </button>
          {Object.values(MODULE_META).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelectedMod(m.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                Number(selectedMod) === m.id
                  ? m.pillActiveCls
                  : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
              }`}
            >
              {m.code} · {m.short} ({countsByModule[m.id]})
            </button>
          ))}
        </div>
      </section>

      {/* Resultados agrupados o filtrados */}
      {filteredTerms.length === 0 ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center space-y-2">
          <div className="text-sm font-semibold text-white">
            No encontramos coincidencias para &ldquo;{query}&rdquo;
          </div>
          <p className="text-xs text-slate-400">
            Prueba buscando por la sigla en inglés (ej. <code className="text-sky-300">LSA</code>, <code className="text-sky-300">SNR</code>, <code className="text-sky-300">CHAP</code>) o cambiando el filtro a &ldquo;Todos los módulos&rdquo;.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSelectedMod('all');
            }}
            className="mt-2 rounded-lg border border-sky-500/50 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-200"
          >
            Restablecer filtros
          </button>
        </section>
      ) : (
        [1, 2, 3, 4, 5, 6].map((modNum) => {
          const items = filteredTerms.filter((t) => t.moduleId === modNum);
          if (items.length === 0) return null;
          const meta = MODULE_META[modNum];

          return (
            <section key={modNum} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                <div className="flex items-center gap-2">
                  <span className={`rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold ${meta.badgeCls}`}>
                    {meta.code}
                  </span>
                  <h2 className="text-sm sm:text-base font-bold text-white">{meta.title}</h2>
                  <span className="text-xs text-slate-400">({items.length})</span>
                </div>
                {onOpenModule && (
                  <button
                    type="button"
                    onClick={() => onOpenModule(modNum)}
                    className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-sky-300 hover:border-slate-700 hover:text-sky-200"
                  >
                    Ir al laboratorio {meta.code} →
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {items.map((t) => (
                  <article
                    key={t.id}
                    className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 flex flex-col justify-between gap-3 hover:border-slate-700 transition"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-white leading-snug">{t.en}</h3>
                          <div className="text-xs font-medium text-sky-300 mt-0.5">{t.es}</div>
                        </div>
                        <span className={`shrink-0 rounded border px-2 py-0.5 font-mono text-xs ${meta.badgeCls}`}>
                          {meta.code}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed pt-1">{t.definition}</p>
                    </div>

                    <div className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 space-y-0.5">
                      <div className="text-xs font-semibold text-slate-400">Dónde se aplica (WinBox / CLI):</div>
                      <div className="font-mono text-xs text-emerald-300 break-words leading-relaxed">
                        {t.where}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}
