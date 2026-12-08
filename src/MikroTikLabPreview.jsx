import React, { useMemo, useState } from 'react';
import TopologySimulator from './TopologySimulator';
import { IMG } from './simEngine';
import RadioenlacesLab from './RadioenlacesLab';
import LabGlossary from './LabGlossary';

/**
 * Vista previa interactiva (prototipo JSX sin base de datos ni despliegue)
 * Guía Interactiva de Estudio y Referencia Rápida — MikroTik RouterOS
 * Contenido depurado de los 8 PDFs (excluyendo Issabel/PBX/VoIP).
 * Interfaz en español; menús WinBox, parámetros y CLI en inglés.
 */

// ---------------------------------------------------------------------------
// Utilidades matemáticas reales (VLSM, RF, QR determinístico)
// ---------------------------------------------------------------------------
function ipToInt(ip) {
  const parts = ip.trim().split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return null;
  }
  return (((parts[0] << 24) >>> 0) + ((parts[1] << 16) >>> 0) + ((parts[2] << 8) >>> 0) + parts[3]) >>> 0;
}

function intToIp(num) {
  return [
    (num >>> 24) & 255,
    (num >>> 16) & 255,
    (num >>> 8) & 255,
    num & 255,
  ].join('.');
}

function prefixToMask(prefix) {
  if (prefix === 0) return '0.0.0.0';
  const mask = (~((1 << (32 - prefix)) - 1)) >>> 0;
  return intToIp(mask);
}

function calculateVlsm(baseCidr, hostListStr) {
  const [ipStr, prefixStr] = baseCidr.split('/');
  const baseIpInt = ipToInt(ipStr || '');
  const basePrefix = Number(prefixStr);
  if (baseIpInt === null || Number.isNaN(basePrefix) || basePrefix < 8 || basePrefix > 30) {
    return { error: 'Ingresa una red base válida en formato CIDR (ej. 192.168.100.0/24).' };
  }

  const hostReqs = hostListStr
    .split(/[\s,;]+/)
    .map((s) => Number(s.trim()))
    .filter((n) => !Number.isNaN(n) && n > 0)
    .map((hosts, idx) => ({ id: idx + 1, hosts }))
    .sort((a, b) => b.hosts - a.hosts);

  if (hostReqs.length === 0) {
    return { error: 'Ingresa al menos un requerimiento de hosts mayor a 0.' };
  }

  const blockMask = (~((1 << (32 - basePrefix)) - 1)) >>> 0;
  const networkStart = (baseIpInt & blockMask) >>> 0;
  const blockSize = Math.pow(2, 32 - basePrefix);
  const blockEnd = networkStart + blockSize - 1;

  let cursor = networkStart;
  const rows = [];

  for (const req of hostReqs) {
    // +2 por dirección de red y broadcast
    let hostBits = 2;
    while (Math.pow(2, hostBits) - 2 < req.hosts && hostBits < 30) {
      hostBits++;
    }
    const subnetPrefix = 32 - hostBits;
    const size = Math.pow(2, hostBits);

    if (cursor % size !== 0) {
      cursor = Math.ceil(cursor / size) * size;
    }

    if (cursor + size - 1 > blockEnd) {
      return {
        error: `No hay espacio suficiente en ${intToIp(networkStart)}/${basePrefix} para la subred de ${req.hosts} hosts.`,
        rows,
      };
    }

    rows.push({
      label: `Subred ${rows.length + 1}`,
      requested: req.hosts,
      usable: size - 2,
      network: `${intToIp(cursor)}/${subnetPrefix}`,
      mask: prefixToMask(subnetPrefix),
      firstHost: intToIp(cursor + 1),
      lastHost: intToIp(cursor + size - 2),
      broadcast: intToIp(cursor + size - 1),
    });
    cursor += size;
  }

  return {
    error: null,
    baseNetwork: `${intToIp(networkStart)}/${basePrefix}`,
    usedAddresses: cursor - networkStart,
    totalAddresses: blockSize,
    rows,
  };
}

function buildQrMatrix(text) {
  // Matriz visual 21x21 con patrones de posición estándar + hash determinístico del payload
  const size = 21;
  const grid = Array.from({ length: size }, () => Array(size).fill(false));

  const drawFinder = (r0, c0) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const center = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[r0 + r][c0 + c] = border || center;
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  let seed = 2166136261;
  for (let i = 0; i < text.length; i++) {
    seed ^= text.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= size - 8;
      const inBottomLeft = r >= size - 8 && c < 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;
      if (r === 6 || c === 6) {
        grid[r][c] = (r + c) % 2 === 0;
        continue;
      }
      seed ^= (r * 31 + c * 17) >>> 0;
      seed = Math.imul(seed, 16777619) >>> 0;
      grid[r][c] = (seed & 3) === 0 || (seed & 5) === 5;
    }
  }
  return grid;
}

