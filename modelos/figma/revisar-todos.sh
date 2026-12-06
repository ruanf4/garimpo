# Para cada layout convertido (ou só os passados como argumento): comprime imagens, tira prints (desktop e celular) e monta as comparações.
cd "$(dirname "$0")/../.."
lista="$*"; [ -z "$lista" ] && lista=$(ls modelos/pg)
for p in $lista; do
  d="modelos/pg/$p"
  [ -f "$d/index.html" ] && [ -f "$d/conteudo.json" ] && [ -f "$d/figma.jpg" ] || continue
  [ "$d/cel-1.jpg" -nt "$d/index.html" ] && continue
  rm -f "$d/folha.jpg"
  node modelos/figma/otimizar.cjs "$p" >/dev/null && node modelos/figma/comparar.cjs "$p" 1920 >/dev/null && node modelos/figma/lado-a-lado.cjs "$p" 1920 2 >/dev/null && node modelos/figma/celular.cjs "$p" >/dev/null && echo "ok $p"
done
