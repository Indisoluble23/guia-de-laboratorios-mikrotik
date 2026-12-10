import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getScenario,
  computeTables,
  runPing,
  runTraceroute,
  runCommand,
  explain,
  formatPing,
  formatTraceroute,
  generateScript,
  primaryIp,
  hasIp,
  devicePorts,
  portRunning,
  ifaceRunning,
  linksAt,
  wirelessStatus,
  costOf,
  cidrOf,
  inSubnet,
  DEFAULT_OPTS,
} from './simEngine';

/**
 * Simulador visual estilo Packet Tracer.
 * - Clic en un cable: lo corta / reconecta.
 * - Clic en un equipo: abre WinBox simulado + Terminal CLI.
 * - Ping / Traceroute animado salto a salto con ida y vuelta.
 */

const SEG_MS = 520;
const PROTO_LABEL = { static: 'Estático', rip: 'RIP v2', ospf: 'OSPF' };
const CONVERGE = {
  static: { ms: 1200, label: 'Check Gateway sondeando gateways (en equipo real tarda 10–20 s)…' },
  rip: { ms: 3200, label: 'RIP v2: triggered updates, recalculando por número de saltos…' },
  ospf: { ms: 1600, label: 'OSPF: LSA de enlace caído, recalculando SPF (Dijkstra)…' },
};

// ---------------------------------------------------------------------------
// Iconos de respaldo (si falta la imagen del equipo) y nube
// ---------------------------------------------------------------------------
function CloudShape() {
  return (
    <g>
      <ellipse cx="-18" cy="6" rx="26" ry="20" fill="#0ea5e9" opacity="0.9" />
      <ellipse cx="14" cy="-6" rx="30" ry="26" fill="#38bdf8" opacity="0.95" />
      <ellipse cx="34" cy="10" rx="20" ry="16" fill="#0ea5e9" opacity="0.9" />
      <rect x="-40" y="6" width="90" height="22" rx="11" fill="#0284c7" />
      <text x="5" y="22" textAnchor="middle" fill="#f0f9ff" fontSize="12" fontWeight="700">Internet</text>
    </g>
  );
}

function FallbackGlyph({ kind, model }) {
  if (kind === 'switch') {
    return (
      <g>
        <rect x="-44" y="-16" width="88" height="32" rx="4" fill="#e2e8f0" stroke="#64748b" />
        {Array.from({ length: 8 }, (_, i) => (
          <rect key={i} x={-38 + i * 9} y="-4" width="7" height="7" fill="#334155" />
        ))}
        <rect x="36" y="-4" width="6" height="7" fill="#0f766e" />
        <text x="0" y="-7" textAnchor="middle" fill="#0f172a" fontSize="12" fontWeight="700">SWITCH</text>
      </g>
    );
  }
  if (kind === 'pc') {
    return (
      <g>
        <rect x="-24" y="-24" width="48" height="32" rx="3" fill="#1e293b" stroke="#94a3b8" strokeWidth="2" />
        <rect x="-20" y="-20" width="40" height="24" fill="#0ea5e9" opacity="0.35" />
        <path d="M-32 12 h64 l-6 8 h-52 z" fill="#94a3b8" />
      </g>
    );
  }
  if (kind === 'phone') {
    return (
      <g>
        <rect x="-14" y="-26" width="28" height="50" rx="6" fill="#1e293b" stroke="#94a3b8" strokeWidth="2" />
        <rect x="-10" y="-20" width="20" height="36" fill="#a78bfa" opacity="0.35" />
      </g>
    );
  }
  return (
    <g>
      <rect x="-30" y="-24" width="60" height="48" rx="8" fill="#e0f2fe" stroke="#0284c7" strokeWidth="2" />
      <text x="0" y="5" textAnchor="middle" fill="#075985" fontSize="12" fontWeight="700">{model?.split(' ')[0] || 'RB'}</text>
    </g>
  );
}

// ---------------------------------------------------------------------------
// Etiquetas de cable
// ---------------------------------------------------------------------------
function endLabel(sc, end) {
  const dev = sc.devs[end.dev];
  const i = dev.ifaces.find((x) => x.ip && (x.ports || []).includes(end.port) && x.ports.length === 1 && !x.vlan);
  return i ? `${end.port} .${i.ip.split('.')[3]}` : end.port;
}

function linkLabel(sc, l) {
  const ends = [l.a, l.b];
  if (l.kind === 'trunk') {
    const sw = ends.map((e) => sc.devs[e.dev]).find((d) => d.bridge?.vlanFiltering);
    let vids = sw ? sw.bridge.tagged?.[ends.find((e) => e.dev === sw.id).port] || [] : [];
    if (!vids.length) {
      for (const e of ends) {
        const rvids = sc.devs[e.dev].ifaces.filter((x) => x.vlan && (x.ports || []).includes(e.port)).map((x) => x.vlan);
        if (rvids.length) {
          vids = rvids;
          break;
        }
      }
    }
    return vids.length ? `802.1Q trunk · VLAN ${vids.join(',')}` : '802.1Q trunk';
  }
  let net = '';
  for (const e of ends) {
    const i = sc.devs[e.dev].ifaces.find((x) => x.ip && (x.ports || []).includes(e.port));
    if (i) {
      net = cidrOf(i.ip, i.prefix);
      break;
    }
  }
  const sw = ends.find((e) => sc.devs[e.dev].bridge?.vlanFiltering);
  if (sw) net += ` · VLAN ${sc.devs[sw.dev].bridge.pvid?.[sw.port] ?? 1}`;
  if (l.kind === 'wifi') {
    const w = ends.map((e) => sc.devs[e.dev].wireless?.[e.port]).find(Boolean);
    if (w) net = `${w.freq} MHz · ${net}`;
  }
  return net;
}

function TagText({ x, y, text, color = '#e2e8f0', bg = '#0f172a' }) {
  const w = Math.max(28, text.length * 6.6 + 10);
  return (
    <g pointerEvents="none">
      <rect x={x - w / 2} y={y - 9} width={w} height={17} rx="4" fill={bg} opacity="0.92" stroke="#334155" />
      <text x={x} y={y + 4} textAnchor="middle" fill={color} fontSize="12" fontFamily="ui-monospace, monospace">
        {text}
      </text>
    </g>
  );
}

