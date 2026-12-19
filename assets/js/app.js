/* 红楼人间 · 穿越体验 —— 主逻辑（原生 JS，零依赖、可离线）
   数据：assets/data/world.json + characters.json；图版/剧照/音频均来自离线成果包。 */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  var CN = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
  function cnNum(n) { return n <= 10 ? CN[n] : String(n); }
  function fmt(n) { return Number(n || 0).toLocaleString("zh-CN"); }

  /* 体验性命格标签（非考据结论，已在页面标注） */
  var TEMPER = {
    "HLM-P001": "情", "HLM-P006": "痴", "HLM-P017": "时", "HLM-P019": "贵",
    "HLM-P029": "敏", "HLM-P023": "豪", "HLM-P050": "洁", "HLM-P040": "柔",
    "HLM-P020": "悟", "HLM-P010": "谋", "HLM-P015": "幸", "HLM-P025": "静", "HLM-P016": "幻"
  };

  var S = {
    world: null, chars: [], char: null, idx: 0,
    choices: {}, script: "simp", theme: "night", motion: true, petals: true,
    rate: 0.9, audio: null, audioEl: null, atlasFocus: null, atlasProof: false,
    spoke: null
  };
  var SCENES = ["open", "choose", "journey", "fate", "atlas", "media"];

  /* ---------------- 工具 ---------------- */
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(t._tm); t._tm = setTimeout(function () { t.classList.remove("show"); }, 2600);
  }
  function openModal(title, html) {
    var root = $("#modalRoot");
    root.innerHTML = '<div class="modal-overlay"><div class="modal-card" role="dialog" aria-modal="true">' +
      '<div class="modal-head"><h3>' + esc(title) + '</h3><button class="modal-close" aria-label="关闭">×</button></div>' +
      '<div class="modal-body">' + html + '</div></div></div>';
    var close = function () { root.innerHTML = ""; document.removeEventListener("keydown", onKey); };
    var onKey = function (e) { if (e.key === "Escape") close(); };
    $(".modal-close", root).addEventListener("click", close);
    $(".modal-overlay", root).addEventListener("click", function (e) { if (e.target === this) close(); });
    document.addEventListener("keydown", onKey);
    return close;
  }
  function fetchJSON(p) {
    return fetch(p).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status + " · " + p);
      return r.json();
    });
  }
  function scriptText(s) {
    if (!s) return "";
    return S.script === "raw" ? s : s.replace(/．/g, "。");
  }
  function stopAudio() {
    if (S.audioEl) { try { S.audioEl.pause(); } catch (e) {} S.audioEl.currentTime = 0; S.audioEl = null; }
    if (S.spoke) { try { speechSynthesis.cancel(); } catch (e) {} S.spoke = null; }
  }
  function activeScene() {
    var a = $(".scene.active");
    return a ? a.id.replace("scene-", "") : "open";
  }
  function audioKey(file) {
    var a = S.world && S.world.audio;
    if (!a) return null;
    var ks = Object.keys(a).filter(function (x) { return a[x].file === file; });
    return ks.length ? ks[0] : null;
  }
  function toggleSoundscape() {
    var SS = window.HLSoundscape;
    if (!SS) return;
    if (!SS.available()) { toast("此浏览器不支持 Web Audio 三维声景"); return; }
    var box = $("#soundscape"), btn = $("#ss-toggle");
    if (SS.enabled()) {
      SS.disable();
      box.classList.add("hidden"); box.classList.remove("collapsed");
      btn.classList.remove("on"); btn.setAttribute("aria-pressed", "false");
      toast("太虚声景已收");
    } else {
      ensureSoundscape().then(function (ok) {
        if (ok) toast("太虚声景已启 · 点罗盘声源循声而听");
        else toast("声景未能开启，请检查浏览器音频设置");
      });
    }
  }
  function ensureSoundscape() {
    var SS = window.HLSoundscape;
    if (!SS) return Promise.resolve(false);
    if (SS.enabled()) return Promise.resolve(true);
    return SS.enable(S.world.audio).then(function (ok) {
      if (ok) {
        SS.openCompass(); SS.setScene(activeScene());
        var btn = $("#ss-toggle");
        btn.classList.add("on"); btn.setAttribute("aria-pressed", "true");
      }
      return ok;
    });
  }
  function speakText(t) {
    if (!("speechSynthesis" in window)) { toast("此浏览器不支持朗读"); return; }
    if (S.spoke) { try { speechSynthesis.cancel(); } catch (e) {} S.spoke = null; $("#btn-speak").classList.remove("on"); return; }
    var u = new SpeechSynthesisUtterance(String(t).slice(0, 600));
    u.lang = "zh-CN"; u.rate = S.rate; u.pitch = 0.95;
    u.onend = function () { S.spoke = null; $("#btn-speak") && $("#btn-speak").classList.remove("on"); };
    S.spoke = u; $("#btn-speak") && $("#btn-speak").classList.add("on");
    speechSynthesis.speak(u);
  }

  /* ---------------- 路由 ---------------- */
  function go(name, param) {
    stopAudio();
    var hash = name === "open" ? "#/" : "#/" + name + (param ? "/" + param : "");
    if (location.hash === hash) routeChange(); else location.hash = hash;
  }
  function routeChange() {
    var parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
    var name = SCENES.indexOf(parts[0]) >= 0 ? parts[0] : "open";
    if (name === "journey" && parts[1]) {
      var c = S.chars.find(function (x) { return x.id === parts[1]; });
      if (c && S.char !== c) { S.char = c; S.idx = 0; S.choices = {}; }
      if (parts[2] && S.char) S.idx = Math.max(0, Math.min(S.char.path.length - 1, parseInt(parts[2], 10) || 0));
      renderJourney();
    }
    if (name === "fate" && !S.char) name = "choose";
    if (name === "fate") renderFate();
    SCENES.forEach(function (n) { $("#scene-" + n).classList.toggle("active", n === name); });
    $$("#topnav button").forEach(function (b) { b.classList.toggle("on", b.dataset.go === name); });
    var titles = { open: "红楼人间 · 穿越 · 大观园人物命途", choose: "入梦择身 · 红楼人间",
      journey: (S.char ? S.char.name : "") + " · 命途长卷 · 红楼人间", fate: "命册 · 红楼人间",
      atlas: "关系图谱 · 红楼人间", media: "听书观剧 · 红楼人间" };
    document.title = titles[name] || titles.open;
    if (name === "atlas") setTimeout(function () { renderAtlas(); }, 40);
    var prog = $("#route-progress i");
    if (prog) prog.style.width = ((SCENES.indexOf(name) + 1) / SCENES.length * 100).toFixed(2) + "%";
    if (window.HLSoundscape) window.HLSoundscape.setScene(name);
  }

  /* ---------------- 入梦 ---------------- */
  function renderOpenFacts() {
    var w = S.world, s = w.summary;
    var items = [
      [fmt(w.nodes.length), "人物"],
      [fmt(w.edges.length), "关系记录"],
      [fmt(w.audio ? Object.keys(w.audio).length : 0), "可听录音"],
      [fmt(w.chapters.length), "回目"]
    ];
    $("#open-facts").innerHTML = items.map(function (x) {
      return "<div><b>" + x[0] + "</b><small>" + x[1] + "</small></div>";
    }).join("");
  }

  /* ---------------- 择身 ---------------- */
  function renderChoose(q) {
    q = (q || "").trim().toLowerCase();
    var list = S.chars.filter(function (c) {
      if (!q) return true;
      return (c.name + c.aliases.join("") + c.house + c.role).toLowerCase().indexOf(q) >= 0;
    });
    var grid = $("#role-grid");
    if (!list.length) { grid.innerHTML = '<div class="empty">未检出此人，换个名号试试</div>'; return; }
    grid.innerHTML = list.map(function (c, i) {
      return '<button class="role-card" data-id="' + c.id + '" style="animation-delay:' + (i * 45) + 'ms" aria-label="进入' + esc(c.name) + '的人生">' +
        '<div class="rc-img">' + (c.image ? '<img src="' + c.image + '" alt="' + esc(c.name) + '剧照" loading="lazy">' : "") +
        '<span class="rc-name">' + esc(c.name) + '</span><span class="rc-tag">' + (TEMPER[c.id] || "梦") + '</span></div>' +
        '<div class="rc-body"><div class="rc-brief">' + esc(c.brief || "此身在资料中暂无专题简介。") + '</div>' +
        '<div class="rc-stats"><span>可考 <b>' + c.stats.chapters + '</b> 回</span><span>句证 <b>' + c.stats.scenes + '</b></span>' +
        '<span>关系 <b>' + c.stats.facts + '</b></span></div></div></button>';
    }).join("");
    $$(".role-card", grid).forEach(function (b) {
      b.addEventListener("click", function () { enterChar(b.dataset.id); });
    });
  }
  function enterChar(id) {
    var c = S.chars.find(function (x) { return x.id === id; });
    if (!c) return;
    S.char = c; S.idx = 0; S.choices = {};
    renderJourney();
    go("journey", id);
    toast("已入「" + c.name + "」之身");
  }
  function randomDream() {
    var c = S.chars[Math.floor(Math.random() * S.chars.length)];
    enterChar(c.id);
  }

  /* ---------------- 命途长卷 ---------------- */
  function renderJourney() {
    var c = S.char; if (!c) return;
    $("#side-portrait").innerHTML = c.image ? '<img src="' + c.image + '" alt="' + esc(c.name) + '">' : "";
    $("#side-vertic").innerHTML = "<span>" + esc(c.name) + "</span>";
    $("#side-meta").innerHTML =
      '<em>' + (TEMPER[c.id] || "") + ' · 体验命格</em>　' + esc(c.role) + '<br>' + esc(c.house) +
      (c.aliases.length ? '<br>别号：' + esc(c.aliases.slice(0, 4).join(" · ")) : "") +
      '<br>直接邻居 ' + c.degree + ' 位 · 介数 ' + c.betweenness;
    $("#sp-num").textContent = String(S.idx + 1).padStart(2, "0") + " / " + String(c.path.length).padStart(2, "0");
    $("#sp-fill").style.width = ((S.idx + 1) / c.path.length * 100) + "%";
    var inPath = {};
    c.path.forEach(function (p) { inPath[p.ch] = 1; });
    $("#side-axis").innerHTML = c.allChapters.map(function (ch) {
      return '<button class="axis-dot ' + (inPath[ch] ? "hit" : "") + '" data-ch="' + ch + '" title="第' + ch + '回">' + ch + '</button>';
    }).join("");
    $$(".axis-dot").forEach(function (b) {
      b.addEventListener("click", function () {
        var ch = parseInt(b.dataset.ch, 10);
        var i = c.path.findIndex(function (p) { return p.ch === ch; });
        if (i >= 0) { S.idx = i; renderJourney(); }
        else toast("第 " + ch + " 回有迹可循，但未列入本卷九幕");
      });
    });
    renderAct();
  }
  function renderAct() {
    var c = S.char, p = c.path[S.idx]; if (!p) return;
    $("#act-no").textContent = "第 " + cnNum(S.idx + 1) + " 幕 · 第 " + p.ch + " 回";
    $("#act-chapter").textContent = p.chapter || "";
    $("#btn-raw").textContent = S.script === "raw" ? "简体文本" : "底本原貌";
    $("#btn-raw").classList.toggle("on", S.script === "raw");
    $("#btn-prev").disabled = S.idx === 0;
    $("#btn-next").textContent = S.idx === c.path.length - 1 ? "观命册 →" : "续卷 →";
    $("#act-foot-mid").textContent = "第 " + p.ch + " 回 · " + (p.scenes ? p.scenes.length : 0) + " 条句证 · " + p.facts.length + " 条关系 · 权重 " + p.weight;

    var withHtml = p.with.length ? p.with.map(function (w) {
      return '<button class="with-chip" data-id="' + w.id + '" title="查看' + esc(w.name) + '">' +
        (w.img ? '<img src="' + w.img + '" alt="">' : '<span class="fallback">' + esc(w.name.slice(0, 1)) + '</span>') +
        esc(w.name) + '</button>';
    }).join("") : '<span class="mut">此幕未检出同句共现之人</span>';

    var factsHtml = p.facts.length ? p.facts.map(function (f) {
      var who = (S.world.nodes.find(function (n) { return n.id === f.with; }) || {}).n || "";
      return '<div class="fact"><div class="fact-h"><span class="fact-rel">' + esc(f.rel) + '</span>' +
        '<span class="mut">与 ' + esc(who) + '</span><span class="fact-lv">' + esc(f.level) + '</span></div>' +
        '<div class="fact-q">' + esc(scriptText(f.quote)) + '</div>' +
        (f.note ? '<div class="fact-note">校注：' + esc(f.note) + '</div>' : "") + '</div>';
    }).join("") : '<div class="quote-empty">此幕未收录逐条关系事实；仅存同句共现与回次定位。</div>';

    var audioHtml = "";
    if (p.audio) {
      audioHtml = '<div class="block"><div class="block-h">此幕有声</div><div class="audio-box">' +
        '<div class="audio-top"><button class="audio-play" id="ap" aria-label="播放">▶</button>' +
        '<div><div class="audio-name">' + esc(p.audio.name) + '</div>' +
        '<div class="audio-voice">' + esc(p.audio.lang) + ' · ' + esc(p.audio.voice || "真人有声书") + ' · 第 ' + p.ch + ' 回</div></div></div>' +
        (p.audio.text ? '<div class="audio-text">' + esc(scriptText(p.audio.text)) + '</div>' : "") +
        '</div></div>';
    }
    var plateHtml = "";
    if (p.plate) {
      var pl = S.world.plates.find(function (x) { return x.file === p.plate; });
      plateHtml = '<div class="block"><div class="block-h">清刻图版</div><div class="plate-box">' +
        '<img src="' + p.plate + '" alt="' + esc(pl ? pl.title : "清刻图版") + '" loading="lazy">' +
        '<div class="plate-cap">' + esc(pl ? pl.title : "") + '<br>' + esc(pl ? pl.credit : "") + '</div></div></div>';
    }

    var ch = p.choice, picked = S.choices[S.idx];
    var choiceHtml = '<div class="choice" id="choice-box"><div class="choice-q">' + esc(ch.q) + '</div>' +
      '<div class="choice-opts">' + ch.options.map(function (o, i) {
        return '<button class="choice-opt ' + (picked === o.k ? "picked" : "") + '" data-k="' + o.k + '">' + esc(o.t) + '</button>';
      }).join("") + '</div>' +
      (picked ? '<div class="choice-reveal"><div class="cr-h">原著此处</div><div class="cr-t">' +
        esc(scriptText(ch.reveal)) + '</div><div class="cr-hint">' + esc(ch.hint) + '</div></div>' : "") +
      '<span class="disclaimer">' + esc(ch.disclaimer) + '</span></div>';

    var quoteText = S.script === "raw" ? p.scene : (p.scenePlain || p.scene);
    var recordHtml = '<div class="block"><div class="block-h">此幕著录</div><div class="fact">' +
      '<div class="fact-q">回次：第 ' + p.ch + ' 回<br>回目：' + esc(p.chapter) + '<br>' +
      '共现句证：' + (p.scenes || []).length + ' 条（本幕摘录）<br>关系记录：' + p.facts.length + ' 条<br>' +
      '证据权重：' + p.weight + '</div><div class="fact-note">权重用于挑选入卷的九幕，非小说叙事重要性。</div></div>';
    var moreHtml = (p.scenes || []).length > 1
      ? '<div class="block"><div class="block-h">其余句证</div>' +
        p.scenes.slice(1).map(function (s) {
          return '<div class="fact"><div class="fact-q">' + esc(scriptText(s.text)) + '</div>' +
            '<div class="fact-note">句证 ' + esc(s.sid) + ' · 同句 ' + s.times + ' 次</div></div>';
        }).join("") + '</div>'
      : "";

    $("#act-stage").innerHTML =
      '<div class="stage-grid"><div class="stage-col">' +
      '<div class="block"><div class="block-h">底本原句 · 此幕所据</div>' +
      (p.scene ? '<div class="quote ' + (S.script === "raw" ? "raw" : "") + '">' + esc(scriptText(quoteText)) + '</div>'
        : '<div class="quote-empty">此幕无逐句原文定位，以下关系节录为可考依据。</div>') +
      '</div>' +
      '<div class="block"><div class="block-h">同场之人（同句共现）</div><div class="with-row">' + withHtml + '</div></div>' +
      '<div class="block"><div class="block-h">可考关系与原文节录</div>' + factsHtml + '</div>' +
      audioHtml +
      '<div class="block"><div class="block-h">若由你 · 体验性抉择</div>' + choiceHtml + '</div>' +
      '</div><div class="stage-col">' + plateHtml + recordHtml + moreHtml + '</div></div>';

    // 绑定
    $$(".with-chip", $("#act-stage")).forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.dataset.id;
        var n = S.world.nodes.find(function (x) { return x.id === id; }) || {};
        var rels = S.world.edges.filter(function (e) { return e.s === id || e.t === id; }).slice(0, 8);
        openModal(n.n + " · 此人在册",
          '<p class="mut">' + esc(n.r || "") + '　' + esc(n.h || "") + '　直接邻居 ' + (n.d || 0) + ' 位</p>' +
          (n.brief ? '<p>' + esc(n.brief) + '</p>' : "") +
          '<h4>关系记录（节录）</h4>' + (rels.length ? rels.map(function (e) {
            return '<div class="fact"><div class="fact-h"><span class="fact-rel">' + esc(e.r) + '</span>' +
              '<span class="fact-lv">' + esc(e.src) + '</span></div><div class="fact-q">' + esc(scriptText(e.q)) + '</div></div>';
          }).join("") : '<p class="mut">此人在资料中暂无已收录关系；无边只表示资料缺口。</p>') +
          (S.chars.some(function (x) { return x.id === id; }) ?
            '<p style="text-align:center;margin-top:18px"><button class="btn-primary" id="modal-enter">入此人身</button></p>' : ""));
        var b2 = $("#modal-enter");
        if (b2) b2.addEventListener("click", function () { $("#modalRoot").innerHTML = ""; enterChar(id); });
      });
    });
    $$(".choice-opt", $("#act-stage")).forEach(function (b) {
      b.addEventListener("click", function () {
        S.choices[S.idx] = b.dataset.k;
        renderAct();
      });
    });
    var ap = $("#ap");
    if (ap) ap.addEventListener("click", function () {
      var SS = window.HLSoundscape, key = audioKey(p.audio.file);
      if (SS && SS.enabled() && key) {
        if (SS.state().playing === key) { SS.stop(); ap.textContent = "▶"; ap.classList.remove("playing"); }
        else { SS.play(key); ap.textContent = "■"; ap.classList.add("playing"); }
        return;
      }
      if (S.audioEl) { stopAudio(); ap.textContent = "▶"; ap.classList.remove("playing"); return; }
      var a = new Audio(p.audio.file); S.audioEl = a;
      a.play().then(function () { ap.textContent = "■"; ap.classList.add("playing"); })
        .catch(function () { toast("音频未能播放，请检查浏览器自动播放限制"); S.audioEl = null; });
      a.onended = function () { ap.textContent = "▶"; ap.classList.remove("playing"); S.audioEl = null; };
    });
  }

  /* ---------------- 命册 ---------------- */
  function renderFate() {
    var c = S.char; if (!c) return;
    var v = c.verdict, picked = Object.keys(S.choices).length;
    var keep = 0, bold = 0;
    Object.keys(S.choices).forEach(function (k) { if (S.choices[k] === "守") keep++; else bold++; });
    $("#fate-wrap").innerHTML =
      '<div class="fate-top"><div class="fate-seal">金 陵 册 页</div>' +
      '<h2>' + esc(c.name) + ' · 命册</h2>' +
      '<p>第 5 回「游幻境指迷十二钗」判词与《红楼梦》十二支曲，逐字取自离线底本</p></div>' +
      '<div class="fate-paper">' +
      '<div class="verdict-title">' + esc(v ? v.title : "册页") + '</div>' +
      '<div class="verdict-raw">' + esc(v ? (S.script === "raw" ? v.raw : v.plain) : "") + '</div>' +
      (v ? '<p class="verdict-note">' + esc(v.note) + '</p>' : "") +
      (v && v.tune ? '<div class="fate-rule"></div><div class="tune-title">' + esc(v.tune.title) + '</div>' +
        '<div class="tune-raw">' + esc(S.script === "raw" ? v.tune.raw : v.tune.plain) + '</div>' : "") +
      '<div class="fate-rule"></div>' +
      '<div class="fate-stats">' +
      [["可考回次", c.stats.chapters], ["共现句证", c.stats.scenes], ["关系记录", c.stats.facts],
       ["关联录音", c.stats.audios], ["直接邻居", c.degree]].map(function (x) {
        return '<div><b>' + fmt(x[1]) + '</b><small>' + x[0] + '</small></div>';
      }).join("") + '</div>' +
      '<div class="fate-choice"><h3>你这一路的取舍</h3><p>九幕之中，你作了 <b>' + picked + '</b> 次抉择：' +
      '守 ' + keep + ' 次，进 ' + bold + ' 次。此为体验记录，不构成对人物性格或原著情节的推断。</p></div>' +
      '<div class="fate-actions"><button class="btn-ghost" id="fate-again">重走此身</button>' +
      '<button class="btn-primary" data-go="choose">另择一身</button>' +
      '<button class="btn-ghost" data-go="atlas">观关系图谱</button></div></div>';
    $("#fate-again").addEventListener("click", function () { S.idx = 0; S.choices = {}; go("journey", c.id); });
  }

  /* ---------------- 关系图谱 ---------------- */
  function initAtlasSelect() {
    var sel = $("#atlas-focus");
    sel.innerHTML = '<optgroup label="可穿越主角">' + S.chars.map(function (c) {
      return '<option value="' + c.id + '">' + esc(c.name) + '</option>';
    }).join("") + '</optgroup><optgroup label="全部人物">' + S.world.nodes.map(function (n) {
      return '<option value="' + n.id + '">' + esc(n.n) + '</option>';
    }).join("") + '</optgroup>';
    if (S.char) sel.value = S.char.id;
    S.atlasFocus = sel.value;
  }
  function renderAtlas() {
    if (!S.world || !window.HLGraph) return;
    var focus = S.atlasFocus || (S.char ? S.char.id : "HLM-P006");
    var opts = {
      world: S.world, kind: $("#atlas-kind").value, proofOnly: S.atlasProof,
      onNode: function (id) {
        $("#atlas-focus").value = id; S.atlasFocus = id;
        renderAtlas();
      },
      onEdge: function (e) { showAtlasDetail(null, [e], e); }
    };
    var r = window.HLGraph.render($("#atlas-svg"), focus, opts);
    showAtlasDetail(S.world.nodes.find(function (x) { return x.id === focus; }) || {}, r.edges.slice(0, 12), null);
    $("#atlas-legend").innerHTML = Object.keys(window.HLGraph.KIND_COLOR).map(function (k) {
      return '<span><i style="background:' + window.HLGraph.KIND_COLOR[k] + '"></i>' + k + '</span>';
    }).join("") + '<span><i style="background:#8a7d68;opacity:.5"></i>虚线：来表待原著逐条核</span>' +
      '<span>共 ' + r.neighbors.length + ' 位邻居 / ' + r.edges.length + ' 条关系</span>';
  }
  function showAtlasDetail(n, rels, single) {
    var d = $("#atlas-detail");
    var body = single ?
      '<div class="ad-sub">' + esc(single.src) + ' · 第 ' + single.ch + ' 回 · ' + esc(single.k) + '</div>' +
      '<div class="ad-block"><div class="ad-h">谓词</div><div style="font:600 20px var(--serif);color:var(--red);letter-spacing:3px">' +
      esc(single.r) + '</div></div>' +
      '<div class="ad-block"><div class="ad-h">原文节录</div><div class="ad-q">' + esc(scriptText(single.q)) + '</div></div>' +
      (single.note ? '<div class="ad-block"><div class="ad-h">校注</div><div class="ad-q">' + esc(single.note) + '</div></div>' : "")
      : '<div class="ad-sub">' + esc(n.r || "") + ' · ' + esc(n.h || "") + ' · 直接邻居 ' + (n.d || 0) + ' 位</div>' +
        (n.brief ? '<div class="ad-block"><div class="ad-h">专题简介</div><div class="ad-q">' + esc(n.brief) + '</div></div>' : "") +
        '<div class="ad-block"><div class="ad-h">关系记录 ' + rels.length + ' 条（点读原文）</div>' +
        (rels.length ? rels.map(function (e, i) {
          return '<div class="ad-item" data-i="' + i + '"><b>' + esc(e.r) + '</b> · <span class="mut">' + esc(e.src) + '</span>' +
            '<div class="ad-q">' + esc(scriptText(e.q)) + '</div></div>';
        }).join("") : '<p class="mut">暂无已收录关系。</p>') + '</div>';
    d.innerHTML = '<h3>' + esc(single ? "关系 · " + single.r : (n.n || "人物")) + '</h3>' + body;
    $$(".ad-item", d).forEach(function (it) {
      it.addEventListener("click", function () { var e = rels[parseInt(it.dataset.i, 10)]; if (e) showAtlasDetail(null, [e], e); });
    });
  }

  /* ---------------- 听书观剧 ---------------- */
  function renderMedia() {
    var audio = S.world.audio;
    $("#media-grid").innerHTML = Object.keys(audio).map(function (k) {
      var a = audio[k];
      return '<div class="media-card"><h3>' + esc(a.name) + '</h3>' +
        '<div class="mc-sub">第 ' + a.ch + ' 回 · ' + esc(a.lang || "English") + ' · ' + esc(a.voice || "LibriVox 真人朗读") + '</div>' +
        '<audio controls preload="none" src="' + a.file + '"></audio>' +
        '<button class="ss-join chip" data-audio="' + k + '">入声景 · 循声</button>' +
        (a.text ? '<div class="mc-text">' + esc(scriptText(a.text)) + '</div>' :
          '<div class="mc-sub">此段为 LibriVox 英文有声书第 06 轨（第三回上），非电视剧声轨。</div>') +
        '</div>';
    }).join("") + '<div style="display:grid;gap:9px;align-content:start">' + S.world.media.map(function (m) {
      return '<a class="media-link" href="' + esc(m.url) + '" target="_blank" rel="noopener"><b>' + esc(m.name) + '</b>' +
        '<small>' + esc(m.kind) + ' · ' + esc(m.source) + ' · 对应回次 ' + esc(m.ch) + '</small></a>';
    }).join("") + '</div>';
    $("#media-plates").innerHTML = '<h3>清刻图版 · 改琦《红楼梦图咏》</h3><div class="plate-strip">' +
      S.world.plates.map(function (p) {
        return '<figure><img src="' + p.file + '" alt="' + esc(p.title) + '" loading="lazy">' +
          '<figcaption>' + esc(p.title) + '<br>' + esc(p.credit) + '</figcaption></figure>';
      }).join("") + '</div>';
  }

  /* ---------------- 凡例 ---------------- */
  function aboutHTML() {
    var s = S.world.summary;
    return '<h4>这部长卷从何而来</h4>' +
      '<p>以离线成果包《红楼人间 · 大观园人物图谱》（2026-11-25）为底：' + fmt(S.world.nodes.length) + ' 位人物、' +
      fmt(S.world.edges.length) + ' 条有出处的关系记录、270 对逐回同句共现、120 回目、6 幅清代改琦《红楼梦图咏》图版、' +
      '5 段可离线收听录音，以及 Project Gutenberg #24264 中文底本第 5 回判词与《红楼梦》十二支曲。</p>' +
      '<h4>证据分级</h4><ul>' +
      '<li><b>原文选校</b>：关系记录有底本回次与逐条引句定位（245 条）。</li>' +
      '<li><b>来表待原著逐条核</b>：沿用原关系表说法，尚无逐条原文定位（39 条）。图谱中以虚线表示。</li>' +
      '<li><b>同句共现</b>：按专题词典在电子底本中切句统计，句证含回次与句 ID；共现不等于会面，更不等于结交时点。</li></ul>' +
      '<h4>体验层与考据层的界线</h4><ul>' +
      '<li>每幕「若由你」的二选一、角色单字命格、九幕取舍统计均为<b>叙事体验推演</b>，已逐处标注，非原著情节，也不构成人物性格判断。</li>' +
      '<li>九幕取自权重最高的回次（音频、关系事实、句证数、关键回次加权），权重不代表小说叙事重要性。</li>' +
      '<li>「简体工作文本」由底本繁体转简而来，仅供阅读；切换「底本原貌」可见原字形与标点。转简只作用于工作文本，不改底本。</li>' +
      '<li>无边只表示资料缺口；判词题名与人物归属历来解说不一，此处仅录原文，不作断言。</li></ul>' +
      '<h4>图像与音画</h4><p>剧照为候选配图（版本未考），不拿他人之图补空；清刻图版另表著录，题名匹配不核实演员、画家、版本或授权。' +
      '四段中文录音为按底本生成的普通话合成朗读，另一段为 LibriVox 英文真人有声书；央视节目原页需联网打开，不作为关系事实的依据。' +
      '公开发布时请另核图像使用权。</p>' +
      '<h4>三维声景</h4><p>「太虚声景」以浏览器 Web Audio 的 HRTF 双耳算法，把五段录音安置在大观园音场的虚拟方位，' +
      '并以程序化噪声生成风竹、水声两层环境声，不含任何外部音源素材。方位、朝向、距离衰减与音量均是<b>体验层的空间化设计</b>，' +
      '不表示原著地理方位或录音原始声场；录音内容、回次与语种仍以离线包著录为准。声景须由用户手势开启，' +
      '浏览器不支持时原有播放器照常可用。</p>' +
      '<h4>底本与复现</h4><p>底本：Project Gutenberg #24264 固定提交；原项目复现脚本与校勘本见离线包「复现/」「数据/」与《人物与关系校勘本.xlsx》。' +
      '本页数据由 <code>build_honglou_data.py</code> 从同一成果包导出，未新增任何原著事实。</p>';
  }

  /* ---------------- 落花 / 微调 ---------------- */
  function buildPetals() {
    var box = $("#petals");
    if (!S.petals) { box.innerHTML = ""; return; }
    var html = "";
    for (var i = 0; i < 20; i++) {
      var size = 6 + Math.random() * 9;
      var dur = 12 + Math.random() * 16;
      var delay = -Math.random() * dur;
      var drift = (Math.random() * 160 - 80) | 0;
      var c = i % 4 === 0 ? "rgba(172,120,58,.7)" : (i % 3 === 0 ? "rgba(207,116,89,.65)" : "rgba(232,223,201,.55)");
      html += '<i class="petal" style="left:' + (Math.random() * 100).toFixed(1) + '%;width:' + size.toFixed(1) +
        'px;height:' + (size * 1.3).toFixed(1) + 'px;background:' + c +
        ';border-radius:60% 0 60% 0;animation-duration:' + dur.toFixed(1) + 's;animation-delay:' + delay.toFixed(1) +
        's;--drift:' + drift + 'px"></i>';
    }
    box.innerHTML = html;
  }
  function applyTweaks() {
    document.body.classList.toggle("theme-day", S.theme === "day");
    document.body.classList.toggle("theme-night", S.theme === "night");
    document.body.style.setProperty("--fs", (parseInt($("#tk-font").value, 10) || 16) + "px");
    document.body.classList.toggle("no-motion", !S.motion);
    $("#tk-font-v").textContent = $("#tk-font").value;
    $("#tk-rate-v").textContent = S.rate;
    $("#tk-theme").value = S.theme;
    $("#tk-script").value = S.script;
    $("#tk-petals").checked = S.petals;
    $("#tk-motion").checked = S.motion;
    try { localStorage.setItem("hl-tweaks", JSON.stringify({ theme: S.theme, font: $("#tk-font").value, petals: S.petals, motion: S.motion, script: S.script, rate: S.rate })); } catch (e) {}
    buildPetals();
  }
  function loadTweaks() {
    try {
      var t = JSON.parse(localStorage.getItem("hl-tweaks") || "{}");
      if (t.theme) S.theme = t.theme;
      if (t.font) $("#tk-font").value = t.font;
      if (typeof t.petals === "boolean") S.petals = t.petals;
      if (typeof t.motion === "boolean") S.motion = t.motion;
      if (t.script) S.script = t.script;
      if (t.rate) S.rate = t.rate, $("#tk-rate").value = t.rate;
    } catch (e) {}
    applyTweaks();
  }

  /* ---------------- 绑定 ---------------- */
  function bind() {
    document.addEventListener("click", function (e) {
      var g = e.target.closest("[data-go]");
      if (!g) return;
      var n = g.dataset.go;
      if (n === "about") { openModal("凡例 · 底本与体验界线", aboutHTML()); return; }
      if (n === "journey" && !S.char) { toast("请先择一人而入"); go("choose"); return; }
      go(n);
    });
    $("#choose-search").addEventListener("input", function (e) { renderChoose(e.target.value); });
    $("#btn-random-dream").addEventListener("click", randomDream);
    $("#btn-random-dream2").addEventListener("click", randomDream);
    $("#btn-prev").addEventListener("click", function () { if (S.idx > 0) { S.idx--; stopAudio(); renderJourney(); } });
    $("#btn-next").addEventListener("click", function () {
      stopAudio();
      if (S.idx < S.char.path.length - 1) { S.idx++; renderJourney(); }
      else { go("fate"); }
    });
    $("#btn-raw").addEventListener("click", function () {
      S.script = S.script === "raw" ? "simp" : "raw";
      $("#tk-script").value = S.script;
      applyTweaks(); renderAct();
    });
    $("#btn-speak").addEventListener("click", function () {
      var p = S.char && S.char.path[S.idx]; if (!p) return;
      speakText(p.scenePlain || p.scene || (p.facts[0] && p.facts[0].quote) || "");
    });
    $("#btn-net").addEventListener("click", function () {
      if (!S.char) return;
      var c = openModal(S.char.name + " · 此身关系网",
        '<p class="mut">以「' + esc(S.char.name) + '」为心的直接邻居与关系记录；点连线读原文。</p>' +
        '<div style="background:#faf5e8;border:1px solid var(--rule)"><svg id="modal-svg" viewBox="0 0 900 560" style="width:100%;height:auto"></svg></div>' +
        '<div id="modal-fact" style="margin-top:14px"></div>');
      window.HLGraph.render($("#modal-svg"), S.char.id, {
        world: S.world,
        onEdge: function (e) {
          $("#modal-fact").innerHTML = '<div class="fact"><div class="fact-h"><span class="fact-rel">' +
            esc(e.r) + '</span><span class="fact-lv">' + esc(e.src) + '</span></div>' +
            '<div class="fact-q">' + esc(scriptText(e.q)) + '</div></div>';
        },
        onNode: function () {}
      });
    });
    $("#atlas-focus").addEventListener("change", function (e) { S.atlasFocus = e.target.value; renderAtlas(); });
    $("#atlas-kind").addEventListener("change", renderAtlas);
    $("#atlas-proof").addEventListener("click", function () {
      S.atlasProof = !S.atlasProof; this.classList.toggle("on", S.atlasProof); renderAtlas();
    });
    $("#ss-toggle").addEventListener("click", toggleSoundscape);
    $("#media-grid").addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest(".ss-join") : null;
      if (!b) return;
      ensureSoundscape().then(function (ok) {
        if (!ok) { toast("声景未能开启"); return; }
        var k = b.dataset.audio, a = S.world.audio[k];
        window.HLSoundscape.play(k);
        if (a) toast("循声而听 · " + a.name);
      });
    });
    if (window.HLSoundscape) window.HLSoundscape.onChange(function (st) {
      var ap = $("#ap"); if (!ap) return;
      var p = S.char && S.char.path[S.idx];
      var k = p && p.audio && audioKey(p.audio.file);
      var on = st.playing === k;
      ap.textContent = on ? "■" : "▶";
      ap.classList.toggle("playing", on);
    });
    /* 键盘游园：1-6 直达六卷、S 声景、方向键翻幕、Esc 收罗盘 */
    document.addEventListener("keydown", function (e) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      var t = e.target, tag = t && t.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || (t && t.isContentEditable)) return;
      var k = e.key;
      if (k === "s" || k === "S") { toggleSoundscape(); return; }
      if (k === "Escape") {
        var b = $("#soundscape");
        if (b && !b.classList.contains("hidden") && !b.classList.contains("collapsed")) b.classList.add("collapsed");
        return;
      }
      if (/^[1-6]$/.test(k)) {
        var n = SCENES[parseInt(k, 10) - 1];
        if (n === "journey" && !S.char) { toast("请先择一人而入"); go("choose"); return; }
        go(n); return;
      }
      if ((k === "ArrowLeft" || k === "ArrowRight") && $("#scene-journey").classList.contains("active") && S.char) {
        e.preventDefault(); stopAudio();
        if (k === "ArrowLeft") { if (S.idx > 0) { S.idx--; renderJourney(); } }
        else if (S.idx < S.char.path.length - 1) { S.idx++; renderJourney(); }
        else go("fate");
      }
    });
    $("#tweaks-btn").addEventListener("click", function () {
      var t = $("#tweaks"), opening = t.classList.contains("hidden");
      t.classList.toggle("hidden");
      /* 微调面板与声景罗盘互斥，避免两个浮层叠压正文 */
      if (opening) {
        var b = $("#soundscape");
        if (b && !b.classList.contains("hidden")) b.classList.add("collapsed");
      }
    });
    $("#tweaks-close").addEventListener("click", function () { $("#tweaks").classList.add("hidden"); });
    $("#tk-theme").addEventListener("change", function (e) { S.theme = e.target.value; applyTweaks(); });
    $("#tk-font").addEventListener("input", applyTweaks);
    $("#tk-petals").addEventListener("change", function (e) { S.petals = e.target.checked; applyTweaks(); });
    $("#tk-motion").addEventListener("change", function (e) { S.motion = e.target.checked; applyTweaks(); });
    $("#tk-script").addEventListener("change", function (e) { S.script = e.target.value; applyTweaks(); if (S.char && $("#scene-journey").classList.contains("active")) renderAct(); });
    $("#tk-rate").addEventListener("input", function (e) { S.rate = parseFloat(e.target.value); applyTweaks(); });
    window.addEventListener("hashchange", routeChange);
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    Promise.all([fetchJSON("assets/data/world.json"), fetchJSON("assets/data/characters.json")])
      .then(function (r) {
        S.world = r[0]; S.chars = r[1];
        renderOpenFacts(); renderChoose(); initAtlasSelect(); renderMedia(); bind(); loadTweaks();
        if (!location.hash) history.replaceState(null, "", "#/");
        routeChange();
        var pill = $("#pill-status"); pill.classList.add("ok");
        pill.querySelector("span").textContent = "已展卷 · " + S.world.nodes.length + " 人 / " + S.world.edges.length + " 关系";
      })
      .catch(function (e) {
        $("#pill-status").querySelector("span").textContent = "数据未载入";
        $("#open-facts").innerHTML = '<div style="color:var(--red2);font-size:13px;line-height:1.9">' +
          '数据未能载入：' + esc(e.message) + '<br>本页需经本地静态服务或部署到站点后访问（浏览器不允许 file:// 直接读取 JSON）。</div>';
      });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
