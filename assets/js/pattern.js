/* Accessible 3x3 local pattern entry; pointer strokes and keyboard clicks. */
(() => {
  window.MLGPattern = function (container) {
    let points = [],
      activePointer = null;
    container.innerHTML =
      '<div class="mlg-pattern" role="group" aria-label="Clique nos pontos ou arraste para desenhar. Use pelo menos 4 pontos. Tab e espaço também funcionam."></div><button type="button" data-reset>Limpar desenho</button><output aria-live="polite">Clique ou arraste por pelo menos 4 pontos.</output>';
    const grid = container.querySelector(".mlg-pattern"),
      out = container.querySelector("output");
    grid.style.cssText =
      "user-select:none;-webkit-user-select:none;touch-action:none;position:relative";
    const ns = "http://www.w3.org/2000/svg",
      svg = document.createElementNS(ns, "svg"),
      line = document.createElementNS(ns, "polyline");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    svg.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible";
    line.setAttribute("fill", "none");
    line.setAttribute("stroke", "var(--accent-blue,#168aff)");
    line.setAttribute("stroke-width", "2");
    line.setAttribute("stroke-linecap", "round");
    line.setAttribute("stroke-linejoin", "round");
    svg.append(line);
    // SVG is a sibling so the grid retains exactly nine accessible buttons.
    const wrap = document.createElement("div");
    wrap.style.cssText = "position:relative;width:fit-content;margin:auto";
    grid.before(wrap);
    wrap.append(svg, grid);
    const center = (n) => {
      const r = grid.getBoundingClientRect(),
        b = grid.children[n - 1].getBoundingClientRect();
      return r.width
        ? [
            ((b.x + b.width / 2 - r.x) * 100) / r.width,
            ((b.y + b.height / 2 - r.y) * 100) / r.height,
          ]
        : [
            ((((n - 1) % 3) + 0.5) * 100) / 3,
            ((Math.floor((n - 1) / 3) + 0.5) * 100) / 3,
          ];
    };
    function paint(tail) {
      line.setAttribute(
        "points",
        [...points.map(center), ...(tail && points.length ? [tail] : [])]
          .map((p) => p.join(","))
          .join(" "),
      );
    }

    grid.addEventListener("selectstart", (e) => e.preventDefault());
    grid.addEventListener("dragstart", (e) => e.preventDefault());
    function clear() {
      points = [];
      [...grid.children].forEach((b) => b.classList.remove("chosen"));
      paint();
    }
    function add(n) {
      if (points.includes(n)) return;
      points.push(n);
      grid.children[n - 1].classList.add("chosen");
      out.textContent = points.length + " pontos selecionados";
      paint();
    }
    for (let n = 1; n <= 9; n++) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "●";
      b.dataset.point = n;
      b.draggable = false;
      b.style.cssText =
        "user-select:none;-webkit-user-select:none;touch-action:none";
      b.setAttribute("aria-label", "Ponto " + n);
      // Mouse/touch strokes are handled by pointer events; keyboard activation
      // has detail=0 and must keep the existing sequence.
      b.onclick = (e) => {
        if (e.detail === 0) add(n);
      };
      grid.append(b);
    }
    grid.onpointerdown = (e) => {
      if (e.button !== 0 || activePointer !== null) return;
      e.preventDefault();
      activePointer = e.pointerId;
      const point = e.target.closest("[data-point]");
      if (point && grid.contains(point)) add(Number(point.dataset.point));
      grid.setPointerCapture(e.pointerId);
    };
    grid.onpointermove = (e) => {
      if (e.pointerId !== activePointer) return;
      e.preventDefault();
      const b = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest("[data-point]");
      if (b && grid.contains(b)) add(Number(b.dataset.point));
      const r = grid.getBoundingClientRect();
      if (r.width)
        paint([
          ((e.clientX - r.x) * 100) / r.width,
          ((e.clientY - r.y) * 100) / r.height,
        ]);
    };
    const stop = (e) => {
      if (e.pointerId !== activePointer) return;
      e.preventDefault();
      activePointer = null;
      paint();
      if (grid.hasPointerCapture?.(e.pointerId))
        grid.releasePointerCapture(e.pointerId);
    };
    grid.onpointerup = grid.onpointercancel = grid.onlostpointercapture = stop;
    container.querySelector("[data-reset]").onclick = () => {
      clear();
      out.textContent = "Desenho limpo";
    };
    return () => points.join("");
  };
})();
