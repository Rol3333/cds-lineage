import type { ExportedGraph } from "./export-json";
import { safeFilename, serializeExport } from "./export-json";

/**
 * Self-contained interactive HTML export.
 *
 * The exported page embeds the serialized `ExportedGraph` payload and a small
 * standalone SVG viewer (no external scripts, fonts or network access). It
 * renders the same laid-out graph as scalable vector elements and offers
 * pan/zoom, node/edge selection and an inspector with Interface,
 * Implementation and Source views, plus a "Download JSON" action.
 *
 * This is a rendering layer over the serialized graph model only — it does
 * not re-implement any analysis.
 */
export function exportInteractiveHtml(data: ExportedGraph, rootId: string): string {
  const html = renderInteractiveHtml(data);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const filename = `${safeFilename(rootId)}-interactive.html`;
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
  return filename;
}

/** Renders the full standalone HTML document (exported for tests). */
export function renderInteractiveHtml(data: ExportedGraph): string {
  const title = data.graph.rootId + " — CDS dependency graph (interactive)";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light; }
  body { margin: 0; background: #f4f6f9; color: #1f2733; font: 13px/1.45 "Segoe UI", system-ui, sans-serif; }
  #app { display: flex; flex-direction: column; height: 100vh; }
  header { display: flex; align-items: center; gap: 12px; padding: 10px 16px; background: #fff; border-bottom: 1px solid #d9dee5; }
  header h1 { font-size: 15px; margin: 0; }
  .badge { padding: 2px 8px; border-radius: 999px; background: #e2e8f0; font-size: 11px; font-weight: 600; }
  .badge.fixture { background: #fef3c7; color: #92400e; }
  header .spacer { flex: 1; }
  header button { font: inherit; font-size: 12px; padding: 5px 10px; border: 1px solid #d9dee5; border-radius: 6px; background: #fff; cursor: pointer; }
  header button:hover { border-color: #2563eb; color: #2563eb; }
  #main { flex: 1; display: flex; min-height: 0; }
  #graph-pane { flex: 1; min-width: 0; position: relative; }
  svg { display: block; width: 100%; height: 100%; cursor: grab; }
  svg.dragging { cursor: grabbing; }
  .inspector { width: 380px; border-left: 1px solid #d9dee5; background: #fff; display: flex; flex-direction: column; min-height: 0; }
  .inspector-header { padding: 10px 12px; border-bottom: 1px solid #e7ebf0; font-weight: 600; }
  .tabs { display: flex; gap: 2px; padding: 6px 8px 0; border-bottom: 1px solid #e7ebf0; background: #f8fafc; }
  .tabs button { font: inherit; font-size: 12px; font-weight: 600; padding: 5px 10px; border: 1px solid transparent; border-bottom: 0; border-radius: 6px 6px 0 0; background: transparent; color: #6b7480; cursor: pointer; }
  .tabs button.active { border-color: #d9dee5; background: #fff; color: #2563eb; }
  .panel { flex: 1; overflow-y: auto; padding: 10px 12px 20px; }
  .panel h3 { font-size: 12px; margin: 14px 0 6px; }
  .panel h3:first-child { margin-top: 0; }
  .muted { color: #6b7480; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { text-align: left; padding: 4px 6px; border-bottom: 1px solid #e7ebf0; vertical-align: top; word-break: break-word; }
  th { color: #6b7480; background: #f8fafc; font-weight: 600; }
  code { font: 11px/1.4 Consolas, monospace; word-break: break-word; }
  .assoc { border: 1px solid #e7ebf0; border-radius: 6px; padding: 6px 8px; margin-bottom: 6px; font-size: 12px; }
  .assoc details { margin-top: 4px; }
  .assoc summary { cursor: pointer; color: #6b7480; font-size: 11px; }
  .tag { display: inline-block; padding: 1px 6px; border-radius: 999px; background: #e2e8f0; font-size: 10px; font-weight: 600; margin-left: 4px; }
  .tag.unused { background: #fef3c7; color: #92400e; }
  pre.source { background: #f8fafc; border: 1px solid #e7ebf0; border-radius: 6px; padding: 8px; overflow: auto; font: 11px/1.4 Consolas, monospace; white-space: pre; max-height: 60vh; }
  .hint { color: #6b7480; font-size: 12px; }
  .node-rect { cursor: pointer; }
  .edge-hit { cursor: pointer; }
</style>
</head>
<body>
<div id="app">
  <header>
    <h1>${escapeHtml(data.graph.rootId)}</h1>
    <span class="badge">max depth ${data.graph.maxDepth}</span>
    <span class="badge">${data.layoutDirection === "DOWN" ? "top to bottom" : "left to right"}</span>
    ${data.systemKey ? `<span class="badge">${escapeHtml(data.systemKey)}</span>` : ""}
    ${data.fixtureMode ? '<span class="badge fixture">Fixture mode (no SAP)</span>' : ""}
    <span class="badge">${data.graph.nodes.length} objects · ${data.graph.edges.length} relationships</span>
    <span class="muted">exported ${escapeHtml(data.exportedAt)}</span>
    <span class="spacer"></span>
    <button id="download-json" type="button">Download JSON</button>
  </header>
  <div id="main">
    <div id="graph-pane"></div>
    <div class="inspector">
      <div class="inspector-header" id="inspector-title">Select a node or edge</div>
      <div class="tabs" id="inspector-tabs" style="display:none">
        <button type="button" data-tab="interface" class="active">Interface</button>
        <button type="button" data-tab="implementation">Implementation</button>
        <button type="button" data-tab="source">Source</button>
      </div>
      <div class="panel" id="inspector-panel">
        <p class="hint">Click a node to inspect its interface, implementation and source.
        Click an edge to inspect the relationship. Scroll to zoom, drag to pan.</p>
      </div>
    </div>
  </div>
</div>
<script type="application/json" id="export-data">${serializeExport(data)}</script>
<script>
${VIEWER_JS}
</script>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  const amp = "&" + "amp;";
  const lt = "&" + "lt;";
  const gt = "&" + "gt;";
  const quot = "&" + "quot;";
  const apos = "&" + "#39;";
  return value
    .replace(/&/g, amp)
    .replace(/</g, lt)
    .replace(/>/g, gt)
    .replace(/"/g, quot)
    .replace(/'/g, apos);
}

/**
 * The standalone viewer. Plain ES5-compatible JavaScript with no template
 * literals and no external dependencies; all dynamic text is inserted via
 * textContent so CDS source and labels can never become markup.
 */
const VIEWER_JS = String.raw`
(function () {
  "use strict";

  var data = JSON.parse(document.getElementById("export-data").textContent);
  var graph = data.graph;
  var layout = data.layout || {};
  var vertical = data.layoutDirection === "DOWN";
  var nodesById = {};
  for (var i = 0; i < graph.nodes.length; i++) nodesById[graph.nodes[i].id] = graph.nodes[i];

  var PAD = 40;
  var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (var id in layout) {
    var b = layout[id];
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }
  if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 800; maxY = 600; }
  var world = { x: minX - PAD, y: minY - PAD, w: maxX - minX + PAD * 2, h: maxY - minY + PAD * 2 };

  var svgNS = "http://www.w3.org/2000/svg";
  var svg = document.createElementNS(svgNS, "svg");
  var view = { x: world.x, y: world.y, w: world.w, h: world.h };
  svg.setAttribute("viewBox", view.x + " " + view.y + " " + view.w + " " + view.h);
  document.getElementById("graph-pane").appendChild(svg);

  function el(name, attrs, parent) {
    var node = document.createElementNS(svgNS, name);
    for (var key in attrs) node.setAttribute(key, attrs[key]);
    (parent || svg).appendChild(node);
    return node;
  }

  // --- arrow markers per colour ---
  var defs = el("defs", {});
  var colors = { primary: "#64748b", join: "#2563eb", association: "#8b5cf6", setop: "#0f766e", unused: "#94a3b8" };
  for (var key in colors) {
    var marker = document.createElementNS(svgNS, "marker");
    marker.setAttribute("id", "arrow-" + key);
    marker.setAttribute("viewBox", "0 0 10 10");
    marker.setAttribute("refX", "9");
    marker.setAttribute("refY", "5");
    marker.setAttribute("markerWidth", "7");
    marker.setAttribute("markerHeight", "7");
    marker.setAttribute("orient", "auto-start-reverse");
    var path = document.createElementNS(svgNS, "path");
    path.setAttribute("d", "M 0 0 L 10 5 L 0 10 z");
    path.setAttribute("fill", colors[key]);
    marker.appendChild(path);
    defs.appendChild(marker);
  }

  function edgeStyle(edge) {
    var rel = edge.relationship || {};
    var kind = edge.sourceRole || rel.kind || "primary";
    var unused = rel.usedInProjection === false;
    var stroke = colors.primary;
    var marker = "primary";
    var dash = null;
    if (kind === "association") { stroke = colors.association; marker = "association"; dash = unused ? "2 4" : "6 4"; }
    else if (kind === "join") { stroke = colors.join; marker = "join"; if (unused) dash = "3 4"; }
    else if (kind === "set-operation") { stroke = colors.setop; marker = "setop"; }
    else if (unused) { stroke = colors.unused; }
    return { stroke: stroke, marker: marker, dash: dash, kind: kind };
  }

  // --- edges ---
  var edgeGroup = el("g", {});
  var edgePaths = {};
  for (var e = 0; e < graph.edges.length; e++) {
    var edge = graph.edges[e];
    var from = layout[edge.from], to = layout[edge.to];
    if (!from || !to) continue;
    var sx, sy, tx, ty, d;
    if (vertical) {
      sx = from.x + from.width / 2; sy = from.y + from.height;
      tx = to.x + to.width / 2; ty = to.y;
      var midY = (sy + ty) / 2;
      d = "M " + sx + " " + sy + " C " + sx + " " + midY + ", " + tx + " " + midY + ", " + tx + " " + ty;
    } else {
      sx = from.x + from.width; sy = from.y + from.height / 2;
      tx = to.x; ty = to.y + to.height / 2;
      var midX = (sx + tx) / 2;
      d = "M " + sx + " " + sy + " C " + midX + " " + sy + ", " + midX + " " + ty + ", " + tx + " " + ty;
    }
    var style = edgeStyle(edge);
    var visible = el("path", {
      d: d, fill: "none", stroke: style.stroke, "stroke-width": 1.4,
      "stroke-dasharray": style.dash || "none",
      "marker-end": "url(#arrow-" + style.marker + ")", opacity: 0.9
    }, edgeGroup);
    var hit = el("path", {
      d: d, fill: "none", stroke: "transparent", "stroke-width": 12, "class": "edge-hit"
    }, edgeGroup);
    (function (edge, visible, hit, style) {
      hit.addEventListener("click", function (event) {
        event.stopPropagation();
        selectEdge(edge, visible, style);
      });
    })(edge, visible, hit, style);
    edgePaths[edge.id] = visible;
  }

  // --- nodes ---
  var nodeGroup = el("g", {});
  var nodeRects = {};
  for (var n = 0; n < graph.nodes.length; n++) {
    (function (node) {
      var box = layout[node.id];
      if (!box) return;
      var g = el("g", { "class": "node-rect" }, nodeGroup);
      var status = node.status || "unknown";
      var border = status === "loaded" ? "#94a3b8" : status === "unknown" ? "#cbd5e1" : "#fca5a5";
      if (node.kind === "table") border = "#64748b";
      var rect = el("rect", {
        x: box.x, y: box.y, width: box.width, height: box.height,
        rx: 8, ry: 8, fill: "#fff", stroke: border, "stroke-width": 1.2
      }, g);
      var title = el("text", {
        x: box.x + 10, y: box.y + 20, "font-size": 12, "font-weight": 600, fill: "#1f2733"
      }, g);
      title.textContent = node.name;
      var kindLabel = node.kind + (node.objectSubtype ? "/" + node.objectSubtype : "");
      var meta = el("text", {
        x: box.x + 10, y: box.y + 36, "font-size": 10, fill: "#6b7480"
      }, g);
      meta.textContent = kindLabel + " · " + status + " · depth " + node.depth;
      var counts = [];
      if (node.columns && node.columns.length) counts.push(node.columns.length + " cols");
      if (node.associations && node.associations.length) counts.push(node.associations.length + " assoc");
      if (counts.length) {
        var countsText = el("text", { x: box.x + 10, y: box.y + 50, "font-size": 10, fill: "#6b7480" }, g);
        countsText.textContent = counts.join(" · ");
      }
      g.addEventListener("click", function (event) {
        event.stopPropagation();
        selectNode(node.id);
      });
      nodeRects[node.id] = rect;
    })(graph.nodes[n]);
  }

  // --- pan & zoom ---
  var dragging = false, lastX = 0, lastY = 0;
  svg.addEventListener("pointerdown", function (event) {
    dragging = true; lastX = event.clientX; lastY = event.clientY;
    svg.classList.add("dragging");
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener("pointermove", function (event) {
    if (!dragging) return;
    var rect = svg.getBoundingClientRect();
    var dx = (event.clientX - lastX) * view.w / rect.width;
    var dy = (event.clientY - lastY) * view.h / rect.height;
    view.x -= dx; view.y -= dy;
    lastX = event.clientX; lastY = event.clientY;
    svg.setAttribute("viewBox", view.x + " " + view.y + " " + view.w + " " + view.h);
  });
  svg.addEventListener("pointerup", function () { dragging = false; svg.classList.remove("dragging"); });
  svg.addEventListener("wheel", function (event) {
    event.preventDefault();
    var rect = svg.getBoundingClientRect();
    var px = view.x + (event.clientX - rect.left) / rect.width * view.w;
    var py = view.y + (event.clientY - rect.top) / rect.height * view.h;
    var factor = event.deltaY > 0 ? 1.15 : 1 / 1.15;
    var w = Math.min(Math.max(view.w * factor, world.w / 40), world.w * 2);
    var h = w * view.h / view.w;
    view.x = px - (px - view.x) * w / view.w;
    view.y = py - (py - view.y) * h / view.h;
    view.w = w; view.h = h;
    svg.setAttribute("viewBox", view.x + " " + view.y + " " + view.w + " " + view.h);
  }, { passive: false });

  // --- inspector ---
  var titleEl = document.getElementById("inspector-title");
  var tabsEl = document.getElementById("inspector-tabs");
  var panelEl = document.getElementById("inspector-panel");
  var currentTab = "interface";
  var selectedNode = null, selectedEdge = null;

  function setActiveTab(name) {
    currentTab = name;
    var buttons = tabsEl.querySelectorAll("button");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].className = buttons[i].getAttribute("data-tab") === name ? "active" : "";
    }
  }
  tabsEl.addEventListener("click", function (event) {
    var name = event.target.getAttribute && event.target.getAttribute("data-tab");
    if (!name) return;
    setActiveTab(name);
    render();
  });

  function clearText(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function text(parent, value, className) {
    var span = document.createElement("span");
    span.textContent = value;
    if (className) span.className = className;
    parent.appendChild(span);
    return span;
  }
  function tag(parent, value, className) {
    var span = document.createElement("span");
    span.textContent = value;
    span.className = "tag" + (className ? " " + className : "");
    parent.appendChild(span);
    return span;
  }

  function render() {
    clearText(panelEl);
    if (selectedNode) renderNode(selectedNode);
    else if (selectedEdge) renderEdge(selectedEdge);
  }

  function renderNode(node) {
    titleEl.textContent = node.name;

    var iface = document.createElement("div");
    var cols = node.columns || [];
    var h = document.createElement("h3"); h.textContent = "Elements (" + cols.length + ")"; iface.appendChild(h);
    if (cols.length) {
      var table = document.createElement("table");
      var thead = document.createElement("thead");
      var hr = document.createElement("tr");
      ["Name", "Key", "Type", "Expression"].forEach(function (label) {
        var th = document.createElement("th"); th.textContent = label; hr.appendChild(th);
      });
      thead.appendChild(hr); table.appendChild(thead);
      var tbody = document.createElement("tbody");
      cols.forEach(function (col) {
        var tr = document.createElement("tr");
        var td1 = document.createElement("td"); text(td1, col.name, "strong"); tr.appendChild(td1);
        var td2 = document.createElement("td"); text(td2, col.isKey ? "key" : ""); tr.appendChild(td2);
        var td3 = document.createElement("td"); text(td3, col.type || "—"); tr.appendChild(td3);
        var td4 = document.createElement("td");
        if (col.expression) { var code = document.createElement("code"); code.textContent = col.expression; td4.appendChild(code); }
        else text(td4, "—");
        tr.appendChild(td4);
        tbody.appendChild(tr);
      });
      table.appendChild(tbody); iface.appendChild(table);
    } else {
      var none = document.createElement("p"); none.className = "hint";
      none.textContent = "No output elements captured."; iface.appendChild(none);
    }

    var assocs = node.associations || [];
    var h2 = document.createElement("h3"); h2.textContent = "Associations (" + assocs.length + ")"; iface.appendChild(h2);
    if (assocs.length) {
      assocs.forEach(function (assoc) { iface.appendChild(associationBlock(assoc)); });
    } else {
      var none2 = document.createElement("p"); none2.className = "hint";
      none2.textContent = "No associations declared."; iface.appendChild(none2);
    }
    if (currentTab === "interface") panelEl.appendChild(iface);

    if (currentTab === "implementation") {
      var impl = document.createElement("div");
      var outgoing = graph.edges.filter(function (edge) { return edge.from === node.id; });
      var primary = outgoing.filter(function (edge) { return (edge.sourceRole || (edge.relationship || {}).kind) === "primary"; });
      var joins = outgoing.filter(function (edge) { return (edge.sourceRole || (edge.relationship || {}).kind) === "join"; });

      var h3 = document.createElement("h3"); h3.textContent = "Main FROM source"; impl.appendChild(h3);
      if (primary.length) {
        primary.forEach(function (edge) {
          var p = document.createElement("p");
          text(p, (edge.relationship || {}).right ? edge.relationship.right.name : edge.to, "strong");
          impl.appendChild(p);
        });
      } else {
        var p1 = document.createElement("p"); p1.className = "hint"; p1.textContent = "No primary source captured."; impl.appendChild(p1);
      }

      var h4 = document.createElement("h3"); h4.textContent = "Joins (" + joins.length + ")"; impl.appendChild(h4);
      if (joins.length) {
        joins.forEach(function (edge) {
          var rel = edge.relationship || {};
          var div = document.createElement("div"); div.className = "assoc";
          var line = document.createElement("div");
          text(line, (edge.joinType || rel.joinType || "join") + " ", "strong");
          text(line, rel.right ? rel.right.name : edge.to);
          if (rel.alias) text(line, " as " + rel.alias);
          div.appendChild(line);
          if (rel.condition) {
            var code = document.createElement("code"); code.textContent = rel.condition; div.appendChild(code);
          }
          impl.appendChild(div);
        });
      } else {
        var p2 = document.createElement("p"); p2.className = "hint"; p2.textContent = "No explicit JOINs in the defining view."; impl.appendChild(p2);
      }

      var h5 = document.createElement("h3"); h5.textContent = "Association declarations (" + assocs.length + ")"; impl.appendChild(h5);
      var note = document.createElement("p"); note.className = "hint";
      note.textContent = "Associations are relationship declarations, not executed JOINs."; impl.appendChild(note);
      assocs.forEach(function (assoc) { impl.appendChild(associationBlock(assoc)); });

      var h6 = document.createElement("h3"); h6.textContent = "WHERE / GROUP BY / HAVING / parameters"; impl.appendChild(h6);
      var p3 = document.createElement("p"); p3.className = "hint";
      p3.textContent = "Not captured by the current analysis pipeline."; impl.appendChild(p3);
      panelEl.appendChild(impl);
    }

    if (currentTab === "source") {
      var src = document.createElement("div");
      var sourceText = (data.sources || {})[node.id];
      if (sourceText) {
        var pre = document.createElement("pre"); pre.className = "source";
        pre.textContent = sourceText;
        src.appendChild(pre);
      } else {
        var p4 = document.createElement("p"); p4.className = "hint";
        p4.textContent = "No stored source was included in this export for " + node.name + ".";
        src.appendChild(p4);
      }
      panelEl.appendChild(src);
    }
  }

  function associationBlock(assoc) {
    var div = document.createElement("div"); div.className = "assoc";
    var line = document.createElement("div");
    text(line, assoc.name, "strong");
    text(line, " → " + assoc.target);
    if (assoc.cardinality) tag(line, assoc.cardinality);
    if (assoc.associationKind === "composition") tag(line, "composition");
    if (assoc.usedInProjection === false) tag(line, "unused", "unused");
    div.appendChild(line);
    if (assoc.condition) {
      var details = document.createElement("details");
      var summary = document.createElement("summary"); summary.textContent = "ON condition";
      details.appendChild(summary);
      var code = document.createElement("code"); code.textContent = assoc.condition;
      details.appendChild(code);
      div.appendChild(details);
    }
    return div;
  }

  function renderEdge(edge) {
    var rel = edge.relationship || {};
    titleEl.textContent = (rel.alias || edge.from) + " → " + edge.to;
    var div = document.createElement("div");
    var p = document.createElement("p");
    text(p, "From ", "muted"); text(p, edge.from, "strong");
    text(p, " to ", "muted"); text(p, edge.to, "strong");
    div.appendChild(p);
    var p2 = document.createElement("p");
    text(p2, "Relationship: " + (edge.sourceRole || rel.kind || "primary"));
    if (rel.joinType) text(p2, " (" + rel.joinType + ")");
    if (rel.cardinality) text(p2, " · " + rel.cardinality);
    div.appendChild(p2);
    if (rel.condition) {
      var p3 = document.createElement("p");
      var code = document.createElement("code"); code.textContent = rel.condition;
      p3.appendChild(code); div.appendChild(p3);
    }
    if (rel.predicates && rel.predicates.length) {
      var h = document.createElement("h3"); h.textContent = "ON predicates"; div.appendChild(h);
      var ul = document.createElement("ul");
      rel.predicates.forEach(function (predicate) {
        var li = document.createElement("li");
        var code2 = document.createElement("code"); code2.textContent = predicate.text;
        li.appendChild(code2); ul.appendChild(li);
      });
      div.appendChild(ul);
    }
    panelEl.appendChild(div);
  }

  function selectNode(id) {
    selectedNode = nodesById[id] || null;
    selectedEdge = null;
    if (!selectedNode) return;
    titleEl.textContent = selectedNode.name;
    tabsEl.style.display = "flex";
    setActiveTab("interface");
    highlight();
    render();
  }

  function selectEdge(edge, visiblePath, style) {
    selectedNode = null;
    selectedEdge = edge;
    tabsEl.style.display = "none";
    highlight();
    visiblePath.setAttribute("stroke-width", 3);
    render();
  }

  function highlight() {
    for (var id in nodeRects) {
      var selected = selectedNode && id === selectedNode.id;
      nodeRects[id].setAttribute("stroke-width", selected ? 2.6 : 1.2);
      nodeRects[id].setAttribute("stroke", selected ? "#2563eb" : nodeRects[id].getAttribute("data-base") || nodeRects[id].getAttribute("stroke"));
    }
  }

  svg.addEventListener("click", function () {
    selectedNode = null; selectedEdge = null;
    tabsEl.style.display = "none";
    titleEl.textContent = "Select a node or edge";
    clearText(panelEl);
    var hint = document.createElement("p"); hint.className = "hint";
    hint.textContent = "Click a node to inspect its interface, implementation and source.";
    panelEl.appendChild(hint);
    highlight();
  });

  document.getElementById("download-json").addEventListener("click", function () {
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = data.graph.rootId.replace(/[^A-Za-z0-9._-]+/g, "-") + "-graph.json";
    a.click();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 0);
  });
})();
`;
