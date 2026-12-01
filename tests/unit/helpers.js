import net from 'node:net'
import {WebSocketServer} from 'ws'
import ltws from '@'

const noop = () => {}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function until(check, timeout = 3000) {
  const startedAt = Date.now()
  while (!check()) {
    if (Date.now() - startedAt > timeout) {
      throw new Error('until: condition was not met in time')
    }
    await sleep(5)
  }
}

// A real WebSocket server on a random free port.
export async function startServer(options = {}) {
  const wss = new WebSocketServer({port: 0, host: '127.0.0.1', ...options})
  await new Promise((resolve) => wss.once('listening', resolve))

  return {
    wss,
    url: `ws://127.0.0.1:${wss.address().port}`,
    close: () =>
      new Promise((resolve) => {
        wss.clients.forEach((client) => client.terminate())
        wss.close(resolve)
      }),
  }
}

// Accepts TCP connections but never answers, so a WebSocket handshake hangs.
export async function startBlackHole() {
  const sockets = new Set()
  const server = net.createServer((socket) => {
    sockets.add(socket)
    socket.on('error', noop)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))

  return {
    url: `ws://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((resolve) => {
        sockets.forEach((socket) => socket.destroy())
        server.close(resolve)
      }),
  }
}

// A URL nothing is listening on.
export async function closedUrl() {
  const server = net.createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const {port} = server.address()
  await new Promise((resolve) => server.close(resolve))

  return `ws://127.0.0.1:${port}`
}

// Builds an instance whose output is captured and whose sockets are tracked,
// so every test can assert on logs and clean up after itself.
export function create(config) {
  const ws = ltws.createInstance(config ? {config} : undefined)
  const {manager} = ws
  const logs = []
  const sockets = []

  for (const level of ['debug', 'warn', 'error', 'info', 'log']) {
    manager.out[level] = (...params) => logs.push([level, ...params])
  }

  let current = manager.ws
  Object.defineProperty(manager, 'ws', {
    get: () => current,
    set: (value) => {
      current = value
      if (value && typeof value.terminate === 'function') {
        sockets.push(value)
      }
    },
    enumerable: true,
    configurable: true,
  })

  const cleanup = () => {
    manager.autoReconnect = false
    clearInterval(manager.pingScheduler)
    clearTimeout(manager.pingTimeoutScheduler)
    clearTimeout(manager.connCreatingTimeoutScheduler)
    clearTimeout(manager.reconnectScheluder)
    sockets.forEach((socket) => {
      socket.removeAllListeners()
      socket.on('error', noop)
      socket.terminate()
    })
  }

  const hasLog = (level, text) =>
    logs.some((entry) => entry[0] === level && entry[1] === text)

  return {ws, manager, logs, hasLog, cleanup}
}

export const once = (ws, event) =>
  new Promise((resolve) => ws.once(event, (...params) => resolve(params)))
