import {test} from 'node:test'
import assert from 'node:assert/strict'
import {create} from './helpers'

const EVENTS = [
  'connect',
  'connectError',
  'reconnect',
  'reconnecting',
  'disconnect',
  'disconnecting',
  'error',
  'ping',
  'pong',
  'message',
  'json',
]

test('on/off and once/offOnce are aliased and chainable', () => {
  const {ws} = create()
  const listener = () => {}

  assert.equal(ws.on, ws.addListener)
  assert.equal(ws.off, ws.removeListener)
  assert.equal(ws.once, ws.addOnceListener)
  assert.equal(ws.offOnce, ws.removeOnceListener)

  assert.equal(ws.on('connect', listener), ws)
  assert.equal(ws.off('connect', listener), ws)
  assert.equal(ws.once('connect', listener), ws)
  assert.equal(ws.offOnce('connect', listener), ws)
})

test('adding a listener rejects unknown events and non-functions', () => {
  const {ws} = create()

  assert.throws(() => ws.on('nope', () => {}), /Event on \[nope\] is not supported/)
  assert.throws(() => ws.on('connect', 'x'), /\[connect\] is not a function/)
  assert.throws(() => ws.once('nope', () => {}), /is not supported/)
})

test('removing a listener rejects unknown events and non-functions', () => {
  const {ws} = create()

  assert.throws(() => ws.off('nope', () => {}), /Event on \[nope\] is not supported/)
  assert.throws(() => ws.off('connect', 1), /\[connect\] is not a function/)
  assert.throws(() => ws.offOnce('nope', () => {}), /is not supported/)
})

test('the same listener is only registered once per event', () => {
  const {ws, manager} = create()
  const listener = () => {}

  ws.on('connect', listener)
  ws.on('connect', listener)
  assert.equal(manager.listener.on_connect.length, 1)

  ws.off('connect', listener)
  assert.equal(manager.listener.on_connect.length, 0)
})

test('off only removes "on" listeners and offOnce only "once" listeners', () => {
  const {ws, manager} = create()
  const onListener = () => {}
  const onceListener = () => {}

  ws.on('message', onListener)
  ws.once('message', onceListener)

  ws.off('message', onceListener)
  ws.offOnce('message', onListener)
  assert.equal(manager.listener.on_message.length, 2)

  ws.offOnce('message', onceListener)
  ws.off('message', onListener)
  assert.equal(manager.listener.on_message.length, 0)
})

for (const event of EVENTS) {
  test(`"${event}" runs listeners in order and drops once listeners`, async () => {
    const {ws, manager} = create()
    const calls = []

    ws.on(event, (...params) => {
      calls.push(['on', ...params])
      return 'on-result'
    })
    ws.once(event, async (...params) => {
      calls.push(['once', ...params])
      return 'once-result'
    })

    const first = await manager[`on_${event}`]('a', 'b')
    assert.deepEqual(first, ['on-result', 'once-result'])

    const second = await manager[`on_${event}`]('c')
    assert.deepEqual(second, ['on-result'])

    assert.deepEqual(calls, [
      ['on', 'a', 'b'],
      ['once', 'a', 'b'],
      ['on', 'c'],
    ])
  })
}

test('debug, info and log output is off by default', () => {
  const {manager, logs} = create()

  manager.out_debug('d')
  manager.out_info('i')
  manager.out_log('l')

  assert.deepEqual(logs, [])
})

test('debug, info and log output is on when config.debug is true', () => {
  const {manager, logs} = create()
  manager.config.debug = true

  manager.out_debug('d')
  manager.out_info('i')
  manager.out_log('l')

  assert.deepEqual(logs, [
    ['debug', 'd'],
    ['info', 'i'],
    ['log', 'l'],
  ])
})

test('config.debug can switch individual levels off', () => {
  const {manager, logs} = create()
  manager.config.debug = {debug: false, info: false, log: false}

  manager.out_debug('d')
  manager.out_info('i')
  manager.out_log('l')

  assert.deepEqual(logs, [])
})

test('warn and error output is on by default and can be switched off', () => {
  const {manager, logs} = create()

  manager.out_warn('w')
  manager.out_error('e')
  assert.deepEqual(logs, [
    ['warn', 'w'],
    ['error', 'e'],
  ])

  manager.config.warn = false
  manager.config.error = false
  manager.out_warn('w')
  manager.out_error('e')
  assert.equal(logs.length, 2)
})

test('undefined values are not passed to the output handler', () => {
  const {manager, logs} = create()

  manager.out_warn('a', undefined, 'b')

  assert.deepEqual(logs, [['warn', 'a', 'b']])
})

test('a missing output handler falls back to console.warn', (t) => {
  const {manager} = create()
  const warn = t.mock.method(console, 'warn', () => {})
  manager.out.error = null

  manager.out_error('lost')

  assert.equal(warn.mock.callCount(), 1)
  assert.deepEqual(warn.mock.calls[0].arguments, ['lost'])
})
