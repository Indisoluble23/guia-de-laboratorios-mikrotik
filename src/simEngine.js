/**
 * Motor del simulador de topologías (lógica pura, sin React).
 * - Escenarios con equipos reales, puertos y direccionamiento /24.
 * - Capa 2: bridges, VLAN filtering (PVID/tagged), Default Forward en ap-bridge.
 * - Capa 3: rutas conectadas, estáticas (flotantes + check-gateway), RIP v2 (saltos) y OSPF (Dijkstra por Cost, ECMP).
 * - Reenvío salto a salto con TTL, NAT masquerade, Firewall forward y HotSpot.
 * - Consola RouterOS básica y generador de scripts v6/v7.
 */

// ---------------------------------------------------------------------------
// Utilidades IP
// ---------------------------------------------------------------------------
export function ipToInt(ip) {
  const p = String(ip).trim().split('.');
  if (p.length !== 4) return null;
  let n = 0;
  for (const s of p) {
    if (!/^\d{1,3}$/.test(s)) return null;
    const v = Number(s);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}
export const intToIp = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
const maskOf = (prefix) => (prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0);
export const cidrOf = (ip, prefix) => `${intToIp((ipToInt(ip) & maskOf(prefix)) >>> 0)}/${prefix}`;
export function inSubnet(ip, netIp, prefix) {
  const a = ipToInt(ip);
  const b = ipToInt(netIp);
  if (a === null || b === null) return false;
  const m = maskOf(prefix);
  return ((a & m) >>> 0) === ((b & m) >>> 0);
}
const splitCidr = (c) => {
  const [n, p] = c.split('/');
  return [n, Number(p)];
};

// ---------------------------------------------------------------------------
// Escenarios (direccionamiento /24, puertos reales, imágenes de equipos)
// ---------------------------------------------------------------------------
export const IMG = {
  hap: '/equipos/hap-lite.webp',
  ldf5: '/equipos/ldf5.webp',
  omnitik: '/equipos/omnitik.webp',
};

const link = (id, a, ap, b, bp, kind = 'eth', extra = {}) => ({ id, a: { dev: a, port: ap }, b: { dev: b, port: bp }, kind, ...extra });
const ifc = (name, ip, prefix, ports, extra = {}) => ({ name, ip, prefix, ports, ...extra });
const sr = (dst, gw, distance = 1, extra = {}) => ({ dst, gw, distance, ...extra });
const cloud = (x, y, extra = {}) => ({
  id: 'inet',
  kind: 'cloud',
  identity: 'Internet',
  model: 'ISP / Internet',
  x,
  y,
  primary: '8.8.8.8',
  ifaces: [ifc('isp', '100.64.0.1', 24, ['ISP']), ifc('dns', '8.8.8.8', 24, [], { stub: true })],
  staticRoutes: [],
  ...extra,
});
const host = (id, identity, kind, x, y, ip, gw, port = 'eth0') => ({
  id,
  identity,
  kind,
  model: kind === 'phone' ? 'Cliente Wi-Fi' : 'PC / Laptop',
  x,
  y,
  ifaces: [ifc(port, ip, 24, [port])],
  staticRoutes: [sr('0.0.0.0/0', gw, 1, { keep: true })],
});

// Rutas estáticas con respaldo flotante: principal (distance 1) + flotante (distance 2)
const ringStatic = (routes) =>
  routes.flatMap(([dst, gw, alt]) => [
    sr(dst, gw, 1, { checkGateway: true }),
    sr(dst, alt, 2, { checkGateway: true, floating: true }),
  ]);
const dynRouter = (n, x, y, primary, ifaces, routes, extra = {}) => ({
  id: `r${n}`,
  kind: 'router',
  identity: `R${n}`,
  model: 'hAP lite TC (RB941-2nD-TC)',
  img: IMG.hap,
  x,
  y,
  dynamic: true,
  primary,
  ifaces,
  staticRoutes: routes,
  ...extra,
});

export const SCENARIOS = {
  'topo-m1-hap': {
    id: 'topo-m1-hap',
    title: 'Puesta en marcha hAP lite TC (Wi-Fi 2,4 GHz)',
    core: 'r1',
    protocols: ['static'],
    devices: [
      cloud(110, 230),
      {
        id: 'r1',
        kind: 'router',
        identity: 'R1-hAP-lite',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        x: 400,
        y: 230,
        primary: '192.168.88.1',
        ifaces: [ifc('ether1', '100.64.0.2', 24, ['ether1'], { comment: 'WAN (DHCP Client)' }), ifc('bridge1', '192.168.88.1', 24, null)],
        bridge: { name: 'bridge1', ports: ['ether2', 'ether3', 'ether4', 'wlan1'] },
        wireless: { wlan1: { mode: 'ap-bridge', ssid: 'MikroTik-Lab', band: '2ghz-b/g/n', freq: 2437, width: '20mhz' } },
        staticRoutes: [sr('0.0.0.0/0', '100.64.0.1', 1, { keep: true, checkGateway: true, comment: 'WAN' })],
        nat: { outIface: 'ether1' },
      },
      host('pc1', 'PC1', 'pc', 720, 120, '192.168.88.10', '192.168.88.1'),
      host('phone', 'Movil', 'phone', 720, 340, '192.168.88.20', '192.168.88.1', 'wlan0'),
    ],
    links: [
      link('l-wan', 'inet', 'ISP', 'r1', 'ether1'),
      link('l-pc', 'r1', 'ether2', 'pc1', 'eth0'),
      link('l-wifi', 'r1', 'wlan1', 'phone', 'wlan0', 'wifi', { rf: { signal: -52, ccq: 96, rate: '72.2Mbps' } }),
    ],
  },

  'topo-m2-ring': {
    id: 'topo-m2-ring',
    title: 'Anillo 4 Routers hAP lite (VLSM 160.160.0.0 · Estático / RIP v2 / OSPF)',
    core: 'r4',
    protocols: ['static', 'rip', 'ospf'],
    devices: [
      dynRouter(
        1,
        140,
        240,
        '160.160.0.129',
        [
          ifc('ether3', '160.160.0.173', 30, ['ether3'], { comment: 'Enlace hacia R2' }),
          ifc('ether4', '160.160.0.169', 30, ['ether4'], { comment: 'Enlace hacia R3' }),
          ifc('bridge1', '160.160.0.129', 27, [], { stub: true, comment: 'LAN R1 (/27)' }),
          ifc('loopback', '30.30.0.5', 32, [], { stub: true, comment: 'Router ID' }),
        ],
        ringStatic([
          ['160.160.0.0/26', '160.160.0.174', '160.160.0.170'],
          ['160.160.0.96/27', '160.160.0.170', '160.160.0.174'],
          ['160.160.0.64/27', '160.160.0.174', '160.160.0.170'],
          ['160.160.0.160/30', '160.160.0.174', '160.160.0.170'],
          ['160.160.0.164/30', '160.160.0.170', '160.160.0.174'],
          ['0.0.0.0/0', '160.160.0.174', '160.160.0.170'],
        ])
      ),
      dynRouter(
        2,
        410,
        400,
        '160.160.0.1',
        [
          ifc('ether4', '160.160.0.174', 30, ['ether4'], { comment: 'Enlace hacia R1' }),
          ifc('ether3', '160.160.0.161', 30, ['ether3'], { comment: 'Enlace hacia R4' }),
          ifc('bridge2', '160.160.0.1', 26, [], { stub: true, comment: 'LAN R2 (/26)' }),
          ifc('loopback', '30.30.0.6', 32, [], { stub: true, comment: 'Router ID' }),
        ],
        ringStatic([
          ['160.160.0.128/27', '160.160.0.173', '160.160.0.162'],
          ['160.160.0.96/27', '160.160.0.162', '160.160.0.173'],
          ['160.160.0.64/27', '160.160.0.162', '160.160.0.173'],
          ['160.160.0.168/30', '160.160.0.173', '160.160.0.162'],
          ['160.160.0.164/30', '160.160.0.162', '160.160.0.173'],
          ['0.0.0.0/0', '160.160.0.162', '160.160.0.173'],
        ])
      ),
      dynRouter(
        3,
        410,
        85,
        '160.160.0.97',
        [
          ifc('ether3', '160.160.0.170', 30, ['ether3'], { comment: 'Enlace hacia R1' }),
          ifc('ether4', '160.160.0.166', 30, ['ether4'], { comment: 'Enlace hacia R4' }),
          ifc('bridge3', '160.160.0.97', 27, [], { stub: true, comment: 'LAN R3 (/27)' }),
          ifc('loopback', '30.30.0.7', 32, [], { stub: true, comment: 'Router ID' }),
        ],
        ringStatic([
          ['160.160.0.128/27', '160.160.0.169', '160.160.0.165'],
          ['160.160.0.0/26', '160.160.0.165', '160.160.0.169'],
          ['160.160.0.64/27', '160.160.0.165', '160.160.0.169'],
          ['160.160.0.172/30', '160.160.0.169', '160.160.0.165'],
          ['160.160.0.160/30', '160.160.0.165', '160.160.0.169'],
          ['0.0.0.0/0', '160.160.0.165', '160.160.0.169'],
        ])
      ),
      dynRouter(
        4,
        680,
        240,
        '160.160.0.65',
        [
          ifc('ether1', '192.168.20.251', 24, ['ether1'], { comment: 'WAN' }),
          ifc('ether3', '160.160.0.162', 30, ['ether3'], { comment: 'Enlace hacia R2' }),
          ifc('ether4', '160.160.0.165', 30, ['ether4'], { comment: 'Enlace hacia R3' }),
          ifc('bridge4', '160.160.0.65', 27, [], { stub: true, comment: 'LAN R4 (/27)' }),
          ifc('loopback', '30.30.0.8', 32, [], { stub: true, comment: 'Router ID' }),
        ],
        [
          ...ringStatic([
            ['160.160.0.128/27', '160.160.0.161', '160.160.0.166'],
            ['160.160.0.0/26', '160.160.0.161', '160.160.0.166'],
            ['160.160.0.96/27', '160.160.0.166', '160.160.0.161'],
            ['160.160.0.172/30', '160.160.0.161', '160.160.0.166'],
            ['160.160.0.168/30', '160.160.0.166', '160.160.0.161'],
          ]),
          sr('0.0.0.0/0', '192.168.20.1', 1, { keep: true, checkGateway: true, comment: 'ISP' }),
        ],
        { originateDefault: true, nat: { outIface: 'ether1' } }
      ),
      cloud(880, 240, {
        ifaces: [ifc('isp', '192.168.20.1', 24, ['ISP']), ifc('dns', '8.8.8.8', 24, [], { stub: true })],
      }),
    ],
    links: [
      link('l12', 'r1', 'ether3', 'r2', 'ether4'),
      link('l13', 'r1', 'ether4', 'r3', 'ether3'),
      link('l24', 'r2', 'ether3', 'r4', 'ether3'),
      link('l34', 'r3', 'ether4', 'r4', 'ether4'),
      link('l4i', 'r4', 'ether1', 'inet', 'ISP'),
    ],
  },

  'topo-m2-triangle': {
    id: 'topo-m2-triangle',
    title: 'Triángulo 3 Routers hAP lite (VLSM 192.168.100.0/24 — RIP v2 / Estático)',
    core: 'r1',
    protocols: ['rip', 'static'],
    devices: [
      cloud(110, 235),
      dynRouter(
        1,
        360,
        235,
        '192.168.100.1',
        [
          ifc('ether1', '100.64.0.2', 24, ['ether1'], { comment: 'WAN' }),
          ifc('ether2', '192.168.100.41', 30, ['ether2'], { comment: 'Enlace hacia R2' }),
          ifc('ether3', '192.168.100.50', 30, ['ether3'], { comment: 'Enlace hacia R3' }),
          ifc('bridge1', '192.168.100.1', 28, [], { stub: true, comment: 'LAN R1 (/28)' }),
        ],
        [
          ...ringStatic([
            ['192.168.100.16/28', '192.168.100.42', '192.168.100.49'],
            ['192.168.100.32/29', '192.168.100.49', '192.168.100.42'],
            ['192.168.100.44/30', '192.168.100.42', '192.168.100.49'],
          ]),
          sr('0.0.0.0/0', '100.64.0.1', 1, { keep: true, checkGateway: true, comment: 'ISP' }),
        ],
        { originateDefault: true, nat: { outIface: 'ether1' } }
      ),
      dynRouter(
        2,
        700,
        100,
        '192.168.100.17',
        [
          ifc('ether2', '192.168.100.42', 30, ['ether2'], { comment: 'Enlace hacia R1' }),
          ifc('ether3', '192.168.100.45', 30, ['ether3'], { comment: 'Enlace hacia R3' }),
          ifc('bridge2', '192.168.100.17', 28, [], { stub: true, comment: 'LAN R2 (/28)' }),
        ],
        ringStatic([
          ['192.168.100.0/28', '192.168.100.41', '192.168.100.46'],
          ['192.168.100.32/29', '192.168.100.46', '192.168.100.41'],
          ['192.168.100.48/30', '192.168.100.46', '192.168.100.41'],
          ['0.0.0.0/0', '192.168.100.41', '192.168.100.46'],
        ])
      ),
      dynRouter(
        3,
        700,
        370,
        '192.168.100.33',
        [
          ifc('ether2', '192.168.100.49', 30, ['ether2'], { comment: 'Enlace hacia R1' }),
          ifc('ether3', '192.168.100.46', 30, ['ether3'], { comment: 'Enlace hacia R2' }),
          ifc('bridge3', '192.168.100.33', 29, [], { stub: true, comment: 'LAN R3 (/29)' }),
        ],
        ringStatic([
          ['192.168.100.0/28', '192.168.100.50', '192.168.100.45'],
          ['192.168.100.16/28', '192.168.100.45', '192.168.100.50'],
          ['192.168.100.40/30', '192.168.100.45', '192.168.100.50'],
          ['0.0.0.0/0', '192.168.100.50', '192.168.100.45'],
        ])
      ),
    ],
    links: [
      link('l1i', 'inet', 'ISP', 'r1', 'ether1'),
      link('l12', 'r1', 'ether2', 'r2', 'ether2'),
      link('l13', 'r1', 'ether3', 'r3', 'ether2'),
      link('l23', 'r2', 'ether3', 'r3', 'ether3'),
    ],
  },

  'topo-m3-vlan': {
    id: 'topo-m3-vlan',
    title: 'Router Troncal 802.1Q + hAP lite TC (Bridge VLAN Filtering)',
    core: 'rv',
    protocols: ['static'],
    devices: [
      cloud(90, 240),
      {
        id: 'rv',
        kind: 'router',
        identity: 'R-VLAN',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        x: 320,
        y: 240,
        primary: '10.1.0.1',
        ifaces: [
          ifc('ether4', '100.64.0.2', 24, ['ether4'], { comment: 'WAN' }),
          ifc('VLAN1001', '10.1.0.1', 24, ['ether1'], { vlan: 1001 }),
          ifc('VLAN1002', '10.2.0.1', 24, ['ether1'], { vlan: 1002 }),
          ifc('VLAN1003', '10.3.0.1', 24, ['ether1'], { vlan: 1003 }),
        ],
        staticRoutes: [sr('0.0.0.0/0', '100.64.0.1', 1, { keep: true, comment: 'WAN' })],
        nat: { outIface: 'ether4' },
        firewall: { isolate: ['VLAN1001', 'VLAN1002', 'VLAN1003'], list: 'VLANS' },
      },
      {
        id: 'sw_hap',
        kind: 'switch',
        identity: 'R2-VLAN-SW',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        x: 560,
        y: 240,
        ifaces: [],
        staticRoutes: [],
        bridge: {
          name: 'SWITCH',
          vlanFiltering: true,
          ports: ['ether1', 'ether2', 'ether3', 'ether4'],
          pvid: { ether1: 1, ether2: 1001, ether3: 1002, ether4: 1003 },
          tagged: { ether1: [1001, 1002, 1003] },
        },
      },
      host('pc1001', 'PC-V1001', 'pc', 820, 95, '10.1.0.10', '10.1.0.1'),
      host('pc1002', 'PC-V1002', 'pc', 820, 240, '10.2.0.10', '10.2.0.1'),
      host('pc1003', 'PC-V1003', 'pc', 820, 385, '10.3.0.10', '10.3.0.1'),
    ],
    links: [
      link('l-wan', 'inet', 'ISP', 'rv', 'ether4'),
      link('l-trunk', 'rv', 'ether1', 'sw_hap', 'ether1', 'trunk'),
      link('l-v1', 'sw_hap', 'ether2', 'pc1001', 'eth0'),
      link('l-v2', 'sw_hap', 'ether3', 'pc1002', 'eth0'),
      link('l-v3', 'sw_hap', 'ether4', 'pc1003', 'eth0'),
    ],
  },

  'topo-m4-ptp-sin-vlan': {
    id: 'topo-m4-ptp-sin-vlan',
    title: '4.1 PtP LDF 5 (5180 MHz) sin VLANs entre PROVEEDOR y ROUTER_LOCAL (10.0.0.0/24)',
    core: 'prov',
    protocols: ['static'],
    devices: [
      cloud(80, 105),
      {
        id: 'prov',
        kind: 'router',
        identity: 'PROVEEDOR',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        x: 300,
        y: 105,
        primary: '10.0.0.1',
        ifaces: [
          ifc('ether4', '100.64.0.2', 24, ['ether4'], { comment: 'WAN' }),
          ifc('ether1', '10.0.0.1', 24, ['ether1'], { comment: 'LAN 10.0.0.0/24' }),
        ],
        staticRoutes: [sr('0.0.0.0/0', '100.64.0.1', 1, { keep: true, comment: 'ISP' })],
        nat: { outIface: 'ether4' },
      },
      {
        id: 'em1',
        kind: 'antenna',
        identity: 'EMISOR',
        model: 'LDF 5 (RBLDF-5nD)',
        img: IMG.ldf5,
        x: 560,
        y: 105,
        primary: '10.0.0.2',
        ifaces: [ifc('bridge1', '10.0.0.2', 24, null)],
        bridge: { name: 'bridge1', ports: ['ether1', 'wlan1'] },
        wireless: { wlan1: { mode: 'bridge', ssid: 'ENLACE_TRONCAL', band: '5ghz-a/n', freq: 5180, width: '20/40mhz-Ce' } },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true })],
      },
      {
        id: 'rec1',
        kind: 'antenna',
        identity: 'RECEPTOR',
        model: 'LDF 5 (RBLDF-5nD)',
        img: IMG.ldf5,
        x: 830,
        y: 105,
        primary: '10.0.0.3',
        ifaces: [ifc('bridge1', '10.0.0.3', 24, null)],
        bridge: { name: 'bridge1', ports: ['wlan1', 'ether1'] },
        wireless: { wlan1: { mode: 'station-bridge', ssid: 'ENLACE_TRONCAL', band: '5ghz-a/n', freq: 5180, width: '20/40mhz-Ce' } },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true })],
      },
      {
        id: 'rlocal',
        kind: 'router',
        identity: 'ROUTER_LOCAL',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        x: 560,
        y: 350,
        primary: '10.0.0.6',
        ifaces: [ifc('bridge1', '10.0.0.6', 24, null, { comment: 'Bridge L2 Local' })],
        bridge: { name: 'bridge1', ports: ['ether1', 'ether2', 'ether3'] },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true, comment: 'Gateway PROVEEDOR' })],
      },
      host('pc1', 'PC1', 'pc', 240, 290, '10.0.0.10', '10.0.0.1'),
      host('pc2', 'PC2', 'pc', 240, 405, '10.0.0.20', '10.0.0.1'),
    ],
    links: [
      link('l-wan', 'inet', 'ISP', 'prov', 'ether4'),
      link('l-pe', 'prov', 'ether1', 'em1', 'ether1'),
      link('l-ptp', 'em1', 'wlan1', 'rec1', 'wlan1', 'wifi', { rf: { signal: -56, ccq: 97, rate: '144Mbps' } }),
      link('l-rl', 'rec1', 'ether1', 'rlocal', 'ether1'),
      link('l-pc1', 'rlocal', 'ether2', 'pc1', 'eth0'),
      link('l-pc2', 'rlocal', 'ether3', 'pc2', 'eth0'),
    ],
  },

  'topo-m4-ptp-vlan': {
    id: 'topo-m4-ptp-vlan',
    title: '4.2 PtP LDF 5 (5180 MHz) con VLAN 10 y VLAN 20 entre PROVEEDOR y ROUTER_LOCAL',
    core: 'prov',
    protocols: ['static'],
    devices: [
      cloud(80, 105),
      {
        id: 'prov',
        kind: 'router',
        identity: 'PROVEEDOR',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        x: 300,
        y: 105,
        primary: '10.0.0.1',
        ifaces: [
          ifc('ether4', '100.64.0.2', 24, ['ether4'], { comment: 'WAN' }),
          ifc('ether1', '10.0.0.1', 24, ['ether1'], { comment: 'Gestión Radios L2' }),
          ifc('VLAN10', '10.10.0.1', 24, ['ether1'], { vlan: 10, comment: 'Gateway VLAN 10' }),
          ifc('VLAN20', '10.20.0.1', 24, ['ether1'], { vlan: 20, comment: 'Gateway VLAN 20' }),
        ],
        staticRoutes: [sr('0.0.0.0/0', '100.64.0.1', 1, { keep: true, comment: 'ISP' })],
        nat: { outIface: 'ether4' },
        firewall: { isolate: ['VLAN10', 'VLAN20'], list: 'VLANS' },
      },
      {
        id: 'em1',
        kind: 'antenna',
        identity: 'EMISOR',
        model: 'LDF 5 (RBLDF-5nD)',
        img: IMG.ldf5,
        x: 560,
        y: 105,
        primary: '10.0.0.2',
        ifaces: [ifc('bridge1', '10.0.0.2', 24, null)],
        bridge: { name: 'bridge1', ports: ['ether1', 'wlan1'] },
        wireless: { wlan1: { mode: 'bridge', ssid: 'ENLACE_TRONCAL', band: '5ghz-a/n', freq: 5180, width: '20/40mhz-Ce' } },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true })],
      },
      {
        id: 'rec1',
        kind: 'antenna',
        identity: 'RECEPTOR',
        model: 'LDF 5 (RBLDF-5nD)',
        img: IMG.ldf5,
        x: 830,
        y: 105,
        primary: '10.0.0.3',
        ifaces: [ifc('bridge1', '10.0.0.3', 24, null)],
        bridge: { name: 'bridge1', ports: ['wlan1', 'ether1'] },
        wireless: { wlan1: { mode: 'station-bridge', ssid: 'ENLACE_TRONCAL', band: '5ghz-a/n', freq: 5180, width: '20/40mhz-Ce' } },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true })],
      },
      {
        id: 'rlocal',
        kind: 'router',
        identity: 'ROUTER_LOCAL',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        x: 560,
        y: 350,
        primary: '10.0.0.6',
        ifaces: [ifc('bridge1', '10.0.0.6', 24, ['ether1'], { comment: 'Gestión Switch VLAN' })],
        bridge: {
          name: 'bridge1',
          vlanFiltering: true,
          ports: ['ether1', 'ether2', 'ether3'],
          pvid: { ether1: 1, ether2: 10, ether3: 20 },
          tagged: { ether1: [10, 20] },
        },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true })],
      },
      host('pc_v10', 'PC-VLAN10', 'pc', 240, 290, '10.10.0.10', '10.10.0.1'),
      host('pc_v20', 'PC-VLAN20', 'pc', 240, 405, '10.20.0.10', '10.20.0.1'),
    ],
    links: [
      link('l-wan', 'inet', 'ISP', 'prov', 'ether4'),
      link('l-pe', 'prov', 'ether1', 'em1', 'ether1', 'trunk'),
      link('l-ptp', 'em1', 'wlan1', 'rec1', 'wlan1', 'wifi', { rf: { signal: -56, ccq: 97, rate: '144Mbps' } }),
      link('l-rl', 'rec1', 'ether1', 'rlocal', 'ether1', 'trunk'),
      link('l-v10', 'rlocal', 'ether2', 'pc_v10', 'eth0'),
      link('l-v20', 'rlocal', 'ether3', 'pc_v20', 'eth0'),
    ],
  },

  'topo-m4-ptmp-sin-vlan': {
    id: 'topo-m4-ptmp-sin-vlan',
    title: '4.3 PtMP OmniTik (5745 MHz) + LDF 5 sin VLANs (10.0.0.0/24)',
    core: 'prov',
    protocols: ['static'],
    devices: [
      cloud(80, 95),
      {
        id: 'prov',
        kind: 'router',
        identity: 'PROVEEDOR',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        x: 295,
        y: 95,
        primary: '10.0.0.1',
        ifaces: [
          ifc('ether1', '100.64.0.2', 24, ['ether1'], { comment: 'WAN' }),
          ifc('ether2', '10.0.0.1', 24, ['ether2'], { comment: 'LAN 10.0.0.0/24' }),
        ],
        staticRoutes: [sr('0.0.0.0/0', '100.64.0.1', 1, { keep: true, comment: 'ISP' })],
        nat: { outIface: 'ether1' },
      },
      {
        id: 'em1',
        kind: 'antenna',
        identity: 'EMISOR1',
        model: 'LDF 5 (RBLDF-5nD)',
        img: IMG.ldf5,
        x: 550,
        y: 95,
        primary: '10.0.0.2',
        ifaces: [ifc('bridge1', '10.0.0.2', 24, null)],
        bridge: { name: 'bridge1', ports: ['ether1', 'wlan1'] },
        wireless: { wlan1: { mode: 'bridge', ssid: 'ENLACE_TRONCAL', band: '5ghz-a/n', freq: 5180, width: '20/40mhz-Ce' } },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true })],
      },
      {
        id: 'rec1',
        kind: 'antenna',
        identity: 'RECEPTOR1',
        model: 'LDF 5 (RBLDF-5nD)',
        img: IMG.ldf5,
        x: 835,
        y: 95,
        primary: '10.0.0.3',
        ifaces: [ifc('bridge1', '10.0.0.3', 24, null)],
        bridge: { name: 'bridge1', ports: ['wlan1', 'ether1'] },
        wireless: { wlan1: { mode: 'station-bridge', ssid: 'ENLACE_TRONCAL', band: '5ghz-a/n', freq: 5180, width: '20/40mhz-Ce' } },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true })],
      },
      {
        id: 'omni',
        kind: 'antenna',
        identity: 'OMNITIK',
        model: 'OmniTIK 5 ac (RBOmniTikG-5HacD)',
        img: IMG.omnitik,
        x: 835,
        y: 265,
        primary: '10.0.0.4',
        ifaces: [ifc('bridge1', '10.0.0.4', 24, null)],
        bridge: { name: 'bridge1', ports: ['ether2', 'wlan1'], isolatedPorts: ['wlan1'] },
        wireless: { wlan1: { mode: 'ap-bridge', ssid: 'OMNITIK_PTMP', band: '5ghz-a/n/ac', freq: 5745, width: '20/40mhz-Ce' } },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true })],
      },
      {
        id: 'cpe1',
        kind: 'antenna',
        identity: 'RECEPTOR2-CPE',
        model: 'LDF 5 (RBLDF-5nD)',
        img: IMG.ldf5,
        x: 615,
        y: 380,
        primary: '10.0.0.5',
        ifaces: [ifc('bridge1', '10.0.0.5', 24, null)],
        bridge: { name: 'bridge1', ports: ['wlan1', 'ether1'] },
        wireless: { wlan1: { mode: 'station-bridge', ssid: 'OMNITIK_PTMP', band: '5ghz-a/n', freq: 5745, width: '20/40mhz-Ce' } },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true })],
      },
      {
        id: 'rlocal',
        kind: 'router',
        identity: 'ROUTER_LOCAL',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        x: 365,
        y: 355,
        primary: '10.0.0.6',
        ifaces: [ifc('bridge1', '10.0.0.6', 24, null, { comment: 'Bridge L2 + Wi-Fi 2.4GHz' })],
        bridge: { name: 'bridge1', ports: ['ether1', 'ether2', 'wlan1'] },
        wireless: { wlan1: { mode: 'ap-bridge', ssid: 'WIFI-LOCAL', band: '2ghz-b/g/n', freq: 2412, width: '20mhz' } },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true, comment: 'Gateway PROVEEDOR' })],
      },
      host('pc_local', 'PC-Local', 'pc', 110, 285, '10.0.0.10', '10.0.0.1'),
      host('mov_local', 'Movil-Local', 'phone', 110, 405, '10.0.0.20', '10.0.0.1', 'wlan0'),
    ],
    links: [
      link('l-wan', 'inet', 'ISP', 'prov', 'ether1'),
      link('l-pe', 'prov', 'ether2', 'em1', 'ether1'),
      link('l-ptp', 'em1', 'wlan1', 'rec1', 'wlan1', 'wifi', { rf: { signal: -58, ccq: 95, rate: '130Mbps' } }),
      link('l-ro', 'rec1', 'ether1', 'omni', 'ether2'),
      link('l-c1', 'omni', 'wlan1', 'cpe1', 'wlan1', 'wifi', { rf: { signal: -64, ccq: 90, rate: '104Mbps' } }),
      link('l-rl', 'cpe1', 'ether1', 'rlocal', 'ether1'),
      link('l-pc', 'rlocal', 'ether2', 'pc_local', 'eth0'),
      link('l-mov', 'rlocal', 'wlan1', 'mov_local', 'wlan0', 'wifi', { rf: { signal: -54, ccq: 95, rate: '65Mbps' } }),
    ],
  },

  'topo-m4-ptmp-vlan': {
    id: 'topo-m4-ptmp-vlan',
    title: '4.4 PtMP OmniTik (5745 MHz) + LDF 5 con VLAN 10 y VLAN 20',
    core: 'prov',
    protocols: ['static'],
    devices: [
      cloud(80, 95),
      {
        id: 'prov',
        kind: 'router',
        identity: 'PROVEEDOR',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        x: 295,
        y: 95,
        primary: '10.0.0.1',
        ifaces: [
          ifc('ether1', '100.64.0.2', 24, ['ether1'], { comment: 'WAN' }),
          ifc('ether2', '10.0.0.1', 24, ['ether2'], { comment: 'Gestión Radios L2' }),
          ifc('VLAN10', '10.10.0.1', 24, ['ether2'], { vlan: 10, comment: 'Gateway VLAN 10' }),
          ifc('VLAN20', '10.20.0.1', 24, ['ether2'], { vlan: 20, comment: 'Gateway VLAN 20' }),
        ],
        staticRoutes: [sr('0.0.0.0/0', '100.64.0.1', 1, { keep: true, comment: 'ISP' })],
        nat: { outIface: 'ether1' },
        firewall: { isolate: ['VLAN10', 'VLAN20'], list: 'VLANS' },
      },
      {
        id: 'em1',
        kind: 'antenna',
        identity: 'EMISOR1',
        model: 'LDF 5 (RBLDF-5nD)',
        img: IMG.ldf5,
        x: 550,
        y: 95,
        primary: '10.0.0.2',
        ifaces: [ifc('bridge1', '10.0.0.2', 24, null)],
        bridge: { name: 'bridge1', ports: ['ether1', 'wlan1'] },
        wireless: { wlan1: { mode: 'bridge', ssid: 'ENLACE_TRONCAL', band: '5ghz-a/n', freq: 5180, width: '20/40mhz-Ce' } },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true })],
      },
      {
        id: 'rec1',
        kind: 'antenna',
        identity: 'RECEPTOR1',
        model: 'LDF 5 (RBLDF-5nD)',
        img: IMG.ldf5,
        x: 835,
        y: 95,
        primary: '10.0.0.3',
        ifaces: [ifc('bridge1', '10.0.0.3', 24, null)],
        bridge: { name: 'bridge1', ports: ['wlan1', 'ether1'] },
        wireless: { wlan1: { mode: 'station-bridge', ssid: 'ENLACE_TRONCAL', band: '5ghz-a/n', freq: 5180, width: '20/40mhz-Ce' } },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true })],
      },
      {
        id: 'omni',
        kind: 'antenna',
        identity: 'OMNITIK',
        model: 'OmniTIK 5 ac (RBOmniTikG-5HacD)',
        img: IMG.omnitik,
        x: 835,
        y: 265,
        primary: '10.0.0.4',
        ifaces: [ifc('bridge1', '10.0.0.4', 24, null)],
        bridge: { name: 'bridge1', ports: ['ether2', 'wlan1'], isolatedPorts: ['wlan1'] },
        wireless: { wlan1: { mode: 'ap-bridge', ssid: 'OMNITIK_PTMP', band: '5ghz-a/n/ac', freq: 5745, width: '20/40mhz-Ce' } },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true })],
      },
      {
        id: 'cpe1',
        kind: 'antenna',
        identity: 'RECEPTOR2-CPE',
        model: 'LDF 5 (RBLDF-5nD)',
        img: IMG.ldf5,
        x: 615,
        y: 380,
        primary: '10.0.0.5',
        ifaces: [ifc('bridge1', '10.0.0.5', 24, null)],
        bridge: { name: 'bridge1', ports: ['wlan1', 'ether1'] },
        wireless: { wlan1: { mode: 'station-bridge', ssid: 'OMNITIK_PTMP', band: '5ghz-a/n', freq: 5745, width: '20/40mhz-Ce' } },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true })],
      },
      {
        id: 'rlocal',
        kind: 'router',
        identity: 'ROUTER_LOCAL',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        x: 365,
        y: 355,
        primary: '10.0.0.6',
        ifaces: [ifc('bridge1', '10.0.0.6', 24, ['ether1'], { comment: 'Gestión Switch/AP VLAN' })],
        bridge: {
          name: 'bridge1',
          vlanFiltering: true,
          ports: ['ether1', 'ether2', 'wlan1'],
          pvid: { ether1: 1, ether2: 10, wlan1: 20 },
          tagged: { ether1: [10, 20] },
        },
        wireless: { wlan1: { mode: 'ap-bridge', ssid: 'WIFI-VLAN20', band: '2ghz-b/g/n', freq: 2412, width: '20mhz' } },
        staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true })],
      },
      host('pc_v10', 'PC-VLAN10', 'pc', 110, 285, '10.10.0.10', '10.10.0.1'),
      host('mov_v20', 'Movil-VLAN20', 'phone', 110, 405, '10.20.0.20', '10.20.0.1', 'wlan0'),
    ],
    links: [
      link('l-wan', 'inet', 'ISP', 'prov', 'ether1'),
      link('l-pe', 'prov', 'ether2', 'em1', 'ether1', 'trunk'),
      link('l-ptp', 'em1', 'wlan1', 'rec1', 'wlan1', 'wifi', { rf: { signal: -58, ccq: 95, rate: '130Mbps' } }),
      link('l-ro', 'rec1', 'ether1', 'omni', 'ether2'),
      link('l-c1', 'omni', 'wlan1', 'cpe1', 'wlan1', 'wifi', { rf: { signal: -64, ccq: 90, rate: '104Mbps' } }),
      link('l-rl', 'cpe1', 'ether1', 'rlocal', 'ether1', 'trunk'),
      link('l-v10', 'rlocal', 'ether2', 'pc_v10', 'eth0'),
      link('l-v20', 'rlocal', 'wlan1', 'mov_v20', 'wlan0', 'wifi', { rf: { signal: -54, ccq: 95, rate: '65Mbps' } }),
    ],
  },

  'topo-m5-hotspot': {
    id: 'topo-m5-hotspot',
    title: 'HotSpot con portal cautivo y tickets',
    core: 'hs',
    protocols: ['static'],
    devices: [
      cloud(110, 230),
      {
        id: 'hs',
        kind: 'router',
        identity: 'HOTSPOT',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        x: 400,
        y: 230,
        primary: '10.50.0.1',
        ifaces: [ifc('ether1', '100.64.0.2', 24, ['ether1'], { comment: 'WAN' }), ifc('bridge1', '10.50.0.1', 24, null)],
        bridge: { name: 'bridge1', ports: ['ether2', 'wlan1'] },
        wireless: { wlan1: { mode: 'ap-bridge', ssid: 'Cafe Gabela', band: '2ghz-b/g/n', freq: 2412, width: '20mhz', open: true } },
        staticRoutes: [sr('0.0.0.0/0', '100.64.0.1', 1, { keep: true, comment: 'WAN' })],
        nat: { outIface: 'ether1' },
        hotspot: { iface: 'bridge1', dnsName: 'cafegabela.com' },
      },
      host('laptop', 'Laptop', 'pc', 720, 120, '10.50.0.10', '10.50.0.1'),
      host('movil', 'Movil', 'phone', 720, 340, '10.50.0.20', '10.50.0.1', 'wlan0'),
    ],
    links: [
      link('l-wan', 'inet', 'ISP', 'hs', 'ether1'),
      link('l-lap', 'hs', 'ether2', 'laptop', 'eth0'),
      link('l-wifi', 'hs', 'wlan1', 'movil', 'wlan0', 'wifi', { rf: { signal: -55, ccq: 94, rate: '65Mbps' } }),
    ],
  },

  'topo-m6-voip': {
    id: 'topo-m6-voip',
    title: 'VoIP con VirtualBox (Linux / Issabel PBX) y Softphones Linphone (192.168.10.0/24)',
    core: 'rlab',
    protocols: ['static'],
    devices: [
      cloud(110, 235),
      {
        id: 'rlab',
        kind: 'router',
        identity: 'Router-Lab',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        x: 390,
        y: 235,
        primary: '192.168.10.1',
        ifaces: [
          ifc('ether1', '100.64.0.2', 24, ['ether1'], { comment: 'WAN (DHCP Client)' }),
          ifc('bridge1', '192.168.10.1', 24, null, { comment: 'LAN VoIP 192.168.10.0/24' }),
        ],
        bridge: { name: 'bridge1', ports: ['ether2', 'ether3', 'wlan1'] },
        wireless: { wlan1: { mode: 'ap-bridge', ssid: 'VOIP-LAB', band: '2ghz-b/g/n', freq: 2412, width: '20mhz' } },
        staticRoutes: [sr('0.0.0.0/0', '100.64.0.1', 1, { keep: true, checkGateway: true, comment: 'WAN' })],
        nat: { outIface: 'ether1' },
      },
      {
        ...host('vm_pbx', 'VM-Issabel-PBX', 'pc', 760, 95, '192.168.10.10', '192.168.10.1'),
        model: 'VirtualBox (Bridged) · Linux + Issabel PBX',
      },
      {
        ...host('pc_lin', 'PC-Linphone', 'pc', 760, 235, '192.168.10.20', '192.168.10.1'),
        model: 'PC Softphone Linphone (Ext SIP 100)',
      },
      {
        ...host('mov_lin', 'Movil-Linphone', 'phone', 760, 375, '192.168.10.30', '192.168.10.1', 'wlan0'),
        model: 'Móvil Softphone Linphone (Ext SIP 101)',
      },
    ],
    links: [
      link('l-wan', 'inet', 'ISP', 'rlab', 'ether1'),
      link('l-pbx', 'rlab', 'ether2', 'vm_pbx', 'eth0'),
      link('l-pc', 'rlab', 'ether3', 'pc_lin', 'eth0'),
      link('l-mov', 'rlab', 'wlan1', 'mov_lin', 'wlan0', 'wifi', { rf: { signal: -53, ccq: 96, rate: '72.2Mbps' } }),
    ],
  },
};

