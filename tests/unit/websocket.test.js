import {test} from 'node:test'
import assert from 'node:assert/strict'
import Ws from 'ws'
import {ReadyState} from '@/websocket'
import {
  closedUrl,
  create,
  once,
  sleep,
  startBlackHole,
  startServer,
  until,
} from './helpers'

test('ReadyState mirrors the ws constants', () => {
  assert.deepEqual(ReadyState, {
    CONNECTING: Ws.CONNECTING,
    OPEN: Ws.OPEN,
    CLOSING: Ws.CLOSING,
    CLOSED: Ws.CLOSED,
  })
})

test('messages are delivered raw and as parsed JSON', async (t) => {
  const server = await startServer()
  server.wss.on('connection', (client) => {
    client.send('{"hello":"world"}')
    client.send('not json')
  })
  const {ws, cleanup} = create({pingInterval: -1})
  t.after(async () => {
    cleanup()
    await server.close()
  })
  const messages = []
  const jsons = []
  ws.on('message', (raw) => messages.push(raw.toString()))
  ws.on('json', (json, raw) => jsons.push([json, raw.toString()]))

  ws.connect(server.url)
  await until(() => messages.length === 2 && jsons.length === 2)

  assert.deepEqual(messages, ['{"hello":"world"}', 'not json'])
  assert.deepEqual(jsons, [
    [{hello: 'world'}, '{"hello":"world"}'],
    [null, 'not json'],
  ])
})

test('a disabled ping scheduler is reported and never pings', async (t) => {
  const server = await startServer()
  const {ws, manager, hasLog, cleanup} = create({debug: true, pingInterval: -1})
  t.after(async () => {
    cleanup()
    await server.close()
  })

  ws.connect(server.url)
  await once(ws, 'connect')

  assert.ok(hasLog('info', '[ping-scheduler] disabled'))
  assert.equal(manager.pingScheduler, null)
})

test('a server ping raises "ping" and is answered with a pong', async (t) => {
  const server = await startServer()
  let pongs = 0
  server.wss.on('connection', (client) => {
    client.on('pong', () => pongs++)
    client.ping()
  })
  const {ws, hasLog, cleanup} = create({debug: true, pingInterval: -1})
  t.after(async () => {
    cleanup()
    await server.close()
  })
  const pinged = once(ws, 'ping')

  ws.connect(server.url)
  await pinged
  await until(() => pongs > 0)

  assert.ok(hasLog('debug', '[on-ping] sending pong'))
})

test('a "ping" listener returning false skips the pong', async (t) => {
  const server = await startServer()
  server.wss.on('connection', (client) => client.ping())
  const {ws, hasLog, cleanup} = create({debug: true, pingInterval: -1})
  t.after(async () => {
    cleanup()
    await server.close()
  })
  ws.on('ping', () => true)
  ws.on('ping', () => false)

  ws.connect(server.url)
  await until(() => hasLog('debug', '[on-ping] sending ignored'))

  assert.equal(hasLog('debug', '[on-ping] sending pong'), false)
})

test('a ping after the socket is gone is ignored', async (t) => {
  const server = await startServer()
  const {ws, manager, hasLog, cleanup} = create({debug: true, pingInterval: -1})
  t.after(async () => {
    cleanup()
    await server.close()
  })
  ws.connect(server.url)
  await once(ws, 'connect')
  const [onPing] = manager.ws.listeners('ping')
  const socket = manager.ws

  manager.ws = null
  await onPing()
  manager.ws = socket

  assert.ok(hasLog('debug', '[on-ping] no ws to pong'))
})

test('the ping scheduler pings and a pong clears the timeout', async (t) => {
  const server = await startServer()
  const {ws, manager, hasLog, cleanup} = create({debug: true, pingInterval: 20})
  t.after(async () => {
    cleanup()
    await server.close()
  })

  ws.connect(server.url)
  await once(ws, 'pong')

  assert.ok(hasLog('debug', '[ping-scheduler] sending ping'))
  assert.equal(manager.pingTimeoutScheduler, null)
})

test('the ping scheduler handles missing and non-open sockets', async (t) => {
  const server = await startServer()
  const {ws, manager, logs, hasLog, cleanup} = create({pingInterval: 20})
  t.after(async () => {
    cleanup()
    await server.close()
  })
  ws.connect(server.url)
  await once(ws, 'pong')
  const socket = manager.ws

  manager.ws = null
  await until(() => hasLog('error', '[ping-scheduler] no ws to ping'))

  manager.ws = {readyState: Ws.CLOSING}
  await until(() => hasLog('warn', '[ping-scheduler] readyState failed'))
  assert.deepEqual(
    logs.find((entry) => entry[1] === '[ping-scheduler] readyState failed'),
    ['warn', '[ping-scheduler] readyState failed', Ws.CLOSING]
  )

  // A timeout slot that is not null means a timer is not armed again.
  manager.ws = socket
  manager.pingTimeoutScheduler = undefined
  await once(ws, 'pong')
  assert.equal(manager.pingTimeoutScheduler, null)
})