// ---------------------------------------------------------------------------
// Datos técnicos depurados de los 8 PDFs (sin Issabel/PBX/VoIP)
// ---------------------------------------------------------------------------
const MODULES = [
  {
    id: 1,
    slug: 'fundamentos-hap-lite',
    code: 'M1',
    title: 'Fundamentos de Red y MikroTik hAP lite TC',
    hardware: 'MikroTik hAP lite TC (RB941-2nD-TC) — Solo 2,4 GHz',
    summary:
      'Direccionamiento IP, modelos OSI y TCP/IP, VLSM, puesta en marcha desde cero por WinBox/CLI y herramientas de diagnóstico y control de tráfico.',
    accent: 'sky',
    hardwareWarning:
      'El hAP lite TC (RB941-2nD-TC) solo posee radio integrado de 2,4 GHz (802.11b/g/n). No admite enlaces en 5 GHz.',
    lessons: [
      {
        id: 'm1-puesta-marcha',
        title: 'Puesta en marcha desde cero en hAP lite TC',
        versions: ['v6', 'v7'],
        interactiveTool: 'vlsm',
        summary:
          'Acceso por MAC/IP en WinBox, limpieza con No Default Configuration, identidad, bridge LAN, DHCP Client/Server, srcnat masquerade y Wi-Fi WPA2 en 2,4 GHz.',
        winboxSteps: [
          {
            step: 'Acceso por Capa 2 (MAC) o Capa 3 (IP)',
            path: 'WinBox > Neighbors > Connect To (MAC Address)',
            detail:
              'Usa la pestaña Neighbors y haz clic sobre la dirección MAC para conectar en Capa 2 incluso antes de asignar IP.',
            expected: 'Sesión abierta mostrando RB941-2nD en la barra superior.',
          },
          {
            step: 'Limpieza total de fábrica',
            path: 'System > Reset Configuration',
            detail:
              'Marca No Default Configuration y Do Not Backup. Haz clic en Reset Configuration y reconecta por MAC tras el reinicio.',
            expected: 'Router sin interfaces bridge ni reglas previas por defecto.',
          },
          {
            step: 'Identidad, Bridge LAN y puertos',
            path: 'System > Identity | Bridge > Bridge > + | Bridge > Ports',
            detail:
              'Asigna Identity (ej. R1). Crea bridge1 y añade ether2, ether3, ether4 y wlan1 (reservando ether1 para WAN).',
            expected: 'Puertos activos en Bridge > Ports con bridge1.',
          },
          {
            step: 'WAN (DHCP Client), LAN (IP + DHCP Server) y NAT',
            path: 'IP > DHCP Client | IP > Addresses | IP > DHCP Server > DHCP Setup | IP > Firewall > NAT',
            detail:
              'Configura DHCP Client en ether1 (Add Default Route: yes). Asigna IP estática al bridge1 (ej. 192.168.100.1/28), ejecuta DHCP Setup sobre bridge1 y crea regla srcnat con Out. Interface: ether1 y Action: masquerade.',
            expected: 'Estado bound en ether1 y clientes LAN recibiendo IP e Internet.',
          },
          {
            step: 'Wi-Fi básico 2,4 GHz y perfil WPA2',
            path: 'Wireless > Security Profiles | Wireless > WiFi Interfaces > wlan1',
            detail:
              'Crea perfil dynamic keys con WPA2 PSK (aes ccm). Configura wlan1 en Mode: ap bridge, Band: 2GHz-B/G/N, Channel Width: 20MHz.',
            expected: 'wlan1 en estado running ap y clientes Wi-Fi autenticados.',
          },
        ],
        cliV6: `/system identity set name="R1-hAP-lite"
/interface bridge add name=bridge1
/interface bridge port add bridge=bridge1 interface=ether2
/interface bridge port add bridge=bridge1 interface=ether3
/interface bridge port add bridge=bridge1 interface=ether4
/interface bridge port add bridge=bridge1 interface=wlan1
/ip address add address=192.168.100.1/28 interface=bridge1
/ip dhcp-client add interface=ether1 disabled=no
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade
/ip dns set servers=8.8.8.8,8.8.4.4 allow-remote-requests=yes
/interface wireless security-profiles add name=LLAVE1 mode=dynamic-keys authentication-types=wpa2-psk wpa2-pre-shared-key="ClaveSegura2026"
/interface wireless set wlan1 mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz ssid="MikroTik-Lab" security-profile=LLAVE1 disabled=no`,
        cliV7: `# Equivalente RouterOS v7 (con paquete wireless legacy o wifi según dispositivo)
/system identity set name="R1-hAP-lite"
/interface bridge add name=bridge1
/interface bridge port add bridge=bridge1 interface=ether2
/interface bridge port add bridge=bridge1 interface=ether3
/interface bridge port add bridge=bridge1 interface=ether4
/interface bridge port add bridge=bridge1 interface=wlan1
/ip address add address=192.168.100.1/28 interface=bridge1
/ip dhcp-client add interface=ether1 disabled=no
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade
/ip dns set servers=8.8.8.8,8.8.4.4 allow-remote-requests=yes`,
        warnings:
          'Errata depurada de los apuntes: el DHCP Client se configura en IP > DHCP Client (no en IP > DHCP Server). Asegura siempre contraseña de usuario admin desde el inicio.',
        scenarioId: 'topo-m1-hap',
        diagnostics: [
          {
            id: 'd-m1-1',
            symptom: 'Los clientes LAN obtienen IP por DHCP pero no navegan por Internet.',
            check: 'Verificar IP > Firewall > NAT (Out. Interface = ether1, Action = masquerade) y IP > DNS (Allow Remote Requests activo).',
            resolution: 'Corregir interfaz de salida WAN en srcnat (nunca apuntar al bridge LAN en el router de borde) y habilitar DNS remoto.',
          },
          {
            id: 'd-m1-2',
            symptom: 'La interfaz wlan1 no aparece disponible para clientes en 5 GHz.',
            check: 'Revisar Interfaces / Wireless en WinBox para validar banda del hardware RB941-2nD-TC.',
            resolution: 'Confirmar configuración en Band: 2GHz-B/G/N; este equipo no posee radio de 5 GHz.',
          },
        ],
      },
      {
        id: 'm1-diagnostico-trafico',
        title: 'Diagnóstico, selección de rutas, ECMP, Check Gateway, dst-nat y Bonding',
        versions: ['v6', 'v7'],
        interactiveTool: 'vlsm',
        summary:
          'Uso de ping, traceroute, Torch, Distancia Administrativa, Longest Prefix Match, ECMP, Check Gateway, port forwarding (dst-nat) y agregación Bonding.',
        winboxSteps: [
          {
            step: 'Diagnóstico activo',
            path: 'Tools > Ping | Tools > Traceroute | Tools > Torch',
            detail:
              'Usa Ping/Traceroute para comprobar saltos TTL y caídas; usa Torch sobre una interfaz para inspeccionar IPs, puertos y consumo en tiempo real.',
            expected: 'Identificación exacta de origen/destino y latencia por salto.',
          },
          {
            step: 'Check Gateway y ECMP en rutas',
            path: 'IP > Routes > + > General',
            detail:
              'Activa Check Gateway: ping o arp (sondeo cada 10 s; tras 2 fallos = 20 s marca la ruta unreachable). En ECMP añade múltiples gateways separados con la flecha.',
            expected: 'Conmutación automática cuando un enlace adyacente deja de responder.',
          },
          {
            step: 'Port Forwarding (dst-nat)',
            path: 'IP > Firewall > NAT > + > Chain: dstnat',
            detail:
              'Especifica Protocol (6 tcp), Dst. Port externo y en Action elige dst-nat hacia To Addresses (IP interna) y To Ports.',
            expected: 'Tráfico entrante por WAN redirigido al servidor interno.',
          },
        ],
        cliV6: `/tool torch ether1 src-address=0.0.0.0/0
/ip route add dst-address=0.0.0.0/0 gateway=10.10.10.5,10.10.11.1 check-gateway=ping
/ip firewall nat add chain=dstnat in-interface=ether1 protocol=tcp dst-port=5000 action=dst-nat to-addresses=192.168.0.13 to-ports=25555
/interface bonding add name=bonding1 slaves=ether2,ether3 mode=balance-rr`,
        cliV7: `# En RouterOS v7 ECMP se define creando múltiples rutas con igual Distance
/ip route add dst-address=0.0.0.0/0 gateway=10.10.10.5 check-gateway=ping distance=1
/ip route add dst-address=0.0.0.0/0 gateway=10.10.11.1 check-gateway=ping distance=1
/ip firewall nat add chain=dstnat in-interface=ether1 protocol=tcp dst-port=5000 action=dst-nat to-addresses=192.168.0.13 to-ports=25555`,
        warnings:
          'Recuerda el orden de preferencia de rutas: primero el prefijo más específico (Longest Prefix Match, p. ej. /29 gana a /26), luego menor Distancia Administrativa (Connected=0, Static=1, OSPF=110, RIP=120).',
        scenarioId: 'topo-m1-hap',
        diagnostics: [
          {
            id: 'd-m1-3',
            symptom: 'La ruta en IP > Routes aparece en color azul (unreachable).',
            check: 'Verificar si la interfaz física está caída o el gateway no pertenece a ninguna subred conectada directamente.',
            resolution: 'Confirmar cableado/puerto activo y que la IP del next-hop sea alcanzable por una interfaz en estado running.',
          },
        ],
      },
    ],
  },
  {
    id: 2,
    slug: 'enrutamiento-estatico-rip-ospf',
    code: 'M2',
    title: 'Enrutamiento Estático, RIP v1/v2 y OSPF',
    hardware: 'Anillo de 4 routers hAP lite (160.160.0.0) y triángulo RIP (192.168.100.0/24)',
    summary:
      'Rutas estáticas y flotantes, prevención de bucles en anillo, RIP v1 vs. v2 con VLSM, y OSPF con loopback /32, áreas, tipos de red y manipulación de Cost.',
    accent: 'amber',
    hardwareWarning:
      'Las capturas base corresponden a RouterOS v6.49.x. En RouterOS v7 cambian las rutas de menú y sintaxis CLI para RIP y OSPF (ver pestañas v6/v7).',
    lessons: [
      {
        id: 'm2-estatico-anillo',
        title: 'Enrutamiento estático, rutas flotantes y bucles en anillo',
        versions: ['v6', 'v7'],
        interactiveTool: 'routing-sim',
        summary:
          'Configuración de subredes remotas, ruta 0.0.0.0/0, distancia administrativa para respaldo flotante y prevención de bucles en topologías en anillo de 4 routers.',
        winboxSteps: [
          {
            step: 'Declarar subredes no conocidas y ruta por defecto',
            path: 'IP > Routes > +',
            detail:
              'En un anillo de 4 routers (R1–R4), configura un sentido principal para cada subred remota y deja la ruta de respaldo con mayor Distance (ruta flotante, ej. Distance: 2) para evitar bucles de reenvío.',
            expected: 'Rutas activas con bandera AS hacia R4 (salida a Internet).',
          },
          {
            step: 'Verificar camino sin bucles con Traceroute',
            path: 'Tools > Traceroute',
            detail:
              'Ejecuta Traceroute desde R1 hacia 160.160.0.162 y 160.160.0.65 para confirmar que los saltos no oscilan entre dos vecinos.',
            expected: 'Salto directo R1 → R2 → R4 sin repetición de IPs (.173/.174).',
          },
        ],
        cliV6: `# Ejemplo en R1 (anillo 160.160.0.0) con ruta principal por R2 y flotante por R3
/ip route add dst-address=160.160.0.64/27 gateway=160.160.0.174 distance=1 check-gateway=ping
/ip route add dst-address=160.160.0.64/27 gateway=160.160.0.170 distance=2 check-gateway=ping
/ip route add dst-address=0.0.0.0/0 gateway=160.160.0.174 distance=1 check-gateway=ping`,
        cliV7: `# Compatible en RouterOS v7
/ip route add dst-address=160.160.0.64/27 gateway=160.160.0.174 distance=1 check-gateway=ping
/ip route add dst-address=160.160.0.64/27 gateway=160.160.0.170 distance=2 check-gateway=ping
/ip route add dst-address=0.0.0.0/0 gateway=160.160.0.174 distance=1 check-gateway=ping`,
        warnings:
          'No mantengas rutas estáticas activas en sentido inverso cuando pasas a enrutamiento dinámico: Distance 1 (estática) siempre gana a OSPF (110) y RIP (120).',
        scenarioId: 'topo-m2-ring',
        diagnostics: [
          {
            id: 'd-m2-1',
            symptom: 'El ping o traceroute queda rebotando en bucle entre .173 y .174.',
            check: 'Revisar IP > Routes en ambos extremos buscando rutas estáticas que apunten mutuamente hacia el mismo destino.',
            resolution: 'Unificar el sentido de las rutas en el anillo o desactivar/subir Distance de la ruta estática redundante.',
          },
        ],
      },
      {
        id: 'm2-rip-v1-v2',
        title: 'RIP v1 vs. RIP v2 (VLSM y redistribución de default)',
        versions: ['v6', 'v7'],
        interactiveTool: 'routing-sim',
        summary:
          'Diferencias entre RIP v1 (classful) y RIP v2 (classless/VLSM), interfaces Receive/Send v2, Distribute Default y conmutación automática ante corte de enlace.',
        winboxSteps: [
          {
            step: 'Habilitar interfaces en RIP v2',
            path: '[v6] Routing > RIP > Interfaces > + | [v7] Routing > RIP > Interface Templates',
            detail:
              'Selecciona Receive: v2 y Send: v2 para soportar máscaras variables (VLSM). En v6 nunca está en IP > Routes (errata corregida de guía).',
            expected: 'Vecinos intercambiando tablas cada 30 s con prefijos /26, /27, /28, /29 y /30.',
          },
          {
            step: 'Configurar RIP Settings y Networks',
            path: '[v6] Routing > RIP > RIP Settings & Networks',
            detail:
              'En el router con Internet (R4/R1) activa Distribute Default: always, Redistribute Static y Redistribute Connected. Declara las redes locales en Networks.',
            expected: 'Los routers remotos aprenden DAr 0.0.0.0/0 (Distance: 120).',
          },
        ],
        cliV6: `# RouterOS v6 — RIP v2 en R4 (borde con Internet)
/routing rip set distribute-default=always redistribute-connected=yes redistribute-static=yes
/routing rip interface add interface=all receive=v2 send=v2
/routing rip network add network=160.160.0.64/27
/routing rip network add network=160.160.0.160/30
/routing rip network add network=160.160.0.164/30`,
        cliV7: `# RouterOS v7 — Nueva arquitectura /routing/rip
/routing rip instance add name=rip-inst afi=ipv4 redistribute=connected,static
/routing rip interface-template add instance=rip-inst interfaces=ether3,ether4,bridge1 mode=passive`,
        warnings:
          'RIP tiene límite de 15 saltos (16 = inalcanzable) y temporizador de expiración de 180 s. Desactiva las rutas estáticas manuales a 0.0.0.0/0 en los routers internos para que usen la DAr aprendida.',
        scenarioId: 'topo-m2-triangle',
        diagnostics: [
          {
            id: 'd-m2-2',
            symptom: 'Hay ping entre todos los routers RIP pero los internos no tienen salida a Internet.',
            check: 'Comprobar que el router conectado al ISP tenga Distribute Default: always y que los demás no tengan rutas estáticas 0.0.0.0/0 bloqueando la DAr.',
            resolution: 'Desactivar rutas estáticas 0.0.0.0/0 en routers sin WAN directa y verificar recepción de 0.0.0.0/0 con flag DAr.',
          },
        ],
      },
      {
        id: 'm2-ospf-completo',
        title: 'OSPF: Loopback /32, áreas, tipos de red y manipulación de Cost',
        versions: ['v6', 'v7'],
        interactiveTool: 'routing-sim',
        summary:
          'Configuración de bridge loopback /32 como Router ID, instancia default, redistribución as type 1/2, áreas backbone/stub/nssa, tipos broadcast/point-to-point/nbma y ajuste de Cost.',
        winboxSteps: [
          {
            step: 'Crear interfaz Loopback /32 estable',
            path: 'Bridge > + (name: loopback) | IP > Addresses (30.30.0.x/32)',
            detail:
              'Un bridge vacío actúa como loopback siempre activa (no cae si un puerto físico se desconecta), ideal como Router ID.',
            expected: 'Router ID fijo (ej. R4: 30.30.0.8, R3: 30.30.0.7, R2: 30.30.0.6, R1: 30.30.0.5).',
          },
          {
            step: 'Instancia, Áreas y Redes',
            path: '[v6] Routing > OSPF > Instances / Networks | [v7] Routing > OSPF > Instances / Areas / Interface Templates',
            detail:
              'En v6 edita la instancia default con Router ID = IP loopback y as type 1 (o type 2 para no sumar costo interno). Añade las redes locales al área backbone (0.0.0.0), o define áreas stub/nssa en topologías multiárea con ABR/ASBR.',
            expected: 'Adyacencias en estado Full dentro de OSPF > Neighbors y rutas DAo (Distance 110).',
          },
          {
            step: 'Manipular Cost y tipo de red',
            path: 'Routing > OSPF > Interfaces > +',
            detail:
              'Cambia Cost (por defecto 10) a 15 en un enlace para forzar tráfico por el camino alternativo de menor costo, y selecciona Network Type (broadcast, point-to-point o nbma).',
            expected: 'Traceroute cambia instantáneamente hacia el camino de menor costo total.',
          },
        ],
        cliV6: `# RouterOS v6 — OSPF en R4
/interface bridge add name=loopback
/ip address add address=30.30.0.8/32 interface=loopback
/routing ospf instance set [find default=yes] router-id=30.30.0.8 distribute-default=always-as-type-1 redistribute-connected=as-type-1 redistribute-static=as-type-1
/routing ospf network add network=160.160.0.64/27 area=backbone
/routing ospf network add network=160.160.0.160/30 area=backbone
/routing ospf network add network=160.160.0.164/30 area=backbone
/routing ospf interface add interface=ether3 cost=15 network-type=point-to-point`,
        cliV7: `# RouterOS v7 — OSPF v2
/interface bridge add name=loopback
/ip address add address=30.30.0.8/32 interface=loopback
/routing ospf instance add name=ospf-v4 version=2 router-id=30.30.0.8 originate-default=always redistribute=connected,static
/routing ospf area add name=backbone-v4 area-id=0.0.0.0 instance=ospf-v4
/routing ospf interface-template add area=backbone-v4 networks=160.160.0.64/27,160.160.0.160/30,160.160.0.164/30 cost=10 type=ptp`,
        warnings:
          'Si solo configuras 3 de los 4 routers en OSPF o dejas rutas estáticas viejas habilitadas, aparecerán asimetrías o pérdida parcial de paquetes.',
        scenarioId: 'topo-m2-ring',
        diagnostics: [
          {
            id: 'd-m2-3',
            symptom: 'Los vecinos OSPF no alcanzan estado Full o quedan en Init/ExStart.',
            check: 'Verificar que ambos extremos coincidan en Área, MTU, Network Type y autenticación.',
            resolution: 'Igualar Network Type (ej. point-to-point en enlaces /30) y área en ambas interfaces vecinas.',
          },
        ],
      },
    ],
  },
  {
    id: 3,
    slug: 'vlans-router-crs',
    code: 'M3',
    title: 'VLAN IEEE 802.1Q en Router y Switch CRS',
    hardware: 'Router hAP lite (Trunk) + CRS109-8G-1S-2HnD-IN',
    summary:
      'Router-on-a-stick con Interface Lists, DHCP independientes, aislamiento estricto por Firewall y comparación práctica entre Bridge VLAN Filtering y Switch Chip.',
    accent: 'emerald',
    hardwareWarning:
      'Nota de depuración: el apunte original escribe CRS109-8G-15-2HnD-IN (errata de OCR por CRS109-8G-1S-2HnD-IN). El soporte de Bridge VLAN Filtering con offload y menús Switch depende del modelo CRS y versión de RouterOS.',
    lessons: [
      {
        id: 'm3-router-vlans',
        title: 'Router troncal 802.1Q, Interface Lists, DHCP y aislamiento',
        versions: ['v6', 'v7'],
        interactiveTool: 'vlan-matrix',
        summary:
          'Creación de VLAN1001–1003 sobre ether1 troncal, lista de interfaces VLANS, servidores DHCP separados, NAT por ether4 y aislamiento inter-VLAN con Firewall Filter.',
        winboxSteps: [
          {
            step: 'Interfaces VLAN e Interface List',
            path: 'Interfaces > VLAN > + | Interfaces > Interface List > Lists',
            detail:
              'Crea VLAN1001 (ID 1001), VLAN1002 (ID 1002) y VLAN1003 (ID 1003) sobre la interfaz troncal ether1. Agrúpalas en Interface List llamada VLANS.',
            expected: 'Tres subinterfaces etiquetadas sobre ether1.',
          },
          {
            step: 'IPs, DHCP por VLAN y NAT en WAN (ether4)',
            path: 'IP > Addresses | IP > DHCP Server > DHCP Setup | IP > Firewall > NAT',
            detail:
              'Asigna 10.1.0.1/24, 10.2.0.1/24 y 10.3.0.1/24 a cada VLAN y corre DHCP Setup en cada una. Configura NAT srcnat con Out. Interface: ether4 (WAN), NO ether1.',
            expected: 'Clientes de cada VLAN reciben IP de su subred y salen a Internet por ether4.',
          },
          {
            step: 'Aislamiento estricto en Firewall Filter',
            path: 'IP > Firewall > Filter Rules > + (Chain: forward)',
            detail:
              'RouterOS enruta entre VLANs por defecto al tener IP asignada. Para aislar completamente todas las VLANs entre sí, crea regla forward: In. Interface List = VLANS, Out. Interface List = VLANS, Action = drop.',
            expected: 'Ping bloqueado al 100% entre VLAN 1001, 1002 y 1003 manteniendo salida a Internet.',
          },
        ],
        cliV6: `/interface vlan add name=VLAN1001 vlan-id=1001 interface=ether1
/interface vlan add name=VLAN1002 vlan-id=1002 interface=ether1
/interface vlan add name=VLAN1003 vlan-id=1003 interface=ether1
/interface list add name=VLANS
/interface list member add list=VLANS interface=VLAN1001
/interface list member add list=VLANS interface=VLAN1002
/interface list member add list=VLANS interface=VLAN1003
/ip address add address=10.1.0.1/24 interface=VLAN1001
/ip address add address=10.2.0.1/24 interface=VLAN1002
/ip address add address=10.3.0.1/24 interface=VLAN1003
/ip firewall nat add chain=srcnat out-interface=ether4 action=masquerade
/ip firewall filter add chain=forward in-interface-list=VLANS out-interface-list=VLANS action=drop comment="Aislar todas las VLANs entre si"`,
        cliV7: `# Idéntico en RouterOS v7 para interfaces VLAN, Interface Lists y Firewall Filter
/interface vlan add name=VLAN1001 vlan-id=1001 interface=ether1
/interface vlan add name=VLAN1002 vlan-id=1002 interface=ether1
/interface vlan add name=VLAN1003 vlan-id=1003 interface=ether1
/interface list add name=VLANS
/interface list member add list=VLANS interface=VLAN1001
/interface list member add list=VLANS interface=VLAN1002
/interface list member add list=VLANS interface=VLAN1003
/ip firewall filter add chain=forward in-interface-list=VLANS out-interface-list=VLANS action=drop`,
        warnings:
          'Errata depurada del PDF: en el texto del paso 5 se mencionaba Out. Interface Ether1 por error de copia; la salida real a Internet es ether4 (donde está el DHCP Client). Además, bloquear solo 1001↔1002 deja abierta la comunicación hacia 1003.',
        scenarioId: 'topo-m3-vlan',
        diagnostics: [
          {
            id: 'd-m3-1',
            symptom: 'Los equipos de la VLAN 1003 aún pueden hacer ping a la VLAN 1001 o 1002.',
            check: 'Revisar IP > Firewall > Filter Rules en chain forward.',
            resolution: 'Usar in-interface-list=VLANS y out-interface-list=VLANS con action=drop en lugar de bloquear solo un par suelto.',
          },
        ],
      },
      {
        id: 'm3-crs-dos-metodos',
        title: 'CRS109: Bridge VLAN Filtering (+Wi-Fi) vs. Chip de Switch',
        versions: ['v6', 'v7'],
        interactiveTool: 'vlan-matrix',
        summary:
          'Implementación diferenciada en CRS109-8G-1S-2HnD-IN: Método 1 con Bridge VLAN Filtering y VAPs en ap-bridge; Método 2 con Switch Chip (Ingress Translation, Egress Tag, Switch VLAN).',
        winboxSteps: [
          {
            step: 'Método 1: Bridge VLAN Filtering + Wi-Fi virtual',
            path: 'Wireless (VAPs wlan1/2/3) | Bridge > VLAN Filtering | Bridge > Ports (PVID) | Bridge > VLANs',
            detail:
              'Crea wlan2 y wlan3 virtuales sobre wlan1 en ap-bridge. Crea bridge SWITCH con VLAN Filtering activo. Asigna PVID 1001 a ether5, ether6, wlan1; PVID 1002 a ether7, wlan2; PVID 1003 a ether8, wlan3; y ether1 en PVID 1. En Bridge > VLANs marca ether1 y SWITCH como Tagged, y puertos de acceso como Untagged.',
            expected: 'Puertos cableados y Wi-Fi virtuales entregan IP de su respectiva VLAN.',
          },
          {
            step: 'Método 2: Chip de Switch (sin VLAN Filtering en Bridge)',
            path: 'Bridge (VLAN Filtering OFF) | Switch > VLAN > In. VLAN Tran. | Eg. VLAN Tag. | VLAN',
            detail:
              'Crea bridge SWITCH sin activar VLAN Filtering y sin cambiar PVID. En Switch > VLAN > In. VLAN Tran. asigna New Customer VID (1001/1002/1003) a cada puerto de acceso. En Eg. VLAN Tag. declara Tagged Ports: ether1 para cada VID. En Switch > VLAN asocia los puertos de acceso + ether1 por cada VLAN ID.',
            expected: 'Conmutación por hardware wire-speed en los puertos Ethernet.',
          },
        ],
        cliV6: `# Método 1 (Bridge VLAN Filtering en CRS109)
/interface bridge add name=SWITCH vlan-filtering=yes
/interface bridge port add bridge=SWITCH interface=ether1 pvid=1
/interface bridge port add bridge=SWITCH interface=ether5 pvid=1001
/interface bridge port add bridge=SWITCH interface=ether7 pvid=1002
/interface bridge port add bridge=SWITCH interface=ether8 pvid=1003
/interface bridge vlan add bridge=SWITCH tagged=SWITCH,ether1 untagged=ether5,ether6,wlan1 vlan-ids=1001
/interface bridge vlan add bridge=SWITCH tagged=SWITCH,ether1 untagged=ether7,wlan2 vlan-ids=1002
/interface bridge vlan add bridge=SWITCH tagged=SWITCH,ether1 untagged=ether8,wlan3 vlan-ids=1003`,
        cliV7: `# Método 2 (Chip de Switch en CRS1xx/2xx — RouterOS v6 y v7)
/interface bridge add name=SWITCH vlan-filtering=no
/interface ethernet switch ingress-vlan-translation add ports=ether5,ether6 customer-vid=0 new-customer-vid=1001
/interface ethernet switch ingress-vlan-translation add ports=ether7 customer-vid=0 new-customer-vid=1002
/interface ethernet switch ingress-vlan-translation add ports=ether8 customer-vid=0 new-customer-vid=1003
/interface ethernet switch egress-vlan-tag add tagged-ports=ether1 vlan-id=1001
/interface ethernet switch egress-vlan-tag add tagged-ports=ether1 vlan-id=1002
/interface ethernet switch egress-vlan-tag add tagged-ports=ether1 vlan-id=1003
/interface ethernet switch vlan add ports=ether1,ether5,ether6 vlan-id=1001
/interface ethernet switch vlan add ports=ether1,ether7 vlan-id=1002
/interface ethernet switch vlan add ports=ether1,ether8 vlan-id=1003`,
        warnings:
          'No mezcles ambos métodos en el mismo bridge. En CRS109 (familia CRS1xx), Bridge VLAN Filtering procesa en CPU; Switch Chip acelera por hardware puertos Ethernet pero las interfaces Wi-Fi virtuales requieren puenteo/VLAN en software.',
        scenarioId: 'topo-m3-vlan',
        diagnostics: [
          {
            id: 'd-m3-2',
            symptom: 'En Switch Chip el host conectado a ether5 no recibe DHCP de VLAN 1001.',
            check: 'Revisar las 3 pestañas obligatorias: In. VLAN Tran. (puerto acceso), Eg. VLAN Tag. (troncal ether1) y Switch > VLAN (membresía).',
            resolution: 'Confirmar que ether1 y el puerto de acceso estén presentes en Switch > VLAN para ese VID y que VLAN Filtering en el bridge esté desactivado.',
          },
        ],
      },
    ],
  },
  {
    id: 4,
    slug: 'radioenlaces-ptp-ptmp',
    code: 'M4',
    title: 'Radioenlaces PtP y PtMP en 5 GHz (LDF 5 y OmniTik)',
    hardware: 'LDF 5 / LDF 5ac (RBLDF-5nD) y OmniTIK 5 ac',
    summary:
      'Conceptos RF en 5 GHz (SNR, Noise Floor, CCQ, Fresnel y polarización), enlaces PtP L2 con station-bridge y alternativas L2/L3, y despliegue PtMP sectorial con aislamiento y Queues.',
    accent: 'violet',
    hardwareWarning:
      'LDF 5 suele incluir licencia Level 3 (solo modo bridge PtP y modos station; no admite ap-bridge PtMP). OmniTik incluye Level 4 para ap-bridge multipunto. En RouterOS v7 con paquete wifi-qcom la compatibilidad de station-bridge varía respecto al paquete wireless clásico.',
    lessons: [
      {
        id: 'm4-ptp-ldf5',
        title: 'Parte A: Enlace PtP en LDF 5 — Capa 2 (station-bridge) vs. alternativas L2/L3',
        versions: ['v6', 'v7'],
        interactiveTool: 'rf-calc',
        summary:
          'Comparativa técnica completa entre (1) Capa 2 transparente bridge + station-bridge, (2) station-pseudobridge / clone y (3) Capa 3 con station + enrutamiento + NAT.',
        winboxSteps: [
          {
            step: 'Opción 1: Capa 2 transparente (bridge ↔ station-bridge)',
            path: 'Bridge > Ports (ether1 + wlan1) | Wireless > Security Profiles | Wireless > wlan1',
            detail:
              'Emisor en Mode: bridge (5GHz-A/N, 20/40MHz-Ce, Frequency: 5180 UNII-1 no-DFS, SSID: ENLACE_TRONCAL). Receptor en Mode: station-bridge conectando vía Scan > Connect al mismo SSID. Ambos en la misma subred (ej. 10.0.0.2/24 y .3/24).',
            expected: 'Barra inferior muestra connected to ess y tráfico L2 transparente (ARP/DHCP sin traducción MAC).',
          },
          {
            step: 'Opción 2A: Alternativa L2 sin station-bridge (pseudobridge)',
            path: 'Wireless > wlan1 > Mode: station-pseudobridge (o station-pseudobridge-clone)',
            detail:
              'Útil contra APs de terceros o drivers sin WDS/station-bridge. Realiza traducción de direcciones MAC en L2; con un único equipo detrás puede clonarse su MAC.',
            expected: 'Conectividad L2 funcional para pocos hosts, con limitaciones en DHCP múltiple o protocolos L2 estrictos.',
          },
          {
            step: 'Opción 2B: Arquitectura Capa 3 (Mode: station + Routing/NAT)',
            path: 'Wireless > wlan1 (fuera del bridge, Mode: station) | IP > Addresses | IP > Firewall > NAT | IP > Routes',
            detail:
              'No unas wlan1 y ether1 en el mismo bridge. Asigna subred de enlace a wlan1 (ej. 172.16.10.2/30) y otra LAN a ether1 (192.168.50.1/24), con rutas estáticas o NAT masquerade en wlan1.',
            expected: 'Aislamiento total de dominio de broadcast en el radioenlace y máxima compatibilidad de drivers.',
          },
        ],
        cliV6: `# Opción 1 (L2 transparente en Receptor LDF 5 — Errata corregida: authentication-types y ssid del EMISOR)
/system identity set name="RECEPTOR1"
/interface bridge add name=bridge1
/interface bridge port add bridge=bridge1 interface=ether1
/interface bridge port add bridge=bridge1 interface=wlan1
/ip address add address=10.0.0.3/24 interface=bridge1
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1
/interface wireless security-profiles add name=LLAVE1 mode=dynamic-keys authentication-types=wpa2-psk wpa2-pre-shared-key="12345678A"
/interface wireless set wlan1 mode=station-bridge band=5ghz-a/n channel-width=20/40mhz-Ce frequency=5180 ssid="ENLACE_TRONCAL" security-profile=LLAVE1 wireless-protocol=802.11 disabled=no`,
        cliV7: `# Opción 2B (Arquitectura Capa 3 en Modo station — máxima compatibilidad)
/ip address add address=172.16.10.2/30 interface=wlan1
/ip address add address=192.168.50.1/24 interface=ether1
/ip route add dst-address=0.0.0.0/0 gateway=172.16.10.1
/ip firewall nat add chain=srcnat out-interface=wlan1 action=masquerade`,
        warnings:
          'Errores corregidos del material original: (1) usar authentication-types (no authentication-ypes), (2) en el receptor el SSID debe coincidir con el AP emisor (no con el nombre del receptor), y (3) evita usar bloques públicos como 200.0.0.0/8 en laboratorio real; usa RFC 1918 (10.0.0.0/24).',
        scenarioId: 'topo-m4-ptmp',
        diagnostics: [
          {
            id: 'd-m4-1',
            symptom: 'El receptor escanea redes pero no pasa de searching for network.',
            check: 'Validar coincidencia exacta de SSID, Security Profile (WPA2-PSK), Frequency/Scan List y Wireless Protocol (802.11 vs nv2/nstreme).',
            resolution: 'Emparejar contraseña y protocolo en ambos radios y usar Scan > Connect para fijar frecuencia.',
          },
          {
            id: 'd-m4-2',
            symptom: 'CCQ por debajo del 70% con buena intensidad aparente o caída de throughput.',
            check: 'Revisar Wireless > Status (Tx/Rx Signal Strength, Noise Floor, SNR, Tx/Rx CCQ) y obstrucciones en la zona de Fresnel.',
            resolution: 'Despejar línea de vista (evitar metal/rejillas verticales por polarización vertical del LDF 5), elegir canal menos saturado con Freq. Usage y realinear con Align.',
          },
        ],
      },
      {
        id: 'm4-ptmp-omnitik',
        title: 'Parte B: Arquitectura PtMP con OmniTik, aislamiento y Queues',
        versions: ['v6', 'v7'],
        interactiveTool: 'rf-calc',
        summary:
          'Nodo central en ap-bridge (licencia Level 4+), estaciones CPE en station-bridge, aislamiento con Default Forward desactivado, Access List y control de ancho de banda con Queues.',
        winboxSteps: [
          {
            step: 'Nodo central OmniTik (.4) en ap-bridge y puenteo por ether2 hacia backhaul',
            path: 'Bridge > Ports (ether2 + wlan1) | Wireless > wlan1 (Mode: ap bridge, Frequency: 5745)',
            detail:
              'Une el puerto Ethernet conectado al RECEPTOR1 PtP (ether2, tal como indica el PDF del laboratorio) con wlan1 dentro de bridge1 (IP 10.0.0.4/24). Configura wlan1 en ap-bridge (5745 MHz UNII-3 no-DFS, SSID: OMNITIK_PTMP) y desmarca Default Forward para aislar clientes CPE entre sí.',
            expected: 'Múltiples LDF 5 / CPE registrados en Wireless > Registration sin verse en L2 entre clientes.',
          },
          {
            step: 'Listas de acceso y control de ancho de banda (Queues)',
            path: 'Wireless > Access List | Queues > Simple Queues > +',
            detail:
              'Usa Access List para autorizar MACs y umbrales mínimos de señal (-80..120 dBm). Crea Simple Queues por IP/subred de cliente para limitar Max Limit (upload/download) y proteger el airtime.',
            expected: 'Clientes inestables filtrados y ancho de banda repartido equitativamente.',
          },
        ],
        cliV6: `# OmniTik (.4) PtMP en UNII-3 no-DFS (5745 MHz) — backhaul en ether2 + wlan1
/interface bridge add name=bridge1
/interface bridge port add bridge=bridge1 interface=ether2
/interface bridge port add bridge=bridge1 interface=wlan1
/ip address add address=10.0.0.4/24 interface=bridge1
/interface wireless set wlan1 mode=ap-bridge band=5ghz-a/n/ac channel-width=20/40mhz-Ce frequency=5745 ssid="OMNITIK_PTMP" security-profile=LLAVE1 default-forwarding=no disabled=no
/interface wireless access-list add interface=wlan1 signal-range=-78..120 authentication=yes forwarding=no
/queue simple add name="CPE-Receptor2" target=10.0.0.5/32 max-limit=10M/20M`,
        cliV7: `# En RouterOS v7 — OmniTik (.4) con ether2 + wlan1 en bridge1 (5745 MHz no-DFS)
/interface bridge add name=bridge1
/interface bridge port add bridge=bridge1 interface=ether2
/interface bridge port add bridge=bridge1 interface=wlan1
/ip address add address=10.0.0.4/24 interface=bridge1
/interface wireless set wlan1 mode=ap-bridge band=5ghz-a/n/ac channel-width=20/40mhz-Ce frequency=5745 ssid="OMNITIK_PTMP" security-profile=LLAVE1 default-forwarding=no disabled=no
/queue simple add name="CPE-Receptor2" target=10.0.0.5/32 max-limit=10M/20M`,
        warnings:
          'Nunca conectes la red LAN del cliente directo al enlace sin control; un cliente con baja señal (-85 dBm) degrada el CCQ de todo el sectorial PtMP.',
        scenarioId: 'topo-m4-ptmp',
        diagnostics: [
          {
            id: 'd-m4-3',
            symptom: 'Los clientes conectados detrás de distintos CPE se descubren o saturan con broadcast.',
            check: 'Revisar opción Default Forward en wlan1 del AP OmniTik y regla forwarding=no en Access List.',
            resolution: 'Desactivar Default Forward en el AP para forzar aislamiento cliente-a-cliente.',
          },
        ],
      },
    ],
  },
  {
    id: 5,
    slug: 'hotspot-portal-tickets',
    code: 'M5',
    title: 'HotSpot, Portal Cautivo y Gestión de Tickets',
    hardware: 'Router MikroTik (ej. hAP lite TC) con HotSpot + Scripts/Scheduler',
    summary:
      'Despliegue de HotSpot Server y Server Profile, plantilla HTML personalizada, Shared Users: 1, fichas y códigos QR tipo WireNext, y expiración automatizada con Scripts y Scheduler.',
    accent: 'rose',
    hardwareWarning:
      'En entornos reales evita direccionamientos públicos como 200.200.0.1/24 (usado en el laboratorio original) y reemplázalo por red privada RFC 1918 (ej. 10.50.0.1/24 o 192.168.88.1/24).',
    lessons: [
      {
        id: 'm5-hotspot-portal',
        title: 'HotSpot Server, Server Profile, plantilla HTML y Shared Users: 1',
        versions: ['v6', 'v7'],
        interactiveTool: 'hotspot-qr',
        summary:
          'Configuración de bridge LAN abierto, HotSpot Setup, DNS Name, carpeta HTML personalizada en Files, login sin Cookie/MAC y perfiles con Shared Users: 1.',
        winboxSteps: [
          {
            step: 'Bridge LAN abierto y HotSpot Server',
            path: 'Wireless (Security: default / abierta) | IP > Hotspot > Hotspot Setup',
            detail:
              'La red Wi-Fi del HotSpot queda abierta para que el usuario se conecte y el router lo redirija al portal cautivo. Ejecuta Hotspot Setup sobre bridge1.',
            expected: 'Servidor hotspot1 y perfil hsprof1 activos.',
          },
          {
            step: 'Server Profile, DNS Name y plantilla HTML',
            path: 'Files (subir carpeta) | IP > Hotspot > Server Profiles > hsprof1',
            detail:
              'Sube la carpeta HTML personalizada (ej. hotspotCliza) en Files. En hsprof1 define DNS Name (ej. cafegabela.com), HTML Directory y desmarca Cookie y MAC en Login By para exigir siempre el ticket.',
            expected: 'Al conectar un móvil se abre el portal cautivo personalizado en cafegabela.com/login.',
          },
          {
            step: 'User Profiles con Shared Users: 1',
            path: 'IP > Hotspot > User Profiles > +',
            detail:
              'Crea planes (1Hora, 10Horasx3Dias, etc.) definiendo Rate Limit (rx/tx) y Shared Users: 1 para impedir que un mismo ticket se use en varios dispositivos a la vez.',
            expected: 'Un segundo dispositivo no puede iniciar sesión con un ticket ya activo.',
          },
        ],
        cliV6: `/ip hotspot profile add name=hsprof1 hotspot-address=10.50.0.1 dns-name="portal.lab.local" html-directory=hotspotCliza login-by=http-chap,http-pap
/ip hotspot add name=hotspot1 interface=bridge1 profile=hsprof1 disabled=no
/ip hotspot user profile add name="1Hora" shared-users=1 rate-limit="6000k/6000k" keepalive-timeout=00:02:00`,
        cliV7: `# Sintaxis equivalente en RouterOS v7
/ip hotspot profile add name=hsprof1 hotspot-address=10.50.0.1 dns-name="portal.lab.local" html-directory=hotspotCliza login-by=http-chap,http-pap
/ip hotspot add name=hotspot1 interface=bridge1 profile=hsprof1 disabled=no
/ip hotspot user profile add name="1Hora" shared-users=1 rate-limit="6000k/6000k"`,
        warnings:
          'Si dejas activo Cookie o MAC Cookie en Login By, los usuarios reconectarán automáticamente sin volver a ver el portal o podrán eludir controles de sesión.',
        scenarioId: 'topo-m5-hotspot',
        diagnostics: [
          {
            id: 'd-m5-1',
            symptom: 'El cliente se conecta al Wi-Fi pero no aparece el portal cautivo.',
            check: 'Verificar que el DNS del router responda consultas (Allow Remote Requests) y que el navegador pruebe HTTP o la URL DNS Name configurada.',
            resolution: 'Habilitar DNS en IP > DNS y confirmar que las peticiones salgan por la interfaz del HotSpot sin pasar por un bypass en IP Bindings.',
          },
        ],
      },
      {
        id: 'm5-tickets-qr-scheduler',
        title: 'Fichas QR tipo WireNext, tiempo continuo vs. pausado y Scheduler',
        versions: ['v6', 'v7'],
        interactiveTool: 'hotspot-qr',
        summary:
          'Generación de lotes de usuarios y QR auto-login, diferencia entre expiración por tiempo corrido y tiempo pausado (consumo real), y limpieza automática mediante Scripts y Scheduler.',
        winboxSteps: [
          {
            step: 'Generación de fichas y QR (estilo WireNext)',
            path: 'WireNext (API port 8728) / IP > Hotspot > Users',
            detail:
              'WireNext conecta por API (puerto 8728; marcar opción RouterOS anterior a v6.45.x solo si aplica) y crea usuarios con su clave, plan y código QR con enlace de auto-login.',
            expected: 'Usuarios visibles simultáneamente en WireNext y en WinBox > IP > Hotspot > Users.',
          },
          {
            step: 'Limpieza automática: Tiempo Continuo vs. Tiempo Pausado',
            path: 'System > Scripts | System > Scheduler | Log',
            detail:
              'En Tiempo Continuo se programa un evento Scheduler (ej. AUTOELIMINAR al primer login + duración, incluso cruzando medianoche/mes). En Tiempo Pausado un script monitor revisa uptime consumido y pausa el descuento al detectar logged out en Log.',
            expected: 'El usuario se elimina automáticamente en Users al agotarse su vigencia o tiempo efectivo.',
          },
        ],
        cliV6: `# Ejemplo de script de limpieza de usuarios HotSpot cuyo uptime alcanzó su limit-uptime
/system script add name="limpiar-hotspot-expirados" source={
  :foreach u in=[/ip hotspot user find] do={
    :local name [/ip hotspot user get $u name]
    :local lim [/ip hotspot user get $u limit-uptime]
    :local up [/ip hotspot user get $u uptime]
    :if ([:len $lim] > 0 && $up >= $lim) do={
      /ip hotspot active remove [find user=$name]
      /ip hotspot user remove $u
      :log info ("HotSpot: usuario expirado eliminado -> " . $name)
    }
  }
}
/system scheduler add name="cron-limpieza-hotspot" interval=1m on-event="/system script run limpiar-hotspot-expirados"`,
        cliV7: `# Compatible en RouterOS v7 (ajustar permisos del script si se ejecuta desde scheduler)
/system scheduler add name="cron-limpieza-hotspot" interval=1m on-event="/system script run limpiar-hotspot-expirados"`,
        warnings:
          'Para que los cálculos de expiración continua funcionen correctamente al cambiar de día o mes, configura System > Clock / SNTP Client en el router.',
        scenarioId: 'topo-m5-hotspot',
        diagnostics: [
          {
            id: 'd-m5-2',
            symptom: 'El Scheduler no elimina al usuario tras cumplirse el tiempo.',
            check: 'Revisar System > Clock (hora/zona horaria correcta), System > Log y políticas del script (read/write/policy).',
            resolution: 'Sincronizar reloj del router y comprobar que el nombre de usuario en el script coincida exactamente.',
          },
        ],
      },
    ],
  },
];

