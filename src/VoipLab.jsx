import React, { useState } from 'react';
import { IMG } from './simEngine';

// ===========================================================================
// Bloques CLI (Linux / Ubuntu / Issabel) comentados línea por línea
// ===========================================================================
const UBUNTU_PREP_CLI = `# Vía B — Preparación de Servidor Ubuntu / Linux limpio para Telefonía VoIP
# Actualiza el índice local de paquetes desde los repositorios oficiales de Ubuntu/Debian
sudo apt update

# Instala de forma desatendida (-y) todas las actualizaciones de seguridad del sistema operativo
sudo apt upgrade -y

# Fija la zona horaria del servidor en America/La_Paz para registros exactos de llamadas (CDR)
sudo timedatectl set-timezone America/La_Paz

# Instala utilidades esenciales de red y depuración SIP en vivo (iproute2, net-tools, tcpdump y sngrep)
sudo apt install -y net-tools iproute2 curl wget vim tcpdump sngrep

# Instala el motor de telefonía IP Asterisk PBX y sus módulos de códecs básicos en Ubuntu Server
sudo apt install -y asterisk asterisk-core-sounds-es

# Habilita el arranque automático del servicio Asterisk al encender la máquina virtual
sudo systemctl enable --now asterisk

# Permite administración remota segura por SSH (TCP 22) en el cortafuegos UFW de Ubuntu
sudo ufw allow 22/tcp

# Permite acceso HTTPS/HTTP al panel de gestión web (TCP 80 y TCP 443)
sudo ufw allow 80,443/tcp

# Abre el puerto estándar de señalización SIP sobre UDP 5060 para registro de extensiones Linphone
sudo ufw allow 5060/udp

# Abre el rango completo de puertos multimedia RTP (UDP 10000 a 20000) para transporte de voz y video
sudo ufw allow 10000:20000/udp`;

const ISSABEL_CENTOS_SCRIPT_CLI = `# Alternativa en Linux CentOS 7 limpio — Script oficial de conversión a Issabel 4
# Actualiza todos los paquetes base de CentOS 7 antes de ejecutar el instalador de Issabel
yum update -y

# Instala wget y curl necesarios para descargar el script oficial de despliegue
yum install -y wget curl

# Descarga el instalador automatizado oficial de Issabel 4 desde SourceForge / repositorio Issabel
wget -O install-issabel.sh http://repo.issabel.org/issabel4-netinstall.sh

# Otorga permisos de ejecución al script descargado para el usuario root
chmod +x install-issabel.sh

# Ejecuta la instalación completa de Asterisk, FreePBX, MariaDB y panel HTTPS de Issabel
./install-issabel.sh`;

const NMTUI_STATIC_CLI = `# Fase 3A — Asignación de IP Estática 192.168.10.10/24 en Issabel / CentOS (nmtui y nmcli)
# Abre el asistente gráfico en consola (Text User Interface) de NetworkManager como usuario root
nmtui

# Opción equivalente directa por comandos (nmcli) sin menús interactivos sobre la tarjeta eth0:
# Configura la dirección IP fija 192.168.10.10 con máscara /24 (255.255.255.0) en la conexión eth0
nmcli connection modify eth0 ipv4.addresses 192.168.10.10/24

# Define al router MikroTik (192.168.10.1) como puerta de enlace predeterminada
nmcli connection modify eth0 ipv4.gateway 192.168.10.1

# Configura servidores DNS públicos para resolución de nombres desde la central PBX
nmcli connection modify eth0 ipv4.dns "8.8.8.8 1.1.1.1"

# Cambia el método IPv4 de automático (dhcp) a estático (manual)
nmcli connection modify eth0 ipv4.method manual

# Asegura que la tarjeta de red levante automáticamente en cada reinicio de la VM
nmcli connection modify eth0 connection.autoconnect yes

# Reinicia el servicio de red aplicando de inmediato la nueva dirección 192.168.10.10
systemctl restart network`;

const NETPLAN_UBUNTU_CLI = `# Fase 3B — Asignación de IP Estática 192.168.10.10/24 en Ubuntu Server con Netplan
# Abre o crea el archivo de configuración de red de Netplan con privilegios de administrador
sudo nano /etc/netplan/01-voip-static.yaml

# --- Contenido exacto dentro de /etc/netplan/01-voip-static.yaml (respetar sangría de 2 espacios) ---
# Declara el bloque raíz de configuración de red en Ubuntu
network:
  # Especifica la versión 2 de la sintaxis oficial de Netplan
  version: 2
  # Utiliza systemd-networkd como motor de red para servidores Ubuntu
  renderer: networkd
  # Inicia la sección de interfaces físicas Ethernet (reemplazar enp0s3 si ip addr muestra otro nombre)
  ethernets:
    # Identifica el adaptador en Modo Puente expuesto por VirtualBox a Ubuntu
    enp0s3:
      # Desactiva DHCPv4 para evitar que la IP de la central telefónica cambie
      dhcp4: no
      # Fija la dirección IP estática 192.168.10.10 con prefijo /24
      addresses: [192.168.10.10/24]
      # Declara la tabla de rutas estáticas del servidor
      routes:
        # Apunta la ruta por defecto hacia la IP LAN del router MikroTik (192.168.10.1)
        - to: default
          # Define el siguiente salto hacia el gateway del laboratorio
          via: 192.168.10.1
      # Configura los servidores de nombres DNS
      nameservers:
        # Define Google DNS y Cloudflare DNS como resolutores primarios
        addresses: [8.8.8.8, 1.1.1.1]

# Restringe permisos de lectura/escritura solo a root (exigido por Netplan en Ubuntu 22.04/24.04)
sudo chmod 600 /etc/netplan/01-voip-static.yaml

# Valida y aplica en caliente la nueva IP estática 192.168.10.10 sin reiniciar la máquina virtual
sudo netplan apply`;