// ---------------------------------------------------------------------------
// Animación del paquete
// ---------------------------------------------------------------------------
function buildAnim(sc, res) {
  const P = (id) => ({ x: sc.devs[id].x, y: sc.devs[id].y });
  const pts = [P(res.srcDev)];
  const ph = [];
  const add = (t, phase) => {
    for (const seg of t.segs || []) {
      for (let k = 1; k < seg.devs.length; k++) {
        pts.push(P(seg.devs[k]));
        ph.push(phase);
      }
    }
    if (t.status === 'link-down' && t.partial) {
      for (let k = 1; k < t.partial.devs.length; k++) {
        pts.push(P(t.partial.devs[k]));
        ph.push(phase);
      }
      const l = sc.links.find((x) => x.id === t.blocked);
      if (l) {
        const a = P(l.a.dev);
        const b = P(l.b.dev);
        pts.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        ph.push(phase);
      }
    }
  };
  add(res.fwd, 'fwd');
  if (res.fwd.status === 'ok' && res.ret) add(res.ret, 'ret');
  const MAX = 30;
  if (pts.length > MAX) {
    pts.length = MAX;
    ph.length = MAX - 1;
  }
  return { pts, ph, ok: res.ok || (res.traceOnly && res.fwd.status === 'ok'), id: Math.random() };
}

function pathLinks(res) {
  const fwd = new Set();
  const ret = new Set();
  if (!res) return { fwd, ret };
  for (const s of res.fwd?.segs || []) s.links.forEach((id) => fwd.add(id));
  for (const id of res.fwd?.partial?.links || []) fwd.add(id);
  for (const s of res.ret?.segs || []) s.links.forEach((id) => ret.add(id));
  return { fwd, ret };
}

