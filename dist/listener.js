"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.addListener = addListener;
exports.addOnceListener = addOnceListener;
exports.executeHandler = executeHandler;
exports.executeListener = executeListener;
exports.on_connectErrorListener = on_connectErrorListener;
exports.on_connectListener = on_connectListener;
exports.on_debugHandler = on_debugHandler;
exports.on_disconnectListener = on_disconnectListener;
exports.on_disconnectingListener = on_disconnectingListener;
exports.on_errorHandler = on_errorHandler;
exports.on_errorListener = on_errorListener;
exports.on_infoHandler = on_infoHandler;
exports.on_jsonListener = on_jsonListener;
exports.on_logHandler = on_logHandler;
exports.on_messageListener = on_messageListener;
exports.on_pingListener = on_pingListener;
exports.on_pongListener = on_pongListener;
exports.on_reconnectListener = on_reconnectListener;
exports.on_reconnectingListener = on_reconnectingListener;
exports.on_warnHandler = on_warnHandler;
exports.removeListener = removeListener;
exports.removeOnceListener = removeOnceListener;
var _lodash = _interopRequireDefault(require("lodash"));
var _bluebird = _interopRequireDefault(require("bluebird"));
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
const Type = {
  ON: 'ON',
  ONCE: 'ONCE'
};
const execute = (eventListeners, ...params) => {
  return _bluebird.default.map(eventListeners, fn => fn(...params), {
    concurrency: 1
  });
};
function executeListener(eventProp, ...params) {
  this.manager.out_debug(eventProp, ...params);
  const eventListeners = _lodash.default.get(this.manager.listener, eventProp);
  const fncs = _lodash.default.map(eventListeners, 'listener');
  const results = execute(fncs, ...params);
  _lodash.default.remove(this.manager.listener[eventProp], ({
    type,
    listener
  }) => type === Type.ONCE && _lodash.default.includes(fncs, listener));
  return results;
}
function executeHandler(handlerProp, ...params) {
  const handler = _lodash.default.get(this.manager.out, handlerProp) || console.warn;
  const info = _lodash.default.reject(params, _lodash.default.isUndefined);
  handler(...info);
}
function on_connectListener(...params) {
  const eventProp = 'on_connect';
  return executeListener.call(this, eventProp, ...params);
}
function on_connectErrorListener(...params) {
  const eventProp = 'on_connectError';
  return executeListener.call(this, eventProp, ...params);
}
function on_reconnectListener(...params) {
  const eventProp = 'on_reconnect';
  return executeListener.call(this, eventProp, ...params);
}
function on_reconnectingListener(...params) {
  const eventProp = 'on_reconnecting';
  return executeListener.call(this, eventProp, ...params);
}
function on_disconnectingListener(...params) {
  const eventProp = 'on_disconnecting';
  return executeListener.call(this, eventProp, ...params);
}
function on_disconnectListener(...params) {
  const eventProp = 'on_disconnect';
  return executeListener.call(this, eventProp, ...params);
}
function on_errorListener(...params) {
  const eventProp = 'on_error';
  return executeListener.call(this, eventProp, ...params);
}
function on_pingListener(...params) {
  const eventProp = 'on_ping';
  return executeListener.call(this, eventProp, ...params);
}
function on_pongListener(...params) {
  const eventProp = 'on_pong';
  return executeListener.call(this, eventProp, ...params);
}
function on_messageListener(...params) {
  const eventProp = 'on_message';
  return executeListener.call(this, eventProp, ...params);
}
function on_jsonListener(...params) {
  const eventProp = 'on_json';
  return executeListener.call(this, eventProp, ...params);
}
function on_debugHandler(...params) {
  const handlerProp = 'debug';
  const isEnable = _lodash.default.get(this.manager.config, ['debug', handlerProp], this.manager.config.debug);
  if (isEnable) {
    return executeHandler.call(this, handlerProp, ...params);
  }
}
function on_infoHandler(...params) {
  const handlerProp = 'info';
  const isEnable = _lodash.default.get(this.manager.config, ['debug', handlerProp], this.manager.config.debug);
  if (isEnable) {
    return executeHandler.call(this, handlerProp, ...params);
  }
}
function on_logHandler(...params) {
  const handlerProp = 'log';
  const isEnable = _lodash.default.get(this.manager.config, ['debug', handlerProp], this.manager.config.debug);
  if (isEnable) {
    return executeHandler.call(this, handlerProp, ...params);
  }
}
function on_errorHandler(...params) {
  const handlerProp = 'error';
  const isEnable = _lodash.default.get(this.manager.config, handlerProp, true);
  if (isEnable) {
    return executeHandler.call(this, handlerProp, ...params);
  }
}
function on_warnHandler(...params) {
  const handlerProp = 'warn';
  const isEnable = _lodash.default.get(this.manager.config, handlerProp, true);
  if (isEnable) {
    return executeHandler.call(this, handlerProp, ...params);
  }
}
function addListener(event, listener, type = Type.ON) {
  const eventProp = `on_${event}`;
  const eventListeners = _lodash.default.get(this.manager.listener, eventProp);
  if (!eventListeners) {
    throw new Error(`Event on [${event}] is not supported`);
  }
  if (!_lodash.default.isFunction(listener)) {
    throw new Error(`Event listener one [${event}] is not a function`);
  }
  if (!eventListeners.find(item => item.listener === listener)) {
    eventListeners.push({
      type,
      listener
    });
  }
  return this;
}
function removeListener(event, listener, type = Type.ON) {
  const eventProp = `on_${event}`;
  const eventListeners = _lodash.default.get(this.manager.listener, eventProp);
  if (!eventListeners) {
    throw new Error(`Event on [${event}] is not supported`);
  }
  if (!_lodash.default.isFunction(listener)) {
    throw new Error(`Event listener on [${event}] is not a function`);
  }
  _lodash.default.remove(this.manager.listener[eventProp], {
    type,
    listener
  });
  return this;
}
function addOnceListener(event, listener) {
  addListener.call(this, event, listener, Type.ONCE);
  return this;
}
function removeOnceListener(event, listener) {
  removeListener.call(this, event, listener, Type.ONCE);
  return this;
}