const VERIFY_CONSOLE_CLI = `# Fase 3C — Verificación en Consola root tras fijar la IP Estática 192.168.10.10/24
# Muestra las tarjetas de red confirmando que eth0 / enp0s3 tenga asignada 192.168.10.10/24
ip addr show

# Verifica en la tabla de enrutamiento de Linux que exista "default via 192.168.10.1"
ip route show

# Envía 4 paquetes ICMP al gateway MikroTik para validar el Modo Puente (Bridged) de VirtualBox
ping -c 4 192.168.10.1

# Comprueba salida hacia Internet a través del NAT del router MikroTik
ping -c 4 8.8.8.8

# Confirma que el motor telefónico Asterisk esté activo (active running en color verde)
systemctl status asterisk

# Verifica que Asterisk esté escuchando peticiones SIP en el socket UDP 0.0.0.0:5060
ss -ulpn | grep 5060`;

const ASTERISK_CODECS_VERIFY_CLI = `# Fase 5 — Comprobación de Red SIP, Puertos RTP y Códecs desde Consola Linux
# Consulta a Asterisk la configuración global SIP (verifica External IP 192.168.10.10 y Localnet)
asterisk -rx "sip show settings"

# Muestra el rango de puertos UDP reservados por Asterisk para audio y video RTP (10000 a 20000)
asterisk -rx "rtp show settings"

# Lista los códecs de audio (ulaw, alaw, gsm) y video (h264, vp8) habilitados en el motor
asterisk -rx "core show codecs"`;

const ASTERISK_DIAG_CLI = `# Fase 6 — Diagnóstico en Vivo de Registro SIP y Flujo RTP durante una Llamada
# Lista todas las extensiones SIP (100, 101, 102), sus IPs actuales y estado OK con latencia en ms
asterisk -rx "sip show peers"

# Muestra los canales activos y qué códec (ulaw/alaw/h264) negoció una llamada en curso
asterisk -rx "core show channels concise"

# Ingresa a la consola interactiva de Asterisk con nivel de detalle 3 para ver el marcado en tiempo real
asterisk -rvvv

# Activa dentro de la consola de Asterisk la traza de paquetes RTP para diagnosticar One-Way Audio
rtp set debug on

# Desactiva la traza RTP una vez verificado el intercambio bidireccional de paquetes de voz
rtp set debug off

# Sale de la consola interactiva de Asterisk sin detener el servicio telefónico en segundo plano
quit`;

// ===========================================================================
// Datos estructurados del Laboratorio VoIP
// ===========================================================================
const TOPO_NODES = [
  {
    id: 'router-lab',
    name: 'Router-Lab',
    ip: '192.168.10.1/24',
    role: 'MikroTik hAP lite TC · Gateway + DHCP + Wi-Fi VOIP-LAB',
    port: 'ether1 WAN · bridge1 (ether2, ether3, wlan1)',
    tone: 'cyan',
    img: IMG.hap,
  },
  {
    id: 'vm-issabel',
    name: 'VM-Issabel-PBX',
    ip: '192.168.10.10/24',
    role: 'VirtualBox (Bridged) · Linux / Ubuntu + Issabel Asterisk',
    port: 'ether2 · SIP UDP 5060 · RTP 10000–20000',
    tone: 'emerald',
    badge: 'PBX',
  },
  {
    id: 'pc-linphone',
    name: 'PC-Linphone (Ext. 100)',
    ip: '192.168.10.20/24',
    role: 'Laptop con Softphone Linphone · Display Name: laptop',
    port: 'ether3 · Cuenta sip:100@192.168.10.10',
    tone: 'violet',
    badge: '100',
  },
  {
    id: 'movil-linphone',
    name: 'Móviles Linphone (Ext. 101 / 102)',
    ip: '192.168.10.30–.31/24',
    role: 'Smartphones en Wi-Fi VOIP-LAB · celular / celular2',
    port: 'wlan1 2,4 GHz · sip:101 y sip:102@192.168.10.10',
    tone: 'cyan',
    badge: '101/102',
  },
];

const SIP_EXTENSIONS_TABLE = [
  {
    ext: '100',
    displayName: 'laptop',
    device: 'PC-Linphone (ether3 · 192.168.10.20)',
    secret: 'telecom1234',
    dtmf: 'rfc2833',
    nat: 'yes',
    sysUser: 'usuario100',
  },
  {
    ext: '101',
    displayName: 'celular',
    device: 'Móvil 1 en Wi-Fi VOIP-LAB (192.168.10.30)',
    secret: 'telecom1234',
    dtmf: 'rfc2833',
    nat: 'yes',
    sysUser: 'usuario101',
  },
  {
    ext: '102',
    displayName: 'celular2',
    device: 'Móvil 2 en Wi-Fi VOIP-LAB (192.168.10.31)',
    secret: 'telecom1234',
    dtmf: 'rfc2833',
    nat: 'yes',
    sysUser: 'usuario102',
  },
];

const PHASES_META = [
  { num: 1, id: 'fase1', short: 'Fase 1 · VirtualBox Bridged', title: 'VirtualBox y Red en Modo Puente (Bridged Adapter)' },
  { num: 2, id: 'fase2', short: 'Fase 2 · Linux e Issabel', title: 'Instalación de Linux / Ubuntu e Issabel PBX' },
  { num: 3, id: 'fase3', short: 'Fase 3 · Consola e IP Fija', title: 'Consola root e IP Estática 192.168.10.10/24 (nmtui y netplan)' },
  { num: 4, id: 'fase4', short: 'Fase 4 · Web y Extensiones', title: 'Acceso Web HTTPS, Extensiones SIP (100–102) y Usuarios' },
  { num: 5, id: 'fase5', short: 'Fase 5 · NAT y Códecs SIP', title: 'Ajustes SIP, NAT y Códecs Audio/Video (Asterisk SIP Settings)' },
  { num: 6, id: 'fase6', short: 'Fase 6 · Linphone y Pruebas', title: 'Softphone Linphone (PC y Móvil) y Diagnóstico VoIP' },
];