const SCENARIOS = {
  'topo-m1-hap': {
    id: 'topo-m1-hap',
    title: 'Escenario M1: Puesta en marcha hAP lite TC (2,4 GHz)',
    notes: 'ether1 recibe WAN por DHCP Client + masquerade; ether2–4 y wlan1 (2,4 GHz) forman bridge1 con DHCP Server.',
    nodes: [
      { id: 'isp', label: 'ISP / Modem', x: 70, y: 110, type: 'cloud', ip: 'DHCP WAN', detail: 'Entrega IP dinámica y DNS al puerto ether1.' },
      { id: 'r1', label: 'R1 hAP lite TC', x: 260, y: 110, type: 'router', ip: '192.168.100.1/28', detail: 'RB941-2nD-TC · bridge1 (ether2-4 + wlan1 2,4 GHz).' },
      { id: 'pc', label: 'PC Cableada', x: 470, y: 55, type: 'host', ip: '192.168.100.2/28', detail: 'Conectada a ether2..4 dentro de bridge1.' },
      { id: 'wifi', label: 'Móvil 2,4 GHz', x: 470, y: 165, type: 'host', ip: '192.168.100.3/28', detail: 'Conectado a wlan1 WPA2-PSK (solo 2,4 GHz).' },
    ],
    links: [
      { from: 'isp', to: 'r1', label: 'ether1 (WAN)' },
      { from: 'r1', to: 'pc', label: 'ether2 (LAN)' },
      { from: 'r1', to: 'wifi', label: 'wlan1 2.4GHz' },
    ],
  },
  'topo-m2-ring': {
    id: 'topo-m2-ring',
    title: 'Escenario M2: Anillo 4 Routers (160.160.0.0 — Estático / RIP / OSPF)',
    notes: 'Topología unificada del laboratorio de enrutamientos con bucle físico en anillo y salida a Internet en R4.',
    nodes: [
      { id: 'r1', label: 'R1', x: 80, y: 115, type: 'router', ip: '160.160.0.129/27', detail: 'LAN .128/27 · Loopback 30.30.0.5/32' },
      { id: 'r3', label: 'R3', x: 250, y: 40, type: 'router', ip: '160.160.0.97/27', detail: 'LAN .96/27 · Loopback 30.30.0.7/32' },
      { id: 'r2', label: 'R2', x: 250, y: 190, type: 'router', ip: '160.160.0.1/26', detail: 'LAN .0/26 · Loopback 30.30.0.6/32' },
      { id: 'r4', label: 'R4 (WAN)', x: 420, y: 115, type: 'router', ip: '160.160.0.65/27', detail: 'LAN .64/27 · Loopback 30.30.0.8/32 · ether1 Internet' },
      { id: 'inet', label: 'Internet', x: 560, y: 115, type: 'cloud', ip: '0.0.0.0/0', detail: 'Salida WAN por ether1 en R4.' },
    ],
    links: [
      { from: 'r1', to: 'r3', label: '.168/30 (.169-.170)' },
      { from: 'r3', to: 'r4', label: '.164/30 (.166-.165)' },
      { from: 'r1', to: 'r2', label: '.172/30 (.173-.174)' },
      { from: 'r2', to: 'r4', label: '.160/30 (.161-.162)' },
      { from: 'r4', to: 'inet', label: 'ether1 NAT' },
    ],
  },
  'topo-m3-vlan': {
    id: 'topo-m3-vlan',
    title: 'Escenario M3: Router Trunk + CRS109-8G-1S-2HnD-IN',
    notes: 'Enlace Trunk 802.1Q entre ether1 del router y ether1 del CRS109 con VLANs 1001, 1002 y 1003.',
    nodes: [
      { id: 'wan', label: 'Internet', x: 60, y: 110, type: 'cloud', ip: 'DHCP WAN', detail: 'Entrada por ether4 del router.' },
      { id: 'router', label: 'hAP lite (Router)', x: 210, y: 110, type: 'router', ip: '10.1-3.0.1/24', detail: 'VLAN1001/1002/1003 sobre ether1 + DHCP + Firewall Drop.' },
      { id: 'crs', label: 'CRS109 Switch', x: 410, y: 110, type: 'switch', ip: 'Trunk ether1', detail: 'Bridge VLAN Filtering (+WiFi) o Switch Chip (HW).' },
      { id: 'hosts', label: 'Puertos + VAPs', x: 565, y: 110, type: 'host', ip: 'VLAN 1001/2/3', detail: 'ether5-6/wlan1 (1001), ether7/wlan2 (1002), ether8/wlan3 (1003).' },
    ],
    links: [
      { from: 'wan', to: 'router', label: 'ether4 WAN' },
      { from: 'router', to: 'crs', label: 'Trunk 802.1Q' },
      { from: 'crs', to: 'hosts', label: 'Untagged Access' },
    ],
  },
  'topo-m4-ptmp': {
    id: 'topo-m4-ptmp',
    title: 'Escenario M4: Backhaul PtP (LDF 5) + Sectorial PtMP (OmniTik)',
    notes: 'Cadena unificada: Proveedor → Emisor1 (bridge) ⇄ Receptor1 (station-bridge) → OmniTik (ap-bridge) ⇄ Receptor2 (station-bridge).',
    nodes: [
      { id: 'prov', label: 'PROVEEDOR', x: 65, y: 110, type: 'router', ip: '10.0.0.1/24', detail: 'hAP lite borde con NAT hacia Internet.' },
      { id: 'em1', label: 'EMISOR1 LDF5', x: 185, y: 110, type: 'antenna', ip: '10.0.0.2/24', detail: 'Mode: bridge · 5500 MHz · 5 GHz.' },
      { id: 'rec1', label: 'RECEPTOR1 LDF5', x: 315, y: 110, type: 'antenna', ip: '10.0.0.3/24', detail: 'Mode: station-bridge (o station L3).' },
      { id: 'omni', label: 'OMNITIK 5ac', x: 440, y: 110, type: 'antenna', ip: '10.0.0.4/24', detail: 'Mode: ap-bridge · Default Forward OFF.' },
      { id: 'rec2', label: 'CPE LDF5', x: 565, y: 110, type: 'antenna', ip: '10.0.0.5/24', detail: 'Cliente PtMP con Simple Queue.' },
    ],
    links: [
      { from: 'prov', to: 'em1', label: 'UTP' },
      { from: 'em1', to: 'rec1', label: 'RF PtP 5GHz' },
      { from: 'rec1', to: 'omni', label: 'ether2' },
      { from: 'omni', to: 'rec2', label: 'RF PtMP' },
    ],
  },
  'topo-m5-hotspot': {
    id: 'topo-m5-hotspot',
    title: 'Escenario M5: HotSpot Portal Cautivo + Tickets QR',
    notes: 'Wi-Fi abierta en bridge1 redirigiendo al portal HTML personalizado + Scheduler de limpieza automática.',
    nodes: [
      { id: 'wan', label: 'ISP WAN', x: 75, y: 110, type: 'cloud', ip: 'DHCP Client', detail: 'ether1 con srcnat masquerade.' },
      { id: 'hs', label: 'Router HotSpot', x: 270, y: 110, type: 'router', ip: '10.50.0.1/24', detail: 'bridge1 + hsprof1 + Shared Users: 1 + Scheduler.' },
      { id: 'cli', label: 'Clientes Wi-Fi', x: 485, y: 110, type: 'host', ip: 'Ticket / QR', detail: 'Autenticación en portal.lab.local/login.' },
    ],
    links: [
      { from: 'wan', to: 'hs', label: 'ether1 NAT' },
      { from: 'hs', to: 'cli', label: 'wlan1 (Abierta + Portal)' },
    ],
  },
};

