/*
 * Ported from Claude Desktop 7.37095.0 (ion-dist.asar c2719cf1b-BsXEVHH6.js, `Is`): the script
 * that runs inside a Client module frame. It strips WebRTC, WebGPU, WebNN and WebGL, loads the
 * plugin's files through an import map, and speaks the frame protocol over a MessageChannel.
 * Kept byte for byte: the frame's CSP pins its hash.
 */
export const CLIENT_BOOT_SCRIPT = String.raw`(function () {
  'use strict';
  delete window.RTCPeerConnection;
  delete window.webkitRTCPeerConnection;
  if ('RTCPeerConnection' in window || 'webkitRTCPeerConnection' in window) {
    throw new Error('the frame kept WebRTC');
  }
  delete Navigator.prototype.gpu;
  delete Navigator.prototype.ml;
  if ('gpu' in navigator || 'ml' in navigator) {
    throw new Error('the frame kept WebGPU or WebNN');
  }
  var apply = Reflect.apply;
  var textOf = String;
  function allowlistContexts(proto) {
    var own = proto.getContext;
    var allowed = {
      getContext(name) {
        if (arguments.length > 0) {
          var text = textOf(name);
          if (text !== '2d' && text !== 'bitmaprenderer') return null;
          arguments[0] = text;
        }
        return apply(own, this, arguments);
      },
    }.getContext;
    Object.defineProperty(proto, 'getContext', { value: allowed });
    if (proto.getContext !== allowed) throw new Error('the frame kept WebGL');
  }
  allowlistContexts(HTMLCanvasElement.prototype);
  if ('OffscreenCanvas' in window) allowlistContexts(OffscreenCanvas.prototype);
  var bootElement = document.getElementById('boot');
  var boot = JSON.parse(bootElement.textContent);
  var ownTag = document.currentScript;
  bootElement.remove();
  if (ownTag) ownTag.remove();
  var parent = window.parent;
  var MAX_FAULT_CHARS = 500;
  function messageOf(error) {
    var text = error && error.message ? error.message : String(error);
    return String(text).slice(0, MAX_FAULT_CHARS);
  }
  function freezeDeep(value) {
    if (value === null || typeof value !== 'object' || Object.isFrozen(value)) {
      return value;
    }
    Object.freeze(value);
    var keys = Object.keys(value);
    for (var i = 0; i < keys.length; i++) freezeDeep(value[keys[i]]);
    return value;
  }
  function onPort(ev) {
    if (ev.source !== parent) return;
    var m = ev.data;
    if (!m || m.type !== 'port' || m.handshake !== boot.handshake) return;
    var port = ev.ports && ev.ports[0];
    if (!port) return;
    window.removeEventListener('message', onPort);
    start(port);
  }
  window.addEventListener('message', onPort);
  parent.postMessage({ type: 'ready', handshake: boot.handshake }, '*');

  function start(port) {
    var driver = null;
    var loaded = Object.create(null);
    var timerCounter = 0;
    function send(message) { port.postMessage(message); }
    var host = Object.freeze({
      schedule: function (id) { send({ type: 'schedule', id: id }); },
      post: function (id, text) { send({ type: 'post', id: id, text: text }); },
      startTimer: function (id, ms) {
        var timer = ++timerCounter;
        send({ type: 'startTimer', id: id, timer: timer, ms: ms });
        return timer;
      },
      stopTimer: function (id, timer) {
        send({ type: 'stopTimer', id: id, timer: timer });
      },
    });
    function call(id, kind, payload) {
      driver.stage(id, kind,
        payload === undefined ? undefined : freezeDeep(payload));
      return globalThis.__surface__.run();
    }
    function listens(id) {
      return {
        pointer: driver.hasListener(id, 'pointer'),
        key: driver.hasListener(id, 'key'),
        focus: typeof driver.setWindowFocused === 'function',
        motion: typeof driver.setMotionReduced === 'function',
        beneath: typeof driver.setBeneath === 'function',
      };
    }
    function tell(method, id, fact) {
      if (typeof driver[method] !== 'function') return;
      driver[method](id, fact === true);
    }
    function componentOf(path) {
      var served = Object.prototype.hasOwnProperty.call(loaded, path)
        ? loaded[path]
        : undefined;
      if (!served) {
        throw new Error(
          'the plugin serves no surface module "' + path + '"');
      }
      var name = served.component;
      var fn = Object.prototype.hasOwnProperty.call(served.exports, name)
        ? served.exports[name]
        : undefined;
      if (typeof fn !== 'function') {
        throw new Error('the surface module "' + path +
          '" exports no function "' + name + '"');
      }
      return fn;
    }
    function handle(m) {
      if (!m || typeof m.type !== 'string' || typeof m.id !== 'number') return;
      try {
        switch (m.type) {
          case 'mount':
            driver.mount(m.id, componentOf(m.module), freezeDeep(m.props));
            driver.resize(m.id, m.columns | 0, m.rows | 0);
            tell('setWindowFocused', m.id, m.isWindowFocused);
            tell('setMotionReduced', m.id, m.isMotionReduced);
            break;
          case 'setWindowFocused':
            tell(m.type, m.id, m.isFocused);
            break;
          case 'setMotionReduced':
            tell(m.type, m.id, m.isReduced);
            break;
          case 'setProps':
            driver.setProps(m.id, freezeDeep(m.props));
            break;
          case 'resize':
            driver.resize(m.id, m.columns | 0, m.rows | 0);
            break;
          case 'render': {
            var text = call(m.id, 'render');
            if (typeof text !== 'string') {
              throw new Error('the module returned no tree');
            }
            send({ type: 'rendered', id: m.id, text: text,
              listens: listens(m.id) });
            break;
          }
          case 'pointer':
            call(m.id, 'pointer', m.event);
            break;
          case 'key':
            call(m.id, 'key', m.event);
            break;
          case 'tick':
            call(m.id, 'tick', m.timer);
            break;
          case 'held':
            call(m.id, 'held', { handle: m.held, event: m.event });
            break;
          case 'dropHeld':
            driver.dropHeld(m.id, freezeDeep(m.handles));
            break;
          case 'setBeneath':
            if (typeof driver.setBeneath === 'function') {
              driver.setBeneath(m.id, freezeDeep(m.beneath));
            }
            break;
          case 'unmount':
            driver.unmount(m.id);
            break;
          default:
            break;
        }
      } catch (error) {
        send({ type: 'fault', id: m.id, during: m.type,
          message: messageOf(error) });
      }
    }
    (async function load() {
      try {
        var imports = {};
        for (var i = 0; i < boot.module.files.length; i++) {
          var file = boot.module.files[i];
          imports[file.key] = URL.createObjectURL(
            new Blob([file.source], { type: 'text/javascript' }));
        }
        var map = document.createElement('script');
        map.type = 'importmap';
        map.textContent = JSON.stringify({ imports: imports });
        document.head.appendChild(map);
        map.remove();
        var importFrom = await new Promise(function (resolve) {
          var loader = document.createElement('script');
          window.__clientImport__ = function (importer) {
            delete window.__clientImport__;
            loader.remove();
            resolve(importer);
          };
          loader.type = 'module';
          loader.textContent =
            '__clientImport__(function (name) { return import(name); });';
          document.head.appendChild(loader);
        });
        var runtime = await importFrom(boot.module.runtime);
        globalThis.h = runtime.h;
        globalThis.Fragment = runtime.Fragment;
        driver = runtime.install(host, freezeDeep(boot.module.limits));
        for (var j = 0; j < boot.module.modules.length; j++) {
          var served = boot.module.modules[j];
          loaded[served.module] = {
            exports: await importFrom(served.entry),
            component: served.component,
          };
        }
        port.onmessage = function (ev) { handle(ev.data); };
        send({ type: 'loaded' });
      } catch (error) {
        send({ type: 'failed', message: messageOf(error) });
      }
    })();
  }
})();`;
