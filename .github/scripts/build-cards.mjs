import fs from "node:fs";
import path from "node:path";

const DIST_DIR = path.resolve("dist");
const GITHUB_USER = process.env.GITHUB_USER || "Syfrsam";
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || "";
const WAKATIME_USER = process.env.WAKATIME_USER || "ebf012c7-8b44-47b7-ae1f-c0228ec71f9d";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

const CHARSET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,:;-%'&/()+·#";

const LANG_COLORS = {
  TypeScript: "#3178c6",
  JavaScript: "#f1e05a",
  PHP: "#4F5D95",
  Blade: "#f7523f",
  HTML: "#e34c26",
  CSS: "#663399",
  SCSS: "#c6538c",
  Python: "#3572A5",
  Rust: "#dea584",
  Go: "#00ADD8",
  Java: "#b07219",
  Shell: "#89e051",
  Vue: "#41b883",
  Svelte: "#ff3e00",
  Dart: "#00B4AB",
  Kotlin: "#A97BFF",
  Swift: "#F05138",
  "C++": "#f34b7d",
  C: "#555555",
  "C#": "#178600",
  SQL: "#e38c00",
  Dockerfile: "#384d54",
};

const STREAK_CARDS = [
  {
    file: "streak-dark.svg",
    url: `https://streak-stats.demolab.com?user=${GITHUB_USER}&background=09090b&border=27272a&stroke=27272a&ring=b5ff6d&fire=b5ff6d&currStreakLabel=b5ff6d&sideLabels=a1a1aa&currStreakNum=fafafa&sideNums=fafafa&dates=94949e&border_radius=10`,
  },
  {
    file: "streak-light.svg",
    url: `https://streak-stats.demolab.com?user=${GITHUB_USER}&background=fafafa&border=e4e4e7&stroke=e4e4e7&ring=65a30d&fire=65a30d&currStreakLabel=3f6212&sideLabels=52525b&currStreakNum=09090b&sideNums=09090b&dates=52525b&border_radius=10`,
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

async function fetchWithRetry(url, options = {}, attempts = 3) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(url, options);
      if (res.ok) return res;
      lastErr = new Error(`HTTP ${res.status} for ${url}`);
    } catch (err) {
      lastErr = err;
    }
    if (i < attempts) {
      await new Promise((r) => setTimeout(r, i * 1500));
    }
  }
  throw lastErr;
}

async function fallbackFromOutputBranch(file) {
  const url = `https://raw.githubusercontent.com/${GITHUB_USER}/${GITHUB_USER}/output/${file}`;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`Fallback also failed for ${file}: HTTP ${res.status}`);
  const text = await res.text();
  if (!text.includes("<svg")) throw new Error(`Fallback payload invalid for ${file}`);
  fs.writeFileSync(path.join(DIST_DIR, file), text, "utf8");
  console.warn(`Used previous deployed fallback for ${file}`);
}

async function fetchJakartaFontCss() {
  const cssUrl = `https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&text=${encodeURIComponent(CHARSET)}`;
  const cssRes = await fetchWithRetry(cssUrl, { headers: { "User-Agent": UA } });
  const cssText = await cssRes.text();

  const match = cssText.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)\s*format\('woff2'\)/);
  if (!match) throw new Error("Could not locate Plus Jakarta Sans WOFF2 URL");

  const fontRes = await fetchWithRetry(match[1], { headers: { "User-Agent": UA } });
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

async function fetchTopLanguages() {
  const headers = {
    "User-Agent": UA,
    Accept: "application/vnd.github+json",
  };
  if (GITHUB_TOKEN) headers.Authorization = `Bearer ${GITHUB_TOKEN}`;

  const reposRes = await fetchWithRetry(
    `https://api.github.com/users/${encodeURIComponent(GITHUB_USER)}/repos?per_page=100&type=owner`,
    { headers }
  );
  const repos = await reposRes.json();
  const owned = repos.filter((r) => !r.fork && r.languages_url);

  const totals = new Map();
  await Promise.all(
    owned.map(async (repo) => {
      const langRes = await fetchWithRetry(repo.languages_url, { headers });
      const langObj = await langRes.json();
      for (const [name, bytes] of Object.entries(langObj)) {
        totals.set(name, (totals.get(name) || 0) + Number(bytes || 0));
      }
    })
  );

  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const topSum = sorted.reduce((acc, [, v]) => acc + v, 0);
  if (topSum <= 0) return [];

  return sorted.map(([name, bytes]) => ({
    name,
    percent: (bytes / topSum) * 100,
    color: LANG_COLORS[name] || "#94a3b8",
  }));
}

