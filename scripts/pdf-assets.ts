import sharp from "sharp";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { writeFileSync } from "node:fs";
const doc = await PDFDocument.create();
const widths = [
  StandardFonts.Helvetica,
  StandardFonts.HelveticaBold,
  StandardFonts.TimesRomanBold,
  StandardFonts.TimesRoman,
  StandardFonts.TimesRomanBoldItalic,
].map((name) => {
  const f = doc.embedStandardFont(name);
  return Array.from({ length: 256 }, (_, i) =>
    i < 32 || (i >= 127 && i < 160)
      ? 0
      : f.widthOfTextAtSize(String.fromCharCode(i), 1000),
  );
});
const {
  data,
  info: { width, height },
} = await sharp("public/assets/church.png")
  .flatten({ background: "#fff" })
  .trim()
  .resize(210)
  .jpeg({ quality: 88 })
  .toBuffer({ resolveWithObject: true });
writeFileSync(
  "src/pdf/assets.ts",
  "export const assets=" +
    JSON.stringify({ width, height, widths, jpeg: data.toString("base64") }) +
    ";\n",
);