export const DEFAULT_OPTS = {
  floating: true,
  recursiveStatic: false,
  fwIsolation: true,
  defaultForward: false,
  cpeL3Mode: false,
  hotspotAuth: { '10.50.0.20': true },
};

const NORM = {};
export function getScenario(id, opts = DEFAULT_OPTS) {
  const cpeL3 = String(id).startsWith('topo-m4-') && !!opts?.cpeL3Mode;
  const cacheKey = cpeL3 ? `${id}:l3` : id;
  if (NORM[cacheKey]) return NORM[cacheKey];
  const sc = SCENARIOS[id];
  if (!sc) return null;
  let rawDevices = sc.devices;
  if (cpeL3 && id === 'topo-m4-ptp-sin-vlan') {
    rawDevices = sc.devices.map((d) => {
      if (d.id === 'rec1') {
        return {
          ...d,
          bridge: null,
          ifaces: [
            ifc('wlan1', '10.0.0.3', 24, ['wlan1'], { comment: 'WAN RF (mode=station)' }),
            ifc('ether1', '192.168.50.1', 24, ['ether1'], { comment: 'LAN hacia ROUTER_LOCAL' }),
          ],
          wireless: { wlan1: { ...d.wireless.wlan1, mode: 'station' } },
          staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true, comment: 'WAN RF' })],
          nat: { outIface: 'wlan1' },
        };
      }
      if (d.id === 'rlocal') {
        return {
          ...d,
          primary: '192.168.88.1',
          bridge: { name: 'bridge1', ports: ['ether2', 'ether3'] },
          ifaces: [
            ifc('ether1', '192.168.50.2', 24, ['ether1'], { comment: 'WAN hacia RECEPTOR' }),
            ifc('bridge1', '192.168.88.1', 24, null, { comment: 'LAN Local' }),
          ],
          staticRoutes: [sr('0.0.0.0/0', '192.168.50.1', 1, { keep: true, comment: 'Gateway RECEPTOR' })],
          nat: { outIface: 'ether1' },
        };
      }
      if (d.id === 'pc1') {
        return host('pc1', 'PC1', 'pc', d.x, d.y, '192.168.88.10', '192.168.88.1');
      }
      if (d.id === 'pc2') {
        return host('pc2', 'PC2', 'pc', d.x, d.y, '192.168.88.20', '192.168.88.1');
      }
      return d;
    });
  } else if (cpeL3 && id === 'topo-m4-ptp-vlan') {
    // En 4.2 PtP + VLANs: RECEPTOR pasa a mode=station L3 sin bridge, interrumpiendo el tronco 802.1Q hacia ROUTER_LOCAL
    rawDevices = sc.devices.map((d) => {
      if (d.id === 'rec1') {
        return {
          ...d,
          bridge: null,
          ifaces: [
            ifc('wlan1', '10.0.0.3', 24, ['wlan1'], { comment: 'WAN RF (mode=station)' }),
            ifc('ether1', '192.168.50.1', 24, ['ether1'], { comment: 'LAN L3 (corta trunk 802.1Q)' }),
          ],
          wireless: { wlan1: { ...d.wireless.wlan1, mode: 'station' } },
          staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true, comment: 'WAN RF' })],
          nat: { outIface: 'wlan1' },
        };
      }
      return d;
    });
  } else if (cpeL3 && id === 'topo-m4-ptmp-sin-vlan') {
    rawDevices = sc.devices.map((d) => {
      if (d.id === 'cpe1') {
        return {
          ...d,
          bridge: null,
          ifaces: [
            ifc('wlan1', '10.0.0.5', 24, ['wlan1'], { comment: 'WAN RF (mode=station)' }),
            ifc('ether1', '192.168.50.1', 24, ['ether1'], { comment: 'LAN hacia ROUTER_LOCAL' }),
          ],
          wireless: { wlan1: { ...d.wireless.wlan1, mode: 'station' } },
          staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true, comment: 'WAN RF' })],
          nat: { outIface: 'wlan1' },
        };
      }
      if (d.id === 'rlocal') {
        return {
          ...d,
          primary: '192.168.88.1',
          bridge: { name: 'bridge1', ports: ['ether2', 'wlan1'] },
          ifaces: [
            ifc('ether1', '192.168.50.2', 24, ['ether1'], { comment: 'WAN hacia RECEPTOR2-CPE' }),
            ifc('bridge1', '192.168.88.1', 24, null, { comment: 'LAN + Wi-Fi 2.4GHz' }),
          ],
          staticRoutes: [sr('0.0.0.0/0', '192.168.50.1', 1, { keep: true, comment: 'Gateway RECEPTOR2-CPE' })],
          nat: { outIface: 'ether1' },
        };
      }
      if (d.id === 'pc_local') {
        return host('pc_local', 'PC-Local', 'pc', d.x, d.y, '192.168.88.10', '192.168.88.1');
      }
      if (d.id === 'mov_local') {
        return host('mov_local', 'Movil-Local', 'phone', d.x, d.y, '192.168.88.20', '192.168.88.1', 'wlan0');
      }
      return d;
    });
  } else if (cpeL3 && id === 'topo-m4-ptmp-vlan') {
    // En 4.2 PtMP + VLANs: RECEPTOR2-CPE pasa a mode=station L3 sin bridge, interrumpiendo las VLANs 10 y 20 hacia ROUTER_LOCAL
    rawDevices = sc.devices.map((d) => {
      if (d.id === 'cpe1') {
        return {
          ...d,
          bridge: null,
          ifaces: [
            ifc('wlan1', '10.0.0.5', 24, ['wlan1'], { comment: 'WAN RF (mode=station)' }),
            ifc('ether1', '192.168.50.1', 24, ['ether1'], { comment: 'LAN L3 (corta trunk 802.1Q)' }),
          ],
          wireless: { wlan1: { ...d.wireless.wlan1, mode: 'station' } },
          staticRoutes: [sr('0.0.0.0/0', '10.0.0.1', 1, { keep: true, comment: 'WAN RF' })],
          nat: { outIface: 'wlan1' },
        };
      }
      return d;
    });
  }
  const devs = {};
  const devices = rawDevices.map((d) => {
    const dd = {
      ...d,
      ifaces: d.ifaces.map((i) => (d.bridge && i.name === d.bridge.name && !i.ports ? { ...i, ports: d.bridge.ports } : i)),
    };
    devs[d.id] = dd;
    return dd;
  });
  const portLinks = {};
  for (const l of sc.links) {
    for (const end of [l.a, l.b]) {
      const k = `${end.dev}:${end.port}`;
      (portLinks[k] ||= []).push(l);
    }
  }
  NORM[cacheKey] = { ...sc, devices, devs, portLinks };
  return NORM[cacheKey];
}

