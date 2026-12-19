/* 红楼人间 · 关系图谱（原生 SVG，无外部依赖）
   数据来自离线包 world.json：nodes / edges，均为有出处的关系记录。 */
(function (w) {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var KIND_COLOR = {
    "亲属关系": "#a8503c",
    "主仆关系": "#356857",
    "社会关系": "#ac783a"
  };
  var CX = 450, CY = 280;

  function el(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function render(svg, centerId, opts) {
    opts = opts || {};
    var world = opts.world;
    var kind = opts.kind || "all";
    var proofOnly = !!opts.proofOnly;
    var onEdge = opts.onEdge || function () {};
    var onNode = opts.onNode || function () {};
    var nodes = world.nodes, edges = world.edges;
    var byId = {};
    nodes.forEach(function (n) { byId[n.id] = n; });

    var rel = edges.filter(function (e) {
      if (e.s !== centerId && e.t !== centerId) return false;
      if (kind !== "all" && e.k !== kind) return false;
      if (proofOnly && e.src !== "原文选校") return false;
      return true;
    });
    var others = [];
    rel.forEach(function (e) {
      var oid = e.s === centerId ? e.t : e.s;
      if (oid !== centerId && others.indexOf(oid) < 0 && byId[oid]) others.push(oid);
    });
    // 度数高的邻居优先靠内环
    others.sort(function (a, b) { return (byId[b].d || 0) - (byId[a].d || 0); });

    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var defs = el("defs", {}, svg);
    var g = el("radialGradient", { id: "hlGlow", cx: "50%", cy: "50%", r: "50%" }, defs);
    el("stop", { offset: "0%", "stop-color": "#faf5e8", "stop-opacity": "1" }, g);
    el("stop", { offset: "100%", "stop-color": "#e8dfc9", "stop-opacity": "1" }, g);
    others.slice(0, 60).forEach(function (oid, i) {
      var cp = el("clipPath", { id: "clip-" + i }, defs);
      el("circle", { cx: 0, cy: 0, r: 19 }, cp);
    });

    el("rect", { x: 0, y: 0, width: 900, height: 560, fill: "url(#hlGlow)" }, svg);
    // 朱丝栏淡格
    var grid = el("g", { opacity: ".28" }, svg);
    for (var x = 90; x < 900; x += 90) el("line", { x1: x, y1: 0, x2: x, y2: 560, stroke: "#ac783a", "stroke-width": ".5" }, grid);
    for (var y = 70; y < 560; y += 70) el("line", { x1: 0, y1: y, x2: 900, y2: y, stroke: "#ac783a", "stroke-width": ".5" }, grid);

    var pos = {};
    var shown = others.slice(0, 60);
    var inner = Math.min(shown.length, 22);
    shown.forEach(function (oid, i) {
      var ring = i < inner ? 0 : 1;
      var idx = ring === 0 ? i : i - inner;
      var count = ring === 0 ? inner : shown.length - inner;
      var r = ring === 0 ? 175 : 252;
      var a = -Math.PI / 2 + (idx / (count || 1)) * Math.PI * 2 + (ring ? 0.13 : 0);
      pos[oid] = { x: CX + Math.cos(a) * r, y: CY + Math.sin(a) * r * 0.78 };
    });
    pos[centerId] = { x: CX, y: CY };

    // 连线
    var lg = el("g", {}, svg);
    rel.forEach(function (e) {
      var oid = e.s === centerId ? e.t : e.s;
      if (!pos[oid]) return;
      var p = pos[oid], color = KIND_COLOR[e.k] || "#8a7d68";
      var mx = (CX + p.x) / 2, my = (CY + p.y) / 2 - 18;
      var path = el("path", {
        d: "M" + CX + "," + CY + " Q" + mx + "," + my + " " + p.x + "," + p.y,
        fill: "none", stroke: color, "stroke-width": e.src === "原文选校" ? 1.7 : 1,
        "stroke-opacity": e.src === "原文选校" ? .78 : .4,
        "stroke-dasharray": e.src === "原文选校" ? "" : "4 4",
        "stroke-linecap": "round", cursor: "pointer"
      }, lg);
      var hit = el("path", {
        d: path.getAttribute("d"), fill: "none", stroke: "transparent", "stroke-width": 14, cursor: "pointer"
      }, lg);
      var t = el("title", {}, hit); t.textContent = (byId[centerId] ? byId[centerId].n : "") + " ← " + e.r + " → " + (byId[oid] ? byId[oid].n : "");
      hit.addEventListener("mouseenter", function () { path.setAttribute("stroke-width", "3.4"); path.setAttribute("stroke-opacity", "1"); });
      hit.addEventListener("mouseleave", function () { path.setAttribute("stroke-width", e.src === "原文选校" ? 1.7 : 1); path.setAttribute("stroke-opacity", e.src === "原文选校" ? .78 : .4); });
      hit.addEventListener("click", function () { onEdge(e); });
    });

    // 节点
    var ng = el("g", {}, svg);
    function drawNode(oid, isCenter, i) {
      var n = byId[oid]; if (!n) return;
      var p = pos[oid], r = isCenter ? 40 : 19;
      var grp = el("g", { cursor: "pointer", transform: "translate(" + p.x + "," + p.y + ")" }, ng);
      el("circle", { r: r + 5, fill: "rgba(176,74,56,.08)", stroke: isCenter ? "#b04a38" : "rgba(32,61,51,.2)", "stroke-width": isCenter ? 1.6 : 1 }, grp);
      var clip = isCenter ? null : "url(#clip-" + i + ")";
      if (n.im) {
        var im = el("image", {
          href: n.im, x: -r, y: -r, width: r * 2, height: r * 2,
          "clip-path": clip, preserveAspectRatio: "xMidYMid slice", opacity: ".92"
        }, grp);
        im.addEventListener("error", function () { grp.removeChild(im); });
      } else {
        el("circle", { r: r, fill: isCenter ? "#b04a38" : "#356857", opacity: ".85" }, grp);
      }
      if (isCenter) {
        el("circle", { r: r, fill: "none", stroke: "#b04a38", "stroke-width": 2 }, grp);
      }
      var label = el("text", {
        x: 0, y: r + (isCenter ? 22 : 15), "text-anchor": "middle",
        "font-family": "STSong,Songti SC,SimSun,serif",
        "font-size": isCenter ? 19 : 12.5, "letter-spacing": isCenter ? 3 : 1,
        fill: isCenter ? "#8f3b2b" : "#203d33",
        style: "paint-order:stroke;stroke:#f2ead8;stroke-width:3px;stroke-linejoin:round"
      }, grp);
      label.textContent = n.n;
      var t = el("title", {}, grp);
      t.textContent = n.n + " · " + (n.r || "") + " · 邻居 " + (n.d || 0);
      grp.addEventListener("click", function () { onNode(oid); });
      grp.addEventListener("mouseenter", function () { grp.setAttribute("transform", "translate(" + p.x + "," + p.y + ") scale(1.09)"); });
      grp.addEventListener("mouseleave", function () { grp.setAttribute("transform", "translate(" + p.x + "," + p.y + ")"); });
    }
    shown.forEach(function (oid, i) { drawNode(oid, false, i); });
    drawNode(centerId, true, 0);

    // 题注
    var cap = el("text", { x: 18, y: 26, "font-family": "STSong,Songti SC,SimSun,serif", "font-size": 13, "letter-spacing": 3, fill: "#8a7d68" }, svg);
    cap.textContent = "以「" + (byId[centerId] ? byId[centerId].n : "") + "」为心 · " + shown.length + " 位直接邻居 · " + rel.length + " 条关系记录";
    return { neighbors: shown, edges: rel };
  }

  w.HLGraph = { render: render, KIND_COLOR: KIND_COLOR, esc: esc };
})(window);
