// Junta figma.jpg (esq.) e print-<largura>.png (dir.) em fatias lado a lado: node lado-a-lado.cjs <pasta> [largura] [fatias]
const sharp = require("sharp"), path = require("path");
(async () => {
  const [pasta, largura = "1920", nf = "3"] = process.argv.slice(2);
  const dir = path.resolve("modelos/pg", pasta), W = 640;
  const a = await sharp(path.join(dir, "figma.jpg")).resize({ width: W }).toBuffer({ resolveWithObject: true });
  const b = await sharp(path.join(dir, `print-${largura}.png`)).resize({ width: W }).toBuffer({ resolveWithObject: true });
  const H = Math.max(a.info.height, b.info.height), fat = Math.ceil(H / Number(nf));
  for (let i = 0; i < Number(nf); i++) {
    const top = i * fat, alt = Math.min(fat, H - top);
    const corte = async (x) => (top >= x.info.height ? null : sharp(x.data).extract({ left: 0, top, width: W, height: Math.min(alt, x.info.height - top) }).toBuffer());
    const [ca, cb] = [await corte(a), await corte(b)];
    await sharp({ create: { width: W * 2 + 10, height: alt, channels: 3, background: "#f0f" } })
      .composite([ca && { input: ca, left: 0, top: 0 }, cb && { input: cb, left: W + 10, top: 0 }].filter(Boolean))
      .jpeg({ quality: 80 }).toFile(path.join(dir, `comp-${i + 1}.jpg`));
  }
  console.log("ok", H);
})();
