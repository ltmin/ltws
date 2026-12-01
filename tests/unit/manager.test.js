import {test} from 'node:test'
import assert from 'node:assert/strict'
import {closedUrl, create, once, startServer} from './helpers'

test('connect rejects an invalid origin', () => {
  const {ws} = create()

  assert.throws(() => ws.connect(123), /\[origin\] is invalid/)
  assert.throws(() => ws.connectAsync(undefined), Error)
})

test('connect rejects invalid config values', () => {
  const {ws} = create()

  assert.throws(
    () => ws.connect('ws://127.0.0.1:1', {pingTimeout: 1}),
    /\[pingTimeout\] is invalid/
  )
  assert.throws(
    () => ws.connect('ws://127.0.0.1:1', {debug: 'yes'}),
    /\[debug\] is invalid/
  )
})

test('reconnect before any connect throws', () => {
  const {ws} = create()

  assert.throws(() => ws.reconnect(), Error)
})

test('connect, send, disconnect and reconnect round trip', async (t) => {
  const server = await startServer()
  const received = []
  server.wss.on('connection', (client) => {
    client.on('message', (message) => received.push(message.toString()))
  })
  const {ws, manager, hasLog, cleanup} = create({pingInterval: -1})
  t.after(async () => {
    cleanup()
    await server.close()
  })

  assert.equal(ws.isConnected, false)
  assert.equal(ws.connect(server.url), ws)
  await once(ws, 'connect')
  assert.equal(ws.isConnected, true)
  assert.equal(manager.origin, server.url)

  // Already connected: these are no-ops that hand back the instance.
  const socket = manager.ws
  assert.equal(ws.connect(server.url), ws)
  assert.equal(ws.connectAsync(server.url), ws)
  assert.equal(ws.reconnect(), ws)
  assert.equal(manager.ws, socket)

  assert.equal(ws.send('plain'), true)
  assert.equal(ws.sendJson({a: 1}), true)

  const disconnected = once(ws, 'disconnect')
  ws.disconnect()
  assert.deepEqual(await disconnected, [1005])
  assert.equal(ws.isConnected, false)
  assert.deepEqual(received, ['plain', '{"a":1}'])

  // Disconnected: send reports the failure and disconnect is harmless.
  assert.equal(ws.send('late'), undefined)
  assert.equal(ws.sendJson({late: true}), undefined)
  assert.ok(hasLog('error', '[send] connection was lost before sending message'))
  ws.disconnect()

  assert.equal(ws.reconnect(), ws)
  await once(ws, 'connect')
  assert.equal(ws.isConnected, true)
  assert.equal(manager.autoReconnect, true)
})

test('config passed to connect overrides the instance config', async (t) => {
  const server = await startServer()
  const {ws, manager, cleanup} = create({pingInterval: -1, maxRetries: 3})
  t.after(async () => {
    cleanup()
    await server.close()
  })

  ws.connect(server.url, {pingInterval: -1, maxRetries: 7, autoReconnect: false})
  await once(ws, 'connect')

  assert.equal(manager.config.maxRetries, 7)
  assert.equal(manager.autoReconnect, false)
})

test('connectAsync resolves once the socket is open', async (t) => {
  const server = await startServer()
  const {ws, manager, cleanup} = create({pingInterval: -1})
  t.after(async () => {
    cleanup()
    await server.close()
  })
  const connected = once(ws, 'connect')

  await ws.connectAsync(server.url)

  assert.equal(ws.isConnected, true)
  assert.equal(manager.autoReconnect, false)
  await connected
})

test('connectAsync honours an explicit autoReconnect', async (t) => {
  const server = await startServer()
  const {ws, manager, cleanup} = create()
  t.after(async () => {
    cleanup()
    await server.close()
  })

  await ws.connectAsync(server.url, {pingInterval: -1, autoReconnect: true})

  assert.equal(manager.autoReconnect, true)
})

test('connectAsync rejects when the server is unreachable', async (t) => {
  const url = await closedUrl()
  const {ws, cleanup} = create()
  t.after(cleanup)
  const errors = []
  ws.on('error', (error) => errors.push(error))
  const disconnected = once(ws, 'disconnect')

  await assert.rejects(ws.connectAsync(url), (reason) => reason === 1006)

  assert.deepEqual(await disconnected, [1006])
  assert.equal(errors.length, 1)
  assert.equal(errors[0].code, 'ECONNREFUSED')
  assert.equal(ws.isConnected, false)
})
