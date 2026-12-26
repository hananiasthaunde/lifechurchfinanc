import { assets } from "./assets";
import { invalid } from "../db";

// PDF 1.4. Each code unit is a single byte, including JPEG bytes and xref offsets.
export const clean = (s: unknown) =>
  String(s ?? "")
    .normalize()
    .replace(/[−–—]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .replace(/[^ -~\xa0-\xff]/gu, "?");
const esc = (s: string) => s.replace(/[()\\]/g, "\\$&");
const n = (v: number) => Math.round(v * 100) / 100;
export class Paper {
  classic = false;
  pages: string[] = [""];
  y = 34;
  w: number;
  h: number;
  margin: number;
  title: string;
  constructor(title: string, landscape = false) {
    this.title = clean(title);
    this.w = landscape ? 842 : 595;
    this.h = landscape ? 595 : 842;
    this.margin = landscape ? 28 : 48;
  }
  get span() {
    return this.w - 2 * this.margin;
  }
  add(s: string) {
    this.pages[this.pages.length - 1] += s + "\n";
  }
  space(height: number) {
    if (this.y + height <= this.h - 38) return false;
    if (this.pages.length >= 32 || height > this.h - 100)
      invalid("Documento demasiado extenso. Reduza o período.");
    this.pages.push("");
    this.y = 28;
    this.line(this.title + "  /  continuação", 9, 1);
    return true;
  }
  logo() {
    const h = 55,
      w = (h * assets.width) / assets.height;
    this.add(
      "q " +
        n(w) +
        " 0 0 " +
        h +
        " " +
        n((this.w - w) / 2) +
        " " +
        (this.h - this.y - h) +
        " cm /Logo Do Q",
    );
    this.y += h + 6;
  }
  width(s: string, size: number, font: number) {
    let len = 0;
    for (let i = 0; i < s.length; i++)
      len += assets.widths[font][s.charCodeAt(i)];
    return (len * size) / 1000;
  }
  wrap(v: unknown, max: number, size: number, font: number) {
    let line = "",
      lines: string[] = [];
    for (const word of clean(v).split(" ")) {
      const next = line ? line + " " + word : word;
      if (this.width(next, size, font) <= max) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const ch of word) {
        if (this.width(line + ch, size, font) > max) {
          lines.push(line);
          line = "";
        }
        line += ch;
      }
    }
    return [...lines, line];
  }
  text(
    s: string,
    x: number,
    y: number,
    size: number,
    font: number,
    color = "0 0 0",
  ) {
    this.add(
      "BT " +
        color +
        " rg /F" +
        font +
        " " +
        size +
        " Tf " +
        n(x) +
        " " +
        n(this.h - y) +
        " Td (" +
        esc(s) +
        ") Tj ET",
    );
  }
  line(value: unknown, size = 11, font = 0, left = false, color = "0 0 0") {
    for (const s of this.wrap(value, this.span, size, font)) {
      this.space(size + 5);
      this.text(
        s,
        left ? this.margin : (this.w - this.width(s, size, font)) / 2,
        this.y + size,
        size,
        font,
        color,
      );
      this.y += size + 5;
    }
  }
  row(
    values: unknown[],
    weights: number[],
    bold = false,
    size = 10,
    align = "",
    fill: string | string[] = bold ? "0.92 0.93 0.94" : "",
    pad = 4,
  ) {
    const font = this.classic ? (bold ? 2 : 3) : Number(bold),
      unit = this.span / weights.reduce((a, b) => a + b);
    const lines = values.map((v, i) =>
      this.wrap(v, unit * weights[i] - 6, size, font),
    );
    const maxLines = Math.floor((this.h - 110 - 2 * pad) / (size + 2));
    for (
      let offset = 0;
      offset < Math.max(...lines.map((l) => l.length));
      offset += maxLines
    ) {
      const part = lines.map((l) => l.slice(offset, offset + maxLines));
      const height =
        Math.max(...part.map((l) => l.length)) * (size + 2) + 2 * pad;
      this.space(height);
      let x = this.margin;
      part.forEach((l, i) => {
        const w = unit * weights[i];
        const bg = Array.isArray(fill) ? fill[i] : fill;
        if (this.classic) {
          this.add(
            "0 G .55 w " +
              n(x) +
              " " +
              n(this.h - this.y - height) +
              " m " +
              n(x + w) +
              " " +
              n(this.h - this.y - height) +
              " l S",
          );
        } else if (bg !== "none")
          this.add(
            "0 G .45 w " +
              (bg ? bg + " rg " : "") +
              n(x) +
              " " +
              n(this.h - this.y - height) +
              " " +
              n(w) +
              " " +
              height +
              " re " +
              (bg ? "B" : "S"),
          );
        l.forEach((s, j) => {
          const free = w - this.width(s, size, font);
          this.text(
            s,
            x + (align[i] === "l" ? 3 : align[i] === "r" ? free - 3 : free / 2),
            this.y + pad + size + j * (size + 2),
            size,
            font,
          );
        });
        x += w;
      });
      this.y += height;
    }
  }
  finish() {
    const logo = atob(assets.jpeg);
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "",
      ...["Helvetica", "Helvetica-Bold", "Times-Bold"].map(
        (f) =>
          "<< /Type /Font /Subtype /Type1 /BaseFont /" +
          f +
          " /Encoding /WinAnsiEncoding >>",
      ),
      "<< /Type /XObject /Subtype /Image /Width " +
        assets.width +
        " /Height " +
        assets.height +
        " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " +
        logo.length +
        " >>\nstream\n" +
        logo +
        "\nendstream",
      "<< /Title (" + esc(this.title) + ") >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Times-BoldItalic /Encoding /WinAnsiEncoding >>",
    ];
    const kids: string[] = [];
    this.pages.forEach((s, i) => {
      const id = objects.length + 1;
      kids.push(id + " 0 R");
      if (!this.classic || this.pages.length > 1)
        s +=
          "BT 0.34 g /F0 8 Tf " +
          this.margin +
          " 20 Td (Life Church   /   " +
          (i + 1) +
          " de " +
          this.pages.length +
          ") Tj ET\n";
      objects.push(
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " +
          this.w +
          " " +
          this.h +
          "] /Resources << /Font << /F0 3 0 R /F1 4 0 R /F2 5 0 R /F3 8 0 R /F4 9 0 R >> /XObject << /Logo 6 0 R >> >> /Contents " +
          (id + 1) +
          " 0 R >>",
        "<< /Length " + s.length + " >>\nstream\n" + s + "endstream",
      );
    });
    objects[1] =
      "<< /Type /Pages /Count " +
      kids.length +
      " /Kids [" +
      kids.join(" ") +
      "] >>";
    let out = "%PDF-1.4\n%ÉÉÉÉ\n",
      xref = "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
    objects.forEach((o, i) => {
      xref += String(out.length).padStart(10, "0") + " 00000 n \n";
      out += i + 1 + " 0 obj\n" + o + "\nendobj\n";
    });
    out +=
      xref +
      "trailer\n<< /Root 1 0 R /Info 7 0 R /Size " +
      (objects.length + 1) +
      " >>\nstartxref\n" +
      out.length +
      "\n%%EOF\n";
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i);
    return bytes;
  }
}
