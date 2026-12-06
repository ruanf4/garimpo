// Comprime as imagens de um layout convertido (modelos/pg/<pasta>): PNG/JPG grandes viram WebP (máx. 1920 px de largura)
// e as referências no index.html/conteudo.json são trocadas. node modelos/figma/otimizar.cjs <pasta>
const sharp = require("sharp"), fs = require("fs"), path = require("path");
(async () => {
  const dir = path.resolve("modelos/pg", process.argv[2]);
  let html = fs.readFileSync(path.join(dir, "index.html"), "utf8"), json = fs.readFileSync(path.join(dir, "conteudo.json"), "utf8");
  let antes = 0, depois = 0;
  for (const f of fs.readdirSync(dir).filter((x) => /^[fn]\d+\.(png|jpg|gif)$/.test(x))) {
    const de = path.join(dir, f), novo = f.replace(/\.\w+$/, ".webp");
    const buf = fs.readFileSync(de);
    const out = await sharp(buf).resize({ width: 1920, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    antes += buf.length; depois += out.length;
    fs.writeFileSync(path.join(dir, novo), out);
    fs.unlinkSync(de);
    html = html.split(f).join(novo); json = json.split(f).join(novo);
  }
  fs.writeFileSync(path.join(dir, "index.html"), html); fs.writeFileSync(path.join(dir, "conteudo.json"), json);
  console.log(`imagens: ${(antes / 1e6).toFixed(1)} MB → ${(depois / 1e6).toFixed(1)} MB`);
})();
