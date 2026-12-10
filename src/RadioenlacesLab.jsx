import React, { useState } from 'react';
import { IMG } from './simEngine';

const NOISE_FLOOR_DBM = -117;

// ===========================================================================
// Bloques constructores reutilizables por equipo (WinBox v3/v4 + CLI v6/v7)
// ===========================================================================
const makeLdfEmisor = ({ stepNum, id, name, ip, carriesVlans }) => ({
  step: stepNum,
  id,
  name,
  model: 'LDF 5 · RBLDF-5nD (Level 3)',
  img: IMG.ldf5,
  band: `${ip}/24 · PtP 5180 MHz`,
  badgeTone: 'violet',
  role: 'Transmisor troncal Punto a Punto 5 GHz (mode=bridge)',
  interfaces: `bridge1 (ether1 + wlan1) · wlan1 mode=bridge · 5180 MHz · SSID=ENLACE_TRONCAL${
    carriesVlans ? ' · Pasa tags VLAN 10/20' : ''
  }`,
  nextLink: { type: 'rf', label: 'Enlace RF PtP 5 GHz (5180 MHz UNII-1 no-DFS)' },
  winbox: [
    {
      title: '1. Nombrar el equipo y crear Security Profile WPA2-PSK (AES-CCM)',
      v3: `1) Menú izquierdo System > Identity: escribir ${name.split(' ')[0]} y pulsar OK. 2) Menú izquierdo Wireless > pestaña Security Profiles > botón [+]: completar Name: LLAVE1, Mode: dynamic keys, marcar casilla Authentication Types: WPA2 PSK, marcar Unicast Ciphers: aes ccm y Group Ciphers: aes ccm, y escribir WPA2 Pre-Shared Key: Teleco2UMSS2026. Pulsar Apply y OK (verificar que la fila LLAVE1 aparezca en la lista).`,
      v4: `1) Menú izquierdo System > Identity: ingresar Name: ${name.split(' ')[0]} y pulsar Apply. 2) Menú izquierdo Wireless > Security Profiles > botón New: completar Name: LLAVE1, Mode: dynamic-keys, marcar Authentication Types: WPA2 PSK, Unicast/Group Ciphers: aes-ccm y WPA2 Pre-Shared Key: Teleco2UMSS2026. Pulsar Apply y OK.`,
    },
    {
      title: '2. Configurar wlan1 como transmisor PtP (mode=bridge en 5180 MHz)',
      v3: 'Menú izquierdo Wireless > pestaña WiFi Interfaces > doble clic sobre wlan1 > pestaña Wireless > pulsar botón derecho Advanced Mode: fijar Mode: bridge (permitido por licencia Level 3 para 1 enlace PtP), Band: 5GHz-A/N, Channel Width: 20/40MHz Ce, Frequency: 5180 (canal UNII-1 sin espera DFS), SSID: ENLACE_TRONCAL, Wireless Protocol: 802.11 y Security Profile: LLAVE1. Pulsar botón Enable (✓) o Apply y OK; comprobar que wlan1 no esté en gris cursivo (disabled).',
      v4: 'Menú izquierdo Wireless > WiFi Interfaces > clic en wlan1 (activar vista Advanced): configurar Mode: bridge, Band: 5ghz-a/n, Channel Width: 20/40mhz-Ce, Frequency: 5180, SSID: ENLACE_TRONCAL, Wireless Protocol: 802.11 y Security Profile: LLAVE1. Marcar Enabled, pulsar Apply y OK, y verificar que el estado cambie a running ap cuando el receptor se asocie.',
    },
    {
      title: `3. Crear bridge1 transparente${carriesVlans ? ' (dejando pasar etiquetas VLAN 802.1Q)' : ''} y asociar puertos`,
      v3: `1) Menú izquierdo Bridge > pestaña Bridge > botón [+]: Name: bridge1, Protocol Mode: rstp y dejar VLAN Filtering DESMARCADO (${
        carriesVlans
          ? 'así reenvía transparentemente las tramas etiquetadas de VLAN 10 y VLAN 20 sin alterarlas'
          : 'puente transparente de Capa 2'
      }); pulsar Apply y OK. 2) Pestaña Ports > botón [+]: Interface: ether1, Bridge: bridge1 -> Apply y OK. Repetir botón [+]: Interface: wlan1, Bridge: bridge1 -> Apply y OK (ambos puertos mostrarán bandera S de Slave y R cuando tengan enlace).`,
      v4: `1) Menú izquierdo Bridge > Bridges > botón New: Name: bridge1, Protocol Mode: rstp, VLAN Filtering: no -> Apply y OK. 2) Bridge > Ports > botón New: agregar Interface: ether1 en Bridge: bridge1 -> OK; repetir New para Interface: wlan1 en Bridge: bridge1 -> OK (verificar banderas RS).`,
    },
    {
      title: `4. Asignar IP de gestión ${ip}/24 sobre bridge1 y ruta por defecto`,
      v3: `1) Menú izquierdo IP > Addresses > botón [+]: Address: ${ip}/24, Interface: bridge1 (nunca sobre ether1 ni wlan1 porque son puertos esclavos) -> Apply y OK (verificar Network: 10.0.0.0). 2) Menú izquierdo IP > Routes > botón [+]: Dst. Address: 0.0.0.0/0, Gateway: 10.0.0.1 -> Apply y OK (comprobar bandera AS en color negro: reachable bridge1).`,
      v4: `1) Menú izquierdo IP > Addresses > botón New: Address: ${ip}/24, Interface: bridge1 -> Apply y OK. 2) Menú izquierdo IP > Routes > botón New: Dst. Address: 0.0.0.0/0, Gateway: 10.0.0.1 -> Apply y OK (verificar bandera AS activa).`,
    },
  ],
  cliV6: `# ${name} (${ip}/24) — LDF 5 Transmisor PtP en 5180 MHz (RouterOS v6)
# Asigna el nombre identificador del radio emisor para distinguirlo en WinBox Neighbors
/system identity set name="${name.split(' ')[0]}"

# Crea el puente lógico bridge1 con RSTP y sin filtrado VLAN (reenvía tramas L2 y tags 802.1Q intactos)
/interface bridge add name=bridge1 protocol-mode=rstp vlan-filtering=no

# Incorpora el puerto físico cableado ether1 (que viene de PROVEEDOR) como esclavo de bridge1
/interface bridge port add bridge=bridge1 interface=ether1

# Incorpora la interfaz inalámbrica wlan1 de 5 GHz dentro del mismo dominio de Capa 2 bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Crea el perfil de seguridad LLAVE1 con autenticación WPA2-PSK y cifrado por hardware AES-CCM
/interface wireless security-profiles add name=LLAVE1 mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="Teleco2UMSS2026"

# Activa wlan1 en mode=bridge (AP para 1 solo cliente en licencia Level 3), canal fijo no-DFS 5180 MHz y ancho 20/40MHz-Ce
# Opcional en mesa de aula (<3 m) para evitar saturacion > -40 dBm: tx-power-mode=all-rates-fixed tx-power=5
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=bridge band=5ghz-a/n channel-width=20/40mhz-Ce frequency=5180 ssid="ENLACE_TRONCAL" wireless-protocol=802.11 security-profile=LLAVE1

# Asigna la IP estática de administración sobre la interfaz maestra bridge1 (nunca sobre puertos esclavos)
/ip address add address=${ip}/24 interface=bridge1 comment="Gestion LDF5 Emisor"

# Define la puerta de enlace predeterminada hacia PROVEEDOR (10.0.0.1) para gestión e Internet
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Gateway hacia PROVEEDOR"`,
  cliV7: `# ${name} (${ip}/24) — LDF 5 Transmisor PtP en 5180 MHz (RouterOS v7 paquete wireless)
# Asigna el nombre identificador del radio emisor en RouterOS v7
/system identity set name="${name.split(' ')[0]}"

# Crea el puente Capa 2 bridge1 con protocolo RSTP y vlan-filtering desactivado (puente transparente)
/interface bridge add name=bridge1 protocol-mode=rstp vlan-filtering=no

# Une la interfaz Ethernet ether1 (entrada desde PROVEEDOR + PoE pasivo) al puente bridge1
/interface bridge port add bridge=bridge1 interface=ether1

# Une la interfaz de radio wlan1 al puente bridge1 para conmutar tramas entre cable y aire
/interface bridge port add bridge=bridge1 interface=wlan1

# Configura el perfil WPA2-PSK con cifrado AES-CCM obligatorio para modulaciones 802.11n MCS altas
/interface wireless security-profiles add name=LLAVE1 mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="Teleco2UMSS2026"

# Configura wlan1 como transmisor PtP (mode=bridge) en frecuencia fija 5180 MHz (banda UNII-1 libre de radar DFS)
# Opcional en mesa de aula (<3 m) para evitar saturacion > -40 dBm: tx-power-mode=all-rates-fixed tx-power=5
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=bridge band=5ghz-a/n channel-width=20/40mhz-Ce frequency=5180 ssid="ENLACE_TRONCAL" wireless-protocol=802.11 security-profile=LLAVE1

# Configura la dirección IP de gestión sobre bridge1 dentro de la subred 10.0.0.0/24
/ip address add address=${ip}/24 interface=bridge1 comment="Gestion LDF5 Emisor"

# Añade ruta estática por defecto apuntando al router PROVEEDOR (10.0.0.1)
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Gateway hacia PROVEEDOR"`,
});