test('a missing pong closes the connection with PingTimeout', async (t) => {
  const server = await startServer({autoPong: false})
  const {ws, manager, cleanup} = create({pingInterval: 20, autoReconnect: false})
  t.after(async () => {
    cleanup()
    await server.close()
  })
  const disconnecting = once(ws, 'disconnecting')
  const disconnected = once(ws, 'disconnect')

  ws.connect(server.url)
  manager.config.pingTimeout = 60

  assert.deepEqual(await disconnecting, ['PingTimeout'])
  assert.deepEqual(await disconnected, ['PingTimeout'])
  assert.equal(manager.ws, null)
  assert.equal(manager.destroyReason, 'PingTimeout')
})

test('socket errors and unexpected responses raise "error"', async (t) => {
  const server = await startServer()
  const {ws, manager, cleanup} = create({pingInterval: -1})
  t.after(async () => {
    cleanup()
    await server.close()
  })
  ws.connect(server.url)
  await once(ws, 'connect')
  const errors = []
  ws.on('error', (error) => errors.push(error))

  const failure = new Error('boom')
  manager.ws.emit('error', failure)
  manager.ws.emit('unexpected-response', 'bad response')
  await until(() => errors.length === 2)

  assert.deepEqual(errors, [failure, 'bad response'])
})

test('a refused connection raises error, disconnecting and disconnect', async (t) => {
  const url = await closedUrl()
  const {ws, cleanup} = create()
  t.after(cleanup)
  const errored = once(ws, 'error')
  const disconnecting = once(ws, 'disconnecting')
  const disconnected = once(ws, 'disconnect')

  ws.connect(url, {autoReconnect: false})

  assert.equal((await errored)[0].code, 'ECONNREFUSED')
  assert.deepEqual(await disconnecting, [1006])
  assert.deepEqual(await disconnected, [1006])
})

test('a close before the first open is reported as ConnectError', async (t) => {
  const blackHole = await startBlackHole()
  const {ws, manager, cleanup} = create()
  t.after(async () => {
    cleanup()
    await blackHole.close()
  })
  const disconnecting = []
  ws.on('disconnecting', (code) => disconnecting.push(code))
  const reconnecting = once(ws, 'reconnecting')

  ws.connect(blackHole.url)
  manager.config.reconnectDelay = 20
  await until(() => manager.ws)
  const [onClose] = manager.ws.listeners('close')

  await onClose()
  assert.equal(manager.ws, null)
  assert.equal(manager.destroyReason, 'ConnectError')

  // A second close while a reconnect is already scheduled changes nothing.
  await onClose('Again')
  assert.deepEqual(disconnecting, ['ConnectError', 'Again'])

  assert.deepEqual(await reconnecting, ['ConnectError', 1])
  await until(() => manager.ws)
})

test('a "disconnecting" listener returning false skips the reconnect', async (t) => {
  const server = await startServer()
  server.wss.on('connection', (client) => {
    client.on('message', () => client.terminate())
  })
  const {ws, manager, hasLog, cleanup} = create({pingInterval: -1})
  t.after(async () => {
    cleanup()
    await server.close()
  })
  let reconnecting = 0
  ws.on('reconnecting', () => reconnecting++)
  ws.on('disconnecting', () => false)
  const disconnected = once(ws, 'disconnect')

  ws.connect(server.url)
  manager.config.reconnectDelay = 20
  await once(ws, 'connect')
  ws.send('drop me')

  assert.deepEqual(await disconnected, [1006])
  assert.ok(hasLog('warn', '[on-close] abort re-connect'))
  assert.equal(manager.reconnectScheluder, undefined)
  await sleep(60)
  assert.equal(reconnecting, 0)
})

test('a dropped connection reconnects and raises "reconnect"', async (t) => {
  const server = await startServer()
  let connections = 0
  server.wss.on('connection', (client) => {
    if (++connections === 1) {
      client.on('message', () => client.terminate())
    }
  })
  const {ws, manager, hasLog, cleanup} = create({
    debug: true,
    pingInterval: -1,
    useReconnectEvent: true,
  })
  t.after(async () => {
    cleanup()
    await server.close()
  })
  let connects = 0
  ws.on('connect', () => connects++)
  const reconnecting = once(ws, 'reconnecting')
  const reconnected = once(ws, 'reconnect')

  ws.connect(server.url)
  manager.config.reconnectDelay = 20
  await once(ws, 'connect')
  ws.send('drop me')

  assert.deepEqual(await reconnecting, [1006, 1])
  await reconnected
  assert.equal(connects, 1)
  assert.equal(ws.isConnected, true)
  assert.equal(manager.connRetries, 0)
  assert.ok(hasLog('debug', '[on-open] socket re-connected'))
})

