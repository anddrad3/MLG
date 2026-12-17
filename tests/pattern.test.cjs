const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  { JSDOM } = require("jsdom");
test("pattern drag prevents selection, captures the stroke and keeps keyboard entry", () => {
  const dom = new JSDOM('<div id="pattern"></div>', {
      runScripts: "outside-only",
    }),
    w = dom.window;
  try {
    w.eval(fs.readFileSync("assets/js/pattern.js", "utf8"));
    const container = w.document.getElementById("pattern"),
      value = w.MLGPattern(container),
      grid = container.querySelector(".mlg-pattern");
    let capture = null;
    grid.setPointerCapture = (id) => (capture = id);
    grid.hasPointerCapture = (id) => capture === id;
    grid.releasePointerCapture = () => (capture = null);
    const pointer = (target, type, button = 0) => {
      const e = new w.MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button,
      });
      Object.defineProperty(e, "pointerId", { value: 7 });
      target.dispatchEvent(e);
      return e;
    };
    assert.equal(
      pointer(grid.children[0], "pointerdown").defaultPrevented,
      true,
    );
    assert.equal(capture, 7);
    for (const n of [2, 5, 9]) {
      w.document.elementFromPoint = () => grid.children[n - 1];
      assert.equal(pointer(grid, "pointermove").defaultPrevented, true);
    }
    pointer(grid, "pointerup");
    assert.equal(value(), "1259");
    assert.equal(capture, null);
    pointer(grid.children[3], "pointerdown");
    pointer(grid, "pointerup");
    assert.equal(value(), "12594");
    assert.equal(
      container.querySelector("polyline").getAttribute("points").split(" ")
        .length,
      5,
    );
    pointer(grid.children[2], "pointerdown", 2);
    assert.equal(value(), "12594");
    assert.equal(grid.style.userSelect, "none");
    assert.equal(grid.style.touchAction, "none");
    const selection = new w.Event("selectstart", { cancelable: true });
    grid.dispatchEvent(selection);
    assert.equal(selection.defaultPrevented, true);
    container.querySelector("[data-reset]").click();
    for (const n of [1, 4, 5, 9]) grid.children[n - 1].click();
    assert.equal(value(), "1459");
  } finally {
    w.close();
  }
});
test("medium policy accepts requested minimum and rejects numeric sequences", () => {
  const p = require("../assets/js/credentials.js");
  assert.deepEqual(
    [
      p.inspect("V7!pR9#m").valid,
      p.inspect("V7!pR9#m").strong,
      p.inspect("V7!pR9#m").label,
    ],
    [true, false, "Média"],
  );
  for (const weak of ["abcdef12", "Ab!2", "Ab!456xy", "Ab!654xy", "n5!ry8&q"])
    assert.equal(p.inspect(weak).valid, false, weak);
  for (const valid of ["Abc!9fGt", "Aaaaa!5zR", "A!99887766x"])
    assert.equal(p.inspect(valid).valid, true);
  for (let i = 0; i < 30; i++)
    assert.equal(p.inspect(p.suggest()).strong, true);
});
