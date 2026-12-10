import React, { useEffect, useMemo, useState } from 'react';
import TopologySimulator from './TopologySimulator';
import { IMG } from './simEngine';
import RadioenlacesLab from './RadioenlacesLab';
import LabGlossary from './LabGlossary';
import VoipLab from './VoipLab';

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
// Constructores reutilizables de configuración individual por equipo (M2 / M3)
// ---------------------------------------------------------------------------
function buildM2RingStaticDevice({ id, name, role, bridgeName, lanIpCidr, e3Ip, e3Peer, e4Ip, e4Peer, routes, isWan }) {
  const addrLines = [
    ...(isWan
      ? [
          '# Asigna la IP WAN estática 192.168.20.251/24 en ether1 hacia el módem o router del proveedor ISP',
          '/ip address add address=192.168.20.251/24 interface=ether1 comment="WAN ISP"',
        ]
      : []),
    `# Crea la interfaz lógica ${bridgeName} para representar la subred LAN local de ${id.toUpperCase()}`,
    `/interface bridge add name=${bridgeName} comment="LAN ${id.toUpperCase()}"`,
    `# Une el puerto físico libre ether2 al puente ${bridgeName} para conectar una laptop real a la LAN de ${id.toUpperCase()}`,
    `/interface bridge port add bridge=${bridgeName} interface=ether2`,
    `# Asigna la puerta de enlace VLSM ${lanIpCidr} directamente sobre el puente ${bridgeName}`,
    `/ip address add address=${lanIpCidr} interface=${bridgeName}`,
    `# Configura el enlace punto a punto /30 en ether3 (${e3Ip}/30) conectado hacia el vecino ${e3Peer}`,
    `/ip address add address=${e3Ip}/30 interface=ether3 comment="Hacia ${e3Peer}"`,
    `# Configura el enlace punto a punto /30 en ether4 (${e4Ip}/30) conectado hacia el vecino ${e4Peer}`,
    `/ip address add address=${e4Ip}/30 interface=ether4 comment="Hacia ${e4Peer}"`,
  ];
  const routeLines = [
    ...routes.flatMap(([dst, gwMain, gwAlt]) => [
      `# Ruta principal (distance=1) hacia ${dst} por ${gwMain} sondeando disponibilidad con check-gateway=ping`,
      `/ip route add dst-address=${dst} gateway=${gwMain} distance=1 check-gateway=ping`,
      `# Ruta flotante de respaldo (distance=2 > 1) hacia ${dst} por ${gwAlt}: solo se activa si cae la ruta principal`,
      `/ip route add dst-address=${dst} gateway=${gwAlt} distance=2 check-gateway=ping comment="Flotante respaldo"`,
    ]),
    ...(isWan
      ? [
          '# Define la salida predeterminada a Internet (0.0.0.0/0) apuntando al gateway del ISP (192.168.20.1)',
          '/ip route add dst-address=0.0.0.0/0 gateway=192.168.20.1 distance=1 check-gateway=ping comment="Salida ISP"',
          '# Enmascara (NAT masquerade) todas las subredes del anillo con la IP pública/WAN de ether1 al salir a Internet',
          '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
          '# Configura servidores DNS recursivos y habilita respuestas DNS para los routers y PCs internos',
          '/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
        ]
      : []),
  ];
  const cliCommon = [
    `# Establece el nombre identificador ${id.toUpperCase()} para distinguir el equipo en WinBox y consola`,
    `/system identity set name="${id.toUpperCase()}"`,
    ...addrLines,
    '',
    ...routeLines,
  ].join('\n');
  return {
    id,
    name,
    role,
    winboxSteps: [
      {
        step: `Identidad, Bridge LAN (${bridgeName} + ether2) e IPs de enlaces /30`,
        path: 'System > Identity | Bridge > Bridge & Ports > [+] | IP > Addresses > [+]',
        detail: `1) Menú izquierdo System > Identity: Name=${id.toUpperCase()} -> pulsar OK. 2) Menú izquierdo Bridge > pestaña Bridge > botón [+]: Name=${bridgeName} -> Apply y OK; en pestaña Ports > botón [+] agregar Interface=ether2 en Bridge=${bridgeName} -> OK (para conectar laptops físicas a la LAN del router). 3) Menú izquierdo IP > Addresses > botón [+]: agregar Address=${lanIpCidr} en Interface=${bridgeName}, Address=${e3Ip}/30 en Interface=ether3 (hacia ${e3Peer}) y Address=${e4Ip}/30 en Interface=ether4 (hacia ${e4Peer})${
          isWan
            ? ', además de Address=192.168.20.251/24 en Interface=ether1 (WAN) y en IP > Firewall > NAT > [+] crear Chain=srcnat, Out. Interface=ether1, Action=masquerade'
            : ''
        }. Pulsar Apply y OK en cada ventana.`,
        expected: `Interfaces con bandera R (Running) y rutas conectadas con bandera DAC visibles en IP > Routes de ${id.toUpperCase()}.`,
      },
      {
        step: 'Rutas estáticas principales (Distance 1) y flotantes de respaldo (Distance 2)',
        path: 'IP > Routes > [+] / New (Dst. Address, Gateway, Check Gateway: ping, Distance)',
        detail: `En menú izquierdo IP > Routes > botón [+]: para cada subred remota ingresa Dst. Address, Gateway principal, Check Gateway=ping y Distance=1 -> Apply y OK. Luego pulsa [+] otra vez para el mismo Dst. Address con el Gateway del sentido opuesto del anillo, Check Gateway=ping y Distance=2 (ruta flotante). Si deseas detectar cortes lejanos sin bucle, configura Ruteo Recursivo fijando Scope=10 en el salto final y Target Scope=11 en la ruta recursiva.`,
        expected: 'Rutas principales activas con bandera AS (texto negro) y rutas flotantes en espera con bandera S (texto gris/azul si cae un cable).',
      },
    ],
    cliV6: `# ${name} — RouterOS v6 (Anillo Estático + Rutas Flotantes)\n${cliCommon}`,
    cliV7: `# ${name} — RouterOS v7 (Anillo Estático + Rutas Flotantes)\n${cliCommon}`,
  };
}

function buildM2RipDevice({ id, name, role, bridgeName, lanIpCidr, links, nets, isWan, wanIp = '100.64.0.2/24', wanGw = '100.64.0.1' }) {
  const transitIfs = links.map((l) => l.iface).join(',');
  const lanPort = links.some((l) => l.iface === 'ether2') ? 'ether4' : 'ether2';
  const baseSetup = [
    `# Define el nombre identificador ${id.toUpperCase()} en el router`,
    `/system identity set name="${id.toUpperCase()}"`,
    ...(isWan
      ? [
          `# Asigna dirección IP WAN (${wanIp}) en ether1 hacia el proveedor de Internet`,
          `/ip address add address=${wanIp} interface=ether1 comment="WAN"`,
          `# Crea la ruta por defecto hacia el gateway del ISP (${wanGw}) vigilada por ping`,
          `/ip route add dst-address=0.0.0.0/0 gateway=${wanGw} distance=1 check-gateway=ping`,
          '# Habilita traducción NAT masquerade sobre ether1 para dar salida a Internet a toda la red RIP',
          '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
          '# Configura servidores DNS públicos y habilita caché DNS local',
          '/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
        ]
      : []),
    `# Crea la interfaz puente lógica ${bridgeName} para la red LAN local`,
    `/interface bridge add name=${bridgeName}`,
    `# Une el puerto físico libre ${lanPort} al puente ${bridgeName} para conectar laptops reales a la LAN del router`,
    `/interface bridge port add bridge=${bridgeName} interface=${lanPort}`,
    `# Asigna el bloque VLSM ${lanIpCidr} a la interfaz LAN ${bridgeName}`,
    `/ip address add address=${lanIpCidr} interface=${bridgeName}`,
    ...links.flatMap((l) => [
      `# Configura subred de enlace /30 (${l.ip}) en ${l.iface} (${l.comment})`,
      `/ip address add address=${l.ip} interface=${l.iface} comment="${l.comment}"`,
    ]),
  ].join('\n');
  const ripV6Lines = [
    `# Activa redistribución de redes conectadas en RIP${isWan ? ' e inyecta la ruta 0.0.0.0/0 (distribute-default=always) al resto' : ''}`,
    `/routing rip set redistribute-connected=yes${isWan ? ' distribute-default=always redistribute-static=yes' : ''}`,
    ...links.flatMap((l) => [
      `# Fuerza versión RIP v2 (envío y recepción con máscara VLSM) en el puerto de tránsito ${l.iface}`,
      `/routing rip interface add interface=${l.iface} receive=v2 send=v2`,
    ]),
    ...nets.flatMap((n) => [
      `# Declara la subred local ${n} para que el proceso RIP v2 participe y la anuncie a sus vecinos`,
      `/routing rip network add network=${n}`,
    ]),
  ].join('\n');
  const ripV7Lines = [
    `# Crea la instancia RIP IPv4 redistribuyendo subredes conectadas${isWan ? ' y originando ruta default 0.0.0.0/0 hacia los vecinos' : ''}`,
    `/routing rip instance add name=rip1 afi=ipv4 redistribute=connected${isWan ? ',static originate-default=always' : ''}`,
    `# Habilita intercambio activo de anuncios RIP v2 por multicast 224.0.0.9 sobre los enlaces ${transitIfs}`,
    `/routing rip interface-template add instance=rip1 interfaces=${transitIfs}`,
    `# Registra ${bridgeName} en modo pasivo (anuncia la LAN sin enviar paquetes RIP innecesarios a las PCs)`,
    `/routing rip interface-template add instance=rip1 interfaces=${bridgeName} mode=passive`,
  ].join('\n');
  return {
    id,
    name,
    role,
    winboxSteps: [
      {
        step: `Direccionamiento VLSM en ${id.toUpperCase()} (${bridgeName} + ${lanPort} y enlaces /30)`,
        path: 'System > Identity | Bridge > Bridge & Ports > [+] | IP > Addresses > [+] | IP > Routes',
        detail: `1) System > Identity: ${id.toUpperCase()} -> OK. 2) Bridge > pestaña Bridge > botón [+]: Name=${bridgeName} -> Apply y OK; en pestaña Ports > botón [+] agregar Interface=${lanPort} en Bridge=${bridgeName} -> OK (puerto físico para laptop en la LAN). 3) IP > Addresses > botón [+]: asignar Address=${lanIpCidr} en Interface=${bridgeName} y configurar ${links.map((l) => `Address=${l.ip} en Interface=${l.iface}`).join(' y ')}${
          isWan
            ? `, más Address=${wanIp} en ether1, ruta 0.0.0.0/0 -> ${wanGw} en IP > Routes y regla Chain=srcnat, Out. Interface=ether1, Action=masquerade en IP > Firewall > NAT`
            : ''
        }. En IP > Routes elimina o desactiva (botón [X]) cualquier ruta estática interna previa para que no tape a RIP.`,
        expected: 'Interfaces con bandera R y subredes VLSM directamente conectadas con bandera DAC en IP > Routes.',
      },
      {
        step: `Activar RIP v2${isWan ? ' con Distribute Default: always' : ' (Receive=v2, Send=v2)'}`,
        path: '[v6] Routing > RIP > RIP Settings / Interfaces / Networks | [v7] Routing > RIP > Instances / Interface Templates',
        detail: `En RouterOS v6: menú izquierdo Routing > RIP > pestaña Interfaces > botón [+]: para cada puerto (${transitIfs}) elegir Receive=v2 y Send=v2 -> OK; en botón RIP Settings marcar Redistribute Connected=yes${
          isWan ? ', Redistribute Static=yes y Distribute Default=always' : ''
        } -> OK; en pestaña Networks > botón [+] agregar ${nets.join(', ')}. En RouterOS v7: Routing > RIP > Instances > New (Name=rip1, AFI=ipv4, Redistribute=connected${
          isWan ? ',static, Originate Default=always' : ''
        }) e Interface Templates > New (Instance=rip1, Interfaces=${transitIfs}; y otra plantilla para ${bridgeName} con Mode=passive).`,
        expected: isWan
          ? 'Vecinos visibles en Routing > RIP > Neighbors recibiendo 0.0.0.0/0 y prefijos VLSM.'
          : 'Tabla IP > Routes poblada automáticamente con rutas dinámicas bandera DAr (Distance 120), incluyendo 0.0.0.0/0.',
      },
    ],
    cliV6: `# ${name} — RouterOS v6 (RIP v2 con VLSM)\n${baseSetup}\n\n${ripV6Lines}`,
    cliV7: `# ${name} — RouterOS v7 (RIP v2 con VLSM)\n${baseSetup}\n\n${ripV7Lines}`,
  };
}

function buildM2OspfDevice({ id, name, role, rid, bridgeName, lanIpCidr, lanNet, e3Ip, e3Net, e3Peer, e4Ip, e4Net, e4Peer, isWan }) {
  const baseSetup = [
    `# Establece el nombre identificador ${id.toUpperCase()} del router OSPF`,
    `/system identity set name="${id.toUpperCase()}"`,
    '# Crea un bridge vacío sin puertos físicos llamado loopback (nunca cae aunque se desconecte un cable)',
    '/interface bridge add name=loopback comment="Router ID estable"',
    `# Asigna la IP /32 (${rid}/32) sobre loopback para usarla como Router ID único en OSPF`,
    `/ip address add address=${rid}/32 interface=loopback`,
    `# Crea la interfaz puente ${bridgeName} para la subred LAN de usuarios de ${id.toUpperCase()}`,
    `/interface bridge add name=${bridgeName}`,
    `# Une el puerto físico libre ether2 al puente ${bridgeName} para conectar laptops reales a la LAN de ${id.toUpperCase()}`,
    `/interface bridge port add bridge=${bridgeName} interface=ether2`,
    `# Configura la dirección IP VLSM ${lanIpCidr} en el puente LAN ${bridgeName}`,
    `/ip address add address=${lanIpCidr} interface=${bridgeName}`,
    `# Asigna la IP /30 (${e3Ip}/30) al puerto ether3 conectado directamente hacia ${e3Peer}`,
    `/ip address add address=${e3Ip}/30 interface=ether3 comment="Hacia ${e3Peer}"`,
    `# Asigna la IP /30 (${e4Ip}/30) al puerto ether4 conectado directamente hacia ${e4Peer}`,
    `/ip address add address=${e4Ip}/30 interface=ether4 comment="Hacia ${e4Peer}"`,
    ...(isWan
      ? [
          '# Configura dirección IP WAN 192.168.20.251/24 en ether1 hacia el router proveedor de Internet',
          '/ip address add address=192.168.20.251/24 interface=ether1 comment="WAN"',
          '# Añade ruta estática predeterminada hacia el ISP (192.168.20.1) con monitoreo por ping',
          '/ip route add dst-address=0.0.0.0/0 gateway=192.168.20.1 distance=1 check-gateway=ping',
          '# Aplica NAT masquerade sobre ether1 para traducir las IPs internas del dominio OSPF al salir a Internet',
          '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
          '# Habilita servidores DNS públicos y caché DNS en el router de borde ASBR',
          '/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
        ]
      : []),
  ].join('\n');
  const ospfV6Lines = [
    `# Fija Router ID=${rid} en la instancia OSPF default y redistribuye redes conectadas sumando costo interno (as-type-1)`,
    `/routing ospf instance set [ find default=yes ] router-id=${rid} redistribute-connected=as-type-1${isWan ? ' distribute-default=always-as-type-1' : ''}`,
    `# Incluye la dirección loopback ${rid}/32 dentro del área troncal backbone (0.0.0.0)`,
    `/routing ospf network add network=${rid}/32 area=backbone`,
    `# Publica la subred LAN ${lanNet} dentro del área backbone`,
    `/routing ospf network add network=${lanNet} area=backbone`,
    `# Activa OSPF sobre la subred de enlace ${e3Net} (ether3 hacia ${e3Peer}) en área backbone`,
    `/routing ospf network add network=${e3Net} area=backbone`,
    `# Activa OSPF sobre la subred de enlace ${e4Net} (ether4 hacia ${e4Peer}) en área backbone`,
    `/routing ospf network add network=${e4Net} area=backbone`,
    '# Define ether3 como enlace point-to-point (evita elección DR/BDR en /30) con métrica Cost=10',
    '/routing ospf interface add interface=ether3 network-type=point-to-point cost=10',
    '# Define ether4 como enlace point-to-point con métrica Cost=10',
    '/routing ospf interface add interface=ether4 network-type=point-to-point cost=10',
  ].join('\n');
  const ospfV7Lines = [
    `# Crea la instancia OSPF v2 (IPv4) con router-id=${rid}${isWan ? ' e inyección permanente de ruta default (originate-default=always)' : ''}`,
    `/routing ospf instance add name=ospf-v2 version=2 router-id=${rid} redistribute=connected${isWan ? ' originate-default=always' : ''}`,
    '# Crea el área troncal backbone con identificador obligatorio area-id=0.0.0.0 vinculada a ospf-v2',
    '/routing ospf area add name=backbone area-id=0.0.0.0 instance=ospf-v2',
    '# Configura plantilla activa en ether3 y ether4 como enlaces punto a punto (type=ptp) y costo base 10',
    '/routing ospf interface-template add area=backbone interfaces=ether3,ether4 type=ptp cost=10',
    `# Declara ${bridgeName} y loopback como interfaces pasivas (se anuncian en LSAs pero no envían paquetes Hello)`,
    `/routing ospf interface-template add area=backbone interfaces=${bridgeName},loopback passive`,
  ].join('\n');
  return {
    id,
    name,
    role,
    winboxSteps: [
      {
        step: `Crear Loopback ${rid}/32 e interfaces VLSM de ${id.toUpperCase()} (${bridgeName} + ether2)`,
        path: 'Bridge > Bridge & Ports > [+] (loopback y LAN) | IP > Addresses > [+]',
        detail: `1) Menú izquierdo Bridge > pestaña Bridge > botón [+]: crear Name=loopback -> Apply y OK; pulsar [+] otra vez y crear Name=${bridgeName} -> Apply y OK; en pestaña Ports > botón [+] asociar Interface=ether2 a Bridge=${bridgeName} -> OK (para conectar laptops físicas a la LAN). 2) Menú izquierdo IP > Addresses > botón [+]: asignar Address=${rid}/32 en Interface=loopback, Address=${lanIpCidr} en Interface=${bridgeName}, Address=${e3Ip}/30 en Interface=ether3 (hacia ${e3Peer}) y Address=${e4Ip}/30 en Interface=ether4 (hacia ${e4Peer})${
          isWan
            ? ', además de Address=192.168.20.251/24 en ether1, ruta 0.0.0.0/0 -> 192.168.20.1 en IP > Routes y regla srcnat masquerade sobre ether1 en IP > Firewall > NAT'
            : ''
        }.`,
        expected: `Interfaz loopback con bandera R permanente y subredes conectadas en estado DAC.`,
      },
      {
        step: `Instancia OSPF (Router ID ${rid}), Área Backbone 0.0.0.0 y Costo`,
        path: '[v6] Routing > OSPF > Instances / Networks / Interfaces | [v7] Routing > OSPF > Instances / Areas / Interface Templates',
        detail: `En RouterOS v6: Routing > OSPF > pestaña Instances > doble clic en default: fijar Router ID=${rid}, Redistribute Connected Routes=as type 1${
          isWan ? ' y Distribute Default=always (as type 1)' : ''
        } -> Apply y OK; en pestaña Networks > botón [+] añadir ${rid}/32, ${lanNet}, ${e3Net} y ${e4Net} con Area=backbone -> OK; en pestaña Interfaces > botón [+] agregar ether3 y ether4 con Network Type=point to point y Cost=10 -> OK. En RouterOS v7: crear Instance (Name=ospf-v2, Version=2, Router ID=${rid}${
          isWan ? ', Originate Default=always' : ''
        }), crear Area (Name=backbone, Area ID=0.0.0.0, Instance=ospf-v2) y crear Interface Templates para ether3,ether4 (Type=ptp, Cost=10) y ${bridgeName},loopback (marcar Passive).`,
        expected: `Vecinos ${e3Peer} y ${e4Peer} en estado State=Full en OSPF > Neighbors y rutas dinámicas con bandera DAo (Distance 110) en IP > Routes.`,
      },
    ],
    cliV6: `# ${name} — RouterOS v6 (OSPF Área Backbone 0.0.0.0)\n${baseSetup}\n\n${ospfV6Lines}`,
    cliV7: `# ${name} — RouterOS v7 (OSPF v2)\n${baseSetup}\n\n${ospfV7Lines}`,
  };
}