test('without useReconnectEvent a reconnect raises "connect" again', async (t) => {
  const server = await startServer()
  let connections = 0
  server.wss.on('connection', (client) => {
    if (++connections === 1) {
      client.on('message', () => client.terminate())
    }
  })
  const {ws, manager, cleanup} = create({pingInterval: -1, maxRetries: 5})
  t.after(async () => {
    cleanup()
    await server.close()
  })
  let connects = 0
  let reconnects = 0
  ws.on('connect', () => connects++)
  ws.on('reconnect', () => reconnects++)

  ws.connect(server.url)
  manager.config.reconnectDelay = 20
  await once(ws, 'connect')
  ws.send('drop me')
  await until(() => connects === 2)

  assert.equal(reconnects, 0)
})

test('no reconnect is attempted once maxRetries is used up', async (t) => {
  const server = await startServer()
  server.wss.on('connection', (client) => {
    client.on('message', () => client.terminate())
  })
  const {ws, manager, cleanup} = create({pingInterval: -1, maxRetries: 1})
  t.after(async () => {
    cleanup()
    await server.close()
  })
  const disconnected = once(ws, 'disconnect')

  ws.connect(server.url)
  await once(ws, 'connect')
  manager.connRetries = 1
  ws.send('drop me')

  assert.deepEqual(await disconnected, [1006])
  assert.equal(manager.reconnectScheluder, undefined)
})

test('a connect timeout raises connectError and then disconnect', async (t) => {
  const blackHole = await startBlackHole()
  const {ws, manager, hasLog, cleanup} = create()
  t.after(async () => {
    cleanup()
    await blackHole.close()
  })
  const connectError = once(ws, 'connectError')
  const disconnected = once(ws, 'disconnect')

  ws.connect(blackHole.url, {autoReconnect: false})
  manager.config.connectTimeout = 30
  await until(() => manager.ws)
  const socket = manager.ws

  assert.deepEqual(await connectError, ['ConnectTimeout'])
  assert.deepEqual(await disconnected, ['ConnectTimeout'])
  assert.ok(hasLog('warn', '[connect] timeout'))
  assert.equal(manager.destroyReason, 'ConnectTimeout')

  // The abandoned socket is shut down and can no longer crash the process.
  await until(() => socket.readyState === Ws.CLOSED)
  assert.equal(socket.listenerCount('error'), 1)
})

test('reconnect and connect timeouts keep retrying until disconnect', async (t) => {
  const server = await startServer()
  const blackHole = await startBlackHole()
  server.wss.on('connection', (client) => {
    client.on('message', () => client.terminate())
  })
  const {ws, manager, hasLog, cleanup} = create({pingInterval: -1})
  t.after(async () => {
    cleanup()
    await server.close()
    await blackHole.close()
  })
  const reconnecting = []
  ws.on('reconnecting', (code, retries) => reconnecting.push([code, retries]))
  const connectError = once(ws, 'connectError')

  ws.connect(server.url)
  await once(ws, 'connect')
  manager.origin = blackHole.url
  manager.config.reconnectDelay = 20
  manager.config.reconnectTimeout = 30
  manager.config.connectTimeout = 30
  ws.send('drop me')

  assert.deepEqual(await connectError, ['ConnectTimeout'])
  await until(() => reconnecting.length >= 3)
  assert.deepEqual(reconnecting.slice(0, 3), [
    [1006, 1],
    ['ReconnectTimeout', 2],
    ['ConnectTimeout', 3],
  ])
  assert.ok(hasLog('warn', '[reconnect] timeout'))

  const disconnected = once(ws, 'disconnect')
  ws.disconnect()
  assert.deepEqual(await disconnected, ['ConnectTimeout'])
})

test('a reconnect timeout gives up when maxRetries is used up', async (t) => {
  const server = await startServer()
  const blackHole = await startBlackHole()
  server.wss.on('connection', (client) => {
    client.on('message', () => client.terminate())
  })
  const {ws, manager, cleanup} = create({pingInterval: -1, maxRetries: 1})
  t.after(async () => {
    cleanup()
    await server.close()
    await blackHole.close()
  })
  const disconnected = once(ws, 'disconnect')

  ws.connect(server.url)
  await once(ws, 'connect')
  manager.origin = blackHole.url
  manager.config.reconnectDelay = 20
  manager.config.reconnectTimeout = 30
  ws.send('drop me')

  assert.deepEqual(await disconnected, ['ReconnectTimeout'])
  assert.equal(manager.connRetries, 1)
})

test('connectAsync rejects with ConnectTimeout when the handshake hangs', async (t) => {
  const blackHole = await startBlackHole()
  const {ws, manager, hasLog, cleanup} = create()
  t.after(async () => {
    cleanup()
    await blackHole.close()
  })
  manager.config.connectTimeout = 30

  const pending = ws.connectAsync(blackHole.url)
  const [onOpen] = manager.ws.listeners('open')
  await assert.rejects(pending, (reason) => reason === 'ConnectTimeout')

  assert.ok(hasLog('warn', '[connect] timeout'))
  assert.equal(manager.ws, null)

  // A late open after the timeout must not throw on the destroyed socket.
  assert.doesNotThrow(() => onOpen())
  await sleep(10)
})
