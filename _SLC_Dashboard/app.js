"use strict";

const $ = id => document.getElementById(id);
const staticSite = document.documentElement.hasAttribute("data-static");
const grades = [7, 8, 9, 10, 11, 12];
const pageSize = 12;
const kinds = {image:"Images", document:"Documents", presentation:"Presentations",
  spreadsheet:"Spreadsheets", web:"Web projects", video:"Video", audio:"Audio", other:"Other files"};
let projects = [];
let group = "all";
let matches = [];
let visible = 0;
let ready = false;
let toastTimer;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function icon(name, cls = "icon") {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", cls);
  svg.setAttribute("aria-hidden", "true");
  for (const id of name.split(" ")) {
    const use = document.createElementNS(ns, "use");
    use.setAttribute("href", "#" + id);
    if (id.startsWith("grade")) {
      for (const [attr, val] of Object.entries({x:"19%", y:"19%", width:"62%", height:"62%"})) {
        use.setAttribute(attr, val);
      }
    }
    svg.append(use);
  }
  if (cls === "ornament") svg.setAttribute("viewBox", "0 0 140 140");
  else svg.setAttribute("viewBox", "0 0 24 24");
  return svg;
}
function count(n, noun = "project") { return n + " " + noun + (n === 1 ? "" : "s"); }
function groupName(name) { return element("span", "groupName " + name.toLowerCase(), name); }
function toast(message) {
  clearTimeout(toastTimer);
  $("toast").textContent = message;
  $("toast").hidden = false;
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, 3500);
}

function renderHome(classes) {
  $("total").textContent = count(projects.length, "Project");
  $("gradeGrid").replaceChildren(...grades.map(number => {
    const card = element("a", "gradeCard");
    card.href = "#grade-" + number;
    const title = "Grade " + number;
    const text = element("div");
    const info = element("div", "gradeInfo");
    const size = projects.filter(p => p.grade === number).length;
    info.append(element("span", "", count(size, "Project")));
    const groups = new Set(classes.filter(g => g.grade === number).map(g => g.group));
    for (const name of groups) info.append(groupName(name));
    const explore = element("span", "explore", "Explore");
    explore.append(icon("arrow"));
    text.append(element("h3", "", title), info, explore);
    card.append(text, icon("medallion grade" + number, "ornament"));
    return card;
  }));
}

function populateFormats() {
  const select = $("format");
  const previous = select.value;
  const files = projects.flatMap(p => p.files);
  select.replaceChildren(new Option("All file types", "all"));
  for (const [key,label] of Object.entries(kinds)) {
    if (files.some(f => f.kind === key)) select.add(new Option(label, "kind:" + key));
  }
  const extensions = element("optgroup");
  extensions.label = "File formats";
  for (const ext of [...new Set(files.map(f => f.type))].sort()) {
    extensions.append(new Option(ext.toUpperCase() || "No extension", "ext:" + ext));
  }
  select.append(extensions);
  select.value = previous;
  if (!select.value) select.value = "all";
}

async function loadCatalog(refresh = false) {
  const button = $("refreshButton");
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.querySelector("span").textContent = staticSite ? "Loading…" : "Scanning…";
  try {
    const response = refresh && !staticSite
      ? await fetch("/api/refresh", {method:"POST", headers:{"X-Exhibition":"refresh"}})
      : await fetch("catalog.json", {cache:"no-store"});
    if (!response.ok) throw Error("Scan failed");
    const data = await response.json();
    projects = data.grades.flatMap(g => g.projects);
    for (const p of projects) {
      p.searchText = [p.title, p.student, p.teamName, p.source, "g" + p.grade, ...(p.members || []),
        ...p.files.map(f => f.path)].join(" ").toLowerCase();
    }
    renderHome(data.grades);
    populateFormats();
    $("notice").hidden = !data.warnings.length;
    $("notice").textContent = count(data.warnings.length, "item") +
      " skipped during scanning. Check folder access and refresh projects.";
    if (!ready) route();
    else if (!$("collection").hidden) filter();
    ready = true;
    if (refresh) toast("Catalog refreshed · " + count(projects.length));
  } catch (error) {
    $("notice").hidden = false;
    $("notice").textContent = location.protocol === "file:"
      ? "Double-click start_dashboard.bat to open this exhibition through the local server."
      : staticSite ? "Could not load the gallery. Check your connection and try Refresh Projects."
      : "Could not load the catalog. Keep the dashboard terminal open and try Refresh Projects.";
    if (!ready) $("total").textContent = "Catalog unavailable";
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.querySelector("span").textContent = "Refresh Projects";
  }
}

