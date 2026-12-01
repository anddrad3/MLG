const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  { JSDOM, VirtualConsole } = require("jsdom");
test("vendored PDF exporter creates consecutive tables with current jsPDF and AutoTable", () => {
  const dom = new JSDOM("<html><body></body></html>", {
      runScripts: "outside-only",
      virtualConsole: new VirtualConsole(),
    }),
    w = dom.window;
  try {
    for (const file of ["jspdf.min.js", "jspdf-autotable.min.js"])
      w.eval(fs.readFileSync("assets/vendor/" + file, "utf8"));
    assert.equal(w.jspdf.jsPDF.version, "4.2.1");
    const doc = new w.jspdf.jsPDF();
    doc.text("Financeiro ficticio", 14, 20);
    doc.autoTable({
      head: [["Entrada", "Valor"]],
      body: [["Salario teste", "100,00"]],
      startY: 30,
    });
    const y = doc.lastAutoTable.finalY;
    doc.autoTable({
      head: [["Despesa", "Valor"]],
      body: [["Mercado teste", "20,00"]],
      startY: y + 10,
    });
    assert.ok(doc.lastAutoTable.finalY > y);
    const pdf = doc.output();
    assert.ok(pdf.startsWith("%PDF-"));
    assert.ok(pdf.includes("Salario teste"));
    assert.ok(pdf.includes("Mercado teste"));
  } finally {
    w.close();
  }
});
