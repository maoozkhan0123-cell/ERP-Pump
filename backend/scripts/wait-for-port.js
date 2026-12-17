/** Wait until a local TCP service is accepting connections. */
const net = require('node:net');

const port = Number(process.argv[2]);
const timeoutMs = Number(process.argv[3] || 60000);
if (!Number.isInteger(port) || port < 1 || port > 65535 || !Number.isFinite(timeoutMs) || timeoutMs < 0) {
  console.error('Usage: node wait-for-port.js <port> [timeout-ms]');
  process.exit(1);
}

const deadline = Date.now() + timeoutMs;
function probe() {
  const socket = net.connect({ host: '127.0.0.1', port });
  socket.setTimeout(1000);
  socket.once('connect', () => {
    socket.destroy();
    console.log(`Port ${port} is ready.`);
  });
  const retry = () => {
    socket.destroy();
    if (Date.now() >= deadline) {
      console.error(`Timed out waiting for port ${port}.`);
      process.exitCode = 1;
    } else {
      setTimeout(probe, 300);
    }
  };
  socket.once('error', retry);
  socket.once('timeout', retry);
}
probe();