function setGroup(value) {
  group = value;
  for (const button of document.querySelectorAll("[data-group]")) {
    button.setAttribute("aria-pressed", String(button.dataset.group === group));
  }
}
function reset() {
  $("query").value = "";
  $("format").value = "all";
  setGroup("all");
  filter();
}
function route() {
  $("query").blur();
  const hash = location.hash.slice(1);
  if (hash.startsWith("document-")) {
    const docId = hash.slice("document-".length);
    const project = projects.find(p => p.files.some(f => f.documentId === docId));
    history.replaceState(null, "", project ? "#grade-" + project.grade : "#all");
    route();
    if (!project) return toast("This document is no longer in the catalog.");
    details(project);
    preview(project.files.find(f => f.documentId === docId));
    return;
  }
  const number = Number(hash.replace(/^grade-/, ""));
  const home = hash !== "all" && !grades.includes(number);
  $("viewer").close();
  $("details").close();
  $("home").hidden = !home;
  $("collection").hidden = home;
  if (!home) {
    $("grade").value = hash === "all" ? "all" : String(number);
    reset();
    $("collectionName").focus({preventScroll:true});
  } else {
    document.title = "SLC Digital Exhibition 2026 · Highfield Bekasi";
  }
  window.scrollTo(0, 0);
}