function renderTopLangsSvg(theme, langs, fontCss) {
  const isDark = theme === "dark";
  const p = isDark
    ? {
        bg: "#09090b",
        border: "#27272a",
        title: "#b5ff6d",
        text: "#fafafa",
        muted: "#a1a1aa",
        track: "#18181b",
      }
    : {
        bg: "#fafafa",
        border: "#e4e4e7",
        title: "#3f6212",
        text: "#09090b",
        muted: "#52525b",
        track: "#e4e4e7",
      };

  const W = 300;
  const H = 165;
  const barX = 25;
  const barY = 50;
  const barW = 250;
  const barH = 8;

  let cursor = barX;
  const barSegments = langs
    .map((lang, idx) => {
      const segW =
        idx === langs.length - 1
          ? Math.max(0, +(barX + barW - cursor).toFixed(2))
          : +((lang.percent / 100) * barW).toFixed(2);
      const rect = `<rect x="${cursor.toFixed(2)}" y="${barY}" width="${segW}" height="${barH}" fill="${lang.color}" />`;
      cursor += segW;
      return rect;
    })
    .join("");

  const legendItems = langs
    .map((lang, idx) => {
      const col = idx < 3 ? 0 : 1;
      const row = idx % 3;
      const x = col === 0 ? 25 : 160;
      const y = 84 + row * 25;
      const label = escapeXml(`${lang.name} ${lang.percent.toFixed(2)}%`);
      return `<g transform="translate(${x}, ${y})">
    <circle cx="5" cy="-3.5" r="4.5" fill="${lang.color}" />
    <text x="15" y="0" fill="${p.text}" font-size="11" font-weight="500">${label}</text>
  </g>`;
    })
    .join("\n  ");

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Most Used Languages for ${GITHUB_USER}">
  <style>${fontCss}</style>
  <defs>
    <clipPath id="lang-bar-clip">
      <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="4" />
    </clipPath>
  </defs>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="10" fill="${p.bg}" stroke="${p.border}" />
  <text x="25" y="34" fill="${p.title}" font-size="17" font-weight="600">Most Used Languages</text>
  <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="4" fill="${p.track}" />
  <g clip-path="url(#lang-bar-clip)">${barSegments}</g>
  ${legendItems}
</svg>
`;
}

async function generateTopLangsCards(fontCss) {
  try {
    const langs = await fetchTopLanguages();
    if (langs.length === 0) throw new Error("No languages returned from GitHub API");
    const darkSvg = renderTopLangsSvg("dark", langs, fontCss);
    const lightSvg = renderTopLangsSvg("light", langs, fontCss);
    fs.writeFileSync(path.join(DIST_DIR, "langs-dark.svg"), darkSvg, "utf8");
    fs.writeFileSync(path.join(DIST_DIR, "langs-light.svg"), lightSvg, "utf8");
    console.log(`Generated langs-dark.svg (${darkSvg.length} bytes) from GitHub API`);
    console.log(`Generated langs-light.svg (${lightSvg.length} bytes) from GitHub API`);
  } catch (err) {
    console.warn(`Top languages generation failed (${err.message}), trying fallback...`);
    await Promise.all([
      fallbackFromOutputBranch("langs-dark.svg"),
      fallbackFromOutputBranch("langs-light.svg"),
    ]);
  }
}

async function generateStreakCards(fontCss) {
  await Promise.all(
    STREAK_CARDS.map(async ({ file, url }) => {
      try {
        const res = await fetchWithRetry(url, { headers: { "User-Agent": UA } });
        const raw = await res.text();
        if (!raw.includes("<svg") || raw.includes("Something went wrong")) {
          throw new Error(`Invalid SVG payload for ${file}`);
        }
        const patched = injectFont(raw, fontCss);
        fs.writeFileSync(path.join(DIST_DIR, file), patched, "utf8");
        console.log(`Generated ${file} (${patched.length} bytes)`);
      } catch (err) {
        console.warn(`Streak generation failed for ${file} (${err.message}), trying fallback...`);
        await fallbackFromOutputBranch(file);
      }
    })
  );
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
  try {
    const url = `https://wakatime.com/api/v1/users/${encodeURIComponent(WAKATIME_USER)}/stats/last_7_days`;
    const res = await fetchWithRetry(url, { headers: { "User-Agent": UA } });
    const json = await res.json();
    const data = json?.data || {};

    const darkSvg = renderWakaTimeSvg("dark", data, fontCss);
    const lightSvg = renderWakaTimeSvg("light", data, fontCss);

    fs.writeFileSync(path.join(DIST_DIR, "wakatime-dark.svg"), darkSvg, "utf8");
    fs.writeFileSync(path.join(DIST_DIR, "wakatime-light.svg"), lightSvg, "utf8");
    console.log(`Generated wakatime-dark.svg (${darkSvg.length} bytes)`);
    console.log(`Generated wakatime-light.svg (${lightSvg.length} bytes)`);
  } catch (err) {
    console.warn(`WakaTime generation failed (${err.message}), trying fallback...`);
    await Promise.all([
      fallbackFromOutputBranch("wakatime-dark.svg"),
      fallbackFromOutputBranch("wakatime-light.svg"),
    ]);
  }
}

async function main() {
  fs.mkdirSync(DIST_DIR, { recursive: true });
  const fontCss = await fetchJakartaFontCss();

  await Promise.all([
    generateStreakCards(fontCss),
    generateTopLangsCards(fontCss),
    generateWakaTimeCards(fontCss),
  ]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