// ---------------------------------------------------------------------------
// Capa 2
// ---------------------------------------------------------------------------
export const isUp = (ctx, l) => ctx.linkUp[l.id] !== false;
const otherEnd = (l, dev, port) => (l.a.dev === dev && l.a.port === port ? l.b : l.a);
export const linksAt = (sc, devId, port) => sc.portLinks[`${devId}:${port}`] || [];
export const primaryIp = (dev) => dev.primary || dev.ifaces.find((i) => i.ip)?.ip || null;
export const hasIp = (dev) => dev.ifaces.some((i) => i.ip);

export function ifaceRunning(ctx, dev, i) {
  if (i.stub || !(i.ports || []).length) return true;
  return i.ports.some((p) => linksAt(ctx.sc, dev.id, p).some((l) => isUp(ctx, l)));
}

export function portRunning(ctx, devId, port) {
  return linksAt(ctx.sc, devId, port).some((l) => isUp(ctx, l));
}

/** Endpoints L3 alcanzables en Capa 2 desde una interfaz (BFS por bridges/VLAN). */
export function l2Reach(ctx, devId, iface, ignoreDown = false) {
  const sc = ctx.sc;
  const out = [];
  const seen = new Set();
  const found = new Set();
  const q = [];
  const tag0 = iface.vlan ?? null;
  for (const port of iface.ports || []) {
    for (const l of linksAt(sc, devId, port)) q.push({ l, from: { dev: devId, port }, tag: tag0, path: [devId], links: [] });
  }
  while (q.length) {
    const s = q.shift();
    if (!ignoreDown && !isUp(ctx, s.l)) continue;
    const o = otherEnd(s.l, s.from.dev, s.from.port);
    const key = `${s.l.id}>${o.dev}:${o.port}:${s.tag}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const path = [...s.path, o.dev];
    const links = [...s.links, s.l.id];
    const D = sc.devs[o.dev];
    if (o.dev !== devId) {
      for (const i2 of D.ifaces) {
        if (i2.ip && (i2.ports || []).includes(o.port) && (i2.vlan ?? null) === s.tag) {
          const k = `${o.dev}:${i2.name}`;
          if (!found.has(k)) {
            found.add(k);
            out.push({ dev: o.dev, iface: i2, path, links });
          }
        }
      }
    }
    const br = D.bridge;
    if (!br || !br.ports.includes(o.port)) continue;
    let internal = s.tag;
    if (br.vlanFiltering) {
      if (s.tag === null) internal = br.pvid?.[o.port] ?? 1;
      else if ((br.tagged?.[o.port] || []).includes(s.tag)) internal = s.tag;
      else continue;
    }
    for (const ep of br.ports) {
      for (const l2 of linksAt(sc, o.dev, ep)) {
        if (l2 === s.l) continue;
        if (ep === o.port && (br.isolatedPorts || []).includes(ep) && !ctx.opts?.defaultForward) continue;
        let tag = internal;
        if (br.vlanFiltering) {
          if ((br.tagged?.[ep] || []).includes(internal)) tag = internal;
          else if ((br.pvid?.[ep] ?? 1) === internal) tag = null;
          else continue;
        }
        q.push({ l: l2, from: { dev: o.dev, port: ep }, tag, path, links });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Capa 3: tablas de rutas
// ---------------------------------------------------------------------------
export const costOf = (ctx, devId, ifname) => ctx.costs?.[`${devId}:${ifname}`] ?? 10;
const isDynamicProto = (p) => p === 'rip' || p === 'ospf';

function staticActiveFor(ctx, r) {
  if (r.keep) return true;
  if (ctx.protocol !== 'static') return false;
  return !r.floating || ctx.opts?.floating !== false;
}

/** Vecindades RIP/OSPF (usa el estado de enlaces "visto" por el protocolo). */
export function adjacency(rctx) {
  const sc = rctx.sc;
  const adj = {};
  if (!isDynamicProto(rctx.protocol)) return adj;
  for (const r of sc.devices.filter((d) => d.dynamic)) {
    adj[r.id] = [];
    for (const i of r.ifaces) {
      if (!i.ip || i.stub || !ifaceRunning(rctx, r, i)) continue;
      for (const e of l2Reach(rctx, r.id, i)) {
        const nd = sc.devs[e.dev];
        if (!nd.dynamic || !inSubnet(e.iface.ip, i.ip, i.prefix)) continue;
        adj[r.id].push({ to: nd.id, viaIface: i.name, localIp: i.ip, remoteIp: e.iface.ip, remoteIface: e.iface.name, cost: costOf(rctx, r.id, i.name) });
      }
    }
  }
  return adj;
}

function spf(adj, src, rip) {
  const dist = { [src]: 0 };
  const first = { [src]: [] };
  const done = new Set();
  for (;;) {
    let u = null;
    for (const k of Object.keys(dist)) if (!done.has(k) && (u === null || dist[k] < dist[u])) u = k;
    if (u === null) break;
    done.add(u);
    for (const e of adj[u] || []) {
      const nd = dist[u] + (rip ? 1 : e.cost);
      const fh = u === src ? [e] : first[u];
      if (dist[e.to] === undefined || nd < dist[e.to]) {
        dist[e.to] = nd;
        first[e.to] = [...fh];
      } else if (nd === dist[e.to] && !rip) {
        for (const f of fh) if (!first[e.to].some((x) => x.remoteIp === f.remoteIp)) first[e.to].push(f);
      }
    }
  }
  return { dist, first };
}

function dynamicRoutes(phys, rctx, dev, adj) {
  if (!dev.dynamic || !isDynamicProto(rctx.protocol)) return [];
  const rip = rctx.protocol === 'rip';
  const { dist, first } = spf(adj, dev.id, rip);
  const own = new Set(dev.ifaces.filter((i) => i.ip && ifaceRunning(rctx, dev, i)).map((i) => cidrOf(i.ip, i.prefix)));
  const best = {};
  for (const X of rctx.sc.devices.filter((d) => d.dynamic && d.id !== dev.id)) {
    if (dist[X.id] === undefined) continue;
    const nets = X.ifaces
      .filter((i) => i.ip && ifaceRunning(rctx, X, i))
      .map((i) => ({ dst: cidrOf(i.ip, i.prefix), add: rip ? 1 : costOf(rctx, X.id, i.name) }));
    if (X.originateDefault) nets.push({ dst: '0.0.0.0/0', add: 1, ext: true });
    for (const n of nets) {
      if (own.has(n.dst)) continue;
      const m = dist[X.id] + n.add;
      const b = best[n.dst];
      if (!b || m < b.metric) best[n.dst] = { metric: m, hops: [...first[X.id]], ext: n.ext };
      else if (m === b.metric && !rip) {
        for (const f of first[X.id]) if (!b.hops.some((h) => h.remoteIp === f.remoteIp)) b.hops.push(f);
      }
    }
  }
  const routes = [];
  for (const [dst, b] of Object.entries(best)) {
    if (rip && b.metric > 15) continue;
    // El kernel retira al instante los gateways cuya interfaz cayó (aunque el protocolo aún no converja)
    const hops = b.hops.filter((h) => {
      const i = dev.ifaces.find((x) => x.name === h.viaIface);
      return i && ifaceRunning(phys, dev, i);
    });
    if (!hops.length) continue;
    routes.push({
      dst,
      gw: hops[0].remoteIp,
      gws: hops.map((h) => h.remoteIp),
      iface: hops[0].viaIface,
      distance: rip ? 120 : 110,
      type: rip ? 'r' : 'o',
      metric: b.metric,
      ext: b.ext,
      active: true,
    });
  }
  return routes;
}

/** Verifica por BFS si desde firstHopDevId existe camino activo hacia dstCidr sin regresar por fromDevId. */
function hasRecursivePath(rctx, fromDevId, firstHopDevId, dstCidr) {
  const sc = rctx.sc;
  const isDefault = dstCidr === '0.0.0.0/0';
  const hasCloud = sc.devices.some((d) => d.kind === 'cloud');
  const [dstNet, dstPref] = splitCidr(dstCidr);

  const matchesTarget = (dev) => {
    if (isDefault) return hasCloud ? dev.kind === 'cloud' : !!dev.originateDefault;
    return dev.ifaces.some((i) => i.ip && ifaceRunning(rctx, dev, i) && inSubnet(i.ip, dstNet, dstPref));
  };

  const visited = new Set([fromDevId, firstHopDevId]);
  const queue = [firstHopDevId];
  while (queue.length) {
    const curId = queue.shift();
    const curDev = sc.devs[curId];
    if (!curDev) continue;
    if (matchesTarget(curDev)) return true;
    for (const i of curDev.ifaces) {
      if (!i.ip || i.stub || !ifaceRunning(rctx, curDev, i)) continue;
      for (const ep of l2Reach(rctx, curId, i)) {
        if (!inSubnet(ep.iface.ip, i.ip, i.prefix)) continue;
        if (!visited.has(ep.dev)) {
          visited.add(ep.dev);
          queue.push(ep.dev);
        }
      }
    }
  }
  return false;
}

function buildTable(phys, rctx, dev, adj) {
  const routes = [];
  for (const i of dev.ifaces) {
    if (!i.ip) continue;
    const run = ifaceRunning(phys, dev, i);
    routes.push({ dst: cidrOf(i.ip, i.prefix), gw: null, iface: i.name, distance: 0, type: 'C', active: run, prefSrc: i.ip });
  }
  for (const r of dev.staticRoutes || []) {
    if (!staticActiveFor(phys, r)) continue;
    const outIf = dev.ifaces.find((i) => i.ip && ifaceRunning(phys, dev, i) && inSubnet(r.gw, i.ip, i.prefix));
    let reachable = !!outIf;
    // check-gateway sondea el gateway: usa el estado "visto" tras el intervalo de sondeo
    if (reachable && r.checkGateway) {
      const gwEp = l2Reach(rctx, dev.id, outIf).find((e) => e.iface.ip === r.gw);
      reachable = !!gwEp;
      if (reachable && rctx.protocol === 'static' && rctx.opts?.recursiveStatic) {
        reachable = hasRecursivePath(rctx, dev.id, gwEp.dev, r.dst);
      }
    }
    routes.push({ dst: r.dst, gw: r.gw, iface: outIf?.name || '', distance: r.distance, type: 'S', active: reachable, checkGateway: !!r.checkGateway, floating: !!r.floating, comment: r.comment });
  }
  routes.push(...dynamicRoutes(phys, rctx, dev, adj));
  const best = {};
  for (const r of routes) {
    if (!r.active) continue;
    if (!best[r.dst] || r.distance < best[r.dst].distance) best[r.dst] = r;
  }
  for (const r of routes) {
    r.selected = best[r.dst] === r;
    if (r.type === 'C') r.flags = r.active ? 'DAC' : 'DC';
    else if (r.type === 'S') r.flags = r.selected ? 'AS' : 'S';
    else r.flags = r.selected ? `DA${r.type}` : `D${r.type}`;
    r.unreachable = !r.active;
  }
  routes.sort((a, b) => {
    const [na, pa] = splitCidr(a.dst);
    const [nb, pb] = splitCidr(b.dst);
    return ipToInt(na) - ipToInt(nb) || pa - pb || a.distance - b.distance;
  });
  return routes;
}

export function computeTables(phys, rctx) {
  const adj = adjacency(rctx);
  const tables = {};
  for (const d of phys.sc.devices) if (hasIp(d)) tables[d.id] = buildTable(phys, rctx, d, adj);
  return { tables, adj };
}

export function lookup(table, ip) {
  let best = null;
  for (const r of table || []) {
    if (!r.selected) continue;
    const [n, p] = splitCidr(r.dst);
    if (!inSubnet(ip, n, p)) continue;
    if (!best || p > splitCidr(best.dst)[1]) best = r;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Reenvío de paquetes
// ---------------------------------------------------------------------------
function trace(phys, tables, { fromDev, srcIp, dstIp, reply = false, nat = null, natStack = null, ttl = 64 }) {
  const sc = phys.sc;
  let cur = fromDev;
  let inIface = null;
  let curSrc = srcIp;
  let curDst = dstIp;
  let stack = natStack ? [...natStack] : nat ? [nat] : [];
  const segs = [];
  const hops = [];
  const end = (status, extra = {}) => ({
    status,
    segs,
    hops,
    ttl,
    endDev: cur,
    natStack: stack,
    natEntry: stack[stack.length - 1] || null,
    finalSrc: curSrc,
    inIface,
    ...extra,
  });

  for (let guard = 0; guard < 200; guard++) {
    const dev = sc.devs[cur];
    if (dev.ifaces.some((i) => i.ip === curDst)) {
      const topNat = reply ? stack[stack.length - 1] : null;
      if (topNat && topNat.dev === cur && curDst === topNat.publicIp && topNat.origSrc !== curDst) {
        curDst = topNat.origSrc; // des-NAT en cascada (conntrack de masquerade)
        stack = stack.slice(0, -1);
        if (dev.ifaces.some((i) => i.ip === curDst)) return end('ok');
      } else {
        return end('ok');
      }
    }
    if (cur !== fromDev) {
      ttl -= 1;
      if (ttl <= 0) return end('ttl', { at: cur });
    }
    const route = lookup(tables[cur], curDst);
    if (!route) return end('no-route', { at: cur });
    const outIf = dev.ifaces.find((i) => i.name === route.iface);
    const nh = route.type === 'C' ? curDst : route.gw;

    if (dev.firewall && phys.opts.fwIsolation && inIface && inIface !== outIf.name && dev.firewall.isolate.includes(inIface) && dev.firewall.isolate.includes(outIf.name)) {
      return end('fw', { at: cur, outIface: outIf.name });
    }
    if (dev.hotspot && !reply && inIface === dev.hotspot.iface && outIf.name !== dev.hotspot.iface && !phys.opts.hotspotAuth?.[curSrc]) {
      return end('hotspot', { at: cur });
    }
    if (!reply && dev.nat && outIf.name === dev.nat.outIface && curSrc !== outIf.ip) {
      stack.push({ dev: cur, publicIp: outIf.ip, origSrc: curSrc });
      curSrc = outIf.ip;
    }
    const ep = l2Reach(phys, cur, outIf).find((e) => e.iface.ip === nh);
    if (!ep) {
      const ghost = l2Reach(phys, cur, outIf, true).find((e) => e.iface.ip === nh);
      if (ghost) {
        const k = ghost.links.findIndex((id) => phys.linkUp[id] === false);
        return end('link-down', { at: cur, nh, blocked: ghost.links[k], partial: { devs: ghost.path.slice(0, k + 1), links: ghost.links.slice(0, k) } });
      }
      return end('arp', { at: cur, nh });
    }
    segs.push({ devs: ep.path, links: ep.links });
    hops.push({ dev: ep.dev, ip: ep.iface.ip, natDepth: stack.length });
    inIface = ep.iface.name;
    cur = ep.dev;
  }
  return end('ttl', { at: cur });
}

export function resolveTarget(sc, token) {
  if (ipToInt(token) !== null) return token;
  const d = sc.devices.find((x) => x.identity.toLowerCase() === String(token).toLowerCase() || x.id === token);
  return d ? primaryIp(d) : null;
}

export function runPing(phys, tables, srcDevId, dstIp) {
  const sc = phys.sc;
  const src = sc.devs[srcDevId];
  const srcIp = primaryIp(src);
  if (src.ifaces.some((i) => i.ip === dstIp)) {
    return { ok: true, srcDev: srcDevId, srcIp, dstIp, fwd: { status: 'ok', segs: [], hops: [], ttl: 64 }, ret: { status: 'ok', segs: [], hops: [], ttl: 64 }, ttl: 64 };
  }
  const fwd = trace(phys, tables, { fromDev: srcDevId, srcIp, dstIp });
  if (fwd.status !== 'ok') return { ok: false, srcDev: srcDevId, srcIp, dstIp, fwd, ret: null };
  const ret = trace(phys, tables, { fromDev: fwd.endDev, srcIp: dstIp, dstIp: fwd.finalSrc, reply: true, natStack: fwd.natStack });
  const ok = ret.status === 'ok' && ret.endDev === srcDevId;
  return { ok, srcDev: srcDevId, srcIp, dstIp, fwd, ret, ttl: ret.ttl };
}

export function runTraceroute(phys, tables, srcDevId, dstIp) {
  const res = runPing(phys, tables, srcDevId, dstIp);
  const { fwd, srcIp } = res;
  const fullStack = fwd.natStack || [];
  const lines = fwd.hops.map((h, k) => {
    const activeStack = fullStack.slice(0, h.natDepth ?? 0);
    const replyDst = activeStack.length ? activeStack[activeStack.length - 1].publicIp : srcIp;
    const back = trace(phys, tables, { fromDev: h.dev, srcIp: h.ip, dstIp: replyDst, reply: true, natStack: activeStack });
    const isLast = k === fwd.hops.length - 1 && fwd.status === 'ok';
    return { addr: isLast ? dstIp : h.ip, dev: h.dev, ok: back.status === 'ok' };
  });
  if (fwd.status !== 'ok') for (let i = 0; i < 3; i++) lines.push({ addr: '', ok: false });
  return { ...res, hopsOut: lines };
}

// ---------------------------------------------------------------------------
// Explicaciones y salidas de consola
// ---------------------------------------------------------------------------
const nameOf = (sc, id) => sc.devs[id]?.identity || id;

export function explain(phys, res, converging) {
  const sc = phys.sc;
  const describe = (t, phase) => {
    const at = nameOf(sc, t.at);
    const pre = phase === 'ret' ? 'La ida llegó, pero la respuesta falla: ' : '';
    switch (t.status) {
      case 'link-down': {
        const l = sc.links.find((x) => x.id === t.blocked);
        const where = l ? `${nameOf(sc, l.a.dev)} ${l.a.port} ↔ ${nameOf(sc, l.b.dev)} ${l.b.port}` : 'un enlace';
        let s = `${pre}${at} envía hacia ${t.nh}, pero el enlace ${where} está cortado (${l?.kind === 'wifi' ? 'radioenlace caído' : 'sin ARP'}).`;
        const hasFloating = sc.devices.some((x) => (x.staticRoutes || []).some((r) => r.floating));
        if (converging) s += ' El protocolo todavía no termina de converger.';
        else if (phys.protocol === 'static' && hasFloating) s += phys.opts.floating === false ? ' No hay ruta alternativa: activa las rutas flotantes o usa RIP/OSPF.' : ' Check Gateway no lo detecta si el gateway inmediato sigue respondiendo.';
        else if (phys.protocol === 'static') s += ' En esta topología no existe un camino alternativo.';
        return s;
      }
      case 'no-route':
        return `${pre}${at} no tiene ruta hacia ${t.status === 'no-route' && phase === 'ret' ? 'el origen' : 'el destino'} (no route to host).`;
      case 'ttl': {
        const devs = t.hops.slice(-4).map((h) => nameOf(sc, h.dev));
        const hint =
          phys.protocol === 'static'
            ? "Con Check Gateway simple cada router solo vigila a su vecino inmediato; activa 'Ruteo Recursivo (sonda extremo a extremo)' o cambia a RIP v2 / OSPF para evitar bucles en anillo."
            : 'En estático cada router decide solo con su tabla; el vecino del corte no se entera.';
        return `${pre}TTL agotado: bucle de enrutamiento entre ${[...new Set(devs)].join(' ⇄ ')}. ${hint}`;
      }
      case 'fw':
        return `${pre}Firewall Filter (chain=forward) en ${at} descarta ${t.inIface} → ${t.outIface}: aislamiento entre VLANs.`;
      case 'hotspot':
        return `${pre}HotSpot en ${at}: el cliente no inició sesión en el portal; su tráfico hacia fuera queda bloqueado.`;
      case 'arp':
        if (phys.opts?.cpeL3Mode && sc.id.endsWith('-vlan')) {
          return `${pre}${at} no obtiene respuesta ARP de ${t.nh}: con el LDF 5 cliente en mode=station (Capa 3 sin station-bridge), se corta el tronco Capa 2 y las etiquetas 802.1Q (VLAN 10/20) no atraviesan el radioenlace salvo que uses station-bridge o un túnel EoIP/VLAN.`;
        }
        return `${pre}${at} no obtiene respuesta ARP de ${t.nh}: aislado en Capa 2 (Default Forward desactivado o VLAN distinta).`;
      default:
        return `${pre}Fallo en ${at}.`;
    }
  };
  if (!res.ok) return res.fwd.status !== 'ok' ? describe(res.fwd, 'fwd') : describe(res.ret, 'ret');
  const fwdPath = [res.srcDev, ...res.fwd.hops.map((h) => h.dev)].map((id) => nameOf(sc, id)).join(' → ');
  const retPath = [res.fwd.endDev, ...res.ret.hops.map((h) => h.dev)].map((id) => nameOf(sc, id)).join(' → ');
  const natList = res.fwd.natStack?.length ? res.fwd.natStack : res.fwd.natEntry ? [res.fwd.natEntry] : [];
  const nat = natList.length
    ? ` NAT masquerade en ${natList.map((n) => `${nameOf(sc, n.dev)} (${n.origSrc} → ${n.publicIp})`).join(' · ')}.`
    : '';
  return `Reply de ${res.dstIp} con TTL=${res.ttl}. Ida: ${fwdPath}. Vuelta: ${retPath}.${nat}`;
}

const pad = (s, n) => String(s).padEnd(n);
const lpad = (s, n) => String(s).padStart(n);

function rtt(sc, res) {
  let ms = 0;
  for (const seg of [...(res.fwd?.segs || []), ...(res.ret?.segs || [])]) {
    for (const id of seg.links) ms += sc.links.find((l) => l.id === id)?.kind === 'wifi' ? 1.6 : 0.25;
  }
  return Math.round(ms);
}

export function formatPing(phys, res, count = 4) {
  const sc = phys.sc;
  const out = ['  SEQ HOST                                     SIZE TTL TIME  STATUS'];
  const t = rtt(sc, res);
  for (let i = 0; i < count; i++) {
    if (res.ok) out.push(`  ${lpad(i, 3)} ${pad(res.dstIp, 40)} ${lpad(56, 4)} ${lpad(res.ttl, 3)} ${t}ms`);
    else if (res.fwd.status === 'no-route' && res.fwd.at === res.srcDev) out.push(`  ${lpad(i, 3)} ${pad(res.dstIp, 40)}                 no route to host`);
    else if (res.fwd.status === 'ttl') out.push(`  ${lpad(i, 3)} ${pad(res.fwd.hops.at(-1)?.ip || res.dstIp, 40)} ${lpad(84, 4)} ${lpad(64 - 1, 3)} ${t}ms  TTL exceeded`);
    else out.push(`  ${lpad(i, 3)} ${pad(res.dstIp, 40)}                 timeout`);
  }
  const rec = res.ok ? count : 0;
  out.push(`    sent=${count} received=${rec} packet-loss=${res.ok ? 0 : 100}%${res.ok ? ` min-rtt=${t}ms avg-rtt=${t}ms max-rtt=${t}ms` : ''}`);
  return out;
}

export function formatTraceroute(tr) {
  const out = [' # ADDRESS                          LOSS SENT    LAST     AVG    BEST   WORST'];
  tr.hopsOut.forEach((h, i) => {
    if (h.ok) out.push(` ${lpad(i + 1, 1)} ${pad(h.addr, 32)} 0%      3   0.4ms     0.4     0.3     0.6`);
    else out.push(` ${lpad(i + 1, 1)} ${pad(h.addr, 32)} 100%    3 timeout`);
  });
  return out;
}

export function devicePorts(sc, dev) {
  const set = new Set();
  for (const i of dev.ifaces) for (const p of i.ports || []) if (!dev.bridge || p !== dev.bridge.name) set.add(p);
  for (const p of dev.bridge?.ports || []) set.add(p);
  for (const l of sc.links) for (const e of [l.a, l.b]) if (e.dev === dev.id) set.add(e.port);
  return [...set].sort();
}

export function wirelessStatus(ctx, dev, port) {
  const w = dev.wireless?.[port];
  if (!w) return '';
  const up = portRunning(ctx, dev.id, port);
  if (w.mode.startsWith('station')) return up ? `connected to ess (${w.ssid})` : 'searching for network...';
  return up ? 'running ap' : 'running ap (sin clientes)';
}

export function formatRoutes(table) {
  const out = [
    'Flags: X - disabled, A - active, D - dynamic, C - connect, S - static, r - rip, o - ospf, U - unreachable',
    ' #      DST-ADDRESS        PREF-SRC        GATEWAY                     DISTANCE',
  ];
  table.forEach((r, i) => {
    const gw = r.type === 'C' ? `${r.iface}${r.active ? '' : ' unreachable'}` : `${(r.gws || [r.gw]).join(',')}${r.active ? '' : ' unreachable'}`;
    out.push(` ${lpad(i, 2)} ${pad(r.flags, 4)} ${pad(r.dst, 18)} ${pad(r.prefSrc || '', 15)} ${pad(gw, 27)} ${lpad(r.distance, 3)}`);
  });
  return out;
}

export function formatAddresses(dev) {
  const out = ['Flags: X - disabled, I - invalid, D - dynamic', ' #   ADDRESS            NETWORK         INTERFACE'];
  dev.ifaces.filter((i) => i.ip).forEach((i, k) => out.push(` ${lpad(k, 2)}  ${pad(`${i.ip}/${i.prefix}`, 18)} ${pad(cidrOf(i.ip, i.prefix).split('/')[0], 15)} ${i.name}`));
  return out;
}

export function formatInterfaces(ctx, dev) {
  const out = ['Flags: D - dynamic, X - disabled, R - running, S - slave', ' #     NAME                TYPE        ACTUAL-MTU'];
  let k = 0;
  for (const p of devicePorts(ctx.sc, dev)) {
    const run = portRunning(ctx, dev.id, p);
    const slave = dev.bridge?.ports.includes(p);
    out.push(` ${lpad(k++, 2)} ${pad(`${run ? 'R' : ' '}${slave ? 'S' : ' '}`, 4)} ${pad(p, 19)} ${pad(p.startsWith('wlan') ? 'wlan' : 'ether', 11)} 1500`);
  }
  for (const i of dev.ifaces.filter((x) => !devicePorts(ctx.sc, dev).includes(x.name))) {
    const type = i.vlan ? 'vlan' : 'bridge';
    out.push(` ${lpad(k++, 2)} ${pad(ifaceRunning(ctx, dev, i) ? 'R' : ' ', 4)} ${pad(i.name, 19)} ${pad(type, 11)} 1500`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Generador de scripts RouterOS (v6 / v7) a partir del estado actual
// ---------------------------------------------------------------------------
export function generateScript(ctx, devId, ver) {
  const sc = ctx.sc;
  const d = sc.devs[devId];
  const L = [`# ${d.identity} - ${d.model} - RouterOS ${ver}`, `# Generado desde el estado actual del simulador (protocolo: ${ctx.protocol})`];
  if (['pc', 'phone', 'cloud'].includes(d.kind)) {
    const i = d.ifaces[0];
    L.push(`# Equipo final: IP ${i.ip}/${i.prefix} - gateway ${d.staticRoutes?.[0]?.gw || '-'}`);
    return L.join('\n');
  }
  L.push(`/system identity set name="${d.identity}"`);
  const br = d.bridge;
  if (br) {
    L.push(`/interface bridge add name=${br.name}${br.vlanFiltering ? ' vlan-filtering=yes' : ''}`);
    for (const p of br.ports) L.push(`/interface bridge port add bridge=${br.name} interface=${p}${br.vlanFiltering ? ` pvid=${br.pvid?.[p] ?? 1}` : ''}`);
    if (br.vlanFiltering) {
      const vids = [...new Set([...Object.values(br.pvid || {}), ...Object.values(br.tagged || {}).flat()])].filter((v) => v !== 1).sort();
      for (const v of vids) {
        const tg = br.ports.filter((p) => (br.tagged?.[p] || []).includes(v));
        const ut = br.ports.filter((p) => br.pvid?.[p] === v);
        L.push(`/interface bridge vlan add bridge=${br.name} tagged=${tg.join(',')} untagged=${ut.join(',')} vlan-ids=${v}`);
      }
    }
  }
  for (const i of d.ifaces) {
    if (br && i.name === br.name) continue;
    if (i.name.startsWith('bridge') || i.name === 'loopback') L.push(`/interface bridge add name=${i.name}${i.comment ? ` comment="${i.comment}"` : ''}`);
    if (i.vlan) L.push(`/interface vlan add name=${i.name} vlan-id=${i.vlan} interface=${i.ports[0]}`);
  }
  if (d.firewall) {
    L.push(`/interface list add name=${d.firewall.list}`);
    for (const n of d.firewall.isolate) L.push(`/interface list member add list=${d.firewall.list} interface=${n}`);
  }
  const wl = Object.entries(d.wireless || {});
  if (wl.some(([, w]) => !w.open)) L.push('/interface wireless security-profiles add name=LLAVE1 mode=dynamic-keys authentication-types=wpa2-psk wpa2-pre-shared-key="ClaveLab2026"');
  for (const [port, w] of wl) {
    const df = (br?.isolatedPorts || []).includes(port) && !ctx.opts.defaultForward ? ' default-forwarding=no' : '';
    L.push(`/interface wireless set [ find default-name=${port} ] mode=${w.mode} band=${w.band} channel-width=${w.width} frequency=${w.freq} ssid="${w.ssid}"${w.open ? '' : ' security-profile=LLAVE1'}${df} disabled=no`);
  }
  for (const i of d.ifaces.filter((x) => x.ip)) L.push(`/ip address add address=${i.ip}/${i.prefix} interface=${i.name}`);
  if (ctx.protocol === 'static' && ctx.opts?.recursiveStatic && (d.staticRoutes || []).some((x) => x.floating)) {
    L.push('# Ruteo Recursivo activo: resolución extremo a extremo con scope=10 / target-scope=11 y check-gateway=ping');
  }
  for (const r of (d.staticRoutes || []).filter((x) => staticActiveFor(ctx, x))) {
    L.push(`/ip route add dst-address=${r.dst} gateway=${r.gw} distance=${r.distance}${r.checkGateway ? ' check-gateway=ping' : ''}${r.comment ? ` comment="${r.comment}"` : ''}`);
  }
  const transit = d.ifaces.filter((i) => i.ip && !i.stub && !i.comment?.startsWith('WAN'));
  const stubs = d.ifaces.filter((i) => i.stub);
  const rid = d.ifaces.find((i) => i.name === 'loopback')?.ip;
  if (d.dynamic && ctx.protocol === 'ospf') {
    if (ver === 'v6') {
      L.push(`/routing ospf instance set [ find default=yes ] router-id=${rid}${d.originateDefault ? ' distribute-default=always-as-type-1' : ''}`);
      for (const i of [...transit, ...stubs]) L.push(`/routing ospf network add network=${cidrOf(i.ip, i.prefix)} area=backbone`);
      for (const i of transit) L.push(`/routing ospf interface add interface=${i.name} network-type=point-to-point cost=${costOf(ctx, d.id, i.name)}`);
    } else {
      L.push(`/routing ospf instance add name=ospf-v2 version=2 router-id=${rid}${d.originateDefault ? ' originate-default=always' : ''}`);
      L.push('/routing ospf area add name=backbone area-id=0.0.0.0 instance=ospf-v2');
      for (const i of transit) L.push(`/routing ospf interface-template add area=backbone interfaces=${i.name} type=ptp cost=${costOf(ctx, d.id, i.name)}`);
      L.push(`/routing ospf interface-template add area=backbone interfaces=${stubs.map((i) => i.name).join(',')} passive`);
    }
  }
  if (d.dynamic && ctx.protocol === 'rip') {
    if (ver === 'v6') {
      L.push(`/routing rip set redistribute-connected=yes${d.originateDefault ? ' distribute-default=always' : ''}`);
      for (const i of transit) L.push(`/routing rip interface add interface=${i.name} receive=v2 send=v2`);
      for (const i of [...transit, ...stubs]) L.push(`/routing rip network add network=${cidrOf(i.ip, i.prefix)}`);
    } else {
      L.push(`/routing rip instance add name=rip1 afi=ipv4 redistribute=connected${d.originateDefault ? ' originate-default=always' : ''}`);
      L.push(`/routing rip interface-template add instance=rip1 interfaces=${transit.map((i) => i.name).join(',')}`);
      L.push(`/routing rip interface-template add instance=rip1 interfaces=${stubs.map((i) => i.name).join(',')} passive`);
    }
  }
  if (d.nat) {
    L.push(`/ip firewall nat add chain=srcnat out-interface=${d.nat.outIface} action=masquerade`);
    L.push('/ip dns set servers=8.8.8.8,8.8.4.4 allow-remote-requests=yes');
  }
  if (d.firewall && ctx.opts.fwIsolation) {
    L.push(`/ip firewall filter add chain=forward in-interface-list=${d.firewall.list} out-interface-list=${d.firewall.list} action=drop comment="Aislar VLANs entre si"`);
  }
  if (d.hotspot) {
    const gw = d.ifaces.find((i) => i.name === d.hotspot.iface);
    L.push(`/ip pool add name=hs-pool ranges=${gw.ip.replace(/\.\d+$/, '.10')}-${gw.ip.replace(/\.\d+$/, '.254')}`);
    L.push(`/ip hotspot profile add name=hsprof1 hotspot-address=${gw.ip} dns-name="${d.hotspot.dnsName}" login-by=http-chap,http-pap`);
    L.push(`/ip hotspot add name=hotspot1 interface=${d.hotspot.iface} profile=hsprof1 address-pool=hs-pool disabled=no`);
    L.push('/ip hotspot user profile add name="1Hora" shared-users=1 rate-limit="6M/6M"');
    L.push('/ip hotspot user add name="915741" password="927514" profile="1Hora" limit-uptime=1h');
  }
  return L.join('\n');
}

// ---------------------------------------------------------------------------
// Consola RouterOS interactiva (básica)
// ---------------------------------------------------------------------------
export const CLI_HELP = [
  'Comandos disponibles:',
  '  ping <ip|equipo> [count=N]          /tool traceroute <ip|equipo>',
  '  /ip route print                     /ip address print',
  '  /interface print                    /interface disable|enable <puerto>',
  '  /routing ospf neighbor print        /routing rip neighbor print',
  '  /routing ospf interface set <iface> cost=<n>',
  '  /interface wireless registration-table print',
  '  /ip firewall filter print           /ip firewall nat print',
  '  /system identity print              /export        clear',
];

export function runCommand(env, devId, raw) {
  const { phys, tables, adj } = env;
  const sc = phys.sc;
  const dev = sc.devs[devId];
  const text = raw.trim();
  if (!text) return { lines: [] };
  const norm = text.replace(/\//g, ' ').trim().replace(/\s+/g, ' ').toLowerCase();
  const tokens = text.replace(/^\//, '').split(/\s+/);

  if (norm === 'help' || norm === '?') return { lines: CLI_HELP };
  if (norm === 'clear' || norm === 'cls') return { clear: true, lines: [] };

  let m = norm.match(/^(?:tool )?ping (\S+)(?:.*count=(\d+))?/);
  if (m) {
    if (!hasIp(dev)) return { lines: ['failure: el equipo no tiene dirección IP'] };
    const ip = resolveTarget(sc, text.match(/ping\s+(\S+)/i)[1]);
    if (!ip) return { lines: ['invalid value for argument address'] };
    const res = runPing(phys, tables, devId, ip);
    return { lines: formatPing(phys, res, Math.min(Number(m[2] || 4), 10)), anim: res };
  }
  m = norm.match(/^(?:tool )?traceroute (\S+)/);
  if (m) {
    if (!hasIp(dev)) return { lines: ['failure: el equipo no tiene dirección IP'] };
    const ip = resolveTarget(sc, text.match(/traceroute\s+(\S+)/i)[1]);
    if (!ip) return { lines: ['invalid value for argument address'] };
    const tr = runTraceroute(phys, tables, devId, ip);
    return { lines: formatTraceroute(tr), anim: { ...tr, ret: null, traceOnly: true } };
  }
  if (norm === 'ip route print') return { lines: hasIp(dev) ? formatRoutes(tables[devId] || []) : ['(sin tabla de rutas: equipo de Capa 2)'] };
  if (norm === 'ip address print') return { lines: formatAddresses(dev) };
  if (norm === 'interface print') return { lines: formatInterfaces(phys, dev) };
  if (norm === 'system identity print') return { lines: [`  name: ${dev.identity}`] };
  if (norm === 'export') return { lines: generateScript(phys, devId, 'v6').split('\n') };

  m = norm.match(/^interface (?:ethernet |wireless )?(disable|enable) (\S+)/) || norm.match(/^interface (?:ethernet |wireless )?set (\S+) disabled=(yes|no)/);
  if (m) {
    const [port, up] = m[1] === 'disable' || m[1] === 'enable' ? [m[2], m[1] === 'enable'] : [m[1], m[2] === 'no'];
    const ls = linksAt(sc, devId, port);
    if (!ls.length) return { lines: [`no hay cable conectado en ${port}`] };
    return { lines: [], action: { type: 'links', ids: ls.map((l) => l.id), up } };
  }
  m = norm.match(/^routing ospf interface(?:-template)? set .*?(ether\d+|wlan\d+|vlan\d+).*cost=(\d+)/);
  if (m) {
    if (!dev.dynamic) return { lines: ['failure: OSPF no está configurado en este equipo'] };
    return { lines: [], action: { type: 'cost', key: `${devId}:${m[1]}`, cost: Math.max(1, Math.min(65535, Number(m[2]))) } };
  }
  if (norm === 'routing ospf neighbor print' || norm === 'routing rip neighbor print') {
    const proto = norm.includes('ospf') ? 'ospf' : 'rip';
    if (phys.protocol !== proto || !dev.dynamic) return { lines: [`(${proto.toUpperCase()} no está activo; cambia el protocolo en la barra del simulador)`] };
    const ns = adj[devId] || [];
    if (proto === 'ospf') {
      return { lines: [' # ROUTER-ID       ADDRESS         INTERFACE  STATE', ...ns.map((n, i) => ` ${i} ${pad(sc.devs[n.to].ifaces.find((x) => x.name === 'loopback')?.ip, 15)} ${pad(n.remoteIp, 15)} ${pad(n.viaIface, 10)} Full`)] };
    }
    return { lines: [' # ADDRESS         INTERFACE  ROUTES', ...ns.map((n, i) => ` ${i} ${pad(n.remoteIp, 15)} ${pad(n.viaIface, 10)} ${(tables[n.to] || []).filter((r) => r.selected).length}`)] };
  }
  if (norm === 'interface wireless registration-table print') {
    const rows = [];
    for (const port of Object.keys(dev.wireless || {})) {
      for (const l of linksAt(sc, devId, port)) {
        if (!isUp(phys, l)) continue;
        const o = l.a.dev === devId ? l.b : l.a;
        rows.push(` ${rows.length} ${pad(port, 9)} ${pad(nameOf(sc, o.dev), 12)} ${pad(`${l.rf?.signal ?? -60}dBm`, 10)} ${pad(`${l.rf?.ccq ?? 90}%`, 5)} ${l.rf?.rate || ''}`);
      }
    }
    return { lines: [' # INTERFACE REMOTE       SIGNAL     CCQ   TX-RATE', ...(rows.length ? rows : ['   (sin estaciones registradas)'])] };
  }
  if (norm === 'ip firewall filter print') {
    if (!dev.firewall) return { lines: ['Flags: X - disabled', '(sin reglas)'] };
    return { lines: ['Flags: X - disabled', ` 0 ${phys.opts.fwIsolation ? ' ' : 'X'} ;;; Aislar VLANs entre si`, `      chain=forward action=drop in-interface-list=${d(dev)} out-interface-list=${d(dev)}`] };
  }
  if (norm === 'ip firewall nat print') {
    if (!dev.nat) return { lines: ['Flags: X - disabled', '(sin reglas)'] };
    return { lines: ['Flags: X - disabled', ` 0   chain=srcnat action=masquerade out-interface=${dev.nat.outIface}`] };
  }
  return { lines: [`bad command name ${tokens[0]} (line 1 column 1)`] };
}
const d = (dev) => dev.firewall.list;