function matchesWord(project, word) {
  // Match the start of each poster word so a search for Aria does not
  // also select Maria's group via its label or its original filename.
  if (project.teamName && /^[a-z]+(?:'s)?$/.test(word)) {
    return project.searchText.split(/[\s,./_-]+/).some(token => token.startsWith(word));
  }
  if (project.searchText.includes(word)) return true;
  // A team folder may omit one letter present on its poster. Match only
  // complete names with the same first and last letters for this fallback.
  if (word.length < 5 || !project.members?.length) return false;
  return project.members.some(member => {
    const name = member.toLowerCase();
    if (word.length !== name.length + 1 || name[0] !== word[0]) return false;
    for (let i = 1; i < word.length - 1; i++) {
      if (word.slice(0, i) + word.slice(i + 1) === name) return true;
    }
    return false;
  });
}
function filter() {
  const grade = $("grade").value;
  const words = $("query").value.trim().toLowerCase().replaceAll("’", "'").split(/[\s,_]+/);
  const format = $("format").value;
  const all = grade === "all";
  const pool = all ? projects : projects.filter(p => p.grade === Number(grade));
  const heading = all ? "All Projects" : "Grade " + grade;
  $("collectionName").textContent = heading;
  document.title = heading + " · SLC Digital Exhibition 2026";
  $("collectionSize").textContent = count(pool.length);
  matches = pool.filter(p =>
    (group === "all" || p.group === group) &&
    (format === "all" || p.files.some(f => format === "kind:" + f.kind || format === "ext:" + f.type)) &&
    words.every(word => matchesWord(p, word)));
  $("gallery").replaceChildren();
  visible = 0;
  showMore();
  $("empty").hidden = !!matches.length;
  $("empty").querySelector("h2").textContent = !pool.length ? "No projects yet" : "No matching projects";
  $("empty").querySelector("p").textContent = pool.length
    ? "Try another name or clear the filters to see the whole collection."
    : (all ? "No submissions have been added to this exhibition." : heading + " projects will appear here after they’re added and the catalog is refreshed.");
  $("empty").querySelector("a").hidden = all;
}
function showMore() {
  const batch = matches.slice(visible, visible + pageSize);
  const cards = batch.map(projectCard);
  $("gallery").append(...cards);
  visible += batch.length;
  $("more").hidden = visible >= matches.length;
  $("resultCount").textContent = "Showing " + visible + " of " + count(matches.length);
  return cards[0];
}

function badges(p) {
  const line = element("div", "badges");
  line.append(element("span", "", "Grade " + p.grade), groupName(p.group));
  return line;
}
function fileIcon(f) { return icon(["document","other"].includes(f.kind) ? "file" : f.kind); }
function thumbnail(p) {
  const box = element("div", "thumb");
  const fallback = () => {
    const main = p.files[0];
    const tile = element("div", "fallback");
    tile.append(fileIcon(main), element("strong", "", main.type.toUpperCase() || "FILE"));
    box.prepend(tile);
  };
  if (p.thumbnail) {
    const img = element("img");
    img.loading = "lazy";
    img.decoding = "async";
    img.alt = "";
    img.onerror = () => { img.remove(); fallback(); };
    img.src = p.thumbnail;
    box.append(img);
  } else fallback();
  return box;
}
// Reuse thumbnail elements during live search. A refreshed catalog supplies
// new project objects, so its cards and images will be rebuilt automatically.
const projectCards = new WeakMap();
function projectCard(p) {
  if (projectCards.has(p)) return projectCards.get(p);
  const card = element("button", "project");
  const visual = thumbnail(p);
  const team = p.teamName || p.members?.join(", ");
  if (team) visual.classList.add("teamPoster");
  if (p.teamName) visual.classList.add("widePoster");
  if (!team && p.isSingleFile && p.files[0].kind === "image") visual.classList.add("singlePoster");
  visual.append(badges(p));
  const text = element("div", "cardText");
  if (team) text.append(element("span", "teamLabel", "Hinovate"));
  text.append(element("h3", "", p.title));
  if (team) text.append(element("p", "teamNames", team));
  else text.append(element("p", "", p.title === p.student ? p.files[0].name : p.student));
  const row = element("div", "cardFoot");
  const view = element("strong", "", "View Project");
  view.append(icon("arrow"));
  row.append(element("span", "", count(p.fileCount, "file")), view);
  card.append(visual, text, row);
  card.addEventListener("click", () => details(p));
  projectCards.set(p, card);
  return card;
}

function size(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1048576) return Math.ceil(bytes / 1024) + " KB";
  return (bytes / 1048576).toFixed(1) + " MB";
}
const documentTypes = new Set(["pdf", "doc", "docx", "ppt", "pptx"]);
let openDocument;
function previewable(f) {
  return documentTypes.has(f.type) || ["image","video","audio"].includes(f.kind) || ["html","htm","txt"].includes(f.type);
}
function downloadOriginal(file) {
  const a = element("a");
  a.href = staticSite ? (file.downloadUrl || file.url) : file.url + "?download=1";
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
}
function linkTo(anchor, file) {
  // Opening a document in a new tab or via a touch menu also uses the reader.
  anchor.href = file.documentId ? "#document-" + file.documentId : file.url;
  if (previewable(file)) {
    anchor.onclick = event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      preview(file);
    };
  } else anchor.download = file.name;
}
function details(p) {
  $("cover").replaceChildren(thumbnail(p));
  $("projectTitle").textContent = p.title;
  $("badges").replaceChildren(badges(p));
  const team = p.teamName || p.members?.join(", ");
  $("owner").textContent = team ? "Hinovate · " + team :
    (p.isSingleFile ? "Folder · " : "Project folder · ") + p.student;
  $("owner").title = p.student;
  const main = p.files[0];
  const action = $("openProject");
  $("webNote").hidden = !["html", "htm"].includes(main.type);
  action.onclick = () => previewable(main) ? preview(main) : downloadOriginal(main);
  const label = documentTypes.has(main.type) ? "View " + main.type.toUpperCase() :
    previewable(main) ? "Open Project" : "Download original";
  action.replaceChildren(label, icon(previewable(main) ? "arrow" : "download"));
  $("filesTitle").textContent = "Available files (" + p.fileCount + ")";
  $("files").replaceChildren(...p.files.map(f => {
    const a = element("a", "fileLink");
    const label = element("span", "", f.path);
    const info = [f.type.toUpperCase() || "File", size(f.size), previewable(f) ? "Preview" : "Download"];
    label.append(element("small", "", info.join(" · ")));
    a.append(fileIcon(f), label, icon(previewable(f) ? "arrow" : "download"));
    linkTo(a, f);
    return a;
  }));
  $("details").showModal();
  $("details").scrollTop = $("files").scrollTop = 0;
}

