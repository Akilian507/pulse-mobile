export class HeartRateMonitor extends EventTarget {
  constructor() {
    super();
    this.device = null;
    this.characteristic = null;
    this.connected = false;
    this.bpm = null;
    this.name = '';
    this._onDisconnect = null;
  }

  get supported() {
    return !!(navigator.bluetooth && navigator.bluetooth.requestDevice);
  }

  _emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  async connect() {
    if (!this.supported) {
      throw new Error('Web Bluetooth is not available. Try Chrome or Edge on desktop or Android.');
    }
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ services: ['heart_rate'] }],
    });
    this.name = this.device.name || 'Heart rate monitor';
    if (this.device.gatt) {
      const server = await this.device.gatt.connect();
      const service = await server.getPrimaryService('heart_rate');
      this.characteristic = await service.getCharacteristic('heart_rate_measurement');
      await this.characteristic.startNotifications();
      this.characteristic.addEventListener('characteristicvaluechanged', (event) => {
        this._parse(event.target.value);
      });
      this._onDisconnect = () => {
        this.connected = false;
        this.bpm = null;
        this._emit('disconnected');
      };
      this.device.addEventListener('gattserverdisconnected', this._onDisconnect);
      this.connected = true;
      this._emit('connected', { name: this.name });
      return this.name;
    }
    throw new Error('This device does not support GATT connections.');
  }

  _parse(value) {
    try {
      const flags = value.getUint8(0);
      let offset = 1;
      offset += flags & 0x01 ? 0 : 0;
      let bpm;
      if (flags & 0x01) {
        bpm = value.getUint16(offset, true);
      } else {
        bpm = value.getUint8(offset);
      }
      if (bpm > 20 && bpm < 250) {
        this.bpm = bpm;
        this._emit('bpm', { bpm });
      }
    } catch {
      /* ignore malformed packets */
    }
  }

  disconnect() {
    try {
      this.characteristic?.stopNotifications?.();
    } catch {
      /* noop */
    }
    if (this.device?.gatt?.connected) {
      this.device.gatt.disconnect();
    }
    this.connected = false;
    this.bpm = null;
    this.characteristic = null;
    this._emit('disconnected');
  }
}

export const heartRate = new HeartRateMonitor();