const M3_DEVICES_SHARED = {
  rv: {
    id: 'rv',
    name: 'R-VLAN (hAP lite #1 · Router-on-a-Stick)',
    role: 'hAP lite TC · WAN ether4 (NAT) · ether1 Trunk (VLAN 1001, 1002 y 1003)',
    winboxSteps: [
      {
        step: 'Crear subinterfaces VLAN1001, VLAN1002 y VLAN1003 sobre ether1 + Interface List',
        path: 'Interfaces > pestaña VLAN > [+] / New | Interfaces > pestaña Interface List',
        detail: '1) Menú izquierdo System > Identity: Name=R-VLAN -> OK. 2) Menú izquierdo Interfaces > pestaña VLAN > botón [+]: crear Name=VLAN1001 (VLAN ID=1001, Interface=ether1) -> Apply y OK; repetir [+] para Name=VLAN1002 (VLAN ID=1002, Interface=ether1) y Name=VLAN1003 (VLAN ID=1003, Interface=ether1). 3) Pestaña Interface List > botón Lists > [+]: Name=VLANS -> OK; luego en Interface List > [+] agregar las 3 subinterfaces (VLAN1001, VLAN1002 y VLAN1003) dentro de List=VLANS.',
        expected: 'Las tres subinterfaces 802.1Q aparecen con bandera R (Running) colgadas bajo ether1.',
      },
      {
        step: 'WAN en ether4 (DHCP Client + NAT), Gateways /24 y 3 Servidores DHCP',
        path: 'IP > DHCP Client | IP > Addresses | IP > DHCP Server > DHCP Setup | IP > Firewall > NAT',
        detail: '1) Menú izquierdo IP > DHCP Client > botón [+]: Interface=ether4, Add Default Route=yes -> Apply y OK (verificar Status=bound). 2) IP > DNS: Servers=8.8.8.8,1.1.1.1, marcar Allow Remote Requests -> OK. 3) IP > Addresses > [+]: asignar 10.1.0.1/24 a VLAN1001, 10.2.0.1/24 a VLAN1002 y 10.3.0.1/24 a VLAN1003 -> OK. 4) IP > DHCP Server > pulsar botón DHCP Setup tres veces (una por cada interfaz VLAN1001, VLAN1002 y VLAN1003). 5) IP > Firewall > NAT > [+]: Chain=srcnat, Out. Interface=ether4, Action=masquerade -> Apply y OK.',
        expected: 'Estado bound en ether4, rutas DAC activas para 10.1.0.0/24, 10.2.0.0/24 y 10.3.0.0/24 y 3 servidores DHCP activos.',
      },
      {
        step: 'Aislamiento estricto Inter-VLAN en Firewall Filter',
        path: 'IP > Firewall > pestaña Filter Rules > [+] / New (Chain: forward)',
        detail: 'Menú izquierdo IP > Firewall > pestaña Filter Rules > botón [+]: en pestaña General elegir Chain=forward, In. Interface List=VLANS y Out. Interface List=VLANS; en pestaña Action seleccionar Action=drop -> pulsar Apply y OK. Con una sola regla basada en lista quedan aisladas todas las combinaciones entre las 3 VLANs.',
        expected: 'Los clientes de cada VLAN navegan a Internet por ether4, pero el ping cruzado entre 10.1.0.x, 10.2.0.x y 10.3.0.x da 100% timeout.',
      },
    ],
    cliV6: `# R-VLAN (hAP lite #1 — Router Troncal 802.1Q) — RouterOS v6
# Define el nombre identificador del router cabecera Router-on-a-Stick
/system identity set name="R-VLAN"

# Activa DHCP Client en ether4 (WAN) para recibir IP e instalar ruta 0.0.0.0/0 hacia el ISP
/ip dhcp-client add interface=ether4 add-default-route=yes use-peer-dns=yes disabled=no

# Configura servidores DNS recursivos y habilita caché DNS local para las tres VLANs
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Crea la subinterfaz etiquetada 802.1Q para la VLAN 1001 sobre el puerto físico troncal ether1
/interface vlan add name=VLAN1001 vlan-id=1001 interface=ether1

# Crea la subinterfaz etiquetada 802.1Q para la VLAN 1002 sobre el puerto troncal ether1
/interface vlan add name=VLAN1002 vlan-id=1002 interface=ether1

# Crea la subinterfaz etiquetada 802.1Q para la VLAN 1003 sobre el puerto troncal ether1
/interface vlan add name=VLAN1003 vlan-id=1003 interface=ether1

# Crea la lista lógica de interfaces VLANS para simplificar reglas de aislamiento en el firewall
/interface list add name=VLANS

# Registra VLAN1001 como integrante de la lista VLANS
/interface list member add list=VLANS interface=VLAN1001

# Registra VLAN1002 como integrante de la lista VLANS
/interface list member add list=VLANS interface=VLAN1002

# Registra VLAN1003 como integrante de la lista VLANS
/interface list member add list=VLANS interface=VLAN1003

# Asigna la IP puerta de enlace 10.1.0.1/24 a la subinterfaz VLAN1001
/ip address add address=10.1.0.1/24 interface=VLAN1001 comment="Gateway VLAN 1001"

# Asigna la IP puerta de enlace 10.2.0.1/24 a la subinterfaz VLAN1002
/ip address add address=10.2.0.1/24 interface=VLAN1002 comment="Gateway VLAN 1002"

# Asigna la IP puerta de enlace 10.3.0.1/24 a la subinterfaz VLAN1003
/ip address add address=10.3.0.1/24 interface=VLAN1003 comment="Gateway VLAN 1003"

# Crea el rango de direcciones dinámicas para clientes de la VLAN 1001
/ip pool add name=p1001 ranges=10.1.0.10-10.1.0.100

# Crea el rango de direcciones dinámicas para clientes de la VLAN 1002
/ip pool add name=p1002 ranges=10.2.0.10-10.2.0.100

# Crea el rango de direcciones dinámicas para clientes de la VLAN 1003
/ip pool add name=p1003 ranges=10.3.0.10-10.3.0.100

# Levanta el servidor DHCP independiente sobre la subinterfaz VLAN1001
/ip dhcp-server add name=dhcp1001 interface=VLAN1001 address-pool=p1001 lease-time=1d disabled=no

# Levanta el servidor DHCP independiente sobre la subinterfaz VLAN1002
/ip dhcp-server add name=dhcp1002 interface=VLAN1002 address-pool=p1002 lease-time=1d disabled=no

# Levanta el servidor DHCP independiente sobre la subinterfaz VLAN1003
/ip dhcp-server add name=dhcp1003 interface=VLAN1003 address-pool=p1003 lease-time=1d disabled=no

# Declara red, gateway 10.1.0.1 y DNS entregados a estaciones de VLAN 1001
/ip dhcp-server network add address=10.1.0.0/24 gateway=10.1.0.1 dns-server=8.8.8.8,1.1.1.1

# Declara red, gateway 10.2.0.1 y DNS entregados a estaciones de VLAN 1002
/ip dhcp-server network add address=10.2.0.0/24 gateway=10.2.0.1 dns-server=8.8.8.8,1.1.1.1

# Declara red, gateway 10.3.0.1 y DNS entregados a estaciones de VLAN 1003
/ip dhcp-server network add address=10.3.0.0/24 gateway=10.3.0.1 dns-server=8.8.8.8,1.1.1.1

# Enmascara (NAT masquerade) el tráfico de las tres VLANs al salir hacia Internet por ether4 (WAN)
/ip firewall nat add chain=srcnat out-interface=ether4 action=masquerade comment="NAT WAN ether4"

# Descarta en chain=forward cualquier paquete enrutado entre subinterfaces miembros de la lista VLANS
/ip firewall filter add chain=forward in-interface-list=VLANS out-interface-list=VLANS action=drop comment="Aislar VLANs"`,
    cliV7: `# R-VLAN (hAP lite #1 — Router Troncal 802.1Q) — RouterOS v7
# Establece el nombre identificador del router troncal en RouterOS v7
/system identity set name="R-VLAN"

# Obtiene dirección IP WAN y ruta 0.0.0.0/0 por DHCP sobre ether4
/ip dhcp-client add interface=ether4 add-default-route=yes use-peer-dns=yes disabled=no

# Habilita servidores DNS recursivos y consultas desde las subredes VLAN
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Crea subinterfaz IEEE 802.1Q con VID 1001 sobre el enlace troncal ether1
/interface vlan add name=VLAN1001 vlan-id=1001 interface=ether1

# Crea subinterfaz IEEE 802.1Q con VID 1002 sobre el enlace troncal ether1
/interface vlan add name=VLAN1002 vlan-id=1002 interface=ether1

# Crea subinterfaz IEEE 802.1Q con VID 1003 sobre el enlace troncal ether1
/interface vlan add name=VLAN1003 vlan-id=1003 interface=ether1

# Crea lista lógica VLANS para control de tráfico inter-VLAN
/interface list add name=VLANS

# Añade VLAN1001 a la lista VLANS
/interface list member add list=VLANS interface=VLAN1001

# Añade VLAN1002 a la lista VLANS
/interface list member add list=VLANS interface=VLAN1002

# Añade VLAN1003 a la lista VLANS
/interface list member add list=VLANS interface=VLAN1003

# Configura gateway 10.1.0.1/24 en VLAN1001
/ip address add address=10.1.0.1/24 interface=VLAN1001 comment="Gateway VLAN 1001"

# Configura gateway 10.2.0.1/24 en VLAN1002
/ip address add address=10.2.0.1/24 interface=VLAN1002 comment="Gateway VLAN 1002"

# Configura gateway 10.3.0.1/24 en VLAN1003
/ip address add address=10.3.0.1/24 interface=VLAN1003 comment="Gateway VLAN 1003"

# Define pool DHCP para la VLAN 1001
/ip pool add name=p1001 ranges=10.1.0.10-10.1.0.100

# Define pool DHCP para la VLAN 1002
/ip pool add name=p1002 ranges=10.2.0.10-10.2.0.100

# Define pool DHCP para la VLAN 1003
/ip pool add name=p1003 ranges=10.3.0.10-10.3.0.100

# Activa servidor DHCP sobre VLAN1001
/ip dhcp-server add name=dhcp1001 interface=VLAN1001 address-pool=p1001 lease-time=1d disabled=no

# Activa servidor DHCP sobre VLAN1002
/ip dhcp-server add name=dhcp1002 interface=VLAN1002 address-pool=p1002 lease-time=1d disabled=no

# Activa servidor DHCP sobre VLAN1003
/ip dhcp-server add name=dhcp1003 interface=VLAN1003 address-pool=p1003 lease-time=1d disabled=no

# Publica gateway 10.1.0.1 y DNS para clientes de VLAN 1001
/ip dhcp-server network add address=10.1.0.0/24 gateway=10.1.0.1 dns-server=8.8.8.8,1.1.1.1

# Publica gateway 10.2.0.1 y DNS para clientes de VLAN 1002
/ip dhcp-server network add address=10.2.0.0/24 gateway=10.2.0.1 dns-server=8.8.8.8,1.1.1.1

# Publica gateway 10.3.0.1 y DNS para clientes de VLAN 1003
/ip dhcp-server network add address=10.3.0.0/24 gateway=10.3.0.1 dns-server=8.8.8.8,1.1.1.1

# Habilita NAT masquerade sobre la salida WAN ether4
/ip firewall nat add chain=srcnat out-interface=ether4 action=masquerade comment="NAT WAN ether4"

# Impide que los paquetes enrutados crucen entre distintas subinterfaces de la lista VLANS
/ip firewall filter add chain=forward in-interface-list=VLANS out-interface-list=VLANS action=drop comment="Aislar VLANs"`,
  },
  sw_hap: {
    id: 'sw_hap',
    name: 'R2-VLAN-SW (hAP lite #2 · Switch/AP Capa 2)',
    role: 'hAP lite TC · ether1 Trunk · ether2/wlan1 V1001 · ether3/wlan2 V1002 · ether4/wlan3 V1003',
    winboxSteps: [
      {
        step: 'Configurar Wi-Fi Master (wlan1) y VAPs virtuales (wlan2, wlan3)',
        path: 'Wireless > pestaña Security Profiles > [+] | Wireless > WiFi Interfaces > [+] > Virtual',
        detail: '1) System > Identity: Name=R2-VLAN-SW -> OK. 2) Menú izquierdo Wireless > pestaña Security Profiles > botón [+]: Name=sec-vlan, Mode=dynamic keys, marcar WPA2 PSK, Unicast/Group Ciphers=aes ccm, WPA2 Pre-Shared Key=VlanWifi2026 -> Apply y OK. 3) Pestaña WiFi Interfaces > doble clic en wlan1: Mode=ap bridge, Band=2GHz-B/G/N, SSID=WIFI-VLAN1001, Security Profile=sec-vlan -> habilitar y pulsar OK. 4) Pulsar botón [+] > Virtual: Name=wlan2, Master Interface=wlan1, SSID=WIFI-VLAN1002, Security Profile=sec-vlan -> OK; repetir [+] > Virtual para Name=wlan3, Master Interface=wlan1, SSID=WIFI-VLAN1003, Security Profile=sec-vlan -> OK.',
        expected: 'Interfaz física wlan1 y VAPs wlan2/wlan3 habilitadas emitiendo los tres SSIDs corporativos.',
      },
      {
        step: 'Crear bridge SWITCH (filtrado apagado) y asignar PVID en Bridge > Ports',
        path: 'Bridge > pestaña Bridge > [+] (VLAN Filtering: OFF) | Bridge > pestaña Ports > [+]',
        detail: '1) Menú izquierdo Bridge > pestaña Bridge > botón [+]: Name=SWITCH y dejar casilla VLAN Filtering DESMARCADA mientras cargas los puertos -> Apply y OK. 2) Pestaña Ports > botón [+]: agregar en Bridge=SWITCH cada interfaz fijando su PVID en la pestaña VLAN: ether1 con PVID=1 (Trunk), ether2 y wlan1 con PVID=1001, ether3 y wlan2 con PVID=1002, ether4 y wlan3 con PVID=1003 -> pulsar Apply y OK en cada puerto.',
        expected: 'Los 4 puertos Ethernet y las 3 interfaces Wi-Fi aparecen con bandera S (Slave) bajo SWITCH.',
      },
      {
        step: 'Tabla Bridge > VLANs y encendido final de VLAN Filtering',
        path: 'Bridge > pestaña VLANs > [+] | Bridge > pestaña Bridge > SWITCH > pestaña VLAN',
        detail: '1) Menú izquierdo Bridge > pestaña VLANs > botón [+]: Bridge=SWITCH, VLAN IDs=1001, Tagged=ether1, Untagged=ether2,wlan1 -> OK; repetir [+] para VLAN IDs=1002 (Tagged=ether1, Untagged=ether3,wlan2) -> OK; repetir [+] para VLAN IDs=1003 (Tagged=ether1, Untagged=ether4,wlan3) -> OK. 2) Volver a pestaña Bridge > doble clic sobre SWITCH > pestaña VLAN -> marcar casilla VLAN Filtering -> pulsar Apply y OK.',
        expected: 'Conmutación 802.1Q activa en CPU entregando cada VLAN por su respectivo puerto RJ45 y SSID Wi-Fi.',
      },
    ],
    cliV6: `# R2-VLAN-SW (hAP lite #2 — Switch/AP Bridge VLAN Filtering) — RouterOS v6
# Define el nombre identificador del segundo hAP lite TC actuando como Switch/AP Capa 2
/system identity set name="R2-VLAN-SW"

# Crea el perfil de seguridad WPA2-PSK con cifrado AES-CCM compartido para las redes Wi-Fi
/interface wireless security-profiles add name=sec-vlan mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="VlanWifi2026"

# Activa la interfaz física maestra wlan1 en 2,4 GHz como AP para los clientes de la VLAN 1001
/interface wireless set [ find default-name=wlan1 ] mode=ap-bridge band=2ghz-b/g/n ssid="WIFI-VLAN1001" security-profile=sec-vlan disabled=no

# Crea el primer Virtual AP (wlan2) esclavo del radio físico wlan1 para la VLAN 1002
/interface wireless add master-interface=wlan1 name=wlan2 ssid="WIFI-VLAN1002" security-profile=sec-vlan disabled=no

# Crea el segundo Virtual AP (wlan3) esclavo del radio físico wlan1 para la VLAN 1003
/interface wireless add master-interface=wlan1 name=wlan3 ssid="WIFI-VLAN1003" security-profile=sec-vlan disabled=no

# Crea el puente lógico SWITCH con vlan-filtering=no inicialmente para evitar cortes durante el alta de puertos
/interface bridge add name=SWITCH vlan-filtering=no

# Asocia ether1 como puerto troncal (recibe tramas etiquetadas 1001, 1002 y 1003 desde R-VLAN)
/interface bridge port add bridge=SWITCH interface=ether1 pvid=1

# Asocia ether2 como puerto de acceso cableado etiquetando al ingresar tramas con PVID=1001
/interface bridge port add bridge=SWITCH interface=ether2 pvid=1001

# Asocia wlan1 al bridge etiquetando con PVID=1001 el tráfico de los móviles conectados a WIFI-VLAN1001
/interface bridge port add bridge=SWITCH interface=wlan1 pvid=1001

# Asocia ether3 como puerto de acceso cableado con PVID=1002
/interface bridge port add bridge=SWITCH interface=ether3 pvid=1002

# Asocia el VAP wlan2 con PVID=1002 para clientes conectados a WIFI-VLAN1002
/interface bridge port add bridge=SWITCH interface=wlan2 pvid=1002

# Asocia ether4 como puerto de acceso cableado con PVID=1003
/interface bridge port add bridge=SWITCH interface=ether4 pvid=1003

# Asocia el VAP wlan3 con PVID=1003 para clientes conectados a WIFI-VLAN1003
/interface bridge port add bridge=SWITCH interface=wlan3 pvid=1003

# Declara en la tabla 802.1Q que la VLAN 1001 entra tagged por ether1 y sale untagged por ether2 y wlan1
/interface bridge vlan add bridge=SWITCH tagged=ether1 untagged=ether2,wlan1 vlan-ids=1001

# Declara que la VLAN 1002 entra tagged por ether1 y sale untagged por ether3 y wlan2
/interface bridge vlan add bridge=SWITCH tagged=ether1 untagged=ether3,wlan2 vlan-ids=1002

# Declara que la VLAN 1003 entra tagged por ether1 y sale untagged por ether4 y wlan3
/interface bridge vlan add bridge=SWITCH tagged=ether1 untagged=ether4,wlan3 vlan-ids=1003

# Enciende finalmente el motor de Bridge VLAN Filtering en CPU poniendo en producción la segmentación
/interface bridge set SWITCH vlan-filtering=yes`,
    cliV7: `# R2-VLAN-SW (hAP lite #2 — Switch/AP Bridge VLAN Filtering) — RouterOS v7
# Establece el nombre del segundo hAP lite TC como switch/AP 802.1Q en RouterOS v7
/system identity set name="R2-VLAN-SW"

# Configura perfil WPA2-PSK AES-CCM para proteger los SSIDs de cada VLAN
/interface wireless security-profiles add name=sec-vlan mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="VlanWifi2026"

# Habilita wlan1 como interfaz maestra 2,4 GHz asignada al SSID WIFI-VLAN1001
/interface wireless set [ find default-name=wlan1 ] mode=ap-bridge band=2ghz-b/g/n ssid="WIFI-VLAN1001" security-profile=sec-vlan disabled=no

# Crea la interfaz virtual wlan2 dependiente de wlan1 para emitir WIFI-VLAN1002
/interface wireless add master-interface=wlan1 name=wlan2 ssid="WIFI-VLAN1002" security-profile=sec-vlan disabled=no

# Crea la interfaz virtual wlan3 dependiente de wlan1 para emitir WIFI-VLAN1003
/interface wireless add master-interface=wlan1 name=wlan3 ssid="WIFI-VLAN1003" security-profile=sec-vlan disabled=no

# Crea el puente SWITCH con filtrado VLAN temporalmente apagado
/interface bridge add name=SWITCH vlan-filtering=no

# Configura ether1 como troncal puro aceptando únicamente tramas etiquetadas 802.1Q (admit-only-vlan-tagged)
/interface bridge port add bridge=SWITCH interface=ether1 pvid=1 frame-types=admit-only-vlan-tagged

# Configura ether2 como acceso VLAN 1001 aceptando solo tramas sin etiqueta de PC-V1001
/interface bridge port add bridge=SWITCH interface=ether2 pvid=1001 frame-types=admit-only-untagged-and-priority-tagged

# Configura wlan1 con PVID 1001 dentro del puente SWITCH
/interface bridge port add bridge=SWITCH interface=wlan1 pvid=1001

# Configura ether3 como acceso VLAN 1002 aceptando solo tramas sin etiqueta de PC-V1002
/interface bridge port add bridge=SWITCH interface=ether3 pvid=1002 frame-types=admit-only-untagged-and-priority-tagged

# Configura wlan2 con PVID 1002 dentro del puente SWITCH
/interface bridge port add bridge=SWITCH interface=wlan2 pvid=1002

# Configura ether4 como acceso VLAN 1003 aceptando solo tramas sin etiqueta de PC-V1003
/interface bridge port add bridge=SWITCH interface=ether4 pvid=1003 frame-types=admit-only-untagged-and-priority-tagged

# Configura wlan3 con PVID 1003 dentro del puente SWITCH
/interface bridge port add bridge=SWITCH interface=wlan3 pvid=1003

# Registra ether1 como tagged para VIDs 1001, 1002 y 1003 (RouterOS v7 añade dinámicamente los untagged según cada PVID)
/interface bridge vlan add bridge=SWITCH tagged=ether1 vlan-ids=1001,1002,1003

# Activa Bridge VLAN Filtering habilitando el aislamiento Capa 2 entre puertos y VAPs
/interface bridge set SWITCH vlan-filtering=yes`,
  },
  pcs: {
    id: 'pcs-vlan',
    name: 'PCs y Móviles (PC-V1001, PC-V1002, PC-V1003)',
    role: 'Clientes finales en ether2/wlan1 (10.1.0.x), ether3/wlan2 (10.2.0.x) y ether4/wlan3 (10.3.0.x)',
    winboxSteps: [
      {
        step: 'Obtener dirección IP automática (DHCP) en cada puerto RJ45 o SSID Wi-Fi',
        path: 'SO Cliente: Adaptador IPv4 en DHCP | WinBox R-VLAN: IP > DHCP Server > pestaña Leases',
        detail: 'Conecta PC-V1001 en ether2 (o móvil a WIFI-VLAN1001), PC-V1002 en ether3 (o WIFI-VLAN1002) y PC-V1003 en ether4 (o WIFI-VLAN1003). En WinBox de R-VLAN abre IP > DHCP Server > pestaña Leases para verificar en qué servidor DHCP registró cada dispositivo.',
        expected: 'Tres concesiones con Status=bound en subredes distintas: 10.1.0.x/24, 10.2.0.x/24 y 10.3.0.x/24.',
      },
      {
        step: 'Validar salida a Internet y bloqueo cruzado entre VLANs',
        path: 'Terminal del cliente (ping) | WinBox R-VLAN: IP > Firewall > Filter Rules (columna Packets)',
        detail: 'Desde PC-V1001 (10.1.0.10) ejecuta ping 8.8.8.8 (debe responder) y luego ejecuta ping 10.2.0.10 y ping 10.3.0.10. Observa en R-VLAN > IP > Firewall > Filter Rules cómo sube el contador Packets/Bytes en la regla forward drop.',
        expected: 'Navegación a Internet operativa y 100% de paquetes inter-VLAN descartados por el firewall.',
      },
    ],
    cliV6: `# Verificación en consola de PC-V1001 (Windows CMD / Terminal)
# Solicita nueva concesión DHCP sobre el puerto de acceso ether2 (VLAN 1001)
ipconfig /renew

# Comprueba respuesta ICMP de su puerta de enlace dedicada en R-VLAN (10.1.0.1)
ping 10.1.0.1

# Verifica salida hacia Internet a través del NAT masquerade en ether4 de R-VLAN
ping 8.8.8.8

# Intenta alcanzar a un host de la VLAN 1002 (debe fallar con Request timed out por la regla forward drop)
ping 10.2.0.10

# Intenta alcanzar a un host de la VLAN 1003 (debe fallar igualmente confirmando aislamiento total)
ping 10.3.0.10`,
    cliV7: `# Verificación desde la terminal de R-VLAN en RouterOS v7
# Lista las IPs entregadas por los servidores dhcp1001, dhcp1002 y dhcp1003 (estado bound)
/ip dhcp-server lease print

# Muestra contadores de paquetes descartados por la regla de aislamiento inter-VLAN en chain=forward
/ip firewall filter print stats where chain=forward`,
  },
};