const makeLdfStation = ({
  stepNum,
  id,
  name,
  ip,
  freq,
  ssid,
  nextLabel,
  supportsDualMode,
  carriesVlans,
}) => ({
  step: stepNum,
  id,
  name,
  model: 'LDF 5 · RBLDF-5nD (Level 3)',
  img: IMG.ldf5,
  band: `${ip}/24 · ${freq} MHz`,
  badgeTone: 'violet',
  role: supportsDualMode
    ? 'Receptor / CPE 5 GHz (Selector: station-bridge L2 vs. station L3)'
    : 'Receptor troncal PtP 5 GHz (mode=station-bridge L2)',
  interfaces: `bridge1 (wlan1 + ether1) · mode=station-bridge · ${freq} MHz · SSID=${ssid}`,
  nextLink: nextLabel ? { type: 'utp', label: nextLabel } : null,
  supportsDualMode,
  carriesVlans,
  winbox: [
    {
      title: '1. Identidad del equipo y Security Profile idéntico al AP emisor',
      v3: `1) Menú izquierdo System > Identity: escribir ${name.split(' ')[0]} -> OK. 2) Menú izquierdo Wireless > pestaña Security Profiles > botón [+]: Name: LLAVE1, Mode: dynamic keys, marcar WPA2 PSK, Unicast/Group Ciphers: aes ccm y escribir exactamente la misma WPA2 Pre-Shared Key del transmisor (Teleco2UMSS2026). Pulsar Apply y OK.`,
      v4: `1) Menú izquierdo System > Identity: Name: ${name.split(' ')[0]} -> Apply. 2) Menú izquierdo Wireless > Security Profiles > botón New: Name: LLAVE1, Mode: dynamic-keys, Authentication Types: WPA2 PSK, Ciphers: aes-ccm y clave Teleco2UMSS2026. Pulsar Apply y OK.`,
    },
    {
      title: `2. Configurar wlan1 en mode=station-bridge (${freq} MHz · SSID ${ssid})`,
      v3: `Menú izquierdo Wireless > pestaña WiFi Interfaces > doble clic en wlan1 > pestaña Wireless (activar Advanced Mode): seleccionar Mode: station bridge (modo MikroTik de 4 direcciones MAC que transporta múltiples MACs transparentemente), Band: 5GHz-A/N, Channel Width: 20/40MHz Ce, Frequency: ${freq}, SSID: ${ssid}, Security Profile: LLAVE1. Habilitar wlan1, pulsar Apply y OK, y verificar en la barra inferior de la ventana el mensaje "connected to ess" y la bandera R (Running).`,
      v4: `Menú izquierdo Wireless > WiFi Interfaces > wlan1: fijar Mode: station-bridge, Band: 5ghz-a/n, Channel Width: 20/40mhz-Ce, Frequency: ${freq}, SSID: ${ssid}, Security Profile: LLAVE1. Marcar Enabled, pulsar Apply y OK, y confirmar en Wireless > Registration que aparezca el AP remoto con CCQ > 90%.`,
    },
    {
      title: '3. Crear puente transparente bridge1 y unir wlan1 + ether1',
      v3: `1) Menú izquierdo Bridge > pestaña Bridge > botón [+]: Name: bridge1, Protocol Mode: rstp, dejar VLAN Filtering DESMARCADO${
        carriesVlans ? ' (indispensable para que las etiquetas VLAN 10 y VLAN 20 pasen sin bloqueo)' : ''
      } -> Apply y OK. 2) Pestaña Ports > botón [+]: agregar Interface: wlan1 en Bridge: bridge1 -> OK; pulsar [+] nuevamente y agregar Interface: ether1 en Bridge: bridge1 -> OK (verificar banderas RS en ambos puertos).`,
      v4: '1) Menú izquierdo Bridge > Bridges > botón New: Name: bridge1, Protocol Mode: rstp, VLAN Filtering: no -> Apply y OK. 2) Bridge > Ports > botón New: asociar wlan1 a bridge1 -> OK, y asociar ether1 a bridge1 -> OK.',
    },
    {
      title: `4. Asignar IP de gestión ${ip}/24 sobre bridge1 y verificar enlace`,
      v3: `1) Menú izquierdo IP > Addresses > botón [+]: Address: ${ip}/24, Interface: bridge1 -> Apply y OK. 2) IP > Routes > botón [+]: Dst. Address: 0.0.0.0/0, Gateway: 10.0.0.1 -> Apply y OK (verificar bandera AS en negro). 3) En Tools > Ping probar ping a 10.0.0.1 confirmando 0% packet loss.`,
      v4: `1) Menú izquierdo IP > Addresses > botón New: Address: ${ip}/24, Interface: bridge1 -> Apply y OK. 2) IP > Routes > botón New: Dst. Address: 0.0.0.0/0, Gateway: 10.0.0.1 -> Apply y OK. Verificar respuesta ICMP a 10.0.0.1 en Tools > Ping.`,
    },
  ],
  cliV6: `# ${name} (${ip}/24) — Escenario A: Puente Capa 2 con station-bridge (RouterOS v6)
# Define el nombre del equipo receptor para identificarlo en WinBox y pruebas de enlace
/system identity set name="${name.split(' ')[0]}"

# Crea el puente transparente bridge1 (RSTP activo, vlan-filtering=no para no alterar tramas ni tags VLAN)
/interface bridge add name=bridge1 protocol-mode=rstp vlan-filtering=no

# Agrega la interfaz inalámbrica wlan1 al bridge1 (permitido gracias a las tramas de 4 MACs de station-bridge)
/interface bridge port add bridge=bridge1 interface=wlan1

# Agrega el puerto físico ether1 al bridge1 para entregar red Capa 2 hacia el siguiente equipo por cable UTP
/interface bridge port add bridge=bridge1 interface=ether1

# Crea el perfil WPA2-PSK con cifrado AES-CCM coincidente con el transmisor de 5 GHz
/interface wireless security-profiles add name=LLAVE1 mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="Teleco2UMSS2026"

# Configura wlan1 en mode=station-bridge apuntando a la frecuencia fija ${freq} MHz y SSID ${ssid}
# Opcional en mesa de aula (<3 m) para evitar saturacion > -40 dBm: tx-power-mode=all-rates-fixed tx-power=5
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=station-bridge band=5ghz-a/n channel-width=20/40mhz-Ce frequency=${freq} ssid="${ssid}" wireless-protocol=802.11 security-profile=LLAVE1

# Asigna la IP de administración sobre el maestro bridge1 dentro del segmento troncal 10.0.0.0/24
/ip address add address=${ip}/24 interface=bridge1 comment="Gestion LDF5 station-bridge"

# Configura la ruta por defecto hacia PROVEEDOR (10.0.0.1) para gestión remota y pruebas de ping
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Gateway hacia PROVEEDOR"`,
  cliV7: `# ${name} (${ip}/24) — Escenario A: Puente Capa 2 con station-bridge (RouterOS v7 paquete wireless)
# Define la identidad del receptor LDF 5 en RouterOS v7
/system identity set name="${name.split(' ')[0]}"

# Crea el puente Capa 2 bridge1 sin filtrado VLAN para operar como cable virtual transparente
/interface bridge add name=bridge1 protocol-mode=rstp vlan-filtering=no

# Vincula wlan1 como puerto esclavo de bridge1 para pasar múltiples direcciones MAC de clientes
/interface bridge port add bridge=bridge1 interface=wlan1

# Vincula ether1 como puerto esclavo de bridge1 entregando conectividad al equipo inferior
/interface bridge port add bridge=bridge1 interface=ether1

# Configura las credenciales inalámbricas WPA2-PSK AES-CCM idénticas al AP de 5 GHz
/interface wireless security-profiles add name=LLAVE1 mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="Teleco2UMSS2026"

# Enlaza wlan1 en mode=station-bridge sobre ${freq} MHz y SSID ${ssid}
# Opcional en mesa de aula (<3 m) para evitar saturacion > -40 dBm: tx-power-mode=all-rates-fixed tx-power=5
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=station-bridge band=5ghz-a/n channel-width=20/40mhz-Ce frequency=${freq} ssid="${ssid}" security-profile=LLAVE1

# Asigna dirección IP de gestión sobre bridge1 (nunca sobre ether1 o wlan1)
/ip address add address=${ip}/24 interface=bridge1 comment="Gestion LDF5 station-bridge"

# Establece el gateway predeterminado hacia PROVEEDOR (10.0.0.1)
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Gateway hacia PROVEEDOR"`,
  altL3: {
    note: carriesVlans
      ? 'Advertencia importante con VLANs: en RouterOS v7 con driver wifi-qcom (o frente a un AP no-MikroTik) no existe station-bridge (solo estándar 802.11 de 3 direcciones MAC). Al usar mode=station enrutado en Capa 3 se CORTA el puente L2 y las etiquetas VLAN 10 y VLAN 20 no atraviesan directamente hacia ROUTER_LOCAL (requeriría un túnel EoIP o VXLAN sobre IP). Nota sobre station-pseudobridge: hace traducción ARP-NAT en L2, pero falla con múltiples clientes DHCP o tramas VLAN.'
      : 'Por qué existe el Escenario B: equipos con paquete wifi-qcom / wifiwave2 en RouterOS v7 (o al conectar contra un AP de otra marca) usan tramas 802.11 estándar de 3 direcciones MAC y NO admiten station-bridge. Aquí wlan1 opera como WAN en mode=station y ether1 entrega una subred LAN propia (192.168.50.0/24) con DHCP Server y NAT masquerade. (Nota: station-pseudobridge intenta puentear en L2 mediante ARP-NAT, pero provoca conflictos con varios clientes DHCP detrás de ether1).',
    winbox: [
      {
        title: '1. NO crear bridge entre wlan1 y ether1 (interfaces L3 separadas)',
        v3: 'Menú izquierdo Bridge > pestaña Ports: verificar que ni wlan1 ni ether1 estén dentro de un bridge (si aparecen, seleccionarlos y pulsar botón [-] Remove). Así wlan1 funcionará como puerto WAN inalámbrico y ether1 como puerto LAN cableado.',
        v4: 'Menú izquierdo Bridge > Ports: asegurarse de que wlan1/wifi1 y ether1 NO estén asociados a ningún bridge (eliminar cualquier vínculo con Remove) para que operen como interfaces enrutadas independientes.',
      },
      {
        title: `2. Configurar wlan1 como WAN en mode=station (${ip}/24 · ${freq} MHz)`,
        v3: `1) Menú izquierdo Wireless > WiFi Interfaces > doble clic en wlan1 > pestaña Wireless: Mode: station (modo cliente estándar 802.11 de 3 MACs), Band: 5GHz-A/N, Channel Width: 20/40MHz Ce, Frequency: ${freq}, SSID: ${ssid}, Security Profile: LLAVE1 -> Apply y OK (verificar estado "connected to ess"). 2) IP > Addresses > [+]: Address: ${ip}/24, Interface: wlan1 -> OK (o usar IP > DHCP Client sobre wlan1). 3) IP > Routes > [+]: Dst. Address: 0.0.0.0/0, Gateway: 10.0.0.1 -> OK.`,
        v4: `1) Menú izquierdo Wireless (o WiFi en driver wifi-qcom) > wlan1/wifi1: Mode: station, Frequency: ${freq}, SSID: ${ssid}, contraseña WPA2-PSK Teleco2UMSS2026 -> Apply y OK (confirmar bandera R). 2) IP > Addresses > New: Address: ${ip}/24, Interface: wlan1/wifi1 -> OK. 3) IP > Routes > New: Dst. Address: 0.0.0.0/0, Gateway: 10.0.0.1 -> OK.`,
      },
      {
        title: '3. Configurar subred LAN 192.168.50.1/24 en ether1 + DHCP Server',
        v3: '1) Menú izquierdo IP > Addresses > botón [+]: Address: 192.168.50.1/24, Interface: ether1 -> Apply y OK. 2) Menú izquierdo IP > DHCP Server > botón DHCP Setup: elegir DHCP Server Interface: ether1 -> Next en espacio 192.168.50.0/24 -> Next en Gateway 192.168.50.1 -> Next en Addresses to Give Out 192.168.50.2-192.168.50.100 -> DNS Servers: 8.8.8.8 -> Next hasta completar exitosamente.',
        v4: '1) Menú izquierdo IP > Addresses > botón New: Address: 192.168.50.1/24, Interface: ether1 -> Apply y OK. 2) IP > DHCP Server > botón DHCP Setup: seleccionar Interface: ether1 y completar el asistente con red 192.168.50.0/24, gateway 192.168.50.1 y DNS 8.8.8.8.',
      },
      {
        title: '4. Activar NAT masquerade sobre wlan1 y comprobar salto L3 extra',
        v3: 'Menú izquierdo IP > Firewall > pestaña NAT > botón [+]: pestaña General -> Chain: srcnat, Out. Interface: wlan1; pestaña Action -> Action: masquerade -> pulsar Apply y OK. Comprobar con Tools > Traceroute desde el cliente que ahora aparece el salto adicional 192.168.50.1 antes de 10.0.0.1.',
        v4: 'Menú izquierdo IP > Firewall > NAT > botón New: Chain: srcnat, Out. Interface: wlan1 (o wifi1), Action: masquerade -> Apply y OK. Verificar conectividad a Internet y el salto extra 192.168.50.1 en Tools > Traceroute.',
      },
    ],
    cliV6: `# ${name} — Escenario B: Enrutado Capa 3 con mode=station + NAT (RouterOS v6)
# Asigna identidad indicando que este LDF 5 opera como CPE enrutado de Capa 3
/system identity set name="${name.split(' ')[0]}-L3"

# Crea el perfil de seguridad WPA2-PSK AES-CCM para autenticarse contra el AP de 5 GHz
/interface wireless security-profiles add name=LLAVE1 mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="Teleco2UMSS2026"

# Configura wlan1 en mode=station (cliente 802.11 estándar de 3 direcciones MAC, sin bridge)
# Opcional en mesa de aula (<3 m) para evitar saturacion > -40 dBm: tx-power-mode=all-rates-fixed tx-power=5
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=station band=5ghz-a/n channel-width=20/40mhz-Ce frequency=${freq} ssid="${ssid}" security-profile=LLAVE1

# Asigna la dirección IP WAN directamente sobre wlan1 dentro de la red inalámbrica 10.0.0.0/24
/ip address add address=${ip}/24 interface=wlan1 comment="WAN RF mode=station"

# Asigna una subred LAN independiente 192.168.50.1/24 al puerto Ethernet ether1 hacia ROUTER_LOCAL
/ip address add address=192.168.50.1/24 interface=ether1 comment="LAN CPE hacia ROUTER_LOCAL"

# Define la ruta por defecto saliendo hacia el router PROVEEDOR (10.0.0.1) por el enlace inalámbrico
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Salida hacia PROVEEDOR"

# Crea el pool de direcciones IP para entregar automáticamente IP WAN a ROUTER_LOCAL por ether1
/ip pool add name=pool-cpe ranges=192.168.50.2-192.168.50.100

# Habilita el servidor DHCP sobre la interfaz cableada ether1 (disabled=no)
/ip dhcp-server add name=dhcp-cpe interface=ether1 address-pool=pool-cpe lease-time=1d disabled=no

# Configura la red DHCP 192.168.50.0/24 anunciando a este LDF 5 (192.168.50.1) como puerta de enlace
/ip dhcp-server network add address=192.168.50.0/24 gateway=192.168.50.1 dns-server=8.8.8.8,1.1.1.1

# Traduce (NAT masquerade) la subred 192.168.50.0/24 con la IP WAN de wlan1 (${ip}) al salir por aire
/ip firewall nat add chain=srcnat out-interface=wlan1 action=masquerade comment="NAT CPE L3"`,
    cliV7: `# ${name} — Escenario B: Enrutado Capa 3 en RouterOS v7 (driver wifi-qcom / wifiwave2)
# Identifica el CPE operando en modo estación Capa 3 compatible con wifi-qcom en RouterOS v7
/system identity set name="${name.split(' ')[0]}-L3-V7"

# Configura wifi1 en mode=station (único modo cliente estándar en wifi-qcom sin station-bridge) sobre ${freq} MHz
# Opcional en mesa de aula (<3 m) para evitar saturacion > -40 dBm: tx-power-mode=all-rates-fixed tx-power=5 (o channel.tx-power=5 en wifi-qcom)
/interface wifi set [ find default-name=wifi1 ] disabled=no channel.frequency=${freq} configuration.mode=station configuration.ssid="${ssid}" security.authentication-types=wpa2-psk security.passphrase="Teleco2UMSS2026"

# Asigna la IP WAN ${ip}/24 directamente a la interfaz inalámbrica wifi1 (sin puente L2)
/ip address add address=${ip}/24 interface=wifi1 comment="WAN RF wifi-qcom"

# Asigna la IP puerta de enlace LAN 192.168.50.1/24 al puerto cableado ether1
/ip address add address=192.168.50.1/24 interface=ether1 comment="LAN CPE hacia ROUTER_LOCAL"

# Apunta el tráfico hacia Internet/PROVEEDOR a través del gateway 10.0.0.1
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Salida hacia PROVEEDOR"

# Define el rango DHCP para el router domiciliario conectado al puerto ether1
/ip pool add name=pool-cpe ranges=192.168.50.2-192.168.50.100

# Activa el servidor DHCP en ether1 usando el pool recién creado
/ip dhcp-server add name=dhcp-cpe interface=ether1 address-pool=pool-cpe lease-time=1d disabled=no

# Declara gateway 192.168.50.1 y servidores DNS para los clientes de ether1
/ip dhcp-server network add address=192.168.50.0/24 gateway=192.168.50.1 dns-server=8.8.8.8,1.1.1.1

# Aplica NAT srcnat masquerade sobre wifi1 para permitir salida hacia 10.0.0.0/24 e Internet
/ip firewall nat add chain=srcnat out-interface=wifi1 action=masquerade comment="NAT CPE L3"`,
  },
});

const makeOmnitik = ({ stepNum, id, carriesVlans }) => ({
  step: stepNum,
  id,
  name: 'OMNITIK (.4)',
  model: 'OmniTIK 5 ac · RBOmniTikG-5HacD (Level 4)',
  img: IMG.omnitik,
  band: '10.0.0.4/24 · PtMP 5745 MHz',
  badgeTone: 'violet',
  role: 'Nodo Central Punto a Multipunto 360° (7,5 dBi · ap-bridge)',
  interfaces: `bridge1 (ether2 + wlan1) · mode=ap-bridge · 5745 MHz · SSID=OMNITIK_PTMP · default-forwarding=no${
    carriesVlans ? ' · Pasa VLAN 10/20' : ''
  }`,
  nextLink: { type: 'rf', label: 'Cobertura RF PtMP 360° en 5745 MHz (UNII-3 no-DFS)' },
  winbox: [
    {
      title: '1. Identidad y creación de bridge1 uniendo ether2 + wlan1',
      v3: `1) Menú izquierdo System > Identity: Name: OMNITIK -> OK. 2) Menú izquierdo Bridge > pestaña Bridge > botón [+]: Name: bridge1, Protocol Mode: rstp, dejar VLAN Filtering DESMARCADO${
        carriesVlans ? ' (para conmutar sin bloqueo las etiquetas VLAN 10 y VLAN 20 hacia los CPEs)' : ''
      } -> Apply y OK. 3) Pestaña Ports > botón [+]: seleccionar Interface: ether2 (puerto físico donde ingresa el cable desde RECEPTOR1), Bridge: bridge1 -> OK; pulsar [+] y agregar Interface: wlan1 en Bridge: bridge1 -> OK (verificar banderas RS).`,
      v4: '1) Menú izquierdo System > Identity: Name: OMNITIK -> Apply. 2) Bridge > Bridges > botón New: Name: bridge1, Protocol Mode: rstp, VLAN Filtering: no -> OK. 3) Bridge > Ports > botón New: asociar Interface: ether2 a bridge1 -> OK y asociar Interface: wlan1 a bridge1 -> OK.',
    },
    {
      title: '2. Security Profile y wlan1 en mode=ap-bridge (5745 MHz · aislamiento de clientes)',
      v3: '1) Menú izquierdo Wireless > pestaña Security Profiles > botón [+]: Name: LLAVE1, Mode: dynamic keys, marcar WPA2 PSK, Unicast/Group Ciphers: aes ccm, WPA2 Pre-Shared Key: Teleco2UMSS2026 -> Apply y OK. 2) Pestaña WiFi Interfaces > doble clic en wlan1 > pestaña Wireless (activar Advanced Mode): Mode: ap bridge (habilitado por licencia Level 4 para múltiples CPEs), Band: 5GHz-A/N/AC, Channel Width: 20/40MHz Ce, Frequency: 5745 (UNII-3 sin DFS y separado de 5180 MHz del backhaul), SSID: OMNITIK_PTMP, Security Profile: LLAVE1 y DESMARCAR casilla Default Forward (aísla tráfico directo entre CPEs). Habilitar wlan1, pulsar Apply y OK y confirmar bandera R.',
      v4: '1) Wireless > Security Profiles > New: Name: LLAVE1, WPA2 PSK, aes-ccm y clave Teleco2UMSS2026 -> OK. 2) Wireless > WiFi Interfaces > wlan1: Mode: ap-bridge, Band: 5ghz-a/n/ac, Channel Width: 20/40mhz-Ce, Frequency: 5745, SSID: OMNITIK_PTMP, Security Profile: LLAVE1 y Default Forward: no. Marcar Enabled, pulsar Apply y OK.',
    },
    {
      title: '3. Control de señal mínima en Access List (-78..120 dBm)',
      v3: 'Menú izquierdo Wireless > pestaña Access List > botón [+]: Interface: wlan1, Signal Range: -78..120, marcar Authentication: yes y desmarcar Forwarding (no) -> pulsar Apply y OK. Así ningún CPE mal alineado con señal peor a -78 dBm degradará el airtime de toda la celda multipunto.',
      v4: 'Menú izquierdo Wireless > Access List > botón New: Interface: wlan1, Signal Range: -78..120, Authentication: yes, Forwarding: no -> pulsar Apply y OK.',
    },
    {
      title: '4. IP de gestión 10.0.0.4/24, Gateway y control de caudal (Simple Queues)',
      v3: '1) Menú izquierdo IP > Addresses > botón [+]: Address: 10.0.0.4/24, Interface: bridge1 -> OK. 2) IP > Routes > botón [+]: Dst. Address: 0.0.0.0/0, Gateway: 10.0.0.1 -> OK (verificar bandera AS). 3) Menú izquierdo Queues > pestaña Simple Queues > botón [+]: Name: Limite-CPE2, Target: 10.0.0.5/32, Target Upload Max Limit: 10M, Target Download Max Limit: 20M -> Apply y OK.',
      v4: '1) IP > Addresses > New: Address: 10.0.0.4/24, Interface: bridge1 -> OK. 2) IP > Routes > New: Dst. Address: 0.0.0.0/0, Gateway: 10.0.0.1 -> OK. 3) Queues > Simple Queues > New: Name: Limite-CPE2, Target: 10.0.0.5/32, Max Limit: 10M/20M -> Apply y OK.',
    },
  ],
  cliV6: `# 4. OMNITIK (10.0.0.4/24) — Radiobase PtMP 5745 MHz con ingreso en ether2 (RouterOS v6)
# Asigna el nombre identificador de la radiobase multipunto
/system identity set name="OMNITIK"

# Crea el puente Capa 2 bridge1 con RSTP y sin filtrado VLAN para unir backhaul y celda PtMP
/interface bridge add name=bridge1 protocol-mode=rstp vlan-filtering=no

# Agrega ether2 (cable UTP que baja desde RECEPTOR1 .3) como puerto esclavo de bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Agrega la interfaz omnidireccional wlan1 (7.5 dBi en 5 GHz) al puente bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Crea el perfil de seguridad WPA2-PSK con cifrado AES-CCM para los clientes CPE de la torre
/interface wireless security-profiles add name=LLAVE1 mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="Teleco2UMSS2026"

# Activa wlan1 en mode=ap-bridge (multipunto Level 4), canal fijo 5745 MHz (UNII-3 no-DFS) y default-forwarding=no (aísla clientes)
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=5ghz-a/n/ac channel-width=20/40mhz-Ce frequency=5745 ssid="OMNITIK_PTMP" security-profile=LLAVE1 default-forwarding=no

# Rechaza en Access List estaciones con señal inferior a -78 dBm para proteger el CCQ global del sector
/interface wireless access-list add interface=wlan1 signal-range=-78..120 authentication=yes forwarding=no

# Asigna la dirección IP fija de administración 10.0.0.4/24 sobre la interfaz maestra bridge1
/ip address add address=10.0.0.4/24 interface=bridge1 comment="Gestion OmniTik PtMP"

# Configura la ruta predeterminada hacia PROVEEDOR (10.0.0.1) a través del enlace PtP
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Gateway hacia PROVEEDOR"

# Limita el caudal máximo del CPE (.5) a 10 Mbps de subida y 20 Mbps de bajada con Simple Queue
/queue simple add name="Limite-CPE2" target=10.0.0.5/32 max-limit=10M/20M`,
  cliV7: `# 4. OMNITIK (10.0.0.4/24) — Radiobase PtMP 5745 MHz con ingreso en ether2 (RouterOS v7)
# Establece el nombre del nodo central multipunto en RouterOS v7
/system identity set name="OMNITIK"

# Crea el puente transparente bridge1 para conmutar tráfico entre ether2 y la radio 5 GHz
/interface bridge add name=bridge1 protocol-mode=rstp vlan-filtering=no

# Conecta el puerto Ethernet ether2 (proveniente de RECEPTOR1) dentro de bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Conecta la interfaz inalámbrica wlan1 dentro del mismo dominio Capa 2 bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Define el perfil WPA2-PSK con cifrado AES-CCM para autenticar estaciones CPE LDF 5
/interface wireless security-profiles add name=LLAVE1 mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="Teleco2UMSS2026"

# Configura wlan1 como punto de acceso multipunto (ap-bridge) en 5745 MHz sin reenvío directo entre clientes
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=5ghz-a/n/ac channel-width=20/40mhz-Ce frequency=5745 ssid="OMNITIK_PTMP" security-profile=LLAVE1 default-forwarding=no

# Filtra clientes con RSSI menor a -78 dBm evitando modulaciones bajas que saturen el tiempo de aire
/interface wireless access-list add interface=wlan1 signal-range=-78..120 authentication=yes forwarding=no

# Asigna IP de gestión 10.0.0.4/24 sobre bridge1
/ip address add address=10.0.0.4/24 interface=bridge1 comment="Gestion OmniTik PtMP"

# Apunta la ruta 0.0.0.0/0 hacia el router PROVEEDOR (10.0.0.1)
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Gateway hacia PROVEEDOR"

# Aplica control de ancho de banda (10M subida / 20M bajada) a la IP del CPE 10.0.0.5
/queue simple add name="Limite-CPE2" target=10.0.0.5/32 max-limit=10M/20M`,
});

