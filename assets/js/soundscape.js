/* 红楼人间 · 太虚声景（三维立体声景引擎）
   原生 Web Audio API，零依赖、零外部素材：
   - 5 段离线录音经 PannerNode(HRTF) 布置于大观园三维音场，双耳渲染；
   - 风 / 水两层程序化噪声经带通与缓慢 LFO 在空间游走，构成环境声景；
   - 听者位置与朝向可由罗盘拖拽，亦可随场景自动转向。
   自动播放策略：AudioContext 必须由用户手势创建 / resume，故提供显式开关。 */
(function () {
  "use strict";

  /* 声源在大观园音场中的坐标（米）。Web Audio 约定：+x 右、+y 上、-z 前。 */
  var LAYOUT = {
    A01: { x: -6.5, y: 0, z: -7.0, place: "花冢 · 葬花", short: "葬花吟" },
    A02: { x: 5.4, y: 0, z: -6.2, place: "荣国府 · 初会", short: "宝黛初会" },
    A03: { x: 8.2, y: 0, z: 4.6, place: "蘅芜苑 · 学诗", short: "香菱学诗" },
    A04: { x: -4.8, y: 0, z: 7.8, place: "秋爽斋 · 诗社", short: "海棠诗社" },
    A05: { x: 0.4, y: 0, z: -12.0, place: "京途 · 进京", short: "黛玉进京" }
  };
  /* 场景 → 听者朝向（弧度，0 = 正北）与主要声源 */
  var SCENE_VIEW = {
    open:    { yaw: 0.00, focus: "A01", ambient: 0.85 },
    choose:  { yaw: 0.62, focus: "A02", ambient: 0.70 },
    journey: { yaw: -0.42, focus: "A04", ambient: 0.90 },
    fate:    { yaw: 3.02, focus: "A05", ambient: 1.00 },
    atlas:   { yaw: 1.55, focus: "A03", ambient: 0.55 },
    media:   { yaw: 0.20, focus: "A01", ambient: 0.40 }
  };

  var ctx = null, master = null, ambientGain = null, noiseNodes = [];
  var sources = {};          /* key -> {audio, panner, gain, def} */
  var defs = null;
  var listener = { x: 0, z: 0, yaw: 0 };
  var playing = null, enabled = false, ambientOn = true, masterVol = 0.85;
  var listeners = [];
  var el = null;             /* 罗盘根容器 */

  function emit() { listeners.forEach(function (f) { try { f(state()); } catch (e) {} }); }
  function state() {
    return {
      enabled: enabled, playing: playing, ambient: ambientOn, master: masterVol,
      listener: { x: listener.x, z: listener.z, yaw: listener.yaw },
      sources: Object.keys(LAYOUT).map(function (k) {
        return { key: k, name: (defs && defs[k] ? defs[k].name : LAYOUT[k].short),
                 short: LAYOUT[k].short, place: LAYOUT[k].place,
                 x: LAYOUT[k].x, z: LAYOUT[k].z };
      })
    };
  }
  function onChange(fn) { if (typeof fn === "function") listeners.push(fn); }

  /* ---------- Web Audio 基础 ---------- */
  function AC() { return window.AudioContext || window.webkitAudioContext; }
  function available() { return !!AC(); }

  function setParam(p, v, t) {
    if (p && typeof p.setValueAtTime === "function") p.setValueAtTime(v, t || (ctx ? ctx.currentTime : 0));
  }
  function applyListener() {
    if (!ctx) return;
    var L = ctx.listener, t = ctx.currentTime;
    var f = [Math.sin(listener.yaw), 0, -Math.cos(listener.yaw)];
    if (L.positionX) {
      setParam(L.positionX, listener.x, t); setParam(L.positionY, 0, t); setParam(L.positionZ, listener.z, t);
      setParam(L.forwardX, f[0], t); setParam(L.forwardY, 0, t); setParam(L.forwardZ, f[2], t);
      setParam(L.upX, 0, t); setParam(L.upY, 1, t); setParam(L.upZ, 0, t);
    } else if (L.setPosition) {
      L.setPosition(listener.x, 0, listener.z);
      L.setOrientation(f[0], 0, f[2], 0, 1, 0);
    }
  }
  function setPannerPos(p, x, y, z) {
    var t = ctx.currentTime;
    if (p.positionX) { setParam(p.positionX, x, t); setParam(p.positionY, y, t); setParam(p.positionZ, z, t); }
    else if (p.setPosition) p.setPosition(x, y, z);
  }
  function makePanner(x, y, z, ref, roll) {
    var p = ctx.createPanner();
    p.panningModel = "HRTF";
    p.distanceModel = "inverse";
    p.refDistance = ref || 2.2;
    p.maxDistance = 60;
    p.rolloffFactor = roll || 1.0;
    p.coneInnerAngle = 360;
    setPannerPos(p, x, y, z);
    return p;
  }

  /* 程序化环境层：棕噪 → 带通 → 3D 声像 → 缓慢 LFO 增益与游走 */
  function noiseBuffer(sec) {
    var n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    var last = 0;
    for (var i = 0; i < n; i++) {
      var w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;      /* 棕噪：低频为主，似风过竹梢 */
      d[i] = last * 3.2;
    }
    return b;
  }
  function makeAmbient() {
    ambientGain = ctx.createGain();
    ambientGain.gain.value = ambientOn ? 0.5 * masterVol : 0;
    ambientGain.connect(master);
    [
      { x: -11, y: 2.4, z: -3, freq: 420, q: 0.7, vol: 0.62, lfo: 0.07, drift: 3.2 },
      { x: 11, y: 0.4, z: 8, freq: 1100, q: 1.6, vol: 0.30, lfo: 0.11, drift: 2.4 }
    ].forEach(function (cfg, i) {
      var src = ctx.createBufferSource();
      src.buffer = noiseBuffer(2.4); src.loop = true;
      var flt = ctx.createBiquadFilter();
      flt.type = "bandpass"; flt.frequency.value = cfg.freq; flt.Q.value = cfg.q;
      var g = ctx.createGain(); g.gain.value = cfg.vol;
      var panner = makePanner(cfg.x, cfg.y, cfg.z, 6, 0.55);
      src.connect(flt); flt.connect(g); g.connect(panner); panner.connect(ambientGain);
      /* 缓慢起伏 */
      var lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = cfg.lfo; lg.gain.value = cfg.vol * 0.45;
      lfo.connect(lg); lg.connect(g.gain); lfo.start();
      src.start();
      noiseNodes.push({ src: src, lfo: lfo, panner: panner, cfg: cfg, phase: i * 1.7 });
    });
  }
  function driftAmbient() {
    if (!ctx || !noiseNodes.length) return;
    var t = ctx.currentTime;
    noiseNodes.forEach(function (n) {
      var c = n.cfg;
      setPannerPos(n.panner,
        c.x + Math.sin(t * 0.09 + n.phase) * c.drift,
        c.y,
        c.z + Math.cos(t * 0.07 + n.phase) * c.drift);
    });
  }

  /* ---------- 声源 ---------- */
  function buildSources() {
    Object.keys(LAYOUT).forEach(function (k) {
      if (!defs || !defs[k]) return;
      var a = new Audio();
      a.src = defs[k].file; a.preload = "none"; a.crossOrigin = "anonymous";
      a.loop = false;
      var src = ctx.createMediaElementSource(a);
      var panner = makePanner(LAYOUT[k].x, LAYOUT[k].y, LAYOUT[k].z, 3.0, 0.9);
      var g = ctx.createGain(); g.gain.value = 1;
      src.connect(panner); panner.connect(g); g.connect(master);
      a.addEventListener("ended", function () {
        if (playing === k) { playing = null; emit(); }
      });
      sources[k] = { audio: a, node: src, panner: panner, gain: g, def: defs[k] };
    });
  }

  function enable(audioDefs) {
    if (enabled) { if (ctx && ctx.state === "suspended") ctx.resume(); return Promise.resolve(true); }
    if (!available()) return Promise.resolve(false);
    defs = audioDefs || defs;
    if (!defs) return Promise.resolve(false);
    try { ctx = new (AC())(); } catch (e) { return Promise.resolve(false); }
    master = ctx.createGain(); master.gain.value = masterVol; master.connect(ctx.destination);
    makeAmbient();
    buildSources();
    applyListener();
    enabled = true;
    if (!el) renderCompass();
    startDrift();
    emit();
    var p = ctx.state === "suspended" && ctx.resume ? ctx.resume() : Promise.resolve();
    return Promise.resolve(p).then(function () { return true; }).catch(function () { return true; });
  }
  function disable() {
    stop();
    Object.keys(sources).forEach(function (k) {
      try { sources[k].audio.pause(); sources[k].audio.removeAttribute("src"); sources[k].audio.load(); } catch (e) {}
    });
    noiseNodes.forEach(function (n) { try { n.src.stop(); n.lfo.stop(); } catch (e) {} });
    noiseNodes = []; sources = {};
    if (ctx) { try { ctx.close(); } catch (e) {} }
    ctx = null; enabled = false;
    stopDrift();
    emit();
  }
  function toggle(audioDefs) { return enabled ? (disable(), Promise.resolve(false)) : enable(audioDefs); }

  function play(key) {
    if (!enabled || !sources[key]) return false;
    stop();
    var s = sources[key];
    try {
      var p = s.audio.play();
      if (p && p.catch) p.catch(function () { toastHint("浏览器阻止了播放，请再点一次声景开关"); });
    } catch (e) { return false; }
    playing = key;
    /* 听者朝向该声源，营造「循声望去」 */
    focus(key);
    emit();
    return true;
  }
  function stop() {
    if (playing && sources[playing]) { try { sources[playing].audio.pause(); sources[playing].audio.currentTime = 0; } catch (e) {} }
    playing = null; emit();
  }
  function focus(key) {
    var L = LAYOUT[key]; if (!L) return;
    listener.yaw = Math.atan2(L.x - listener.x, -(L.z - listener.z));
    applyListener(); emit();
  }
  function setScene(name) {
    var v = SCENE_VIEW[name]; if (!v || !enabled) { if (v) { listener.yaw = v.yaw; applyListener(); } return; }
    listener.yaw = v.yaw;
    applyListener();
    if (ambientGain) ambientGain.gain.setTargetAtTime((ambientOn ? 0.5 * v.ambient : 0) * masterVol, ctx.currentTime, 0.8);
    emit();
  }
  function setListener(x, z, yaw) {
    listener.x = Math.max(-13, Math.min(13, x));
    listener.z = Math.max(-13, Math.min(13, z));
    if (typeof yaw === "number") listener.yaw = yaw;
    applyListener(); emit();
  }
  function setAmbient(on) {
    ambientOn = !!on;
    if (ambientGain && ctx) ambientGain.gain.setTargetAtTime(on ? 0.5 * masterVol : 0, ctx.currentTime, 0.25);
    emit();
  }
  function setMaster(v) {
    masterVol = Math.max(0, Math.min(1, v));
    if (master && ctx) master.gain.setTargetAtTime(masterVol, ctx.currentTime, 0.08);
    if (ambientGain && ctx) ambientGain.gain.setTargetAtTime((ambientOn ? 0.5 : 0) * masterVol, ctx.currentTime, 0.08);
    emit();
  }

  var driftTimer = null;
  function startDrift() { if (!driftTimer) driftTimer = setInterval(driftAmbient, 220); }
  function stopDrift() { if (driftTimer) { clearInterval(driftTimer); driftTimer = null; } }
  function toastHint(msg) {
    var t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg; t.classList.add("show");
    clearTimeout(t._ssTm); t._ssTm = setTimeout(function () { t.classList.remove("show"); }, 2600);
  }

  /* ---------- 声景罗盘（俯视 SVG） ---------- */
  var SCALE = 9.2, CX = 150, CY = 150;
  function px(x) { return CX + x * SCALE; }
  function pz(z) { return CY + z * SCALE; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function compassHTML(st) {
    var src = st.sources.map(function (s) {
      var on = st.playing === s.key;
      return '<g class="ss-src' + (on ? " on" : "") + '" data-key="' + s.key + '" transform="translate(' + px(s.x).toFixed(1) + ',' + pz(s.z).toFixed(1) + ')">' +
        (on ? '<circle class="ss-pulse" r="15"/>' : "") +
        '<circle class="ss-dot" r="6.5"/><text class="ss-label" y="-12">' + esc(s.short) + '</text>' +
        '<title>' + esc(s.name) + ' · ' + esc(s.place) + '</title></g>';
    }).join("");
    var yawDeg = listener.yaw * 180 / Math.PI;
    return '<div class="ss-head"><b>太虚声景</b><span>三维音场 · HRTF · 可拖</span><button id="ss-close" aria-label="收起声景罗盘">×</button></div>' +
      '<svg id="ss-svg" viewBox="0 0 300 300" role="img" aria-label="大观园三维声场俯视罗盘，可拖拽听者">' +
      '<defs><radialGradient id="ss-glow"><stop offset="0" stop-color="#ac783a" stop-opacity=".20"/><stop offset="1" stop-color="#ac783a" stop-opacity="0"/></radialGradient></defs>' +
      '<circle cx="150" cy="150" r="140" class="ss-outer"/><circle cx="150" cy="150" r="140" fill="url(#ss-glow)"/>' +
      '<circle cx="150" cy="150" r="92" class="ss-ring"/><circle cx="150" cy="150" r="46" class="ss-ring"/>' +
      '<path d="M150 10 V290 M10 150 H290" class="ss-axis"/>' +
      '<text class="ss-dir" x="150" y="22">北</text><text class="ss-dir" x="282" y="154">東</text>' +
      '<text class="ss-dir" x="150" y="292">南</text><text class="ss-dir" x="18" y="154">西</text>' +
      '<g id="ss-cone" transform="rotate(' + yawDeg.toFixed(1) + ' 150 150)">' +
      '<path d="M150 150 L126 92 A62 62 0 0 1 174 92 Z" class="ss-cone"/><path d="M150 150 V88" class="ss-needle"/></g>' +
      src +
      '<g id="ss-ear" transform="translate(' + px(st.listener.x).toFixed(1) + ',' + pz(st.listener.z).toFixed(1) + ')">' +
      '<circle r="10" class="ss-ear-ring"/><circle r="4" class="ss-ear-dot"/><text class="ss-ear-label" y="22">我</text></g>' +
      '</svg>' +
      '<div class="ss-readout"><span id="ss-pos">听者 (0.0, 0.0)</span><span id="ss-dir-read">朝向 北</span></div>' +
      '<div class="ss-controls">' +
      '<label>音量 <input type="range" id="ss-vol" min="0" max="1" step="0.05" value="' + st.master + '"></label>' +
      '<label><input type="checkbox" id="ss-amb"' + (st.ambient ? " checked" : "") + '> 风竹水声</label>' +
      '<button class="chip" id="ss-stop">止声</button></div>' +
      '<div class="ss-foot">点声源循声而听 · 拖「我」移步换景 · 点空白转向 · 拖题签可移罗盘</div>';
  }
  function dirName(yaw) {
    var d = (yaw * 180 / Math.PI + 360) % 360;
    var names = ["北", "东北", "東", "东南", "南", "西南", "西", "西北"];
    return names[Math.round(d / 45) % 8];
  }
  function paint(st) {
    if (!el) return;
    var svg = document.getElementById("ss-svg");
    if (!svg) { el.innerHTML = compassHTML(st); bindCompass(); return; }
    var cone = document.getElementById("ss-cone");
    if (cone) cone.setAttribute("transform", "rotate(" + (st.listener.yaw * 180 / Math.PI).toFixed(1) + " 150 150)");
    var ear = document.getElementById("ss-ear");
    if (ear) ear.setAttribute("transform", "translate(" + px(st.listener.x).toFixed(1) + "," + pz(st.listener.z).toFixed(1) + ")");
    Array.prototype.forEach.call(svg.querySelectorAll(".ss-src"), function (g) {
      g.classList.toggle("on", g.getAttribute("data-key") === st.playing);
      var pulse = g.querySelector(".ss-pulse");
      if (g.classList.contains("on") && !pulse) {
        var c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        c.setAttribute("class", "ss-pulse"); c.setAttribute("r", "15");
        g.insertBefore(c, g.firstChild);
      } else if (!g.classList.contains("on") && pulse) pulse.remove();
    });
    var pos = document.getElementById("ss-pos");
    if (pos) pos.textContent = "听者 (" + st.listener.x.toFixed(1) + ", " + st.listener.z.toFixed(1) + ")";
    var dr = document.getElementById("ss-dir-read");
    if (dr) dr.textContent = "朝向 " + dirName(st.listener.yaw);
    var btn = document.getElementById("ss-toggle");
    if (btn) btn.classList.toggle("on", st.enabled);
  }
  function renderCompass() {
    el = document.getElementById("soundscape");
    if (!el) return;
    el.innerHTML = compassHTML(state());
    bindCompass();
  }
  function bindCompass() {
    var svg = document.getElementById("ss-svg"); if (!svg) return;
    var dragging = false;
    function point(evt) {
      var r = svg.getBoundingClientRect();
      return { x: ((evt.clientX - r.left) / r.width) * 300, y: ((evt.clientY - r.top) / r.height) * 300 };
    }
    svg.addEventListener("pointerdown", function (e) {
      var g = e.target.closest ? e.target.closest(".ss-src") : null;
      if (g) { play(g.getAttribute("data-key")); return; }
      var p = point(e);
      if (Math.abs(p.x - px(listener.x)) < 16 && Math.abs(p.y - pz(listener.z)) < 16) {
        dragging = true;
        try { svg.setPointerCapture(e.pointerId); } catch (err) {}
        return;
      }
      /* 点空白：朝向该点 */
      var dx = p.x - px(listener.x), dy = p.y - pz(listener.z);
      setListener(listener.x, listener.z, Math.atan2(dx, -dy));
    });
    svg.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      var p = point(e);
      setListener((p.x - CX) / SCALE, (p.y - CY) / SCALE);
    });
    svg.addEventListener("pointerup", function () { dragging = false; });
    svg.addEventListener("pointercancel", function () { dragging = false; });
    var vol = document.getElementById("ss-vol");
    if (vol) vol.addEventListener("input", function (e) { setMaster(parseFloat(e.target.value)); });
    var amb = document.getElementById("ss-amb");
    if (amb) amb.addEventListener("change", function (e) { setAmbient(e.target.checked); });
    var stopBtn = document.getElementById("ss-stop");
    if (stopBtn) stopBtn.addEventListener("click", stop);
    var close = document.getElementById("ss-close");
    if (close) close.addEventListener("click", function (e) { e.stopPropagation(); el.classList.add("collapsed"); });
    var head = el && el.querySelector(".ss-head");
    if (head) {
      head.addEventListener("click", function () { el.classList.remove("collapsed"); });
      /* 罗盘可拖动：避免固定浮层长期遮住正文 */
      var drag = null;
      head.addEventListener("pointerdown", function (e) {
        if (e.target.tagName === "BUTTON") return;
        drag = { x: e.clientX, y: e.clientY, left: el.offsetLeft, top: el.offsetTop };
        el.style.left = el.offsetLeft + "px"; el.style.top = el.offsetTop + "px";
        el.style.right = "auto"; el.style.bottom = "auto";
        try { head.setPointerCapture(e.pointerId); } catch (err) {}
      });
      head.addEventListener("pointermove", function (e) {
        if (!drag) return;
        /* 约束在视口内，避免罗盘被拖出屏幕后无法操作 */
        var maxL = Math.max(0, window.innerWidth - el.offsetWidth - 10);
        var maxT = Math.max(0, window.innerHeight - el.offsetHeight - 10);
        el.style.left = Math.max(0, Math.min(maxL, drag.left + e.clientX - drag.x)) + "px";
        el.style.top = Math.max(0, Math.min(maxT, drag.top + e.clientY - drag.y)) + "px";
      });
      head.addEventListener("pointerup", function () { drag = null; });
      head.addEventListener("pointercancel", function () { drag = null; });
    }
    if (!window._ssResizeBound) {
      window._ssResizeBound = true;
      window.addEventListener("resize", function () {
        if (!el || !el.style.left) return;
        var maxL = Math.max(0, window.innerWidth - el.offsetWidth - 10);
        var maxT = Math.max(0, window.innerHeight - el.offsetHeight - 10);
        el.style.left = Math.max(0, Math.min(maxL, parseFloat(el.style.left) || 0)) + "px";
        el.style.top = Math.max(0, Math.min(maxT, parseFloat(el.style.top) || 0)) + "px";
      });
    }
  }
  function openCompass() {
    if (!el) renderCompass();
    if (el) { el.classList.remove("collapsed"); el.classList.remove("hidden"); }
  }

  onChange(paint);

  window.HLSoundscape = {
    available: available, enabled: function () { return enabled; },
    enable: enable, disable: disable, toggle: toggle,
    play: play, stop: stop, focus: focus, setScene: setScene,
    setListener: setListener, setAmbient: setAmbient, setMaster: setMaster,
    state: state, onChange: onChange, openCompass: openCompass,
    layout: LAYOUT
  };
})();