// ---------------------------------------------------------------------------
// WinBox simulado
// ---------------------------------------------------------------------------
function WTable({ cols, rows, empty = 'Sin elementos' }) {
  return (
    <div className="overflow-x-auto border border-[#a0a0a0] bg-white">
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="bg-[#e4e4e4] text-[#222]">
            {cols.map((c) => (
              <th key={c} className="px-2 py-1 text-left font-normal border-r border-[#c8c8c8] whitespace-nowrap">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={cols.length} className="px-2 py-2 text-[#777]">
                {empty}
              </td>
            </tr>
          )}
          {rows.map((r, i) => (
            <tr key={i} className={`border-t border-[#ececec] ${r.cls || 'text-[#111]'}`}>
              {r.cells.map((c, k) => (
                <td key={k} className="px-2 py-0.5 whitespace-nowrap font-mono">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WinBox({ dev, env, actions }) {
  const { phys, tables, adj } = env;
  const sc = phys.sc;
  const isHost = ['pc', 'phone', 'cloud'].includes(dev.kind);
  const menus = [
    !isHost && { id: 'interfaces', label: 'Interfaces' },
    dev.bridge && { id: 'bridge', label: 'Bridge' },
    dev.wireless && { id: 'wireless', label: 'Wireless' },
    hasIp(dev) && { id: 'addresses', label: 'IP > Addresses' },
    hasIp(dev) && { id: 'routes', label: 'IP > Routes' },
    dev.dynamic && { id: 'routing', label: `Routing > ${phys.protocol === 'rip' ? 'RIP' : 'OSPF'}` },
    (dev.nat || dev.firewall) && { id: 'firewall', label: 'IP > Firewall' },
    dev.hotspot && { id: 'hotspot', label: 'IP > Hotspot' },
  ].filter(Boolean);
  const [rawMenu, setMenu] = useState(menus.find((m) => m.id === 'routes') ? 'routes' : menus[0]?.id);
  const menu = menus.some((m) => m.id === rawMenu)
    ? rawMenu
    : menus.find((m) => m.id === 'routes')?.id || menus[0]?.id;
  const table = tables[dev.id] || [];

  const linkPeer = (port) => {
    const ls = linksAt(sc, dev.id, port);
    if (!ls.length) return { text: '— sin cable —', ids: [] };
    const peers = ls.map((l) => {
      const o = l.a.dev === dev.id ? l.b : l.a;
      return `${sc.devs[o.dev].identity} ${o.port}`;
    });
    return { text: peers.join(', '), ids: ls.map((l) => l.id), up: ls.some((l) => phys.linkUp[l.id] !== false) };
  };

  let content = null;
  if (menu === 'interfaces') {
    const ports = devicePorts(sc, dev);
    const rows = ports.map((p) => {
      const run = portRunning(phys, dev.id, p);
      const peer = linkPeer(p);
      return {
        cls: run ? 'text-[#111]' : 'text-[#888]',
        cells: [
          `${run ? 'R' : ''}${dev.bridge?.ports.includes(p) ? 'S' : ''}`,
          p,
          p.startsWith('wlan') ? 'Wireless (Atheros)' : 'Ethernet',
          peer.text,
          peer.ids.length ? (
            <button type="button" onClick={() => actions.setLinks(peer.ids, !peer.up)} className={`px-1.5 rounded border text-xs ${peer.up ? 'border-red-400 text-red-700' : 'border-green-600 text-green-700'}`}>
              {peer.up ? 'Cortar' : 'Conectar'}
            </button>
          ) : (
            ''
          ),
        ],
      };
    });
    for (const i of dev.ifaces.filter((x) => !ports.includes(x.name))) {
      rows.push({ cells: [ifaceRunning(phys, dev, i) ? 'R' : '', i.name, i.vlan ? `VLAN (id ${i.vlan})` : 'Bridge', i.vlan ? `sobre ${i.ports[0]}` : i.comment || '', ''] });
    }
    content = <WTable cols={['', 'Name', 'Type', 'Conectado a', 'Cable']} rows={rows} />;
  } else if (menu === 'bridge') {
    const br = dev.bridge;
    content = (
      <div className="space-y-2">
        <div className="text-xs text-[#333]">
          Bridge <b>{br.name}</b> · VLAN Filtering: <b>{br.vlanFiltering ? 'yes' : 'no'}</b>
        </div>
        <WTable
          cols={['Interface', 'Bridge', ...(br.vlanFiltering ? ['PVID'] : []), 'Status']}
          rows={br.ports.map((p) => ({ cls: portRunning(phys, dev.id, p) ? '' : 'text-[#888]', cells: [p, br.name, ...(br.vlanFiltering ? [br.pvid?.[p] ?? 1] : []), portRunning(phys, dev.id, p) ? 'running' : 'inactive'] }))}
        />
        {br.vlanFiltering && (
          <WTable
            cols={['VLAN IDs', 'Tagged', 'Untagged']}
            rows={[...new Set(Object.values(br.pvid || {}).filter((v) => v !== 1))].map((v) => ({
              cells: [v, br.ports.filter((p) => (br.tagged?.[p] || []).includes(v)).join(','), br.ports.filter((p) => br.pvid?.[p] === v).join(',')],
            }))}
          />
        )}
      </div>
    );
  } else if (menu === 'wireless') {
    const regs = [];
    for (const port of Object.keys(dev.wireless)) {
      for (const l of linksAt(sc, dev.id, port)) {
        if (phys.linkUp[l.id] === false) continue;
        const o = l.a.dev === dev.id ? l.b : l.a;
        regs.push({ cells: [port, sc.devs[o.dev].identity, `${l.rf?.signal ?? -60} dBm`, `${(l.rf?.signal ?? -60) + 110} dB`, `${l.rf?.ccq ?? 90} %`, l.rf?.rate || ''] });
      }
    }
    const iso = (dev.bridge?.isolatedPorts || []).length > 0;
    content = (
      <div className="space-y-2">
        <WTable
          cols={['Name', 'Mode', 'SSID', 'Band', 'Frequency', 'Status']}
          rows={Object.entries(dev.wireless).map(([p, w]) => ({ cells: [p, w.mode, w.ssid, w.band, `${w.freq} MHz`, wirelessStatus(phys, dev, p)] }))}
        />
        {iso && (
          <label className="flex items-center gap-2 text-xs text-[#222]">
            <input type="checkbox" checked={!!phys.opts.defaultForward} onChange={(e) => actions.setOpt('defaultForward', e.target.checked)} />
            Default Forward (desmarcado = clientes aislados entre sí)
          </label>
        )}
        <div className="text-xs text-[#333] font-semibold">Registration Table</div>
        <WTable cols={['Interface', 'Remote', 'Signal', 'SNR', 'CCQ', 'Tx Rate']} rows={regs} empty="Sin estaciones registradas" />
      </div>
    );
  } else if (menu === 'addresses') {
    content = (
      <WTable
        cols={['Address', 'Network', 'Interface', 'Comment']}
        rows={dev.ifaces.filter((i) => i.ip).map((i) => ({ cells: [`${i.ip}/${i.prefix}`, cidrOf(i.ip, i.prefix).split('/')[0], i.name, i.comment || ''] }))}
      />
    );
  } else if (menu === 'routes') {
    content = (
      <div className="space-y-2">
        <WTable
          cols={['', 'Dst. Address', 'Gateway', 'Distance', 'Pref. Source', 'Comment']}
          rows={table.map((r) => {
            const gw =
              r.type === 'C'
                ? `${r.iface} ${r.active ? 'reachable' : 'unreachable'}`
                : `${(r.gws || [r.gw]).join(', ')} ${r.active ? `reachable ${r.iface}` : 'unreachable'}`;
            return {
              cls: r.unreachable ? 'text-[#1d4ed8]' : r.selected ? 'text-[#111]' : 'text-[#888]',
              cells: [
                r.flags,
                r.dst,
                gw,
                r.distance,
                r.prefSrc || '',
                [
                  r.comment,
                  r.floating && 'flotante',
                  r.checkGateway && (phys.protocol === 'static' && phys.opts?.recursiveStatic ? 'check-gw recursivo (target-scope)' : 'check-gw'),
                  r.metric && `${phys.protocol === 'rip' ? 'saltos' : 'cost'} ${r.metric}`,
                ]
                  .filter(Boolean)
                  .join(' · '),
              ],
            };
          })}
        />
        <div className="text-xs text-[#555]">
          DAC conectada · AS estática activa · S estática inactiva · DAo OSPF · DAr RIP · <span className="text-[#1d4ed8]">azul = unreachable</span>
        </div>
      </div>
    );
  } else if (menu === 'routing') {
    const ns = adj[dev.id] || [];
    if (phys.protocol === 'static') {
      content = <div className="text-xs text-[#333] bg-[#fff8dc] border border-[#e0c060] p-2">Protocolo dinámico inactivo. Cambia a RIP v2 u OSPF en la barra del simulador.</div>;
    } else {
      const transit = dev.ifaces.filter((i) => i.ip && !i.stub && !i.comment?.startsWith('WAN'));
      content = (
        <div className="space-y-2">
          {phys.protocol === 'ospf' && (
            <div className="text-xs text-[#333]">
              Instance <b>default</b> · Router ID <b>{dev.ifaces.find((i) => i.name === 'loopback')?.ip}</b> (loopback /32) · Área backbone 0.0.0.0
              {dev.originateDefault && ' · Distribute Default: always (as type 1)'}
            </div>
          )}
          <div className="text-xs font-semibold text-[#333]">Interfaces</div>
          <WTable
            cols={phys.protocol === 'ospf' ? ['Interface', 'Cost', 'Network Type', 'State'] : ['Interface', 'Receive', 'Send', 'State']}
            rows={transit.map((i) => ({
              cells:
                phys.protocol === 'ospf'
                  ? [
                      i.name,
                      <input
                        key="c"
                        type="number"
                        min="1"
                        max="65535"
                        value={costOf(phys, dev.id, i.name)}
                        onChange={(e) => actions.setCost(`${dev.id}:${i.name}`, Math.max(1, Number(e.target.value) || 1))}
                        className="w-16 border border-[#999] px-1 text-xs"
                      />,
                      'point-to-point',
                      ifaceRunning(phys, dev, i) ? 'point-to-point' : 'down',
                    ]
                  : [i.name, 'v2', 'v2', ifaceRunning(phys, dev, i) ? 'running' : 'down'],
            }))}
          />
          <div className="text-xs font-semibold text-[#333]">Neighbors</div>
          <WTable
            cols={phys.protocol === 'ospf' ? ['Router ID', 'Address', 'Interface', 'State'] : ['Address', 'Interface', 'Routes']}
            rows={ns.map((n) => ({
              cells:
                phys.protocol === 'ospf'
                  ? [sc.devs[n.to].ifaces.find((i) => i.name === 'loopback')?.ip, n.remoteIp, n.viaIface, 'Full']
                  : [n.remoteIp, n.viaIface, (tables[n.to] || []).filter((r) => r.selected).length],
            }))}
            empty="Sin vecinos (enlaces caídos o convergiendo)"
          />
        </div>
      );
    }
  } else if (menu === 'firewall') {
    content = (
      <div className="space-y-2">
        {dev.firewall && (
          <>
            <div className="text-xs font-semibold text-[#333]">Filter Rules</div>
            <WTable
              cols={['', 'Chain', 'In. Interface List', 'Out. Interface List', 'Action']}
              rows={[
                {
                  cls: phys.opts.fwIsolation ? '' : 'text-[#999]',
                  cells: [
                    <input key="f" type="checkbox" checked={!!phys.opts.fwIsolation} onChange={(e) => actions.setOpt('fwIsolation', e.target.checked)} />,
                    'forward',
                    dev.firewall.list,
                    dev.firewall.list,
                    'drop',
                  ],
                },
              ]}
            />
          </>
        )}
        {dev.nat && (
          <>
            <div className="text-xs font-semibold text-[#333]">NAT</div>
            <WTable cols={['Chain', 'Out. Interface', 'Action']} rows={[{ cells: ['srcnat', dev.nat.outIface, 'masquerade'] }]} />
          </>
        )}
      </div>
    );
  } else if (menu === 'hotspot') {
    const gwIf = dev.ifaces.find((i) => i.name === dev.hotspot.iface);
    const clients = sc.devices.filter((d) => ['pc', 'phone'].includes(d.kind) && inSubnet(d.ifaces[0].ip, gwIf.ip, gwIf.prefix));
    content = (
      <div className="space-y-2">
        <div className="text-xs text-[#333]">
          Server <b>hotspot1</b> en <b>{dev.hotspot.iface}</b> · Profile hsprof1 · DNS Name <b>{dev.hotspot.dnsName}</b> · User Profile 1Hora (Shared Users: 1)
        </div>
        <WTable
          cols={['Cliente', 'Address', 'Estado', 'Acción']}
          rows={clients.map((c) => {
            const ip = c.ifaces[0].ip;
            const on = !!phys.opts.hotspotAuth?.[ip];
            return {
              cells: [
                c.identity,
                ip,
                on ? 'Active (ticket 915741)' : 'Sin login → portal',
                <button key="b" type="button" onClick={() => actions.setAuth(ip, !on)} className="px-1.5 rounded border border-[#888] text-xs">
                  {on ? 'Cerrar sesión' : 'Iniciar sesión'}
                </button>,
              ],
            };
          })}
        />
      </div>
    );
  }

  return (
    <div className="rounded-md overflow-hidden border border-[#8a8a8a] bg-[#f0f0f0] text-[#111] shadow">
      <div className="bg-gradient-to-b from-[#fafafa] to-[#d9d9d9] border-b border-[#9a9a9a] px-2 py-1 text-xs text-[#222] truncate">
        {isHost ? `Configuración de red — ${dev.identity}` : `admin@${primaryIp(dev) || 'MAC'} (${dev.identity}) - WinBox v6.49.10 on ${dev.model}`}
      </div>
      <div className="flex min-h-[260px]">
        <div className="w-36 shrink-0 border-r border-[#b5b5b5] bg-[#e9e9e9] py-1">
          {menus.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMenu(m.id)}
              className={`block w-full text-left px-2 py-1 text-xs ${menu === m.id ? 'bg-[#3875d7] text-white' : 'text-[#111] hover:bg-[#d6e4fa]'}`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div className="flex-1 min-w-0 p-2">{content}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Terminal CLI
// ---------------------------------------------------------------------------
function Terminal({ dev, env, onCommand }) {
  const isHost = ['pc', 'phone', 'cloud'].includes(dev.kind);
  const prompt = isHost ? `${dev.identity}>` : `[admin@${dev.identity}] >`;
  const [view, setView] = useState('console');
  const [lines, setLines] = useState(() =>
    isHost
      ? [`${dev.identity} — consola de pruebas. Escribe "help".`]
      : ['  MMM      MMM       KKK                          TTTTTTTTTTT      KKK', '  MikroTik RouterOS 6.49.10 (c) 1999-2023       https://www.mikrotik.com/', '', '  Escribe "help" para ver los comandos del simulador.', '']
  );
  const [input, setInput] = useState('');
  const [hist, setHist] = useState([]);
  const [hIdx, setHIdx] = useState(-1);
  const [copied, setCopied] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [lines]);

  const submit = () => {
    const cmd = input;
    setInput('');
    setHIdx(-1);
    if (cmd.trim()) setHist((h) => [cmd, ...h].slice(0, 30));
    const res = onCommand(dev.id, cmd);
    if (res.clear) setLines([]);
    else setLines((l) => [...l, `${prompt} ${cmd}`, ...res.lines]);
  };

  const script = view === 'console' ? '' : generateScript(env.phys, dev.id, view);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {[
          ['console', 'Consola'],
          ['v6', 'Script v6'],
          ['v7', 'Script v7'],
        ].map(([id, label]) => (
          <button key={id} type="button" onClick={() => setView(id)} className={`text-xs px-2.5 py-1 rounded border ${view === id ? 'bg-sky-600 border-sky-500 text-white' : 'bg-slate-800 border-slate-700 text-slate-300'}`}>
            {label}
          </button>
        ))}
      </div>
      {view === 'console' ? (
        <div className="rounded-md bg-black border border-slate-700 font-mono text-xs text-slate-200">
          <div className="h-72 overflow-y-auto p-2 whitespace-pre leading-snug">
            {lines.map((l, i) => (
              <div key={i} className={l.startsWith(prompt) ? 'text-emerald-300' : l.includes('timeout') || l.includes('no route') || l.includes('bad command') || l.includes('TTL exceeded') ? 'text-red-400' : ''}>
                {l || '\u00a0'}
              </div>
            ))}
            <div ref={endRef} />
          </div>
          <div className="flex items-center gap-2 border-t border-slate-800 px-2 py-1.5">
            <span className="text-emerald-300 shrink-0">{prompt}</span>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submit();
                else if (e.key === 'ArrowUp' && hist.length) {
                  const n = Math.min(hIdx + 1, hist.length - 1);
                  setHIdx(n);
                  setInput(hist[n]);
                  e.preventDefault();
                } else if (e.key === 'ArrowDown') {
                  const n = hIdx - 1;
                  setHIdx(n);
                  setInput(n >= 0 ? hist[n] : '');
                  e.preventDefault();
                }
              }}
              placeholder="ping 8.8.8.8   ·   /ip route print   ·   /interface disable ether2"
              className="flex-1 min-w-0 bg-transparent outline-none text-slate-100 placeholder:text-slate-600"
              spellCheck={false}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <span className="text-xs text-slate-400">Generado desde el estado actual (protocolo, Cost, flotantes, firewall).</span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(script).catch(() => {});
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              className="text-xs px-2.5 py-1 rounded bg-slate-800 border border-slate-600 text-sky-200"
            >
              {copied ? 'Copiado ✓' : 'Copiar script'}
            </button>
          </div>
          <pre className="max-h-80 overflow-auto rounded-md bg-slate-950 border border-slate-800 p-2 text-xs font-mono text-emerald-300 leading-relaxed">{script}</pre>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Panel lateral del equipo
// ---------------------------------------------------------------------------
function DevicePanel({ dev, env, actions, onCommand, onClose, imgOk }) {
  const [tab, setTab] = useState('winbox');
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/95 p-3 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-12 h-12 shrink-0 rounded-lg bg-white flex items-center justify-center overflow-hidden">
            {dev.img && imgOk ? <img src={dev.img} alt={dev.model} className="max-w-full max-h-full object-contain" /> : <span className="text-xs text-slate-700 font-bold">{dev.kind.toUpperCase()}</span>}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate">{dev.identity}</div>
            <div className="text-xs text-slate-400 truncate">{dev.model}</div>
            <div className="text-xs font-mono text-sky-300">{primaryIp(dev) || 'Capa 2 (sin IP)'}</div>
          </div>
        </div>
        <button type="button" onClick={onClose} className="text-slate-400 hover:text-white text-lg leading-none px-1" aria-label="Cerrar panel">
          ×
        </button>
      </div>
      <div className="flex gap-1.5">
        {[
          ['winbox', 'Interfaz gráfica (WinBox)'],
          ['cli', 'Terminal CLI'],
        ].map(([id, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)} className={`flex-1 text-xs px-2 py-1.5 rounded-lg font-semibold ${tab === id ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'winbox' ? <WinBox dev={dev} env={env} actions={actions} /> : <Terminal dev={dev} env={env} onCommand={onCommand} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Simulador principal
// ---------------------------------------------------------------------------
const M4_SCENARIOS = [
  { id: 'topo-m4-ptp-sin-vlan', lessonId: 'm4-ptp-sin-vlan', label: '4.1 PtP sin VLAN' },
  { id: 'topo-m4-ptp-vlan', lessonId: 'm4-ptp-vlan', label: '4.2 PtP + VLANs' },
  { id: 'topo-m4-ptmp-sin-vlan', lessonId: 'm4-ptmp-sin-vlan', label: '4.3 PtMP sin VLAN' },
  { id: 'topo-m4-ptmp-vlan', lessonId: 'm4-ptmp-vlan', label: '4.4 PtMP + VLANs' },
];

export default function TopologySimulator({ scenarioId, lessonId = '', onSelectLesson = null }) {
  const [m4Override, setM4Override] = useState(null);
  const activeScenarioId =
    m4Override && String(scenarioId).startsWith('topo-m4-') ? m4Override : scenarioId;
  const [opts, setOpts] = useState(DEFAULT_OPTS);
  const sc = getScenario(activeScenarioId, opts);
  const initialProto = lessonId.includes('rip') ? 'rip' : lessonId.includes('ospf') ? 'ospf' : 'static';
  const [protocol, setProtocol] = useState(sc?.protocols.includes(initialProto) ? initialProto : 'static');
  const [linkUp, setLinkUp] = useState({});
  const [routingUp, setRoutingUp] = useState({});
  const [converging, setConverging] = useState(null);
  const [costs, setCosts] = useState({});
  const [selected, setSelected] = useState(null);
  const [pickMode, setPickMode] = useState(false);
  const [pickStep, setPickStep] = useState(0);
  const l3 = useMemo(() => (sc ? sc.devices.filter((d) => hasIp(d)) : []), [sc]);
  const defaultSrcFor = (scen) => {
    if (!scen) return '';
    if (scen.devs.pc_local) return 'pc_local';
    if (scen.devs.pc1 && scen.id.startsWith('topo-m4-')) return 'pc1';
    if (scen.devs.pc_v10) return 'pc_v10';
    if (scen.devs.pc_lin) return 'pc_lin';
    return scen.devices.find((d) => hasIp(d) && d.kind !== 'cloud')?.id || '';
  };
  const [pingSrc, setPingSrc] = useState(() => defaultSrcFor(sc));
  const [pingDst, setPingDst] = useState(() => (sc?.devs.inet ? 'inet' : l3.at(-1)?.id || ''));
  const [anim, setAnim] = useState(null);
  const [prog, setProg] = useState(0);
  const [result, setResult] = useState(null);
  const [broken, setBroken] = useState({});
  const timer = useRef(null);

  const env = useMemo(() => {
    if (!sc) return null;
    const phys = { sc, linkUp, protocol, costs, opts };
    const rctx = { ...phys, linkUp: routingUp };
    return { phys, ...computeTables(phys, rctx) };
  }, [sc, linkUp, routingUp, protocol, costs, opts]);

  const health = useMemo(() => {
    const bad = {};
    if (!env) return bad;
    const coreIp = primaryIp(sc.devs[sc.core]);
    for (const d of l3) {
      if (d.id === sc.core) continue;
      const r = runPing(env.phys, env.tables, sc.core, primaryIp(d));
      const ok = r.ok || (d.kind !== 'cloud' && coreIp && runPing(env.phys, env.tables, d.id, coreIp).ok);
      if (!ok) bad[d.id] = true;
    }
    return bad;
  }, [env, l3, sc]);

  useEffect(() => {
    if (!anim) return undefined;
    let raf;
    const t0 = performance.now();
    const dur = Math.max(1, anim.pts.length - 1) * SEG_MS;
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      setProg(p);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [anim]);

  useEffect(() => () => clearTimeout(timer.current), []);

  if (!sc || !env) return null;

  const applyLinks = (next) => {
    setLinkUp(next);
    clearTimeout(timer.current);
    const c = CONVERGE[protocol];
    setConverging(c.label);
    timer.current = setTimeout(() => {
      setRoutingUp(next);
      setConverging(null);
    }, c.ms);
  };
  const setLinks = (ids, up) => {
    const next = { ...linkUp };
    for (const id of ids) next[id] = up;
    applyLinks(next);
  };
  const toggleLink = (id) => setLinks([id], linkUp[id] === false);
  const restoreAll = () => applyLinks({});

  const changeProtocol = (p) => {
    clearTimeout(timer.current);
    setProtocol(p);
    setRoutingUp(linkUp);
    setConverging(null);
    setResult(null);
    setAnim(null);
  };

  const actions = {
    setLinks,
    setCost: (key, cost) => setCosts((c) => ({ ...c, [key]: cost })),
    setOpt: (k, v) => setOpts((o) => ({ ...o, [k]: v })),
    setAuth: (ip, v) => setOpts((o) => ({ ...o, hotspotAuth: { ...o.hotspotAuth, [ip]: v } })),
  };

  const startAnim = (res, lines, kind) => {
    setProg(0);
    setAnim(buildAnim(sc, res));
    setResult({ res, lines, kind, text: explain(env.phys, res, !!converging) });
  };

  const doPing = (src = pingSrc, dst = pingDst, kind = 'ping') => {
    if (!src || !dst) return;
    const ip = primaryIp(sc.devs[dst]);
    if (kind === 'traceroute') {
      const tr = runTraceroute(env.phys, env.tables, src, ip);
      startAnim({ ...tr, ret: null, traceOnly: true }, formatTraceroute(tr), kind);
    } else {
      const res = runPing(env.phys, env.tables, src, ip);
      startAnim(res, formatPing(env.phys, res, 4), kind);
    }
  };

  const onCommand = (devId, cmd) => {
    const res = runCommand(env, devId, cmd);
    if (res.action?.type === 'links') setLinks(res.action.ids, res.action.up);
    if (res.action?.type === 'cost') actions.setCost(res.action.key, res.action.cost);
    if (res.anim) startAnim(res.anim, res.lines, res.anim.traceOnly ? 'traceroute' : 'ping');
    return res;
  };

  const onDeviceClick = (id) => {
    if (pickMode && hasIp(sc.devs[id])) {
      if (pickStep === 0) {
        setPingSrc(id);
        setPickStep(1);
      } else {
        setPingDst(id);
        setPickStep(0);
        doPing(pingSrc, id);
      }
      return;
    }
    setSelected(id);
  };

  // Estado de animación
  const animDone = !anim || prog >= 1 || anim.pts.length < 2;
  let dot = null;
  if (anim && !animDone) {
    const n = anim.pts.length - 1;
    const f = prog * n;
    const i = Math.min(Math.floor(f), n - 1);
    const fr = f - i;
    const a = anim.pts[i];
    const b = anim.pts[i + 1];
    dot = { x: a.x + (b.x - a.x) * fr, y: a.y + (b.y - a.y) * fr, phase: anim.ph[i] };
  }
  const failPt = anim && animDone && !anim.ok ? anim.pts.at(-1) : null;
  const hl = animDone ? pathLinks(result?.res) : { fwd: new Set(), ret: new Set() };

  const hasFloating = sc.devices.some((d) => (d.staticRoutes || []).some((r) => r.floating));
  const hasFw = sc.devices.some((d) => d.firewall);
  const hasIso = sc.devices.some((d) => d.bridge?.isolatedPorts?.length);
  const cutCount = Object.values(linkUp).filter((v) => v === false).length;
  const selDev = selected ? sc.devs[selected] : null;

  const switchM4Scenario = (item) => {
    clearTimeout(timer.current);
    if (onSelectLesson && item.lessonId) {
      onSelectLesson(item.lessonId);
      return;
    }
    const nextId = item.id;
    const nextSc = getScenario(nextId, opts);
    setM4Override(nextId);
    setLinkUp({});
    setRoutingUp({});
    setConverging(null);
    setSelected(null);
    setResult(null);
    setAnim(null);
    if (nextSc) {
      const nextL3 = nextSc.devices.filter((d) => hasIp(d));
      setPingSrc(defaultSrcFor(nextSc));
      setPingDst(nextSc.devs.inet ? 'inet' : nextL3.at(-1)?.id || '');
    }
  };

  return (
    <section className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4 space-y-3">
      {sc.id.startsWith('topo-m4-') && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
          <span className="text-xs font-medium text-violet-300">Subtopologías del Módulo 4 (Radioenlaces):</span>
          <div className="flex flex-wrap gap-1.5">
            {M4_SCENARIOS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => switchM4Scenario(item)}
                className={`text-xs px-2.5 py-1 rounded-md border font-medium transition ${
                  sc.id === item.id
                    ? 'bg-violet-500/25 border-violet-400 text-violet-200'
                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-white">Simulador: {sc.title}</h4>
          <p className="text-xs text-slate-400">Clic en un cable para cortarlo o reconectarlo · clic en un equipo para abrir WinBox / Terminal.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {sc.protocols.length > 1 &&
            sc.protocols.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => changeProtocol(p)}
                className={`text-xs px-2.5 py-1 rounded-md border ${protocol === p ? 'bg-amber-500/20 border-amber-400 text-amber-200' : 'bg-slate-800 border-slate-700 text-slate-300'}`}
              >
                {PROTO_LABEL[p]}
              </button>
            ))}
          <button type="button" onClick={restoreAll} disabled={!cutCount} className="text-xs px-2.5 py-1 rounded-md border bg-slate-800 border-slate-700 text-slate-300 disabled:opacity-40">
            Reconectar todo{cutCount ? ` (${cutCount})` : ''}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        {hasFloating && protocol === 'static' && (
          <>
            <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
              <input type="checkbox" checked={opts.floating !== false} onChange={(e) => actions.setOpt('floating', e.target.checked)} className="accent-amber-400" />
              Rutas flotantes (distance 2 + Check Gateway)
            </label>
            <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={!!opts.recursiveStatic}
                onChange={(e) => {
                  actions.setOpt('recursiveStatic', e.target.checked);
                  setResult(null);
                  setAnim(null);
                }}
                className="accent-sky-400"
              />
              Ruteo Recursivo (target-scope · sondeo extremo a extremo)
            </label>
          </>
        )}
        {hasFw && (
          <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
            <input type="checkbox" checked={!!opts.fwIsolation} onChange={(e) => actions.setOpt('fwIsolation', e.target.checked)} className="accent-emerald-400" />
            Firewall: aislar VLANs (forward drop)
          </label>
        )}
        {hasIso && (
          <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
            <input type="checkbox" checked={!!opts.defaultForward} onChange={(e) => actions.setOpt('defaultForward', e.target.checked)} className="accent-violet-400" />
            Default Forward en OMNITIK (off = clientes aislados)
          </label>
        )}
        {sc.id.startsWith('topo-m4-') && (
          <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={!!opts.cpeL3Mode}
              onChange={(e) => {
                actions.setOpt('cpeL3Mode', e.target.checked);
                setResult(null);
                setAnim(null);
              }}
              className="accent-sky-400"
            />
            Modo CPE sin station-bridge (Capa 3: mode=station)
          </label>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs">
        <span className="text-slate-400">Origen</span>
        <select value={pingSrc} onChange={(e) => setPingSrc(e.target.value)} className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white">
          {l3.map((d) => (
            <option key={d.id} value={d.id}>
              {d.identity} ({primaryIp(d)})
            </option>
          ))}
        </select>
        <span className="text-slate-400">Destino</span>
        <select value={pingDst} onChange={(e) => setPingDst(e.target.value)} className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white">
          {l3.map((d) => (
            <option key={d.id} value={d.id}>
              {d.identity} ({primaryIp(d)})
            </option>
          ))}
        </select>
        <button type="button" onClick={() => doPing()} className="px-3 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-semibold">
          Simular Ping
        </button>
        <button type="button" onClick={() => doPing(pingSrc, pingDst, 'traceroute')} className="px-3 py-1 rounded-md bg-slate-700 hover:bg-slate-600 text-white font-semibold">
          Traceroute
        </button>
        <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer ml-auto">
          <input
            type="checkbox"
            checked={pickMode}
            onChange={(e) => {
              setPickMode(e.target.checked);
              setPickStep(0);
            }}
            className="accent-sky-400"
          />
          Elegir con clic {pickMode && <span className="text-sky-300">→ {pickStep === 0 ? 'clic en el ORIGEN' : 'clic en el DESTINO'}</span>}
        </label>
      </div>

      {converging && <div className="rounded-lg border border-amber-700/60 bg-amber-950/40 px-3 py-1.5 text-xs text-amber-200 animate-pulse">{converging}</div>}

      <div className={`grid gap-3 ${selDev ? 'xl:grid-cols-[minmax(0,1fr)_440px]' : ''}`}>
        <div className="overflow-x-auto rounded-lg bg-[#0b1220] border border-slate-800">
          <svg viewBox="0 0 980 470" className="w-full min-w-[720px] select-none">
            <defs>
              <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M24 0H0V24" fill="none" stroke="#14213a" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="980" height="470" fill="url(#grid)" />

            {sc.links.map((l) => {
              const A = sc.devs[l.a.dev];
              const B = sc.devs[l.b.dev];
              const up = linkUp[l.id] !== false;
              const dx = B.x - A.x;
              const dy = B.y - A.y;
              const len = Math.hypot(dx, dy) || 1;
              const at = (d) => ({ x: A.x + (dx * d) / len, y: A.y + (dy * d) / len });
              const pa = at(Math.min(70, len * 0.3));
              const pb = at(len - Math.min(70, len * 0.3));
              const mid = at(len / 2);
              const color = !up ? '#ef4444' : l.kind === 'wifi' ? '#a78bfa' : l.kind === 'trunk' ? '#f59e0b' : '#94a3b8';
              const dash = !up ? '7 6' : l.kind === 'wifi' ? '3 7' : undefined;
              return (
                <g key={l.id}>
                  {(hl.fwd.has(l.id) || hl.ret.has(l.id)) && up && (
                    <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={hl.ret.has(l.id) ? '#34d399' : '#38bdf8'} strokeWidth="9" opacity="0.28" strokeLinecap="round" />
                  )}
                  <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={color} strokeWidth={l.kind === 'trunk' ? 4.5 : 2.6} strokeDasharray={dash} strokeLinecap="round" />
                  <TagText x={pa.x} y={pa.y} text={endLabel(sc, l.a)} />
                  <TagText x={pb.x} y={pb.y} text={endLabel(sc, l.b)} />
                  <TagText x={mid.x} y={mid.y + (up ? 0 : -20)} text={linkLabel(sc, l)} color={l.kind === 'wifi' ? '#c4b5fd' : l.kind === 'trunk' ? '#fcd34d' : '#7dd3fc'} />
                  {!up && (
                    <g stroke="#ef4444" strokeWidth="3.5" strokeLinecap="round" pointerEvents="none">
                      <line x1={mid.x - 8} y1={mid.y - 8} x2={mid.x + 8} y2={mid.y + 8} />
                      <line x1={mid.x - 8} y1={mid.y + 8} x2={mid.x + 8} y2={mid.y - 8} />
                    </g>
                  )}
                  <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke="transparent" strokeWidth="18" className="cursor-pointer" onClick={() => toggleLink(l.id)}>
                    <title>{`${A.identity} ${l.a.port} ↔ ${B.identity} ${l.b.port} — clic para ${up ? 'cortar' : 'reconectar'}`}</title>
                  </line>
                </g>
              );
            })}

            {sc.devices.map((d) => {
              const isSel = selected === d.id;
              const isSrc = pingSrc === d.id;
              const isDst = pingDst === d.id;
              const downPorts = devicePorts(sc, d).filter((p) => linksAt(sc, d.id, p).some((l) => linkUp[l.id] === false));
              const imgOk = d.img && !broken[d.img];
              return (
                <g key={d.id} transform={`translate(${d.x},${d.y})`} onClick={() => onDeviceClick(d.id)} className="cursor-pointer">
                  <title>{`${d.identity} — ${d.model}${health[d.id] ? ' — SIN CONECTIVIDAD' : ''}`}</title>
                  {isSel && <circle r="50" fill="none" stroke="#38bdf8" strokeWidth="2.5" strokeDasharray="5 4" />}
                  {d.kind === 'cloud' ? (
                    <CloudShape />
                  ) : (
                    <>
                      <rect x="-38" y="-40" width="76" height="76" rx="12" fill="#f8fafc" stroke={health[d.id] ? '#ef4444' : '#334155'} strokeWidth={health[d.id] ? 3 : 1.5} />
                      {imgOk ? (
                        <image href={d.img} x="-34" y="-36" width="68" height="68" preserveAspectRatio="xMidYMid meet" onError={() => setBroken((b) => ({ ...b, [d.img]: true }))} />
                      ) : (
                        <FallbackGlyph kind={d.kind} model={d.model} />
                      )}
                    </>
                  )}
                  <text y="52" textAnchor="middle" fill="#f8fafc" fontSize="13" fontWeight="700">
                    {d.identity}
                  </text>
                  <text y="67" textAnchor="middle" fill="#7dd3fc" fontSize="12" fontFamily="ui-monospace, monospace">
                    {primaryIp(d) || 'L2 switch'}
                  </text>
                  {(isSrc || isDst) && (
                    <g transform="translate(0,-54)">
                      <rect x="-30" y="-9" width="60" height="17" rx="8" fill={isSrc ? '#0284c7' : '#7c3aed'} />
                      <text y="4" textAnchor="middle" fill="white" fontSize="12" fontWeight="700">
                        {isSrc ? 'ORIGEN' : 'DESTINO'}
                      </text>
                    </g>
                  )}
                  {(health[d.id] || downPorts.length > 0) && (
                    <g transform="translate(36,-38)">
                      <circle r="10" fill={health[d.id] ? '#dc2626' : '#f59e0b'} />
                      <text y="4" textAnchor="middle" fill="white" fontSize="12" fontWeight="800">
                        {health[d.id] ? '!' : downPorts.length}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {dot && (
              <g transform={`translate(${dot.x},${dot.y})`} pointerEvents="none">
                <circle r="13" fill={dot.phase === 'ret' ? '#34d399' : '#38bdf8'} opacity="0.3" />
                <rect x="-9" y="-6.5" width="18" height="13" rx="2" fill={dot.phase === 'ret' ? '#10b981' : '#0ea5e9'} stroke="white" strokeWidth="1.5" />
                <path d="M-9 -6.5 L0 1 L9 -6.5" fill="none" stroke="white" strokeWidth="1.5" />
              </g>
            )}
            {failPt && (
              <g transform={`translate(${failPt.x},${failPt.y})`} pointerEvents="none">
                <circle r="16" fill="#dc2626" opacity="0.25" />
                <g stroke="#f87171" strokeWidth="4" strokeLinecap="round">
                  <line x1="-9" y1="-9" x2="9" y2="9" />
                  <line x1="-9" y1="9" x2="9" y2="-9" />
                </g>
              </g>
            )}
          </svg>
        </div>

        {selDev && (
          <DevicePanel
            key={selDev.id}
            dev={selDev}
            env={env}
            actions={actions}
            onCommand={onCommand}
            onClose={() => setSelected(null)}
            imgOk={!!selDev.img && !broken[selDev.img]}
          />
        )}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
        <span><span className="inline-block w-5 border-t-2 border-slate-400 align-middle mr-1" />Ethernet</span>
        <span><span className="inline-block w-5 border-t-4 border-amber-500 align-middle mr-1" />Troncal 802.1Q</span>
        <span><span className="inline-block w-5 border-t-2 border-dotted border-violet-400 align-middle mr-1" />Inalámbrico</span>
        <span><span className="inline-block w-5 border-t-2 border-dashed border-red-500 align-middle mr-1" />Cortado</span>
        <span className="text-sky-300">■ ida</span>
        <span className="text-emerald-300">■ vuelta</span>
        <span><span className="text-red-400 font-bold">!</span> sin conectividad desde {sc.devs[sc.core].identity}</span>
      </div>

      {result && (
        <div className={`rounded-lg border p-3 space-y-2 ${!animDone ? 'border-sky-800 bg-sky-950/30' : result.res.ok || (result.kind === 'traceroute' && result.res.fwd.status === 'ok') ? 'border-emerald-700/60 bg-emerald-950/30' : 'border-red-800/60 bg-red-950/30'}`}>
          {!animDone ? (
            <div className="text-xs text-sky-200">Enviando ICMP {result.kind === 'traceroute' ? '(traceroute)' : 'echo-request'} de {sc.devs[result.res.srcDev].identity} hacia {result.res.dstIp}…</div>
          ) : (
            <>
              <div className="text-xs text-slate-100">{result.text}</div>
              <pre className="overflow-x-auto text-xs font-mono text-slate-300 leading-snug">{result.lines.join('\n')}</pre>
            </>
          )}
        </div>
      )}
    </section>
  );
}
