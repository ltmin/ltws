import {test} from 'node:test'
import assert from 'node:assert/strict'
import ltws, {connect, createInstance} from '@'
import {once, startServer} from './helpers'

test('default export exposes connect and createInstance', () => {
  assert.equal(ltws.connect, connect)
  assert.equal(ltws.createInstance, createInstance)
})

test('createInstance returns a bound, disconnected instance', () => {
  const ws = createInstance()

  assert.equal(ws.isConnected, false)
  assert.equal(typeof ws.on, 'function')
  assert.equal(typeof ws.manager.on_connect, 'function')
})

test('createInstance keeps the given config for later connects', async (t) => {
  const server = await startServer()
  t.after(server.close)

  const ws = createInstance({config: {pingInterval: -1}})
  ws.connect(server.url)
  await once(ws, 'connect')

  assert.equal(ws.manager.config.pingInterval, -1)

  ws.disconnect()
  await once(ws, 'disconnect')
})

test('connect opens a connection and returns the instance', async (t) => {
  const server = await startServer()
  t.after(server.close)

  const ws = connect(server.url, {pingInterval: -1})
  await once(ws, 'connect')

  assert.equal(ws.isConnected, true)

  ws.disconnect()
  await once(ws, 'disconnect')
  assert.equal(ws.isConnected, false)
})