const RF_EXPERIMENTS = [
  { id: 'libre', name: 'Línea de vista libre (Sin obstáculos)', signal: -9, noise: -117, ccq: 99, speed: '144.4 Mbps', note: 'Condición ideal de laboratorio PtP con LDF 5.' },
  { id: 'pvc', name: 'PVC 3 mm de espesor', signal: -35, noise: -117, ccq: 83, speed: '130 Mbps', note: 'Material plástico liviano de baja densidad: atenuación leve.' },
  { id: 'madera', name: 'Madera 13 mm de espesor', signal: -10, noise: -117, ccq: 77, speed: '144.4 Mbps (Tx)', note: 'Dieléctrico: atenúa por densidad y posible humedad.' },
  { id: 'vidrio', name: 'Vidrio 4 mm de espesor', signal: -6, noise: -117, ccq: 75, speed: '78 Mbps', note: 'Refracción y absorción moderada según composición.' },
  { id: 'rejilla-h', name: 'Rejilla metálica horizontal (3 mm / 5 mm)', signal: -8, noise: -117, ccq: 71, speed: '115.5 Mbps', note: 'Menor impacto que vertical al ser LDF 5 de polarización vertical.' },
  { id: 'rejilla-v', name: 'Rejilla metálica vertical (3 mm / 5 mm)', signal: -9, noise: -117, ccq: 70, speed: '104 Mbps', note: 'Interfiere directamente con el campo eléctrico vertical.' },
  { id: 'metal', name: 'Placa metálica 2 mm', signal: -10, noise: -117, ccq: 68, speed: '115.5 Mbps', note: 'Alta conductividad: refleja y bloquea ondas causando multitrayecto.' },
  { id: 'coliseo-out', name: 'Campo real: Entrada Coliseo (árboles)', signal: -70, noise: -119, ccq: 85, speed: '35.17 / 25.10 Mbps', note: 'Distancia mayor con vegetación parcial en zona de Fresnel.' },
  { id: 'coliseo-in', name: 'Campo real: Interior Coliseo (obstruido)', signal: -86, noise: -119, ccq: 26, speed: '0.86 / 2.15 Mbps', note: 'Obstrucción severa: enlace inestable por pérdida de línea de vista.' },
];

