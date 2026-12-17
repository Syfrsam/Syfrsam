import fs from "node:fs";
import path from "node:path";

const DIST_DIR = path.resolve("dist");
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

const CHARSET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,:;-%'&/()+";

const CARDS = [
  {
    file: "streak-dark.svg",
    url: "https://streak-stats.demolab.com?user=Syfrsam&background=09090b&border=27272a&stroke=27272a&ring=b5ff6d&fire=b5ff6d&currStreakLabel=b5ff6d&sideLabels=a1a1aa&currStreakNum=fafafa&sideNums=fafafa&dates=94949e&border_radius=10",
  },
  {
    file: "streak-light.svg",
    url: "https://streak-stats.demolab.com?user=Syfrsam&background=fafafa&border=e4e4e7&stroke=e4e4e7&ring=65a30d&fire=65a30d&currStreakLabel=3f6212&sideLabels=52525b&currStreakNum=09090b&sideNums=09090b&dates=52525b&border_radius=10",
  },
  {
    file: "langs-dark.svg",
    url: "https://github-readme-stats.vercel.app/api/top-langs/?username=Syfrsam&layout=compact&bg_color=09090b&border_color=27272a&title_color=b5ff6d&text_color=fafafa&border_radius=10",
  },
  {
    file: "langs-light.svg",
    url: "https://github-readme-stats.vercel.app/api/top-langs/?username=Syfrsam&layout=compact&bg_color=fafafa&border_color=e4e4e7&title_color=3f6212&text_color=09090b&border_radius=10",
  },
];

async function fetchJakartaFontCss() {
  const cssUrl = `https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&text=${encodeURIComponent(CHARSET)}`;
  const cssRes = await fetch(cssUrl, { headers: { "User-Agent": UA } });
  if (!cssRes.ok) throw new Error(`Failed to fetch Google Fonts CSS: ${cssRes.status}`);
  const cssText = await cssRes.text();

  const match = cssText.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)\s*format\('woff2'\)/);
  if (!match) throw new Error("Could not locate Plus Jakarta Sans WOFF2 URL");

  const fontRes = await fetch(match[1], { headers: { "User-Agent": UA } });
  if (!fontRes.ok) throw new Error(`Failed to fetch WOFF2 font: ${fontRes.status}`);
  const buf = Buffer.from(await fontRes.arrayBuffer());
  const b64 = buf.toString("base64");

  return (
    `@font-face{font-family:'Plus Jakarta Sans';font-style:normal;font-weight:200 800;src:url('data:font/woff2;base64,${b64}') format('woff2');}` +
    `text,.header,.stat,.lang-name{font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif !important;}`
  );
}

function injectFont(svg, fontCss) {
  if (svg.includes("<style>")) {
    return svg.replace("<style>", `<style>${fontCss}\n`);
  }
  return svg.replace(/(<svg[^>]*>)/, `$1<style>${fontCss}</style>`);
}

async function main() {
  fs.mkdirSync(DIST_DIR, { recursive: true });
  const fontCss = await fetchJakartaFontCss();

  await Promise.all(
    CARDS.map(async ({ file, url }) => {
      const res = await fetch(url, { headers: { "User-Agent": UA } });
      if (!res.ok) throw new Error(`Failed to fetch ${file}: HTTP ${res.status}`);
      const raw = await res.text();
      if (!raw.includes("<svg") || raw.includes("Something went wrong")) {
        throw new Error(`Invalid SVG payload for ${file}`);
      }
      const patched = injectFont(raw, fontCss);
      const outPath = path.join(DIST_DIR, file);
      fs.writeFileSync(outPath, patched, "utf8");
      console.log(`Generated ${file} (${patched.length} bytes)`);
    })
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