const TROUBLESHOOTING_ITEMS = [
  {
    id: 'chk-bridged',
    symptom: 'Linphone queda en "Registration in progress" o da Timeout (Error 408)',
    cause: 'El Adaptador 1 de VirtualBox sigue en NAT (IP 10.0.2.15) o seleccionaste la tarjeta Wi-Fi desconectada en vez de la tarjeta Ethernet cableada al MikroTik.',
    fix: 'Cambiar Adaptador 1 a Adaptador Puente (Bridged Adapter) con Modo Promiscuo: Permitir todo, y verificar ping desde la PC hacia 192.168.10.10.',
  },
  {
    id: 'chk-apply',
    symptom: 'Linphone rechaza el registro con "403 Forbidden" o "404 Not Found"',
    cause: 'La contraseña (secret) no coincide o creaste la extensión pulsando Submit pero olvidaste presionar el botón rojo superior Apply changes / Apply Config.',
    fix: 'En Issabel Web pulsar siempre la barra roja superior Apply Config y copiar exactamente el campo secret de la extensión.',
  },
  {
    id: 'chk-oneway',
    symptom: 'One-Way Audio (la llamada conecta pero solo se oye de un lado o se corta a los 30 s)',
    cause: 'Asterisk anuncia una IP incorrecta en el cuerpo SDP o un firewall bloquea el flujo de audio RTP (UDP 10000–20000) aunque SIP (UDP 5060) sí conectó.',
    fix: 'En Asterisk SIP Settings configurar NAT=yes, Static IP=192.168.10.10 y Local Networks=192.168.10.0/255.255.255.0, y permitir UDP 10000–20000.',
  },
  {
    id: 'chk-active',
    symptom: 'Linphone está registrado pero al marcar 101 llama por Internet en vez de la central local',
    cause: 'La cuenta sip:100@192.168.10.10 se agregó en el asistente pero no quedó seleccionada como cuenta activa predeterminada en la esquina superior izquierda.',
    fix: 'Hacer clic en el selector superior izquierdo de Linphone y elegir sip:100@192.168.10.10 verificando el punto verde junto a la extensión.',
  },
];

// ===========================================================================
// Subcomponente reutilizable para bloques de comandos con botón de copiado
// ===========================================================================
function CodeBlockCard({ id, title, badge, code, copiedId, onCopy }) {
  const isCopied = copiedId === id;
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-cyan-300">{title}</span>
          {badge && (
            <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs font-mono text-slate-300">
              {badge}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => onCopy(id, code)}
          className="rounded-lg border border-emerald-700/70 bg-emerald-950/60 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-900/50 transition"
        >
          {isCopied ? '✓ Comandos copiados' : 'Copiar comandos'}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-lg border border-slate-800/90 bg-slate-900/95 p-3 text-xs font-mono text-emerald-300 leading-relaxed">
        {code}
      </pre>
    </div>
  );
}