// ---------------------------------------------------------------------------
// Datos técnicos depurados de los 8 PDFs
// ---------------------------------------------------------------------------
const MODULES = [
  {
    id: 1,
    slug: 'fundamentos-hap-lite',
    code: 'M1',
    title: 'Primeros Pasos con MikroTik (hAP lite TC)',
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
            step: 'Acceso inicial por Capa 2 (MAC-WinBox) sin depender de IP',
            path: 'WinBox > pestaña Neighbors > clic en columna MAC Address > botón Connect',
            detail:
              'Abre WinBox, ve a la pestaña Neighbors (pulsar Refresh si no aparece), haz clic directamente sobre la dirección MAC del equipo (para que se copie en Connect To), ingresa Login: admin (Password vacío en equipo de fábrica) y pulsa Connect.',
            expected: 'Sesión WinBox abierta mostrando la MAC entre corchetes y modelo RB941-2nD en la barra superior.',
          },
          {
            step: 'Limpieza total de configuración de fábrica (No Default Configuration)',
            path: 'Menú izquierdo System > Reset Configuration',
            detail:
              'Abre System > Reset Configuration, marca las casillas No Default Configuration y Do Not Backup, pulsa el botón Reset Configuration y confirma Yes. Espera 30–45 segundos al pitido de reinicio y vuelve a conectarte por dirección MAC.',
            expected: 'Router completamente en blanco: IP > Addresses y Bridge > Bridge aparecen vacíos sin reglas ocultas.',
          },
          {
            step: 'Identidad del router, creación de bridge1 LAN y unión de puertos',
            path: 'System > Identity | Bridge > pestaña Bridge > [+] | Bridge > pestaña Ports > [+]',
            detail:
              '1) En System > Identity escribe Name=R1-hAP-lite y pulsa OK. 2) En Bridge > pestaña Bridge > botón [+] crea Name=bridge1 -> Apply y OK. 3) En pestaña Ports > botón [+] agrega uno por uno Interface=ether2, ether3, ether4 y wlan1 dentro de Bridge=bridge1 (dejando ether1 libre para WAN).',
            expected: 'Los puertos activos muestran banderas RS (Running, Slave) dentro de Bridge > Ports.',
          },
          {
            step: 'WAN (DHCP Client en ether1), LAN (IP + DHCP Setup en bridge1), DNS y NAT',
            path: 'IP > DHCP Client > [+] | IP > Addresses > [+] | IP > DHCP Server > DHCP Setup | IP > Firewall > NAT > [+]',
            detail:
              '1) IP > DHCP Client > [+]: Interface=ether1, Add Default Route=yes -> Apply y OK (verificar Status=bound). 2) IP > Addresses > [+]: Address=192.168.88.1/24 en Interface=bridge1 -> OK. 3) IP > DHCP Server > botón asistente DHCP Setup eligiendo Interface=bridge1 -> Next hasta finalizar. 4) IP > DNS: Servers=8.8.8.8,1.1.1.1, marcar Allow Remote Requests -> OK. 5) IP > Firewall > NAT > [+]: Chain=srcnat, Out. Interface=ether1, Action=masquerade -> Apply y OK.',
            expected: 'ether1 en Status=bound, ruta DAC 192.168.88.0/24 activa y clientes LAN navegando a Internet.',
          },
          {
            step: 'Configuración de Wi-Fi 2,4 GHz y perfil WPA2-PSK (AES-CCM)',
            path: 'Wireless > pestaña Security Profiles > [+] | Wireless > pestaña WiFi Interfaces > wlan1',
            detail:
              '1) En Wireless > pestaña Security Profiles > botón [+]: Name=LLAVE1, Mode=dynamic keys, marcar WPA2 PSK, Unicast/Group Ciphers=aes ccm y WPA2 Pre-Shared Key=ClaveSegura2026 -> Apply y OK. 2) En WiFi Interfaces > doble clic sobre wlan1 > pestaña Wireless: Mode=ap bridge, Band=2GHz-B/G/N, Channel Width=20MHz, Frequency=2437, SSID=MikroTik-Lab, Security Profile=LLAVE1 -> habilitar interfaz (✓) y pulsar Apply y OK.',
            expected: 'Interfaz wlan1 con bandera R (estado running ap) y móviles asociados en Wireless > Registration.',
          },
        ],
        cliV6: `# Puesta en marcha completa desde cero en hAP lite TC — RouterOS v6
# Define el nombre identificador del router visible en WinBox y terminal
/system identity set name="R1-hAP-lite"

# Crea el puente virtual Capa 2 bridge1 para unificar los puertos de la red local LAN
/interface bridge add name=bridge1

# Agrega ether2 como puerto esclavo del switch virtual bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Agrega ether3 como puerto esclavo de bridge1
/interface bridge port add bridge=bridge1 interface=ether3

# Agrega ether4 como puerto esclavo de bridge1
/interface bridge port add bridge=bridge1 interface=ether4

# Agrega la interfaz inalámbrica 2,4 GHz wlan1 dentro de la misma red local bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Asigna la dirección IP puerta de enlace 192.168.88.1/24 sobre la interfaz maestra bridge1
/ip address add address=192.168.88.1/24 interface=bridge1 comment="Gateway LAN"

# Activa cliente DHCP en ether1 (WAN) para recibir IP e instalar ruta 0.0.0.0/0 hacia el ISP
/ip dhcp-client add interface=ether1 add-default-route=yes use-peer-dns=yes disabled=no

# Crea el rango DHCP (.10 a .254) para entregar direcciones automáticas a PCs y celulares
/ip pool add name=pool-lan ranges=192.168.88.10-192.168.88.254

# Levanta el servidor DHCP sobre bridge1 vinculado al pool-lan
/ip dhcp-server add name=dhcp-lan interface=bridge1 address-pool=pool-lan lease-time=1d disabled=no

# Declara los parámetros de red enviados a los clientes DHCP: subred, gateway y DNS
/ip dhcp-server network add address=192.168.88.0/24 gateway=192.168.88.1 dns-server=192.168.88.1,8.8.8.8

# Enmascara (NAT srcnat masquerade) las IPs privadas de la LAN con la IP WAN de ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="Salida NAT WAN"

# Configura servidores DNS recursivos y habilita caché DNS local en el router
/ip dns set servers=8.8.8.8,8.8.4.4 allow-remote-requests=yes

# Crea el perfil de seguridad inalámbrica WPA2-PSK con cifrado AES-CCM por hardware
/interface wireless security-profiles add name=LLAVE1 mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="ClaveSegura2026"

# Configura y habilita wlan1 como punto de acceso (ap-bridge) en 2,4 GHz con ancho de canal 20 MHz
/interface wireless set [ find default-name=wlan1 ] mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2437 ssid="MikroTik-Lab" security-profile=LLAVE1 disabled=no`,
        cliV7: `# Puesta en marcha completa desde cero en hAP lite TC — RouterOS v7
# Establece el nombre identificador del router en RouterOS v7
/system identity set name="R1-hAP-lite"

# Crea la interfaz puente lógica bridge1 para los puertos LAN y Wi-Fi
/interface bridge add name=bridge1

# Incorpora ether2 al puente LAN bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Incorpora ether3 al puente LAN bridge1
/interface bridge port add bridge=bridge1 interface=ether3

# Incorpora ether4 al puente LAN bridge1
/interface bridge port add bridge=bridge1 interface=ether4

# Incorpora el radio Wi-Fi 2,4 GHz wlan1 al puente LAN bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Configura la IP puerta de enlace 192.168.88.1/24 sobre bridge1
/ip address add address=192.168.88.1/24 interface=bridge1 comment="Gateway LAN"

# Solicita IP WAN y ruta predeterminada automáticamente por ether1
/ip dhcp-client add interface=ether1 add-default-route=yes use-peer-dns=yes disabled=no

# Crea el pool de direcciones dinámicas para clientes cableados e inalámbricos
/ip pool add name=pool-lan ranges=192.168.88.10-192.168.88.254

# Habilita el servicio DHCP Server sobre bridge1
/ip dhcp-server add name=dhcp-lan interface=bridge1 address-pool=pool-lan lease-time=1d disabled=no

# Especifica gateway 192.168.88.1 y DNS entregados por DHCP
/ip dhcp-server network add address=192.168.88.0/24 gateway=192.168.88.1 dns-server=192.168.88.1,8.8.8.8

# Traduce direcciones privadas LAN hacia Internet saliendo por ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="Salida NAT WAN"

# Activa resolución DNS remota en el router
/ip dns set servers=8.8.8.8,8.8.4.4 allow-remote-requests=yes

# Crea perfil WPA2-PSK con cifrado AES-CCM (paquete wireless en RB941-2nD-TC)
/interface wireless security-profiles add name=LLAVE1 mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="ClaveSegura2026"

# Activa wlan1 como AP 2,4 GHz en canal 6 (2437 MHz) con SSID MikroTik-Lab
/interface wireless set [ find default-name=wlan1 ] mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2437 ssid="MikroTik-Lab" security-profile=LLAVE1 disabled=no`,
        warnings:
          'Errata depurada de los apuntes: el DHCP Client se configura en IP > DHCP Client (no en IP > DHCP Server). Asegura siempre contraseña de usuario admin desde el inicio.',
        scenarioId: 'topo-m1-hap',
        devicesConfig: [
          {
            id: 'r1',
            name: 'R1-hAP-lite (Router Borde + AP 2,4 GHz)',
            role: 'hAP lite TC · WAN ether1 (DHCP + NAT) · LAN bridge1 192.168.88.1/24',
            winboxSteps: [
              {
                step: 'Conexión por MAC-WinBox y limpieza No Default Configuration',
                path: 'WinBox > pestaña Neighbors (clic en MAC) | System > Reset Configuration',
                detail: '1) En WinBox > pestaña Neighbors haz clic sobre la MAC Address del router y pulsa Connect. 2) Ve a System > Reset Configuration, marca No Default Configuration y Do Not Backup, pulsa Reset Configuration y confirma Yes. 3) Tras reiniciar, reconecta por MAC y en System > Identity define Name=R1-hAP-lite -> OK.',
                expected: 'Router limpio sin bridges ni filtros preconfigurados e identidad R1-hAP-lite en la barra superior.',
              },
              {
                step: 'Crear bridge1 LAN y agregar puertos esclavos (ether2–ether4 y wlan1)',
                path: 'Bridge > pestaña Bridge > [+] | Bridge > pestaña Ports > [+]',
                detail: '1) Menú izquierdo Bridge > pestaña Bridge > botón [+]: Name=bridge1, Protocol Mode=rstp -> Apply y OK. 2) Pestaña Ports > botón [+]: agregar Interface=ether2 en Bridge=bridge1 -> OK; repetir [+] para ether3, ether4 y wlan1 (reservar ether1 fuera del bridge como puerto WAN).',
                expected: 'Puertos LAN en Bridge > Ports mostrando bandera S (Slave) y R (Running) al conectar cables.',
              },
              {
                step: 'Configurar Wi-Fi 2,4 GHz con perfil WPA2-PSK (AES-CCM)',
                path: 'Wireless > pestaña Security Profiles > [+] | Wireless > WiFi Interfaces > wlan1',
                detail: '1) Menú izquierdo Wireless > pestaña Security Profiles > botón [+]: Name=LLAVE1, Mode=dynamic keys, marcar WPA2 PSK, Unicast/Group Ciphers=aes ccm y WPA2 Pre-Shared Key=ClaveSegura2026 -> Apply y OK. 2) Pestaña WiFi Interfaces > doble clic en wlan1 > pestaña Wireless: Mode=ap bridge, Band=2GHz-B/G/N, Channel Width=20MHz, Frequency=2437, SSID=MikroTik-Lab, Security Profile=LLAVE1 -> habilitar (✓) y pulsar Apply y OK.',
                expected: 'Interfaz wlan1 activa con bandera R y estado running ap.',
              },
              {
                step: 'WAN (DHCP Client), LAN (192.168.88.1/24 + DHCP Setup), DNS y NAT masquerade',
                path: 'IP > DHCP Client > [+] | IP > Addresses > [+] | IP > DHCP Server > DHCP Setup | IP > Firewall > NAT > [+]',
                detail: '1) IP > DHCP Client > [+]: Interface=ether1, Add Default Route=yes -> Apply y OK (verificar Status=bound). 2) IP > Addresses > [+]: Address=192.168.88.1/24, Interface=bridge1 (nunca sobre ether2 porque es esclavo) -> OK. 3) IP > DHCP Server > botón DHCP Setup sobre bridge1 (pool .10–.254) -> Next hasta terminar. 4) IP > DNS: Servers=8.8.8.8,1.1.1.1, marcar Allow Remote Requests -> OK. 5) IP > Firewall > NAT > [+]: Chain=srcnat, Out. Interface=ether1, Action=masquerade -> Apply y OK.',
                expected: 'ether1 en Status=bound, ruta 0.0.0.0/0 con bandera ADS en negro y salida completa a Internet.',
              },
            ],
            cliV6: `# R1-hAP-lite — Configuración completa desde cero (RouterOS v6)
# Asigna el nombre identificador al router de borde
/system identity set name="R1-hAP-lite"

# Crea el puente lógico Capa 2 bridge1 para la red local
/interface bridge add name=bridge1

# Une ether2 (puerto para PC1) al puente bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Une ether3 al puente bridge1
/interface bridge port add bridge=bridge1 interface=ether3

# Une ether4 al puente bridge1
/interface bridge port add bridge=bridge1 interface=ether4

# Une la interfaz Wi-Fi 2,4 GHz wlan1 al puente bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Crea el perfil de seguridad WPA2-PSK con cifrado AES-CCM
/interface wireless security-profiles add name=LLAVE1 mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="ClaveSegura2026"

# Activa wlan1 como AP 2,4 GHz en canal 6 (2437 MHz) con SSID MikroTik-Lab
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2437 ssid="MikroTik-Lab" security-profile=LLAVE1

# Habilita DHCP Client en ether1 para recibir IP WAN y ruta 0.0.0.0/0 del ISP
/ip dhcp-client add interface=ether1 add-default-route=yes use-peer-dns=yes disabled=no

# Asigna la IP puerta de enlace 192.168.88.1/24 sobre el maestro bridge1
/ip address add address=192.168.88.1/24 interface=bridge1 comment="Gateway LAN"

# Crea el pool de direcciones dinámicas (.10 a .254) para los equipos de la LAN
/ip pool add name=pool-lan ranges=192.168.88.10-192.168.88.254

# Activa el servidor DHCP sobre bridge1 entregando concesiones de pool-lan
/ip dhcp-server add name=dhcp-lan interface=bridge1 address-pool=pool-lan lease-time=1d disabled=no

# Configura subred, gateway 192.168.88.1 y servidores DNS enviados por DHCP
/ip dhcp-server network add address=192.168.88.0/24 gateway=192.168.88.1 dns-server=192.168.88.1,8.8.8.8

# Habilita servidores DNS recursivos y caché DNS en el router
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Enmascara (NAT masquerade) las IPs privadas 192.168.88.0/24 al salir por ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="NAT WAN"`,
            cliV7: `# R1-hAP-lite — Configuración completa desde cero (RouterOS v7)
# Define la identidad del router en RouterOS v7
/system identity set name="R1-hAP-lite"

# Crea el puente Capa 2 bridge1 para unificar Ethernet LAN y Wi-Fi
/interface bridge add name=bridge1

# Agrega ether2 como puerto esclavo de bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Agrega ether3 como puerto esclavo de bridge1
/interface bridge port add bridge=bridge1 interface=ether3

# Agrega ether4 como puerto esclavo de bridge1
/interface bridge port add bridge=bridge1 interface=ether4

# Agrega wlan1 como puerto esclavo de bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Configura perfil WPA2-PSK con cifrado AES-CCM
/interface wireless security-profiles add name=LLAVE1 mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="ClaveSegura2026"

# Habilita wlan1 en modo ap-bridge sobre 2437 MHz con SSID MikroTik-Lab
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2437 ssid="MikroTik-Lab" security-profile=LLAVE1

# Solicita IP WAN y ruta por defecto automáticamente en ether1
/ip dhcp-client add interface=ether1 add-default-route=yes use-peer-dns=yes disabled=no

# Configura IP puerta de enlace 192.168.88.1/24 sobre bridge1
/ip address add address=192.168.88.1/24 interface=bridge1 comment="Gateway LAN"

# Define el rango de concesiones DHCP (.10 a .254)
/ip pool add name=pool-lan ranges=192.168.88.10-192.168.88.254

# Inicia el servidor DHCP sobre bridge1
/ip dhcp-server add name=dhcp-lan interface=bridge1 address-pool=pool-lan lease-time=1d disabled=no

# Declara gateway 192.168.88.1 y DNS para los clientes de 192.168.88.0/24
/ip dhcp-server network add address=192.168.88.0/24 gateway=192.168.88.1 dns-server=192.168.88.1,8.8.8.8

# Habilita respuestas DNS remotas para los clientes internos
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Aplica traducción NAT masquerade sobre la interfaz WAN ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="NAT WAN"`,
          },
          {
            id: 'pc1',
            name: 'PC1 (Cliente Cableado en ether2)',
            role: 'PC / Laptop · Ethernet DHCP (192.168.88.10/24 · gw 192.168.88.1)',
            winboxSteps: [
              {
                step: 'Configurar tarjeta Ethernet en DHCP y auditar concesión en WinBox',
                path: 'PC: Propiedades TCP/IPv4 (Automático) | WinBox: IP > DHCP Server > pestaña Leases',
                detail: '1) Conecta un cable UTP directo (norma T-568B) entre la tarjeta RJ45 de PC1 y el puerto ether2 del hAP lite TC. 2) En Propiedades IPv4 de la PC deja seleccionada "Obtener una dirección IP automáticamente" y pulsa Aceptar. 3) En WinBox abre IP > DHCP Server > pestaña Leases y confirma que la fila de PC1 figure con Status=bound.',
                expected: 'PC1 recibe 192.168.88.10/24, gateway 192.168.88.1, DNS 192.168.88.1 y concesión en estado bound.',
              },
            ],
            cliV6: `# Verificación en terminal de PC1 (Windows CMD)
# Muestra dirección IPv4 asignada, máscara, puerta de enlace y servidor DNS recibidos por DHCP
ipconfig /all

# Prueba conectividad Capa 3 hacia la puerta de enlace del router MikroTik (TTL=64 directo)
ping 192.168.88.1

# Comprueba salida hacia Internet atravesando el NAT masquerade de ether1
ping 8.8.8.8

# Valida que el servidor DNS caché del MikroTik resuelva nombres de dominio reales
nslookup umss.edu.bo`,
            cliV7: `# En R1-hAP-lite (RouterOS v7): comprobar concesión DHCP y resolución ARP de PC1
# Lista todas las concesiones activas entregadas por dhcp-lan verificando status=bound
/ip dhcp-server lease print

# Muestra la tabla ARP del puente bridge1 asociando la IP 192.168.88.10 con la MAC de PC1
/ip arp print where interface=bridge1`,
          },
          {
            id: 'phone',
            name: 'Móvil (Cliente Wi-Fi 2,4 GHz en wlan1)',
            role: 'Smartphone · SSID MikroTik-Lab (192.168.88.20/24 · WPA2-PSK)',
            winboxSteps: [
              {
                step: 'Asociar al SSID MikroTik-Lab e inspeccionar Registration Table',
                path: 'WinBox: Wireless > pestaña Registration | IP > DHCP Server > pestaña Leases',
                detail: '1) En el smartphone busca la red Wi-Fi 2,4 GHz "MikroTik-Lab" e ingresa la clave WPA2-PSK ClaveSegura2026. 2) En WinBox abre Wireless > pestaña Registration para inspeccionar su MAC, Signal Strength (ej. -52 dBm), Tx/Rx Rate y CCQ. 3) Revisa IP > DHCP Server > pestaña Leases para ver la IP asignada.',
                expected: 'Estación móvil registrada en Registration con buena señal, lease en estado bound y acceso a Internet.',
              },
            ],
            cliV6: `# En R1-hAP-lite (RouterOS v6): auditar estación móvil conectada a wlan1
# Muestra estadísticas detalladas RF (señal en dBm, CCQ, tasas MCS y bytes transferidos) del móvil
/interface wireless registration-table print stats

# Envía 4 paquetes ICMP al smartphone para medir latencia inalámbrica en 2,4 GHz
/ping 192.168.88.20 count=4`,
            cliV7: `# En R1-hAP-lite (RouterOS v7): verificar estación Wi-Fi y sesiones NAT activas
# Lista los dispositivos inalámbricos asociados actualmente a la interfaz wlan1
/interface wireless registration-table print

# Muestra en conntrack las conexiones activas hacia Internet originadas desde la IP del móvil
/ip firewall connection print where src-address~"192.168.88.20"`,
          },
        ],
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
            step: 'Diagnóstico activo con Ping, Traceroute y Torch en tiempo real',
            path: 'Menú izquierdo Tools > Ping | Tools > Traceroute | Tools > Torch',
            detail:
              '1) En Tools > Ping escribe Ping To=8.8.8.8 y pulsa Start para observar TTL y tiempos en ms. 2) En Tools > Traceroute ingresa Traceroute To=8.8.8.8 -> Start para listar cada router intermedio. 3) En Tools > Torch selecciona Interface=bridge1 (o ether1), marca las casillas Src. Address, Dst. Address, Port y Protocol y pulsa Start.',
            expected: 'Listado vivo de flujos IP/puertos con tasas Tx/Rx instantáneas y saltos verificados.',
          },
          {
            step: 'Check Gateway y balanceo ECMP en tabla de rutas',
            path: 'Menú izquierdo IP > Routes > botón [+] / New > pestaña General',
            detail:
              'En IP > Routes > botón [+]: ingresa Dst. Address=0.0.0.0/0, selecciona Check Gateway=ping (envía ICMP cada 10 s y tras 2 fallos seguidos = 20 s desactiva la ruta marcándola unreachable en azul). Para ECMP (Equal-Cost Multi-Path), en v6 pulsa la flecha junto a Gateway para añadir dos next-hops; en v7 crea dos rutas separadas con Distance=1.',
            expected: 'Ruta activa con bandera AS en color negro que conmuta automáticamente si cae un gateway.',
          },
          {
            step: 'Redirección de puertos (Port Forwarding / dst-nat) y Bonding',
            path: 'IP > Firewall > pestaña NAT > [+] (Chain: dstnat) | Interfaces > pestaña Bonding > [+]',
            detail:
              '1) Para publicar un servidor interno: IP > Firewall > pestaña NAT > botón [+]: pestaña General -> Chain=dstnat, In. Interface=ether1, Protocol=6 (tcp), Dst. Port=8080; pestaña Action -> Action=dst-nat, To Addresses=192.168.88.10, To Ports=80 -> Apply y OK. 2) Para unir dos cables entre dos routers: Interfaces > pestaña Bonding > [+]: Name=bonding1, Slaves=ether2,ether3, Mode=balance rr, Link Monitoring=mii -> Apply y OK.',
            expected: 'Peticiones WAN al puerto TCP 8080 redirigidas a PC1 y enlace bonding1 con bandera R.',
          },
        ],
        cliV6: `# Diagnóstico, ECMP, Port Forwarding y Bonding — RouterOS v6
# Inspecciona en tiempo real todas las conexiones IP, protocolos y puertos que cruzan por ether1
/tool torch interface=ether1 src-address=0.0.0.0/0 port=any protocol=any

# Crea una ruta predeterminada ECMP balanceando salida entre dos gateways con monitoreo ICMP cada 10 s
/ip route add dst-address=0.0.0.0/0 gateway=10.10.10.5,10.10.11.1 check-gateway=ping

# Redirige (dst-nat) conexiones entrantes por ether1 al puerto TCP 8080 hacia el servidor interno 192.168.88.10:80
/ip firewall nat add chain=dstnat in-interface=ether1 protocol=tcp dst-port=8080 action=dst-nat to-addresses=192.168.88.10 to-ports=80

# Agrupa los puertos físicos ether2 y ether3 (fuera de bridge1) en un enlace único balanceado round-robin
/interface bonding add name=bonding1 slaves=ether2,ether3 mode=balance-rr link-monitoring=mii`,
        cliV7: `# Diagnóstico, ECMP, Port Forwarding y Bonding — RouterOS v7
# Ejecuta captura de flujos en vivo sobre la interfaz WAN ether1
/tool torch interface=ether1

# Primera ruta predeterminada ECMP con distance=1 y vigilancia check-gateway=ping
/ip route add dst-address=0.0.0.0/0 gateway=10.10.10.5 check-gateway=ping distance=1

# Segunda ruta predeterminada con igual distance=1 (RouterOS v7 instala ambas activas en ECMP)
/ip route add dst-address=0.0.0.0/0 gateway=10.10.11.1 check-gateway=ping distance=1

# Publica el puerto TCP 80 del servidor interno 192.168.88.10 a través del puerto externo 8080 de ether1
/ip firewall nat add chain=dstnat in-interface=ether1 protocol=tcp dst-port=8080 action=dst-nat to-addresses=192.168.88.10 to-ports=80

# Crea interfaz agregada bonding1 sumando caudal sobre ether2 y ether3 en modo balance-rr
/interface bonding add name=bonding1 slaves=ether2,ether3 mode=balance-rr link-monitoring=mii`,
        warnings:
          'Recuerda el orden de preferencia de rutas: primero el prefijo más específico (Longest Prefix Match, p. ej. /29 gana a /26), luego menor Distancia Administrativa (Connected=0, Static=1, OSPF=110, RIP=120).',
        scenarioId: 'topo-m1-hap',
        devicesConfig: [
          {
            id: 'r1-diag',
            name: 'R1-hAP-lite (Router Borde: Rutas, dst-nat, Torch y Bonding)',
            role: 'hAP lite TC · WAN ether1 · LAN 192.168.88.1/24',
            winboxSteps: [
              {
                step: 'Monitoreo en vivo con Ping, Traceroute y Torch',
                path: 'Menú izquierdo Tools > Ping | Tools > Traceroute | Tools > Torch',
                detail: 'Abre Tools > Torch, elige Interface=ether1 (o bridge1), marca Src. Address, Dst. Address, Port y Protocol y pulsa Start para auditar qué IP interna consume ancho de banda en tiempo real.',
                expected: 'Tabla dinámica mostrando flujos TCP/UDP activos con tasas Tx Rate y Rx Rate.',
              },
              {
                step: 'Check Gateway, ECMP y Port Forwarding (dst-nat hacia PC1)',
                path: 'IP > Routes > [+] | IP > Firewall > pestaña NAT > [+] (Chain: dstnat)',
                detail: '1) En IP > Routes > doble clic en 0.0.0.0/0: selecciona Check Gateway=ping -> Apply y OK. 2) En IP > Firewall > pestaña NAT > botón [+]: General -> Chain=dstnat, In. Interface=ether1, Protocol=6 (tcp), Dst. Port=8080; Action -> Action=dst-nat, To Addresses=192.168.88.10, To Ports=80 -> Apply y OK.',
                expected: 'Ruta vigilada con bandera AS y contador Packets incrementando en la regla dstnat al recibir conexiones.',
              },
            ],
            cliV6: `# R1-hAP-lite — RouterOS v6 (Torch, Check Gateway, dst-nat y Bonding)
# Inicia inspección en tiempo real de puertos y protocolos sobre el puerto WAN ether1
/tool torch interface=ether1 port=any protocol=any

# Configura salida a Internet vigilando disponibilidad del gateway 100.64.0.1 mediante sondas ping
/ip route add dst-address=0.0.0.0/0 gateway=100.64.0.1 check-gateway=ping distance=1

# Reenvía peticiones TCP entrantes por ether1:8080 hacia el servidor web local en PC1 (192.168.88.10:80)
/ip firewall nat add chain=dstnat in-interface=ether1 protocol=tcp dst-port=8080 action=dst-nat to-addresses=192.168.88.10 to-ports=80 comment="Port Forwarding a PC1"

# Une dos puertos físicos libres (ether2 y ether3 retirados de bridge1) en un troncal balanceado con monitoreo MII
/interface bonding add name=bonding1 slaves=ether2,ether3 mode=balance-rr link-monitoring=mii`,
            cliV7: `# R1-hAP-lite — RouterOS v7 (Torch, Check Gateway, dst-nat y Bonding)
# Audita tráfico en vivo por dirección IP, protocolo y puerto sobre ether1
/tool torch interface=ether1

# Instala ruta por defecto con sondeo automático check-gateway=ping y distancia administrativa 1
/ip route add dst-address=0.0.0.0/0 gateway=100.64.0.1 check-gateway=ping distance=1

# Redirige tráfico externo TCP 8080 en ether1 hacia el puerto 80 de PC1 (192.168.88.10)
/ip firewall nat add chain=dstnat in-interface=ether1 protocol=tcp dst-port=8080 action=dst-nat to-addresses=192.168.88.10 to-ports=80 comment="Port Forwarding a PC1"

# Crea interfaz de agregación de enlaces bonding1 en modo balance-rr sobre ether2 y ether3
/interface bonding add name=bonding1 slaves=ether2,ether3 mode=balance-rr link-monitoring=mii`,
          },
          {
            id: 'pc1-srv',
            name: 'PC1 / Router Par (Servidor Interno 192.168.88.10 o Par Bonding)',
            role: 'Servidor Web/TCP interno detrás de dst-nat o segundo hAP lite en Bonding',
            winboxSteps: [
              {
                step: 'Configurar extremo receptor de Port Forwarding o Router Par de Bonding',
                path: 'PC1: Servicio TCP 80 activo | O en R2-BOND: Interfaces > pestaña Bonding > [+]',
                detail: '1) Para Port Forwarding: verifica que PC1 tenga IP fija o reserva DHCP 192.168.88.10, gateway 192.168.88.1 y el puerto TCP 80 abierto en su firewall. 2) Para Bonding entre dos MikroTik: en el segundo router retira ether2 y ether3 de cualquier bridge, ve a Interfaces > pestaña Bonding > [+]: Name=bonding1, Slaves=ether2,ether3, Mode=balance rr, Link Monitoring=mii -> Apply y OK, y asigna IP 10.99.0.2/30 sobre bonding1.',
                expected: 'Interfaz bonding1 con bandera R (Running) en ambos routers y tolerancia al corte de uno de los dos cables.',
              },
            ],
            cliV6: `# Extremo par en un segundo MikroTik (R2-BOND) — RouterOS v6
# Define el nombre identificador del router par para la prueba de agregación de enlaces
/system identity set name="R2-BOND"

# Crea la interfaz bonding1 agrupando ether2 y ether3 con el mismo modo balance-rr del primer router
/interface bonding add name=bonding1 slaves=ether2,ether3 mode=balance-rr link-monitoring=mii

# Asigna la IP par 10.99.0.2/30 sobre bonding1 (frente a 10.99.0.1/30 en R1)
/ip address add address=10.99.0.2/30 interface=bonding1`,
            cliV7: `# Extremo par en un segundo MikroTik (R2-BOND) — RouterOS v7
# Establece el nombre identificador del segundo router en RouterOS v7
/system identity set name="R2-BOND"

# Agrupa ether2 y ether3 bajo bonding1 con balanceo round-robin y detección física de enlace MII
/interface bonding add name=bonding1 slaves=ether2,ether3 mode=balance-rr link-monitoring=mii

# Configura dirección IP /30 sobre la interfaz lógica bonding1 para pruebas de Bandwidth Test
/ip address add address=10.99.0.2/30 interface=bonding1`,
          },
        ],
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
    title: 'Enrutamiento de Redes: Estático, RIP v2 y OSPF',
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
            step: 'Declarar subredes remotas (Distance 1) y rutas flotantes (Distance 2)',
            path: 'Menú izquierdo IP > Routes > botón [+] / New',
            detail:
              'En cada router del anillo (R1–R4), abre IP > Routes > botón [+]: completa Dst. Address (subred remota o 0.0.0.0/0), Gateway del camino más corto, Check Gateway=ping y Distance=1 -> Apply y OK. Pulsa [+] nuevamente para el mismo Dst. Address indicando el Gateway del sentido opuesto con Check Gateway=ping y Distance=2.',
            expected: 'Rutas principales activas con bandera AS en negro y respaldos flotantes con bandera S en espera.',
          },
          {
            step: 'Validar camino libre de bucles con Tools > Traceroute',
            path: 'Menú izquierdo Tools > Traceroute (Traceroute To: 160.160.0.65 / 8.8.8.8)',
            detail:
              'Abre Tools > Traceroute en R1, escribe Traceroute To=160.160.0.65 (LAN de R4) y pulsa Start. Corta un cable para comprobar cómo Check Gateway simple vigila solo al vecino inmediato y por qué el Ruteo Recursivo (Scope=10 / Target Scope=11) evita bucles TTL.',
            expected: 'Secuencia limpia R1 → R2 (.174) → R4 (.162) sin rebote cíclico entre dos routers.',
          },
        ],
        cliV6: `# Ejemplo en R1 (anillo VLSM 160.160.0.0) — RouterOS v6
# Ruta principal (distance=1) hacia la LAN de R4 (160.160.0.64/27) saliendo por R2 (.174)
/ip route add dst-address=160.160.0.64/27 gateway=160.160.0.174 distance=1 check-gateway=ping

# Ruta flotante de respaldo (distance=2) hacia la LAN de R4 saliendo por R3 (.170) si cae R2
/ip route add dst-address=160.160.0.64/27 gateway=160.160.0.170 distance=2 check-gateway=ping

# Ruta por defecto principal hacia Internet saliendo hacia R4 por la vía inferior (R2 .174)
/ip route add dst-address=0.0.0.0/0 gateway=160.160.0.174 distance=1 check-gateway=ping`,
        cliV7: `# Ejemplo en R1 (anillo VLSM 160.160.0.0) — RouterOS v7
# Instala ruta estática primaria hacia la LAN de R4 con sondeo ICMP activo cada 10 s
/ip route add dst-address=160.160.0.64/27 gateway=160.160.0.174 distance=1 check-gateway=ping

# Instala ruta estática flotante (distance=2) en sentido inverso del anillo hacia R3 (.170)
/ip route add dst-address=160.160.0.64/27 gateway=160.160.0.170 distance=2 check-gateway=ping

# Define salida predeterminada a Internet por el vecino inmediato R2 (.174)
/ip route add dst-address=0.0.0.0/0 gateway=160.160.0.174 distance=1 check-gateway=ping`,
        warnings:
          'No mantengas rutas estáticas activas en sentido inverso cuando pasas a enrutamiento dinámico: Distance 1 (estática) siempre gana a OSPF (110) y RIP (120).',
        scenarioId: 'topo-m2-ring',
        devicesConfig: [
          buildM2RingStaticDevice({
            id: 'r1',
            name: 'R1 (Nodo Izquierdo)',
            role: 'hAP lite TC · LAN bridge1 160.160.0.129/27 · ether3 .173/30 (→R2) · ether4 .169/30 (→R3)',
            bridgeName: 'bridge1',
            lanIpCidr: '160.160.0.129/27',
            e3Ip: '160.160.0.173',
            e3Peer: 'R2 (.174)',
            e4Ip: '160.160.0.169',
            e4Peer: 'R3 (.170)',
            isWan: false,
            routes: [
              ['160.160.0.0/26', '160.160.0.174', '160.160.0.170'],
              ['160.160.0.96/27', '160.160.0.170', '160.160.0.174'],
              ['160.160.0.64/27', '160.160.0.174', '160.160.0.170'],
              ['0.0.0.0/0', '160.160.0.174', '160.160.0.170'],
            ],
          }),
          buildM2RingStaticDevice({
            id: 'r2',
            name: 'R2 (Nodo Inferior)',
            role: 'hAP lite TC · LAN bridge2 160.160.0.1/26 · ether3 .161/30 (→R4) · ether4 .174/30 (→R1)',
            bridgeName: 'bridge2',
            lanIpCidr: '160.160.0.1/26',
            e3Ip: '160.160.0.161',
            e3Peer: 'R4 (.162)',
            e4Ip: '160.160.0.174',
            e4Peer: 'R1 (.173)',
            isWan: false,
            routes: [
              ['160.160.0.128/27', '160.160.0.173', '160.160.0.162'],
              ['160.160.0.96/27', '160.160.0.162', '160.160.0.173'],
              ['160.160.0.64/27', '160.160.0.162', '160.160.0.173'],
              ['0.0.0.0/0', '160.160.0.162', '160.160.0.173'],
            ],
          }),
          buildM2RingStaticDevice({
            id: 'r3',
            name: 'R3 (Nodo Superior)',
            role: 'hAP lite TC · LAN bridge3 160.160.0.97/27 · ether3 .170/30 (→R1) · ether4 .166/30 (→R4)',
            bridgeName: 'bridge3',
            lanIpCidr: '160.160.0.97/27',
            e3Ip: '160.160.0.170',
            e3Peer: 'R1 (.169)',
            e4Ip: '160.160.0.166',
            e4Peer: 'R4 (.165)',
            isWan: false,
            routes: [
              ['160.160.0.128/27', '160.160.0.169', '160.160.0.165'],
              ['160.160.0.0/26', '160.160.0.165', '160.160.0.169'],
              ['160.160.0.64/27', '160.160.0.165', '160.160.0.169'],
              ['0.0.0.0/0', '160.160.0.165', '160.160.0.169'],
            ],
          }),
          buildM2RingStaticDevice({
            id: 'r4',
            name: 'R4 (Borde WAN Internet)',
            role: 'hAP lite TC · WAN ether1 192.168.20.251/24 (NAT) · LAN bridge4 160.160.0.65/27 · ether3 .162/30 · ether4 .165/30',
            bridgeName: 'bridge4',
            lanIpCidr: '160.160.0.65/27',
            e3Ip: '160.160.0.162',
            e3Peer: 'R2 (.161)',
            e4Ip: '160.160.0.165',
            e4Peer: 'R3 (.166)',
            isWan: true,
            routes: [
              ['160.160.0.128/27', '160.160.0.161', '160.160.0.166'],
              ['160.160.0.0/26', '160.160.0.161', '160.160.0.166'],
              ['160.160.0.96/27', '160.160.0.166', '160.160.0.161'],
            ],
          }),
        ],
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
            step: 'Habilitar interfaces de enlace en RIP v2 (soporte Classless / VLSM)',
            path: '[v6] Routing > RIP > pestaña Interfaces > [+] | [v7] Routing > RIP > Interface Templates > New',
            detail:
              'En RouterOS v6 abre menú izquierdo Routing > RIP > pestaña Interfaces > botón [+]: elige la interfaz de enlace, selecciona Receive=v2 y Send=v2 (para transportar máscaras VLSM /26, /27, /28, /29 y /30 por multicast 224.0.0.9) y pulsa Apply y OK. En v7 crea la plantilla en Interface Templates.',
            expected: 'Adyacencias activas en Routing > RIP > Neighbors intercambiando prefijos VLSM cada 30 s.',
          },
          {
            step: 'Configurar RIP Settings (Distribute Default) y declarar Networks',
            path: '[v6] Routing > RIP > botón RIP Settings & pestaña Networks > [+] | [v7] Routing > RIP > Instances',
            detail:
              'En el router con salida WAN (R1 en triángulo o R4 en anillo): en v6 pulsa RIP Settings, marca Redistribute Connected Routes=yes, Redistribute Static Routes=yes y Distribute Default=always -> OK, y en pestaña Networks > [+] declara tus subredes conectadas. En v7 configura Redistribute=connected,static y Originate Default=always en la instancia.',
            expected: 'Los routers internos instalan automáticamente rutas con bandera DAr (Distance 120), incluyendo 0.0.0.0/0.',
          },
        ],
        cliV6: `# RouterOS v6 — RIP v2 en R4 (borde WAN del anillo 160.160.0.0)
# Habilita redistribución de subredes conectadas/estáticas e inyecta ruta 0.0.0.0/0 hacia los vecinos
/routing rip set distribute-default=always redistribute-connected=yes redistribute-static=yes

# Configura envío y recepción exclusivamente en versión 2 (soporte VLSM y multicast)
/routing rip interface add interface=ether3 receive=v2 send=v2

# Habilita también RIP v2 sobre el segundo enlace del anillo (ether4)
/routing rip interface add interface=ether4 receive=v2 send=v2

# Declara la subred LAN local /27 de R4 dentro del dominio RIP
/routing rip network add network=160.160.0.64/27

# Declara el enlace /30 hacia R2 para intercambiar anuncios RIP v2
/routing rip network add network=160.160.0.160/30

# Declara el enlace /30 hacia R3 para intercambiar anuncios RIP v2
/routing rip network add network=160.160.0.164/30`,
        cliV7: `# RouterOS v7 — Nueva arquitectura /routing/rip en R4
# Crea la instancia RIP IPv4 redistribuyendo rutas conectadas/estáticas y originando 0.0.0.0/0
/routing rip instance add name=rip-inst afi=ipv4 redistribute=connected,static originate-default=always

# Activa anuncios RIP v2 bidireccionales sobre los puertos de tránsito ether3 y ether4
/routing rip interface-template add instance=rip-inst interfaces=ether3,ether4

# Publica la LAN bridge4 en modo pasivo sin enviar paquetes de control RIP hacia los hosts finales
/routing rip interface-template add instance=rip-inst interfaces=bridge4 mode=passive`,
        warnings:
          'RIP tiene límite de 15 saltos (16 = inalcanzable) y temporizador de expiración de 180 s. Desactiva las rutas estáticas manuales a 0.0.0.0/0 en los routers internos para que usen la DAr aprendida.',
        scenarioId: 'topo-m2-triangle',
        devicesConfig: [
          buildM2RipDevice({
            id: 'r1',
            name: 'R1 (Borde WAN · Triángulo 3R)',
            role: 'hAP lite TC · WAN ether1 (NAT + Distribute Default) · LAN bridge1 192.168.100.1/28',
            bridgeName: 'bridge1',
            lanIpCidr: '192.168.100.1/28',
            isWan: true,
            links: [
              { iface: 'ether2', ip: '192.168.100.41/30', comment: 'Hacia R2 (.42)' },
              { iface: 'ether3', ip: '192.168.100.50/30', comment: 'Hacia R3 (.49)' },
            ],
            nets: ['192.168.100.0/28', '192.168.100.40/30', '192.168.100.48/30'],
          }),
          buildM2RipDevice({
            id: 'r2',
            name: 'R2 (Nodo Superior · Triángulo 3R)',
            role: 'hAP lite TC · LAN bridge2 192.168.100.17/28 · ether2 .42/30 (→R1) · ether3 .45/30 (→R3)',
            bridgeName: 'bridge2',
            lanIpCidr: '192.168.100.17/28',
            isWan: false,
            links: [
              { iface: 'ether2', ip: '192.168.100.42/30', comment: 'Hacia R1 (.41)' },
              { iface: 'ether3', ip: '192.168.100.45/30', comment: 'Hacia R3 (.46)' },
            ],
            nets: ['192.168.100.16/28', '192.168.100.40/30', '192.168.100.44/30'],
          }),
          buildM2RipDevice({
            id: 'r3',
            name: 'R3 (Nodo Inferior · Triángulo 3R)',
            role: 'hAP lite TC · LAN bridge3 192.168.100.33/29 · ether2 .49/30 (→R1) · ether3 .46/30 (→R2)',
            bridgeName: 'bridge3',
            lanIpCidr: '192.168.100.33/29',
            isWan: false,
            links: [
              { iface: 'ether2', ip: '192.168.100.49/30', comment: 'Hacia R1 (.50)' },
              { iface: 'ether3', ip: '192.168.100.46/30', comment: 'Hacia R2 (.45)' },
            ],
            nets: ['192.168.100.32/29', '192.168.100.44/30', '192.168.100.48/30'],
          }),
        ],
        devicesConfigRing: [
          buildM2RipDevice({
            id: 'r1',
            name: 'R1 (Anillo 4R · RIP v2)',
            role: 'hAP lite TC · LAN bridge1 160.160.0.129/27 · ether3 .173/30 · ether4 .169/30',
            bridgeName: 'bridge1',
            lanIpCidr: '160.160.0.129/27',
            isWan: false,
            links: [
              { iface: 'ether3', ip: '160.160.0.173/30', comment: 'Hacia R2 (.174)' },
              { iface: 'ether4', ip: '160.160.0.169/30', comment: 'Hacia R3 (.170)' },
            ],
            nets: ['160.160.0.128/27', '160.160.0.172/30', '160.160.0.168/30'],
          }),
          buildM2RipDevice({
            id: 'r2',
            name: 'R2 (Anillo 4R · RIP v2)',
            role: 'hAP lite TC · LAN bridge2 160.160.0.1/26 · ether3 .161/30 · ether4 .174/30',
            bridgeName: 'bridge2',
            lanIpCidr: '160.160.0.1/26',
            isWan: false,
            links: [
              { iface: 'ether3', ip: '160.160.0.161/30', comment: 'Hacia R4 (.162)' },
              { iface: 'ether4', ip: '160.160.0.174/30', comment: 'Hacia R1 (.173)' },
            ],
            nets: ['160.160.0.0/26', '160.160.0.160/30', '160.160.0.172/30'],
          }),
          buildM2RipDevice({
            id: 'r3',
            name: 'R3 (Anillo 4R · RIP v2)',
            role: 'hAP lite TC · LAN bridge3 160.160.0.97/27 · ether3 .170/30 · ether4 .166/30',
            bridgeName: 'bridge3',
            lanIpCidr: '160.160.0.97/27',
            isWan: false,
            links: [
              { iface: 'ether3', ip: '160.160.0.170/30', comment: 'Hacia R1 (.169)' },
              { iface: 'ether4', ip: '160.160.0.166/30', comment: 'Hacia R4 (.165)' },
            ],
            nets: ['160.160.0.96/27', '160.160.0.168/30', '160.160.0.164/30'],
          }),
          buildM2RipDevice({
            id: 'r4',
            name: 'R4 (Borde WAN · Anillo 4R RIP v2)',
            role: 'hAP lite TC · WAN ether1 192.168.20.251/24 (NAT + Default) · LAN bridge4 160.160.0.65/27',
            bridgeName: 'bridge4',
            lanIpCidr: '160.160.0.65/27',
            isWan: true,
            wanIp: '192.168.20.251/24',
            wanGw: '192.168.20.1',
            links: [
              { iface: 'ether3', ip: '160.160.0.162/30', comment: 'Hacia R2 (.161)' },
              { iface: 'ether4', ip: '160.160.0.165/30', comment: 'Hacia R3 (.166)' },
            ],
            nets: ['160.160.0.64/27', '160.160.0.160/30', '160.160.0.164/30'],
          }),
        ],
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
            step: 'Crear interfaz Loopback /32 estable como Router ID',
            path: 'Menú izquierdo Bridge > pestaña Bridge > [+] (Name: loopback) | IP > Addresses > [+]',
            detail:
              '1) En Bridge > pestaña Bridge > botón [+] crea un puente sin puertos físicos con Name=loopback -> Apply y OK. 2) En IP > Addresses > botón [+] asigna Address=30.30.0.x/32 (R1=.5, R2=.6, R3=.7, R4=.8) sobre Interface=loopback -> Apply y OK.',
            expected: 'Interfaz loopback siempre en bandera R (inmune a cortes de cables físicos) lista para Router ID.',
          },
          {
            step: 'Configurar Instancia OSPF, Área Backbone (0.0.0.0) y Redes',
            path: '[v6] Routing > OSPF > Instances / Networks | [v7] Routing > OSPF > Instances / Areas / Interface Templates',
            detail:
              'En v6: Routing > OSPF > pestaña Instances > doble clic en default -> fijar Router ID=30.30.0.x, Redistribute Connected=as type 1 (y Distribute Default=always as type 1 en R4) -> Apply y OK; en pestaña Networks > [+] declarar todas las subredes locales en Area=backbone. En v7: crear Instance (Version=2, Router ID=30.30.0.x), crear Area (Area ID=0.0.0.0) y asociar Interface Templates.',
            expected: 'Vecinos en columna State=Full dentro de Routing > OSPF > Neighbors y rutas DAo (Distance 110) en IP > Routes.',
          },
          {
            step: 'Ajustar métrica Cost y Network Type (point-to-point) para ingeniería de tráfico',
            path: '[v6] Routing > OSPF > pestaña Interfaces > [+] | [v7] Routing > OSPF > Interface Templates',
            detail:
              'En enlaces /30 entre dos routers selecciona Network Type=point to point (ptp en v7) para converger sin esperar elección DR/BDR. Eleva Cost de 10 a 50 en un enlace para observar cómo el algoritmo SPF (Dijkstra) redirige instantáneamente el tráfico por el camino de menor costo acumulado.',
            expected: 'Tools > Traceroute conmuta al instante por la ruta de menor suma de Cost sin pérdida de conectividad.',
          },
        ],
        cliV6: `# RouterOS v6 — OSPF en R4 (ASBR con salida a Internet)
# Crea un puente lógico vacío que funciona como interfaz loopback permanentemente activa
/interface bridge add name=loopback

# Asigna dirección /32 única en loopback para identificar inequívocamente a R4 en la LSDB
/ip address add address=30.30.0.8/32 interface=loopback

# Configura Router ID 30.30.0.8 en la instancia OSPF e inyecta 0.0.0.0/0 sumando costos internos (as-type-1)
/routing ospf instance set [ find default=yes ] router-id=30.30.0.8 distribute-default=always-as-type-1 redistribute-connected=as-type-1 redistribute-static=as-type-1

# Declara la loopback 30.30.0.8/32 dentro del área troncal backbone (0.0.0.0)
/routing ospf network add network=30.30.0.8/32 area=backbone

# Declara la subred LAN /27 de R4 en el área backbone
/routing ospf network add network=160.160.0.64/27 area=backbone

# Declara el enlace /30 hacia R2 en el área backbone
/routing ospf network add network=160.160.0.160/30 area=backbone

# Declara el enlace /30 hacia R3 en el área backbone
/routing ospf network add network=160.160.0.164/30 area=backbone

# Fija ether3 en modo point-to-point y eleva su costo a 15 para preferir ether4 (costo 10)
/routing ospf interface add interface=ether3 cost=15 network-type=point-to-point`,
        cliV7: `# RouterOS v7 — OSPF v2 en R4 (ASBR con salida a Internet)
# Crea interfaz loopback sin puertos físicos asociados
/interface bridge add name=loopback

# Configura IP 30.30.0.8/32 que servirá como Router ID estable del proceso OSPF
/ip address add address=30.30.0.8/32 interface=loopback

# Crea instancia OSPF v2 (IPv4) originando siempre la ruta por defecto hacia el anillo
/routing ospf instance add name=ospf-v2 version=2 router-id=30.30.0.8 originate-default=always redistribute=connected,static

# Crea el área backbone con identificador estándar 0.0.0.0 asociada a ospf-v2
/routing ospf area add name=backbone area-id=0.0.0.0 instance=ospf-v2

# Activa adyacencias punto a punto (type=ptp) sobre ether3 y ether4 con costo base 10
/routing ospf interface-template add area=backbone interfaces=ether3,ether4 cost=10 type=ptp

# Publica bridge4 y loopback en modo pasivo sin emitir paquetes Hello hacia usuarios
/routing ospf interface-template add area=backbone interfaces=bridge4,loopback passive`,
        warnings:
          'Si solo configuras 3 de los 4 routers en OSPF o dejas rutas estáticas viejas habilitadas, aparecerán asimetrías o pérdida parcial de paquetes.',
        scenarioId: 'topo-m2-ring',
        devicesConfig: [
          buildM2OspfDevice({
            id: 'r1',
            name: 'R1 (Router ID 30.30.0.5)',
            role: 'hAP lite TC · Loopback 30.30.0.5/32 · LAN 160.160.0.129/27 · ether3 .173/30 · ether4 .169/30',
            rid: '30.30.0.5',
            bridgeName: 'bridge1',
            lanIpCidr: '160.160.0.129/27',
            lanNet: '160.160.0.128/27',
            e3Ip: '160.160.0.173',
            e3Net: '160.160.0.172/30',
            e3Peer: 'R2',
            e4Ip: '160.160.0.169',
            e4Net: '160.160.0.168/30',
            e4Peer: 'R3',
            isWan: false,
          }),
          buildM2OspfDevice({
            id: 'r2',
            name: 'R2 (Router ID 30.30.0.6)',
            role: 'hAP lite TC · Loopback 30.30.0.6/32 · LAN 160.160.0.1/26 · ether3 .161/30 · ether4 .174/30',
            rid: '30.30.0.6',
            bridgeName: 'bridge2',
            lanIpCidr: '160.160.0.1/26',
            lanNet: '160.160.0.0/26',
            e3Ip: '160.160.0.161',
            e3Net: '160.160.0.160/30',
            e3Peer: 'R4',
            e4Ip: '160.160.0.174',
            e4Net: '160.160.0.172/30',
            e4Peer: 'R1',
            isWan: false,
          }),
          buildM2OspfDevice({
            id: 'r3',
            name: 'R3 (Router ID 30.30.0.7)',
            role: 'hAP lite TC · Loopback 30.30.0.7/32 · LAN 160.160.0.97/27 · ether3 .170/30 · ether4 .166/30',
            rid: '30.30.0.7',
            bridgeName: 'bridge3',
            lanIpCidr: '160.160.0.97/27',
            lanNet: '160.160.0.96/27',
            e3Ip: '160.160.0.170',
            e3Net: '160.160.0.168/30',
            e3Peer: 'R1',
            e4Ip: '160.160.0.166',
            e4Net: '160.160.0.164/30',
            e4Peer: 'R4',
            isWan: false,
          }),
          buildM2OspfDevice({
            id: 'r4',
            name: 'R4 (ASBR WAN · Router ID 30.30.0.8)',
            role: 'hAP lite TC · Loopback 30.30.0.8/32 · WAN ether1 192.168.20.251/24 (NAT + Default) · LAN 160.160.0.65/27',
            rid: '30.30.0.8',
            bridgeName: 'bridge4',
            lanIpCidr: '160.160.0.65/27',
            lanNet: '160.160.0.64/27',
            e3Ip: '160.160.0.162',
            e3Net: '160.160.0.160/30',
            e3Peer: 'R2',
            e4Ip: '160.160.0.165',
            e4Net: '160.160.0.164/30',
            e4Peer: 'R3',
            isWan: true,
          }),
        ],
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
    slug: 'vlans-router-hap-switch',
    code: 'M3',
    title: 'Segmentación con VLANs 802.1Q (Dos hAP lite TC)',
    hardware: '2 × MikroTik hAP lite TC (RB941-2nD-TC): Router Troncal + Switch/AP Capa 2',
    summary:
      'Router-on-a-stick con Interface Lists, DHCP independientes, aislamiento estricto por Firewall y distribución Capa 2 en un segundo hAP lite TC mediante Bridge VLAN Filtering y VAPs Wi-Fi.',
    accent: 'emerald',
    hardwareWarning:
      'En el hAP lite TC (SoC QCA9533 de 4 puertos Fast Ethernet), Bridge VLAN Filtering se procesa en CPU: esto permite unificar en la misma tabla 802.1Q los puertos de acceso (ether2–4) y los SSIDs virtuales (wlan1–3). Activa vlan-filtering=yes siempre en el último paso.',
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
            step: 'Crear subinterfaces VLAN 802.1Q sobre ether1 y lista VLANS',
            path: 'Menú izquierdo Interfaces > pestaña VLAN > [+] / New | Interfaces > pestaña Interface List',
            detail:
              '1) En Interfaces > pestaña VLAN > botón [+]: crea Name=VLAN1001 (VLAN ID=1001, Interface=ether1) -> Apply y OK; repite [+] para Name=VLAN1002 (VLAN ID=1002, Interface=ether1) y Name=VLAN1003 (VLAN ID=1003, Interface=ether1). 2) En pestaña Interface List > botón Lists > [+]: crea Name=VLANS -> OK, y agrega como miembros a VLAN1001, VLAN1002 y VLAN1003.',
            expected: 'Tres subinterfaces etiquetadas con bandera R (Running) asociadas al puerto troncal ether1.',
          },
          {
            step: 'Gateways /24, 3 Servidores DHCP independientes y NAT en WAN (ether4)',
            path: 'IP > Addresses > [+] | IP > DHCP Server > DHCP Setup | IP > Firewall > pestaña NAT > [+]',
            detail:
              '1) Activa IP > DHCP Client sobre Interface=ether4 (verificar Status=bound) e IP > DNS (Allow Remote Requests=yes). 2) En IP > Addresses > [+] asigna 10.1.0.1/24 a VLAN1001, 10.2.0.1/24 a VLAN1002 y 10.3.0.1/24 a VLAN1003 -> OK. 3) Ejecuta IP > DHCP Server > botón DHCP Setup sobre cada una de las tres VLANs. 4) En IP > Firewall > pestaña NAT > [+]: Chain=srcnat, Out. Interface=ether4 (WAN, NO ether1), Action=masquerade -> Apply y OK.',
            expected: 'Rutas DAC activas para las tres subredes /24 y salida a Internet operativa por ether4.',
          },
          {
            step: 'Aislamiento estricto Inter-VLAN en Firewall Filter (chain=forward)',
            path: 'Menú izquierdo IP > Firewall > pestaña Filter Rules > [+] / New',
            detail:
              'Como RouterOS enruta entre todas sus interfaces conectadas por defecto, abre IP > Firewall > pestaña Filter Rules > botón [+]: pestaña General -> Chain=forward, In. Interface List=VLANS, Out. Interface List=VLANS; pestaña Action -> Action=drop -> pulsar Apply y OK.',
            expected: 'Ping bloqueado al 100% entre VLAN 1001, 1002 y 1003 mientras cada una navega normalmente a Internet.',
          },
        ],
        cliV6: `# R-VLAN — Router Troncal 802.1Q, Interface List y Aislamiento (RouterOS v6)
# Crea la subinterfaz etiquetada 802.1Q con VID 1001 sobre el puerto troncal ether1
/interface vlan add name=VLAN1001 vlan-id=1001 interface=ether1

# Crea la subinterfaz etiquetada 802.1Q con VID 1002 sobre el puerto troncal ether1
/interface vlan add name=VLAN1002 vlan-id=1002 interface=ether1

# Crea la subinterfaz etiquetada 802.1Q con VID 1003 sobre el puerto troncal ether1
/interface vlan add name=VLAN1003 vlan-id=1003 interface=ether1

# Crea la lista lógica VLANS para agrupar todas las subinterfaces de departamentos
/interface list add name=VLANS

# Incorpora VLAN1001 dentro de la lista VLANS
/interface list member add list=VLANS interface=VLAN1001

# Incorpora VLAN1002 dentro de la lista VLANS
/interface list member add list=VLANS interface=VLAN1002

# Incorpora VLAN1003 dentro de la lista VLANS
/interface list member add list=VLANS interface=VLAN1003

# Asigna la IP puerta de enlace 10.1.0.1/24 a la subinterfaz VLAN1001
/ip address add address=10.1.0.1/24 interface=VLAN1001

# Asigna la IP puerta de enlace 10.2.0.1/24 a la subinterfaz VLAN1002
/ip address add address=10.2.0.1/24 interface=VLAN1002

# Asigna la IP puerta de enlace 10.3.0.1/24 a la subinterfaz VLAN1003
/ip address add address=10.3.0.1/24 interface=VLAN1003

# Traduce (NAT masquerade) las tres subredes privadas al salir hacia el ISP por ether4
/ip firewall nat add chain=srcnat out-interface=ether4 action=masquerade

# Descarta en chain=forward todo tráfico que intente enrutarse de una VLAN a otra dentro de la lista VLANS
/ip firewall filter add chain=forward in-interface-list=VLANS out-interface-list=VLANS action=drop comment="Aislar todas las VLANs entre si"`,
        cliV7: `# R-VLAN — Router Troncal 802.1Q, Interface List y Aislamiento (RouterOS v7)
# Crea subinterfaz 802.1Q para VLAN 1001 colgada sobre ether1
/interface vlan add name=VLAN1001 vlan-id=1001 interface=ether1

# Crea subinterfaz 802.1Q para VLAN 1002 colgada sobre ether1
/interface vlan add name=VLAN1002 vlan-id=1002 interface=ether1

# Crea subinterfaz 802.1Q para VLAN 1003 colgada sobre ether1
/interface vlan add name=VLAN1003 vlan-id=1003 interface=ether1

# Crea lista de interfaces VLANS para filtrado escalable en firewall
/interface list add name=VLANS

# Registra VLAN1001 como miembro de VLANS
/interface list member add list=VLANS interface=VLAN1001

# Registra VLAN1002 como miembro de VLANS
/interface list member add list=VLANS interface=VLAN1002

# Registra VLAN1003 como miembro de VLANS
/interface list member add list=VLANS interface=VLAN1003

# Configura IP gateway para la VLAN 1001
/ip address add address=10.1.0.1/24 interface=VLAN1001

# Configura IP gateway para la VLAN 1002
/ip address add address=10.2.0.1/24 interface=VLAN1002

# Configura IP gateway para la VLAN 1003
/ip address add address=10.3.0.1/24 interface=VLAN1003

# Enmascara la salida hacia Internet sobre el puerto WAN ether4
/ip firewall nat add chain=srcnat out-interface=ether4 action=masquerade

# Bloquea comunicación cruzada entre cualquier par de subinterfaces de la lista VLANS
/ip firewall filter add chain=forward in-interface-list=VLANS out-interface-list=VLANS action=drop comment="Aislar todas las VLANs entre si"`,
        warnings:
          'Errata depurada del PDF: en el texto del paso 5 se mencionaba Out. Interface Ether1 por error de copia; la salida real a Internet es ether4 (donde está el DHCP Client). Además, bloquear solo 1001↔1002 deja abierta la comunicación hacia 1003.',
        scenarioId: 'topo-m3-vlan',
        devicesConfig: [M3_DEVICES_SHARED.rv, M3_DEVICES_SHARED.sw_hap, M3_DEVICES_SHARED.pcs],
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
        id: 'm3-hap-bridge-vlan',
        title: 'Segundo hAP lite TC como Switch/AP Capa 2: Bridge VLAN Filtering + VAPs',
        versions: ['v6', 'v7'],
        interactiveTool: 'vlan-matrix',
        summary:
          'Configuración de los 4 puertos reales del segundo hAP lite TC (ether1 Trunk; ether2–4 Access) junto con interfaces Wi-Fi virtuales (wlan1, wlan2, wlan3) mediante Bridge VLAN Filtering.',
        winboxSteps: [
          {
            step: 'Crear VAPs Wi-Fi 2,4 GHz por cada VLAN (wlan1, wlan2, wlan3)',
            path: 'Wireless > pestaña Security Profiles > [+] | Wireless > WiFi Interfaces > [+] > Virtual',
            detail:
              '1) Crea perfil WPA2-PSK AES (sec-vlan) en Security Profiles -> Apply y OK. 2) En WiFi Interfaces > doble clic en wlan1: Mode=ap bridge, Band=2GHz-B/G/N, SSID=WIFI-VLAN1001, Security Profile=sec-vlan -> habilitar y pulsar OK. 3) Pulsa botón [+] > Virtual dos veces sobre Master Interface=wlan1 para crear Name=wlan2 (SSID=WIFI-VLAN1002) y Name=wlan3 (SSID=WIFI-VLAN1003) -> Apply y OK.',
            expected: 'Interfaz maestra wlan1 y VAPs wlan2/wlan3 activas con bandera R.',
          },
          {
            step: 'Mapear los 4 puertos Ethernet y VAPs con PVID en Bridge > Ports',
            path: 'Bridge > pestaña Bridge > [+] (Name: SWITCH, VLAN Filtering: OFF) | Bridge > pestaña Ports > [+]',
            detail:
              '1) Crea el bridge SWITCH dejando VLAN Filtering desmarcado temporalmente -> Apply y OK. 2) En pestaña Ports > botón [+] agrega a Bridge=SWITCH fijando PVID en la pestaña VLAN: ether1 (PVID=1, Trunk), ether2 y wlan1 (PVID=1001), ether3 y wlan2 (PVID=1002), y ether4 y wlan3 (PVID=1003) -> Apply y OK.',
            expected: 'Los 4 puertos RJ45 y las 3 interfaces inalámbricas muestran bandera S (Slave) con su PVID.',
          },
          {
            step: 'Declarar membresía 802.1Q en Bridge > VLANs y activar VLAN Filtering',
            path: 'Bridge > pestaña VLANs > [+] | Bridge > pestaña Bridge > SWITCH > pestaña VLAN',
            detail:
              '1) En Bridge > pestaña VLANs > botón [+] crea tres filas en Bridge=SWITCH con Tagged=ether1: VLAN IDs=1001 (Untagged=ether2,wlan1), VLAN IDs=1002 (Untagged=ether3,wlan2) y VLAN IDs=1003 (Untagged=ether4,wlan3) -> OK. 2) En pestaña Bridge > doble clic en SWITCH > pestaña VLAN -> marcar VLAN Filtering -> pulsar Apply y OK.',
            expected: 'Clientes en ether2–4 y wlan1–3 reciben concesión DHCP bound de su respectiva subred VLAN.',
          },
        ],
        cliV6: `# Segundo hAP lite TC (R2-VLAN-SW) — RouterOS v6 (Bridge VLAN Filtering + VAPs)
# Establece el nombre identificador del switch/AP Capa 2
/system identity set name="R2-VLAN-SW"

# Crea perfil WPA2-PSK AES-CCM para asegurar las tres redes inalámbricas
/interface wireless security-profiles add name=sec-vlan mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="VlanWifi2026"

# Habilita wlan1 como interfaz maestra AP en 2,4 GHz para usuarios de la VLAN 1001
/interface wireless set [ find default-name=wlan1 ] mode=ap-bridge band=2ghz-b/g/n ssid="WIFI-VLAN1001" security-profile=sec-vlan disabled=no

# Crea el Virtual AP wlan2 asociado a wlan1 para usuarios de la VLAN 1002
/interface wireless add master-interface=wlan1 name=wlan2 ssid="WIFI-VLAN1002" security-profile=sec-vlan disabled=no

# Crea el Virtual AP wlan3 asociado a wlan1 para usuarios de la VLAN 1003
/interface wireless add master-interface=wlan1 name=wlan3 ssid="WIFI-VLAN1003" security-profile=sec-vlan disabled=no

# Crea el puente SWITCH con filtrado VLAN desactivado mientras se registran puertos y tablas
/interface bridge add name=SWITCH vlan-filtering=no

# Agrega ether1 como puerto troncal hacia R-VLAN (PVID=1)
/interface bridge port add bridge=SWITCH interface=ether1 pvid=1

# Agrega ether2 como puerto de acceso asignando PVID=1001 a las tramas entrantes
/interface bridge port add bridge=SWITCH interface=ether2 pvid=1001

# Agrega wlan1 asignando PVID=1001 a los clientes Wi-Fi de WIFI-VLAN1001
/interface bridge port add bridge=SWITCH interface=wlan1 pvid=1001

# Agrega ether3 como puerto de acceso asignando PVID=1002
/interface bridge port add bridge=SWITCH interface=ether3 pvid=1002

# Agrega el VAP wlan2 asignando PVID=1002 a los clientes de WIFI-VLAN1002
/interface bridge port add bridge=SWITCH interface=wlan2 pvid=1002

# Agrega ether4 como puerto de acceso asignando PVID=1003
/interface bridge port add bridge=SWITCH interface=ether4 pvid=1003

# Agrega el VAP wlan3 asignando PVID=1003 a los clientes de WIFI-VLAN1003
/interface bridge port add bridge=SWITCH interface=wlan3 pvid=1003

# Configura VLAN 1001 saliendo etiquetada por ether1 y sin etiqueta por ether2 y wlan1
/interface bridge vlan add bridge=SWITCH tagged=ether1 untagged=ether2,wlan1 vlan-ids=1001

# Configura VLAN 1002 saliendo etiquetada por ether1 y sin etiqueta por ether3 y wlan2
/interface bridge vlan add bridge=SWITCH tagged=ether1 untagged=ether3,wlan2 vlan-ids=1002

# Configura VLAN 1003 saliendo etiquetada por ether1 y sin etiqueta por ether4 y wlan3
/interface bridge vlan add bridge=SWITCH tagged=ether1 untagged=ether4,wlan3 vlan-ids=1003

# Activa finalmente el filtrado 802.1Q en CPU sobre el puente SWITCH
/interface bridge set SWITCH vlan-filtering=yes`,
        cliV7: `# Segundo hAP lite TC (R2-VLAN-SW) — RouterOS v7 (Bridge VLAN Filtering + VAPs)
# Define identidad del segundo hAP lite TC en RouterOS v7
/system identity set name="R2-VLAN-SW"

# Crea perfil de seguridad inalámbrica WPA2-PSK AES-CCM
/interface wireless security-profiles add name=sec-vlan mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="VlanWifi2026"

# Activa radio maestro wlan1 en 2,4 GHz emitiendo SSID WIFI-VLAN1001
/interface wireless set [ find default-name=wlan1 ] mode=ap-bridge band=2ghz-b/g/n ssid="WIFI-VLAN1001" security-profile=sec-vlan disabled=no

# Crea VAP wlan2 esclavo de wlan1 emitiendo SSID WIFI-VLAN1002
/interface wireless add master-interface=wlan1 name=wlan2 ssid="WIFI-VLAN1002" security-profile=sec-vlan disabled=no

# Crea VAP wlan3 esclavo de wlan1 emitiendo SSID WIFI-VLAN1003
/interface wireless add master-interface=wlan1 name=wlan3 ssid="WIFI-VLAN1003" security-profile=sec-vlan disabled=no

# Crea puente lógico SWITCH con filtrado apagado inicialmente
/interface bridge add name=SWITCH vlan-filtering=no

# Configura ether1 como troncal estricto que solo admite tramas etiquetadas 802.1Q
/interface bridge port add bridge=SWITCH interface=ether1 pvid=1 frame-types=admit-only-vlan-tagged

# Configura ether2 como acceso PVID 1001 aceptando solo tramas sin etiquetar
/interface bridge port add bridge=SWITCH interface=ether2 pvid=1001 frame-types=admit-only-untagged-and-priority-tagged

# Asocia wlan1 con PVID 1001 dentro de SWITCH
/interface bridge port add bridge=SWITCH interface=wlan1 pvid=1001

# Configura ether3 como acceso PVID 1002 aceptando solo tramas sin etiquetar
/interface bridge port add bridge=SWITCH interface=ether3 pvid=1002 frame-types=admit-only-untagged-and-priority-tagged

# Asocia wlan2 con PVID 1002 dentro de SWITCH
/interface bridge port add bridge=SWITCH interface=wlan2 pvid=1002

# Configura ether4 como acceso PVID 1003 aceptando solo tramas sin etiquetar
/interface bridge port add bridge=SWITCH interface=ether4 pvid=1003 frame-types=admit-only-untagged-and-priority-tagged

# Asocia wlan3 con PVID 1003 dentro de SWITCH
/interface bridge port add bridge=SWITCH interface=wlan3 pvid=1003

# Declara ether1 como tagged para VIDs 1001, 1002 y 1003 (untagged se deriva dinámicamente del PVID en v7)
/interface bridge vlan add bridge=SWITCH tagged=ether1 vlan-ids=1001,1002,1003

# Enciende Bridge VLAN Filtering aplicando la segmentación Capa 2
/interface bridge set SWITCH vlan-filtering=yes`,
        warnings:
          'En el hAP lite TC (QCA9533), Bridge VLAN Filtering se procesa en CPU y es el método estándar recomendado porque permite incluir tanto los puertos físicos ether2–4 como las interfaces Wi-Fi virtuales wlan1–3. Si necesitas administrar el switch por IP dentro de la VLAN 1001, añade también SWITCH en tagged=SWITCH,ether1 y crea una subinterfaz /interface vlan sobre SWITCH.',
        scenarioId: 'topo-m3-vlan',
        devicesConfig: [M3_DEVICES_SHARED.sw_hap, M3_DEVICES_SHARED.rv, M3_DEVICES_SHARED.pcs],
        diagnostics: [
          {
            id: 'd-m3-2',
            symptom: 'La PC conectada en ether2 (o al Wi-Fi wlan1) no recibe dirección IP por DHCP de la VLAN 1001.',
            check: 'Revisar que ether1 esté en Tagged para vlan-ids=1001 en Bridge > VLANs, que ether2/wlan1 tengan PVID=1001 en Bridge > Ports y que VLAN Filtering esté en yes.',
            resolution: 'Incluir ether1 como Tagged en las VLANs 1001, 1002 y 1003 dentro de Bridge > VLANs y confirmar que el cable troncal una ether1 de ambos hAP lite TC.',
          },
        ],
      },
    ],
  },
  {
    id: 4,
    slug: 'radioenlaces-ptp-ptmp',
    code: 'M4',
    title: 'Radioenlaces 5 GHz: Punto a Punto y Multipunto',
    hardware: '2 × hAP lite TC (RB941-2nD-TC) + LDF 5 (RBLDF-5nD) + OmniTIK 5 ac',
    summary:
      'Cuatro escenarios progresivos en 5 GHz: (4.1) Enlace PtP LDF 5 sin VLANs, (4.2) Enlace PtP LDF 5 con VLAN 10 y VLAN 20, (4.3) Enlace PtMP OmniTik + LDF 5 sin VLANs, y (4.4) Enlace PtMP OmniTik + LDF 5 con VLAN 10 y VLAN 20, más laboratorio RF de Fresnel y materiales.',
    accent: 'violet',
    hardwareWarning:
      'LDF 5 incluye licencia Level 3 (admite bridge PtP 1-a-1 y station-bridge/station; no admite ap-bridge multipunto). OmniTik 5 ac incluye Level 4 para ap-bridge PtMP. Para puente L2 transparente y paso de etiquetas VLAN 802.1Q sobre Wi-Fi entre equipos MikroTik usa station-bridge (4 direcciones MAC).',
    lessons: [
      {
        id: 'm4-ptp-sin-vlan',
        title: 'Subtema 4.1: Enlace Punto a Punto (PtP) LDF 5 sin VLANs',
        versions: ['v6', 'v7'],
        summary:
          'Enlace troncal Punto a Punto en 5180 MHz (UNII-1 no-DFS, SSID ENLACE_TRONCAL) uniendo en red plana Capa 2 (10.0.0.0/24) a PROVEEDOR (.1), EMISOR LDF 5 (.2), RECEPTOR LDF 5 (.3) y ROUTER_LOCAL (.6), comparando station-bridge L2 frente a mode=station enrutado L3.',
        winboxSteps: [
          {
            step: 'PROVEEDOR (.1): WAN en ether4 + Gateway/DHCP 10.0.0.1/24 en ether1',
            path: 'IP > DHCP Client (ether4) | IP > Addresses (10.0.0.1/24 en ether1) | IP > DHCP Server',
            detail: 'Activa WAN y NAT masquerade en ether4 y entrega red plana 10.0.0.0/24 por ether1 hacia el radio EMISOR.',
            expected: 'DHCP activo en ether1 (pool 10.0.0.10–10.0.0.100) y salida NAT operativa.',
          },
        ],
        cliV6: `# Subtema 4.1 — PtP LDF 5 sin VLANs (5180 MHz · SSID ENLACE_TRONCAL · 10.0.0.0/24)
/interface wireless set [ find default-name=wlan1 ] mode=bridge frequency=5180 ssid="ENLACE_TRONCAL"`,
        cliV7: `# Subtema 4.1 — PtP LDF 5 sin VLANs en RouterOS v7 (station-bridge L2 vs mode=station L3)
/interface wireless set [ find default-name=wlan1 ] mode=station-bridge frequency=5180 ssid="ENLACE_TRONCAL"`,
        warnings:
          'Usa un canal fijo sin DFS como 5180 MHz (UNII-1) y reduce tx-power en pruebas de mesa a corta distancia para evitar saturación (> -40 dBm). Si el receptor opera con driver wifi-qcom sin station-bridge, activa el modo Capa 3 (mode=station + NAT).',
        scenarioId: 'topo-m4-ptp-sin-vlan',
        diagnostics: [
          {
            id: 'd-m4-1',
            symptom: 'RECEPTOR (.3) muestra "connected to ess" pero PC1 y PC2 detrás de ROUTER_LOCAL no obtienen IP por DHCP.',
            check: 'Verificar que wlan1 del RECEPTOR esté en mode=station-bridge (no mode=station) y que tanto wlan1 como ether1 pertenezcan a bridge1.',
            resolution: 'Cambiar wlan1 a mode=station-bridge dentro de bridge1 o conmutar al Escenario B enrutado en Capa 3 con DHCP local.',
          },
        ],
      },
      {
        id: 'm4-ptp-vlan',
        title: 'Subtema 4.2: Enlace Punto a Punto (PtP) LDF 5 con VLAN 10 y VLAN 20',
        versions: ['v6', 'v7'],
        summary:
          'Transporte transparente de etiquetas IEEE 802.1Q — VLAN 10 (10.10.0.0/24), VLAN 20 (10.20.0.0/24) y red nativa de gestión (10.0.0.0/24) — sobre el enlace PtP de 5180 MHz entre PROVEEDOR y ROUTER_LOCAL (Bridge VLAN Filtering).',
        winboxSteps: [
          {
            step: 'Troncal 802.1Q de extremo a extremo sobre PtP 5180 MHz',
            path: 'PROVEEDOR: Interfaces > VLAN (10 y 20) | ROUTER_LOCAL: Bridge > VLANs (vlan-filtering=yes)',
            detail: 'EMISOR y RECEPTOR mantienen bridge1 con VLAN Filtering desactivado para pasar intactas las tramas etiquetadas hacia ROUTER_LOCAL.',
            expected: 'PC-VLAN10 (ether2) y PC-VLAN20 (ether3) reciben sus subredes respectivas aisladas por Firewall.',
          },
        ],
        cliV6: `# Subtema 4.2 — PtP LDF 5 + Troncal VLAN 10 y VLAN 20
/interface vlan add name=VLAN10 vlan-id=10 interface=ether1
/interface vlan add name=VLAN20 vlan-id=20 interface=ether1`,
        cliV7: `# Subtema 4.2 — Bridge VLAN Filtering en ROUTER_LOCAL (RouterOS v7)
/interface bridge vlan add bridge=bridge1 tagged=ether1 vlan-ids=10,20`,
        warnings:
          'Si el LDF 5 RECEPTOR se configura en mode=station (Capa 3 de 3 MACs) en vez de mode=station-bridge, se corta el puente Capa 2 y las etiquetas VLAN 10 y VLAN 20 dejan de llegar a ROUTER_LOCAL (compruébalo activando el checkbox Modo CPE Capa 3 en el simulador).',
        scenarioId: 'topo-m4-ptp-vlan',
        diagnostics: [
          {
            id: 'd-m4-2',
            symptom: 'Responde ping a las IPs de gestión 10.0.0.2, .3 y .6, pero PC-VLAN10 y PC-VLAN20 no reciben concesión DHCP.',
            check: 'Revisar que RECEPTOR esté en station-bridge, que los radios LDF 5 tengan vlan-filtering=no y que ROUTER_LOCAL tenga ether1 como Tagged para VIDs 10 y 20.',
            resolution: 'Declarar tagged=ether1 para vlan-ids=10,20 en ROUTER_LOCAL y activar vlan-filtering=yes al final.',
          },
        ],
      },
      {
        id: 'm4-ptmp-sin-vlan',
        title: 'Subtema 4.3: Enlace Punto a Multipunto (PtMP) OmniTik + LDF 5 sin VLANs',
        versions: ['v6', 'v7'],
        summary:
          'Cadena inalámbrica de 6 equipos en red plana 10.0.0.0/24: backhaul PtP en 5180 MHz (EMISOR1 ↔ RECEPTOR1), nodo central OmniTIK 5 ac conectado en ether2 irradiando 360° en 5745 MHz (UNII-3, ap-bridge, Default Forward desactivado), CPE LDF 5 (.5) y ROUTER_LOCAL (.6) con Wi-Fi 2,4 GHz WIFI-LOCAL.',
        winboxSteps: [
          {
            step: 'OMNITIK (.4): Ingreso por ether2 + Celda PtMP 5745 MHz',
            path: 'Bridge > Ports (ether2 + wlan1) | Wireless > wlan1 (ap-bridge, 5745 MHz, Default Forward: no)',
            detail: 'Desacopla frecuencias usando 5180 MHz en el backhaul PtP y 5745 MHz en la celda PtMP del OmniTik.',
            expected: 'PC-Local (ether2) y Movil-Local (WIFI-LOCAL) navegan en 10.0.0.0/24 (o 192.168.88.0/24 en modo CPE L3).',
          },
        ],
        cliV6: `# Subtema 4.3 — OMNITIK (.4) PtMP sin VLANs en 5745 MHz con ingreso en ether2
/interface bridge port add bridge=bridge1 interface=ether2
/interface wireless set [ find default-name=wlan1 ] mode=ap-bridge frequency=5745 ssid="OMNITIK_PTMP" default-forwarding=no`,
        cliV7: `# Subtema 4.3 — Control de señal mínima y ancho de banda en OMNITIK (RouterOS v7)
/interface wireless access-list add interface=wlan1 signal-range=-78..120 authentication=yes forwarding=no
/queue simple add name="Limite-CPE2" target=10.0.0.5/32 max-limit=10M/20M`,
        warnings:
          'Conecta el cable de bajada de RECEPTOR1 (.3) al puerto ether2 del OMNITIK (.4), desmarca siempre Default Forward para aislar CPEs entre sí y evita canales DFS automáticos.',
        scenarioId: 'topo-m4-ptmp-sin-vlan',
        diagnostics: [
          {
            id: 'd-m4-3',
            symptom: 'CCQ inestable (< 75%) en la celda multipunto o degradación al interponer obstáculos metálicos.',
            check: 'Inspeccionar Wireless > Registration (RSSI entre -50 y -65 dBm, SNR > 20 dB) y alineación vertical del LDF 5.',
            resolution: 'Ajustar apuntamiento con Wireless > Align, filtrar clientes débiles en Access List (-78..120) y bajar tx-power en aula.',
          },
        ],
      },
      {
        id: 'm4-ptmp-vlan',
        title: 'Subtema 4.4: Enlace Punto a Multipunto (PtMP) OmniTik + LDF 5 con VLAN 10 y VLAN 20',
        versions: ['v6', 'v7'],
        summary:
          'Arquitectura WISP completa de 6 equipos transportando etiquetas 802.1Q a través de dos saltos RF (5180 MHz PtP + 5745 MHz PtMP) hasta ROUTER_LOCAL (.6), donde Bridge VLAN Filtering entrega VLAN 10 por cable (ether2) y VLAN 20 por Wi-Fi 2,4 GHz (wlan1).',
        winboxSteps: [
          {
            step: 'Transporte 802.1Q multi-salto y acceso local mixto (Ethernet VLAN 10 + Wi-Fi VLAN 20)',
            path: 'PROVEEDOR: VLAN10/20 en ether2 | ROUTER_LOCAL: ether1 Tagged 10,20 · ether2 PVID 10 · wlan1 PVID 20',
            detail: 'Los 4 radios intermedios (.2, .3, .4, .5) operan como puentes L2 transparentes pasando etiquetas VLAN hasta ROUTER_LOCAL.',
            expected: 'PC-VLAN10 (10.10.0.10) y Movil-VLAN20 (10.20.0.20) navegan a Internet aislados entre sí.',
          },
        ],
        cliV6: `# Subtema 4.4 — ROUTER_LOCAL (.6) desempaquetando VLAN 10 en ether2 y VLAN 20 en Wi-Fi 2,4 GHz
/interface bridge port add bridge=bridge1 interface=ether2 pvid=10
/interface bridge port add bridge=bridge1 interface=wlan1 pvid=20
/interface bridge vlan add bridge=bridge1 tagged=ether1 untagged=ether2 vlan-ids=10
/interface bridge vlan add bridge=bridge1 tagged=ether1 untagged=wlan1 vlan-ids=20`,
        cliV7: `# Subtema 4.4 — Bridge VLAN Filtering con interfaz Wi-Fi en RouterOS v7
/interface bridge vlan add bridge=bridge1 tagged=ether1 vlan-ids=10,20
/interface bridge set bridge1 vlan-filtering=yes`,
        warnings:
          'En el hAP lite TC (QCA9533), Bridge VLAN Filtering se procesa en CPU, lo cual permite asignar PVID=20 directamente a la interfaz inalámbrica wlan1 para inyectar a los clientes móviles en la VLAN 20.',
        scenarioId: 'topo-m4-ptmp-vlan',
        diagnostics: [
          {
            id: 'd-m4-4',
            symptom: 'PC-VLAN10 por cable navega bien, pero el celular conectado a WIFI-VLAN20 no recibe dirección IP 10.20.0.x.',
            check: 'Verificar en ROUTER_LOCAL que wlan1 esté dentro de Bridge > Ports con PVID=20 y que VLAN 20 tenga Tagged=ether1.',
            resolution: 'Asociar wlan1 a bridge1 con pvid=20 y confirmar que el DHCP Server de VLAN20 esté habilitado en PROVEEDOR.',
          },
        ],
      },
    ],
  },
  {
    id: 5,
    slug: 'hotspot-portal-tickets',
    code: 'M5',
    title: 'Portal Cautivo HotSpot, Tickets QR y Automatización',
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
            step: 'Bridge LAN abierto ("Cafe Gabela") y asistente HotSpot Setup',
            path: 'Wireless > wlan1 (Security Profile: default) | IP > Hotspot > pestaña Servers > botón Hotspot Setup',
            detail:
              '1) Configura bridge1 (ether2 + wlan1 con SSID="Cafe Gabela" sin contraseña WPA2 para que el cliente asocie libremente y sea interceptado por el portal) y asigna 10.50.0.1/24 a bridge1. 2) En IP > Hotspot > pestaña Servers pulsa botón Hotspot Setup: Hotspot Interface=bridge1 -> Local Address=10.50.0.1/24 (Masquerade Network=yes) -> Pool=10.50.0.10-10.50.0.254 -> Select Certificate=none -> DNS Servers=8.8.8.8 -> DNS Name=cafegabela.com -> Next hasta finalizar.',
            expected: 'Servidor hotspot1 activo sobre bridge1 y perfil hsprof1 creados sin texto en rojo.',
          },
          {
            step: 'Server Profile (DNS Name, plantilla HTML y métodos Login By)',
            path: 'Menú izquierdo Files | IP > Hotspot > pestaña Server Profiles > hsprof1',
            detail:
              '1) Arrastra tu carpeta de diseño HTML (ej. hotspotCliza) a la ventana Files de WinBox. 2) En IP > Hotspot > pestaña Server Profiles > doble clic en hsprof1: pestaña General -> verifica DNS Name=cafegabela.com y elige HTML Directory=hotspotCliza; pestaña Login -> marca HTTP CHAP y HTTP PAP, y DESMARCA Cookie y MAC -> pulsar Apply y OK.',
            expected: 'Al conectar cualquier celular se despliega automáticamente http://cafegabela.com/login.',
          },
          {
            step: 'User Profiles con Shared Users: 1 y Rate Limit dinámico',
            path: 'Menú izquierdo IP > Hotspot > pestaña User Profiles > [+] / New',
            detail:
              'En IP > Hotspot > pestaña User Profiles > botón [+]: pestaña General -> Name=1Hora, Shared Users=1 (bloquea el uso simultáneo de la misma ficha en dos equipos), Rate Limit (rx/tx)=6M/6M y Keepalive Timeout=00:02:00 -> pulsar Apply y OK.',
            expected: 'Al iniciar sesión se crea una Simple Queue dinámica 6M/6M y un segundo equipo con igual ticket es rechazado.',
          },
        ],
        cliV6: `# Configuración base de Perfil y Servidor HotSpot — RouterOS v6
# Crea el perfil del portal cautivo con dominio cafegabela.com y carpeta por defecto hotspot
# Cambia 'hotspot' por 'hotspotCliza' solo despues de subir tu carpeta HTML a Files
/ip hotspot profile add name=hsprof1 hotspot-address=10.50.0.1 dns-name="cafegabela.com" html-directory=hotspot login-by=http-chap,http-pap

# Levanta la instancia del servidor HotSpot sobre bridge1 aplicando el perfil hsprof1
/ip hotspot add name=hotspot1 interface=bridge1 profile=hsprof1 disabled=no

# Crea la categoría de fichas "1Hora" limitando a 1 dispositivo por ticket y velocidad 6 Mbps simétricos
/ip hotspot user profile add name="1Hora" shared-users=1 rate-limit="6000k/6000k" keepalive-timeout=00:02:00`,
        cliV7: `# Configuración base de Perfil y Servidor HotSpot — RouterOS v7
# Define el perfil del servidor HotSpot con DNS Name cafegabela.com y carpeta nativa hotspot
# Cambia 'hotspot' por 'hotspotCliza' solo despues de subir tu carpeta HTML a Files
/ip hotspot profile add name=hsprof1 hotspot-address=10.50.0.1 dns-name="cafegabela.com" html-directory=hotspot login-by=http-chap,http-pap

# Activa el servidor HotSpot sobre la interfaz puente bridge1
/ip hotspot add name=hotspot1 interface=bridge1 profile=hsprof1 disabled=no

# Configura perfil de usuario con restricción Shared Users=1 y límite dinámico 6000k/6000k
/ip hotspot user profile add name="1Hora" shared-users=1 rate-limit="6000k/6000k" keepalive-timeout=2m`,
        warnings:
          'Si dejas activo Cookie o MAC Cookie en Login By, los usuarios reconectarán automáticamente sin volver a ver el portal o podrán eludir controles de sesión.',
        scenarioId: 'topo-m5-hotspot',
        devicesConfig: [
          {
            id: 'hs',
            name: 'HOTSPOT (hAP lite TC · Servidor Cafe Gabela)',
            role: 'hAP lite TC · WAN ether1 (NAT) · bridge1 10.50.0.1/24 (ether2 + wlan1 SSID "Cafe Gabela") · DNS cafegabela.com',
            winboxSteps: [
              {
                step: 'WAN en ether1, Bridge LAN abierto y Wi-Fi "Cafe Gabela"',
                path: 'IP > DHCP Client | Bridge > Ports (ether2, wlan1) | Wireless > wlan1 | IP > Addresses',
                detail: '1) System > Identity: HOTSPOT -> OK. 2) IP > DHCP Client > [+]: Interface=ether1 -> OK (Status=bound) e IP > Firewall > NAT > [+]: Chain=srcnat, Out. Interface=ether1, Action=masquerade -> OK. 3) Bridge > Bridge > [+]: Name=bridge1 -> OK y en Bridge > Ports agregar ether2 y wlan1. 4) Wireless > wlan1: Mode=ap bridge, Band=2GHz-B/G/N, Frequency=2412, SSID=Cafe Gabela, Security Profile=default (abierto) -> habilitar y OK. 5) IP > Addresses > [+]: 10.50.0.1/24 en bridge1 -> OK, e IP > DNS: Servers=8.8.8.8,1.1.1.1, marcar Allow Remote Requests -> OK.',
                expected: 'wlan1 con bandera R (running ap) emitiendo "Cafe Gabela" y WAN ether1 en Status=bound.',
              },
              {
                step: 'Asistente Hotspot Setup, DNS Name cafegabela.com y plantilla HTML',
                path: 'Files (carpeta hotspot) | IP > Hotspot > botón Hotspot Setup & pestaña Server Profiles',
                detail: '1) En IP > Hotspot > pestaña Servers pulsa botón Hotspot Setup eligiendo Interface=bridge1 y DNS Name=cafegabela.com -> Next hasta finalizar. 2) Si personalizas el portal, sube la carpeta HTML en Files y selecciónala en IP > Hotspot > Server Profiles > hsprof1 > HTML Directory. 3) En pestaña Login de hsprof1 marca solo HTTP CHAP y HTTP PAP (desmarca Cookie y MAC) -> Apply y OK.',
                expected: 'Servidor hotspot1 activo en negro interceptando tráfico HTTP hacia http://cafegabela.com/login.',
              },
              {
                step: 'Perfiles de usuario con Shared Users: 1, Rate Limit y creación de ficha',
                path: 'IP > Hotspot > pestaña User Profiles > [+] | pestaña Users > [+]',
                detail: '1) Pestaña User Profiles > botón [+]: Name=1Hora, Shared Users=1, Rate Limit (rx/tx)=6M/6M, Keepalive Timeout=00:02:00 -> Apply y OK. 2) Pestaña Users > botón [+]: General -> Server=all, Name=915741, Password=927514, Profile=1Hora; pestaña Limits -> Limit Uptime=01:00:00 -> Apply y OK.',
                expected: 'Ficha 915741 lista con tope de 1 hora consumida y máximo 1 dispositivo simultáneo.',
              },
            ],
            cliV6: `# HOTSPOT (hAP lite TC — Portal Cautivo Cafe Gabela) — RouterOS v6
# Define el nombre identificador del router HotSpot
/system identity set name="HOTSPOT"

# Obtiene IP WAN y ruta 0.0.0.0/0 automática por ether1 hacia el proveedor de Internet
/ip dhcp-client add interface=ether1 add-default-route=yes use-peer-dns=yes disabled=no

# Habilita servidores DNS y caché local (indispensable para redirigir clientes a cafegabela.com)
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Crea el puente lógico bridge1 donde residirá la red del portal cautivo
/interface bridge add name=bridge1

# Incorpora ether2 (clientes cableados / PC de prueba) al puente bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Incorpora la radio 2,4 GHz wlan1 dentro del puente bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Activa wlan1 como AP abierto (sin clave WPA2) con SSID "Cafe Gabela" en canal 1 (2412 MHz)
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2412 ssid="Cafe Gabela"

# Asigna la IP puerta de enlace 10.50.0.1/24 del HotSpot sobre bridge1
/ip address add address=10.50.0.1/24 interface=bridge1 comment="Gateway HotSpot"

# Crea el pool de direcciones IP (.10 a .254) para visitantes del HotSpot
/ip pool add name=hs-pool ranges=10.50.0.10-10.50.0.254

# Habilita el servidor DHCP sobre bridge1 entregando concesiones de hs-pool
/ip dhcp-server add name=dhcp-hs interface=bridge1 address-pool=hs-pool lease-time=1h disabled=no

# Anuncia al propio router (10.50.0.1) como gateway y DNS para interceptar el portal cautivo
/ip dhcp-server network add address=10.50.0.0/24 gateway=10.50.0.1 dns-server=10.50.0.1

# Crea el perfil hsprof1 con dominio cafegabela.com y login por HTTP CHAP y HTTP PAP (útil para códigos QR)
# Cambia 'hotspot' por 'hotspotCliza' solo despues de subir tu carpeta HTML a Files
/ip hotspot profile add name=hsprof1 hotspot-address=10.50.0.1 dns-name="cafegabela.com" html-directory=hotspot login-by=http-chap,http-pap

# Activa el servicio HotSpot sobre bridge1 asociado al perfil hsprof1 y al pool hs-pool
/ip hotspot add name=hotspot1 interface=bridge1 address-pool=hs-pool profile=hsprof1 disabled=no

# Define el plan comercial "1Hora" con 1 sesión simultánea (shared-users=1) y velocidad 6M/6M
/ip hotspot user profile add name="1Hora" shared-users=1 rate-limit="6M/6M" keepalive-timeout=2m

# Crea un ticket de prueba con usuario, contraseña y límite de consumo acumulado de 1 hora
/ip hotspot user add name="915741" password="927514" profile="1Hora" limit-uptime=1h

# Enmascara (NAT masquerade) la subred 10.50.0.0/24 al salir hacia Internet por ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="NAT WAN HotSpot"`,
            cliV7: `# HOTSPOT (hAP lite TC — Portal Cautivo Cafe Gabela) — RouterOS v7
# Establece la identidad del router HotSpot en RouterOS v7
/system identity set name="HOTSPOT"

# Activa cliente DHCP en ether1 para salida hacia Internet
/ip dhcp-client add interface=ether1 add-default-route=yes use-peer-dns=yes disabled=no

# Habilita resolución DNS local requerida para interceptar y resolver cafegabela.com
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Crea la interfaz puente bridge1 para los clientes del portal cautivo
/interface bridge add name=bridge1

# Agrega ether2 como puerto esclavo de bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Agrega wlan1 como puerto esclavo de bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Configura wlan1 como punto de acceso abierto en 2,4 GHz con SSID "Cafe Gabela"
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2412 ssid="Cafe Gabela"

# Configura IP 10.50.0.1/24 sobre bridge1
/ip address add address=10.50.0.1/24 interface=bridge1 comment="Gateway HotSpot"

# Define el rango de direcciones IP para usuarios conectados al HotSpot
/ip pool add name=hs-pool ranges=10.50.0.10-10.50.0.254

# Inicia servidor DHCP sobre bridge1
/ip dhcp-server add name=dhcp-hs interface=bridge1 address-pool=hs-pool lease-time=1h disabled=no

# Declara gateway y DNS 10.50.0.1 para los clientes del HotSpot
/ip dhcp-server network add address=10.50.0.0/24 gateway=10.50.0.1 dns-server=10.50.0.1

# Crea perfil del servidor HotSpot exigiendo autenticación explícita HTTP CHAP/PAP sin cookies
# Cambia 'hotspot' por 'hotspotCliza' solo despues de subir tu carpeta HTML a Files
/ip hotspot profile add name=hsprof1 hotspot-address=10.50.0.1 dns-name="cafegabela.com" html-directory=hotspot login-by=http-chap,http-pap

# Habilita la instancia HotSpot sobre bridge1
/ip hotspot add name=hotspot1 interface=bridge1 address-pool=hs-pool profile=hsprof1 disabled=no

# Crea perfil de usuario "1Hora" restringido a 1 equipo activo y caudal máximo 6M/6M
/ip hotspot user profile add name="1Hora" shared-users=1 rate-limit="6M/6M" keepalive-timeout=2m

# Da de alta una ficha de prueba de 1 hora de duración efectiva
/ip hotspot user add name="915741" password="927514" profile="1Hora" limit-uptime=1h

# Aplica NAT masquerade sobre la salida WAN ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="NAT WAN HotSpot"`,
          },
          {
            id: 'hs-clients',
            name: 'Clientes Laptop (ether2) y Móvil Wi-Fi (wlan1)',
            role: 'Dispositivos finales · 10.50.0.10 / 10.50.0.20 · Prueba de Portal y Shared Users: 1',
            winboxSteps: [
              {
                step: 'Conexión al SSID "Cafe Gabela", login web y prueba de bloqueo simultáneo',
                path: 'Navegador: http://cafegabela.com/login | WinBox: IP > Hotspot > Active & Queues > Simple Queues',
                detail: '1) Conecta el Móvil al Wi-Fi abierto "Cafe Gabela"; en la notificación de inicio de sesión (o abriendo http://cafegabela.com/login) ingresa Usuario=915741 y Clave=927514 -> Conectar. 2) En WinBox abre IP > Hotspot > pestaña Active (verás la sesión con bandera R) y Queues > Simple Queues (verás la cola dinámica D con límite 6M/6M). 3) Desde la Laptop en ether2 intenta iniciar sesión al mismo tiempo con 915741 / 927514.',
                expected: 'El Móvil navega a 6M/6M y la Laptop recibe el rechazo "no more sessions are allowed for user 915741".',
              },
            ],
            cliV6: `# En HOTSPOT (RouterOS v6): auditar hosts conectados, sesiones autenticadas y colas dinámicas
# Lista todos los dispositivos físicos asociados al bridge1 (autenticados o aún sin login)
/ip hotspot host print

# Muestra únicamente los usuarios con ticket válido navegando activamente y su tiempo consumido
/ip hotspot active print

# Verifica las colas Simple Queues dinámicas (6M/6M) creadas automáticamente por cada login
/queue simple print where dynamic=yes`,
            cliV7: `# En HOTSPOT (RouterOS v7): auditar sesiones activas y verificar ausencia de cookies
# Lista las sesiones autenticadas en curso sobre hotspot1
/ip hotspot active print

# Comprueba que la tabla de cookies esté vacía al haber deshabilitado login-by=cookie
/ip hotspot cookie print`,
          },
        ],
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
            step: 'Habilitar API (puerto 8728) y generar lotes de fichas QR (estilo WireNext)',
            path: 'IP > Services > api (Port: 8728) | WireNext / IP > Hotspot > pestaña Users',
            detail:
              '1) En menú izquierdo IP > Services haz doble clic en api: verifica Port=8728, restringe Available From=10.50.0.0/24 y habilítalo (botón Enable ✓) -> Apply y OK. 2) Conecta el generador de tickets (ej. WireNext) a 10.50.0.1:8728 para crear lotes con URL QR http://cafegabela.com/login?username=U&password=P.',
            expected: 'Lote de tickets creado y visible instantáneamente en WinBox > IP > Hotspot > pestaña Users.',
          },
          {
            step: 'Sincronizar SNTP y automatizar limpieza: Tiempo Continuo vs. Pausado',
            path: 'System > Clock & SNTP Client | System > Scripts > [+] | System > Scheduler > [+]',
            detail:
              '1) Configura System > Clock (Time Zone Name=America/La_Paz) y activa System > SNTP Client (Enabled=yes, Primary NTP=time.google.com) -> OK. 2) En System > Scripts > botón [+] crea Name=limpiar-hotspot-expirados marcando Policy=read,write,policy,test -> OK. 3) En System > Scheduler > botón [+] crea Name=cron-limpieza-hotspot, Interval=00:01:00 y On Event=/system script run limpiar-hotspot-expirados -> Apply y OK.',
            expected: 'Contador Run Count incrementando cada minuto en Scheduler y fichas agotadas eliminadas de Users.',
          },
        ],
        cliV6: `# Automatización de limpieza de fichas HotSpot expiradas — RouterOS v6
# Sincroniza zona horaria de Bolivia para registros exactos de expiración
/system clock set time-zone-name=America/La_Paz

# Habilita cliente NTP porque el hAP lite TC carece de pila interna de reloj RTC
/system ntp client set enabled=yes server-dns-names=time.google.com,pool.ntp.org

# Crea en una línea el script que expulsa de Active y borra de Users toda ficha cuyo uptime alcanzó limit-uptime
/system script add name="limpiar-hotspot-expirados" policy=read,write,policy,test source={ :foreach u in=[/ip hotspot user find] do={ :local n [/ip hotspot user get $u name]; :local l [/ip hotspot user get $u limit-uptime]; :local p [/ip hotspot user get $u uptime]; :if ([:len $l] > 0 && $p >= $l) do={ /ip hotspot active remove [find user=$n]; /ip hotspot user remove $u; :log info ("HotSpot expirado: " . $n) } } }

# Programa la tarea periódica en Scheduler para ejecutar el script limpiador cada 1 minuto
/system scheduler add name="cron-limpieza-hotspot" interval=1m on-event="/system script run limpiar-hotspot-expirados"`,
        cliV7: `# Automatización de limpieza de fichas HotSpot expiradas — RouterOS v7
# Define la zona horaria local America/La_Paz en el reloj del sistema
/system clock set time-zone-name=America/La_Paz

# Activa sincronización NTP en RouterOS v7 usando el parámetro unificado servers
/system ntp client set enabled=yes servers=time.google.com,pool.ntp.org

# Crea el script automatizado con permisos read,write,policy,test requeridos por el Scheduler en v7
/system script add name="limpiar-hotspot-expirados" policy=read,write,policy,test source={ :foreach u in=[/ip hotspot user find] do={ :local n [/ip hotspot user get $u name]; :local l [/ip hotspot user get $u limit-uptime]; :local p [/ip hotspot user get $u uptime]; :if ([:len $l] > 0 && $p >= $l) do={ /ip hotspot active remove [find user=$n]; /ip hotspot user remove $u; :log info ("HotSpot expirado: " . $n) } } }

# Ejecuta automáticamente el script cada 1 minuto para dar de baja tickets consumidos
/system scheduler add name="cron-limpieza-hotspot" interval=1m on-event="/system script run limpiar-hotspot-expirados"`,
        warnings:
          'Para que los cálculos de expiración continua funcionen correctamente al cambiar de día o mes, configura System > Clock / SNTP Client en el router.',
        scenarioId: 'topo-m5-hotspot',
        devicesConfig: [
          {
            id: 'hs-auto',
            name: 'HOTSPOT (hAP lite TC · SNTP, API 8728, Scripts y Scheduler)',
            role: 'hAP lite TC · Sincronización NTP + API segura + Limpieza automática de fichas',
            winboxSteps: [
              {
                step: 'Sincronizar fecha/hora real (Clock + SNTP Client) y asegurar API 8728',
                path: 'System > Clock | System > SNTP Client (o NTP Client en v7) | IP > Services > api',
                detail: '1) Menú izquierdo System > Clock: Time Zone Name=America/La_Paz -> Apply y OK. 2) System > SNTP Client (NTP Client en v7): marcar Enabled, ingresar time.google.com y pool.ntp.org -> Apply y OK (verificar estado synchronized). 3) Menú izquierdo IP > Services > doble clic en api: Port=8728, Available From=10.50.0.0/24, habilitar -> Apply y OK.',
                expected: 'Hora sincronizada automáticamente tras cortes eléctricos y API 8728 blindada solo para la LAN.',
              },
              {
                step: 'Crear Script limpiador y tarea periódica en System > Scheduler',
                path: 'Menú izquierdo System > Scripts > [+] | System > Scheduler > [+] | Log',
                detail: '1) En System > Scripts > botón [+]: Name=limpiar-hotspot-expirados, marcar casillas Policy: read, write, policy, test, pegar el código en Source -> Apply y OK (pulsar Run Script para probar). 2) En System > Scheduler > botón [+]: Name=cron-limpieza-hotspot, Start Time=startup, Interval=00:01:00, On Event=/system script run limpiar-hotspot-expirados -> Apply y OK.',
                expected: 'Run Count aumentando cada 60 s y mensaje "HotSpot: ficha agotada eliminada" visible en Log.',
              },
            ],
            cliV6: `# HOTSPOT — RouterOS v6 (SNTP Client, API 8728, Script y Scheduler)
# Ajusta la zona horaria oficial de Bolivia (UTC-4) en el reloj del router
/system clock set time-zone-name=America/La_Paz

# Habilita el cliente SNTP apuntando a servidores públicos para mantener fecha/hora exacta tras reinicios
/system ntp client set enabled=yes server-dns-names=time.google.com,pool.ntp.org

# Habilita el puerto API TCP 8728 restringiendo conexiones exclusivamente a la subred local 10.50.0.0/24
/ip service set api disabled=no port=8728 address=10.50.0.0/24

# Registra el script que recorre todos los usuarios HotSpot y elimina aquellos cuyo uptime alcanzó limit-uptime
/system script add name="limpiar-hotspot-expirados" policy=read,write,policy,test source={ :foreach u in=[/ip hotspot user find] do={ :local uname [/ip hotspot user get $u name]; :local lim [/ip hotspot user get $u limit-uptime]; :local up [/ip hotspot user get $u uptime]; :if ([:len $lim] > 0 && $up >= $lim) do={ /ip hotspot active remove [find user=$uname]; /ip hotspot user remove $u; :log info ("HotSpot: ficha agotada eliminada -> " . $uname) } } }

# Crea la tarea programada en Scheduler para ejecutar limpiar-hotspot-expirados cada 1 minuto
/system scheduler add name="cron-limpieza-hotspot" interval=1m on-event="/system script run limpiar-hotspot-expirados"`,
            cliV7: `# HOTSPOT — RouterOS v7 (NTP Client unificado, API 8728, Script y Scheduler)
# Configura la zona horaria America/La_Paz en RouterOS v7
/system clock set time-zone-name=America/La_Paz

# Activa el cliente NTP integrado en RouterOS v7 especificando la lista servers
/system ntp client set enabled=yes servers=time.google.com,pool.ntp.org

# Activa el servicio API en puerto 8728 permitiendo acceso solo desde 10.50.0.0/24
/ip service set api disabled=no port=8728 address=10.50.0.0/24

# Crea el script limpiador otorgando políticas read,write,policy,test para lectura y baja de usuarios
/system script add name="limpiar-hotspot-expirados" policy=read,write,policy,test source={ :foreach u in=[/ip hotspot user find] do={ :local uname [/ip hotspot user get $u name]; :local lim [/ip hotspot user get $u limit-uptime]; :local up [/ip hotspot user get $u uptime]; :if ([:len $lim] > 0 && $up >= $lim) do={ /ip hotspot active remove [find user=$uname]; /ip hotspot user remove $u; :log info ("HotSpot: ficha agotada eliminada -> " . $uname) } } }

# Programa el Scheduler cada 1 minuto para desconectar y limpiar fichas expiradas sin intervención manual
/system scheduler add name="cron-limpieza-hotspot" interval=1m on-event="/system script run limpiar-hotspot-expirados"`,
          },
          {
            id: 'pc-wirenext',
            name: 'PC Administradora (WireNext / Generador QR) y Móvil',
            role: 'PC de gestión en 10.50.0.10 (IP Binding bypassed) + Móvil lector de QR',
            winboxSteps: [
              {
                step: 'Eximir PC Administradora (IP Bindings) y generar lotes de fichas QR',
                path: 'IP > Hotspot > pestaña IP Bindings > [+] (Type: bypassed) | WireNext / Generador QR',
                detail: '1) En IP > Hotspot > pestaña IP Bindings > botón [+]: Address=10.50.0.10 (IP de la PC Administradora), Server=hotspot1, Type=bypassed -> Apply y OK (la fila mostrará bandera P de bypassed). 2) Abre WireNext (o el generador QR inferior), conecta a 10.50.0.1 puerto 8728, genera el lote con URL http://cafegabela.com/login?username=U&password=P y escanea un QR desde la cámara del celular.',
                expected: 'PC Administradora con bandera P en IP Bindings y auto-login instantáneo al escanear el QR en el móvil.',
              },
            ],
            cliV6: `# En HOTSPOT (RouterOS v6): eximir PC Administradora y generar lote rápido de 5 fichas por CLI
# Exime a la PC Administradora (10.50.0.10) del portal cautivo mediante IP Binding bypassed
/ip hotspot ip-binding add address=10.50.0.10 type=bypassed comment="PC Admin WireNext"

# Genera en un bucle automático 5 tickets numerados (ficha1..ficha5) asignados al perfil 1Hora
:for i from=1 to=5 do={ /ip hotspot user add name=("ficha" . $i) password=("clave" . $i . "26") profile="1Hora" limit-uptime=1h }

# Lista la tabla de usuarios confirmando la creación del lote de fichas
/ip hotspot user print`,
            cliV7: `# En HOTSPOT (RouterOS v7): auditar fichas creadas por API/CLI y estado del Scheduler
# Exime la IP 10.50.0.10 de la PC Administradora para que acceda a Internet y API sin portal cautivo
/ip hotspot ip-binding add address=10.50.0.10 type=bypassed comment="PC Admin WireNext"

# Muestra el detalle de cada usuario HotSpot (perfil, limit-uptime y tiempo uptime consumido)
/ip hotspot user print detail

# Verifica el contador run-count y la próxima ejecución programada del Scheduler limpiador
/system scheduler print`,
          },
        ],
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
  {
    id: 6,
    slug: 'voip-virtualbox-issabel-linphone',
    code: 'M6',
    title: 'Telefonía Voz sobre IP (VoIP) con Issabel y Linphone',
    hardware: 'Router-Lab (hAP lite TC) + PC VirtualBox (VM Linux/Issabel PBX) + PC y Móviles con Linphone',
    summary:
      'Implementación completa de telefonía IP sobre red MikroTik 192.168.10.0/24: Máquina Virtual en Modo Puente (Bridged), instalación de Linux/Ubuntu e Issabel PBX, direccionamiento estático con nmtui/netplan, extensiones SIP (100–102), códecs RTP y llamadas de voz/video en Linphone.',
    accent: 'cyan',
    hardwareWarning:
      'En VirtualBox es obligatorio cambiar el Adaptador 1 de NAT a Adaptador Puente (Bridged Adapter) con Modo Promiscuo: Permitir todo sobre la interfaz Ethernet conectada al MikroTik; de lo contrario los teléfonos Wi-Fi no alcanzarán el puerto SIP UDP 5060 de la central.',
    lessons: [
      {
        id: 'm6-virtualbox-issabel',
        title: 'Red Base MikroTik, Máquina Virtual en Modo Puente e Instalación de Linux / Issabel PBX',
        versions: ['v6', 'v7'],
        summary:
          'Puesta en marcha de Router-Lab (hAP lite TC en 192.168.10.1/24 con Wi-Fi VOIP-LAB), creación de la VM en VirtualBox en Adaptador Puente, instalación de Linux/Ubuntu o ISO Issabel 4 y fijación de IP estática 192.168.10.10/24 con nmtui / netplan.',
        winboxSteps: [
          {
            step: '1. Crear bridge1 LAN (ether2, ether3 y wlan1 VOIP-LAB) en Router-Lab',
            path: 'Bridge > Bridge > [+] (bridge1) | Bridge > Ports (ether2, ether3, wlan1) | Wireless > wlan1',
            detail:
              'En el hAP lite TC crea bridge1 y asocia ether2 (hacia la PC anfitriona de VirtualBox), ether3 (laptop Linphone) y wlan1 (2,4 GHz ap-bridge, SSID: VOIP-LAB, WPA2-PSK AES). Deja ether1 libre como puerto WAN.',
            expected: 'La VM en Modo Puente, la laptop cableada y los celulares Wi-Fi comparten el mismo dominio Capa 2.',
          },
          {
            step: '2. Asignar 192.168.10.1/24, DHCP Server (.20–.150) y salida WAN con NAT',
            path: 'IP > Addresses (192.168.10.1/24) | IP > DHCP Server > DHCP Setup | IP > Firewall > NAT',
            detail:
              'Asigna 192.168.10.1/24 a bridge1 y ejecuta DHCP Setup con pool 192.168.10.20-192.168.10.150 (reservando .2 a .19 para la IP estática 192.168.10.10 de Issabel PBX). Activa DHCP Client y NAT masquerade sobre ether1.',
            expected: 'Salida a Internet activa para actualizaciones apt/yum y rango libre para la central 192.168.10.10.',
          },
          {
            step: '3. Configurar VirtualBox en Adaptador Puente y fijar 192.168.10.10/24 en Linux',
            path: 'VirtualBox: Configuración > Red > Adaptador Puente | Linux root: nmtui / netplan',
            detail:
              'Configura Adaptador 1 en Bridged Adapter (Permitir todo) sobre la tarjeta RJ45 conectada a ether2, instala Issabel 4 / Ubuntu y asigna 192.168.10.10/24 (gateway 192.168.10.1) verificando ping desde Router-Lab.',
            expected: 'Ping exitoso desde Router-Lab y laptops hacia 192.168.10.10 con Asterisk escuchando en UDP 5060.',
          },
        ],
        cliV6: `# Router-Lab (hAP lite TC · RouterOS v6) — Red Base 192.168.10.0/24 para Central VoIP
# Define el nombre identificador del router del laboratorio de telefonía IP
/system identity set name="Router-Lab"

# Crea el puente Capa 2 bridge1 para comunicar directamente la VM Bridged, PCs y celulares Wi-Fi
/interface bridge add name=bridge1 protocol-mode=rstp

# Une ether2 (donde se conecta la PC anfitriona con VirtualBox e Issabel PBX .10) a bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Une ether3 (donde se conecta la laptop cliente con Linphone Ext. 100) a bridge1
/interface bridge port add bridge=bridge1 interface=ether3

# Une la interfaz inalámbrica wlan1 (smartphones con Linphone Ext. 101 y 102) a bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Crea el perfil de seguridad WPA2-PSK con cifrado AES-CCM para el Wi-Fi del laboratorio
/interface wireless security-profiles add name=clave-voip mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="VoipUMSS2026"

# Activa el punto de acceso 2,4 GHz en canal 1 (2412 MHz) con SSID VOIP-LAB
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2412 ssid="VOIP-LAB" security-profile=clave-voip

# Obtiene IP WAN, DNS y ruta predeterminada automáticamente en ether1
/ip dhcp-client add interface=ether1 add-default-route=yes use-peer-dns=yes disabled=no

# Habilita caché DNS local para resolución rápida de repositorios Linux
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Configura la puerta de enlace 192.168.10.1/24 sobre bridge1
/ip address add address=192.168.10.1/24 interface=bridge1 comment="Gateway LAN VoIP"

# Define el pool DHCP (.20 a .150) reservando .10 libre para la IP estática de Issabel PBX
/ip pool add name=pool-voip ranges=192.168.10.20-192.168.10.150

# Levanta el servidor DHCP sobre bridge1 entregando concesiones a laptops y móviles
/ip dhcp-server add name=dhcp-voip interface=bridge1 address-pool=pool-voip lease-time=1d disabled=no

# Declara parámetros de red 192.168.10.0/24 enviados a los clientes DHCP
/ip dhcp-server network add address=192.168.10.0/24 gateway=192.168.10.1 dns-server=192.168.10.1,8.8.8.8

# Enmascara (NAT masquerade) la red 192.168.10.0/24 al salir hacia Internet por ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="Salida WAN VoIP"`,
        cliV7: `# Router-Lab (hAP lite TC · RouterOS v7) — Red Base 192.168.10.0/24 para Central VoIP
# Establece el nombre identificador del router en RouterOS v7
/system identity set name="Router-Lab"

# Crea el puente lógico bridge1 con RSTP habilitado
/interface bridge add name=bridge1 protocol-mode=rstp

# Incorpora ether2 (PC con VirtualBox Bridged · VM Issabel 192.168.10.10) a bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Incorpora ether3 (PC-Linphone 192.168.10.20 · Ext. 100) a bridge1
/interface bridge port add bridge=bridge1 interface=ether3

# Incorpora wlan1 (Móviles Wi-Fi 192.168.10.30+ · Ext. 101/102) a bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Configura seguridad inalámbrica WPA2-PSK AES-CCM
/interface wireless security-profiles add name=clave-voip mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="VoipUMSS2026"

# Habilita wlan1 como AP 2,4 GHz con SSID VOIP-LAB
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2412 ssid="VOIP-LAB" security-profile=clave-voip

# Solicita IP WAN y ruta 0.0.0.0/0 automática por ether1
/ip dhcp-client add interface=ether1 add-default-route=yes use-peer-dns=yes disabled=no

# Configura servidores DNS recursivos
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Asigna IP 192.168.10.1/24 a la interfaz maestra bridge1
/ip address add address=192.168.10.1/24 interface=bridge1 comment="Gateway LAN VoIP"

# Crea el rango DHCP dejando .2–.19 libres para servidores fijos como Issabel (.10)
/ip pool add name=pool-voip ranges=192.168.10.20-192.168.10.150

# Activa DHCP Server sobre bridge1
/ip dhcp-server add name=dhcp-voip interface=bridge1 address-pool=pool-voip lease-time=1d disabled=no

# Especifica gateway 192.168.10.1 y DNS para la subred VoIP
/ip dhcp-server network add address=192.168.10.0/24 gateway=192.168.10.1 dns-server=192.168.10.1,8.8.8.8

# Aplica traducción NAT masquerade sobre ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="Salida WAN VoIP"`,
        warnings:
          'Nunca asignes la IP fija 192.168.10.10 dentro del rango dinámico del DHCP Pool (.20–.150) para evitar colisiones ARP, y desactiva SIP ALG (/ip firewall service-port disable sip) si el tráfico SIP cruza NAT.',
        scenarioId: 'topo-m6-voip',
        devicesConfig: [
          {
            id: 'rlab',
            name: 'Router-Lab (hAP lite TC)',
            role: 'Gateway 192.168.10.1/24 · DHCP (.20–.150) · Wi-Fi VOIP-LAB',
            winboxSteps: [
              {
                step: 'Unir ether2 (VM PBX), ether3 (PC) y wlan1 (VOIP-LAB) en bridge1',
                path: 'Bridge > Ports | Wireless > Security Profiles & wlan1 (SSID: VOIP-LAB)',
                detail: 'Configura wlan1 en ap-bridge 2,4 GHz WPA2-PSK AES y agrúpala con ether2 y ether3 dentro de bridge1.',
                expected: 'Puertos con banderas RS comunicando en Capa 2 a la central y los softphones.',
              },
              {
                step: 'Configurar IP 192.168.10.1/24, DHCP Setup (.20–.150) y WAN con NAT',
                path: 'IP > Addresses | IP > DHCP Server > DHCP Setup | IP > Firewall > NAT',
                detail: 'Reserva libres .2–.19 para la IP fija 192.168.10.10 de Issabel y activa masquerade en ether1.',
                expected: 'Conectividad LAN e Internet lista para toda la topología VoIP.',
              },
            ],
            cliV6: `# Router-Lab (192.168.10.1/24) — Configuración completa en RouterOS v6
# Define identidad del router MikroTik
/system identity set name="Router-Lab"
# Crea bridge1 para la LAN de voz y datos
/interface bridge add name=bridge1 protocol-mode=rstp
# Asocia ether2 (PC con VirtualBox Bridged) a bridge1
/interface bridge port add bridge=bridge1 interface=ether2
# Asocia ether3 (Laptop Linphone Ext. 100) a bridge1
/interface bridge port add bridge=bridge1 interface=ether3
# Asocia wlan1 (Celulares Wi-Fi Ext. 101 y 102) a bridge1
/interface bridge port add bridge=bridge1 interface=wlan1
# Crea perfil WPA2-PSK AES-CCM para el Wi-Fi VOIP-LAB
/interface wireless security-profiles add name=clave-voip mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="VoipUMSS2026"
# Habilita el AP 2,4 GHz en wlan1
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2412 ssid="VOIP-LAB" security-profile=clave-voip
# Activa cliente DHCP en puerto WAN ether1
/ip dhcp-client add interface=ether1 add-default-route=yes use-peer-dns=yes disabled=no
# Asigna IP 192.168.10.1/24 a bridge1
/ip address add address=192.168.10.1/24 interface=bridge1
# Define pool DHCP dejando libre 192.168.10.10 para Issabel PBX
/ip pool add name=pool-voip ranges=192.168.10.20-192.168.10.150
# Levanta servidor DHCP en bridge1
/ip dhcp-server add name=dhcp-voip interface=bridge1 address-pool=pool-voip disabled=no
# Configura red DHCP con gateway 192.168.10.1
/ip dhcp-server network add address=192.168.10.0/24 gateway=192.168.10.1 dns-server=8.8.8.8,1.1.1.1
# Habilita NAT masquerade en ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade`,
            cliV7: `# Router-Lab (192.168.10.1/24) — Configuración completa en RouterOS v7
# Define identidad del router MikroTik
/system identity set name="Router-Lab"
# Crea bridge1 para la LAN VoIP
/interface bridge add name=bridge1 protocol-mode=rstp
# Agrega ether2, ether3 y wlan1 a bridge1
/interface bridge port add bridge=bridge1 interface=ether2
# Agrega ether3 (Laptop Ext. 100) a bridge1
/interface bridge port add bridge=bridge1 interface=ether3
# Agrega wlan1 (Wi-Fi VOIP-LAB) a bridge1
/interface bridge port add bridge=bridge1 interface=wlan1
# Configura seguridad WPA2-PSK AES-CCM
/interface wireless security-profiles add name=clave-voip mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="VoipUMSS2026"
# Activa AP 2,4 GHz con SSID VOIP-LAB
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2412 ssid="VOIP-LAB" security-profile=clave-voip
# Habilita DHCP Client en WAN ether1
/ip dhcp-client add interface=ether1 add-default-route=yes use-peer-dns=yes disabled=no
# Asigna IP 192.168.10.1/24 sobre bridge1
/ip address add address=192.168.10.1/24 interface=bridge1
# Define pool DHCP reservando .10 para Issabel PBX
/ip pool add name=pool-voip ranges=192.168.10.20-192.168.10.150
# Inicia servidor DHCP sobre bridge1
/ip dhcp-server add name=dhcp-voip interface=bridge1 address-pool=pool-voip disabled=no
# Declara red DHCP 192.168.10.0/24
/ip dhcp-server network add address=192.168.10.0/24 gateway=192.168.10.1 dns-server=8.8.8.8,1.1.1.1
# Enmascara salida WAN por ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade`,
          },
          {
            id: 'vm_pbx',
            name: 'VM-Issabel-PBX (192.168.10.10)',
            role: 'VirtualBox Bridged · Consola Linux root (nmtui / netplan)',
            winboxSteps: [
              {
                step: 'VirtualBox: Adaptador 1 en Adaptador Puente (Permitir todo)',
                path: 'VirtualBox > Configuración > Red > Adaptador 1 > Adaptador Puente',
                detail: 'Selecciona la tarjeta Ethernet física conectada a ether2 de Router-Lab y habilita Modo Promiscuo: Permitir todo.',
                expected: 'La máquina virtual obtiene visibilidad Capa 2 directa en 192.168.10.0/24.',
              },
              {
                step: 'Consola Linux root: IP fija 192.168.10.10/24',
                path: 'issabel login: root → nmtui (CentOS/Issabel) o /etc/netplan (Ubuntu)',
                detail: 'Asigna 192.168.10.10/24, gateway 192.168.10.1 y DNS 8.8.8.8; reinicia la red y verifica Asterisk activo.',
                expected: 'Acceso web disponible en https://192.168.10.10.',
              },
            ],
            cliV6: `# Consola Linux root en VM-Issabel-PBX (CentOS / Issabel 4 con nmcli/nmtui)
# Fija IP estática 192.168.10.10/24 en la interfaz eth0
nmcli connection modify eth0 ipv4.addresses 192.168.10.10/24
# Define gateway hacia Router-Lab (192.168.10.1)
nmcli connection modify eth0 ipv4.gateway 192.168.10.1
# Define DNS y modo manual estático
nmcli connection modify eth0 ipv4.dns "8.8.8.8" ipv4.method manual
# Reinicia la red y comprueba que Asterisk escuche en UDP 5060
systemctl restart network && ss -ulpn | grep 5060`,
            cliV7: `# Alternativa en Ubuntu Server (Netplan + verificación de servicio Asterisk)
# Aplica archivo /etc/netplan/01-voip-static.yaml con IP 192.168.10.10/24
sudo netplan apply
# Verifica conectividad hacia Router-Lab MikroTik
ping -c 4 192.168.10.1
# Comprueba estado activo del motor Asterisk PBX
sudo systemctl status asterisk`,
          },
        ],
        diagnostics: [
          {
            id: 'd-m6-1',
            symptom: 'La VM Issabel tiene Internet, pero ni Router-Lab ni la laptop hacen ping a 192.168.10.10.',
            check: 'Revisar en VirtualBox > Red si el Adaptador 1 quedó en NAT (10.0.2.15) o puenteado al adaptador Wi-Fi incorrecto.',
            resolution: 'Cambiar a Adaptador Puente (Bridged Adapter) sobre la tarjeta RJ45 conectada a ether2 y reiniciar la red en Linux.',
          },
        ],
      },
      {
        id: 'm6-extensiones-linphone',
        title: 'Extensiones SIP (100–102), Códecs Audio/Video, Softphone Linphone y Diagnóstico RTP',
        versions: ['v6', 'v7'],
        summary:
          'Configuración de extensiones Generic SIP Device (100 laptop, 101 celular, 102 celular2) en https://192.168.10.10, parámetros NAT y códecs (ulaw, alaw, gsm, h264, vp8), registro UDP 5060 en Linphone e inspección de flujos SIP/RTP con Torch en Router-Lab.',
        winboxSteps: [
          {
            step: '1. Desactivar SIP Helper/ALG y monitorear tráfico VoIP en Router-Lab',
            path: 'IP > Firewall > Service Ports (sip disable) | Tools > Torch (bridge1)',
            detail:
              'En Router-Lab deshabilita el helper SIP ALG (/ip firewall service-port disable sip) para que no reescriba cabeceras SDP, y abre Tools > Torch sobre bridge1 filtrando Port 5060 y 10000-20000 durante una llamada.',
            expected: 'Flujos UDP 5060 (señalización SIP) y UDP 10000–20000 (audio/video RTP) visibles en tiempo real.',
          },
          {
            step: '2. Alta de Extensiones SIP 100, 101 y 102 + Asterisk SIP Settings en Issabel Web',
            path: 'https://192.168.10.10 → PBX > Basic > Extensions | Tools > Asterisk SIP Settings',
            detail:
              'Crea las extensiones 100 (laptop), 101 (celular) y 102 (celular2) con dtmfmode=rfc2833 y nat=yes, configura Static IP=192.168.10.10, Local Networks=192.168.10.0/24, códecs ulaw/alaw/gsm + video h264/vp8 y pulsa Apply Config.',
            expected: 'Las 3 extensiones quedan activas en Asterisk listas para autenticar softphones.',
          },
          {
            step: '3. Registro en Softphone Linphone (PC y Móviles) y prueba de llamada',
            path: 'Linphone > Asistente > Usar una cuenta SIP (Dominio 192.168.10.10 · Transporte UDP)',
            detail:
              'Registra 100 en PC-Linphone y 101/102 en los smartphones conectados a VOIP-LAB, selecciona la cuenta activa (punto verde) y realiza llamadas de voz y video entre 100 y 101.',
            expected: 'Estado OK en Asterisk Peers y audio/video bidireccional sin cortes.',
          },
        ],
        cliV6: `# Router-Lab (hAP lite TC · RouterOS v6) — Optimización SIP ALG, Cola QoS VoIP y Monitoreo
# Desactiva el inspector SIP ALG del firewall para evitar que altere direcciones IP dentro de paquetes SDP
/ip firewall service-port disable sip

# Marca en mangle los paquetes de señalización SIP (UDP 5060) que atraviesan el router
/ip firewall mangle add chain=forward protocol=udp dst-port=5060 action=mark-packet new-packet-mark=voip-pkt passthrough=no comment="Marcar SIP 5060"

# Marca en mangle los paquetes multimedia de voz y video RTP (UDP 10000 a 20000)
/ip firewall mangle add chain=forward protocol=udp dst-port=10000-20000 action=mark-packet new-packet-mark=voip-pkt passthrough=no comment="Marcar RTP Audio/Video"

# Prioriza los paquetes VoIP (priority=1 máxima en RouterOS) sobre descargas web normales
/queue simple add name="Prioridad-VoIP" packet-marks=voip-pkt target=192.168.10.0/24 priority=1/1 max-limit=20M/20M`,
        cliV7: `# Router-Lab (hAP lite TC · RouterOS v7) — Optimización SIP ALG, Cola QoS VoIP y Monitoreo
# Deshabilita el helper nativo SIP ALG para prevenir fallos de registro y One-Way Audio
/ip firewall service-port set sip disabled=yes

# Clasifica tráfico de control SIP (puerto UDP 5060) con marca voip-pkt
/ip firewall mangle add chain=forward protocol=udp dst-port=5060 action=mark-packet new-packet-mark=voip-pkt passthrough=no comment="Marcar SIP 5060"

# Clasifica flujo de voz/video en tiempo real RTP (puertos UDP 10000-20000) con marca voip-pkt
/ip firewall mangle add chain=forward protocol=udp dst-port=10000-20000 action=mark-packet new-packet-mark=voip-pkt passthrough=no comment="Marcar RTP Audio/Video"

# Otorga prioridad 1 (máxima prioridad en MikroTik) al tráfico telefónico dentro de la LAN 192.168.10.0/24
/queue simple add name="Prioridad-VoIP" packet-marks=voip-pkt target=192.168.10.0/24 priority=1/1 max-limit=20M/20M`,
        warnings:
          'Recuerda pulsar siempre el botón rojo superior "Apply changes / Apply Config" en Issabel tras crear o editar una extensión, y seleccionar explícitamente la cuenta sip:100@192.168.10.10 (punto verde) en la esquina superior izquierda de Linphone.',
        scenarioId: 'topo-m6-voip',
        devicesConfig: [
          {
            id: 'rlab-qos',
            name: 'Router-Lab (SIP ALG & QoS)',
            role: 'hAP lite TC · Desactivar SIP ALG + Prioridad RTP + Torch',
            winboxSteps: [
              {
                step: 'Desactivar SIP Service Port (SIP ALG)',
                path: 'IP > Firewall > pestaña Service Ports > sip > Disable [X]',
                detail: 'Selecciona la fila sip (5060, 5061) y pulsa el botón rojo [X] Disable para evitar corrupción de paquetes SDP.',
                expected: 'Fila sip en gris cursivo (disabled).',
              },
              {
                step: 'Inspeccionar llamada activa con Tools > Torch',
                path: 'Tools > Torch (Interface: bridge1, marcar Port y Protocol)',
                detail: 'Inicia una llamada de 100 a 101 y pulsa Start en Torch para observar el caudal RTP (~80 kbps con G.711 ulaw).',
                expected: 'Paquetes UDP 5060 y puertos pares UDP 10000–20000 visibles en tiempo real.',
              },
            ],
            cliV6: `# Router-Lab (RouterOS v6) — Desactivar SIP ALG y priorizar RTP
# Deshabilita el helper SIP ALG en el firewall del MikroTik
/ip firewall service-port disable sip
# Marca paquetes de señalización SIP UDP 5060
/ip firewall mangle add chain=forward protocol=udp dst-port=5060 action=mark-packet new-packet-mark=voip-pkt passthrough=no
# Marca paquetes de audio/video RTP UDP 10000-20000
/ip firewall mangle add chain=forward protocol=udp dst-port=10000-20000 action=mark-packet new-packet-mark=voip-pkt passthrough=no
# Aplica prioridad máxima (1/1) al tráfico VoIP en la red 192.168.10.0/24
/queue simple add name="Prioridad-VoIP" packet-marks=voip-pkt target=192.168.10.0/24 priority=1/1 max-limit=20M/20M`,
            cliV7: `# Router-Lab (RouterOS v7) — Desactivar SIP ALG y priorizar RTP
# Deshabilita el helper SIP ALG en RouterOS v7
/ip firewall service-port set sip disabled=yes
# Marca paquetes SIP UDP 5060
/ip firewall mangle add chain=forward protocol=udp dst-port=5060 action=mark-packet new-packet-mark=voip-pkt passthrough=no
# Marca paquetes RTP UDP 10000-20000
/ip firewall mangle add chain=forward protocol=udp dst-port=10000-20000 action=mark-packet new-packet-mark=voip-pkt passthrough=no
# Crea cola con prioridad 1/1 para garantizar baja latencia y cero jitter
/queue simple add name="Prioridad-VoIP" packet-marks=voip-pkt target=192.168.10.0/24 priority=1/1 max-limit=20M/20M`,
          },
          {
            id: 'clients-sip',
            name: 'Issabel PBX + Clientes Linphone',
            role: 'Extensiones 100 (laptop), 101 (celular) y 102 (celular2)',
            winboxSteps: [
              {
                step: 'Issabel Web: Extensiones 100–102 y Asterisk SIP Settings',
                path: 'https://192.168.10.10 → PBX > Extensions | Asterisk SIP Settings → Apply Config',
                detail: 'Crea 100, 101 y 102 (Generic SIP Device), fija Static IP=192.168.10.10, Local Networks=192.168.10.0/24 y códecs ulaw/alaw/h264.',
                expected: 'Barra roja Apply Config aplicada y servicios en RUNNING.',
              },
              {
                step: 'Linphone en PC (.20) y Móvil (.30): Registro UDP 5060',
                path: 'Linphone > Asistente > Usar una cuenta SIP → botón USE',
                detail: 'Ingresa Usuario 100 (o 101), Dominio SIP 192.168.10.10, contraseña secret y Transporte UDP.',
                expected: 'Punto verde "Registered" y llamadas bidireccionales operativas.',
              },
            ],
            cliV6: `# Diagnóstico en consola root de VM-Issabel-PBX durante registro y llamadas
# Verifica que las extensiones 100, 101 y 102 aparezcan con Status OK y su latencia en ms
asterisk -rx "sip show peers"
# Inspecciona la configuración IP externa y redes locales declaradas en SIP
asterisk -rx "sip show settings"
# Muestra las llamadas activas y el códec negociado entre los softphones
asterisk -rx "core show channels concise"`,
            cliV7: `# Captura y depuración SIP/RTP en tiempo real en consola Linux / Ubuntu
# Verifica los peers SIP registrados en Asterisk
asterisk -rx "sip show peers"
# Abre visor interactivo de diálogos SIP (REGISTER / INVITE / 200 OK) en terminal
sngrep
# Alternativa con tcpdump escuchando señalización SIP en el puerto UDP 5060
tcpdump -i any -n udp port 5060`,
          },
        ],
        diagnostics: [
          {
            id: 'd-m6-2',
            symptom: 'La llamada entre 100 y 101 timbra y conecta, pero no se oye la voz en uno o ambos sentidos (One-Way Audio).',
            check: 'Revisar Asterisk SIP Settings (NAT=yes, Static IP=192.168.10.10, Local Networks=192.168.10.0/255.255.255.0) y firewall de Windows/Linux.',
            resolution: 'Declarar Local Networks, pulsar Apply Config y permitir puertos UDP 10000–20000 (RTP) en el firewall local.',
          },
        ],
      },
    ],
  },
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
  return (
    <div className="rounded-xl border border-amber-800/50 bg-slate-900/75 p-4 sm:p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="inline-block text-xs font-mono px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/35">
            Práctica Guiada en Vivo · Módulo 2
          </span>
          <h4 className="mt-1 text-sm sm:text-base font-bold text-white">
            3 Experimentos Guiados en el Simulador de Arriba
          </h4>
        </div>
        <span className="text-xs text-slate-400">
          Usa los cables y paneles WinBox del simulador superior
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-1.5">
          <div className="font-bold text-amber-300">
            1. Cortar cable R1–R2 con y sin Rutas Flotantes
          </div>
          <p className="text-slate-300 leading-relaxed">
            En la barra del simulador elige <strong className="text-white">Estático</strong>, fija <code className="text-sky-300">Origen: R1</code> → <code className="text-sky-300">Destino: Internet</code> y haz clic sobre el cable <strong className="text-rose-300">R1 ether3 ↔ R2 ether4</strong> para cortarlo. Desmarca <em>Rutas flotantes</em> (verás caída inmediata) y vuelve a marcarlo: verás el bucle <code className="text-rose-300">TTL exceeded (R4 ⇄ R2)</code> porque R4 sigue viendo vivo a su vecino R2.
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-1.5">
          <div className="font-bold text-sky-300">
            2. Activar Ruteo Recursivo y eliminar el bucle TTL
          </div>
          <p className="text-slate-300 leading-relaxed">
            Con el cable <code className="text-rose-300">R1–R2</code> aún cortado en modo <strong className="text-white">Estático</strong>, marca la casilla <strong className="text-sky-300">Ruteo Recursivo (target-scope)</strong> y pulsa <strong>Simular Ping</strong> o <strong>Traceroute</strong>. Abre WinBox en <code className="text-white">R4 &gt; IP &gt; Routes</code>: la ruta hacia R1 por R2 pasa a azul (<code className="text-sky-300">unreachable</code>) y el tráfico converge limpio por <code className="text-emerald-300">R1 → R3 → R4 → Internet</code>.
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-1.5">
          <div className="font-bold text-emerald-300">
            3. Cambiar a OSPF y subir Cost de ether3 a 50
          </div>
          <p className="text-slate-300 leading-relaxed">
            Pulsa <strong>Reconectar todo</strong> y cambia el protocolo del simulador a <strong className="text-amber-200">OSPF</strong>. Haz clic en el router <strong className="text-white">R1</strong> para abrir su panel lateral <strong>WinBox → Routing &gt; OSPF</strong> y sube el <code className="text-amber-300">Cost</code> de <code className="text-white">ether3</code> de <code className="text-white">10</code> a <strong className="text-amber-300">50</strong>. Lanza un <strong>Traceroute</strong>: Dijkstra redirige todo por <code className="text-emerald-300">R1 → R3 → R4</code> (Costo 20 &lt; 60) sin cortar cables.
          </p>
        </div>
      </div>
    </div>
  );
}