// ===========================================================================
// Definición completa de los 4 Subtemas del Módulo 4 (Radioenlaces 5 GHz)
// ===========================================================================
const SUBTOPIC_TABS = [
  { id: 'm4-ptp-sin-vlan', label: '4.1 PtP sin VLAN (4 equipos)' },
  { id: 'm4-ptp-vlan', label: '4.2 PtP + VLAN 10/20 (4 equipos)' },
  { id: 'm4-ptmp-sin-vlan', label: '4.3 PtMP sin VLAN (6 equipos)' },
  { id: 'm4-ptmp-vlan', label: '4.4 PtMP + VLAN 10/20 (6 equipos)' },
];

const LESSON_TOPOLOGIES = {
  // -------------------------------------------------------------------------
  // SUBTEMA 4.1: Enlace PtP LDF 5 sin VLANs (4 equipos)
  // -------------------------------------------------------------------------
  'm4-ptp-sin-vlan': {
    badge: 'Subtema 4.1 · Enlace Punto a Punto (PtP) LDF 5 sin VLANs (4 Equipos)',
    title: 'Cadena PtP en 5180 MHz sobre Red Plana Capa 2 (10.0.0.0/24)',
    subtitle:
      'Haz clic en cualquiera de los 4 equipos para ver su guía paso a paso en WinBox (v3 y v4) y sus scripts RouterOS CLI (v6 y v7) comentados línea por línea.',
    standardNote:
      'En los apuntes originales de laboratorio se utilizó direccionamiento 10.0.0.0/8 (o 200.0.0.0/8) y frecuencia 5500 MHz (canal con espera DFS). En esta guía se estandariza la subred privada 10.0.0.0/24 (RFC 1918) conservando la numeración exacta .1 (PROVEEDOR), .2 (EMISOR), .3 (RECEPTOR) y .6 (ROUTER_LOCAL), junto con frecuencias fijas libres de radar DFS (5180 MHz UNII-1 en PtP y 5745 MHz UNII-3 en PtMP).',
    devices: [
      {
        step: 1,
        id: 'prov-41-novlan',
        name: 'PROVEEDOR (.1)',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        band: 'WAN ether4 · LAN ether1',
        badgeTone: 'sky',
        role: 'Router Borde WAN + Gateway y DHCP 10.0.0.1/24',
        interfaces: 'WAN: ether4 (DHCP Client + NAT) · LAN: ether1 (10.0.0.1/24 + DHCP 10.0.0.10–.100)',
        nextLink: { type: 'utp', label: 'Cable UTP directo (ether1 → ether1 EMISOR)' },
        winbox: [
          {
            title: '1. Identidad del equipo y salida WAN en ether4 (DHCP Client)',
            v3: '1) Menú izquierdo System > Identity: escribir PROVEEDOR y pulsar OK. 2) Menú izquierdo IP > DHCP Client > botón [+]: seleccionar Interface: ether4, marcar Use Peer DNS, Use Peer NTP y Add Default Route: yes -> pulsar Apply y OK. Comprobar que la columna Status muestre "bound" con la IP entregada por Internet/ISP.',
            v4: '1) Menú izquierdo System > Identity: Name: PROVEEDOR -> Apply. 2) Menú izquierdo IP > DHCP Client > botón New: Interface: ether4, Add Default Route: yes, Use Peer DNS: yes -> pulsar Apply y OK y verificar Status: bound.',
          },
          {
            title: '2. Configurar DNS caché y dirección IP LAN 10.0.0.1/24 en ether1',
            v3: '1) Menú izquierdo IP > DNS: en Servers escribir 8.8.8.8, 1.1.1.1, marcar casilla Allow Remote Requests y pulsar Apply y OK. 2) Menú izquierdo IP > Addresses > botón [+]: completar Address: 10.0.0.1/24, Interface: ether1, Comment: LAN Radioenlace PtP -> pulsar Apply y OK (verificar Network: 10.0.0.0).',
            v4: '1) Menú izquierdo IP > DNS: Servers: 8.8.8.8, 1.1.1.1, marcar Allow Remote Requests -> Apply. 2) Menú izquierdo IP > Addresses > botón New: Address: 10.0.0.1/24, Interface: ether1 -> pulsar Apply y OK.',
          },
          {
            title: '3. Levantar DHCP Server (10.0.0.10–10.0.0.100) sobre ether1',
            v3: 'Menú izquierdo IP > DHCP Server > pulsar botón asistente DHCP Setup (no el botón [+]): 1) DHCP Server Interface: ether1 -> Next; 2) DHCP Address Space: 10.0.0.0/24 -> Next; 3) Gateway for DHCP Network: 10.0.0.1 -> Next; 4) Addresses to Give Out: cambiar a 10.0.0.10-10.0.0.100 (reserva .2 a .9 para antenas y router local) -> Next; 5) DNS Servers: 10.0.0.1, 8.8.8.8 -> Next; 6) Lease Time: 1d 00:00:00 -> Next -> OK (verificar que la fila no quede en rojo).',
            v4: 'Menú izquierdo IP > DHCP Server > botón DHCP Setup: elegir Interface: ether1, confirmar red 10.0.0.0/24, Gateway: 10.0.0.1, ajustar rango Addresses to Give Out: 10.0.0.10-10.0.0.100, DNS: 10.0.0.1, 8.8.8.8 y finalizar el asistente verificando estado activo.',
          },
          {
            title: '4. Activar NAT srcnat masquerade hacia ether4 y verificar Internet',
            v3: 'Menú izquierdo IP > Firewall > pestaña NAT > botón [+]: en pestaña General seleccionar Chain: srcnat y Out. Interface: ether4; pasar a pestaña Action y elegir Action: masquerade -> pulsar Apply y OK. Abrir Tools > Ping y hacer ping a 8.8.8.8 confirmando respuestas con TTL y 0% packet loss.',
            v4: 'Menú izquierdo IP > Firewall > NAT > botón New: Chain: srcnat, Out. Interface: ether4, Action: masquerade -> pulsar Apply y OK. Probar salida en Tools > Ping hacia 8.8.8.8.',
          },
        ],
        cliV6: `# 1. PROVEEDOR (10.0.0.1/24) — Router Borde WAN en ether4 y LAN PtP en ether1 (RouterOS v6)
# Establece el nombre identificador del router principal de cabecera
/system identity set name="PROVEEDOR"

# Solicita IP automática, DNS y ruta 0.0.0.0/0 al proveedor de Internet por el puerto WAN ether4
/ip dhcp-client add interface=ether4 add-default-route=yes use-peer-dns=yes disabled=no

# Configura servidores DNS públicos y habilita resolución de consultas para los clientes de la LAN
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Asigna la IP puerta de enlace 10.0.0.1/24 al puerto ether1 conectado hacia el LDF 5 EMISOR
/ip address add address=10.0.0.1/24 interface=ether1 comment="Gateway LAN Radioenlace PtP"

# Define el rango DHCP (.10 a .100) dejando libres .1 a .9 para routers y radios con IP estática
/ip pool add name=pool-ptp ranges=10.0.0.10-10.0.0.100

# Crea y activa (disabled=no) el servidor DHCP sobre ether1 entregando IPs del rango pool-ptp
/ip dhcp-server add name=dhcp-ptp interface=ether1 address-pool=pool-ptp lease-time=1d disabled=no

# Declara los parámetros DHCP enviados a PC1 y PC2: subred 10.0.0.0/24, gateway 10.0.0.1 y DNS
/ip dhcp-server network add address=10.0.0.0/24 gateway=10.0.0.1 dns-server=10.0.0.1,8.8.8.8

# Enmascara (NAT masquerade) el tráfico saliente de 10.0.0.0/24 con la IP WAN de ether4 hacia Internet
/ip firewall nat add chain=srcnat out-interface=ether4 action=masquerade comment="NAT WAN ether4"`,
        cliV7: `# 1. PROVEEDOR (10.0.0.1/24) — Router Borde WAN en ether4 y LAN PtP en ether1 (RouterOS v7)
# Establece la identidad del router de borde en RouterOS v7
/system identity set name="PROVEEDOR"

# Habilita cliente DHCP sobre ether4 instalando ruta predeterminada hacia Internet
/ip dhcp-client add interface=ether4 add-default-route=yes use-peer-dns=yes disabled=no

# Configura caché DNS en el router usando DNS recursivos públicos
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Asigna la dirección IP 10.0.0.1 con prefijo /24 directamente sobre ether1
/ip address add address=10.0.0.1/24 interface=ether1 comment="Gateway LAN Radioenlace PtP"

# Crea el pool de direcciones dinámicas para las PCs al otro extremo del enlace inalámbrico
/ip pool add name=pool-ptp ranges=10.0.0.10-10.0.0.100

# Levanta el servicio DHCP Server sobre ether1 asociado a pool-ptp
/ip dhcp-server add name=dhcp-ptp interface=ether1 address-pool=pool-ptp lease-time=1d disabled=no

# Especifica puerta de enlace 10.0.0.1 y DNS para los clientes de la red 10.0.0.0/24
/ip dhcp-server network add address=10.0.0.0/24 gateway=10.0.0.1 dns-server=10.0.0.1,8.8.8.8

# Traduce direcciones privadas a la IP WAN de ether4 mediante srcnat masquerade
/ip firewall nat add chain=srcnat out-interface=ether4 action=masquerade comment="NAT WAN ether4"`,
      },
      makeLdfEmisor({
        stepNum: 2,
        id: 'emisor-41-novlan',
        name: 'EMISOR (.2)',
        ip: '10.0.0.2',
        carriesVlans: false,
      }),
      makeLdfStation({
        stepNum: 3,
        id: 'receptor-41-novlan',
        name: 'RECEPTOR (.3)',
        ip: '10.0.0.3',
        freq: 5180,
        ssid: 'ENLACE_TRONCAL',
        nextLabel: 'Cable UTP (ether1 → ether1 ROUTER_LOCAL)',
        supportsDualMode: true,
        carriesVlans: false,
      }),
      {
        step: 4,
        id: 'rlocal-41-novlan',
        name: 'ROUTER_LOCAL (.6)',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        band: '10.0.0.6/24 · Bridge L2',
        badgeTone: 'emerald',
        role: 'Switch Puente Capa 2 (o Router L3 si RECEPTOR usa station)',
        interfaces: 'L2: bridge1 (ether1 + ether2 + ether3) 10.0.0.6/24 · Alt. L3: WAN .50.2 / LAN 192.168.88.1/24',
        nextLink: null,
        supportsDualMode: true,
        isLocalRouter: true,
        winbox: [
          {
            title: '1. Identidad del equipo y creación del puente transparente bridge1',
            v3: '1) Menú izquierdo System > Identity: escribir ROUTER_LOCAL -> OK. 2) Menú izquierdo Bridge > pestaña Bridge > botón [+]: Name: bridge1, Protocol Mode: rstp y dejar VLAN Filtering DESMARCADO -> pulsar Apply y OK.',
            v4: '1) Menú izquierdo System > Identity: Name: ROUTER_LOCAL -> Apply. 2) Menú izquierdo Bridge > Bridges > botón New: Name: bridge1, Protocol Mode: rstp, VLAN Filtering: no -> Apply y OK.',
          },
          {
            title: '2. Unir ether1 (entrada desde RECEPTOR), ether2 (PC1) y ether3 (PC2)',
            v3: 'Menú izquierdo Bridge > pestaña Ports > botón [+]: agregar Interface: ether1 en Bridge: bridge1 -> OK. Repetir botón [+] para Interface: ether2 (donde conecta PC1) y para Interface: ether3 (donde conecta PC2) dentro de bridge1. Comprobar que los puertos conectados muestren banderas RS (Running, Slave).',
            v4: 'Menú izquierdo Bridge > Ports > botón New: asociar ether1, ether2 y ether3 a Bridge: bridge1 -> pulsar Apply y OK en cada uno y verificar estado running.',
          },
          {
            title: '3. Asignar IP de gestión 10.0.0.6/24 y ruta por defecto 10.0.0.1',
            v3: '1) Menú izquierdo IP > Addresses > botón [+]: Address: 10.0.0.6/24, Interface: bridge1 -> Apply y OK. 2) Menú izquierdo IP > Routes > botón [+]: Dst. Address: 0.0.0.0/0, Gateway: 10.0.0.1 -> Apply y OK (verificar bandera AS en negro). 3) Menú izquierdo IP > DNS: Servers: 8.8.8.8 -> OK. Nota: NO activar DHCP Server aquí porque PC1 y PC2 reciben IP 10.0.0.x directamente desde PROVEEDOR (.1) a través del radioenlace L2.',
            v4: '1) IP > Addresses > New: Address: 10.0.0.6/24, Interface: bridge1 -> OK. 2) IP > Routes > New: Dst. Address: 0.0.0.0/0, Gateway: 10.0.0.1 -> OK. Comprobar que PC1 y PC2 obtengan IP 10.0.0.x desde el DHCP de PROVEEDOR.',
          },
        ],
        cliV6: `# 4. ROUTER_LOCAL (10.0.0.6/24) — Escenario A: Puente Capa 2 sin VLANs (RouterOS v6)
# Define la identidad del equipo final del lado cliente
/system identity set name="ROUTER_LOCAL"

# Crea el puente transparente bridge1 (sin filtrado VLAN) para extender la red 10.0.0.0/24
/interface bridge add name=bridge1 protocol-mode=rstp vlan-filtering=no

# Une ether1 (cable que baja desde LDF 5 RECEPTOR) al puente bridge1
/interface bridge port add bridge=bridge1 interface=ether1

# Une ether2 (puerto para PC1) al mismo dominio de broadcast bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Une ether3 (puerto para PC2) al mismo dominio de broadcast bridge1
/interface bridge port add bridge=bridge1 interface=ether3

# Asigna la IP de administración 10.0.0.6/24 sobre bridge1 dentro del segmento de PROVEEDOR
/ip address add address=10.0.0.6/24 interface=bridge1 comment="Gestion Switch L2 Local"

# Apunta la puerta de enlace predeterminada hacia PROVEEDOR (10.0.0.1)
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Gateway PROVEEDOR"

# Configura DNS para pruebas de ping por nombre desde la terminal del propio equipo
/ip dns set servers=8.8.8.8,1.1.1.1`,
        cliV7: `# 4. ROUTER_LOCAL (10.0.0.6/24) — Escenario A: Puente Capa 2 sin VLANs (RouterOS v7)
# Establece el nombre identificador del switch/router local en RouterOS v7
/system identity set name="ROUTER_LOCAL"

# Crea el puente Capa 2 bridge1 con protocolo RSTP y vlan-filtering desactivado
/interface bridge add name=bridge1 protocol-mode=rstp vlan-filtering=no

# Incorpora ether1 (uplink hacia RECEPTOR .3) dentro de bridge1
/interface bridge port add bridge=bridge1 interface=ether1

# Incorpora ether2 (acceso hacia PC1) dentro de bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Incorpora ether3 (acceso hacia PC2) dentro de bridge1
/interface bridge port add bridge=bridge1 interface=ether3

# Asigna la dirección IP fija 10.0.0.6/24 a la interfaz maestra bridge1
/ip address add address=10.0.0.6/24 interface=bridge1 comment="Gestion Switch L2 Local"

# Define la ruta por defecto 0.0.0.0/0 hacia el router PROVEEDOR (10.0.0.1)
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Gateway PROVEEDOR"

# Configura servidores DNS recursivos para diagnóstico local
/ip dns set servers=8.8.8.8,1.1.1.1`,
        altL3: {
          note: 'Cuando el LDF 5 RECEPTOR (.3) opera en Escenario B (mode=station enrutado L3 entregando 192.168.50.0/24 por ether1), ROUTER_LOCAL separa ether1 como puerto WAN (192.168.50.2/24) y agrupa únicamente ether2 y ether3 en bridge1 con su propia subred LAN 192.168.88.1/24, DHCP Server y NAT.',
          winbox: [
            {
              title: '1. Separar ether1 como WAN y agrupar solo ether2 + ether3 en bridge1',
              v3: 'Menú izquierdo Bridge > pestaña Bridge > botón [+]: Name: bridge1 -> OK. En pestaña Ports > botón [+] agregar ÚNICAMENTE ether2 y ether3 a bridge1 (dejar ether1 libre fuera del bridge para que funcione como interfaz WAN hacia RECEPTOR).',
              v4: 'Menú izquierdo Bridge > Bridges > New: Name: bridge1 -> OK. En Bridge > Ports > New asociar solo ether2 y ether3 (mantener ether1 fuera del bridge).',
            },
            {
              title: '2. Configurar IP WAN 192.168.50.2/24 en ether1 (o DHCP Client) y ruta 0.0.0.0/0',
              v3: 'Menú izquierdo IP > Addresses > botón [+]: Address: 192.168.50.2/24, Interface: ether1 -> OK (o activar IP > DHCP Client sobre ether1). En IP > Routes > botón [+]: Dst. Address: 0.0.0.0/0, Gateway: 192.168.50.1 -> Apply y OK (verificar bandera AS).',
              v4: 'Menú izquierdo IP > Addresses > New: Address: 192.168.50.2/24, Interface: ether1 -> OK, e IP > Routes > New: Dst. Address: 0.0.0.0/0, Gateway: 192.168.50.1 -> OK.',
            },
            {
              title: '3. Subred LAN 192.168.88.1/24 en bridge1 + DHCP Server + NAT masquerade',
              v3: '1) IP > Addresses > [+]: Address: 192.168.88.1/24, Interface: bridge1 -> OK. 2) IP > DHCP Server > botón DHCP Setup sobre bridge1 (rango 192.168.88.10-192.168.88.100, DNS 8.8.8.8). 3) IP > Firewall > NAT > [+]: Chain: srcnat, Out. Interface: ether1, Action: masquerade -> Apply y OK.',
              v4: '1) IP > Addresses > New: 192.168.88.1/24 en bridge1 -> OK. 2) IP > DHCP Server > DHCP Setup sobre bridge1. 3) IP > Firewall > NAT > New: Chain: srcnat, Out. Interface: ether1, Action: masquerade -> Apply y OK.',
            },
          ],
          cliV6: `# 4. ROUTER_LOCAL — Escenario B: Router L3 cuando RECEPTOR usa mode=station (RouterOS v6)
# Define el nombre del router domiciliario operando en Capa 3
/system identity set name="ROUTER_LOCAL-L3"

# Crea bridge1 únicamente para los puertos LAN locales (ether1 queda fuera como puerto WAN)
/interface bridge add name=bridge1 protocol-mode=rstp

# Agrega ether2 (PC1) al puente LAN bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Agrega ether3 (PC2) al puente LAN bridge1
/interface bridge port add bridge=bridge1 interface=ether3

# Asigna IP WAN 192.168.50.2/24 en ether1 dentro de la subred entregada por el LDF 5 RECEPTOR
/ip address add address=192.168.50.2/24 interface=ether1 comment="WAN hacia RECEPTOR L3"

# Asigna IP puerta de enlace 192.168.88.1/24 al puente LAN local bridge1
/ip address add address=192.168.88.1/24 interface=bridge1 comment="LAN Local PC1 y PC2"

# Envía todo el tráfico saliente al gateway 192.168.50.1 (puerto ether1 del RECEPTOR)
/ip route add dst-address=0.0.0.0/0 gateway=192.168.50.1 comment="Gateway RECEPTOR L3"

# Crea el rango DHCP local (.10 a .100) para PC1 y PC2
/ip pool add name=pool-local ranges=192.168.88.10-192.168.88.100

# Activa el servidor DHCP sobre bridge1
/ip dhcp-server add name=dhcp-local interface=bridge1 address-pool=pool-local lease-time=1d disabled=no

# Publica gateway 192.168.88.1 y DNS públicos a las estaciones conectadas en ether2 y ether3
/ip dhcp-server network add address=192.168.88.0/24 gateway=192.168.88.1 dns-server=8.8.8.8,1.1.1.1

# Enmascara la LAN 192.168.88.0/24 al salir por la interfaz WAN ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="NAT Local"`,
          cliV7: `# 4. ROUTER_LOCAL — Escenario B: Router L3 cuando RECEPTOR usa mode=station (RouterOS v7)
# Identifica el router local operando en Capa 3 en RouterOS v7
/system identity set name="ROUTER_LOCAL-L3"

# Crea el puente LAN bridge1 reservando ether1 como interfaz WAN independiente
/interface bridge add name=bridge1 protocol-mode=rstp

# Incorpora ether2 (PC1) al puente LAN local
/interface bridge port add bridge=bridge1 interface=ether2

# Incorpora ether3 (PC2) al puente LAN local
/interface bridge port add bridge=bridge1 interface=ether3

# Configura la dirección WAN 192.168.50.2/24 en ether1 hacia el LDF 5 RECEPTOR
/ip address add address=192.168.50.2/24 interface=ether1 comment="WAN hacia RECEPTOR L3"

# Configura la dirección LAN 192.168.88.1/24 sobre bridge1
/ip address add address=192.168.88.1/24 interface=bridge1 comment="LAN Local PC1 y PC2"

# Añade ruta predeterminada apuntando a 192.168.50.1
/ip route add dst-address=0.0.0.0/0 gateway=192.168.50.1 comment="Gateway RECEPTOR L3"

# Define el pool de direcciones IP para PC1 y PC2
/ip pool add name=pool-local ranges=192.168.88.10-192.168.88.100

# Habilita el servicio DHCP sobre bridge1
/ip dhcp-server add name=dhcp-local interface=bridge1 address-pool=pool-local lease-time=1d disabled=no

# Declara parámetros de red 192.168.88.0/24 para los clientes locales
/ip dhcp-server network add address=192.168.88.0/24 gateway=192.168.88.1 dns-server=8.8.8.8,1.1.1.1

# Aplica traducción NAT masquerade sobre la salida WAN ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="NAT Local"`,
        },
      },
    ],
  },

  // -------------------------------------------------------------------------
  // SUBTEMA 4.2: Enlace PtP LDF 5 con VLAN 10 y VLAN 20 (4 equipos)
  // -------------------------------------------------------------------------
  'm4-ptp-vlan': {
    badge: 'Subtema 4.2 · Enlace Punto a Punto (PtP) LDF 5 con VLAN 10 y VLAN 20 (4 Equipos)',
    title: 'Troncal 802.1Q (VLAN 10 y VLAN 20) Transportado sobre Enlace PtP de 5180 MHz',
    subtitle:
      'La misma cadena física de 4 equipos del Subtema 4.1, ahora transportando etiquetas IEEE 802.1Q desde PROVEEDOR hasta ROUTER_LOCAL gracias a station-bridge.',
    devices: [
      {
        step: 1,
        id: 'prov-42-vlan',
        name: 'PROVEEDOR (.1)',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        band: 'WAN ether4 · Trunk ether1',
        badgeTone: 'sky',
        role: 'Router-on-a-Stick WAN + Troncal VLAN 10 y VLAN 20',
        interfaces: 'WAN: ether4 (NAT) · ether1: 10.0.0.1/24 + VLAN10 (10.10.0.1/24) + VLAN20 (10.20.0.1/24)',
        nextLink: { type: 'utp', label: 'Troncal 802.1Q (ether1 → ether1 EMISOR)' },
        winbox: [
          {
            title: '1. WAN en ether4 (DHCP Client + DNS + NAT masquerade)',
            v3: '1) System > Identity: PROVEEDOR -> OK. 2) IP > DHCP Client > botón [+]: Interface: ether4, Add Default Route: yes -> Apply y OK (verificar Status: bound). 3) IP > DNS: Servers: 8.8.8.8, 1.1.1.1, marcar Allow Remote Requests -> OK. 4) IP > Firewall > pestaña NAT > botón [+]: Chain: srcnat, Out. Interface: ether4, Action: masquerade -> Apply y OK.',
            v4: '1) System > Identity: PROVEEDOR -> Apply. 2) IP > DHCP Client > New: Interface: ether4 -> OK (Status: bound). 3) IP > DNS: 8.8.8.8, Allow Remote Requests -> Apply. 4) IP > Firewall > NAT > New: Chain: srcnat, Out. Interface: ether4, Action: masquerade -> OK.',
          },
          {
            title: '2. Crear subinterfaces VLAN10 y VLAN20 sobre ether1 + lista VLANS',
            v3: '1) Menú izquierdo Interfaces > pestaña VLAN > botón [+]: Name: VLAN10, VLAN ID: 10, Interface: ether1 -> Apply y OK. Pulsar [+] de nuevo: Name: VLAN20, VLAN ID: 20, Interface: ether1 -> Apply y OK (ambas mostrarán bandera R). 2) Pestaña Interface List > botón Lists > [+]: Name: VLANS -> OK; cerrar subventana y en Interface List > [+]: List: VLANS, Interface: VLAN10 -> OK, y repetir para Interface: VLAN20 -> OK.',
            v4: '1) Menú izquierdo Interfaces > VLAN > botón New: crear Name: VLAN10 (VLAN ID: 10, Interface: ether1) y Name: VLAN20 (VLAN ID: 20, Interface: ether1) -> OK. 2) Interfaces > Interface List: crear lista VLANS y añadir como miembros a VLAN10 y VLAN20.',
          },
          {
            title: '3. Asignar IPs (Gestión + VLANs) y ejecutar DHCP Setup en cada VLAN',
            v3: '1) Menú izquierdo IP > Addresses > botón [+]: crear 3 direcciones: 10.0.0.1/24 en Interface: ether1 (gestión nativa L2 de las antenas), 10.10.0.1/24 en Interface: VLAN10 y 10.20.0.1/24 en Interface: VLAN20 -> Apply y OK. 2) En IP > DHCP Server pulsar botón DHCP Setup eligiendo Interface: VLAN10 (rango 10.10.0.10-10.10.0.100) y repetir DHCP Setup eligiendo Interface: VLAN20 (rango 10.20.0.10-10.20.0.100).',
            v4: '1) IP > Addresses > New: agregar 10.0.0.1/24 en ether1, 10.10.0.1/24 en VLAN10 y 10.20.0.1/24 en VLAN20. 2) IP > DHCP Server > botón DHCP Setup: completar asistente sobre VLAN10 y luego sobre VLAN20.',
          },
          {
            title: '4. Aislar tráfico entre VLAN 10 y VLAN 20 en Firewall Filter',
            v3: 'Menú izquierdo IP > Firewall > pestaña Filter Rules > botón [+]: en pestaña General elegir Chain: forward, In. Interface List: VLANS y Out. Interface List: VLANS; en pestaña Action seleccionar Action: drop -> pulsar Apply y OK. Así ambas VLANs navegan a Internet por ether4 pero no pueden verse entre sí.',
            v4: 'Menú izquierdo IP > Firewall > Filter > botón New: Chain: forward, In. Interface List: VLANS, Out. Interface List: VLANS, Action: drop -> pulsar Apply y OK.',
          },
        ],
        cliV6: `# 1. PROVEEDOR — RouterOS v6 (WAN ether4 + Troncal 802.1Q VLAN 10 y 20 en ether1)
# Define el nombre identificador del router troncal de cabecera
/system identity set name="PROVEEDOR"

# Activa cliente DHCP en ether4 para recibir salida a Internet del ISP
/ip dhcp-client add interface=ether4 add-default-route=yes use-peer-dns=yes disabled=no

# Habilita servidores DNS recursivos y caché local para las subredes VLAN
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Crea la subinterfaz etiquetada IEEE 802.1Q con VID 10 sobre el puerto troncal ether1
/interface vlan add name=VLAN10 vlan-id=10 interface=ether1

# Crea la subinterfaz etiquetada IEEE 802.1Q con VID 20 sobre el mismo puerto troncal ether1
/interface vlan add name=VLAN20 vlan-id=20 interface=ether1

# Crea la lista de interfaces VLANS para simplificar la regla de aislamiento en el firewall
/interface list add name=VLANS

# Incluye la subinterfaz VLAN10 dentro de la lista VLANS
/interface list member add list=VLANS interface=VLAN10

# Incluye la subinterfaz VLAN20 dentro de la lista VLANS
/interface list member add list=VLANS interface=VLAN20

# Asigna IP nativa (Untagged / VLAN 1) en ether1 para administrar los radios EMISOR, RECEPTOR y ROUTER_LOCAL
/ip address add address=10.0.0.1/24 interface=ether1 comment="Gestion Nativa Radios"

# Asigna la puerta de enlace 10.10.0.1/24 para los clientes de la VLAN 10
/ip address add address=10.10.0.1/24 interface=VLAN10 comment="Gateway VLAN 10"

# Asigna la puerta de enlace 10.20.0.1/24 para los clientes de la VLAN 20
/ip address add address=10.20.0.1/24 interface=VLAN20 comment="Gateway VLAN 20"

# Define el pool de direcciones dinámicas para estaciones de la VLAN 10
/ip pool add name=pool-v10 ranges=10.10.0.10-10.10.0.100

# Define el pool de direcciones dinámicas para estaciones de la VLAN 20
/ip pool add name=pool-v20 ranges=10.20.0.10-10.20.0.100

# Activa el servidor DHCP exclusivo para la subinterfaz VLAN10
/ip dhcp-server add name=dhcp-v10 interface=VLAN10 address-pool=pool-v10 lease-time=1d disabled=no

# Activa el servidor DHCP exclusivo para la subinterfaz VLAN20
/ip dhcp-server add name=dhcp-v20 interface=VLAN20 address-pool=pool-v20 lease-time=1d disabled=no

# Configura gateway 10.10.0.1 y DNS entregados por DHCP a la VLAN 10
/ip dhcp-server network add address=10.10.0.0/24 gateway=10.10.0.1 dns-server=8.8.8.8,1.1.1.1

# Configura gateway 10.20.0.1 y DNS entregados por DHCP a la VLAN 20
/ip dhcp-server network add address=10.20.0.0/24 gateway=10.20.0.1 dns-server=8.8.8.8,1.1.1.1

# Aplica NAT masquerade sobre ether4 para que todas las VLANs salgan a Internet
/ip firewall nat add chain=srcnat out-interface=ether4 action=masquerade comment="NAT WAN"

# Descarta en chain=forward cualquier paquete que intente cruzar de una VLAN a otra dentro de la lista VLANS
/ip firewall filter add chain=forward in-interface-list=VLANS out-interface-list=VLANS action=drop comment="Aislar VLAN 10 y 20"`,
        cliV7: `# 1. PROVEEDOR — RouterOS v7 (WAN ether4 + Troncal 802.1Q VLAN 10 y 20 en ether1)
# Establece el nombre identificador del router cabecera en RouterOS v7
/system identity set name="PROVEEDOR"

# Obtiene IP WAN y ruta por defecto automáticamente en ether4
/ip dhcp-client add interface=ether4 add-default-route=yes use-peer-dns=yes disabled=no

# Configura servidores DNS y habilita respuestas DNS hacia clientes internos
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Crea subinterfaz 802.1Q para VLAN 10 sobre el puerto físico ether1
/interface vlan add name=VLAN10 vlan-id=10 interface=ether1

# Crea subinterfaz 802.1Q para VLAN 20 sobre el puerto físico ether1
/interface vlan add name=VLAN20 vlan-id=20 interface=ether1

# Crea lista lógica de interfaces VLANS para políticas de firewall
/interface list add name=VLANS

# Registra VLAN10 como miembro de la lista VLANS
/interface list member add list=VLANS interface=VLAN10

# Registra VLAN20 como miembro de la lista VLANS
/interface list member add list=VLANS interface=VLAN20

# Configura IP de administración nativa sobre ether1 (sin etiqueta VLAN)
/ip address add address=10.0.0.1/24 interface=ether1 comment="Gestion Nativa Radios"

# Configura IP gateway de la subred VLAN 10
/ip address add address=10.10.0.1/24 interface=VLAN10 comment="Gateway VLAN 10"

# Configura IP gateway de la subred VLAN 20
/ip address add address=10.20.0.1/24 interface=VLAN20 comment="Gateway VLAN 20"

# Crea rango DHCP para hosts conectados en VLAN 10
/ip pool add name=pool-v10 ranges=10.10.0.10-10.10.0.100

# Crea rango DHCP para hosts conectados en VLAN 20
/ip pool add name=pool-v20 ranges=10.20.0.10-10.20.0.100

# Inicia servidor DHCP sobre VLAN10
/ip dhcp-server add name=dhcp-v10 interface=VLAN10 address-pool=pool-v10 lease-time=1d disabled=no

# Inicia servidor DHCP sobre VLAN20
/ip dhcp-server add name=dhcp-v20 interface=VLAN20 address-pool=pool-v20 lease-time=1d disabled=no

# Declara red, gateway y DNS para concesiones de VLAN 10
/ip dhcp-server network add address=10.10.0.0/24 gateway=10.10.0.1 dns-server=8.8.8.8,1.1.1.1

# Declara red, gateway y DNS para concesiones de VLAN 20
/ip dhcp-server network add address=10.20.0.0/24 gateway=10.20.0.1 dns-server=8.8.8.8,1.1.1.1

# Habilita traducción NAT de salida hacia Internet por ether4
/ip firewall nat add chain=srcnat out-interface=ether4 action=masquerade comment="NAT WAN"

# Bloquea el enrutamiento directo entre subinterfaces miembros de la lista VLANS
/ip firewall filter add chain=forward in-interface-list=VLANS out-interface-list=VLANS action=drop comment="Aislar VLAN 10 y 20"`,
      },
      makeLdfEmisor({
        stepNum: 2,
        id: 'emisor-42-vlan',
        name: 'EMISOR (.2)',
        ip: '10.0.0.2',
        carriesVlans: true,
      }),
      makeLdfStation({
        stepNum: 3,
        id: 'receptor-42-vlan',
        name: 'RECEPTOR (.3)',
        ip: '10.0.0.3',
        freq: 5180,
        ssid: 'ENLACE_TRONCAL',
        nextLabel: 'Troncal 802.1Q (ether1 → ether1 ROUTER_LOCAL)',
        supportsDualMode: true,
        carriesVlans: true,
      }),
      {
        step: 4,
        id: 'rlocal-42-vlan',
        name: 'ROUTER_LOCAL (.6)',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        band: '10.0.0.6/24 · Bridge VLAN',
        badgeTone: 'emerald',
        role: 'Switch Capa 2 con Bridge VLAN Filtering (CPU QCA9533)',
        interfaces: 'ether1 Trunk (Tagged 10,20 · PVID 1) · ether2 Access VLAN 10 · ether3 Access VLAN 20',
        nextLink: null,
        winbox: [
          {
            title: '1. Crear bridge1 con VLAN Filtering inicialmente DESACTIVADO',
            v3: '1) System > Identity: ROUTER_LOCAL -> OK. 2) Menú izquierdo Bridge > pestaña Bridge > botón [+]: Name: bridge1, Protocol Mode: rstp y dejar casilla VLAN Filtering DESMARCADA por ahora (activarla antes de declarar las VLANs puede cortar tu sesión WinBox) -> pulsar Apply y OK.',
            v4: '1) System > Identity: ROUTER_LOCAL -> Apply. 2) Bridge > Bridges > botón New: Name: bridge1, Protocol Mode: rstp, VLAN Filtering: no (temporalmente) -> pulsar Apply y OK.',
          },
          {
            title: '2. Configurar PVID en Bridge > Ports (ether1 Trunk, ether2–3 Access)',
            v3: 'Menú izquierdo Bridge > pestaña Ports > botón [+]: 1) Interface: ether1, Bridge: bridge1, pestaña VLAN -> PVID: 1 (troncal que recibe gestión nativa + tags 10 y 20) -> OK. 2) Botón [+]: Interface: ether2, Bridge: bridge1, pestaña VLAN -> PVID: 10, Frame Types: admit only untagged and priority tagged -> OK. 3) Botón [+]: Interface: ether3, Bridge: bridge1, pestaña VLAN -> PVID: 20, Frame Types: admit only untagged and priority tagged -> OK.',
            v4: 'Menú izquierdo Bridge > Ports > botón New: agregar ether1 (Bridge: bridge1, PVID: 1), agregar ether2 (Bridge: bridge1, PVID: 10, Frame Types: admit-only-untagged-and-priority-tagged) y agregar ether3 (Bridge: bridge1, PVID: 20, Frame Types: admit-only-untagged-and-priority-tagged) -> OK.',
          },
          {
            title: '3. Declarar tabla Bridge > VLANs (Tagged ether1 / Untagged ether2–3)',
            v3: 'Menú izquierdo Bridge > pestaña VLANs > botón [+]: Bridge: bridge1, VLAN IDs: 10, Tagged: ether1, Untagged: ether2 -> Apply y OK. Pulsar [+] nuevamente: Bridge: bridge1, VLAN IDs: 20, Tagged: ether1, Untagged: ether3 -> Apply y OK.',
            v4: 'Menú izquierdo Bridge > VLANs > botón New: Bridge: bridge1, VLAN IDs: 10, Tagged: ether1, Untagged: ether2 -> OK; repetir New para VLAN IDs: 20, Tagged: ether1, Untagged: ether3 -> OK.',
          },
          {
            title: '4. Asignar IP de gestión 10.0.0.6/24 y encender VLAN Filtering',
            v3: '1) IP > Addresses > [+]: Address: 10.0.0.6/24, Interface: bridge1 -> OK, e IP > Routes > [+]: Dst. Address: 0.0.0.0/0, Gateway: 10.0.0.1 -> OK. 2) Volver a Bridge > pestaña Bridge > doble clic en bridge1 > pestaña VLAN -> marcar casilla VLAN Filtering -> pulsar Apply y OK. Conectar PC-VLAN10 en ether2 (recibirá 10.10.0.x) y PC-VLAN20 en ether3 (recibirá 10.20.0.x).',
            v4: '1) IP > Addresses > New: 10.0.0.6/24 en bridge1 -> OK, e IP > Routes > New: 0.0.0.0/0 -> 10.0.0.1 -> OK. 2) Bridge > Bridges > bridge1: activar VLAN Filtering: yes -> Apply y OK. Verificar concesión DHCP en PC-VLAN10 y PC-VLAN20.',
          },
        ],
        cliV6: `# 4. ROUTER_LOCAL (10.0.0.6/24) — Switch Bridge VLAN Filtering (RouterOS v6)
# Asigna identidad al hAP lite TC que actúa como switch distribuidor de VLANs
/system identity set name="ROUTER_LOCAL"

# Crea bridge1 con vlan-filtering=no inicialmente para cargar puertos y reglas sin perder acceso
/interface bridge add name=bridge1 protocol-mode=rstp vlan-filtering=no

# Agrega ether1 como puerto troncal hacia RECEPTOR manteniendo PVID=1 para la red nativa 10.0.0.0/24
/interface bridge port add bridge=bridge1 interface=ether1 pvid=1

# Agrega ether2 como puerto de acceso exclusivo de VLAN 10 etiquetando al ingresar tramas con PVID=10
/interface bridge port add bridge=bridge1 interface=ether2 pvid=10 frame-types=admit-only-untagged-and-priority-tagged

# Agrega ether3 como puerto de acceso exclusivo de VLAN 20 etiquetando al ingresar tramas con PVID=20
/interface bridge port add bridge=bridge1 interface=ether3 pvid=20 frame-types=admit-only-untagged-and-priority-tagged

# Declara que la VLAN 10 viaja etiquetada (tagged) por ether1 y sale sin etiqueta (untagged) hacia PC-VLAN10 en ether2
/interface bridge vlan add bridge=bridge1 tagged=ether1 untagged=ether2 vlan-ids=10

# Declara que la VLAN 20 viaja etiquetada (tagged) por ether1 y sale sin etiqueta (untagged) hacia PC-VLAN20 en ether3
/interface bridge vlan add bridge=bridge1 tagged=ether1 untagged=ether3 vlan-ids=20

# Configura IP de administración 10.0.0.6/24 sobre bridge1 (VLAN 1 nativa)
/ip address add address=10.0.0.6/24 interface=bridge1 comment="Gestion Switch VLAN Local"

# Configura ruta por defecto hacia PROVEEDOR (10.0.0.1) para gestión remota
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Gateway PROVEEDOR"

# Activa finalmente el filtrado 802.1Q por software en el puente bridge1
/interface bridge set bridge1 vlan-filtering=yes`,
        cliV7: `# 4. ROUTER_LOCAL (10.0.0.6/24) — Switch Bridge VLAN Filtering (RouterOS v7)
# Define el nombre del equipo distribuidor de VLANs en RouterOS v7
/system identity set name="ROUTER_LOCAL"

# Crea el puente lógico con filtrado VLAN deshabilitado durante la configuración inicial
/interface bridge add name=bridge1 protocol-mode=rstp vlan-filtering=no

# Configura ether1 como enlace troncal (PVID 1 para gestión + etiquetas 10 y 20)
/interface bridge port add bridge=bridge1 interface=ether1 pvid=1

# Configura ether2 como puerto de acceso PVID 10 aceptando únicamente tramas sin etiqueta de PC-VLAN10
/interface bridge port add bridge=bridge1 interface=ether2 pvid=10 frame-types=admit-only-untagged-and-priority-tagged

# Configura ether3 como puerto de acceso PVID 20 aceptando únicamente tramas sin etiqueta de PC-VLAN20
/interface bridge port add bridge=bridge1 interface=ether3 pvid=20 frame-types=admit-only-untagged-and-priority-tagged

# En RouterOS v7 los puertos untagged se agregan dinámicamente según su PVID; basta declarar ether1 como tagged para VIDs 10 y 20
/interface bridge vlan add bridge=bridge1 tagged=ether1 vlan-ids=10,20

# Asigna dirección IP de gestión sobre bridge1 en la red nativa 10.0.0.0/24
/ip address add address=10.0.0.6/24 interface=bridge1 comment="Gestion Switch VLAN Local"

# Añade puerta de enlace predeterminada hacia PROVEEDOR (10.0.0.1)
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Gateway PROVEEDOR"

# Habilita Bridge VLAN Filtering aplicando la segmentación entre ether2 y ether3
/interface bridge set bridge1 vlan-filtering=yes`,
      },
    ],
  },

  // -------------------------------------------------------------------------
  // SUBTEMA 4.3: Enlace PtMP OmniTik + LDF 5 sin VLANs (6 equipos)
  // -------------------------------------------------------------------------
  'm4-ptmp-sin-vlan': {
    badge: 'Subtema 4.3 · Enlace Punto a Multipunto (PtMP) OmniTik + LDF 5 sin VLANs (6 Equipos)',
    title: 'Backhaul PtP (5180 MHz) + Celda PtMP OmniTik (5745 MHz) en Red Plana 10.0.0.0/24',
    subtitle:
      'Cadena completa de 6 equipos MikroTik (.1 a .6) sin VLANs: backhaul troncal en 5180 MHz, distribución omnidireccional en 5745 MHz y acceso local Ethernet + Wi-Fi 2,4 GHz.',
    standardNote:
      'Nota del laboratorio físico: RECEPTOR1 (.3) ingresa físicamente al puerto ether2 del OMNITIK (.4), evitando conflictos con ether1 (PoE-In) tal como especifica la guía de laboratorio. Frecuencias desacopladas: 5180 MHz en el salto PtP y 5745 MHz en la celda PtMP para eliminar auto-interferencia en torre.',
    devices: [
      {
        step: 1,
        id: 'prov-43-novlan',
        name: 'PROVEEDOR (.1)',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        band: 'WAN ether1 · LAN ether2',
        badgeTone: 'sky',
        role: 'Router Borde WAN + Gateway y DHCP 10.0.0.1/24',
        interfaces: 'WAN: ether1 (DHCP Client + NAT) · LAN: ether2 (10.0.0.1/24 + DHCP 10.0.0.10–.100)',
        nextLink: { type: 'utp', label: 'Cable UTP (ether2 → ether1 EMISOR1)' },
        winbox: [
          {
            title: '1. Identidad del router y conexión WAN en ether1 (DHCP Client)',
            v3: '1) Menú izquierdo System > Identity: escribir PROVEEDOR -> OK. 2) Menú izquierdo IP > DHCP Client > botón [+]: seleccionar Interface: ether1, marcar Use Peer DNS y Add Default Route: yes -> pulsar Apply y OK. Verificar que Status indique "bound".',
            v4: '1) System > Identity: Name: PROVEEDOR -> Apply. 2) IP > DHCP Client > botón New: Interface: ether1, Add Default Route: yes, Use Peer DNS: yes -> pulsar Apply y OK (comprobar Status: bound).',
          },
          {
            title: '2. Configurar DNS y asignar IP 10.0.0.1/24 en ether2 (hacia EMISOR1)',
            v3: '1) Menú izquierdo IP > DNS: Servers: 8.8.8.8, 1.1.1.1, marcar casilla Allow Remote Requests -> Apply y OK. 2) Menú izquierdo IP > Addresses > botón [+]: Address: 10.0.0.1/24, Interface: ether2, Comment: LAN Troncal PtMP -> pulsar Apply y OK.',
            v4: '1) IP > DNS: Servers: 8.8.8.8, 1.1.1.1, Allow Remote Requests: yes -> Apply. 2) IP > Addresses > botón New: Address: 10.0.0.1/24, Interface: ether2 -> Apply y OK.',
          },
          {
            title: '3. Configurar DHCP Server en ether2 (10.0.0.10–10.0.0.100) y NAT en ether1',
            v3: '1) Menú izquierdo IP > DHCP Server > botón DHCP Setup: elegir Interface: ether2 -> red 10.0.0.0/24 -> Gateway: 10.0.0.1 -> Addresses to Give Out: 10.0.0.10-10.0.0.100 (reserva .1 a .9 para los 6 equipos MikroTik) -> DNS: 10.0.0.1, 8.8.8.8 -> finalizar con Next. 2) IP > Firewall > pestaña NAT > botón [+]: Chain: srcnat, Out. Interface: ether1, Action: masquerade -> Apply y OK.',
            v4: '1) IP > DHCP Server > DHCP Setup: Interface: ether2 con rango 10.0.0.10-10.0.0.100 y Gateway 10.0.0.1. 2) IP > Firewall > NAT > New: Chain: srcnat, Out. Interface: ether1, Action: masquerade -> Apply y OK.',
          },
        ],
        cliV6: `# 1. PROVEEDOR (10.0.0.1/24) — Router WAN en ether1 y LAN hacia Backhaul en ether2 (RouterOS v6)
# Define el nombre identificador del router cabecera de la red PtMP
/system identity set name="PROVEEDOR"

# Activa DHCP Client en ether1 para obtener IP WAN y salida predeterminada hacia Internet
/ip dhcp-client add interface=ether1 add-default-route=yes use-peer-dns=yes disabled=no

# Configura DNS públicos y habilita el servicio de caché DNS para los clientes remotos
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Asigna la IP puerta de enlace 10.0.0.1/24 al puerto ether2 que alimenta a EMISOR1 (.2)
/ip address add address=10.0.0.1/24 interface=ether2 comment="LAN Troncal PtP + PtMP"

# Crea el pool de IPs dinámicas (.10 a .100) reservando .1–.9 para los 6 nodos MikroTik
/ip pool add name=pool-ptmp ranges=10.0.0.10-10.0.0.100

# Habilita el servidor DHCP sobre ether2 para entregar IP a PC-Local y Movil-Local en puente L2
/ip dhcp-server add name=dhcp-ptmp interface=ether2 address-pool=pool-ptmp lease-time=1d disabled=no

# Declara subred, gateway 10.0.0.1 y servidores DNS que recibirán los clientes DHCP
/ip dhcp-server network add address=10.0.0.0/24 gateway=10.0.0.1 dns-server=10.0.0.1,8.8.8.8

# Enmascara (NAT masquerade) toda la red 10.0.0.0/24 al salir hacia Internet por ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="NAT WAN ether1"`,
        cliV7: `# 1. PROVEEDOR (10.0.0.1/24) — Router WAN en ether1 y LAN hacia Backhaul en ether2 (RouterOS v7)
# Establece la identidad del router proveedor en RouterOS v7
/system identity set name="PROVEEDOR"

# Obtiene direccionamiento WAN y ruta 0.0.0.0/0 automáticamente en ether1
/ip dhcp-client add interface=ether1 add-default-route=yes use-peer-dns=yes disabled=no

# Activa resolución DNS remota en el router cabecera
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Configura IP 10.0.0.1/24 sobre ether2 hacia el radioenlace troncal
/ip address add address=10.0.0.1/24 interface=ether2 comment="LAN Troncal PtP + PtMP"

# Define el rango de concesiones DHCP (.10 a .100)
/ip pool add name=pool-ptmp ranges=10.0.0.10-10.0.0.100

# Inicia el servidor DHCP sobre la interfaz ether2
/ip dhcp-server add name=dhcp-ptmp interface=ether2 address-pool=pool-ptmp lease-time=1d disabled=no

# Especifica puerta de enlace 10.0.0.1 y DNS para la red 10.0.0.0/24
/ip dhcp-server network add address=10.0.0.0/24 gateway=10.0.0.1 dns-server=10.0.0.1,8.8.8.8

# Aplica NAT srcnat masquerade sobre la interfaz WAN ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="NAT WAN ether1"`,
      },
      makeLdfEmisor({
        stepNum: 2,
        id: 'em1-43-novlan',
        name: 'EMISOR1 (.2)',
        ip: '10.0.0.2',
        carriesVlans: false,
      }),
      makeLdfStation({
        stepNum: 3,
        id: 'rec1-43-novlan',
        name: 'RECEPTOR1 (.3)',
        ip: '10.0.0.3',
        freq: 5180,
        ssid: 'ENLACE_TRONCAL',
        nextLabel: 'Cable UTP (ether1 → ether2 OMNITIK)',
        supportsDualMode: false,
        carriesVlans: false,
      }),
      makeOmnitik({
        stepNum: 4,
        id: 'omni-43-novlan',
        carriesVlans: false,
      }),
      makeLdfStation({
        stepNum: 5,
        id: 'cpe1-43-novlan',
        name: 'RECEPTOR2-CPE (.5)',
        ip: '10.0.0.5',
        freq: 5745,
        ssid: 'OMNITIK_PTMP',
        nextLabel: 'Cable UTP (ether1 → ether1 ROUTER_LOCAL)',
        supportsDualMode: true,
        carriesVlans: false,
      }),
      {
        step: 6,
        id: 'rlocal-43-novlan',
        name: 'ROUTER_LOCAL (.6)',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        band: '10.0.0.6/24 · Wi-Fi 2,4 GHz',
        badgeTone: 'emerald',
        role: 'Switch/AP Local Wi-Fi 2,4 GHz (o Router L3 si CPE usa station)',
        interfaces: 'L2: bridge1 (ether1 + ether2 + wlan1 WIFI-LOCAL) 10.0.0.6/24 · Alt. L3: WAN .50.2 / LAN .88.1',
        nextLink: null,
        supportsDualMode: true,
        isLocalRouter: true,
        winbox: [
          {
            title: '1. Crear Security Profile y AP Wi-Fi 2,4 GHz (SSID: WIFI-LOCAL)',
            v3: '1) Menú izquierdo System > Identity: escribir ROUTER_LOCAL -> OK. 2) Menú izquierdo Wireless > pestaña Security Profiles > botón [+]: Name: perfil-local, Mode: dynamic keys, marcar WPA2 PSK, Unicast/Group Ciphers: aes ccm, WPA2 Pre-Shared Key: WifiLocal2026 -> Apply y OK. 3) Pestaña WiFi Interfaces > doble clic en wlan1 > pestaña Wireless: Mode: ap bridge, Band: 2GHz-B/G/N, Channel Width: 20MHz, Frequency: 2412, SSID: WIFI-LOCAL, Security Profile: perfil-local -> habilitar wlan1 y pulsar Apply y OK.',
            v4: '1) System > Identity: Name: ROUTER_LOCAL -> Apply. 2) Wireless > Security Profiles > New: Name: perfil-local, WPA2 PSK, aes-ccm, clave WifiLocal2026 -> OK. 3) Wireless > WiFi Interfaces > wlan1: Mode: ap-bridge, Band: 2ghz-b/g/n, Frequency: 2412, SSID: WIFI-LOCAL, Security Profile: perfil-local, Enabled: yes -> Apply y OK.',
          },
          {
            title: '2. Crear bridge1 y unir ether1 (bajada del CPE), ether2 (PC) y wlan1 (Móvil)',
            v3: '1) Menú izquierdo Bridge > pestaña Bridge > botón [+]: Name: bridge1, Protocol Mode: rstp, dejar VLAN Filtering desmarcado -> Apply y OK. 2) Pestaña Ports > botón [+]: agregar Interface: ether1, luego Interface: ether2 (y opcionalmente ether3/ether4) y finalmente Interface: wlan1 dentro de Bridge: bridge1. Verificar banderas RS en los puertos activos.',
            v4: '1) Bridge > Bridges > New: Name: bridge1, Protocol Mode: rstp, VLAN Filtering: no -> OK. 2) Bridge > Ports > New: asociar ether1, ether2 y wlan1 a bridge1 -> OK.',
          },
          {
            title: '3. Asignar IP 10.0.0.6/24 sobre bridge1 y verificar clientes en 10.0.0.0/24',
            v3: '1) Menú izquierdo IP > Addresses > botón [+]: Address: 10.0.0.6/24, Interface: bridge1 -> Apply y OK. 2) IP > Routes > botón [+]: Dst. Address: 0.0.0.0/0, Gateway: 10.0.0.1 -> Apply y OK (verificar bandera AS). Conectar PC-Local por cable en ether2 y un smartphone al Wi-Fi WIFI-LOCAL: ambos recibirán IP 10.0.0.x directa desde PROVEEDOR (.1) sin doble NAT.',
            v4: '1) IP > Addresses > New: Address: 10.0.0.6/24, Interface: bridge1 -> OK. 2) IP > Routes > New: Dst. Address: 0.0.0.0/0, Gateway: 10.0.0.1 -> OK. Verificar que PC-Local y Movil-Local reciban concesión DHCP 10.0.0.x y naveguen a Internet.',
          },
        ],
        cliV6: `# 6. ROUTER_LOCAL (10.0.0.6/24) — Escenario A: Switch/AP Puente L2 en 2.4 GHz (RouterOS v6)
# Define el nombre identificador del equipo domiciliario final
/system identity set name="ROUTER_LOCAL"

# Crea el perfil WPA2-PSK AES-CCM para proteger la red Wi-Fi local de 2,4 GHz
/interface wireless security-profiles add name=perfil-local mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="WifiLocal2026"

# Configura wlan1 como punto de acceso local (mode=ap-bridge) en canal 1 (2412 MHz) con SSID WIFI-LOCAL
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2412 ssid="WIFI-LOCAL" security-profile=perfil-local

# Crea el puente transparente bridge1 extendiendo el dominio Capa 2 de 10.0.0.0/24
/interface bridge add name=bridge1 protocol-mode=rstp vlan-filtering=no

# Une ether1 (cable UTP que viene desde RECEPTOR2-CPE .5) a bridge1
/interface bridge port add bridge=bridge1 interface=ether1

# Une ether2 (puerto Ethernet para PC-Local) a bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Une wlan1 (clientes móviles Wi-Fi 2,4 GHz) al mismo puente bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Asigna la IP fija de gestión 10.0.0.6/24 sobre bridge1
/ip address add address=10.0.0.6/24 interface=bridge1 comment="Gestion Switch/AP Local"

# Configura la ruta por defecto hacia el router PROVEEDOR (10.0.0.1)
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Gateway PROVEEDOR"

# Configura servidores DNS para pruebas locales desde la consola del router
/ip dns set servers=8.8.8.8,1.1.1.1`,
        cliV7: `# 6. ROUTER_LOCAL (10.0.0.6/24) — Escenario A: Switch/AP Puente L2 en 2.4 GHz (RouterOS v7)
# Establece el nombre identificador del router/AP local en RouterOS v7
/system identity set name="ROUTER_LOCAL"

# Define la seguridad WPA2-PSK con cifrado AES-CCM para smartphones y laptops
/interface wireless security-profiles add name=perfil-local mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="WifiLocal2026"

# Activa el radio 2,4 GHz del hAP lite TC en mode=ap-bridge con SSID WIFI-LOCAL
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2412 ssid="WIFI-LOCAL" security-profile=perfil-local

# Crea el puente Capa 2 bridge1 sin filtrado VLAN
/interface bridge add name=bridge1 protocol-mode=rstp vlan-filtering=no

# Agrega ether1 (entrada desde RECEPTOR2-CPE) a bridge1
/interface bridge port add bridge=bridge1 interface=ether1

# Agrega ether2 (conexión hacia PC-Local) a bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Agrega wlan1 (cobertura Wi-Fi local) a bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Asigna dirección IP de gestión 10.0.0.6/24 sobre bridge1
/ip address add address=10.0.0.6/24 interface=bridge1 comment="Gestion Switch/AP Local"

# Apunta la ruta predeterminada hacia PROVEEDOR (10.0.0.1)
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Gateway PROVEEDOR"

# Configura servidores DNS recursivos
/ip dns set servers=8.8.8.8,1.1.1.1`,
        altL3: {
          note: 'Cuando RECEPTOR2-CPE (.5) trabaja en Escenario B (mode=station L3 entregando 192.168.50.0/24), ROUTER_LOCAL usa ether1 como WAN (192.168.50.2/24) y crea una red domiciliaria propia 192.168.88.1/24 en bridge1 (ether2 + wlan1 WIFI-LOCAL) con su propio DHCP Server y NAT.',
          winbox: [
            {
              title: '1. Configurar Wi-Fi 2,4 GHz WIFI-LOCAL y bridge1 solo con ether2 + wlan1',
              v3: '1) Wireless > Security Profiles > [+]: perfil-local (WPA2 PSK, aes ccm, WifiLocal2026) -> OK; en wlan1 fijar Mode: ap bridge, Band: 2GHz-B/G/N, Frequency: 2412, SSID: WIFI-LOCAL -> OK. 2) Bridge > Bridge > [+]: Name: bridge1 -> OK. En Bridge > Ports > [+] agregar SOLO ether2 y wlan1 (dejar ether1 fuera del bridge como puerto WAN).',
              v4: '1) Configurar wlan1 en Mode: ap-bridge, SSID: WIFI-LOCAL con WPA2-PSK AES. 2) Bridge > Bridges > New: bridge1 y en Bridge > Ports asociar únicamente ether2 y wlan1 (ether1 queda libre como WAN).',
            },
            {
              title: '2. IP WAN 192.168.50.2/24 en ether1 y ruta hacia RECEPTOR2-CPE (192.168.50.1)',
              v3: 'Menú izquierdo IP > Addresses > botón [+]: Address: 192.168.50.2/24, Interface: ether1 -> Apply y OK (o DHCP Client en ether1). En IP > Routes > botón [+]: Dst. Address: 0.0.0.0/0, Gateway: 192.168.50.1 -> Apply y OK (bandera AS activa).',
              v4: 'IP > Addresses > New: 192.168.50.2/24 en ether1 -> OK, e IP > Routes > New: Dst. Address: 0.0.0.0/0, Gateway: 192.168.50.1 -> OK.',
            },
            {
              title: '3. LAN 192.168.88.1/24 en bridge1 + DHCP Server + NAT masquerade',
              v3: '1) IP > Addresses > [+]: Address: 192.168.88.1/24, Interface: bridge1 -> OK. 2) IP > DHCP Server > botón DHCP Setup sobre bridge1 (rango 192.168.88.10-192.168.88.100). 3) IP > Firewall > NAT > [+]: Chain: srcnat, Out. Interface: ether1, Action: masquerade -> Apply y OK.',
              v4: '1) IP > Addresses > New: 192.168.88.1/24 en bridge1 -> OK. 2) DHCP Setup en bridge1. 3) IP > Firewall > NAT > New: Chain: srcnat, Out. Interface: ether1, Action: masquerade -> OK.',
            },
          ],
          cliV6: `# 6. ROUTER_LOCAL — Escenario B: Router/AP L3 cuando CPE usa mode=station (RouterOS v6)
# Identifica el router domiciliario operando en modo enrutado Capa 3
/system identity set name="ROUTER_LOCAL-L3"

# Crea el perfil de seguridad WPA2-PSK AES para los clientes Wi-Fi del hogar/aula
/interface wireless security-profiles add name=perfil-local mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="WifiLocal2026"

# Activa el AP 2,4 GHz en wlan1 con SSID WIFI-LOCAL y canal 2412 MHz
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2412 ssid="WIFI-LOCAL" security-profile=perfil-local

# Crea bridge1 exclusivamente para la LAN local (dejando ether1 libre como interfaz WAN)
/interface bridge add name=bridge1 protocol-mode=rstp

# Une ether2 (PC-Local) al puente LAN bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Une wlan1 (Movil-Local) al puente LAN bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Asigna IP WAN 192.168.50.2/24 en ether1 conectada al puerto LAN del LDF 5 CPE
/ip address add address=192.168.50.2/24 interface=ether1 comment="WAN hacia RECEPTOR2-CPE"

# Asigna IP puerta de enlace 192.168.88.1/24 sobre bridge1 para PC-Local y Movil-Local
/ip address add address=192.168.88.1/24 interface=bridge1 comment="LAN Domiciliaria + Wi-Fi"

# Envía el tráfico saliente hacia el gateway 192.168.50.1 (RECEPTOR2-CPE)
/ip route add dst-address=0.0.0.0/0 gateway=192.168.50.1 comment="Gateway RECEPTOR2-CPE"

# Crea el rango de concesiones DHCP (.10 a .100) para la red local 192.168.88.0/24
/ip pool add name=pool-local ranges=192.168.88.10-192.168.88.100

# Habilita el servidor DHCP local sobre bridge1
/ip dhcp-server add name=dhcp-local interface=bridge1 address-pool=pool-local lease-time=1d disabled=no

# Declara gateway 192.168.88.1 y servidores DNS para laptops y smartphones
/ip dhcp-server network add address=192.168.88.0/24 gateway=192.168.88.1 dns-server=8.8.8.8,1.1.1.1

# Enmascara la subred 192.168.88.0/24 al salir por la interfaz WAN ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="NAT Router Local"`,
          cliV7: `# 6. ROUTER_LOCAL — Escenario B: Router/AP L3 cuando CPE usa mode=station (RouterOS v7)
# Establece el nombre del router/AP local en Capa 3 sobre RouterOS v7
/system identity set name="ROUTER_LOCAL-L3"

# Configura perfil WPA2-PSK AES-CCM para el acceso inalámbrico en 2,4 GHz
/interface wireless security-profiles add name=perfil-local mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="WifiLocal2026"

# Levanta wlan1 como AP local 2,4 GHz con SSID WIFI-LOCAL
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2412 ssid="WIFI-LOCAL" security-profile=perfil-local

# Crea el puente LAN bridge1 manteniendo ether1 separado como puerto WAN
/interface bridge add name=bridge1 protocol-mode=rstp

# Incorpora ether2 (PC-Local) a bridge1
/interface bridge port add bridge=bridge1 interface=ether2

# Incorpora wlan1 (Movil-Local) a bridge1
/interface bridge port add bridge=bridge1 interface=wlan1

# Asigna dirección WAN 192.168.50.2/24 en ether1 hacia el CPE LDF 5
/ip address add address=192.168.50.2/24 interface=ether1 comment="WAN hacia RECEPTOR2-CPE"

# Asigna dirección LAN 192.168.88.1/24 sobre bridge1
/ip address add address=192.168.88.1/24 interface=bridge1 comment="LAN Domiciliaria + Wi-Fi"

# Apunta ruta por defecto 0.0.0.0/0 hacia 192.168.50.1
/ip route add dst-address=0.0.0.0/0 gateway=192.168.50.1 comment="Gateway RECEPTOR2-CPE"

# Crea pool DHCP para los dispositivos locales cableados e inalámbricos
/ip pool add name=pool-local ranges=192.168.88.10-192.168.88.100

# Activa DHCP Server sobre bridge1
/ip dhcp-server add name=dhcp-local interface=bridge1 address-pool=pool-local lease-time=1d disabled=no

# Entrega gateway 192.168.88.1 y DNS públicos por DHCP
/ip dhcp-server network add address=192.168.88.0/24 gateway=192.168.88.1 dns-server=8.8.8.8,1.1.1.1

# Aplica NAT masquerade sobre la salida WAN ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="NAT Router Local"`,
        },
      },
    ],
  },

  // -------------------------------------------------------------------------
  // SUBTEMA 4.4: Enlace PtMP OmniTik + LDF 5 con VLAN 10 y VLAN 20 (6 equipos)
  // -------------------------------------------------------------------------
  'm4-ptmp-vlan': {
    badge: 'Subtema 4.4 · Enlace Punto a Multipunto (PtMP) OmniTik + LDF 5 con VLAN 10 y 20 (6 Equipos)',
    title: 'Backhaul PtP (5180 MHz) + Distribución PtMP OmniTik (5745 MHz) Transportando VLAN 10 y VLAN 20',
    subtitle:
      'Las etiquetas 802.1Q atraviesan dos saltos inalámbricos en 5 GHz (PtP + PtMP) hasta ROUTER_LOCAL, donde VLAN 10 baja por cable ether2 y VLAN 20 sale por Wi-Fi 2,4 GHz.',
    devices: [
      {
        step: 1,
        id: 'prov-44-vlan',
        name: 'PROVEEDOR (.1)',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        band: 'WAN ether1 · Trunk ether2',
        badgeTone: 'sky',
        role: 'Router Borde WAN + Troncal VLAN 10/20 hacia Backhaul',
        interfaces: 'WAN: ether1 (NAT) · ether2: 10.0.0.1/24 + VLAN10 (10.10.0.1/24) + VLAN20 (10.20.0.1/24)',
        nextLink: { type: 'utp', label: 'Troncal 802.1Q (ether2 → ether1 EMISOR1)' },
        winbox: [
          {
            title: '1. Salida WAN en ether1 (DHCP Client + DNS + NAT masquerade)',
            v3: '1) System > Identity: PROVEEDOR -> OK. 2) IP > DHCP Client > botón [+]: Interface: ether1, Add Default Route: yes -> Apply y OK (verificar Status: bound). 3) IP > DNS: Servers: 8.8.8.8, 1.1.1.1, marcar Allow Remote Requests -> OK. 4) IP > Firewall > pestaña NAT > botón [+]: Chain: srcnat, Out. Interface: ether1, Action: masquerade -> Apply y OK.',
            v4: '1) System > Identity: PROVEEDOR -> Apply. 2) IP > DHCP Client > New: Interface: ether1 -> OK (Status: bound). 3) IP > DNS: 8.8.8.8, Allow Remote Requests -> Apply. 4) IP > Firewall > NAT > New: Chain: srcnat, Out. Interface: ether1, Action: masquerade -> OK.',
          },
          {
            title: '2. Crear VLAN10 y VLAN20 sobre ether2 y agrupar en Interface List VLANS',
            v3: '1) Menú izquierdo Interfaces > pestaña VLAN > botón [+]: crear Name: VLAN10, VLAN ID: 10, Interface: ether2 -> OK; pulsar [+] y crear Name: VLAN20, VLAN ID: 20, Interface: ether2 -> OK (comprobar bandera R). 2) Pestaña Interface List > Lists > [+]: Name: VLANS -> OK; agregar VLAN10 y VLAN20 dentro de la lista VLANS.',
            v4: '1) Interfaces > VLAN > New: crear VLAN10 (VLAN ID: 10, Interface: ether2) y VLAN20 (VLAN ID: 20, Interface: ether2) -> OK. 2) Interfaces > Interface List: crear lista VLANS e incluir VLAN10 y VLAN20.',
          },
          {
            title: '3. Direcciones IP (Gestión + VLANs), DHCP Servers y Firewall Inter-VLAN',
            v3: '1) IP > Addresses > [+]: agregar 10.0.0.1/24 en ether2 (gestión nativa de los 5 equipos remotos), 10.10.0.1/24 en VLAN10 y 10.20.0.1/24 en VLAN20 -> OK. 2) IP > DHCP Server > botón DHCP Setup sobre VLAN10 (pool .10–.100) y repetir sobre VLAN20 (pool .10–.100). 3) IP > Firewall > Filter Rules > [+]: Chain: forward, In. Interface List: VLANS, Out. Interface List: VLANS, Action: drop -> Apply y OK.',
            v4: '1) IP > Addresses > New: 10.0.0.1/24 en ether2, 10.10.0.1/24 en VLAN10 y 10.20.0.1/24 en VLAN20. 2) DHCP Setup en VLAN10 y VLAN20. 3) IP > Firewall > Filter > New: Chain: forward, In/Out Interface List: VLANS, Action: drop -> OK.',
          },
        ],
        cliV6: `# 1. PROVEEDOR — RouterOS v6 (WAN en ether1 + Troncal VLAN 10/20 en ether2 hacia PtMP)
# Define el nombre identificador del router cabecera
/system identity set name="PROVEEDOR"

# Obtiene IP WAN y ruta predeterminada por DHCP sobre ether1
/ip dhcp-client add interface=ether1 add-default-route=yes use-peer-dns=yes disabled=no

# Habilita servidores DNS recursivos y caché DNS para todas las redes internas
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Crea la subinterfaz etiquetada 802.1Q VLAN10 (VID 10) sobre ether2
/interface vlan add name=VLAN10 vlan-id=10 interface=ether2

# Crea la subinterfaz etiquetada 802.1Q VLAN20 (VID 20) sobre ether2
/interface vlan add name=VLAN20 vlan-id=20 interface=ether2

# Crea la lista VLANS para aplicar aislamiento inter-VLAN en una sola regla de firewall
/interface list add name=VLANS

# Añade VLAN10 como miembro de la lista VLANS
/interface list member add list=VLANS interface=VLAN10

# Añade VLAN20 como miembro de la lista VLANS
/interface list member add list=VLANS interface=VLAN20

# Asigna IP nativa (Untagged) en ether2 para gestión de EMISOR1, RECEPTOR1, OMNITIK, CPE y ROUTER_LOCAL
/ip address add address=10.0.0.1/24 interface=ether2 comment="Gestion Nativa Radios"

# Asigna gateway 10.10.0.1/24 a la subinterfaz VLAN10 (clientes cableados en ROUTER_LOCAL)
/ip address add address=10.10.0.1/24 interface=VLAN10 comment="Gateway VLAN 10 Ethernet"

# Asigna gateway 10.20.0.1/24 a la subinterfaz VLAN20 (clientes Wi-Fi en ROUTER_LOCAL)
/ip address add address=10.20.0.1/24 interface=VLAN20 comment="Gateway VLAN 20 Wi-Fi"

# Crea el pool DHCP para usuarios de VLAN 10
/ip pool add name=pool-v10 ranges=10.10.0.10-10.10.0.100

# Crea el pool DHCP para usuarios móviles de VLAN 20
/ip pool add name=pool-v20 ranges=10.20.0.10-10.20.0.100

# Levanta servidor DHCP sobre VLAN10
/ip dhcp-server add name=dhcp-v10 interface=VLAN10 address-pool=pool-v10 lease-time=1d disabled=no

# Levanta servidor DHCP sobre VLAN20
/ip dhcp-server add name=dhcp-v20 interface=VLAN20 address-pool=pool-v20 lease-time=1d disabled=no

# Declara parámetros DHCP (gateway 10.10.0.1 y DNS) para VLAN 10
/ip dhcp-server network add address=10.10.0.0/24 gateway=10.10.0.1 dns-server=8.8.8.8,1.1.1.1

# Declara parámetros DHCP (gateway 10.20.0.1 y DNS) para VLAN 20
/ip dhcp-server network add address=10.20.0.0/24 gateway=10.20.0.1 dns-server=8.8.8.8,1.1.1.1

# Enmascara el tráfico hacia Internet saliendo por ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="NAT WAN ether1"

# Bloquea comunicación cruzada entre VLAN 10 y VLAN 20 en la cadena forward
/ip firewall filter add chain=forward in-interface-list=VLANS out-interface-list=VLANS action=drop comment="Aislar VLAN 10 y 20"`,
        cliV7: `# 1. PROVEEDOR — RouterOS v7 (WAN en ether1 + Troncal VLAN 10/20 en ether2 hacia PtMP)
# Establece el nombre del router principal en RouterOS v7
/system identity set name="PROVEEDOR"

# Activa cliente DHCP en ether1 instalando ruta 0.0.0.0/0 automática
/ip dhcp-client add interface=ether1 add-default-route=yes use-peer-dns=yes disabled=no

# Configura DNS recursivos y permite consultas desde las subredes internas
/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes

# Crea subinterfaz 802.1Q VLAN10 sobre ether2
/interface vlan add name=VLAN10 vlan-id=10 interface=ether2

# Crea subinterfaz 802.1Q VLAN20 sobre ether2
/interface vlan add name=VLAN20 vlan-id=20 interface=ether2

# Define lista de interfaces VLANS para filtrado inter-VLAN
/interface list add name=VLANS

# Asocia VLAN10 a la lista VLANS
/interface list member add list=VLANS interface=VLAN10

# Asocia VLAN20 a la lista VLANS
/interface list member add list=VLANS interface=VLAN20

# Configura IP nativa de gestión 10.0.0.1/24 directamente sobre ether2
/ip address add address=10.0.0.1/24 interface=ether2 comment="Gestion Nativa Radios"

# Configura IP puerta de enlace 10.10.0.1/24 para VLAN 10
/ip address add address=10.10.0.1/24 interface=VLAN10 comment="Gateway VLAN 10 Ethernet"

# Configura IP puerta de enlace 10.20.0.1/24 para VLAN 20
/ip address add address=10.20.0.1/24 interface=VLAN20 comment="Gateway VLAN 20 Wi-Fi"

# Crea rango DHCP para VLAN 10
/ip pool add name=pool-v10 ranges=10.10.0.10-10.10.0.100

# Crea rango DHCP para VLAN 20
/ip pool add name=pool-v20 ranges=10.20.0.10-10.20.0.100

# Activa servidor DHCP sobre VLAN10
/ip dhcp-server add name=dhcp-v10 interface=VLAN10 address-pool=pool-v10 lease-time=1d disabled=no

# Activa servidor DHCP sobre VLAN20
/ip dhcp-server add name=dhcp-v20 interface=VLAN20 address-pool=pool-v20 lease-time=1d disabled=no

# Publica red, gateway y DNS para clientes de VLAN 10
/ip dhcp-server network add address=10.10.0.0/24 gateway=10.10.0.1 dns-server=8.8.8.8,1.1.1.1

# Publica red, gateway y DNS para clientes de VLAN 20
/ip dhcp-server network add address=10.20.0.0/24 gateway=10.20.0.1 dns-server=8.8.8.8,1.1.1.1

# Habilita NAT masquerade saliendo por ether1
/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade comment="NAT WAN ether1"

# Impide tráfico directo entre clientes de VLAN 10 y VLAN 20
/ip firewall filter add chain=forward in-interface-list=VLANS out-interface-list=VLANS action=drop comment="Aislar VLAN 10 y 20"`,
      },
      makeLdfEmisor({
        stepNum: 2,
        id: 'em1-44-vlan',
        name: 'EMISOR1 (.2)',
        ip: '10.0.0.2',
        carriesVlans: true,
      }),
      makeLdfStation({
        stepNum: 3,
        id: 'rec1-44-vlan',
        name: 'RECEPTOR1 (.3)',
        ip: '10.0.0.3',
        freq: 5180,
        ssid: 'ENLACE_TRONCAL',
        nextLabel: 'Troncal 802.1Q por UTP (ether1 → ether2 OMNITIK)',
        supportsDualMode: false,
        carriesVlans: true,
      }),
      makeOmnitik({
        stepNum: 4,
        id: 'omni-44-vlan',
        carriesVlans: true,
      }),
      makeLdfStation({
        stepNum: 5,
        id: 'cpe1-44-vlan',
        name: 'RECEPTOR2-CPE (.5)',
        ip: '10.0.0.5',
        freq: 5745,
        ssid: 'OMNITIK_PTMP',
        nextLabel: 'Troncal 802.1Q (ether1 → ether1 ROUTER_LOCAL)',
        supportsDualMode: true,
        carriesVlans: true,
      }),
      {
        step: 6,
        id: 'rlocal-44-vlan',
        name: 'ROUTER_LOCAL (.6)',
        model: 'hAP lite TC (RB941-2nD-TC)',
        img: IMG.hap,
        band: '10.0.0.6/24 · VLAN + Wi-Fi',
        badgeTone: 'emerald',
        role: 'Switch/AP con Bridge VLAN Filtering (ether2 VLAN 10 + wlan1 VLAN 20)',
        interfaces: 'ether1 Trunk (Tagged 10,20 · PVID 1) · ether2 Access VLAN 10 · wlan1 (2,4 GHz) Access VLAN 20',
        nextLink: null,
        winbox: [
          {
            title: '1. Configurar AP Wi-Fi 2,4 GHz (wlan1 · SSID: WIFI-VLAN20)',
            v3: '1) System > Identity: ROUTER_LOCAL -> OK. 2) Menú izquierdo Wireless > pestaña Security Profiles > botón [+]: Name: perfil-local, Mode: dynamic keys, marcar WPA2 PSK, Unicast/Group Ciphers: aes ccm, WPA2 Pre-Shared Key: WifiAula2026 -> Apply y OK. 3) Pestaña WiFi Interfaces > doble clic en wlan1 > pestaña Wireless: Mode: ap bridge, Band: 2GHz-B/G/N, Channel Width: 20MHz, Frequency: 2412, SSID: WIFI-VLAN20, Security Profile: perfil-local -> habilitar wlan1 y pulsar Apply y OK.',
            v4: '1) System > Identity: ROUTER_LOCAL -> Apply. 2) Wireless > Security Profiles > New: Name: perfil-local, WPA2 PSK, aes-ccm, clave WifiAula2026 -> OK. 3) Wireless > WiFi Interfaces > wlan1: Mode: ap-bridge, Band: 2ghz-b/g/n, Frequency: 2412, SSID: WIFI-VLAN20, Security Profile: perfil-local, Enabled: yes -> Apply y OK.',
          },
          {
            title: '2. Crear bridge1 (VLAN Filtering apagado) y fijar PVID en Ports',
            v3: '1) Menú izquierdo Bridge > pestaña Bridge > botón [+]: Name: bridge1, Protocol Mode: rstp y dejar VLAN Filtering DESMARCADO inicialmente -> Apply y OK. 2) Pestaña Ports > botón [+]: agregar Interface: ether1 (PVID: 1, enlace troncal desde RECEPTOR2-CPE) -> OK; agregar Interface: ether2 (pestaña VLAN -> PVID: 10, para PC-VLAN10 por cable) -> OK; agregar Interface: wlan1 (pestaña VLAN -> PVID: 20, para móviles en WIFI-VLAN20) -> OK.',
            v4: '1) Bridge > Bridges > New: Name: bridge1, VLAN Filtering: no -> OK. 2) Bridge > Ports > New: asociar ether1 (PVID: 1), ether2 (PVID: 10) y wlan1 (PVID: 20) dentro de bridge1 -> OK.',
          },
          {
            title: '3. Configurar tabla Bridge > VLANs (VID 10 en ether2 y VID 20 en wlan1)',
            v3: 'Menú izquierdo Bridge > pestaña VLANs > botón [+]: Bridge: bridge1, VLAN IDs: 10, Tagged: ether1, Untagged: ether2 -> Apply y OK. Pulsar [+] nuevamente: Bridge: bridge1, VLAN IDs: 20, Tagged: ether1, Untagged: wlan1 -> Apply y OK.',
            v4: 'Menú izquierdo Bridge > VLANs > botón New: Bridge: bridge1, VLAN IDs: 10, Tagged: ether1, Untagged: ether2 -> OK; repetir New para VLAN IDs: 20, Tagged: ether1, Untagged: wlan1 -> OK.',
          },
          {
            title: '4. Asignar IP de gestión 10.0.0.6/24 y activar Bridge VLAN Filtering',
            v3: '1) IP > Addresses > [+]: Address: 10.0.0.6/24, Interface: bridge1 -> OK, e IP > Routes > [+]: Dst. Address: 0.0.0.0/0, Gateway: 10.0.0.1 -> OK (bandera AS). 2) Volver a Bridge > pestaña Bridge > doble clic en bridge1 > pestaña VLAN -> marcar casilla VLAN Filtering -> pulsar Apply y OK. Comprobar que PC-VLAN10 en ether2 reciba IP 10.10.0.x y el celular en WIFI-VLAN20 reciba IP 10.20.0.x.',
            v4: '1) IP > Addresses > New: 10.0.0.6/24 en bridge1 -> OK, e IP > Routes > New: 0.0.0.0/0 -> 10.0.0.1 -> OK. 2) Bridge > Bridges > bridge1: activar VLAN Filtering: yes -> Apply y OK. Verificar IPs 10.10.0.x en ether2 y 10.20.0.x por Wi-Fi.',
          },
        ],
        cliV6: `# 6. ROUTER_LOCAL (10.0.0.6/24) — Switch/AP con VLAN 10 en ether2 y VLAN 20 en wlan1 (RouterOS v6)
# Define el nombre identificador del equipo distribuidor final
/system identity set name="ROUTER_LOCAL"

# Crea el perfil de seguridad WPA2-PSK AES-CCM para el acceso Wi-Fi de la VLAN 20
/interface wireless security-profiles add name=perfil-local mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="WifiAula2026"

# Activa la interfaz inalámbrica 2,4 GHz en mode=ap-bridge con canal 2412 MHz y SSID WIFI-VLAN20
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2412 ssid="WIFI-VLAN20" security-profile=perfil-local

# Crea bridge1 con vlan-filtering=no temporalmente mientras se registran los puertos y reglas 802.1Q
/interface bridge add name=bridge1 protocol-mode=rstp vlan-filtering=no

# Incorpora ether1 como puerto troncal (PVID 1 para gestión nativa 10.0.0.0/24 + tags 10 y 20)
/interface bridge port add bridge=bridge1 interface=ether1 pvid=1

# Incorpora ether2 como puerto de acceso cableado asignando PVID=10 a las tramas entrantes de PC-VLAN10
/interface bridge port add bridge=bridge1 interface=ether2 pvid=10 frame-types=admit-only-untagged-and-priority-tagged

# Incorpora wlan1 al bridge en CPU (QCA9533) etiquetando en VLAN 20 (PVID=20) a todos los clientes Wi-Fi
/interface bridge port add bridge=bridge1 interface=wlan1 pvid=20

# Declara en la tabla VLAN que VID 10 entra etiquetado por ether1 y sale sin etiqueta por ether2
/interface bridge vlan add bridge=bridge1 tagged=ether1 untagged=ether2 vlan-ids=10

# Declara en la tabla VLAN que VID 20 entra etiquetado por ether1 y sale hacia el aire por wlan1
/interface bridge vlan add bridge=bridge1 tagged=ether1 untagged=wlan1 vlan-ids=20

# Asigna dirección IP fija de administración 10.0.0.6/24 sobre bridge1 (red nativa PVID 1)
/ip address add address=10.0.0.6/24 interface=bridge1 comment="Gestion Switch/AP VLAN"

# Apunta ruta predeterminada hacia PROVEEDOR (10.0.0.1)
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Gateway PROVEEDOR"

# Enciende finalmente el filtrado 802.1Q sobre bridge1 aislando ether2 (VLAN 10) de wlan1 (VLAN 20)
/interface bridge set bridge1 vlan-filtering=yes`,
        cliV7: `# 6. ROUTER_LOCAL (10.0.0.6/24) — Switch/AP con VLAN 10 en ether2 y VLAN 20 en wlan1 (RouterOS v7)
# Establece la identidad del hAP lite TC distribuidor en RouterOS v7
/system identity set name="ROUTER_LOCAL"

# Configura credenciales WPA2-PSK AES-CCM para clientes inalámbricos de la VLAN 20
/interface wireless security-profiles add name=perfil-local mode=dynamic-keys authentication-types=wpa2-psk unicast-ciphers=aes-ccm group-ciphers=aes-ccm wpa2-pre-shared-key="WifiAula2026"

# Habilita wlan1 en 2,4 GHz como punto de acceso local con SSID WIFI-VLAN20
/interface wireless set [ find default-name=wlan1 ] disabled=no mode=ap-bridge band=2ghz-b/g/n channel-width=20mhz frequency=2412 ssid="WIFI-VLAN20" security-profile=perfil-local

# Crea el puente lógico con filtrado VLAN inicialmente apagado para evitar corte de sesión
/interface bridge add name=bridge1 protocol-mode=rstp vlan-filtering=no

# Asocia ether1 como puerto troncal hacia RECEPTOR2-CPE con PVID 1 nativo
/interface bridge port add bridge=bridge1 interface=ether1 pvid=1

# Asocia ether2 como puerto de acceso PVID 10 aceptando solo tramas sin etiquetar
/interface bridge port add bridge=bridge1 interface=ether2 pvid=10 frame-types=admit-only-untagged-and-priority-tagged

# Asocia wlan1 con PVID 20 para inyectar a los clientes móviles directamente en la VLAN 20
/interface bridge port add bridge=bridge1 interface=wlan1 pvid=20

# Registra ether1 como puerto tagged para VLAN 10 y VLAN 20 (RouterOS v7 deduce untagged desde cada PVID)
/interface bridge vlan add bridge=bridge1 tagged=ether1 vlan-ids=10,20

# Configura IP de administración 10.0.0.6/24 sobre bridge1
/ip address add address=10.0.0.6/24 interface=bridge1 comment="Gestion Switch/AP VLAN"

# Configura ruta por defecto hacia PROVEEDOR (10.0.0.1)
/ip route add dst-address=0.0.0.0/0 gateway=10.0.0.1 comment="Gateway PROVEEDOR"

# Activa Bridge VLAN Filtering poniendo en producción las dos VLANs
/interface bridge set bridge1 vlan-filtering=yes`,
      },
    ],
  },
};

