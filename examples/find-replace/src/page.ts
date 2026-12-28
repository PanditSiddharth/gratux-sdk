/** The panel UI. Plain inline HTML/JS; file text is only ever set with textContent. */
export const PAGE = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 8px; background: #1e1e1e; color: #d4d4d4; font: 13px sans-serif; }
  input[type=text], select { width: 100%; padding: 8px; margin-bottom: 6px; background: #3c3c3c;
    color: #fff; border: 1px solid #555; border-radius: 6px; font: 13px monospace; }
  .row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; align-items: center; }
  button { padding: 7px 11px; border: 0; border-radius: 6px; background: #333337; color: #d4d4d4; }
  button.on { background: #0e639c; color: #fff; }
  button.main { background: #0e639c; color: #fff; flex: 1; }
  button.danger { background: #a1452f; color: #fff; }
  #status { color: #9a9a9a; margin: 4px 0; min-height: 16px; }
  .file { color: #9cdcfe; margin: 8px 0 2px; word-break: break-all; }
  .hit { padding: 4px 6px; border-radius: 4px; background: #252526; margin-bottom: 2px;
    font: 12px monospace; white-space: pre-wrap; word-break: break-all; }
  .old { background: #5a2d2d; text-decoration: line-through; }
  .new { background: #2d4a2d; }
  .num { color: #858585; }
  details { margin-top: 8px; }
  summary { color: #9a9a9a; padding: 6px 0; }
</style>
</head>
<body>
  <input type="text" id="find" placeholder="Find" autocapitalize="off" autocomplete="off">
  <input type="text" id="replace" placeholder="Replace with" autocapitalize="off" autocomplete="off">
  <div class="row">
    <button data-opt="matchCase" title="Match case">Aa</button>
    <button data-opt="wholeWord" title="Whole word">Word</button>
    <button data-opt="regex" title="Regular expression">.*</button>
    <button data-opt="preserveCase" title="Keep the case of each match">Keep case</button>
  </div>
  <select id="scope">
    <option value="file">Current file</option>
    <option value="selection">Selection only</option>
    <option value="project">Whole project</option>
  </select>
  <input type="text" id="filter" placeholder="Project files, e.g. .ts .css src/" style="display:none">
  <div class="row">
    <button class="main" id="search">Find</button>
    <button class="main" id="apply">Replace all</button>
    <button id="undo">Undo</button>
  </div>
  <div id="status"></div>
  <div id="results"></div>
  <details>
    <summary>Line tools (selection, or the whole file)</summary>
    <div class="row">
      <button data-tool="trim">Trim spaces</button>
      <button data-tool="noBlank">Remove blank lines</button>
      <button data-tool="oneBlank">Merge blank lines</button>
      <button data-tool="tabs">Tabs to spaces</button>
      <button data-tool="sort">Sort lines</button>
      <button data-tool="unique">Remove duplicates</button>
      <button data-tool="reverse">Reverse lines</button>
    </div>
    <div class="row">
      <button data-case="upper">Matches to UPPER</button>
      <button data-case="lower">Matches to lower</button>
    </div>
  </details>
<script>
(function () {
  function $(id) { return document.getElementById(id); }
  var opts = { matchCase: false, wholeWord: false, regex: false, preserveCase: false };
  var armed = false;
  var timer = null;

  function send(message) {
    if (typeof acquireGratuxApi === "function") acquireGratuxApi().postMessage(message);
  }
  function query() {
    return {
      find: $("find").value, replace: $("replace").value,
      matchCase: opts.matchCase, wholeWord: opts.wholeWord, regex: opts.regex, preserveCase: opts.preserveCase
    };
  }
  function request(type, extra) {
    var message = { type: type, query: query(), scope: $("scope").value, filter: $("filter").value };
    for (var key in extra || {}) message[key] = extra[key];
    $("status").textContent = "Working...";
    send(message);
  }
  function disarm() {
    armed = false;
    $("apply").textContent = "Replace all";
    $("apply").classList.remove("danger");
  }
  function changed() {
    disarm();
    clearTimeout(timer);
    if ($("scope").value !== "project" && $("find").value) timer = setTimeout(function () { request("search"); }, 350);
  }

  ["find", "replace", "filter"].forEach(function (id) { $(id).addEventListener("input", changed); });
  $("scope").addEventListener("change", function () {
    $("filter").style.display = $("scope").value === "project" ? "block" : "none";
    $("results").textContent = "";
    $("status").textContent = "";
    changed();
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-opt]"), function (button) {
    button.addEventListener("click", function () {
      var name = button.getAttribute("data-opt");
      opts[name] = !opts[name];
      button.classList.toggle("on", opts[name]);
      changed();
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-tool]"), function (button) {
    button.addEventListener("click", function () { request("tool", { tool: button.getAttribute("data-tool") }); });
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-case]"), function (button) {
    button.addEventListener("click", function () { request("replace", { transform: button.getAttribute("data-case") }); });
  });
  $("search").addEventListener("click", function () { request("search"); });
  $("undo").addEventListener("click", function () { request("undo"); });
  $("apply").addEventListener("click", function () {
    // Project-wide replace needs a second tap.
    if ($("scope").value === "project" && !armed) {
      armed = true;
      $("apply").textContent = "Tap again to replace";
      $("apply").classList.add("danger");
      request("search");
      return;
    }
    disarm();
    request("replace");
  });

  function part(parent, className, text) {
    var span = document.createElement("span");
    span.className = className;
    span.textContent = text;
    parent.appendChild(span);
  }

  window.addEventListener("message", function (event) {
    var data = event.data || {};
    if (data.type === "status") {
      $("status").textContent = data.text;
      if (data.clear) $("results").textContent = "";
      return;
    }
    if (data.type !== "results") return;
    $("status").textContent = data.text;
    var box = $("results");
    box.textContent = "";
    data.files.forEach(function (file) {
      var head = document.createElement("div");
      head.className = "file";
      head.textContent = file.name + " (" + file.total + ")";
      box.appendChild(head);
      file.matches.forEach(function (match) {
        var row = document.createElement("div");
        row.className = "hit";
        part(row, "num", match.line + "  ");
        part(row, "", match.before);
        part(row, "old", match.text);
        if ($("replace").value) part(row, "new", match.next);
        part(row, "", match.after);
        row.addEventListener("click", function () {
          send({ type: "open", path: file.path, line: match.line, column: match.column });
        });
        box.appendChild(row);
      });
    });
  });
})();
</script>
</body>
</html>`;
