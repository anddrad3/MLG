/* Accessible 3x3 local pattern entry; pointer strokes and keyboard clicks. */
(() => {
  window.MLGPattern = function (container) {
    let points = [], activePointer = null;
    container.innerHTML = '<div class="mlg-pattern" role="group" aria-label="Arraste entre pelo menos 4 pontos para desenhar. Use Tab e espaço pelo teclado."></div><button type="button" data-reset>Limpar desenho</button><output aria-live="polite"></output>';
    const grid = container.querySelector('.mlg-pattern'), out = container.querySelector('output');
    grid.style.cssText = 'user-select:none;-webkit-user-select:none;touch-action:none';
    grid.addEventListener('selectstart', e => e.preventDefault());
    grid.addEventListener('dragstart', e => e.preventDefault());
    function clear() {
      points = [];
      [...grid.children].forEach(b => b.classList.remove('chosen'));
    }
    function add(n) {
      if (points.includes(n)) return;
      points.push(n);
      grid.children[n - 1].classList.add('chosen');
      out.textContent = points.length + ' pontos selecionados';
    }
    for (let n = 1; n <= 9; n++) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = '●'; b.dataset.point = n;
      b.draggable = false;
      b.style.cssText = 'user-select:none;-webkit-user-select:none;touch-action:none';
      b.setAttribute('aria-label', 'Ponto ' + n);
      // Mouse/touch strokes are handled by pointer events; keyboard activation
      // has detail=0 and must keep the existing sequence.
      b.onclick = e => { if (e.detail === 0) add(n); };
      grid.append(b);
    }
    grid.onpointerdown = e => {
      if (e.button !== 0 || activePointer !== null) return;
      e.preventDefault();
      activePointer = e.pointerId;
      clear();
      const point = e.target.closest('[data-point]');
      if (point && grid.contains(point)) add(Number(point.dataset.point));
      grid.setPointerCapture(e.pointerId);
    };
    grid.onpointermove = e => {
      if (e.pointerId !== activePointer) return;
      e.preventDefault();
      const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-point]');
      if (b && grid.contains(b)) add(Number(b.dataset.point));
    };
    const stop = e => {
      if (e.pointerId !== activePointer) return;
      e.preventDefault(); activePointer = null;
      if (grid.hasPointerCapture?.(e.pointerId)) grid.releasePointerCapture(e.pointerId);
    };
    grid.onpointerup = grid.onpointercancel = grid.onlostpointercapture = stop;
    container.querySelector('[data-reset]').onclick = () => { clear(); out.textContent = 'Desenho limpo'; };
    return () => points.join('');
  };
})();
