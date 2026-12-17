import fs from "node:fs";
import path from "node:path";

const DIST_DIR = path.resolve("dist");
const WAKATIME_USER = process.env.WAKATIME_USER || "ebf012c7-8b44-47b7-ae1f-c0228ec71f9d";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

const CHARSET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,:;-%'&/()+·";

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

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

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

function renderWakaTimeSvg(theme, data, fontCss) {
  const isDark = theme === "dark";
  const p = isDark
    ? {
        bg: "#09090b",
        border: "#27272a",
        title: "#b5ff6d",
        text: "#fafafa",
        muted: "#94949e",
        track: "#18181b",
        fill: "#b5ff6d",
        dot: "#b5ff6d",
      }
    : {
        bg: "#fafafa",
        border: "#e4e4e7",
        title: "#3f6212",
        text: "#09090b",
        muted: "#52525b",
        track: "#e4e4e7",
        fill: "#65a30d",
        dot: "#65a30d",
      };

  const W = 880;
  const languages = Array.isArray(data?.languages) ? data.languages.slice(0, 6) : [];
  const totalText = data?.human_readable_total_including_other_language || data?.human_readable_total || "0 secs";
  const dailyAvg = data?.human_readable_daily_average_including_other_language || data?.human_readable_daily_average || "";
  const topEditor = Array.isArray(data?.editors) && data.editors[0]?.name ? data.editors[0].name : "";
  const hasActivity = (data?.total_seconds_including_other_language || data?.total_seconds || 0) > 0 && languages.length > 0;

  if (!hasActivity) {
    const H = 88;
    return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Weekly Coding Activity via WakaTime">
  <style>${fontCss}</style>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="12" fill="${p.bg}" stroke="${p.border}" />
  <circle cx="32" cy="32" r="3.5" fill="${p.dot}" />
  <text x="45" y="36.5" fill="${p.title}" font-size="14" font-weight="600">Weekly Coding Activity</text>
  <text x="${W - 28}" y="36.5" text-anchor="end" fill="${p.muted}" font-size="12" font-weight="500">WakaTime · Last 7 days</text>
  <text x="32" y="64" fill="${p.muted}" font-size="13" font-weight="400">Connected and waiting for editor activity to sync. Updates automatically every day.</text>
</svg>
`;
  }

  const rows = Math.ceil(languages.length / 2);
  const startY = 66;
  const rowGap = 34;
  const footerY = startY + rows * rowGap + 14;
  const H = footerY + 20;

  const colLeftX = 32;
  const colRightX = 456;
  const colW = 392;

  const itemsSvg = languages
    .map((lang, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = col === 0 ? colLeftX : colRightX;
      const y = startY + row * rowGap;
      const pct = Math.max(0, Math.min(100, Number(lang.percent) || 0));
      const barW = Math.max(4, +((pct / 100) * colW).toFixed(1));
      const label = escapeXml(lang.name || "Other");
      const meta = escapeXml(`${lang.text || ""} · ${pct.toFixed(1)}%`);

      return `<g>
    <text x="${x}" y="${y}" fill="${p.text}" font-size="12.5" font-weight="600">${label}</text>
    <text x="${x + colW}" y="${y}" text-anchor="end" fill="${p.muted}" font-size="11.5" font-weight="400">${meta}</text>
    <rect x="${x}" y="${y + 8}" width="${colW}" height="6" rx="3" fill="${p.track}" />
    <rect x="${x}" y="${y + 8}" width="${barW}" height="6" rx="3" fill="${p.fill}" />
  </g>`;
    })
    .join("\n  ");

  const metaParts = [];
  if (dailyAvg && dailyAvg !== "0 secs") metaParts.push(`Daily avg: ${dailyAvg}`);
  if (topEditor) metaParts.push(`Editor: ${topEditor}`);
  const footerLeft = escapeXml(metaParts.join("  ·  ") || "Synced via WakaTime");

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Weekly Coding Activity: ${escapeXml(totalText)}">
  <style>${fontCss}</style>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="12" fill="${p.bg}" stroke="${p.border}" />
  <circle cx="32" cy="32" r="3.5" fill="${p.dot}" />
  <text x="45" y="36.5" fill="${p.title}" font-size="14.5" font-weight="600">Weekly Coding Activity</text>
  <text x="${W - 28}" y="36.5" text-anchor="end" fill="${p.muted}" font-size="12" font-weight="500">${escapeXml(totalText)} · Last 7 days</text>
  ${itemsSvg}
  <line x1="32" y1="${footerY - 16}" x2="${W - 32}" y2="${footerY - 16}" stroke="${p.border}" stroke-width="1" />
  <text x="32" y="${footerY + 2}" fill="${p.muted}" font-size="11.5" font-weight="400">${footerLeft}</text>
  <text x="${W - 32}" y="${footerY + 2}" text-anchor="end" fill="${p.muted}" font-size="11.5" font-weight="500">wakatime.com</text>
</svg>
`;
}

async function generateWakaTimeCards(fontCss) {
  const url = `https://wakatime.com/api/v1/users/${encodeURIComponent(WAKATIME_USER)}/stats/last_7_days`;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`Failed to fetch WakaTime stats: HTTP ${res.status}`);
  const json = await res.json();
  const data = json?.data || {};

  const darkSvg = renderWakaTimeSvg("dark", data, fontCss);
  const lightSvg = renderWakaTimeSvg("light", data, fontCss);

  fs.writeFileSync(path.join(DIST_DIR, "wakatime-dark.svg"), darkSvg, "utf8");
  fs.writeFileSync(path.join(DIST_DIR, "wakatime-light.svg"), lightSvg, "utf8");
  console.log(`Generated wakatime-dark.svg (${darkSvg.length} bytes)`);
  console.log(`Generated wakatime-light.svg (${lightSvg.length} bytes)`);
}

async function main() {
  fs.mkdirSync(DIST_DIR, { recursive: true });
  const fontCss = await fetchJakartaFontCss();

  await Promise.all([
    ...CARDS.map(async ({ file, url }) => {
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
    }),
    generateWakaTimeCards(fontCss),
  ]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
