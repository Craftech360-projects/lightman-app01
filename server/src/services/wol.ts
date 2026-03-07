import dgram from 'dgram';

/**
 * Send a Wake-on-LAN magic packet to wake a device.
 *
 * Magic packet format: 6 bytes of 0xFF followed by the target MAC address repeated 16 times.
 * Sent as a UDP broadcast on port 9.
 */
export async function sendWolPacket(mac: string): Promise<void> {
  // Normalize MAC: remove separators, validate
  const cleaned = mac.replace(/[:\-]/g, '').toLowerCase();
  if (!/^[0-9a-f]{12}$/.test(cleaned)) {
    throw new Error(`Invalid MAC address: ${mac}`);
  }

  // Build magic packet: 6x 0xFF + 16x MAC
  const macBytes = Buffer.from(cleaned, 'hex');
  const header = Buffer.alloc(6, 0xff);
  const body = Buffer.alloc(16 * 6);
  for (let i = 0; i < 16; i++) {
    macBytes.copy(body, i * 6);
  }
  const packet = Buffer.concat([header, body]);

  // Send via UDP broadcast on port 9
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');

    socket.once('error', (err) => {
      socket.close();
      reject(err);
    });

    socket.bind(() => {
      socket.setBroadcast(true);
      socket.send(packet, 0, packet.length, 9, '255.255.255.255', (err) => {
        socket.close();
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  });
}