// ---------------------------------------------------------------------------
// Subcomponentes de utilidades interactivas por módulo
// ---------------------------------------------------------------------------
function VlsmAndRouteTool() {
  const [cidr, setCidr] = useState('192.168.100.0/24');
  const [hosts, setHosts] = useState('14, 14, 6, 2, 2, 2');
  const [testIp, setTestIp] = useState('10.1.1.1');

  const vlsmResult = useMemo(() => calculateVlsm(cidr, hosts), [cidr, hosts]);

  const routeDecision = useMemo(() => {
    const ip = ipToInt(testIp);
    if (ip === null) return { matched: null, reason: 'Ingresa una IPv4 válida (ej. 10.1.1.1 o 10.1.1.254).' };
    // Tabla del ejercicio teórico en Enrutamientos.pdf pág. 32
    const candidates = [
      { dst: '10.1.1.0/24', base: '10.1.1.0', prefix: 24, gw: '1.1.1.2', ad: 1 },
      { dst: '10.1.1.0/26', base: '10.1.1.0', prefix: 26, gw: '2.2.2.2', ad: 1 },
      { dst: '10.1.1.0/29', base: '10.1.1.0', prefix: 29, gw: '3.3.3.2', ad: 1 },
      { dst: '0.0.0.0/0', base: '0.0.0.0', prefix: 0, gw: '6.6.6.1 (Default)', ad: 1 },
    ];
    const matches = candidates.filter((c) => {
      if (c.prefix === 0) return true;
      const mask = (~((1 << (32 - c.prefix)) - 1)) >>> 0;
      return (ip & mask) === (ipToInt(c.base) & mask);
    });
    matches.sort((a, b) => b.prefix - a.prefix || a.ad - b.ad);
    const winner = matches[0];
    return {
      matched: winner,
      reason:
        winner.prefix > 0
          ? `Gana ${winner.dst} → ${winner.gw} por Longest Prefix Match (/${winner.prefix} es la máscara más específica).`
          : `Ninguna subred específica contiene a ${testIp}; el router usa la ruta por defecto 0.0.0.0/0 → ${winner.gw}.`,
    };
  }, [testIp]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h4 className="text-sm font-semibold text-sky-300">Calculadora VLSM Interactiva (Módulo 1)</h4>
          <button
            type="button"
            onClick={() => {
              setCidr('160.160.0.0/24');
              setHosts('60, 30, 30, 30, 2, 2, 2, 2');
            }}
            className="text-xs px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600"
          >
            Cargar ejemplo M2 (160.160.0.0/24)
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
          <label className="block text-xs text-slate-300">
            Red base (CIDR)
            <input
              value={cidr}
              onChange={(e) => setCidr(e.target.value)}
              className="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 font-mono text-sm text-white"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Hosts requeridos (separados por coma)
            <input
              value={hosts}
              onChange={(e) => setHosts(e.target.value)}
              className="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 font-mono text-sm text-white"
            />
          </label>
        </div>

        {vlsmResult.error && (
          <p className="text-xs text-amber-300 bg-amber-950/50 border border-amber-800/60 rounded-lg px-3 py-2 mb-2">
            {vlsmResult.error}
          </p>
        )}

        {vlsmResult.rows && vlsmResult.rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-700 text-slate-400">
                  <th className="py-1.5 pr-2">Subred</th>
                  <th className="py-1.5 pr-2">Req / Útiles</th>
                  <th className="py-1.5 pr-2">IP de Red</th>
                  <th className="py-1.5 pr-2">Máscara</th>
                  <th className="py-1.5 pr-2">Rango útil</th>
                  <th className="py-1.5">Broadcast</th>
                </tr>
              </thead>
              <tbody className="font-mono divide-y divide-slate-800 text-slate-200">
                {vlsmResult.rows.map((r) => (
                  <tr key={r.label}>
                    <td className="py-1.5 pr-2 font-sans text-sky-300">{r.label}</td>
                    <td className="py-1.5 pr-2">{r.requested} / {r.usable}</td>
                    <td className="py-1.5 pr-2">{r.network}</td>
                    <td className="py-1.5 pr-2">{r.mask}</td>
                    <td className="py-1.5 pr-2">{r.firstHost} – {r.lastHost}</td>
                    <td className="py-1.5">{r.broadcast}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h4 className="text-sm font-semibold text-sky-300">Simulador de Selección de Ruta (Longest Prefix Match)</h4>
          <div className="flex gap-1.5">
            {['10.1.1.1', '10.1.1.40', '10.1.1.254'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setTestIp(preset)}
                className="text-xs px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 font-mono text-slate-200"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
          <input
            value={testIp}
            onChange={(e) => setTestIp(e.target.value)}
            placeholder="IP destino"
            className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 font-mono text-sm text-white w-44"
          />
          <p className="text-xs text-slate-200 leading-relaxed">{routeDecision.reason}</p>
        </div>
      </div>
    </div>
  );
}

function RingRoutingSimulator() {
  const [protocol, setProtocol] = useState('ospf');
  const [cutR1R2, setCutR1R2] = useState(false);
  const [r1R2Cost, setR1R2Cost] = useState(10);

  const pathInfo = useMemo(() => {
    if (cutR1R2) {
      return {
        route: 'R1 → R3 (.170) → R4 (.165) → Internet',
        flag: protocol === 'ospf' ? 'DAo (AD 110)' : protocol === 'rip' ? 'DAr (AD 120)' : 'AS Flotante (AD 2)',
        detail:
          'Al caer el enlace inferior R1–R2, el tráfico converge por la rama superior R1 → R3 → R4.',
        activeEdges: ['r1-r3', 'r3-r4', 'r4-inet'],
      };
    }
    if (protocol === 'ospf' && r1R2Cost > 10) {
      return {
        route: 'R1 → R3 (.170) → R4 (.165) → Internet',
        flag: `DAo (AD 110 · Costo R1-R3-R4 = 20 < Costo R1-R2-R4 = ${r1R2Cost + 10})`,
        detail:
          'OSPF selecciona el camino de menor costo acumulado. Al subir el Cost de R1–R2 en ether3 a 15, R1 prefiere ir por .170.',
        activeEdges: ['r1-r3', 'r3-r4', 'r4-inet'],
      };
    }
    if (protocol === 'rip') {
      return {
        route: 'R1 → R3 (.170) → R4 (.165) → Internet (o empate 2 saltos)',
        flag: 'DAr (AD 120 · Métrica 2 saltos)',
        detail:
          'RIP evalúa únicamente el conteo de saltos (máximo 15); no considera el ancho de banda ni el Cost.',
        activeEdges: ['r1-r3', 'r3-r4', 'r4-inet'],
      };
    }
    return {
      route: 'R1 → R2 (.174) → R4 (.162) → Internet',
      flag: protocol === 'ospf' ? `DAo (AD 110 · Costo total ${r1R2Cost + 10})` : 'AS Principal (AD 1)',
      detail: 'Camino activo principal sin bucles hacia R4.',
      activeEdges: ['r1-r2', 'r2-r4', 'r4-inet'],
    };
  }, [protocol, cutR1R2, r1R2Cost]);

  return (
    <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-amber-300">Simulador de Convergencia en Anillo (Módulo 2)</h4>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'static', label: 'Estático + Flotante' },
            { id: 'rip', label: 'RIP v2 (Saltos)' },
            { id: 'ospf', label: 'OSPF (Cost)' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setProtocol(p.id)}
              className={`text-xs px-2.5 py-1 rounded-md border ${
                protocol === p.id
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                  : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs">
        <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={cutR1R2}
            onChange={(e) => setCutR1R2(e.target.checked)}
            className="accent-rose-500"
          />
          Simular corte de cable R1 ↔ R2 (.172/30)
        </label>
        {protocol === 'ospf' && (
          <label className="flex items-center gap-2 text-slate-200">
            Cost en ether3 (R1–R2): <strong className="font-mono text-amber-300">{r1R2Cost}</strong>
            <input
              type="range"
              min="5"
              max="25"
              step="5"
              value={r1R2Cost}
              onChange={(e) => setR1R2Cost(Number(e.target.value))}
              className="accent-amber-400"
            />
          </label>
        )}
      </div>

      <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono">{pathInfo.flag}</span>
          <span className="font-mono text-white">{pathInfo.route}</span>
        </div>
        <p className="text-slate-300">{pathInfo.detail}</p>
      </div>
    </div>
  );
}

function CrsVlanMatrixTool() {
  const [method, setMethod] = useState('bridge');
  const [firewallIsolated, setFirewallIsolated] = useState(true);
  const [srcVlan, setSrcVlan] = useState('VLAN1001');
  const [dstVlan, setDstVlan] = useState('VLAN1002');

  const pingAllowed = srcVlan === dstVlan || !firewallIsolated;

  return (
    <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-emerald-300">
          Comparador CRS109-8G-1S-2HnD-IN & Matriz de Aislamiento (Módulo 3)
        </h4>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setMethod('bridge')}
            className={`text-xs px-2.5 py-1 rounded-md border ${
              method === 'bridge'
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                : 'bg-slate-800 border-slate-700 text-slate-300'
            }`}
          >
            1. Bridge VLAN Filtering (+Wi-Fi)
          </button>
          <button
            type="button"
            onClick={() => setMethod('switch')}
            className={`text-xs px-2.5 py-1 rounded-md border ${
              method === 'switch'
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                : 'bg-slate-800 border-slate-700 text-slate-300'
            }`}
          >
            2. Chip de Switch (HW)
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-700 text-slate-400">
              <th className="py-1.5 pr-2">Puerto / Interfaz</th>
              <th className="py-1.5 pr-2">VLAN</th>
              <th className="py-1.5 pr-2">Rol</th>
              <th className="py-1.5">{method === 'bridge' ? 'Bridge > Ports / VLANs' : 'Switch > VLAN'}</th>
            </tr>
          </thead>
          <tbody className="font-mono divide-y divide-slate-800 text-slate-200">
            <tr>
              <td className="py-1.5 pr-2">ether1</td>
              <td className="py-1.5 pr-2">1001,1002,1003</td>
              <td className="py-1.5 pr-2 text-amber-300">Trunk</td>
              <td className="py-1.5 font-sans">
                {method === 'bridge' ? 'PVID 1 · Tagged en VLAN 1001-1003' : 'Eg. VLAN Tag. (1001-1003) + Switch VLAN'}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 pr-2">ether5, ether6</td>
              <td className="py-1.5 pr-2">1001 (10.1.0.0/24)</td>
              <td className="py-1.5 pr-2 text-emerald-300">Access</td>
              <td className="py-1.5 font-sans">
                {method === 'bridge' ? 'PVID 1001 · Untagged' : 'In. VLAN Tran. New Customer VID = 1001'}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 pr-2">ether7</td>
              <td className="py-1.5 pr-2">1002 (10.2.0.0/24)</td>
              <td className="py-1.5 pr-2 text-emerald-300">Access</td>
              <td className="py-1.5 font-sans">
                {method === 'bridge' ? 'PVID 1002 · Untagged' : 'In. VLAN Tran. New Customer VID = 1002'}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 pr-2">ether8</td>
              <td className="py-1.5 pr-2">1003 (10.3.0.0/24)</td>
              <td className="py-1.5 pr-2 text-emerald-300">Access</td>
              <td className="py-1.5 font-sans">
                {method === 'bridge' ? 'PVID 1003 · Untagged' : 'In. VLAN Tran. New Customer VID = 1003'}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 pr-2">wlan1 / wlan2 / wlan3</td>
              <td className="py-1.5 pr-2">1001 / 1002 / 1003</td>
              <td className="py-1.5 pr-2 text-sky-300">VAP ap-bridge</td>
              <td className="py-1.5 font-sans">
                {method === 'bridge'
                  ? 'PVID 1001/1002/1003 en Bridge'
                  : 'No aplica en Switch Chip HW puro (requiere Bridge/CPU)'}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-400">Probar tráfico:</span>
          <select
            value={srcVlan}
            onChange={(e) => setSrcVlan(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white font-mono"
          >
            <option>VLAN1001</option>
            <option>VLAN1002</option>
            <option>VLAN1003</option>
          </select>
          <span className="text-slate-400">→</span>
          <select
            value={dstVlan}
            onChange={(e) => setDstVlan(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white font-mono"
          >
            <option>VLAN1001</option>
            <option>VLAN1002</option>
            <option>VLAN1003</option>
          </select>
          <label className="flex items-center gap-1.5 ml-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={firewallIsolated}
              onChange={(e) => setFirewallIsolated(e.target.checked)}
              className="accent-emerald-400"
            />
            Regla Firewall drop (Interface List: VLANS)
          </label>
        </div>
        <span
          className={`px-2.5 py-1 rounded font-semibold ${
            pingAllowed ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/20 text-emerald-300'
          }`}
        >
          {srcVlan === dstVlan
            ? 'PERMITIDO (misma VLAN)'
            : pingAllowed
            ? 'PERMITIDO (RouterOS enruta entre VLANs sin Firewall)'
            : 'AISLADO (Drop en forward)'}
        </span>
      </div>
    </div>
  );
}

function RfAndCcqTool() {
  const [selectedExp, setSelectedExp] = useState(RF_EXPERIMENTS[0].id);
  const [distanceKm, setDistanceKm] = useState(1.2);
  const [freqGhz, setFreqGhz] = useState(5.5);

  const exp = RF_EXPERIMENTS.find((e) => e.id === selectedExp) || RF_EXPERIMENTS[0];
  const snr = exp.signal - exp.noise;
  // Radio de primera zona de Fresnel (metros) = 17.32 * sqrt(d_km / (4 * f_GHz))
  const fresnelRadius = (17.32 * Math.sqrt(distanceKm / (4 * freqGhz))).toFixed(2);
  const clear60 = (Number(fresnelRadius) * 0.6).toFixed(2);

  return (
    <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-violet-300">
          Laboratorio RF 5 GHz: Materiales, CCQ, SNR y Zona de Fresnel (Módulo 4)
        </h4>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label className="block text-xs text-slate-300">
            Escenario / Obstáculo medido en laboratorio (LDF 5)
            <select
              value={selectedExp}
              onChange={(e) => setSelectedExp(e.target.value)}
              className="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-sm text-white"
            >
              {RF_EXPERIMENTS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} — CCQ {item.ccq}%
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-2">
              <div className="text-xs text-slate-400">CCQ</div>
              <div className={`text-base font-bold font-mono ${exp.ccq >= 80 ? 'text-emerald-400' : exp.ccq >= 70 ? 'text-amber-300' : 'text-rose-400'}`}>
                {exp.ccq}%
              </div>
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-2">
              <div className="text-xs text-slate-400">SNR</div>
              <div className="text-base font-bold font-mono text-sky-300">{snr} dB</div>
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-2">
              <div className="text-xs text-slate-400">Throughput / Rate</div>
              <div className="text-xs font-bold font-mono text-slate-100 mt-1">{exp.speed}</div>
            </div>
          </div>
          <p className="text-xs text-slate-300">{exp.note}</p>
        </div>

        <div className="space-y-2 rounded-lg bg-slate-950 border border-slate-800 p-3">
          <div className="text-xs font-semibold text-violet-300">Calculadora de Zona de Fresnel (5 GHz)</div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <label className="text-slate-300">
              Distancia (km): <span className="font-mono text-white">{distanceKm} km</span>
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
            <label className="text-slate-300">
              Frecuencia (GHz): <span className="font-mono text-white">{freqGhz} GHz</span>
              <input
                type="range"
                min="5.15"
                max="5.85"
                step="0.05"
                value={freqGhz}
                onChange={(e) => setFreqGhz(Number(e.target.value))}
                className="w-full accent-violet-400"
              />
            </label>
          </div>
          <div className="text-xs text-slate-200 pt-1">
            Radio máx. 1.ª Zona Fresnel: <strong className="font-mono text-violet-300">{fresnelRadius} m</strong> ·
            Despeje mínimo recomendado (60%): <strong className="font-mono text-emerald-300">{clear60} m</strong>
          </div>
        </div>
      </div>
    </div>
  );
}

function HotspotQrGeneratorTool() {
  const [dnsName, setDnsName] = useState('cafegabela.com');
  const [plan, setPlan] = useState('1Hora');
  const [rateLimit, setRateLimit] = useState('6000k/6000k');
  const [mode, setMode] = useState('pausado');
  const [ticketUser, setTicketUser] = useState('915741');
  const [ticketPass, setTicketPass] = useState('927514');

  const regenerate = () => {
    const u = String(Math.floor(100000 + Math.random() * 900000));
    const p = String(Math.floor(100000 + Math.random() * 900000));
    setTicketUser(u);
    setTicketPass(p);
  };

  const qrPayload = `http://${dnsName}/login?username=${ticketUser}&password=${ticketPass}`;
  const qrGrid = useMemo(() => buildQrMatrix(qrPayload), [qrPayload]);

  return (
    <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-rose-300">
          Generador de Tickets QR (estilo WireNext) & Portal Cautivo (Módulo 5)
        </h4>
        <button
          type="button"
          onClick={regenerate}
          className="text-xs px-3 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/60 text-rose-200"
        >
          Generar nuevo ticket
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
        <label className="text-slate-300">
          DNS Name
          <input
            value={dnsName}
            onChange={(e) => setDnsName(e.target.value)}
            className="mt-1 w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-white"
          />
        </label>
        <label className="text-slate-300">
          User Profile
          <select
            value={plan}
            onChange={(e) => setPlan(e.target.value)}
            className="mt-1 w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-white"
          >
            <option value="2Minutos">2Minutos</option>
            <option value="1Hora">1Hora</option>
            <option value="30minx4horas">30minx4horas</option>
            <option value="10Horasx3Dias">10Horasx3Dias</option>
          </select>
        </label>
        <label className="text-slate-300">
          Rate Limit (rx/tx)
          <input
            value={rateLimit}
            onChange={(e) => setRateLimit(e.target.value)}
            className="mt-1 w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-white"
          />
        </label>
        <label className="text-slate-300">
          Expiración Scheduler
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value)}
            className="mt-1 w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-white"
          >
            <option value="pausado">Tiempo Pausado (consumo real)</option>
            <option value="continuo">Tiempo Continuo (corrido)</option>
          </select>
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
        {/* Tarjeta Ticket estilo WireNext */}
        <div className="rounded-lg bg-white text-slate-900 p-4 border-2 border-dashed border-sky-600 flex items-center justify-between gap-4 shadow">
          <div className="space-y-1">
            <div className="text-xs font-extrabold tracking-wider text-sky-700 uppercase">ZONA WIFI · TICKET QR</div>
            <div className="text-xs text-slate-600">Plan: <strong className="text-slate-900">{plan}</strong> · Shared Users: 1</div>
            <div className="font-mono text-sm">user: <strong>{ticketUser}</strong></div>
            <div className="font-mono text-sm">pass: <strong>{ticketPass}</strong></div>
            <div className="text-xs text-slate-500 font-mono">http://{dnsName}/login</div>
          </div>
          <svg width="96" height="96" viewBox="0 0 21 21" className="shrink-0 bg-white p-1 border border-slate-200 rounded">
            {qrGrid.map((row, r) =>
              row.map((cell, c) =>
                cell ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#0f172a" /> : null
              )
            )}
          </svg>
        </div>

        {/* Vista previa Portal Cautivo HTML */}
        <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 text-center space-y-2">
          <div className="text-xs text-slate-400 font-mono">Vista previa Portal Cautivo · {dnsName}</div>
          <div className="mx-auto max-w-xs rounded-lg bg-slate-900 border border-slate-700 p-3 space-y-2">
            <div className="text-xs font-bold text-amber-300">ZONA WIFI · PORTAL CAUTIVO</div>
            <div className="rounded bg-slate-950 border border-slate-700 px-2 py-1 text-xs font-mono text-slate-300">
              {ticketUser}
            </div>
            <div className="rounded bg-slate-950 border border-slate-700 px-2 py-1 text-xs font-mono text-slate-300">
              ••••••
            </div>
            <div className="rounded bg-sky-600 py-1 text-xs font-semibold text-white">Conectar ({rateLimit})</div>
            <div className="text-xs text-slate-400">
              Modo: {mode === 'pausado' ? 'Descuenta solo conectado' : 'Vigencia continua desde 1.er login'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Diagrama SVG Interactivo
// ---------------------------------------------------------------------------
function InteractiveTopology({ scenario }) {
  const [selectedNodeId, setSelectedNodeId] = useState(scenario?.nodes?.[0]?.id || null);
  const selectedNode = scenario?.nodes?.find((n) => n.id === selectedNodeId) || scenario?.nodes?.[0];

  if (!scenario) return null;

  return (
    <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-white">{scenario.title}</h4>
          <p className="text-xs text-slate-400">{scenario.notes}</p>
        </div>
        <span className="text-xs text-sky-300 bg-sky-950/60 border border-sky-800/60 px-2.5 py-0.5 rounded-full">
          Haz clic en un equipo para inspeccionar
        </span>
      </div>

      <div className="overflow-x-auto rounded-lg bg-slate-950 border border-slate-800 p-2">
        <svg viewBox="0 0 640 230" className="w-full min-w-[540px] h-52">
          {scenario.links.map((lk, i) => {
            const a = scenario.nodes.find((n) => n.id === lk.from);
            const b = scenario.nodes.find((n) => n.id === lk.to);
            if (!a || !b) return null;
            const mx = (a.x + b.x) / 2;
            const my = (a.y + b.y) / 2;
            return (
              <g key={i}>
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#38bdf8" strokeWidth="2.2" strokeDasharray={lk.label.includes('RF') ? '5,4' : undefined} />
                <rect x={mx - 48} y={my - 10} width="96" height="18" rx="4" fill="#0f172a" stroke="#1e293b" />
                <text x={mx} y={my + 3} textAnchor="middle" fill="#cbd5e1" fontSize="11" fontFamily="monospace">
                  {lk.label}
                </text>
              </g>
            );
          })}
          {scenario.nodes.map((node) => {
            const isSel = selectedNode?.id === node.id;
            const fill =
              node.type === 'cloud'
                ? '#0c4a6e'
                : node.type === 'switch'
                ? '#065f46'
                : node.type === 'antenna'
                ? '#4c1d95'
                : node.type === 'host'
                ? '#1e293b'
                : '#0f172a';
            return (
              <g
                key={node.id}
                onClick={() => setSelectedNodeId(node.id)}
                className="cursor-pointer"
              >
                <rect
                  x={node.x - 52}
                  y={node.y - 26}
                  width="104"
                  height="52"
                  rx="10"
                  fill={fill}
                  stroke={isSel ? '#38bdf8' : '#475569'}
                  strokeWidth={isSel ? '2.8' : '1.5'}
                />
                <text x={node.x} y={node.y - 4} textAnchor="middle" fill="#f8fafc" fontSize="12" fontWeight="600">
                  {node.label}
                </text>
                <text x={node.x} y={node.y + 14} textAnchor="middle" fill="#7dd3fc" fontSize="11" fontFamily="monospace">
                  {node.ip}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {selectedNode && (
        <div className="rounded-lg bg-slate-950/90 border border-slate-800 px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong className="text-sky-300">{selectedNode.label}</strong>{' '}
            <span className="font-mono text-slate-400">({selectedNode.ip})</span>: {selectedNode.detail}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Vista "Fundamentos (Desde 0)" para quien nunca configuró una red
// ---------------------------------------------------------------------------
const T568B = [
  { pin: 1, name: 'Blanco/Naranja', color: '#f97316', striped: true, use: 'TX+' },
  { pin: 2, name: 'Naranja', color: '#f97316', use: 'TX-' },
  { pin: 3, name: 'Blanco/Verde', color: '#22c55e', striped: true, use: 'RX+' },
  { pin: 4, name: 'Azul', color: '#3b82f6', use: 'Gigabit' },
  { pin: 5, name: 'Blanco/Azul', color: '#3b82f6', striped: true, use: 'Gigabit' },
  { pin: 6, name: 'Verde', color: '#22c55e', use: 'RX-' },
  { pin: 7, name: 'Blanco/Marrón', color: '#a16207', striped: true, use: 'Gigabit' },
  { pin: 8, name: 'Marrón', color: '#a16207', use: 'Gigabit' },
];

function FundCard({ open, onToggle, num, title, subtitle, accent, children }) {
  return (
    <section className={`rounded-xl border bg-slate-900/70 transition ${open ? accent.border : 'border-slate-800'}`}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full flex items-center gap-3 p-4 text-left">
        <span className={`w-9 h-9 shrink-0 rounded-lg flex items-center justify-center font-bold text-sm ${accent.badge}`}>{num}</span>
        <span className="flex-1 min-w-0">
          <span className="block text-base font-bold text-white">{title}</span>
          <span className="block text-xs text-slate-400">{subtitle}</span>
        </span>
        <span className={`text-slate-400 text-lg transition-transform ${open ? 'rotate-180' : ''}`}>⌄</span>
      </button>
      {open && <div className="px-4 pb-5 space-y-4 text-sm text-slate-200 leading-relaxed">{children}</div>}
    </section>
  );
}

function Callout({ tone = 'sky', title, children }) {
  const tones = {
    sky: 'border-sky-800/60 bg-sky-950/40 text-sky-100',
    amber: 'border-amber-800/60 bg-amber-950/40 text-amber-100',
    emerald: 'border-emerald-800/60 bg-emerald-950/40 text-emerald-100',
    rose: 'border-rose-800/60 bg-rose-950/40 text-rose-100',
  };
  return (
    <div className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${tones[tone]}`}>
      {title && <div className="font-semibold mb-0.5">{title}</div>}
      {children}
    </div>
  );
}

function FundamentosView() {
  const [open, setOpen] = useState({ osi: true });
  const [nat, setNat] = useState(false);
  const [routers, setRouters] = useState(1);
  const [windows, setWindows] = useState(false);
  const toggle = (id) => setOpen((o) => ({ ...o, [id]: !o[id] }));
  const ttlStart = windows ? 128 : 64;
  const ttl = ttlStart - routers;

  const osiLayers = [
    { n: 7, name: 'Aplicación', ex: 'Navegador, WinBox, DNS', hl: false },
    { n: 6, name: 'Presentación', ex: 'Cifrado, formato (TLS)', hl: false },
    { n: 5, name: 'Sesión', ex: 'Mantener la conversación', hl: false },
    { n: 4, name: 'Transporte', ex: 'TCP / UDP, puertos (80, 443, 8291)', hl: false },
    { n: 3, name: 'Red', ex: 'Dirección IP, rutas → ROUTER', hl: 'l3' },
    { n: 2, name: 'Enlace de datos', ex: 'Dirección MAC → BRIDGE / SWITCH', hl: 'l2' },
    { n: 1, name: 'Física', ex: 'Cable RJ45, señal Wi-Fi', hl: false },
  ];

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-2">
        <span className="inline-block text-xs font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
          Para empezar desde cero
        </span>
        <h1 className="text-2xl font-bold text-white">Fundamentos (Desde 0)</h1>
        <p className="text-sm text-slate-300 max-w-3xl">
          Si nunca configuraste una red, empieza aquí. Son 4 ideas que vas a usar en todos los módulos. Abre cada tarjeta y léela con calma; los nombres de menús y comandos están en inglés, igual que en WinBox.
        </p>
      </section>

      {/* 1. OSI */}
      <FundCard
        num="1"
        open={!!open.osi}
        onToggle={() => toggle('osi')}
        title="Modelo OSI en MikroTik: Capa 2 vs. Capa 3"
        subtitle="Por qué WinBox conecta por MAC sin IP, y qué diferencia hay entre un Bridge y un Router"
        accent={{ border: 'border-sky-500/50', badge: 'bg-sky-500/20 text-sky-300' }}
      >
        <p>
          Una red funciona por capas: cada capa resuelve un problema y le pasa el trabajo a la siguiente. Para configurar MikroTik solo necesitas dominar dos: la <b className="text-violet-300">Capa 2</b> (direcciones MAC) y la <b className="text-sky-300">Capa 3</b> (direcciones IP).
        </p>
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-1">
            {osiLayers.map((l) => (
              <div
                key={l.n}
                className={`flex items-center gap-3 rounded-lg px-3 py-1.5 text-xs border ${
                  l.hl === 'l3' ? 'bg-sky-500/15 border-sky-500/50' : l.hl === 'l2' ? 'bg-violet-500/15 border-violet-500/50' : 'bg-slate-950 border-slate-800 opacity-70'
                }`}
              >
                <span className="w-5 font-mono font-bold text-slate-300">{l.n}</span>
                <span className="w-28 font-semibold text-white">{l.name}</span>
                <span className="text-slate-300">{l.ex}</span>
              </div>
            ))}
          </div>
          <div className="space-y-3">
            <div className="rounded-lg border border-violet-500/40 bg-violet-950/30 p-3 space-y-1">
              <div className="text-sm font-bold text-violet-200">Capa 2 · Bridge (funciona como switch)</div>
              <p className="text-xs text-slate-300">
                Une varios puertos (ej. <code className="text-violet-200">ether2</code>, <code className="text-violet-200">ether3</code>, <code className="text-violet-200">wlan1</code>) en una sola red. Reenvía tramas mirando la <b>dirección MAC</b>, sin mirar IP. Todos los equipos conectados quedan en la misma red y se ven entre sí.
              </p>
            </div>
            <div className="rounded-lg border border-sky-500/40 bg-sky-950/30 p-3 space-y-1">
              <div className="text-sm font-bold text-sky-200">Capa 3 · Router (enrutamiento)</div>
              <p className="text-xs text-slate-300">
                Conecta <b>redes distintas</b> (ej. tu LAN <code className="text-sky-200">192.168.88.0/24</code> con la WAN del proveedor). Decide por dónde enviar cada paquete mirando la <b>dirección IP de destino</b> y su tabla <code className="text-sky-200">IP &gt; Routes</code>.
              </p>
            </div>
          </div>
        </div>
        <Callout tone="sky" title="¿Por qué WinBox me deja entrar por MAC si el router no tiene IP?">
          Después de <code>System &gt; Reset Configuration</code> con <code>No Default Configuration</code> el router no tiene ninguna IP. Aun así, en la pestaña <code>Neighbors</code> de WinBox aparece su dirección MAC: el router se anuncia en Capa 2 y WinBox se conecta directamente a esa MAC (MAC-WinBox). Como no usa IP, <b>solo funciona si tu PC está en el mismo cable o switch</b> que el router; no atraviesa otros routers. Cuando ya asignaste una IP, conéctate por IP.
        </Callout>
      </FundCard>

      {/* 2. IP / Máscara / Gateway / DNS / NAT */}
      <FundCard
        num="2"
        open={!!open.ip}
        onToggle={() => toggle('ip')}
        title="IP, Máscara, Gateway, DNS y NAT"
        subtitle="LAN vs. WAN, la puerta de salida y por qué sin masquerade hay IP pero no hay Internet"
        accent={{ border: 'border-amber-500/50', badge: 'bg-amber-500/20 text-amber-300' }}
      >
        <div className="overflow-x-auto">
          <div className="min-w-[640px] flex items-stretch gap-2 text-xs">
            <div className="flex-1 rounded-lg border border-emerald-600/50 bg-emerald-950/30 p-3">
              <div className="font-bold text-emerald-200">LAN (tu red interna)</div>
              <div className="text-slate-300 mt-1">PC: <code>192.168.88.10/24</code></div>
              <div className="text-slate-300">Gateway: <code>192.168.88.1</code></div>
              <div className="text-slate-400 mt-1">IPs privadas: no existen en Internet.</div>
            </div>
            <div className="self-center text-slate-500">→</div>
            <div className="flex-1 rounded-lg border border-sky-600/50 bg-sky-950/30 p-3">
              <div className="font-bold text-sky-200">Router MikroTik</div>
              <div className="text-slate-300 mt-1"><code>bridge1</code>: 192.168.88.1 (lado LAN)</div>
              <div className="text-slate-300"><code>ether1</code>: 100.64.0.2 (lado WAN)</div>
              <div className="text-slate-400 mt-1">Une las dos redes y hace NAT.</div>
            </div>
            <div className="self-center text-slate-500">→</div>
            <div className="flex-1 rounded-lg border border-slate-600 bg-slate-950 p-3">
              <div className="font-bold text-slate-200">WAN (proveedor / Internet)</div>
              <div className="text-slate-300 mt-1">IP que te entrega el ISP</div>
              <div className="text-slate-300">por <code>DHCP Client</code> en ether1</div>
            </div>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
          {[
            ['Dirección IP', 'El “número de casa” de cada equipo dentro de una red. Ej. 192.168.88.10.'],
            ['Máscara (/24)', 'Dice qué parte de la IP es la red y cuál el equipo. /24 = 255.255.255.0: los equipos 192.168.88.1 a .254 están en la misma red (254 direcciones útiles).'],
            ['Gateway', 'La puerta de salida. Si el destino no está en tu red, tu PC le entrega el paquete al gateway (el router) para que lo saque.'],
            ['DNS', 'La agenda de contactos: traduce nombres a IPs (google.com → 142.250.x.x). En MikroTik: IP > DNS con Allow Remote Requests para que el router responda a la LAN.'],
            ['LAN vs. WAN', 'LAN es tu red interna (privada). WAN es la red del proveedor que conecta con Internet.'],
            ['NAT (srcnat masquerade)', 'Cambia la IP privada del cliente por la IP pública del router al salir, y la devuelve al regresar la respuesta.'],
          ].map(([t, d]) => (
            <div key={t} className="rounded-lg bg-slate-950 border border-slate-800 p-3">
              <div className="font-semibold text-amber-200">{t}</div>
              <div className="text-slate-300 mt-0.5">{d}</div>
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-white">Prueba: ¿qué pasa con el NAT?</div>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input type="checkbox" checked={nat} onChange={(e) => setNat(e.target.checked)} className="accent-amber-400" />
              Regla <code>srcnat</code> con <code>action=masquerade</code> en ether1
            </label>
          </div>
          <ol className="text-xs space-y-1 list-decimal list-inside text-slate-300">
            <li>La PC <code>192.168.88.10</code> pide una página; el paquete llega al router por su gateway.</li>
            <li>
              El router lo saca por ether1 con origen{' '}
              {nat ? <b className="text-emerald-300">100.64.0.2 (IP del router, traducida por masquerade)</b> : <b className="text-rose-300">192.168.88.10 (IP privada, sin traducir)</b>}.
            </li>
            <li>
              {nat ? (
                <span className="text-emerald-300">El servidor responde a 100.64.0.2; el router recuerda la conexión y entrega la respuesta a la PC. ✔ Navega.</span>
              ) : (
                <span className="text-rose-300">El servidor no puede responder a una IP privada: Internet no sabe dónde está 192.168.88.10. ✖ La PC tiene IP (DHCP funciona) pero no navega.</span>
              )}
            </li>
          </ol>
          <code className="block text-xs text-emerald-300 bg-black/40 rounded px-2 py-1">/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade</code>
        </div>
      </FundCard>

      {/* 3. Cableado */}
      <FundCard
        num="3"
        open={!!open.rj45}
        onToggle={() => toggle('rj45')}
        title="Cableado RJ45 (T-568B) y puertos"
        subtitle="Cómo armar un cable directo y qué rol suele tener cada puerto"
        accent={{ border: 'border-emerald-500/50', badge: 'bg-emerald-500/20 text-emerald-300' }}
      >
        <p>
          Un <b>cable directo</b> lleva la misma norma en las dos puntas. La más usada es <b>T-568B</b>. Sostén el conector con la pestaña hacia abajo y los contactos hacia ti: el pin 1 queda a la izquierda.
        </p>
        <div className="overflow-x-auto rounded-lg bg-slate-950 border border-slate-800 p-3">
          <svg viewBox="0 0 640 250" className="w-full min-w-[520px]">
            <text x="70" y="18" textAnchor="middle" fill="#e2e8f0" fontSize="13" fontWeight="700">Punta A · T-568B</text>
            <text x="570" y="18" textAnchor="middle" fill="#e2e8f0" fontSize="13" fontWeight="700">Punta B · T-568B</text>
            <rect x="20" y="28" width="100" height="212" rx="8" fill="#1e293b" stroke="#64748b" />
            <rect x="520" y="28" width="100" height="212" rx="8" fill="#1e293b" stroke="#64748b" />
            {T568B.map((w, i) => {
              const y = 46 + i * 25;
              return (
                <g key={w.pin}>
                  <text x="36" y={y + 4} fill="#cbd5e1" fontSize="12" fontFamily="monospace">{w.pin}</text>
                  <text x="604" y={y + 4} textAnchor="end" fill="#cbd5e1" fontSize="12" fontFamily="monospace">{w.pin}</text>
                  <line x1="60" y1={y} x2="580" y2={y} stroke={w.striped ? '#f8fafc' : w.color} strokeWidth="8" strokeLinecap="round" />
                  {w.striped && <line x1="60" y1={y} x2="580" y2={y} stroke={w.color} strokeWidth="8" strokeDasharray="10 10" />}
                  <rect x="230" y={y - 9} width="180" height="18" rx="4" fill="#0f172a" opacity="0.9" />
                  <text x="320" y={y + 4} textAnchor="middle" fill="#f1f5f9" fontSize="12">
                    {w.name} · {w.use}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 text-xs">
          <Callout tone="emerald" title="¿Qué hilos se usan?">
            A 10/100 Mbps (como los puertos del hAP lite TC) solo trabajan los pines 1, 2, 3 y 6. A Gigabit se usan los 8. Arma siempre los 8 hilos.
          </Callout>
          <Callout tone="sky" title="¿Y el cable cruzado?">
            Los puertos MikroTik detectan solos el tipo de cable (Auto MDI-X), así que un cable directo T-568B sirve para PC–router y router–router.
          </Callout>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="text-slate-400 border-b border-slate-700">
                <th className="py-1.5 pr-3 text-left">Puerto</th>
                <th className="py-1.5 pr-3 text-left">Rol típico</th>
                <th className="py-1.5 text-left">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-200">
              <tr>
                <td className="py-1.5 pr-3 font-mono text-sky-300">ether1</td>
                <td className="py-1.5 pr-3">WAN (Internet)</td>
                <td className="py-1.5">En el hAP lite TC viene rotulado “Internet”. Aquí va el cable del módem o del proveedor, con <code>DHCP Client</code>.</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-mono text-emerald-300">ether2–ether4</td>
                <td className="py-1.5 pr-3">LAN</td>
                <td className="py-1.5">Se agregan a <code>bridge1</code> junto con <code>wlan1</code> para formar la red interna.</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-mono text-amber-300">ether1 (PoE In)</td>
                <td className="py-1.5 pr-3">Datos + alimentación</td>
                <td className="py-1.5">En antenas como LDF 5 y OmniTik, ether1 (su único puerto) recibe datos y energía desde un inyector PoE.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <Callout tone="amber" title="Ojo con la alimentación">
          El hAP lite TC <b>no tiene PoE In</b>: se alimenta por su puerto micro-USB de 5 V. Y recuerda que con <code>No Default Configuration</code> ningún puerto tiene rol: “ether1 = WAN” es una convención que tú configuras.
        </Callout>
      </FundCard>

      {/* 4. Ping y TTL */}
      <FundCard
        num="4"
        open={!!open.ping}
        onToggle={() => toggle('ping')}
        title="Cómo leer un Ping y el TTL"
        subtitle="Qué significan SIZE, TIME y TTL, y cómo leer IP > Routes"
        accent={{ border: 'border-rose-500/50', badge: 'bg-rose-500/20 text-rose-300' }}
      >
        <pre className="overflow-x-auto rounded-lg bg-black border border-slate-800 p-3 text-xs font-mono text-slate-200 leading-snug">
          {`[admin@R1] > ping 192.168.4.1 count=3
  SEQ HOST                                     SIZE TTL TIME  STATUS
    0 192.168.4.1                                56  ${ttl} 2ms
    1 192.168.4.1                                56  ${ttl} 1ms
    2 192.168.4.1                                56  ${ttl} 1ms
    sent=3 received=3 packet-loss=0% min-rtt=1ms avg-rtt=1ms max-rtt=2ms`}
        </pre>
        <div className="grid gap-2 sm:grid-cols-3 text-xs">
          <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
            <div className="font-semibold text-rose-200">SIZE (bytes)</div>
            <div className="text-slate-300 mt-0.5">Tamaño del paquete de prueba. RouterOS envía 56 bytes por defecto; Windows envía 32.</div>
          </div>
          <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
            <div className="font-semibold text-rose-200">TIME</div>
            <div className="text-slate-300 mt-0.5">Lo que tardó el viaje de ida y vuelta, en milisegundos. En un cable de laboratorio suele ser 0–2 ms; un radioenlace agrega algunos ms.</div>
          </div>
          <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
            <div className="font-semibold text-rose-200">TTL</div>
            <div className="text-slate-300 mt-0.5">Contador de saltos. Lo fija el equipo que responde y cada router por el que pasa le resta 1. Si llega a 0, el paquete se descarta (así se cortan los bucles).</div>
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <label className="flex items-center gap-2">
              Routers en el camino: <b className="font-mono text-rose-300">{routers}</b>
              <input type="range" min="0" max="3" value={routers} onChange={(e) => setRouters(Number(e.target.value))} className="accent-rose-400" />
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={windows} onChange={(e) => setWindows(e.target.checked)} className="accent-rose-400" />
              Responde una PC con Windows (empieza en 128)
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="px-2 py-1 rounded bg-sky-900/60 text-sky-200">{windows ? 'PC Windows' : 'Equipo RouterOS / Linux'} (TTL {ttlStart})</span>
            {Array.from({ length: routers }, (_, i) => (
              <span key={i} className="flex items-center gap-1.5">
                <span className="text-slate-500">→</span>
                <span className="px-2 py-1 rounded bg-slate-800 text-slate-200">Router {i + 1} (−1)</span>
              </span>
            ))}
            <span className="text-slate-500">→</span>
            <span className="px-2 py-1 rounded bg-rose-900/60 text-rose-200 font-mono">llega con TTL={ttl}</span>
          </div>
          <p className="text-xs text-slate-300">
            Con equipos MikroTik: <b>TTL=64</b> responde un equipo de tu misma red, <b>TTL=63</b> la respuesta pasó por 1 router, <b>TTL=62</b> por 2 routers. El TTL que ves es el de la <i>respuesta</i>, así que cuenta los routers del camino de vuelta.
          </p>
        </div>
        <div className="space-y-2">
          <div className="text-xs font-semibold text-white">Cómo leer IP &gt; Routes</div>
          <div className="overflow-x-auto rounded-lg border border-[#a0a0a0] bg-white">
            <table className="w-full text-xs border-collapse font-mono">
              <thead>
                <tr className="bg-[#e4e4e4] text-[#222]">
                  <th className="px-2 py-1 text-left font-normal">Flags</th>
                  <th className="px-2 py-1 text-left font-normal">Dst. Address</th>
                  <th className="px-2 py-1 text-left font-normal">Gateway</th>
                  <th className="px-2 py-1 text-left font-normal font-sans">Qué significa</th>
                </tr>
              </thead>
              <tbody>
                <tr className="text-[#111] border-t border-[#ececec]">
                  <td className="px-2 py-0.5">DAC</td>
                  <td className="px-2 py-0.5">192.168.88.0/24</td>
                  <td className="px-2 py-0.5">bridge1 reachable</td>
                  <td className="px-2 py-0.5 font-sans">Negro: activa. Red conectada directamente.</td>
                </tr>
                <tr className="text-[#111] border-t border-[#ececec]">
                  <td className="px-2 py-0.5">AS</td>
                  <td className="px-2 py-0.5">0.0.0.0/0</td>
                  <td className="px-2 py-0.5">100.64.0.1 reachable ether1</td>
                  <td className="px-2 py-0.5 font-sans">Negro: estática activa (ruta por defecto).</td>
                </tr>
                <tr className="text-[#1d4ed8] border-t border-[#ececec]">
                  <td className="px-2 py-0.5">S</td>
                  <td className="px-2 py-0.5">192.168.4.0/24</td>
                  <td className="px-2 py-0.5">10.0.12.2 unreachable</td>
                  <td className="px-2 py-0.5 font-sans">Azul: no se usa porque el gateway no es alcanzable (cable cortado, IP mal escrita).</td>
                </tr>
                <tr className="text-[#888] border-t border-[#ececec]">
                  <td className="px-2 py-0.5">S</td>
                  <td className="px-2 py-0.5">192.168.4.0/24</td>
                  <td className="px-2 py-0.5">10.0.13.3 reachable ether3</td>
                  <td className="px-2 py-0.5 font-sans">Gris: válida pero de respaldo (otra ruta tiene menor Distance).</td>
                </tr>
              </tbody>
            </table>
          </div>
          <Callout tone="rose" title="La regla de oro: mira la letra A">
            La <b>A</b> (active) indica que el router usa esa ruta. Sin A, la ruta existe pero no se usa. <b>D</b> = dinámica, <b>C</b> = conectada, <b>S</b> = estática, <b>o</b> = OSPF, <b>r</b> = RIP, <b>X</b> = deshabilitada a mano. Los colores son una ayuda visual; la letra A es la que manda.
          </Callout>
        </div>
      </FundCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Vista "Equipos del Lab": fichas técnicas de los 4 equipos
// ---------------------------------------------------------------------------
const LAB_DEVICES = [
  {
    id: 'hap',
    name: 'hAP lite TC',
    code: 'RB941-2nD-TC',
    img: IMG.hap,
    role: 'Router de laboratorio: borde WAN, anillos de enrutamiento, VLANs y HotSpot.',
    accent: 'sky',
    license: 'L4',
    modules: [1, 2, 3, 5],
    specs: [
      ['Puertos', '4 × Fast Ethernet 10/100 (ether1 rotulado “Internet”)'],
      ['Wi-Fi', 'Solo 2,4 GHz · 802.11b/g/n'],
      ['Antena', 'Integrada, 1,5 dBi'],
      ['Alimentación', 'microUSB 5 V (sin PoE In)'],
      ['Licencia', 'Level 4: puede funcionar como AP (ap-bridge)'],
    ],
    note: { tone: 'amber', text: 'No tiene radio de 5 GHz: no sirve para los ejercicios de radioenlace del Módulo 4.' },
  },
  {
    id: 'ldf5',
    name: 'LDF 5 / LDF 5ac',
    code: 'RBLDF-5nD / RBLDF-5acD',
    img: IMG.ldf5,
    role: 'Alimentador para plato parabólico: extremos de enlaces PtP y estaciones CPE.',
    accent: 'violet',
    license: 'L3',
    modules: [4],
    specs: [
      ['Puertos', '1 × Ethernet (ETH1) con PoE In pasivo · LDF 5: 10/100 · LDF 5ac: Gigabit'],
      ['Banda', '5 GHz · LDF 5: 802.11a/n · LDF 5ac: 802.11a/n/ac'],
      ['Antena', '9 dBi integrada; montado en un plato, la ganancia total depende del plato'],
      ['Cadenas', 'Doble cadena (sufijo D del código)'],
      ['Licencia', 'Level 3: station, station-bridge y bridge PtP (un solo cliente)'],
    ],
    note: { tone: 'rose', text: 'Level 3 no admite ap-bridge: no puede ser el nodo central de un PtMP. Revisa el rango PoE en la etiqueta del equipo antes de conectar el inyector.' },
  },
  {
    id: 'omnitik',
    name: 'OmniTik 5 ac',
    code: 'RBOmniTikG-5HacD',
    img: IMG.omnitik,
    role: 'Nodo central sectorial: AP omnidireccional para varios CPE en PtMP.',
    accent: 'emerald',
    license: 'L4',
    modules: [4],
    specs: [
      ['Puertos', '5 × Gigabit Ethernet (ether1 con PoE In)'],
      ['Banda', '5 GHz · 802.11a/n/ac'],
      ['Antena', 'Omnidireccional integrada, 7,5 dBi'],
      ['Licencia', 'Level 4: ap-bridge para PtMP'],
    ],
    note: { tone: 'emerald', text: 'Desmarca Default Forward en wlan1 para que los CPE no se vean entre sí.' },
  },
  {
    id: 'crs109',
    name: 'CRS109-8G-1S-2HnD-IN',
    code: 'Cloud Router Switch (familia CRS1xx)',
    img: IMG.crs109,
    role: 'Switch gestionable con Wi-Fi: puertos de acceso y troncal 802.1Q del Módulo 3.',
    accent: 'amber',
    license: 'L5',
    modules: [3],
    specs: [
      ['Puertos', '8 × Gigabit Ethernet + 1 × SFP'],
      ['Wi-Fi', '2,4 GHz · 802.11b/g/n (VAPs en ap-bridge por VLAN)'],
      ['VLAN método 1', 'Bridge VLAN Filtering: lo procesa la CPU (en CRS1xx no se acelera por hardware)'],
      ['VLAN método 2', 'Switch Chip (Ingress VLAN Translation, Egress VLAN Tag, Switch VLAN): por hardware'],
      ['Licencia', 'Level 5'],
    ],
    note: { tone: 'sky', text: 'El apunte original escribe “15” en lugar de “1S”: el modelo correcto es CRS109-8G-1S-2HnD-IN (1 puerto SFP). No mezcles los dos métodos VLAN en el mismo bridge.' },
  },
];

const ACCENTS = {
  sky: { border: 'hover:border-sky-500/60', text: 'text-sky-300', chip: 'bg-sky-500/15 text-sky-300 border-sky-500/40' },
  violet: { border: 'hover:border-violet-500/60', text: 'text-violet-300', chip: 'bg-violet-500/15 text-violet-300 border-violet-500/40' },
  emerald: { border: 'hover:border-emerald-500/60', text: 'text-emerald-300', chip: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' },
  amber: { border: 'hover:border-amber-500/60', text: 'text-amber-300', chip: 'bg-amber-500/15 text-amber-300 border-amber-500/40' },
};
const NOTE_TONES = {
  amber: 'border-amber-800/60 bg-amber-950/40 text-amber-100',
  rose: 'border-rose-800/60 bg-rose-950/40 text-rose-100',
  emerald: 'border-emerald-800/60 bg-emerald-950/40 text-emerald-100',
  sky: 'border-sky-800/60 bg-sky-950/40 text-sky-100',
};

function EquiposView({ onOpenModule }) {
  const [broken, setBroken] = useState({});
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-2">
        <h1 className="text-2xl font-bold text-white">Equipos del Lab</h1>
        <p className="text-sm text-slate-300 max-w-3xl">
          Las 4 fichas resumen lo que necesitas saber antes de conectar cada equipo: puertos, banda, alimentación y nivel de licencia. La licencia decide qué modos inalámbricos puedes usar.
        </p>
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <span className="px-2.5 py-1 rounded-md border border-rose-500/40 bg-rose-500/10 text-rose-200"><b>L3</b> · solo cliente: station, station-bridge, bridge PtP</span>
          <span className="px-2.5 py-1 rounded-md border border-sky-500/40 bg-sky-500/10 text-sky-200"><b>L4</b> · AP: ap-bridge para varios clientes</span>
          <span className="px-2.5 py-1 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-200"><b>L5</b> · AP y más capacidad (túneles, usuarios)</span>
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        {LAB_DEVICES.map((d) => {
          const a = ACCENTS[d.accent];
          return (
            <article key={d.id} className={`rounded-xl border border-slate-800 bg-slate-900/70 p-4 flex flex-col gap-3 transition ${a.border}`}>
              <div className="flex gap-4">
                <div className="w-24 h-24 shrink-0 rounded-lg bg-white flex items-center justify-center overflow-hidden">
                  {broken[d.id] ? (
                    <span className="px-2 text-center text-xs text-slate-500">Sin imagen<br />{d.img.split('/').pop()}</span>
                  ) : (
                    <img src={d.img} alt={d.name} className="max-w-full max-h-full object-contain p-1" onError={() => setBroken((b) => ({ ...b, [d.id]: true }))} />
                  )}
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-white">{d.name}</h2>
                    <span className={`text-xs font-mono px-1.5 py-0.5 rounded border ${a.chip}`}>{d.license}</span>
                  </div>
                  <div className={`text-xs font-mono ${a.text}`}>{d.code}</div>
                  <p className="text-xs text-slate-300">{d.role}</p>
                </div>
              </div>

              <dl className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-950 text-xs">
                {d.specs.map(([k, v]) => (
                  <div key={k} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 px-3 py-1.5">
                    <dt className="text-slate-400">{k}</dt>
                    <dd className="text-slate-100">{v}</dd>
                  </div>
                ))}
              </dl>

              <div className={`rounded-lg border px-3 py-2 text-xs ${NOTE_TONES[d.note.tone]}`}>{d.note.text}</div>

              <div className="mt-auto flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-slate-400">Se usa en:</span>
                {d.modules.map((m) => (
                  <button key={m} type="button" onClick={() => onOpenModule(m)} className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">
                    Módulo {m}
                  </button>
                ))}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Componente principal de la Vista Previa JSX
// ---------------------------------------------------------------------------
export default function MikroTikLabPreview() {
  const [route, setRoute] = useState({ view: 'home', moduleId: 1, lessonId: 'm1-puesta-marcha' });
  const [rosVersion, setRosVersion] = useState('v6');
  const [cmdTab, setCmdTab] = useState('winbox');
  const [searchQuery, setSearchQuery] = useState('');
  const [bookmarks, setBookmarks] = useState(['m1-puesta-marcha', 'm3-crs-dos-metodos']);
  const [progress, setProgress] = useState({
    'm1-puesta-marcha': 'completed',
    'm2-ospf-completo': 'in_progress',
  });
  const [checkedDiag, setCheckedDiag] = useState({});
  const [copiedMsg, setCopiedMsg] = useState('');
  const [ripScenario, setRipScenario] = useState('topo-m2-triangle');

  const allLessons = useMemo(
    () => MODULES.flatMap((m) => m.lessons.map((l) => ({ ...l, module: m }))),
    []
  );

  const activeModule = MODULES.find((m) => m.id === route.moduleId) || MODULES[0];
  const activeLesson = allLessons.find((l) => l.id === route.lessonId) || activeModule.lessons[0];

  const toggleBookmark = (lessonId) => {
    setBookmarks((prev) =>
      prev.includes(lessonId) ? prev.filter((id) => id !== lessonId) : [...prev, lessonId]
    );
  };

  const setLessonStatus = (lessonId, status) => {
    setProgress((prev) => ({ ...prev, [lessonId]: status }));
  };

  const toggleDiagnostic = (diagId) => {
    setCheckedDiag((prev) => ({ ...prev, [diagId]: !prev[diagId] }));
  };

  const copyScript = (text) => {
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedMsg('Script copiado al portapapeles');
    setTimeout(() => setCopiedMsg(''), 2000);
  };

  const completedCount = Object.values(progress).filter((s) => s === 'completed').length;

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allLessons;
    return allLessons.filter(
      (l) =>
        l.title.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.cliV6.toLowerCase().includes(q) ||
        l.cliV7.toLowerCase().includes(q) ||
        l.diagnostics.some((d) => d.symptom.toLowerCase().includes(q))
    );
  }, [allLessons, searchQuery]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans">
      {/* Barra superior */}
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-400/50 flex items-center justify-center text-sky-300 font-mono text-sm font-bold">
              MT
            </div>
            <div>
              <div className="text-sm font-bold text-white leading-tight">
                MikroTik RouterOS Lab Guide
              </div>
              <div className="text-xs text-slate-400">
                Acceso abierto sin registro · Vista previa JSX
              </div>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1.5 text-xs">
            {[
              { id: 'home', label: 'Inicio' },
              { id: 'fundamentos', label: 'Fundamentos (Desde 0)' },
              { id: 'equipos', label: 'Equipos del Lab' },
              { id: 'glossary', label: 'Glosario Técnico' },
              { id: 'search', label: 'Buscar' },
              { id: 'bookmarks', label: `Marcadores (${bookmarks.length})` },
              { id: 'admin', label: 'Admin (Vista previa)' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setRoute((r) => ({ ...r, view: item.id }))}
                className={`px-3 py-1.5 rounded-lg border transition ${
                  route.view === item.id
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        {/* FUNDAMENTOS (DESDE 0) */}
        {route.view === 'fundamentos' && <FundamentosView />}

        {/* EQUIPOS DEL LAB */}
        {route.view === 'equipos' && (
          <EquiposView
            onOpenModule={(id) => {
              const mod = MODULES.find((m) => m.id === id);
              if (mod) setRoute({ view: 'module', moduleId: id, lessonId: mod.lessons[0].id });
            }}
          />
        )}

        {/* GLOSARIO TÉCNICO */}
        {route.view === 'glossary' && (
          <LabGlossary
            onOpenModule={(id) => {
              const mod = MODULES.find((m) => m.id === id);
              if (mod) setRoute({ view: 'module', moduleId: id, lessonId: mod.lessons[0].id });
            }}
          />
        )}

        {/* HOME */}
        {route.view === 'home' && (
          <div className="space-y-6">
            <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 to-slate-950 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <span className="inline-block text-xs font-mono px-2.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30">
                  5 Módulos Progresivos · WinBox & RouterOS CLI (v6 / v7)
                </span>
                <h1 className="text-2xl font-bold text-white">
                  Entorno interactivo de estudio y referencia en campo
                </h1>
                <p className="text-sm text-slate-300">
                  Guías depuradas, diagramas interactivos, calculadoras VLSM y RF, simuladores de rutas y VLANs, generador de tickets QR y checklists reales de diagnóstico. Progreso guardado localmente sin correo ni registro.
                </p>
              </div>
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 min-w-[200px] text-center">
                <div className="text-xs text-slate-400">Avance local</div>
                <div className="text-2xl font-bold text-sky-300 font-mono">
                  {completedCount}/{allLessons.length}
                </div>
                <div className="text-xs text-slate-400">lecciones completadas</div>
              </div>
            </section>

            <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {MODULES.map((mod) => {
                const modDone = mod.lessons.filter((l) => progress[l.id] === 'completed').length;
                return (
                  <div
                    key={mod.id}
                    className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 flex flex-col justify-between gap-4 hover:border-sky-500/50 transition"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-800 text-sky-300">
                          Módulo {mod.id}
                        </span>
                        <span className="text-xs text-slate-400 font-mono">
                          {modDone}/{mod.lessons.length} listas
                        </span>
                      </div>
                      <h2 className="text-base font-bold text-white">{mod.title}</h2>
                      <p className="text-xs text-slate-400">{mod.hardware}</p>
                      <p className="text-xs text-slate-300 leading-relaxed">{mod.summary}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setRoute({ view: 'module', moduleId: mod.id, lessonId: mod.lessons[0].id })
                      }
                      className="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
                    >
                      Explorar módulo
                    </button>
                  </div>
                );
              })}
            </section>
          </div>
        )}

        {/* MÓDULO */}
        {route.view === 'module' && (
          <div className="space-y-5">
            <button
              type="button"
              onClick={() => setRoute((r) => ({ ...r, view: 'home' }))}
              className="text-xs text-sky-300 hover:underline"
            >
              ← Volver al inicio
            </button>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-2">
              <div className="text-xs font-mono text-sky-300">MÓDULO {activeModule.id} · {activeModule.hardware}</div>
              <h1 className="text-xl font-bold text-white">{activeModule.title}</h1>
              <p className="text-sm text-slate-300">{activeModule.summary}</p>
              <div className="rounded-lg bg-amber-950/40 border border-amber-800/60 px-3 py-2 text-xs text-amber-200">
                {activeModule.hardwareWarning}
              </div>
            </div>

            <div className="space-y-3">
              {activeModule.lessons.map((lesson, idx) => (
                <div
                  key={lesson.id}
                  className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono text-slate-400">#{idx + 1}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-sky-300 font-mono">
                        {lesson.versions.join(' / ')}
                      </span>
                      {progress[lesson.id] === 'completed' && (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">Completada</span>
                      )}
                    </div>
                    <h3 className="text-base font-semibold text-white">{lesson.title}</h3>
                    <p className="text-xs text-slate-300">{lesson.summary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRoute({ view: 'lesson', moduleId: activeModule.id, lessonId: lesson.id })}
                    className="shrink-0 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
                  >
                    Abrir guía y lab
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* LECCIÓN */}
        {route.view === 'lesson' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setRoute((r) => ({ ...r, view: 'module', moduleId: activeLesson.module.id }))}
                className="text-xs text-sky-300 hover:underline"
              >
                ← Volver al Módulo {activeLesson.module.id}
              </button>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => toggleBookmark(activeLesson.id)}
                  className={`px-3 py-1.5 rounded-lg border ${
                    bookmarks.includes(activeLesson.id)
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  {bookmarks.includes(activeLesson.id) ? '★ Guardada' : '☆ Guardar marcador'}
                </button>
                <select
                  value={progress[activeLesson.id] || 'not_started'}
                  onChange={(e) => setLessonStatus(activeLesson.id, e.target.value)}
                  className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-white"
                >
                  <option value="not_started">Estado: Pendiente</option>
                  <option value="in_progress">Estado: En progreso</option>
                  <option value="completed">Estado: Completada</option>
                </select>
              </div>
            </div>

            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-mono text-sky-300">
                  Módulo {activeLesson.module.id} · {activeLesson.module.hardware}
                </span>
                <div className="flex items-center gap-1 rounded-lg bg-slate-950 p-1 border border-slate-800 text-xs">
                  {['v6', 'v7'].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setRosVersion(v)}
                      className={`px-2.5 py-1 rounded-md font-mono ${
                        rosVersion === v ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      RouterOS {v}
                    </button>
                  ))}
                </div>
              </div>
              <h1 className="text-xl font-bold text-white">{activeLesson.title}</h1>
              <p className="text-sm text-slate-300">{activeLesson.summary}</p>
              <div className="rounded-lg bg-amber-950/40 border border-amber-800/60 px-3 py-2 text-xs text-amber-200">
                <strong>Nota técnica:</strong> {activeLesson.warnings}
              </div>
            </section>

            {/* Selector rápido Triángulo 3R vs Anillo 4R en la lección RIP v2 */}
            {activeLesson.id === 'm2-rip-v1-v2' && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-300">
                  Escenario práctico de RIP v2 en el simulador:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRipScenario('topo-m2-triangle')}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                      ripScenario === 'topo-m2-triangle'
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    Topología Triángulo 3 Routers (192.168.100.0/24)
                  </button>
                  <button
                    type="button"
                    onClick={() => setRipScenario('topo-m2-ring')}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                      ripScenario === 'topo-m2-ring'
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    Topología Anillo 4 Routers (160.160.0.0)
                  </button>
                </div>
              </div>
            )}

            {/* Simulador de topología estilo Packet Tracer (motor en TopologySimulator.jsx + simEngine.js) */}
            <TopologySimulator
              key={`${activeLesson.id}-${activeLesson.id === 'm2-rip-v1-v2' ? ripScenario : activeLesson.scenarioId}`}
              scenarioId={activeLesson.id === 'm2-rip-v1-v2' ? ripScenario : activeLesson.scenarioId}
              lessonId={activeLesson.id}
            />

            {/* Pestañas WinBox / CLI */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setCmdTab('winbox')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      cmdTab === 'winbox'
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    Guía WinBox (Menús en inglés)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCmdTab('cli')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      cmdTab === 'cli'
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    Script RouterOS CLI ({rosVersion})
                  </button>
                </div>
                {copiedMsg && <span className="text-xs text-emerald-300">{copiedMsg}</span>}
              </div>

              {cmdTab === 'winbox' ? (
                <div className="space-y-3">
                  {activeLesson.winboxSteps.map((s, idx) => (
                    <div key={idx} className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-sm font-semibold text-white">
                          {idx + 1}. {s.step}
                        </div>
                        <code className="text-xs font-mono text-sky-300 bg-sky-950/60 px-2 py-0.5 rounded">
                          {s.path}
                        </code>
                      </div>
                      <p className="text-xs text-slate-300">{s.detail}</p>
                      <div className="text-xs text-emerald-300">
                        <strong>Resultado esperado:</strong> {s.expected}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-400">
                      Tip de terminal: si pegas bloques largos en WinBox, hazlo por secciones lógicas.
                    </span>
                    <button
                      type="button"
                      onClick={() => copyScript(rosVersion === 'v6' ? activeLesson.cliV6 : activeLesson.cliV7)}
                      className="text-xs px-3 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600 text-sky-200"
                    >
                      Copiar script
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs font-mono text-emerald-300 leading-relaxed">
                    {rosVersion === 'v6' ? activeLesson.cliV6 : activeLesson.cliV7}
                  </pre>
                </div>
              )}
            </section>

            {/* Utilidad interactiva del módulo */}
            {activeLesson.interactiveTool === 'vlsm' && <VlsmAndRouteTool />}
            {activeLesson.interactiveTool === 'routing-sim' && <RingRoutingSimulator />}
            {activeLesson.interactiveTool === 'vlan-matrix' && <CrsVlanMatrixTool />}
            {activeLesson.interactiveTool === 'rf-calc' && activeLesson.module.id !== 4 && <RfAndCcqTool />}
            {activeLesson.module.id === 4 && <RadioenlacesLab lessonId={activeLesson.id} />}
            {activeLesson.interactiveTool === 'hotspot-qr' && <HotspotQrGeneratorTool />}

            {/* Glosario técnico compacto del módulo actual */}
            <LabGlossary moduleId={activeLesson.module.id} compact />

            {/* Checklist interactivo de diagnóstico */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
              <h3 className="text-sm font-semibold text-white">Checklist interactivo de diagnóstico</h3>
              <div className="space-y-2">
                {activeLesson.diagnostics.map((d) => {
                  const done = Boolean(checkedDiag[d.id]);
                  return (
                    <label
                      key={d.id}
                      className={`block rounded-lg border p-3 cursor-pointer transition ${
                        done
                          ? 'bg-emerald-950/30 border-emerald-700/60'
                          : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={done}
                          onChange={() => toggleDiagnostic(d.id)}
                          className="mt-1 accent-emerald-400"
                        />
                        <div className="space-y-1 text-xs">
                          <div className="font-semibold text-white">{d.symptom}</div>
                          <div className="text-slate-300"><strong>Comprobar:</strong> {d.check}</div>
                          <div className="text-emerald-300"><strong>Resolución:</strong> {d.resolution}</div>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* BUSCAR */}
        {route.view === 'search' && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold text-white">Buscador rápido de comandos, conceptos y fallos</h1>
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Ej. station-bridge, VLAN1001, ospf, Shared Users, unreachable..."
              className="w-full rounded-xl bg-slate-900 border border-slate-700 px-4 py-2.5 text-sm text-white"
            />
            <div className="space-y-2">
              {searchResults.map((l) => (
                <div
                  key={l.id}
                  onClick={() => setRoute({ view: 'lesson', moduleId: l.module.id, lessonId: l.id })}
                  className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900/60 p-4 hover:border-sky-500/50"
                >
                  <div className="text-xs font-mono text-sky-300">Módulo {l.module.id}</div>
                  <div className="text-sm font-semibold text-white">{l.title}</div>
                  <div className="text-xs text-slate-300">{l.summary}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* MARCADORES */}
        {route.view === 'bookmarks' && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold text-white">Marcadores y progreso local (sin correo ni cuenta)</h1>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {allLessons
                .filter((l) => bookmarks.includes(l.id))
                .map((l) => (
                  <div key={l.id} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono text-amber-300">Módulo {l.module.id}</div>
                      <div className="text-sm font-semibold text-white">{l.title}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRoute({ view: 'lesson', moduleId: l.module.id, lessonId: l.id })}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 text-xs font-semibold text-white"
                    >
                      Abrir
                    </button>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* ADMIN PREVIEW */}
        {route.view === 'admin' && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h1 className="text-lg font-bold text-white">Panel Admin (Vista previa estructural)</h1>
              <span className="text-xs px-2.5 py-0.5 rounded bg-rose-500/20 text-rose-200 border border-rose-500/40">
                En producción: protegido por Supabase Auth + RLS
              </span>
            </div>
            <p className="text-xs text-slate-300">
              Cualquier visitante entra a estudiar sin registro ni correo. Solo el administrador inicia sesión aquí para editar lecciones, scripts v6/v7, diagramas JSON y checklists de diagnóstico en Supabase (solo URL + clave pública anon).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                <strong className="text-sky-300">Editor de Lecciones & CLI</strong>
                <p className="text-slate-400 mt-1">CRUD de lecciones, pasos WinBox, scripts v6/v7 y advertencias.</p>
              </div>
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                <strong className="text-emerald-300">Editor de Topologías SVG</strong>
                <p className="text-slate-400 mt-1">Edición de nodos/enlaces en JSON con previsualización en vivo.</p>
              </div>
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3">
                <strong className="text-amber-300">Catálogo de Fallos</strong>
                <p className="text-slate-400 mt-1">Alta de síntomas, comprobaciones y resoluciones reales.</p>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
