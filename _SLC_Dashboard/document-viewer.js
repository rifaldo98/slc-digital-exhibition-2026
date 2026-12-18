// Fetch PDF bytes in the gallery so native "always download PDFs" settings
// do not turn an Open Project action into a download.
import {getDocument, GlobalWorkerOptions} from "./pdfjs/build/pdf.min.mjs";

const library = new URL("./pdfjs/", import.meta.url);
GlobalWorkerOptions.workerSrc = new URL("build/pdf.worker.min.mjs", library).href;

function addLinks(container, viewport, annotations) {
  // The Grade 10 Word submissions include Canva links. Only follow a web
  // address after the visitor selects it. No document or slide is uploaded.
  for (const item of annotations) {
    if (item.subtype !== "Link" || !item.rect || !/^https?:\/\//i.test(item.url || "")) continue;
    const [x, y, x2, y2] = viewport.convertToViewportRectangle(item.rect);
    const a = document.createElement("a");
    a.href = item.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.title = "Open link in a new tab";
    a.setAttribute("aria-label", a.title + " · " + a.hostname);
    Object.assign(a.style, {
      left: Math.min(x, x2) + "px", top: Math.min(y, y2) + "px",
      width: Math.abs(x2 - x) + "px", height: Math.abs(y2 - y) + "px"
    });
    container.append(a);
  }
}

export async function display(file, stage, signal) {
  const office = file.type !== "pdf";
  const slides = ["ppt", "pptx"].includes(file.type);
  const unit = slides ? "Slide" : "Page";
  const view = document.getElementById("documentTemplate").content.firstElementChild.cloneNode(true);
  const scroll = view.querySelector(".documentScroll");
  const sheet = view.querySelector(".documentPage");
  const status = view.querySelector(".documentStatus");
  const field = view.querySelector("input");
  const control = name => view.querySelector('[data-do="' + name + '"]');
  const tools = view.querySelector(".documentTools");
  tools.hidden = true;
  status.textContent = office && !file.previewUrl ? "Preparing a local preview… The first visit may take a moment." : "Loading PDF…";
  stage.replaceChildren(view);
  const response = file.previewUrl
    ? await fetch(file.previewUrl, {signal})
    : await fetch("/api/document", {
        method:"POST", signal,
        headers: {"X-Exhibition":"preview", "X-Document-Id":file.documentId}
      });
  if (!response.ok) throw Error(office && !file.previewUrl ? "Office export failed" : "Document unavailable");
  const data = await response.arrayBuffer();
  if (signal.aborted) return;
  const loading = getDocument({
    data, isEvalSupported:false,
    cMapUrl:new URL("cmaps/", library).href, cMapPacked:true,
    standardFontDataUrl:new URL("standard_fonts/", library).href,
    wasmUrl:new URL("wasm/", library).href, iccUrl:new URL("iccs/", library).href
  });
  let render, timer, version = 0, number = 1, zoom = 1;
  signal.addEventListener("abort", () => {
    clearTimeout(timer);
    version++;
    render?.cancel();
    loading.destroy().catch(() => {});
  }, {once:true});
  const pdf = await loading.promise;
  if (signal.aborted) return;
  tools.hidden = false;
  field.setAttribute("aria-label", unit + " number");
  field.max = pdf.numPages;
  view.querySelector("[data-pages]").textContent = "/ " + pdf.numPages;
  for (const [key, label] of [["prev","Previous"], ["next","Next"]]) {
    control(key).title = label + " " + unit.toLowerCase();
    control(key).setAttribute("aria-label", control(key).title);
  }

  async function draw() {
    const id = ++version;
    render?.cancel();
    field.value = number;
    control("prev").disabled = number <= 1;
    control("next").disabled = number >= pdf.numPages;
    control("less").disabled = zoom <= 0.6;
    control("more").disabled = zoom >= 4;
    status.hidden = false;
    status.textContent = unit + " " + number + " of " + pdf.numPages + "…";
    try {
      const page = await pdf.getPage(number);
      if (id !== version) return;
      const units = page.getViewport({scale:1});
      const fit = Math.min((scroll.clientWidth - 24) / units.width, (scroll.clientHeight - 24) / units.height);
      const viewport = page.getViewport({scale:Math.max(.01,fit * zoom)});
      // Limit the backing bitmap for high-DPI touch panels and large posters.
      const ratio = Math.min(Math.max(devicePixelRatio, 1.4),
        Math.sqrt(14000000 / (viewport.width * viewport.height)),
        8192 / Math.max(viewport.width, viewport.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width * ratio);
      canvas.height = Math.ceil(viewport.height * ratio);
      canvas.style.width = viewport.width + "px";
      canvas.style.height = viewport.height + "px";
      canvas.setAttribute("aria-label", unit + " " + number + " of " + pdf.numPages);
      render = page.render({canvas, viewport, transform:[ratio,0,0,ratio,0,0]});
      await render.promise;
      if (id !== version) return;
      sheet.replaceChildren(canvas);
      scroll.scrollTo(Math.max(0, (scroll.scrollWidth - scroll.clientWidth) / 2), 0);
      status.hidden = true;
      const links = await page.getAnnotations().catch(() => []);
      if (id === version) addLinks(sheet, viewport, links);
      page.cleanup();
    } catch (error) {
      if (id !== version || signal.aborted) return;
      console.error("Page rendering failed", error);
      sheet.replaceChildren();
      status.textContent = "This page could not be displayed. Try another page or use Download.";
    }
  }
  function go(n) {
    number = Math.min(pdf.numPages, Math.max(1, Math.trunc(n) || 1));
    draw();
  }
  function magnify(z) {
    zoom = Math.min(4, Math.max(0.6, z));
    draw();
  }
  control("prev").onclick = () => go(number - 1);
  control("next").onclick = () => go(number + 1);
  control("less").onclick = () => magnify(zoom / 1.25);
  control("more").onclick = () => magnify(zoom * 1.25);
  control("fit").onclick = () => magnify(1);
  field.onchange = () => go(field.valueAsNumber);
  field.onkeydown = event => { if (event.key === "Enter") field.blur(); };
  document.addEventListener("keydown", event => {
    if (event.target === field || event.altKey || event.ctrlKey || event.metaKey) return;
    if (["PageDown","ArrowRight"].includes(event.key)) go(number + 1);
    else if (["PageUp","ArrowLeft"].includes(event.key)) go(number - 1);
    else return;
    event.preventDefault();
  }, {signal});
  window.addEventListener("resize", () => {
    clearTimeout(timer);
    timer = setTimeout(draw, 120);
  }, {signal});
  await draw();
}
