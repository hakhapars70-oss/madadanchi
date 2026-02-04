import { connect } from "cloudflare:sockets";

const UUID = "4f4e7d82-b7e1-4c92-a1b5-6d8f2a3e9c71";
const SECRET_TOKEN = "X9f3A7kQ";
const WS_PATH = "/cdn/js/app.min.js";
const BACKENDS = [
  "cdn-all.v2ray.com",
  "www.cloudflare.com",
  "www.speedtest.net"
];

const UUID_BYTES = Uint8Array.from(
  UUID.replace(/-/g, "").match(/.{2}/g).map(b => parseInt(b, 16))
);

function isValidUUID(buf) {
  for (let i = 0; i < 16; i++) {
    if (buf[i + 1] !== UUID_BYTES[i]) return false;
  }
  return true;
}

function pickBackend() {
  return BACKENDS[Math.floor(Math.random() * BACKENDS.length)];
}

export default {
  async fetch(request) {
    try {
      const url = new URL(request.url);

      if (
        request.headers.get("Upgrade") !== "websocket" ||
        url.pathname !== WS_PATH
      ) {
        return new Response(
          "<html><body><h1>Welcome</h1></body></html>",
          {
            headers: {
              "Content-Type": "text/html",
              "Server": "cloudflare"
            }
          }
        );
      }

      if (url.searchParams.get("k") !== SECRET_TOKEN) {
        return new Response(null, { status: 404 });
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();

      let connected = false;

      server.addEventListener("message", async (event) => {
        if (connected) return;

        const data = new Uint8Array(event.data);

        if (data[0] !== 0x00) {
          server.close();
          return;
        }

        if (!isValidUUID(data)) {
          server.close();
          return;
        }

        const addrType = data[17];
        let offset = 18;

        if (addrType === 1) offset = 22;
        else if (addrType === 2) offset = 19 + data[18];
        else if (addrType === 3) offset = 34;
        else {
          server.close();
          return;
        }

        const port = (data[offset] << 8) | data[offset + 1];

        const socket = connect({
          hostname: pickBackend(),
          port
        });

        connected = true;

        const writer = socket.writable.getWriter();
        await writer.write(data.slice(offset + 2));
        writer.releaseLock();

        socket.readable.pipeTo(
          new WritableStream({
            write(chunk) {
              try { server.send(chunk); } catch {}
            }
          })
        );
      });

      return new Response(null, { status: 101, webSocket: client });
    } catch {
      return new Response(null, { status: 404 });
    }
  }
};
