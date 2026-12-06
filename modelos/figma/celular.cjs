// Print do celular (390 px) cortado em colunas lado a lado para revisar: node celular.cjs <pasta>
const sharp = require("sharp"), path = require("path"), { execFileSync } = require("child_process");
(async () => {
  const pasta = process.argv[2], dir = path.resolve("modelos/pg", pasta);
  execFileSync(process.execPath, [path.resolve("modelos/figma/comparar.cjs"), pasta, "390"], { stdio: "inherit" });
  const img = sharp(path.join(dir, "print-390.png"));
  const { width, height } = await img.metadata();
  const A = 1500, n = Math.ceil(height / A), cols = 4;
  for (let g = 0; g * cols < n; g++) {
    const partes = [];
    for (let i = g * cols; i < Math.min(n, (g + 1) * cols); i++) {
      const top = i * A, alt = Math.min(A, height - top);
      partes.push({ input: await sharp(path.join(dir, "print-390.png")).extract({ left: 0, top, width, height: alt }).toBuffer(), left: (i - g * cols) * (width + 12), top: 0 });
    }
    await sharp({ create: { width: cols * (width + 12), height: A, channels: 3, background: "#f0f" } }).composite(partes).jpeg({ quality: 78 }).toFile(path.join(dir, `cel-${g + 1}.jpg`));
  }
  console.log("altura", height, "folhas", Math.ceil(n / cols));
})();
