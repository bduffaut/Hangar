# Smart home

**Home Assistant** brings your lights, sensors, plugs, and thermostats into one app, with
automations that run at home instead of in someone else's cloud. **Mosquitto** is the message
broker many smart home devices and apps talk through (MQTT). Every account can install both.

## Home Assistant

### 1. Install it

![Installing Home Assistant](../images/guides/install-home-assistant.png)

Open **Apps**, pick **Home Assistant**, and press **Install Home Assistant**. The first download
is large (over a gigabyte), so it can take a few minutes.

Hangar gives Home Assistant a starting `configuration.yaml` that trusts Hangar's proxy, so it
works at its private address straight away. Hangar writes it only when there is none, so your own
edits are never overwritten.

### 2. Set it up

Open the app's address on a device with Tailscale. The first person to open it creates the owner
account, so do this right after installing. Home Assistant then asks for your home's location,
time zone, and units, and lists the devices it found.

### 3. Add your devices

Under **Settings → Devices & services**, add an integration for each kind of device: Philips Hue,
Shelly, a TP-Link plug, your thermostat. Most ask for the device's address on your home network.

Install the **Home Assistant** app on your phone and sign in with the app's address to get
controls, notifications, and your phone's location for automations. Your phone needs Tailscale
on, at home and away.

### Finding devices on your home network

By default Home Assistant runs like every app in Hangar: on its own private network, reachable
over Tailscale. Devices it talks to by address or through a cloud account work as usual.

Devices that announce themselves on the home network (Chromecast, HomeKit, DLNA, many smart TVs)
are only found when Home Assistant is on the computer's own network. An admin can turn that on
while installing, under **Home network**. Then:

- Home Assistant also answers at the computer's home network address, port 8123, to anyone on
  that network. Its private address over Tailscale stays the same.
- It cannot reach Mosquitto by name, since Mosquitto stays on Hangar's private network. Use
  Mosquitto only with Home Assistant on its default network for now.
- If its address stops answering after you turn this on, the computer's firewall may block
  Docker's networks from reaching it: allow traffic from `172.16.0.0/12` to port 8123.

## Zigbee devices with Zigbee2MQTT

Zigbee lights, buttons, and sensors (IKEA, Aqara, Philips Hue bulbs, and many more) need a
Zigbee USB stick, such as a Sonoff Zigbee 3.0 Dongle or a Home Assistant SkyConnect.
**Zigbee2MQTT** talks to the stick and passes every device to Home Assistant through Mosquitto.
An admin installs it, since it uses the computer's hardware.

1. Install **Mosquitto** first, with the name `mosquitto`, and add the MQTT integration in Home
   Assistant (see below).
2. Plug the stick into the Hangar computer. An extension cable helps: USB 3 ports and the
   computer itself can drown out Zigbee's radio.
3. Open **Apps**, pick **Zigbee2MQTT**, choose the stick under **Zigbee stick**, and install.
   Hangar remembers the stick by its own name, so it keeps working in another USB socket.
   ![Installing Zigbee2MQTT: pick the Zigbee stick from what is plugged in](../images/guides/install-zigbee2mqtt.png)

4. Open Zigbee2MQTT, press **Permit join**, and pair each device as its manual says (often by
   holding its button). Each one appears in Home Assistant by itself.

Hangar gives Zigbee2MQTT a starting `configuration.yaml` pointing at `mosquitto:1883` and the
stick. Its paired devices and the Zigbee network's keys are kept in its `data` storage: keep it,
or every device has to be paired again. If the stick is unplugged, the next update stops with
"… is not plugged in" and the running version keeps going. A new stick has a new name: pick it
under the app's **Settings**, then press **Update**.

Its settings, automations, and history are kept in the app's `config` storage, which survives
updates.

## ESPHome

ESPHome turns cheap ESP32 and ESP8266 boards into sensors, switches, and lights for Home
Assistant, from a short text file per device. Open **Apps**, pick **ESPHome**, and install it.
Its dashboard has no sign-in, and your Wi-Fi password lives in its secrets file, so keep it on its
private address.

1. Open the app and press **New device**; the wizard asks for a name and your Wi-Fi.
2. Press **Install**. The first time, a board needs a USB cable; after that, **Wirelessly** works.
3. Home Assistant finds the board by itself when it joins your network.

To flash over USB **from the browser**, turn on the app's private `https://` address under its
**Settings** (see [Install apps](apps.md#a-private-https-address)): browsers only allow it on an
`https://` page. Without it, download the file and flash it with
[ESPHome Web](https://web.esphome.io).

Building firmware is heavy: ESPHome may use about 2 GB of memory and a lot of processor for a few
minutes. An admin can turn on **Home network** when installing, so the dashboard finds boards by
name; it then answers on every network the computer is on.

## Node-RED

Node-RED is a visual tool for automations: draw lines between boxes to turn a message from a
sensor into a notification, or a schedule into a light switching on. Open **Apps**, pick
**Node-RED**, and install it. Its editor opens straight away, with no sign-in, which is fine on a
private address; to require one, follow
[Node-RED's guide to securing it](https://nodered.org/docs/user-guide/runtime/securing-node-red).

Your other apps are reachable by name: use the broker `mosquitto` on port `1883` in an MQTT node,
and `http://home-assistant:8123` for Home Assistant. Flows and added nodes are kept in the app's
`data` storage, which survives updates.

## Mosquitto

Mosquitto has no web page and no address of its own. Other apps of your account reach it by its
name, `mosquitto`, on port 1883:

1. Open **Apps**, pick **Mosquitto**, and press **Install Mosquitto**. Keep the name `mosquitto`.
2. In Home Assistant, add the **MQTT** integration with the broker `mosquitto` and port `1883`.
   Leave the user name and password empty.

Only apps of the same account can reach it: nothing on your home network, your Tailscale devices,
or the internet. Its settings are in `config/mosquitto.conf` and its saved messages in `data`.