// ===========================================================================
// Componente principal del Módulo 6: VoipLab
// ===========================================================================
export default function VoipLab({ lessonId = 'm6-virtualbox-issabel' }) {
  const [activePhase, setActivePhase] = useState(() =>
    lessonId === 'm6-extensiones-linphone' ? 4 : 1
  );
  const [showAllPhases, setShowAllPhases] = useState(false);
  const [installVia, setInstallVia] = useState('iso'); // 'iso' | 'ubuntu'
  const [netMethod, setNetMethod] = useState('nmtui'); // 'nmtui' | 'netplan'
  const [copiedId, setCopiedId] = useState('');
  const [checkedDiag, setCheckedDiag] = useState({});

  const handleCopy = (id, text) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedId(id);
    setTimeout(() => {
      setCopiedId((prev) => (prev === id ? '' : prev));
    }, 2000);
  };

  const toggleDiag = (id) => {
    setCheckedDiag((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const isPhaseVisible = (num) => showAllPhases || activePhase === num;

  const toneBadge = {
    cyan: 'border-cyan-700/60 bg-cyan-950/60 text-cyan-300',
    emerald: 'border-emerald-700/60 bg-emerald-950/60 text-emerald-300',
    violet: 'border-violet-700/60 bg-violet-950/60 text-violet-300',
  };

  return (
    <div className="space-y-6">
      {/* ================================================================= */}
      {/* CABECERA Y ARQUITECTURA DE RED DEL LABORATORIO VOIP (192.168.10.0/24) */}
      {/* ================================================================= */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-700/60 bg-cyan-950/60 px-2.5 py-0.5 text-xs font-semibold text-cyan-300">
              Módulo 6 · Telefonía IP en Laboratorio (Ref. LDF VoIP · Págs. 37–49)
            </span>
            <h3 className="text-base sm:text-lg font-bold text-white">
              Central VoIP con VirtualBox (Bridged), Linux / Ubuntu, Issabel PBX y Softphones Linphone
            </h3>
            <p className="text-xs text-slate-400">
              Despliegue completo desde la creación de la Máquina Virtual hasta llamadas de voz y video SIP/RTP entre PC y smartphones conectados al router MikroTik.
            </p>
          </div>
        </div>

        {/* Tarjetas de los 4 nodos de la topología VoIP */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {TOPO_NODES.map((node) => (
            <div
              key={node.id}
              className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-2 flex flex-col justify-between"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">{node.name}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-xs font-mono ${toneBadge[node.tone]}`}>
                    {node.ip}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  {node.img ? (
                    <div className="h-10 w-10 shrink-0 rounded-lg border border-slate-800 bg-white p-1 flex items-center justify-center">
                      <img src={node.img} alt={node.name} className="max-h-full max-w-full object-contain" loading="lazy" />
                    </div>
                  ) : (
                    <div className="h-10 w-10 shrink-0 rounded-lg border border-slate-700 bg-slate-900 flex items-center justify-center text-xs font-mono font-bold text-emerald-300">
                      {node.badge}
                    </div>
                  )}
                  <p className="text-xs text-slate-300 leading-snug">{node.role}</p>
                </div>
              </div>
              <div className="rounded border border-slate-800/90 bg-slate-900/90 px-2 py-1 text-xs font-mono text-slate-300">
                {node.port}
              </div>
            </div>
          ))}
        </div>

        {/* Barra de navegación de las 6 Fases Interactivas */}
        <div className="border-t border-slate-800 pt-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-300">
              Selecciona una fase para seguir el laboratorio paso a paso:
            </span>
            <button
              type="button"
              onClick={() => setShowAllPhases((v) => !v)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                showAllPhases
                  ? 'border-violet-400 bg-violet-500/20 text-violet-200'
                  : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600'
              }`}
            >
              {showAllPhases ? 'Mostrando las 6 fases (Cambiar a vista por pestaña)' : 'Expandir las 6 fases a la vez'}
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
            {PHASES_META.map((p) => {
              const selected = !showAllPhases && activePhase === p.num;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setShowAllPhases(false);
                    setActivePhase(p.num);
                  }}
                  className={`rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition ${
                    selected
                      ? 'border-cyan-400 bg-cyan-950/50 text-cyan-200 ring-1 ring-cyan-400/40'
                      : 'border-slate-800 bg-slate-950/80 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="font-bold">{p.short}</div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* FASE 1: VirtualBox y Red en Modo Puente (Bridged Adapter)          */}
      {/* ================================================================= */}
      {isPhaseVisible(1) && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <span className="text-xs font-mono font-semibold text-cyan-300">FASE 1 DE 6 · HIPERVISOR Y CAPA 2</span>
              <h4 className="text-base font-bold text-white">
                Creación de la Máquina Virtual en VirtualBox y Red en Modo Puente (Bridged)
              </h4>
            </div>
            {!showAllPhases && (
              <button
                type="button"
                onClick={() => setActivePhase(2)}
                className="rounded-lg bg-cyan-600 hover:bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Siguiente: Fase 2 →
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-violet-300">
                1. Parámetros de Creación de la VM (Máquina &gt; Nueva)
              </div>
              <ul className="space-y-2 text-xs text-slate-300 leading-relaxed">
                <li>
                  <strong className="text-white">Nombre y Sistema Operativo:</strong> Escribir <code className="text-cyan-300">Issabel-PBX-Lab</code>. Elegir Tipo <code className="text-cyan-300">Linux</code> y Versión <code className="text-emerald-300">Red Hat (64-bit)</code> si usarás la ISO oficial de Issabel 4 (basada en CentOS 7), o <code className="text-emerald-300">Ubuntu (64-bit)</code> si instalarás sobre Ubuntu Server.
                </li>
                <li>
                  <strong className="text-white">Memoria RAM:</strong> Asignar <code className="text-cyan-300">2048 MB</code> (2 GB) para que Asterisk, MariaDB y el panel web Apache HTTPS operen sin latencia de audio.
                </li>
                <li>
                  <strong className="text-white">Disco Duro Virtual:</strong> Seleccionar <em>Crear un disco duro virtual ahora</em> → formato <code className="text-cyan-300">VDI (VirtualBox Disk Image)</code> → <em>Reservado dinámicamente</em> → tamaño <code className="text-emerald-300">15 GB a 20 GB</code>.
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-emerald-800/60 bg-emerald-950/20 p-4 space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-emerald-300">
                2. Ajuste Crítico: Configuración &gt; Red &gt; Adaptador 1 (Bridged)
              </div>
              <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-300 leading-relaxed">
                <li>
                  Seleccionar la VM → clic en <strong className="text-white">Configuración &gt; Red &gt; pestaña Adaptador 1</strong> y verificar que <em>Habilitar adaptador de red</em> esté marcado.
                </li>
                <li>
                  Cambiar <code className="text-rose-300">Conectado a: NAT</code> por <strong className="text-emerald-300">Adaptador Puente (Bridged Adapter)</strong>.
                </li>
                <li>
                  En <strong className="text-white">Nombre:</strong> elegir la <strong className="text-cyan-300">tarjeta física Ethernet RJ45</strong> de tu PC conectada al puerto <code className="text-cyan-300">ether2</code> de <code className="text-white">Router-Lab</code> (no elegir el adaptador Wi-Fi de la laptop si estás cableado).
                </li>
                <li>
                  Desplegar <strong className="text-white">Avanzadas</strong> → cambiar <strong className="text-white">Modo Promiscuo:</strong> a <code className="text-emerald-300">Permitir todo (Allow All)</code>, verificar <em>Cable conectado</em> activo y pulsar <strong className="text-white">Aceptar</strong>.
                </li>
              </ol>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-3.5">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-1.5 pr-3">Modo en VirtualBox</th>
                  <th className="py-1.5 pr-3">IP que recibe la VM</th>
                  <th className="py-1.5 pr-3">¿Alcanzable desde Celulares Wi-Fi?</th>
                  <th className="py-1.5">Impacto en Telefonía SIP / RTP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-slate-300">
                <tr>
                  <td className="py-2 pr-3 font-mono text-rose-300">NAT (Por defecto)</td>
                  <td className="py-2 pr-3 font-mono">10.0.2.15/24</td>
                  <td className="py-2 pr-3 text-rose-300 font-semibold">No (aislada)</td>
                  <td className="py-2">Los softphones de la LAN 192.168.10.0/24 no pueden registrar en UDP 5060.</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 font-mono text-emerald-300 font-semibold">Adaptador Puente (Bridged)</td>
                  <td className="py-2 pr-3 font-mono text-emerald-300">192.168.10.10/24</td>
                  <td className="py-2 pr-3 text-emerald-300 font-semibold">Sí (Capa 2 directa)</td>
                  <td className="py-2">La VM actúa como un host físico más en el bridge1 del MikroTik; registro SIP y voz RTP directos.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* FASE 2: Instalación de Linux / Ubuntu e Issabel PBX                */}
      {/* ================================================================= */}
      {isPhaseVisible(2) && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <span className="text-xs font-mono font-semibold text-cyan-300">FASE 2 DE 6 · SISTEMA OPERATIVO Y CENTRAL PBX</span>
              <h4 className="text-base font-bold text-white">
                Instalación de Linux / Ubuntu e Issabel PBX
              </h4>
            </div>
            {!showAllPhases && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setActivePhase(1)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300"
                >
                  ← Fase 1
                </button>
                <button
                  type="button"
                  onClick={() => setActivePhase(3)}
                  className="rounded-lg bg-cyan-600 hover:bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Siguiente: Fase 3 →
                </button>
              </div>
            )}
          </div>

          {/* Selector Vía A (ISO Issabel) vs Vía B (Ubuntu / Linux limpio) */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setInstallVia('iso')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                installVia === 'iso'
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-800 bg-slate-950 text-slate-300'
              }`}
            >
              Vía A (Recomendada en Lab): ISO Oficial issabel4-USB-DVD-x86_64.iso
            </button>
            <button
              type="button"
              onClick={() => setInstallVia('ubuntu')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                installVia === 'ubuntu'
                  ? 'border-violet-400 bg-violet-500/20 text-violet-200'
                  : 'border-slate-800 bg-slate-950 text-slate-300'
              }`}
            >
              Vía B: Servidor Ubuntu / Linux Limpio (CLI apt / script netinstall)
            </button>
          </div>

          {installVia === 'iso' ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2.5">
                <div className="text-xs font-semibold uppercase tracking-wide text-emerald-300">
                  1. Carga de ISO y Parámetros Regionales (Anaconda)
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-300 leading-relaxed">
                  <li>
                    En VirtualBox abrir <code className="text-cyan-300">Configuración &gt; Almacenamiento &gt; Controlador IDE (Vacío)</code>, hacer clic en el ícono de disco óptico y seleccionar <code className="text-emerald-300">issabel4-USB-DVD-x86_64.iso</code>.
                  </li>
                  <li>
                    Iniciar la VM y pulsar <code className="text-white">Enter</code> sobre <strong>Install Issabel 4</strong>.
                  </li>
                  <li>
                    <strong className="text-white">Fecha y Hora (Date &amp; Time):</strong> Seleccionar región <code className="text-cyan-300">America/La_Paz</code> (Bolivia UTC-4) y pulsar <em>Listo (Done)</em>.
                  </li>
                  <li>
                    <strong className="text-white">Teclado (Keyboard):</strong> Añadir distribución <code className="text-cyan-300">Español (Latinoamericano / latam)</code> para escribir sin errores símbolos como <code className="text-white">/</code>, <code className="text-white">-</code> y <code className="text-white">*</code>.
                  </li>
                  <li>
                    <strong className="text-white">Destino de Instalación y Red:</strong> Marcar el disco VDI de <code className="text-white">15–20 GB</code> con particionado automático y activar el botón <code className="text-emerald-300">ON</code> en <code className="text-cyan-300">Network &amp; Host Name</code> (<code className="text-white">eth0</code>). Pulsar <strong>Begin Installation</strong>.
                  </li>
                </ol>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2.5">
                <div className="text-xs font-semibold uppercase tracking-wide text-violet-300">
                  2. Las 3 Contraseñas Obligatorias de Issabel PBX
                </div>
                <p className="text-xs text-slate-400">
                  Durante la copia de paquetes y el primer reinicio, el instalador solicita exactamente tres credenciales distintas; anótalas en tu cuaderno de laboratorio:
                </p>
                <div className="space-y-2 text-xs">
                  <div className="rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
                    <div className="font-semibold text-cyan-300">1) Usuario root (Consola Linux / SSH)</div>
                    <div className="text-slate-300">Control total del sistema operativo y red (<code className="text-white">nmtui</code>). Ej.: <code className="text-emerald-300">TelecoRoot2026</code></div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
                    <div className="font-semibold text-violet-300">2) Base de datos MariaDB / MySQL (root DB)</div>
                    <div className="text-slate-300">Almacena configuraciones internas y registros de llamadas CDR. Ej.: <code className="text-emerald-300">TelecoDB2026</code></div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
                    <div className="font-semibold text-emerald-300">3) Usuario admin (Panel Web HTTPS Issabel)</div>
                    <div className="text-slate-300">Credencial para entrar a <code className="text-white">https://192.168.10.10</code>. Ej.: <code className="text-emerald-300">telecom1234</code></div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <CodeBlockCard
                id="ubuntu-prep-cli"
                title="Preparación de Servidor Ubuntu LTS (Actualización, Asterisk, Diagnóstico y Firewall UFW)"
                badge="Ubuntu 22.04 / 24.04 LTS"
                code={UBUNTU_PREP_CLI}
                copiedId={copiedId}
                onCopy={handleCopy}
              />
              <CodeBlockCard
                id="centos-netinstall-cli"
                title="Instalación de Issabel 4 por Script sobre Servidor Linux CentOS 7 Limpio"
                badge="CentOS 7 Minimal"
                code={ISSABEL_CENTOS_SCRIPT_CLI}
                copiedId={copiedId}
                onCopy={handleCopy}
              />
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* FASE 3: Consola root e IP Estática 192.168.10.10/24                */}
      {/* ================================================================= */}
      {isPhaseVisible(3) && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <span className="text-xs font-mono font-semibold text-cyan-300">FASE 3 DE 6 · DIRECCIONAMIENTO ESTÁTICO DE LA CENTRAL</span>
              <h4 className="text-base font-bold text-white">
                Inicio en Consola <code className="text-emerald-300">root</code> y Asignación de IP Fija <code className="text-cyan-300">192.168.10.10/24</code>
              </h4>
            </div>
            {!showAllPhases && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setActivePhase(2)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300"
                >
                  ← Fase 2
                </button>
                <button
                  type="button"
                  onClick={() => setActivePhase(4)}
                  className="rounded-lg bg-cyan-600 hover:bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Siguiente: Fase 4 →
                </button>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2 text-xs text-slate-300 leading-relaxed">
            <div className="font-semibold text-white">
              Lectura del banner inicial en consola (<code className="text-cyan-300">issabel login:</code>)
            </div>
            <p>
              1) Escribir <code className="text-emerald-300">root</code> + <code className="text-white">Enter</code> e introducir la contraseña de consola (por seguridad Linux no muestra asteriscos al teclear). 2) Al iniciar sesión, Issabel muestra el mensaje: <code className="text-cyan-300">For access to the Issabel web GUI use this URL: https://192.168.10.XX</code> (IP temporal entregada por DHCP). 3) Para que los teléfonos SIP nunca pierdan la central al reiniciar el router, fijamos la IP estática <strong className="text-emerald-300">192.168.10.10/24</strong> (fuera del pool DHCP <code className="text-white">.20–.150</code>):
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setNetMethod('nmtui')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                netMethod === 'nmtui'
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-800 bg-slate-950 text-slate-300'
              }`}
            >
              Método A: nmtui / nmcli (Issabel 4 / CentOS / Red Hat)
            </button>
            <button
              type="button"
              onClick={() => setNetMethod('netplan')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                netMethod === 'netplan'
                  ? 'border-violet-400 bg-violet-500/20 text-violet-200'
                  : 'border-slate-800 bg-slate-950 text-slate-300'
              }`}
            >
              Método B: Netplan YAML (Ubuntu Server 22.04 / 24.04)
            </button>
          </div>

          {netMethod === 'nmtui' ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-xs text-slate-300 leading-relaxed">
                <strong className="text-cyan-300">Ruta guiada dentro de <code className="text-white">nmtui</code>:</strong>{' '}
                Ejecutar <code className="text-emerald-300">nmtui</code> → <code className="text-white">Modificar una conexión</code> → elegir <code className="text-white">eth0</code> (o <code className="text-white">enp0s3</code>) → cambiar <code className="text-white">Configuración IPv4</code> de <em>Automático</em> a <strong className="text-emerald-300">&lt;Manual&gt;</strong> → pulsar <code className="text-white">&lt;Mostrar&gt;</code> y rellenar: <strong className="text-white">Direcciones:</strong> <code className="text-emerald-300">192.168.10.10/24</code>, <strong className="text-white">Puerta de enlace:</strong> <code className="text-cyan-300">192.168.10.1</code>, <strong className="text-white">Servidores DNS:</strong> <code className="text-cyan-300">8.8.8.8</code>, marcar <code className="text-emerald-300">[X] Conectar automáticamente</code> → bajar hasta <code className="text-white">&lt;Aceptar&gt;</code> → <code className="text-white">Salir</code>.
              </div>
              <CodeBlockCard
                id="nmtui-static-cli"
                title="Configuración de IP Estática 192.168.10.10/24 en Issabel / CentOS"
                badge="nmtui + nmcli"
                code={NMTUI_STATIC_CLI}
                copiedId={copiedId}
                onCopy={handleCopy}
              />
            </div>
          ) : (
            <CodeBlockCard
              id="netplan-ubuntu-cli"
              title="Configuración de IP Estática 192.168.10.10/24 en Ubuntu Server (/etc/netplan)"
              badge="Netplan YAML"
              code={NETPLAN_UBUNTU_CLI}
              copiedId={copiedId}
              onCopy={handleCopy}
            />
          )}

          <CodeBlockCard
            id="verify-console-cli"
            title="Comprobación Obligatoria de Conectividad y Puerto SIP 5060 en Consola"
            badge="Diagnóstico Linux"
            code={VERIFY_CONSOLE_CLI}
            copiedId={copiedId}
            onCopy={handleCopy}
          />
        </section>
      )}

      {/* ================================================================= */}
      {/* FASE 4: Acceso Web HTTPS, Extensiones SIP (100–102) y Usuarios     */}
      {/* ================================================================= */}
      {isPhaseVisible(4) && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <span className="text-xs font-mono font-semibold text-cyan-300">FASE 4 DE 6 · PANEL WEB ISSABEL Y EXTENSIONES SIP</span>
              <h4 className="text-base font-bold text-white">
                Acceso Web (<code className="text-emerald-300">https://192.168.10.10</code>), Extensiones SIP y Usuarios
              </h4>
            </div>
            {!showAllPhases && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setActivePhase(3)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300"
                >
                  ← Fase 3
                </button>
                <button
                  type="button"
                  onClick={() => setActivePhase(5)}
                  className="rounded-lg bg-cyan-600 hover:bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Siguiente: Fase 5 →
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-cyan-300">
                1. Certificado HTTPS Autofirmado y Processes Status
              </div>
              <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-300 leading-relaxed">
                <li>
                  En el navegador de la laptop abrir <code className="text-emerald-300">https://192.168.10.10</code> (incluir <code className="text-white">https://</code> obligatoriamente).
                </li>
                <li>
                  Ante el aviso de certificado TLS autofirmado, pulsar <strong className="text-white">Configuración avanzada (Advanced)</strong> → <strong className="text-cyan-300">Continuar a 192.168.10.10 (sitio no seguro)</strong>.
                </li>
                <li>
                  Iniciar sesión con Usuario <code className="text-emerald-300">admin</code> y la contraseña web definida en la Fase 2 (<code className="text-emerald-300">telecom1234</code>).
                </li>
                <li>
                  Ir a <code className="text-cyan-300">System &gt; Dashboard</code> y auditar el recuadro <strong className="text-white">Processes Status</strong>: verificar que <strong>Asterisk (Telefonía)</strong>, <strong>MySQL/MariaDB</strong> y <strong>Apache</strong> muestren estado <span className="rounded bg-emerald-950 px-1.5 py-0.5 font-mono font-semibold text-emerald-300">RUNNING</span> en verde.
                </li>
              </ol>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-violet-300">
                2. Crear Extensiones SIP y Vincular Usuarios del Sistema
              </div>
              <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-300 leading-relaxed">
                <li>
                  Ir a <code className="text-cyan-300">PBX &gt; PBX Configuration &gt; Basic &gt; Extensions</code>.
                </li>
                <li>
                  En el selector <em>Device</em> mantener <strong className="text-white">Generic SIP Device</strong> y pulsar <strong className="text-white">Submit</strong>.
                </li>
                <li>
                  Para cada extensión (<code className="text-emerald-300">100</code>, <code className="text-emerald-300">101</code> y <code className="text-emerald-300">102</code>), rellenar <code className="text-white">User Extension</code>, <code className="text-white">Display Name</code> y en la sección <em>Device Options</em> definir <code className="text-white">secret</code>, <code className="text-cyan-300">dtmfmode = rfc2833</code> y <code className="text-cyan-300">nat = yes</code>.
                </li>
                <li>
                  Pulsar <strong className="text-white">Submit</strong> abajo y hacer clic en el botón rojo superior <span className="rounded bg-rose-950 border border-rose-700 px-1.5 py-0.5 font-semibold text-rose-300">Apply changes / Apply Config</span>.
                </li>
                <li>
                  Finalmente abrir <code className="text-cyan-300">System &gt; Users &gt; Users &gt; Create New User</code>, crear el usuario operador y en el campo <strong className="text-white">Extension</strong> vincular su extensión SIP (<code className="text-emerald-300">100</code>, <code className="text-emerald-300">101</code> o <code className="text-emerald-300">102</code>) → pulsar <strong>Save</strong>.
                </li>
              </ol>
            </div>
          </div>

          {/* Tabla exacta de las 3 extensiones del laboratorio */}
          <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-3.5">
            <div className="text-xs font-semibold text-emerald-300 mb-2">
              Plan de Numeración SIP del Laboratorio (Generic SIP Device)
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-1.5 pr-3">User Extension</th>
                  <th className="py-1.5 pr-3">Display Name</th>
                  <th className="py-1.5 pr-3">Equipo / Cliente</th>
                  <th className="py-1.5 pr-3">secret (Clave SIP)</th>
                  <th className="py-1.5 pr-3">dtmfmode</th>
                  <th className="py-1.5 pr-3">nat</th>
                  <th className="py-1.5">System &gt; Users</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 font-mono text-slate-200">
                {SIP_EXTENSIONS_TABLE.map((row) => (
                  <tr key={row.ext}>
                    <td className="py-2 pr-3 font-bold text-emerald-300">{row.ext}</td>
                    <td className="py-2 pr-3 text-cyan-300">{row.displayName}</td>
                    <td className="py-2 pr-3 font-sans text-slate-300">{row.device}</td>
                    <td className="py-2 pr-3 text-violet-300">{row.secret}</td>
                    <td className="py-2 pr-3">{row.dtmf}</td>
                    <td className="py-2 pr-3">{row.nat}</td>
                    <td className="py-2 text-slate-400">{row.sysUser} → Ext. {row.ext}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* FASE 5: Ajustes SIP, NAT y Códecs Audio/Video                      */}
      {/* ================================================================= */}
      {isPhaseVisible(5) && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <span className="text-xs font-mono font-semibold text-cyan-300">FASE 5 DE 6 · PARÁMETROS SDP/RTP Y CÓDECS</span>
              <h4 className="text-base font-bold text-white">
                Ajustes SIP, NAT y Códecs de Audio/Video (<code className="text-cyan-300">Asterisk SIP Settings</code>)
              </h4>
            </div>
            {!showAllPhases && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setActivePhase(4)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300"
                >
                  ← Fase 4
                </button>
                <button
                  type="button"
                  onClick={() => setActivePhase(6)}
                  className="rounded-lg bg-cyan-600 hover:bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Siguiente: Fase 6 →
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-emerald-300">
                1. Parámetros NAT Settings (Prevención de One-Way Audio)
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                En Issabel Web abrir <code className="text-cyan-300">PBX &gt; PBX Configuration &gt; Unembedded IssabelPBX</code> (o en la columna izquierda ir a <code className="text-cyan-300">Tools &gt; Asterisk SIP Settings</code>):
              </p>
              <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed">
                <li>
                  <strong className="text-white">NAT:</strong> seleccionar <code className="text-emerald-300">yes</code>.
                </li>
                <li>
                  <strong className="text-white">IP Configuration:</strong> marcar <code className="text-emerald-300">Static IP</code>.
                </li>
                <li>
                  <strong className="text-white">Override External IP:</strong> escribir <code className="text-cyan-300">192.168.10.10</code>.
                </li>
                <li>
                  <strong className="text-white">Local Networks:</strong> ingresar <code className="text-cyan-300">192.168.10.0 / 255.255.255.0</code> (si enlazas con el Módulo 4 de radioenlaces, pulsa <em>Add Local Network Field</em> y añade <code className="text-slate-200">10.0.0.0 / 255.255.255.0</code>).
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-violet-300">
                2. Códecs de Audio y Habilitación de Videollamada SIP
              </div>
              <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed">
                <li>
                  <strong className="text-white">Audio Codecs (en orden):</strong> marcar <code className="text-emerald-300">ulaw</code> (G.711 μ-law · 64 kbps voz clara sin compresión), <code className="text-emerald-300">alaw</code> (G.711 A-law · 64 kbps) y <code className="text-emerald-300">gsm</code> (13 kbps · bajo consumo de ancho de banda).
                </li>
                <li>
                  <strong className="text-white">Video Support:</strong> cambiar a <code className="text-cyan-300">Enabled</code> para permitir negociación de cámara entre clientes Linphone.
                </li>
                <li>
                  <strong className="text-white">Video Codecs:</strong> marcar las casillas <code className="text-violet-300">h264</code> y <code className="text-violet-300">vp8</code>.
                </li>
                <li>
                  Bajar al final de la página, pulsar <strong className="text-white">Submit Changes</strong> y confirmar arriba en el botón rojo <span className="rounded bg-rose-950 border border-rose-700 px-1.5 py-0.5 font-semibold text-rose-300">Apply Config</span>.
                </li>
              </ul>
            </div>
          </div>

          <CodeBlockCard
            id="asterisk-codecs-cli"
            title="Auditoría de Parámetros SIP, Puertos RTP y Códecs desde Terminal root"
            badge="Asterisk CLI"
            code={ASTERISK_CODECS_VERIFY_CLI}
            copiedId={copiedId}
            onCopy={handleCopy}
          />
        </section>
      )}

      {/* ================================================================= */}
      {/* FASE 6: Softphone Linphone (PC y Móvil) y Diagnóstico              */}
      {/* ================================================================= */}
      {isPhaseVisible(6) && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <span className="text-xs font-mono font-semibold text-cyan-300">FASE 6 DE 6 · CLIENTES SIP Y DIAGNÓSTICO DE LLAMADAS</span>
              <h4 className="text-base font-bold text-white">
                Registro en Softphone Linphone (PC y Móvil), Llamada de Prueba y Checklist RTP
              </h4>
            </div>
            {!showAllPhases && (
              <button
                type="button"
                onClick={() => setActivePhase(5)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300"
              >
                ← Fase 5
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-cyan-300">
                1. Asistente de Cuenta SIP en Linphone (Desktop y Android/iOS)
              </div>
              <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-300 leading-relaxed">
                <li>
                  Conectar la laptop a <code className="text-cyan-300">ether3</code> (<code className="text-white">192.168.10.20</code>) y los smartphones al Wi-Fi <code className="text-cyan-300">VOIP-LAB</code> (<code className="text-white">192.168.10.30+</code>).
                </li>
                <li>
                  Abrir <strong className="text-white">Linphone</strong> → menú <code className="text-cyan-300">Asistente (Assistant) &gt; Usar una cuenta SIP (Use a SIP account)</code>.
                </li>
                <li>
                  Completar los 4 campos de autenticación:
                  <div className="mt-1.5 rounded-lg border border-slate-800 bg-slate-900 p-2.5 font-mono text-xs text-slate-200 space-y-0.5">
                    <div>Usuario (Username): <span className="text-emerald-300 font-bold">100</span> (laptop) · <span className="text-emerald-300 font-bold">101</span> / <span className="text-emerald-300 font-bold">102</span> (celulares)</div>
                    <div>Dominio SIP (SIP Domain): <span className="text-cyan-300 font-bold">192.168.10.10</span> (sin https://)</div>
                    <div>Contraseña (Password): <span className="text-violet-300">telecom1234</span></div>
                    <div>Transporte (Transport): <span className="text-emerald-300">UDP</span> (puerto 5060)</div>
                  </div>
                </li>
                <li>
                  Pulsar el botón <strong className="text-emerald-300">USE (Usar)</strong>.
                </li>
              </ol>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-emerald-300">
                2. Selección de Cuenta Activa (Punto Verde) y Llamada en Vivo
              </div>
              <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-300 leading-relaxed">
                <li>
                  En la esquina superior izquierda de Linphone, desplegar el selector de identidades y elegir <code className="text-emerald-300">sip:100@192.168.10.10</code> comprobando que muestre el <strong className="text-emerald-300">punto verde (Conectado / Registered)</strong>.
                </li>
                <li>
                  En Issabel Web verificar en <code className="text-cyan-300">PBX &gt; Tools &gt; Asterisk Info &gt; Peers</code> que las extensiones <code className="text-white">100</code>, <code className="text-white">101</code> y <code className="text-white">102</code> aparezcan con <code className="text-emerald-300">Status: OK (X ms)</code>.
                </li>
                <li>
                  En la barra de marcación de la laptop (<code className="text-white">100</code>) digitar <code className="text-emerald-300">101</code> y presionar llamar; contestar en el celular, confirmar audio bidireccional sin cortes y pulsar el ícono de cámara para probar videollamada <code className="text-violet-300">H.264 / VP8</code>.
                </li>
                <li>
                  <strong className="text-white">Puertos en juego:</strong> <code className="text-cyan-300">UDP 5060</code> gestiona el registro y timbrado (<code className="text-white">REGISTER / INVITE / 200 OK / BYE</code>), mientras que <code className="text-emerald-300">UDP 10000–20000</code> transporta los paquetes RTP de voz y video.
                </li>
              </ol>
            </div>
          </div>

          <CodeBlockCard
            id="asterisk-diag-cli"
            title="Monitoreo en Vivo de Peers SIP y Depuración de Paquetes RTP en Consola"
            badge="Asterisk Debug"
            code={ASTERISK_DIAG_CLI}
            copiedId={copiedId}
            onCopy={handleCopy}
          />

          {/* Checklist interactivo de Diagnóstico VoIP */}
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-sm font-semibold text-white">
                Checklist Interactivo de Diagnóstico (Fallas Frecuentes en Laboratorio VoIP)
              </h5>
              <span className="text-xs font-mono text-emerald-300">
                Verificados: {Object.values(checkedDiag).filter(Boolean).length} / {TROUBLESHOOTING_ITEMS.length}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {TROUBLESHOOTING_ITEMS.map((item) => {
                const done = !!checkedDiag[item.id];
                return (
                  <label
                    key={item.id}
                    className={`rounded-xl border p-3 space-y-1.5 cursor-pointer transition block ${
                      done
                        ? 'border-emerald-700/70 bg-emerald-950/25'
                        : 'border-slate-800 bg-slate-900/75 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={() => toggleDiag(item.id)}
                        className="mt-0.5 accent-emerald-400"
                      />
                      <span className="text-xs font-semibold text-white leading-snug">{item.symptom}</span>
                    </div>
                    <p className="text-xs text-slate-400 pl-5 leading-relaxed">
                      <strong className="text-amber-300">Causa:</strong> {item.cause}
                    </p>
                    <p className="text-xs text-slate-300 pl-5 leading-relaxed">
                      <strong className="text-emerald-300">Solución:</strong> {item.fix}
                    </p>
                  </label>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