function HapVlanMatrixTool() {
  const [firewallIsolated, setFirewallIsolated] = useState(true);
  const [srcVlan, setSrcVlan] = useState('VLAN1001');
  const [dstVlan, setDstVlan] = useState('VLAN1002');

  const pingAllowed = srcVlan === dstVlan || !firewallIsolated;

  return (
    <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-emerald-300">
          Mapeo de 4 Puertos + VAPs en hAP lite TC (RB941-2nD-TC) &amp; Matriz de Aislamiento (Módulo 3)
        </h4>
        <span className="text-xs px-2.5 py-1 rounded-md border bg-emerald-500/15 border-emerald-500/40 text-emerald-200">
          Bridge VLAN Filtering (CPU QCA9533)
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-700 text-slate-400">
              <th className="py-1.5 pr-2">Puerto / Interfaz (hAP lite TC)</th>
              <th className="py-1.5 pr-2">VLAN / Subred</th>
              <th className="py-1.5 pr-2">Rol 802.1Q</th>
              <th className="py-1.5">Bridge &gt; Ports / VLANs</th>
            </tr>
          </thead>
          <tbody className="font-mono divide-y divide-slate-800 text-slate-200">
            <tr>
              <td className="py-1.5 pr-2">ether1</td>
              <td className="py-1.5 pr-2">1001, 1002, 1003</td>
              <td className="py-1.5 pr-2 text-amber-300">Trunk</td>
              <td className="py-1.5 font-sans">PVID 1 · Tagged en VLAN 1001, 1002 y 1003</td>
            </tr>
            <tr>
              <td className="py-1.5 pr-2">ether2, wlan1</td>
              <td className="py-1.5 pr-2">1001 (10.1.0.0/24)</td>
              <td className="py-1.5 pr-2 text-emerald-300">Access + AP Master</td>
              <td className="py-1.5 font-sans">PVID 1001 · Untagged (cable + SSID WIFI-VLAN1001)</td>
            </tr>
            <tr>
              <td className="py-1.5 pr-2">ether3, wlan2 (VAP)</td>
              <td className="py-1.5 pr-2">1002 (10.2.0.0/24)</td>
              <td className="py-1.5 pr-2 text-emerald-300">Access + VAP</td>
              <td className="py-1.5 font-sans">PVID 1002 · Untagged (cable + SSID WIFI-VLAN1002)</td>
            </tr>
            <tr>
              <td className="py-1.5 pr-2">ether4, wlan3 (VAP)</td>
              <td className="py-1.5 pr-2">1003 (10.3.0.0/24)</td>
              <td className="py-1.5 pr-2 text-emerald-300">Access + VAP</td>
              <td className="py-1.5 font-sans">PVID 1003 · Untagged (cable + SSID WIFI-VLAN1003)</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="rounded-lg border border-sky-800/60 bg-sky-950/30 px-3 py-2 text-xs text-slate-300">
        <strong className="text-sky-300">Nota de hardware (hAP lite TC):</strong> En el SoC QCA9533 el filtrado 802.1Q mediante <code className="text-slate-100">Bridge VLAN Filtering</code> se procesa por software en la CPU principal, lo que permite integrar limpiamente los 3 puertos de acceso Ethernet (<code className="text-slate-100">ether2–4</code>) junto con las interfaces inalámbricas virtuales (<code className="text-slate-100">wlan1–3</code>) dentro del mismo bridge <code className="text-slate-100">SWITCH</code>.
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
          Si nunca configuraste una red ni tocaste un MikroTik, empieza aquí. Son 5 ideas esenciales que vas a usar en todos los módulos. Abre cada tarjeta y léela con calma; los nombres de menús y comandos están en inglés, igual que en WinBox.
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

      {/* 5. Primer Contacto Físico: Alimentación, Reset, Safe Mode y Password */}
      <FundCard
        num="5"
        open={!!open.fisico}
        onToggle={() => toggle('fisico')}
        title="Primer Contacto Físico: Alimentación (5V vs. PoE), Reset y Safe Mode"
        subtitle="Cómo energizar sin quemar equipos, resetear con el botón RES y usar Safe Mode (Ctrl + X)"
        accent={{ border: 'border-violet-500/50', badge: 'bg-violet-500/20 text-violet-300' }}
      >
        <div className="grid gap-3 md:grid-cols-2 text-xs">
          {/* 1. Alimentación 5V vs PoE */}
          <div className="rounded-xl border border-amber-600/40 bg-amber-950/20 p-3.5 space-y-2">
            <div className="text-sm font-bold text-amber-200">
              1. Cómo alimentar sin quemar puertos (5V vs. PoE Pasivo)
            </div>
            <ul className="space-y-1.5 text-slate-300 leading-relaxed list-disc list-inside">
              <li>
                <b className="text-white">hAP lite TC (RB941-2nD-TC):</b> Se alimenta <b>únicamente por cable micro-USB de 5V</b>. Sus 4 puertos RJ45 <b>NO admiten PoE</b>.
              </li>
              <li>
                <b className="text-white">LDF 5 y OmniTik 5 ac:</b> No tienen USB; reciben energía y datos juntos por <code className="text-amber-200">ether1 (PoE In, 10–30 V)</code> usando un <b>inyector PoE pasivo</b>.
              </li>
              <li>
                <b className="text-emerald-300">Regla de oro del inyector PoE:</b> La boca rotulada <b className="text-rose-300">POE</b> (con voltaje) va <b>solo hacia ether1 de la antena</b>; la boca rotulada <b className="text-sky-300">LAN</b> (sin voltaje) va hacia tu laptop o hacia el <code className="text-white">hAP lite TC</code>. Invertirlas puede dañar la tarjeta de red.
              </li>
            </ul>
          </div>

          {/* 2. Botón físico Reset */}
          <div className="rounded-xl border border-sky-600/40 bg-sky-950/20 p-3.5 space-y-2">
            <div className="text-sm font-bold text-sky-200">
              2. Botón físico RES (si el equipo no aparece en WinBox)
            </div>
            <ol className="space-y-1.5 text-slate-300 leading-relaxed list-decimal list-inside">
              <li><b>Desconecta</b> por completo la energía (micro-USB o cable PoE).</li>
              <li><b>Mantén presionado</b> el botón <code className="text-sky-200">RES</code> antes de encender.</li>
              <li>Sin soltar <code className="text-sky-200">RES</code>, <b>conecta la energía</b> del equipo.</li>
              <li>
                <b>Suelta inmediatamente</b> cuando el LED <code className="text-emerald-300">USR</code> (o <code className="text-emerald-300">ACT</code>) empiece a <b>parpadear</b> (~5 segundos). Espera 40 s y búscala por MAC en <code className="text-sky-200">Neighbors</code>.
              </li>
            </ol>
            <p className="text-slate-400">
              Nota: si lo dejas apretado más de 15 s entra en modo recuperación <i>Netinstall</i>; desconecta y reconecta energía para arrancar normal.
            </p>
          </div>

          {/* 3. Safe Mode (Ctrl + X) */}
          <div className="rounded-xl border border-violet-500/40 bg-violet-950/25 p-3.5 space-y-2">
            <div className="text-sm font-bold text-violet-200">
              3. Safe Mode (Ctrl + X): tu seguro contra desconexiones
            </div>
            <p className="text-slate-300 leading-relaxed">
              Antes de activar <code className="text-violet-200">Bridge VLAN Filtering</code>, crear reglas <code className="text-rose-300">action=drop</code> en el Firewall o cambiar la IP de gestión, pulsa el botón <b className="text-white">Safe Mode</b> arriba a la izquierda en WinBox (o <code className="text-violet-200">Ctrl + X</code> en Terminal).
            </p>
            <p className="text-slate-300 leading-relaxed">
              Si cometes un error y pierdes acceso al router, <b>no toques nada</b>: al cortarse la sesión WinBox, RouterOS <b>revierte automáticamente</b> los últimos cambios en pocos segundos y te devuelve la conexión. Al terminar y comprobar que todo funciona, desactiva <code className="text-violet-200">Safe Mode</code> para fijar la configuración.
            </p>
          </div>

          {/* 4. Contraseña de admin */}
          <div className="rounded-xl border border-emerald-600/40 bg-emerald-950/20 p-3.5 space-y-2">
            <div className="text-sm font-bold text-emerald-200">
              4. Seguridad básica: contraseña en System &gt; Password
            </div>
            <p className="text-slate-300 leading-relaxed">
              Un MikroTik reseteado entra con usuario <code className="text-emerald-200">admin</code> sin clave (o pide crearla al primer acceso en RouterOS v7). Para proteger tu mesa de laboratorio sin bloquearte:
            </p>
            <p className="text-slate-300 leading-relaxed">
              Abre <code className="text-emerald-200">System &gt; Password</code>, deja <b>Old Password</b> vacío (si no tenía clave), escribe una contraseña clara de grupo en <b>New Password</b> y repítela en <b>Confirm Password</b> → pulsa <b>Change</b>. Anótala en tu guía: si la olvidas, solo podrás entrar reseteando de fábrica con el botón <code className="text-white">RES</code>.
            </p>
          </div>
        </div>
      </FundCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Vista "Equipos del Lab": fichas técnicas de los 3 equipos reales
// ---------------------------------------------------------------------------
const LAB_DEVICES = [
  {
    id: 'hap',
    name: 'hAP lite TC',
    code: 'RB941-2nD-TC',
    img: IMG.hap,
    role: 'Router y Switch/AP de laboratorio: borde WAN, anillos de enrutamiento, switch/AP troncal 802.1Q (Bridge VLAN Filtering en Módulo 3), router local, HotSpot y Router-Lab en Telefonía VoIP (Módulo 6).',
    accent: 'sky',
    license: 'L4',
    modules: [1, 2, 3, 4, 5, 6],
    specs: [
      ['Puertos', '4 × Fast Ethernet 10/100 (ether1 rotulado “Internet” o Trunk 802.1Q)'],
      ['Wi-Fi', 'Solo 2,4 GHz · 802.11b/g/n (admite VAPs wlan1–3 por VLAN)'],
      ['VLANs (M3)', 'Bridge VLAN Filtering en CPU: ether1 Trunk + ether2–4 y wlan1–3 Access'],
      ['Antena', 'Integrada, 1,5 dBi'],
      ['Alimentación', 'microUSB 5 V (sin PoE In)'],
      ['Licencia', 'Level 4: puede funcionar como AP (ap-bridge)'],
    ],
    note: { tone: 'amber', text: 'No tiene radio de 5 GHz: en el Módulo 4 actúa como Router Proveedor (.1) y Router Local (.6) en 2,4 GHz, mientras los enlaces troncales de 5 GHz usan LDF 5 y OmniTik.' },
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
];

const ACCENTS = {
  sky: {
    border: 'hover:border-sky-500/60',
    topBorder: 'border-t-2 border-t-sky-500',
    text: 'text-sky-300',
    chip: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
    bar: 'bg-sky-400',
    btn: 'bg-sky-600 hover:bg-sky-500 text-white',
  },
  amber: {
    border: 'hover:border-amber-500/60',
    topBorder: 'border-t-2 border-t-amber-500',
    text: 'text-amber-300',
    chip: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    bar: 'bg-amber-400',
    btn: 'bg-amber-600 hover:bg-amber-500 text-white',
  },
  emerald: {
    border: 'hover:border-emerald-500/60',
    topBorder: 'border-t-2 border-t-emerald-500',
    text: 'text-emerald-300',
    chip: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    bar: 'bg-emerald-400',
    btn: 'bg-emerald-600 hover:bg-emerald-500 text-white',
  },
  violet: {
    border: 'hover:border-violet-500/60',
    topBorder: 'border-t-2 border-t-violet-500',
    text: 'text-violet-300',
    chip: 'bg-violet-500/15 text-violet-300 border-violet-500/40',
    bar: 'bg-violet-400',
    btn: 'bg-violet-600 hover:bg-violet-500 text-white',
  },
  rose: {
    border: 'hover:border-rose-500/60',
    topBorder: 'border-t-2 border-t-rose-500',
    text: 'text-rose-300',
    chip: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
    bar: 'bg-rose-400',
    btn: 'bg-rose-600 hover:bg-rose-500 text-white',
  },
  cyan: {
    border: 'hover:border-cyan-500/60',
    topBorder: 'border-t-2 border-t-cyan-500',
    text: 'text-cyan-300',
    chip: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40',
    bar: 'bg-cyan-400',
    btn: 'bg-cyan-600 hover:bg-cyan-500 text-white',
  },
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
          Las 3 fichas resumen lo que necesitas saber antes de conectar cada equipo del laboratorio: puertos, banda, alimentación y nivel de licencia. La licencia decide qué modos inalámbricos puedes usar.
        </p>
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <span className="px-2.5 py-1 rounded-md border border-rose-500/40 bg-rose-500/10 text-rose-200"><b>L3</b> · solo cliente o PtP 1-a-1: station, station-bridge, bridge</span>
          <span className="px-2.5 py-1 rounded-md border border-sky-500/40 bg-sky-500/10 text-sky-200"><b>L4</b> · AP multipunto: ap-bridge para varios clientes (hAP lite TC y OmniTik)</span>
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

const STORAGE_KEYS = {
  bookmarks: 'telecolab_bookmarks',
  progress: 'telecolab_progress',
  diag: 'telecolab_diag',
};

function readStoredJson(key, fallback) {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// Componente principal — TelecoLab · Guías MikroTik & VoIP
// ---------------------------------------------------------------------------
export default function MikroTikLabPreview() {
  const [route, setRoute] = useState({ view: 'home', moduleId: 1, lessonId: 'm1-puesta-marcha' });
  const [rosVersion, setRosVersion] = useState('v6');
  const [cmdTab, setCmdTab] = useState('winbox');
  const [searchQuery, setSearchQuery] = useState('');
  const [bookmarks, setBookmarks] = useState(() => {
    const saved = readStoredJson(STORAGE_KEYS.bookmarks, []);
    return Array.isArray(saved) ? saved : [];
  });
  const [progress, setProgress] = useState(() => {
    const saved = readStoredJson(STORAGE_KEYS.progress, {});
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  });
  const [checkedDiag, setCheckedDiag] = useState(() => {
    const saved = readStoredJson(STORAGE_KEYS.diag, {});
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  });
  const [copiedMsg, setCopiedMsg] = useState('');
  const [ripScenario, setRipScenario] = useState('topo-m2-triangle');
  const [selectedDevByLesson, setSelectedDevByLesson] = useState({});

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEYS.bookmarks, JSON.stringify(bookmarks));
    } catch {
      // Ignorar si el almacenamiento está restringido
    }
  }, [bookmarks]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEYS.progress, JSON.stringify(progress));
    } catch {
      // Ignorar si el almacenamiento está restringido
    }
  }, [progress]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEYS.diag, JSON.stringify(checkedDiag));
    } catch {
      // Ignorar si el almacenamiento está restringido
    }
  }, [checkedDiag]);

  const resetAllProgress = () => {
    setBookmarks([]);
    setProgress({});
    setCheckedDiag({});
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(STORAGE_KEYS.bookmarks);
        window.localStorage.removeItem(STORAGE_KEYS.progress);
        window.localStorage.removeItem(STORAGE_KEYS.diag);
      } catch {
        // Ignorar
      }
    }
  };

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
  const progressPct = allLessons.length > 0 ? Math.round((completedCount / allLessons.length) * 100) : 0;
  const currentLessonIdx = allLessons.findIndex((l) => l.id === activeLesson.id);
  const prevLesson = currentLessonIdx > 0 ? allLessons[currentLessonIdx - 1] : null;
  const nextLesson =
    currentLessonIdx >= 0 && currentLessonIdx < allLessons.length - 1
      ? allLessons[currentLessonIdx + 1]
      : null;

  const goToLesson = (lesson) => {
    setRoute({ view: 'lesson', moduleId: lesson.module.id, lessonId: lesson.id });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allLessons;
    return allLessons.filter(
      (l) =>
        l.title.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.cliV6.toLowerCase().includes(q) ||
        l.cliV7.toLowerCase().includes(q) ||
        l.diagnostics.some((d) => d.symptom.toLowerCase().includes(q)) ||
        (l.devicesConfig || []).some(
          (dc) =>
            dc.name.toLowerCase().includes(q) ||
            dc.role.toLowerCase().includes(q) ||
            dc.cliV6.toLowerCase().includes(q) ||
            dc.cliV7.toLowerCase().includes(q)
        )
    );
  }, [allLessons, searchQuery]);

  const activeDevScopeKey =
    activeLesson.id === 'm2-rip-v1-v2' ? `${activeLesson.id}:${ripScenario}` : activeLesson.id;
  const activeDevicesList =
    activeLesson.id === 'm2-rip-v1-v2' && ripScenario === 'topo-m2-ring' && activeLesson.devicesConfigRing
      ? activeLesson.devicesConfigRing
      : activeLesson.devicesConfig || null;
  const activeDevConfig = activeDevicesList?.length
    ? activeDevicesList.find((d) => d.id === selectedDevByLesson[activeDevScopeKey]) || activeDevicesList[0]
    : null;
  const shownWinboxSteps = activeDevConfig ? activeDevConfig.winboxSteps : activeLesson.winboxSteps;
  const shownCliText = activeDevConfig
    ? rosVersion === 'v6'
      ? activeDevConfig.cliV6
      : activeDevConfig.cliV7
    : rosVersion === 'v6'
    ? activeLesson.cliV6
    : activeLesson.cliV7;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans">
      {/* Barra superior */}
      <header className="sticky top-0 z-20 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setRoute((r) => ({ ...r, view: 'home' }))}
            className="flex items-center gap-3 text-left group"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500/25 to-cyan-500/20 border border-sky-400/50 flex items-center justify-center text-sky-300 font-mono text-xs font-extrabold tracking-tight group-hover:border-sky-300 transition">
              TL
            </div>
            <div>
              <div className="text-sm sm:text-base font-bold text-white leading-tight group-hover:text-sky-200 transition">
                TelecoLab · Guías MikroTik &amp; VoIP
              </div>
              <div className="text-xs text-slate-400">
                Laboratorios Paso a Paso · Telecomunicaciones 2 (UMSS)
              </div>
            </div>
          </button>

          <nav className="flex flex-wrap items-center gap-1.5 text-xs">
            {[
              { id: 'home', label: 'Inicio' },
              { id: 'fundamentos', label: 'Desde 0' },
              { id: 'equipos', label: 'Equipos' },
              { id: 'glossary', label: 'Glosario' },
              { id: 'search', label: 'Buscar' },
              { id: 'bookmarks', label: `Marcadores (${bookmarks.length})` },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setRoute((r) => ({ ...r, view: item.id }))}
                className={`px-3 py-1.5 rounded-lg border font-medium transition ${
                  route.view === item.id
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : 'bg-slate-900/90 border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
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
            {/* Hero principal */}
            <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900/95 to-slate-950 p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-3 max-w-2xl">
                <span className="inline-flex items-center gap-1.5 text-xs font-mono px-3 py-1 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/35">
                  6 Módulos Prácticos · WinBox v3/v4 y RouterOS CLI v6/v7
                </span>
                <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight leading-snug">
                  Aprende Redes MikroTik, Radioenlaces y VoIP desde Cero
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Guía interactiva paso a paso con simulador visual de paquetes y corte de cables en vivo, menús exactos de WinBox por cada equipo, scripts comentados línea por línea y diagnósticos reales de laboratorio.
                </p>
              </div>

              <div className="rounded-xl bg-slate-950/90 border border-slate-800 p-4 sm:p-5 min-w-[240px] space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400 font-medium">Tu avance de estudio</span>
                  <span className="font-mono font-bold text-sky-300">{progressPct}%</span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="flex items-baseline justify-between pt-0.5">
                  <span className="text-xl font-bold text-white font-mono">
                    {completedCount}/{allLessons.length}
                  </span>
                  <span className="text-xs text-slate-400">lecciones completadas</span>
                </div>
              </div>
            </section>

            {/* Franja para principiantes: ¿Primera vez aquí? Empieza en 3 pasos */}
            <section className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-white">
                  ¿Primera vez aquí? Empieza en 3 pasos
                </h2>
                <span className="text-xs text-slate-400">
                  Ruta recomendada si nunca configuraste un router MikroTik
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => setRoute((r) => ({ ...r, view: 'fundamentos' }))}
                  className="group rounded-xl border border-slate-800 bg-slate-950/80 hover:border-sky-500/60 p-4 text-left transition flex items-start gap-3"
                >
                  <span className="w-8 h-8 shrink-0 rounded-lg bg-sky-500/20 border border-sky-500/40 text-sky-300 font-mono text-xs font-bold flex items-center justify-center">
                    1
                  </span>
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs font-bold text-white group-hover:text-sky-300 transition">
                      Paso 1: Lee Fundamentos Desde 0
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Entiende MAC vs. IP, Bridge vs. Router, NAT, cables RJ45 y cómo interpretar un Ping.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setRoute((r) => ({ ...r, view: 'equipos' }))}
                  className="group rounded-xl border border-slate-800 bg-slate-950/80 hover:border-violet-500/60 p-4 text-left transition flex items-start gap-3"
                >
                  <span className="w-8 h-8 shrink-0 rounded-lg bg-violet-500/20 border border-violet-500/40 text-violet-300 font-mono text-xs font-bold flex items-center justify-center">
                    2
                  </span>
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs font-bold text-white group-hover:text-violet-300 transition">
                      Paso 2: Conoce los 3 Equipos del Lab
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Revisa puertos, bandas (2,4 vs. 5 GHz), alimentación PoE y licencias L3/L4 antes de cablear.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setRoute({ view: 'module', moduleId: 1, lessonId: MODULES[0].lessons[0].id })
                  }
                  className="group rounded-xl border border-slate-800 bg-slate-950/80 hover:border-emerald-500/60 p-4 text-left transition flex items-start gap-3"
                >
                  <span className="w-8 h-8 shrink-0 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-mono text-xs font-bold flex items-center justify-center">
                    3
                  </span>
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs font-bold text-white group-hover:text-emerald-300 transition">
                      Paso 3: Configura tu primer hAP lite TC
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Conéctate por MAC-WinBox, limpia el router y levanta Internet + Wi-Fi desde cero.
                    </p>
                  </div>
                </button>
              </div>
            </section>

            {/* Tarjetas de los 6 Módulos con identidad visual por color */}
            <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {MODULES.map((mod) => {
                const modDone = mod.lessons.filter((l) => progress[l.id] === 'completed').length;
                const modPct = mod.lessons.length > 0 ? Math.round((modDone / mod.lessons.length) * 100) : 0;
                const theme = ACCENTS[mod.accent] || ACCENTS.sky;
                return (
                  <article
                    key={mod.id}
                    className={`rounded-xl border border-slate-800 ${theme.topBorder} bg-slate-900/65 p-5 sm:p-6 flex flex-col justify-between gap-5 ${theme.border} transition`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs font-mono font-semibold px-2.5 py-0.5 rounded-md border ${theme.chip}`}>
                          Módulo {mod.id}
                        </span>
                        <span className="text-xs text-slate-400 font-mono">
                          {modDone}/{mod.lessons.length} lecciones
                        </span>
                      </div>
                      <h2 className="text-base sm:text-lg font-bold text-white leading-snug">
                        {mod.title}
                      </h2>
                      <p className={`text-xs font-medium ${theme.text}`}>{mod.hardware}</p>
                      <p className="text-xs text-slate-300 leading-relaxed">{mod.summary}</p>
                    </div>

                    <div className="space-y-3 pt-1">
                      <div className="space-y-1">
                        <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${theme.bar} transition-all duration-300`}
                            style={{ width: `${modPct}%` }}
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setRoute({ view: 'module', moduleId: mod.id, lessonId: mod.lessons[0].id })
                        }
                        className={`w-full py-2.5 px-4 rounded-lg text-xs font-semibold transition ${theme.btn}`}
                      >
                        Abrir módulo →
                      </button>
                    </div>
                  </article>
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
              onSelectLesson={(nextLessonId) => setRoute((r) => ({ ...r, lessonId: nextLessonId }))}
            />

            {/* Pestañas WinBox / CLI (oculto en Módulo 4 porque RadioenlacesLab ya incluye su selector completo por equipo) */}
            {activeLesson.module.id !== 4 && (
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4">
              {activeDevicesList?.length > 0 && (
                <div className="space-y-2 pb-3 border-b border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-sky-300">
                      Configuración individual por equipo de la topología ({activeDevicesList.length} equipos):
                    </span>
                    <span className="text-xs text-slate-400">
                      Selecciona un equipo para ver su guía WinBox y su script RouterOS ({rosVersion})
                    </span>
                  </div>
                  <div className={`grid grid-cols-1 sm:grid-cols-2 ${activeDevicesList.length >= 4 ? 'lg:grid-cols-4' : activeDevicesList.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'} gap-2`}>
                    {activeDevicesList.map((dev, idx) => {
                      const isSel = activeDevConfig?.id === dev.id;
                      return (
                        <button
                          key={dev.id}
                          type="button"
                          onClick={() =>
                            setSelectedDevByLesson((prev) => ({ ...prev, [activeDevScopeKey]: dev.id }))
                          }
                          className={`rounded-lg border p-2.5 text-left transition ${
                            isSel
                              ? 'border-sky-400 bg-sky-500/15 ring-1 ring-sky-400/40'
                              : 'border-slate-800 bg-slate-950/80 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                            <span
                              className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${
                                isSel ? 'bg-sky-500 text-white' : 'bg-slate-800 text-slate-300'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <span className="truncate">{dev.name}</span>
                          </div>
                          <div className="mt-1 text-xs text-slate-400 line-clamp-2">{dev.role}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCmdTab('winbox')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      cmdTab === 'winbox'
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    Guía WinBox{activeDevConfig ? ` · ${activeDevConfig.name}` : ' (Menús en inglés)'}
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
                    Script RouterOS CLI ({rosVersion}){activeDevConfig ? ` · ${activeDevConfig.name}` : ''}
                  </button>
                </div>
                {copiedMsg && <span className="text-xs text-emerald-300">{copiedMsg}</span>}
              </div>

              {cmdTab === 'winbox' ? (
                <div className="space-y-3">
                  {shownWinboxSteps.map((s, idx) => (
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
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-slate-400">
                      Tip de terminal: si pegas bloques largos en WinBox, hazlo por secciones lógicas.
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => copyScript(shownCliText)}
                        className="text-xs px-3 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600 text-sky-200"
                      >
                        {activeDevConfig ? `Copiar script (${activeDevConfig.name.split(' ')[0]})` : 'Copiar script'}
                      </button>
                      {activeDevicesList?.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            copyScript(
                              activeDevicesList
                                .map((d) => (rosVersion === 'v6' ? d.cliV6 : d.cliV7))
                                .join('\n\n# ============================================================\n\n')
                            )
                          }
                          className="text-xs px-3 py-1 rounded-md bg-emerald-950/70 hover:bg-emerald-900/60 border border-emerald-700/70 text-emerald-300"
                        >
                          Copiar todos los equipos ({rosVersion})
                        </button>
                      )}
                    </div>
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs font-mono text-emerald-300 leading-relaxed">
                    {shownCliText}
                  </pre>
                </div>
              )}
            </section>
            )}

            {/* Utilidad interactiva del módulo */}
            {activeLesson.interactiveTool === 'vlsm' && <VlsmAndRouteTool />}
            {activeLesson.interactiveTool === 'routing-sim' && <RingRoutingSimulator />}
            {activeLesson.interactiveTool === 'vlan-matrix' && <HapVlanMatrixTool />}
            {activeLesson.module.id === 4 && (
              <RadioenlacesLab
                key={activeLesson.id}
                lessonId={activeLesson.id}
                onSelectLesson={(nextLessonId) => setRoute((r) => ({ ...r, lessonId: nextLessonId }))}
              />
            )}
            {activeLesson.module.id === 6 && <VoipLab key={activeLesson.id} lessonId={activeLesson.id} />}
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

            {/* Barra de navegación secuencial entre lecciones + completado rápido */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex-1 min-w-0">
                {prevLesson ? (
                  <button
                    type="button"
                    onClick={() => goToLesson(prevLesson)}
                    className="w-full sm:w-auto text-left rounded-lg border border-slate-800 bg-slate-950 hover:border-slate-700 px-3.5 py-2 transition"
                  >
                    <div className="text-xs font-semibold text-sky-300">← Lección anterior</div>
                    <div className="text-xs text-slate-400 truncate max-w-[240px]">
                      M{prevLesson.module.id} · {prevLesson.title}
                    </div>
                  </button>
                ) : (
                  <span className="text-xs text-slate-500">Inicio del recorrido práctico</span>
                )}
              </div>

              <button
                type="button"
                onClick={() =>
                  setLessonStatus(
                    activeLesson.id,
                    progress[activeLesson.id] === 'completed' ? 'not_started' : 'completed'
                  )
                }
                className={`px-4 py-2.5 rounded-lg border text-xs font-semibold transition shrink-0 ${
                  progress[activeLesson.id] === 'completed'
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                    : 'bg-emerald-600 hover:bg-emerald-500 border-emerald-500 text-white'
                }`}
              >
                {progress[activeLesson.id] === 'completed'
                  ? '✓ Lección completada (clic para desmarcar)'
                  : 'Marcar lección como completada ✓'}
              </button>

              <div className="flex-1 min-w-0 flex sm:justify-end">
                {nextLesson ? (
                  <button
                    type="button"
                    onClick={() => goToLesson(nextLesson)}
                    className="w-full sm:w-auto text-left sm:text-right rounded-lg border border-slate-800 bg-slate-950 hover:border-sky-500/60 px-3.5 py-2 transition"
                  >
                    <div className="text-xs font-semibold text-sky-300">Siguiente lección →</div>
                    <div className="text-xs text-slate-400 truncate max-w-[240px]">
                      M{nextLesson.module.id} · {nextLesson.title}
                    </div>
                  </button>
                ) : (
                  <span className="text-xs text-emerald-300 font-medium">¡Última lección de la guía!</span>
                )}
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
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <h1 className="text-xl font-bold text-white">Marcadores y progreso guardado en tu navegador</h1>
                <p className="text-xs text-slate-400">
                  Avance actual: <strong className="text-sky-300 font-mono">{completedCount}/{allLessons.length}</strong> lecciones completadas ({progressPct}%) · <strong className="text-amber-300 font-mono">{bookmarks.length}</strong> marcadores guardados en <code className="text-slate-300">localStorage</code>.
                </p>
              </div>
              <button
                type="button"
                onClick={resetAllProgress}
                disabled={completedCount === 0 && bookmarks.length === 0 && Object.keys(checkedDiag).length === 0}
                className="px-3 py-1.5 rounded-lg border border-rose-700/60 bg-rose-950/40 hover:bg-rose-900/40 text-xs font-medium text-rose-200 disabled:opacity-40 transition"
              >
                Reiniciar avance
              </button>
            </div>

            {bookmarks.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center space-y-2">
                <div className="text-sm font-semibold text-white">Aún no tienes lecciones guardadas en marcadores</div>
                <p className="text-xs text-slate-400">
                  Abre cualquier lección y pulsa el botón <span className="text-amber-300">☆ Guardar marcador</span> para tenerla a mano aquí durante tus prácticas de laboratorio.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {allLessons
                  .filter((l) => bookmarks.includes(l.id))
                  .map((l) => (
                    <div key={l.id} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-mono text-amber-300">Módulo {l.module.id}</div>
                        <div className="text-sm font-semibold text-white truncate">{l.title}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRoute({ view: 'lesson', moduleId: l.module.id, lessonId: l.id })}
                        className="shrink-0 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
                      >
                        Abrir
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
