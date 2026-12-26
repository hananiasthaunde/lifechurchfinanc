import { Paper, clean } from "./paper";
import { invalid } from "../db";

// Coordenadas medidas nos exemplares do Word, convertidas em pontos A4.
export class Form extends Paper {
  private sx: number;
  private sy: number;
  private notes: string[] = [];
  constructor(title: string, width: number, height: number) {
    super(title, width > height);
    this.classic = true;
    this.sx = this.w / width;
    this.sy = this.h / height;
  }
  next() {
    if (this.pages.length >= 32) invalid("Documento demasiado extenso.");
    this.pages.push("");
  }
  put(
    value: unknown,
    x: number,
    y: number,
    w: number,
    size = 13.5,
    font = 2,
    align = "l",
  ) {
    let s = clean(value);
    let scale = Math.min(size, w / Math.max(this.width(s, 1, font), 0.01));
    if (scale < Math.min(9, size)) {
      this.notes.push(s);
      s = "[" + this.notes.length + "]";
      scale = Math.min(size, w / this.width(s, 1, font));
    }
    const free = w - this.width(s, scale, font);
    this.text(
      s,
      (x + (align === "c" ? free / 2 : align === "r" ? free : 0)) * this.sx,
      y * this.sy,
      scale * this.sx,
      font,
    );
  }
  rule(x: number, y: number, end: number, bottom = y, weight = 0.8) {
    this.add(
      [
        "0 G",
        weight,
        "w",
        x * this.sx,
        this.h - y * this.sy,
        "m",
        end * this.sx,
        this.h - bottom * this.sy,
        "l S",
      ].join(" "),
    );
  }
  mark(x: number, y: number, w: number, h: number) {
    this.add(
      [
        "q",
        w * this.sx,
        0,
        0,
        h * this.sy,
        x * this.sx,
        this.h - (y + h) * this.sy,
        "cm /Logo Do Q",
      ].join(" "),
    );
  }
  field(
    s: unknown,
    x: number,
    y: number,
    end: number,
    size = 13.5,
    align = "c",
    font = 2,
  ) {
    this.rule(x, y + 2, end);
    this.put(s, x + 2, y, end - x - 4, size, font, align);
  }
  heading(church: string) {
    this.mark(305, 26, 78, 56);
    this.put(
      "Comunidade de Vida Cristã - Life Church",
      70,
      103,
      548,
      20,
      4,
      "c",
    );
    this.put("MOÇAMBIQUE", 80, 118, 528, 12, 2, "c");
    this.put("Congregação de(a)", 81, 149, 109, 13.5, 4);
    this.field(church, 191, 149, 603, 13.5, "l");
  }
  finish() {
    if (this.notes.length) {
      this.next();
      this.y = 44;
      this.line(this.title, 13, 2);
      this.notes.forEach((s, i) =>
        this.line("[" + (i + 1) + "] " + s, 11, 3, true),
      );
    }
    return super.finish();
  }
}
