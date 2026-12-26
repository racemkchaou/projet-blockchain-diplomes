// Crée une promotion FICTIVE de diplômes PDF. Usage : node scripts/make-diplomas.mjs [nombre] [dossier]
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { DATA } from "./network/config.mjs";

const n = Number(process.argv[2] || 12);
const out = process.argv[3] || path.join(DATA, "diplomes");
fs.mkdirSync(out, { recursive: true });
for (let i = 1; i <= n; i++) {
  const id = String(i).padStart(3, "0");
  const doc = await PDFDocument.create();
  const date = new Date("2026-07-01T00:00:00Z");
  doc.setCreationDate(date); doc.setModificationDate(date); // fichier, donc empreinte, reproductible
  doc.setTitle(`Diplôme fictif ${id}`);
  const page = doc.addPage([842, 595]);
  const [serif, sans] = [await doc.embedFont(StandardFonts.TimesRomanBold), await doc.embedFont(StandardFonts.Helvetica)];
  const center = (t, y, size, font, color = rgb(0.1, 0.14, 0.2)) => page.drawText(t, { x: (842 - font.widthOfTextAtSize(t, size)) / 2, y, size, font, color });
  page.drawRectangle({ x: 28, y: 28, width: 786, height: 539, borderWidth: 2, borderColor: rgb(0.1, 0.3, 0.45) });
  center("SPÉCIMEN - DOCUMENT FICTIF", 520, 12, sans, rgb(0.7, 0.1, 0.1));
  center("Diplôme National d'Ingénieur", 420, 36, serif);
  center("décerné à", 360, 14, sans);
  center(`Étudiant Fictif n° ${id}`, 315, 28, serif);
  center("Génie Logiciel - Promotion 2026", 265, 16, sans);
  center(`Référence interne : TP-BLOCKCHAIN-${id}`, 90, 10, sans);
  fs.writeFileSync(path.join(out, `diplome-${id}.pdf`), await doc.save());
}
console.log(`${n} diplômes fictifs dans ${out}`);
