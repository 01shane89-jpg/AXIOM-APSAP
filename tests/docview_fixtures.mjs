// Small documents made in memory for the document viewer's tests: a PDF with pages of several sizes, one turned, one that is only a
// drawing (a stand-in for a scan), and a Word file. Nothing here is a real document.
/** pages: [{ lines: [text], w, h, rotate }]; { han: text } is a line of Chinese in a font the file does not carry;
 *  a page with no lines holds a filled box and no text */
export function makePdf(pages) {
  const o = ["<</Type/Catalog/Pages 2 0 R/OpenAction<</S/JavaScript/JS(app.alert\\(1\\))>>>>", `<</Type/Pages/Kids[${pages.map((_, i) => 4 + i * 2 + " 0 R").join(" ")}]/Count ${pages.length}>>`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"], han = "<</Type/Font/Subtype/Type0/BaseFont/STSong-Light/Encoding/UniGB-UCS2-H/DescendantFonts[<</Type/Font/Subtype/CIDFontType0/BaseFont/STSong-Light/CIDSystemInfo<</Registry(Adobe)/Ordering(GB1)/Supplement 2>>/DW 1000>>]>>";
  pages.forEach((p, i) => {
    const w = p.w || 612, h = p.h || 792, s = p.han ? "BT /F2 18 Tf 50 " + (h - 90) + " Td <" + [...p.han].map((c) => c.charCodeAt(0).toString(16).padStart(4, "0")).join("") + "> Tj ET" : p.lines ? "BT /F1 12 Tf 14 TL 50 " + (h - 72) + " Td " + p.lines.map((l) => "(" + l.replace(/[\\()]/g, "\\$&") + ") Tj T*").join(" ") + " ET" : "0.8 g 60 60 300 300 re f";
    o.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]${p.rotate ? "/Rotate " + p.rotate : ""}/Resources<</Font<</F1 3 0 R/F2 ${han}>>>>/Contents ${5 + i * 2} 0 R>>`, `<</Length ${s.length}>>stream\n${s}\nendstream`);
  });
  let b = "%PDF-1.4\n"; const at = o.map((x, i) => { const p = b.length; b += `${i + 1} 0 obj${x}endobj\n`; return p; }), xr = b.length;
  return Buffer.from(b + `xref\n0 ${o.length + 1}\n0000000000 65535 f \n${at.map((x) => String(x).padStart(10, "0") + " 00000 n \n").join("")}trailer<</Size ${o.length + 1}/Root 1 0 R>>\nstartxref\n${xr}\n%%EOF`, "latin1");
}
/** a zip with each file packed (deflate) */
import { deflateRawSync, crc32 } from "node:zlib";
export function makeZip(files) {
  const out = [], dir = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), d = Buffer.from(text), z = deflateRawSync(d), h = Buffer.alloc(30), c = Buffer.alloc(46), crc = crc32(d);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc, 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    out.push(h, n, z); dir.push(c, n); at += 30 + n.length + z.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(dir.length / 2, 8); e.writeUInt16LE(dir.length / 2, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...out, cd, e]);
}
export const makeDocx = (paras) => makeZip({ "[Content_Types].xml": "<Types/>", "word/document.xml": `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras.map((p) => "<w:p><w:r><w:t>" + p + "</w:t></w:r></w:p>").join("")}<w:p><w:del><w:r><w:delText>struck out</w:delText><w:t>struck out</w:t></w:r></w:del></w:p></w:body></w:document>` });