// ===========================================================================
// Tabla de Materiales RF y Errores Comunes
// ===========================================================================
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
    physics: 'Reflexión parcial en la superficie y pérdida por paso dieléctrico en 5 GHz.',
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

const COMMON_ERRORS = [
  {
    id: 'err-dfs',
    badge: 'Error RF #1 · Frecuencia',
    title: 'Dejar frequency=auto y sufrir cortes por radar DFS',
    desc: 'En 5 GHz, frequency=auto suele caer en canales DFS (5260–5700 MHz), obligando a esperas CAC de 60 s a 10 min. Fije canales sin DFS: UNII-1 (5180 MHz PtP) y UNII-3 (5745 MHz PtMP).',
  },
  {
    id: 'err-txpower',
    badge: 'Error RF #2 · Saturación en aula',
    title: 'Potencia Tx máxima a 2 metros de distancia',
    desc: 'Con los LDF 5 enfrentados en mesa, la potencia por defecto genera RSSI de -15 a -30 dBm saturando el receptor y bajando el CCQ. Reduzca tx-power (2–5 dBm) para operar entre -50 y -65 dBm.',
  },
  {
    id: 'err-vlan-station',
    badge: 'Error L2 #3 · Bridge y station-bridge',
    title: 'Usar mode=station dentro de un bridge o poner IP en puerto esclavo',
    desc: 'En mode=station (3 direcciones MAC) se bloquean las MACs detrás de ether1 y se cortan los tags VLAN 802.1Q. Use station-bridge (o enrute en Capa 3) y asigne siempre la IP sobre bridge1.',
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

export default function RadioenlacesLab({ lessonId = 'm4-ptp-sin-vlan', onSelectLesson = null }) {
  const [subtopicOverride, setSubtopicOverride] = useState(null);
  const resolvedKey =
    subtopicOverride && LESSON_TOPOLOGIES[subtopicOverride]
      ? subtopicOverride
      : LESSON_TOPOLOGIES[lessonId]
      ? lessonId
      : 'm4-ptp-sin-vlan';
  const topo = LESSON_TOPOLOGIES[resolvedKey];

  const [selectedDevIdx, setSelectedDevIdx] = useState(0);
  const [ldfMode, setLdfMode] = useState('L2'); // 'L2' (station-bridge) | 'L3' (station + NAT)
  const [viewMode, setViewMode] = useState('winbox'); // 'winbox' | 'cli'
  const [winboxVer, setWinboxVer] = useState('v3'); // 'v3' | 'v4'
  const [rosVer, setRosVer] = useState('v6'); // 'v6' | 'v7'
  const [copiedId, setCopiedId] = useState('');

  const [distanceKm, setDistanceKm] = useState(1.2);
  const [freqGhz, setFreqGhz] = useState(() => (resolvedKey.startsWith('m4-ptp-') ? 5.18 : 5.745));
  const [showRfBlock, setShowRfBlock] = useState(true);

  const [measurements, setMeasurements] = useState(() =>
    INITIAL_MATERIALS.map((m) => ({
      id: m.id,
      rssi: String(m.refRssi),
      ccq: String(m.refCcq),
    }))
  );

  const safeIdx = selectedDevIdx < topo.devices.length ? selectedDevIdx : 0;
  const activeDev = topo.devices[safeIdx];
  const usingAltL3 = Boolean(activeDev.supportsDualMode && ldfMode === 'L3' && activeDev.altL3);

  const currentWinboxSteps = usingAltL3 ? activeDev.altL3.winbox : activeDev.winbox;
  const currentCliScript = usingAltL3
    ? rosVer === 'v6'
      ? activeDev.altL3.cliV6
      : activeDev.altL3.cliV7
    : rosVer === 'v6'
    ? activeDev.cliV6
    : activeDev.cliV7;

  const losEntry = measurements.find((m) => m.id === 'los');
  const losRssiNum = losEntry ? Number(losEntry.rssi) : -54;
  const fresnelRadius = (17.32 * Math.sqrt(distanceKm / (4 * freqGhz))).toFixed(2);
  const fresnelClear60 = (Number(fresnelRadius) * 0.6).toFixed(2);

  const copyText = (id, text) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedId(id);
    setTimeout(() => {
      setCopiedId((prev) => (prev === id ? '' : prev));
    }, 2000);
  };

  const copyAllDevicesCli = () => {
    const joined = topo.devices
      .map((dev) => {
        const useAlt = Boolean(dev.supportsDualMode && ldfMode === 'L3' && dev.altL3);
        return useAlt
          ? rosVer === 'v6'
            ? dev.altL3.cliV6
            : dev.altL3.cliV7
          : rosVer === 'v6'
          ? dev.cliV6
          : dev.cliV7;
      })
      .join('\n\n# ==========================================================================\n\n');
    copyText(`all-${resolvedKey}-${rosVer}-${ldfMode}`, joined);
  };

  const handleSubtopicSwitch = (nextKey) => {
    if (onSelectLesson) {
      onSelectLesson(nextKey);
      return;
    }
    setSubtopicOverride(nextKey);
    setSelectedDevIdx(0);
    setFreqGhz(nextKey.startsWith('m4-ptp-') ? 5.18 : 5.745);
  };

  const handleMeasurementChange = (id, field, value) => {
    setMeasurements((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const badgeToneClasses = {
    sky: 'bg-sky-950/70 text-sky-300 border-sky-700/60',
    violet: 'bg-violet-950/70 text-violet-300 border-violet-700/60',
    emerald: 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60',
  };

  return (
    <div className="space-y-6">
      {/* =================================================================== */}
      {/* BLOQUE 1: Selector de los 4 Subtemas + Equipos Clicables + WinBox/CLI */}
      {/* =================================================================== */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-4">
        {/* Selector rápido de los 4 subtemas del Módulo 4 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <span className="text-xs font-medium text-violet-300">
            Guías por equipo del Módulo 4 (Radioenlaces 5 GHz):
          </span>
          <div className="flex flex-wrap gap-1.5">
            {SUBTOPIC_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSubtopicSwitch(tab.id)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                  resolvedKey === tab.id
                    ? 'border-violet-400 bg-violet-500/25 text-violet-200'
                    : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-700/60 bg-violet-950/60 px-2.5 py-0.5 text-xs font-medium text-violet-300">
            {topo.badge}
          </span>
          <h3 className="mt-1.5 text-base font-semibold text-white">{topo.title}</h3>
          <p className="text-xs text-slate-400 mt-0.5">{topo.subtitle}</p>
        </div>

        {topo.standardNote && (
          <div className="rounded-lg border border-sky-800/60 bg-sky-950/35 p-3 text-xs text-slate-300 leading-relaxed">
            <strong className="text-sky-300">Nota técnica del laboratorio:</strong>{' '}
            {topo.standardNote}
          </div>
        )}

        {/* Tarjetas clicables de cada equipo de la topología */}
        <div className={`grid grid-cols-1 md:grid-cols-2 ${topo.devices.length === 4 ? 'xl:grid-cols-4' : 'xl:grid-cols-3'} gap-3`}>
          {topo.devices.map((node, idx) => {
            const isSelected = idx === safeIdx;
            return (
              <button
                key={node.id}
                type="button"
                onClick={() => setSelectedDevIdx(idx)}
                className={`rounded-xl border p-3.5 text-left flex flex-col justify-between transition ${
                  isSelected
                    ? 'border-violet-400 bg-violet-950/35 ring-1 ring-violet-400/50'
                    : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                }`}
              >
                <div className="space-y-2.5 w-full">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold text-white ${
                          isSelected ? 'bg-violet-500' : 'bg-slate-700'
                        }`}
                      >
                        {node.step}
                      </span>
                      {node.name}
                    </span>
                    <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${badgeToneClasses[node.badgeTone]}`}>
                      {node.band}
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 shrink-0 rounded-lg border border-slate-800 bg-white p-1 flex items-center justify-center">
                      <img src={node.img} alt={node.model} className="max-h-full max-w-full object-contain" loading="lazy" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-sky-300 truncate">{node.model}</div>
                      <div className="text-xs text-slate-300 line-clamp-2">{node.role}</div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-800/90 bg-slate-900/90 px-2.5 py-1.5 text-xs font-mono text-slate-200">
                    {node.interfaces}
                  </div>
                </div>

                <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs w-full">
                  <span className={isSelected ? 'font-semibold text-violet-300' : 'text-slate-400'}>
                    {isSelected ? '● Viendo WinBox + CLI' : 'Clic para ver WinBox + CLI'}
                  </span>
                  {node.nextLink && (
                    <span className="text-sky-300 truncate ml-2" title={node.nextLink.label}>
                      {node.nextLink.type === 'utp' ? '⚡' : '📡'} →
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Panel detallado WinBox (v3/v4) + CLI (v6/v7) del equipo seleccionado */}
        <div className="rounded-xl border border-violet-800/50 bg-slate-950 p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <div className="text-xs font-mono text-violet-300">
                Configuración Paso a Paso · Equipo {activeDev.step} de {topo.devices.length}
              </div>
              <h4 className="text-sm sm:text-base font-bold text-white">
                {activeDev.name} — <span className="font-normal text-slate-300">{activeDev.model}</span>
              </h4>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setViewMode('winbox')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  viewMode === 'winbox'
                    ? 'bg-violet-600 text-white'
                    : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                Interfaz Gráfica WinBox (v3 / v4)
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cli')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  viewMode === 'cli'
                    ? 'bg-sky-600 text-white'
                    : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                Script Terminal CLI (v6 / v7)
              </button>
            </div>
          </div>

          {/* Sub-selector L2 station-bridge vs L3 station cuando el equipo admite doble configuración */}
          {activeDev.supportsDualMode && (
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-sky-300">
                  {activeDev.isLocalRouter
                    ? 'Doble configuración en ROUTER_LOCAL según el modo del LDF 5 receptor:'
                    : 'Doble configuración obligatoria en este LDF 5 (Receptor / Cliente):'}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setLdfMode('L2')}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                      ldfMode === 'L2'
                        ? 'border-violet-400 bg-violet-500/20 text-violet-200'
                        : 'border-slate-700 bg-slate-950 text-slate-300'
                    }`}
                  >
                    {activeDev.isLocalRouter
                      ? 'Escenario A: Puente L2 transparente (10.0.0.6/24)'
                      : 'Escenario A: station-bridge (Puente L2 · 4 MACs)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLdfMode('L3')}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                      ldfMode === 'L3'
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-slate-950 text-slate-300'
                    }`}
                  >
                    {activeDev.isLocalRouter
                      ? 'Escenario B: Router L3 (WAN .50.2 / LAN .88.1)'
                      : 'Escenario B: mode=station (Enrutado L3 + NAT · 3 MACs)'}
                  </button>
                </div>
              </div>
              {usingAltL3 && (
                <p className="text-xs text-amber-200 leading-relaxed">{activeDev.altL3.note}</p>
              )}
            </div>
          )}

          {viewMode === 'winbox' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-400">
                  Instrucciones detalladas para principiantes (menú, campos, guardado y verificación visual):
                </span>
                <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-0.5">
                  <button
                    type="button"
                    onClick={() => setWinboxVer('v3')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      winboxVer === 'v3' ? 'bg-violet-600 text-white' : 'text-slate-300'
                    }`}
                  >
                    WinBox v3
                  </button>
                  <button
                    type="button"
                    onClick={() => setWinboxVer('v4')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      winboxVer === 'v4' ? 'bg-violet-600 text-white' : 'text-slate-300'
                    }`}
                  >
                    WinBox v4
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {currentWinboxSteps.map((st) => (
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
            <div className="space-y-2.5">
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

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(`${activeDev.id}-${rosVer}-${ldfMode}`, currentCliScript)}
                    className="rounded-lg border border-emerald-700/70 bg-emerald-950/60 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-900/50"
                  >
                    {copiedId === `${activeDev.id}-${rosVer}-${ldfMode}`
                      ? '✓ Script copiado'
                      : `Copiar CLI (${activeDev.name})`}
                  </button>
                  <button
                    type="button"
                    onClick={copyAllDevicesCli}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-slate-800"
                  >
                    {copiedId === `all-${resolvedKey}-${rosVer}-${ldfMode}`
                      ? '✓ Todos copiados'
                      : `Copiar los ${topo.devices.length} equipos (${rosVer})`}
                  </button>
                </div>
              </div>

              <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/95 p-3.5 text-xs font-mono text-emerald-300 leading-relaxed">
                {currentCliScript}
              </pre>
            </div>
          )}
        </div>
      </section>

      {/* =================================================================== */}
      {/* BLOQUE 2: Laboratorio de Campo RF, Fresnel y Tabla de Materiales     */}
      {/* =================================================================== */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-700/60 bg-emerald-950/60 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
              Práctica de Campo RF · Alineación, Zona de Fresnel y Materiales en 5 GHz
            </span>
            <h3 className="mt-1 text-base font-semibold text-white">
              Métricas en Wireless &gt; Registration, Calculadora de Fresnel y Atenuación en Aula
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setShowRfBlock((v) => !v)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white"
          >
            {showRfBlock ? 'Contraer laboratorio RF' : 'Desplegar laboratorio RF (Fresnel y materiales)'}
          </button>
        </div>

        {showRfBlock && (
          <div className="space-y-4">
            {/* Scan / Align + Rangos objetivo */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-violet-300">
                  Apuntamiento con Scan &amp; Align (Audio Beep)
                </h4>
                <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed">
                  <li>
                    <strong className="text-white">Wireless &gt; Scan:</strong> Verifica SSID, canal, MAC del AP y nivel de señal antes de asociar.
                  </li>
                  <li>
                    <strong className="text-white">Wireless &gt; Align:</strong> Con <code className="text-sky-300">Audio Monitor</code> activo, la cadencia del pitido aumenta al maximizar el RSSI sobre el plato parabólico.
                  </li>
                  <li>
                    <strong className="text-white">Rangos óptimos (<code className="text-sky-300">Registration</code>):</strong>{' '}
                    <code className="text-emerald-300">RSSI -50 a -65 dBm</code> (&gt; -40 dBm satura), <code className="text-emerald-300">SNR &gt; 20 dB</code> y <code className="text-emerald-300">Tx/Rx CCQ &gt; 90%</code>.
                  </li>
                </ul>
              </div>

              {/* Calculadora de Primera Zona de Fresnel */}
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-sky-300">
                    Calculadora 1.ª Zona de Fresnel (5 GHz)
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setFreqGhz(5.18)}
                      className={`rounded border px-2 py-0.5 text-xs font-mono ${
                        Math.abs(freqGhz - 5.18) < 0.01
                          ? 'border-violet-400 bg-violet-500/20 text-violet-200'
                          : 'border-slate-800 bg-slate-900 text-slate-400'
                      }`}
                    >
                      5.180 GHz
                    </button>
                    <button
                      type="button"
                      onClick={() => setFreqGhz(5.745)}
                      className={`rounded border px-2 py-0.5 text-xs font-mono ${
                        Math.abs(freqGhz - 5.745) < 0.01
                          ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                          : 'border-slate-800 bg-slate-900 text-slate-400'
                      }`}
                    >
                      5.745 GHz
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <label className="text-slate-300">
                    Distancia: <strong className="font-mono text-white">{distanceKm.toFixed(1)} km</strong>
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
                    Frecuencia: <strong className="font-mono text-white">{freqGhz.toFixed(3)} GHz</strong>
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
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs">
                  <span className="text-slate-300">
                    Radio 100%: <strong className="font-mono text-violet-300">{fresnelRadius} m</strong>
                  </span>
                  <span className="text-slate-300">
                    Despeje mín. 60%: <strong className="font-mono text-emerald-300">{fresnelClear60} m</strong>
                  </span>
                </div>
              </div>
            </div>

            {/* Tabla editable de materiales */}
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-white">
                    Tabla Interactiva de Atenuación con Materiales y Polarización Cruzada
                  </h4>
                  <p className="text-xs text-slate-400">
                    Edita tus mediciones de <code className="text-sky-300">RSSI</code> y <code className="text-sky-300">CCQ</code>; calcula automáticamente <code className="text-emerald-300">SNR = RSSI - ({NOISE_FLOOR_DBM})</code>.
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setMeasurements(
                        INITIAL_MATERIALS.map((m) => ({
                          id: m.id,
                          rssi: String(m.refRssi),
                          ccq: String(m.refCcq),
                        }))
                      )
                    }
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    Restaurar referencia
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setMeasurements(INITIAL_MATERIALS.map((m) => ({ id: m.id, rssi: '', ccq: '' })))
                    }
                    className="rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-1 text-xs text-slate-400 hover:text-slate-200"
                  >
                    Vaciar
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2 pr-3">Material / Obstáculo</th>
                      <th className="py-2 pr-3">Ref. Lab</th>
                      <th className="py-2 pr-3">RSSI (dBm)</th>
                      <th className="py-2 pr-3">CCQ (%)</th>
                      <th className="py-2 pr-3">SNR</th>
                      <th className="py-2 pr-3">Δ Pérdida</th>
                      <th className="py-2">Estado</th>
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
                          <td className="py-2 pr-3">
                            <div className="font-medium text-white">{mat.material}</div>
                            <div className="text-xs text-slate-400 mt-0.5 max-w-xs">{mat.physics}</div>
                          </td>
                          <td className="py-2 pr-3 font-mono text-slate-400 whitespace-nowrap">
                            {mat.refRssi} dBm · {mat.refCcq}%
                          </td>
                          <td className="py-2 pr-3">
                            <input
                              type="number"
                              step="1"
                              min="-115"
                              max="0"
                              aria-label={`RSSI medido para ${mat.material}`}
                              value={row.rssi}
                              onChange={(e) => handleMeasurementChange(mat.id, 'rssi', e.target.value)}
                              className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-white"
                            />
                          </td>
                          <td className="py-2 pr-3">
                            <input
                              type="number"
                              step="1"
                              min="0"
                              max="100"
                              aria-label={`CCQ medido para ${mat.material}`}
                              value={row.ccq}
                              onChange={(e) => handleMeasurementChange(mat.id, 'ccq', e.target.value)}
                              className="w-16 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-white"
                            />
                          </td>
                          <td className="py-2 pr-3 font-mono font-semibold text-sky-300 whitespace-nowrap">
                            {snr !== null ? `${snr} dB` : '—'}
                          </td>
                          <td className="py-2 pr-3 font-mono text-slate-300 whitespace-nowrap">
                            {mat.id === 'los'
                              ? '0 dB'
                              : deltaLoss !== null
                              ? `${deltaLoss > 0 ? `-${deltaLoss}` : `+${Math.abs(deltaLoss)}`} dB`
                              : '—'}
                          </td>
                          <td className="py-2 whitespace-nowrap">
                            <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${health.cls}`}>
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

            {/* Verificación del enlace + Errores comunes */}
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-emerald-300">
                Checklist de Verificación Extremo a Extremo del Radioenlace
              </div>
              <ul className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs text-slate-300 leading-relaxed">
                <li className="rounded-lg border border-slate-800/90 bg-slate-900/70 p-2.5">
                  <strong className="text-white">1. Asociación RF:</strong> Confirmar estado <code className="text-emerald-300">connected to ess</code> y en <code className="text-sky-300">Wireless &gt; Registration</code> revisar <code className="text-emerald-300">CCQ &gt; 90%</code> y modulaciones MCS simétricas.
                </li>
                <li className="rounded-lg border border-slate-800/90 bg-slate-900/70 p-2.5">
                  <strong className="text-white">2. Ping y Traceroute (L2 vs. L3):</strong> En <code className="text-sky-300">station-bridge</code> el <code className="text-white">traceroute</code> salta directo a <code className="text-emerald-300">10.0.0.1</code>; en <code className="text-amber-300">mode=station L3</code> aparecen los saltos <code className="text-amber-300">192.168.88.1 → 192.168.50.1 → 10.0.0.1</code>.
                </li>
                <li className="rounded-lg border border-slate-800/90 bg-slate-900/70 p-2.5">
                  <strong className="text-white">3. Caudal Real (Throughput):</strong> Ejecutar <code className="text-sky-300">Tools &gt; Bandwidth Test</code> (UDP y TCP) desde una PC detrás de <code className="text-white">ROUTER_LOCAL</code> (no generar tráfico TCP pesado en la CPU del propio radio LDF 5).
                </li>
              </ul>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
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
        )}
      </section>
    </div>
  );
}