async function preview(file) {
  $("previewTitle").textContent = file.name;
  $("save").onclick = () => downloadOriginal(file);
  if (documentTypes.has(file.type)) {
    const controller = new AbortController();
    openDocument = controller;
    $("stage").replaceChildren(element("p", "", "Opening document…"));
    $("viewer").showModal();
    try {
      const reader = await import("./document-viewer.js");
      if (!controller.signal.aborted) await reader.display(file, $("stage"), controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error("Document preview failed", error);
      $("stage").replaceChildren(element("p", "", error.message === "Office export failed" ?
        "Could not prepare this preview. Check that Word or PowerPoint is installed and try again. Download opens the original file." :
        "Could not display this document. Refresh projects or use Download for the original file."));
    }
    return;
  }
  const tag = {image:"img", video:"video", audio:"audio"}[file.kind] || "iframe";
  const node = element(tag);
  node.title = file.name;
  if (tag === "iframe" && file.kind === "web") {
    node.setAttribute("sandbox", "allow-scripts allow-modals");
    node.referrerPolicy = "no-referrer";
  }
  if (tag === "img") node.alt = file.name;
  if (tag === "audio" || tag === "video") node.controls = true;
  node.onerror = () => {
    if (node.isConnected) $("stage").replaceChildren(element("p", "", "Preview unavailable. Download the file or refresh projects."));
  };
  node.src = file.url;
  $("stage").replaceChildren(node);
  $("viewer").showModal();
}

// Mirrored touch panels can send ordinary mouse clicks instead of touch events.
function setupSearchKeyboard() {
  const input = $("query");
  const panel = $("searchKeyboard");
  let numbers = false;
  let shift = false;

  function makeKey(value) {
    const key = element("button");
    key.type = "button";
    key.tabIndex = -1; // Keep Tab moving from the search field to the filters.
    key.dataset.key = value;
    if (value === "Shift" || value === "Backspace") {
      key.append(icon(value === "Shift" ? "keyShift" : "keyDelete"));
      key.setAttribute("aria-label", value);
      if (value === "Shift") key.setAttribute("aria-pressed", String(shift));
    } else {
      key.textContent = value;
    }
    return key;
  }

  function layout() {
    const rows = numbers
      ? [Array.from("1234567890"), Array.from("-_/():&@#"), [..."',?!+;%*", "Backspace"]]
      : [Array.from("qwertyuiop"), Array.from("asdfghjkl"), ["Shift", ..."zxcvbnm", "Backspace"]];
    rows.push([numbers ? "ABC" : "123", "Clear", "Space", ".", "Done"]);
    panel.replaceChildren(...rows.map(values => {
      const row = element("div", "keyRow");
      row.append(...values.map(makeKey));
      return row;
    }));
  }

  input.addEventListener("click", () => {
    if (!panel.hidden) return;
    numbers = shift = false;
    layout();
    panel.hidden = false;
    // Leave the search and the first results above the keyboard.
    input.closest(".galleryBody").scrollIntoView({block:"start", behavior:"instant"});
  });
  input.addEventListener("blur", () => { panel.hidden = true; });
  input.addEventListener("keydown", event => {
    if (!event.isComposing && ["Escape", "Enter"].includes(event.key)) {
      event.preventDefault();
      input.blur();
    }
  });
  // Keep focus and the selection in the search field while tapping keys.
  panel.addEventListener("pointerdown", event => event.preventDefault());
  panel.addEventListener("click", event => {
    const key = event.target.closest("button")?.dataset.key;
    if (!key) return;
    if (key === "Done") return input.blur();
    if (key === "123" || key === "ABC" || key === "Shift") {
      if (key === "Shift") shift = !shift;
      else { numbers = !numbers; shift = false; }
      layout();
      return;
    }
    let start = input.selectionStart;
    let end = input.selectionEnd;
    let text = "";
    if (key === "Clear") {
      start = 0;
      end = input.value.length;
    } else if (key === "Backspace") {
      if (start === end && start > 0) start -= Array.from(input.value.slice(0, start)).pop().length;
    } else {
      text = key === "Space" ? " " : shift ? key.toUpperCase() : key;
      if (shift) { shift = false; layout(); }
    }
    input.setRangeText(text, start, end, "end");
    input.dispatchEvent(new Event("input", {bubbles:true}));
  });
}

setupSearchKeyboard();
for (const n of grades) $("grade").add(new Option("Grade " + n, n));
for (const button of document.querySelectorAll("[data-group]")) {
  button.onclick = () => { setGroup(button.dataset.group); filter(); };
}
$("grade").onchange = () => {
  const grade = $("grade").value;
  history.replaceState(null, "", grade === "all" ? "#all" : "#grade-" + grade);
  filter();
};
$("format").onchange = $("query").oninput = filter;
$("clear").onclick = reset;
$("more").onclick = () => showMore()?.focus({preventScroll:true});
$("backGallery").onclick = $("close").onclick = () => $("details").close();
$("backProject").onclick = () => $("viewer").close();
$("viewer").onclose = () => {
  openDocument?.abort();
  openDocument = null;
  $("stage").replaceChildren();
};
$("details").onclick = event => {
  if (event.target !== $("details")) return;
  const rect = $("details").getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom) $("details").close();
};
$("refreshButton").onclick = () => loadCatalog(true);
$("fullscreen").onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    toast("Fullscreen is unavailable. Try F11 in a desktop browser.");
  }
};
document.addEventListener("fullscreenchange", () => {
  const full = !!document.fullscreenElement;
  const label = full ? "Exit Fullscreen" : "Fullscreen";
  const button = $("fullscreen");
  button.title = label;
  button.setAttribute("aria-label", label);
  button.replaceChildren(icon(full ? "contract" : "expand"), element("span", "", label));
});
window.addEventListener("hashchange", route);
loadCatalog();
