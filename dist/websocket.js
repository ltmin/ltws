"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.connectAsync = exports.connect = exports.ReadyState = void 0;
var _lodash = _interopRequireDefault(require("lodash"));
var _ws = _interopRequireDefault(require("ws"));
var _bluebird = _interopRequireDefault(require("bluebird"));
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
const ReadyState = exports.ReadyState = {
  CONNECTING: _ws.default.CONNECTING,
  OPEN: _ws.default.OPEN,
  CLOSING: _ws.default.CLOSING,
  CLOSED: _ws.default.CLOSED
};
const onOpen = manager => async _raw => {
  clearTimeout(manager.connCreatingTimeoutScheduler);
  manager.connReadyCount++;
  manager.connRetries = 0;
  if (manager.config.pingInterval !== -1) {
    manager.pingScheduler = setInterval(() => {
      if (manager.pingTimeoutScheduler) {
        return;
      }
      if (!manager.ws) {
        manager.out_error('[ping-scheduler] no ws to ping');
        return;
      }
      if (manager.ws.readyState === _ws.default.OPEN) {
        manager.out_debug('[ping-scheduler] sending ping');
        if (manager.pingTimeoutScheduler === null) {
          manager.pingTimeoutScheduler = setTimeout(() => onClose(manager)('PingTimeout'), manager.config.pingTimeout);
        }
        manager.ws.ping();
      } else {
        manager.out_warn('[ping-scheduler] readyState failed', manager.ws.readyState);
      }
    }, manager.config.pingInterval);
  } else {
    manager.out_info('[ping-scheduler] disabled');
  }
  if (manager.connReadyCount > 1 && manager.config.useReconnectEvent) {
    manager.out_debug('[on-open] socket re-connected', manager.config.useReconnectEvent);
    await manager.on_reconnect(_raw);
  } else {
    manager.out_debug('[on-open] socket connected', manager.connReadyCount);
    await manager.on_connect(_raw);
  }
};
const onPing = manager => async _raw => {
  manager.out_debug('[on-ping] received');
  const results = await manager.on_ping(_raw);
  if (!_lodash.default.includes(results, false)) {
    if (manager.ws) {
      manager.out_debug('[on-ping] sending pong');
      manager.ws.pong();
    } else {
      manager.out_debug('[on-ping] no ws to pong');
    }
  } else {
    manager.out_debug('[on-ping] sending ignored');
  }
};
const onPong = manager => async _raw => {
  manager.out_debug('[on-pong] received');
  clearTimeout(manager.pingTimeoutScheduler);
  manager.pingTimeoutScheduler = null;
  await manager.on_pong(_raw);
};
const checkAndReconnect = async (manager, closeCode) => {
  if (manager.reconnectScheluder) {
    return;
  }
  if (manager.autoReconnect && (manager.config.maxRetries === Number.MAX_SAFE_INTEGER || manager.connRetries < manager.config.maxRetries)) {
    manager.connRetries++;
    manager.reconnectScheluder = setTimeout(async () => {
      manager.reconnectScheluder = null;
      manager.out_debug('[on-close] socket delay re-connect', manager.config.reconnectDelay);
      await manager.on_reconnecting(closeCode, manager.connRetries);
      reconnect(manager);
    }, manager.config.reconnectDelay);
  } else {
    await manager.on_disconnect(closeCode);
  }
};
const onClose = manager => async closeCode => {
  if (!manager.connReadyCount) {
    closeCode = closeCode || 'ConnectError';
  }
  manager.out_info('[on-close] socket closed', closeCode);
  destroy(manager, closeCode);
  const results = await manager.on_disconnecting(closeCode);
  if (_lodash.default.includes(results, false)) {
    manager.out_warn('[on-close] abort re-connect', _lodash.default.get(manager, 'ws.readyState', null));
    await manager.on_disconnect(closeCode);
    return;
  }
  await checkAndReconnect(manager, closeCode);
};
const onMessage = manager => async _raw => {
  manager.out_debug('[on-message] received');
  await manager.on_message(_raw);
};
const onJson = manager => async _raw => {
  manager.out_debug('[on-json] received');
  try {
    const json = JSON.parse(_raw);
    await manager.on_json(json, _raw);
  } catch (err) {
    await manager.on_json(null, _raw);
  }
};
const onError = manager => async _raw => {
  manager.out_debug('[on-error] error thrown', _raw);
  await manager.on_error(_raw);
};
const onUnexpectedResponse = manager => async _raw => {
  manager.out_debug('[on-unexpected-response] error thrown', _raw);
  await manager.on_error(_raw);
};
const destroy = (manager, reason) => {
  clearInterval(manager.pingScheduler);
  clearTimeout(manager.pingTimeoutScheduler);
  clearTimeout(manager.connCreatingTimeoutScheduler);
  manager.pingTimeoutScheduler = null;
  if (manager.ws) {
    const ws = manager.ws;

    // Late errors on a socket we no longer track must not crash the process.
    ws.removeAllListeners();
    ws.on('error', _lodash.default.noop);
    if (ws.readyState === _ws.default.OPEN) {
      ws.close();
    } else if (ws.readyState === _ws.default.CONNECTING) {
      ws.terminate();
    }
  }
  manager.ws = null;
  manager.destroyReason = reason;
};
const bindListeners = manager => {
  manager.ws.on('open', onOpen(manager));
  manager.ws.on('close', onClose(manager));
  manager.ws.on('ping', onPing(manager));
  manager.ws.on('pong', onPong(manager));
  manager.ws.on('message', onMessage(manager));
  manager.ws.on('message', onJson(manager));
  manager.ws.on('error', onError(manager));
  manager.ws.on('unexpected-response', onUnexpectedResponse(manager));
};
const reconnect = manager => {
  manager.connCreatingTimeoutScheduler = setTimeout(async () => {
    destroy(manager, 'ReconnectTimeout');
    manager.out_warn('[reconnect] timeout');
    if (manager.connRetries < manager.config.maxRetries) {
      manager.connRetries++;
      await manager.on_reconnecting('ReconnectTimeout', manager.connRetries);
      connect(manager);
    } else {
      await manager.on_disconnect('ReconnectTimeout');
    }
  }, manager.config.reconnectTimeout);
  manager.ws = new _ws.default(manager.origin, manager.baseConfig);
  bindListeners(manager);
};
const connect = manager => {
  manager.connCreatingTimeoutScheduler = setTimeout(async () => {
    destroy(manager, 'ConnectTimeout');
    manager.out_warn('[connect] timeout');
    await manager.on_connectError('ConnectTimeout');
    await checkAndReconnect(manager, 'ConnectTimeout');
  }, manager.config.connectTimeout);
  manager.ws = new _ws.default(manager.origin, manager.baseConfig);
  bindListeners(manager);
};
exports.connect = connect;
const connectAsync = manager => {
  return new _bluebird.default((resolve, reject) => {
    const doResolve = () => {
      clearTimeout(manager.connCreatingTimeoutScheduler);
      manager.ws && manager.ws.off('open', doResolve);
      manager.ws && manager.ws.off('close', doReject);
      resolve();
    };
    const doReject = reason => {
      clearTimeout(manager.connCreatingTimeoutScheduler);
      manager.ws && manager.ws.off('open', doResolve);
      manager.ws && manager.ws.off('close', doReject);
      reject(reason);
    };
    manager.connCreatingTimeoutScheduler = setTimeout(async () => {
      destroy(manager, 'ConnectTimeout');
      manager.out_warn('[connect] timeout');
      doReject('ConnectTimeout');
    }, manager.config.connectTimeout);
    manager.ws = new _ws.default(manager.origin, manager.baseConfig);
    manager.ws.on('open', () => doResolve());
    manager.ws.on('close', reason => doReject(reason));
    bindListeners(manager);
  });
};
exports.connectAsync = connectAsync;