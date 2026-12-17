import fs from "node:fs";
import path from "node:path";

const USERNAME = process.env.GITHUB_USER || "Syfrsam";
const DIST_DIR = path.resolve("dist");
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FONT_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 ";

const CELL = 12;
const STEP = 15.5;
const ROWS = 7;
const SVG_W = 880;
const SVG_H = 154;
const OFFSET_Y = 34;

async function fetchContributions(username) {
  const res = await fetch(`https://github.com/users/${username}/contributions`, {
    headers: { "User-Agent": UA },
  });
  if (!res.ok) throw new Error(`Failed to fetch contributions: HTTP ${res.status}`);
  const html = await res.text();

  const regex = /data-date="(\d{4}-\d{2}-\d{2})"[^>]*data-level="(\d)"/g;
  const days = [];
  let m;
  while ((m = regex.exec(html)) !== null) {
    days.push({ date: m[1], level: Number(m[2]) });
  }
  if (days.length < 300) {
    throw new Error(`Unexpected contribution day count: ${days.length}`);
  }

  days.sort((a, b) => a.date.localeCompare(b.date));

  const first = new Date(`${days[0].date}T00:00:00Z`);
  const startSunday = new Date(first.getTime() - first.getUTCDay() * 86400000);

  let maxCol = 0;
  const cells = days.map((d) => {
    const dt = new Date(`${d.date}T00:00:00Z`);
    const diffDays = Math.round((dt.getTime() - startSunday.getTime()) / 86400000);
    const col = Math.floor(diffDays / 7);
    const row = diffDays % 7;
    if (col > maxCol) maxCol = col;
    return { col, row, level: d.level, date: d.date, month: dt.getUTCMonth(), dayOfMonth: dt.getUTCDate() };
  });

  const cols = maxCol + 1;
  const monthLabels = [];
  let lastLabelCol = -4;
  for (let c = 0; c < cols; c++) {
    const inCol = cells.filter((x) => x.col === c);
    const firstOfMonth = inCol.find((x) => x.dayOfMonth === 1);
    if (firstOfMonth && c - lastLabelCol >= 2) {
      monthLabels.push({ col: c, label: MONTHS[firstOfMonth.month] });
      lastLabelCol = c;
    } else if (c === 0 && inCol.length > 0) {
      monthLabels.push({ col: 0, label: MONTHS[inCol[0].month] });
      lastLabelCol = 0;
    }
  }

  return { cols, cells, monthLabels };
}

async function fetchJakartaFontBase64() {
  const cssUrl = `https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500&text=${encodeURIComponent(FONT_CHARS)}`;
  const cssRes = await fetch(cssUrl, { headers: { "User-Agent": UA } });
  if (!cssRes.ok) throw new Error(`Failed to fetch Google Fonts CSS: ${cssRes.status}`);
  const cssText = await cssRes.text();
  const match = cssText.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)\s*format\('woff2'\)/);
  if (!match) throw new Error("Could not locate Plus Jakarta Sans WOFF2 URL");
  const fontRes = await fetch(match[1], { headers: { "User-Agent": UA } });
  if (!fontRes.ok) throw new Error(`Failed to fetch WOFF2 font: ${fontRes.status}`);
  return Buffer.from(await fontRes.arrayBuffer()).toString("base64");
}

function manhattan(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function bfsPath(start, goal, cols, rows) {
  if (start.x === goal.x && start.y === goal.y) return [];
  const key = (x, y) => `${x},${y}`;
  const queue = [start];
  const prev = new Map([[key(start.x, start.y), null]]);
  const dirs = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 },
  ];

  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur.x === goal.x && cur.y === goal.y) break;
    for (const d of dirs) {
      const nx = cur.x + d.x;
      const ny = cur.y + d.y;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const k = key(nx, ny);
      if (!prev.has(k)) {
        prev.set(k, cur);
        queue.push({ x: nx, y: ny });
      }
    }
  }

  const out = [];
  let cur = goal;
  while (cur && !(cur.x === start.x && cur.y === start.y)) {
    out.push(cur);
    cur = prev.get(key(cur.x, cur.y));
  }
  out.reverse();
  return out;
}

function buildPacmanPath(cols, cells) {
  const remaining = new Map();
  for (const c of cells) {
    if (c.level > 0) remaining.set(`${c.col},${c.row}`, { x: c.col, y: c.row });
  }

  const start = { x: 0, y: 3 };
  const pathPoints = [start];
  const eatTime = new Map();
  let cur = start;

  if (remaining.has(`${cur.x},${cur.y}`)) {
    eatTime.set(`${cur.x},${cur.y}`, 0);
    remaining.delete(`${cur.x},${cur.y}`);
  }

  while (remaining.size > 0) {
    let best = null;
    let bestScore = Infinity;
    for (const target of remaining.values()) {
      // Slight column-sweep bias makes Pac-Man clear clusters naturally left-to-right
      const score = manhattan(cur, target) + Math.max(0, target.x - cur.x) * 0.12;
      if (score < bestScore) {
        bestScore = score;
        best = target;
      }
    }

    const segment = bfsPath(cur, best, cols, ROWS);
    for (const step of segment) {
      pathPoints.push(step);
      const t = pathPoints.length - 1;
      const k = `${step.x},${step.y}`;
      if (remaining.has(k)) {
        eatTime.set(k, t);
        remaining.delete(k);
      }
    }
    cur = best;
  }

  // Return smoothly to start so the loop repeats seamlessly without jumping
  const returnSeg = bfsPath(cur, start, cols, ROWS);
  for (const step of returnSeg) {
    pathPoints.push(step);
  }

  return { pacPath: pathPoints, eatTime };
}

function buildGhostPaths(cols, pacPath) {
  const N = pacPath.length - 1;
  const dirs = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 },
    { x: 0, y: 0 },
  ];

  const isCellSafe = (t, x, y, minDist) => {
    const pNow = pacPath[t];
    if (Math.abs(x - pNow.x) + Math.abs(y - pNow.y) < minDist) return false;
    if (t > 0) {
      const pPrev = pacPath[t - 1];
      if (Math.abs(x - pPrev.x) + Math.abs(y - pPrev.y) < minDist - 1) return false;
    }
    if (t < N) {
      const pNext = pacPath[t + 1];
      if (Math.abs(x - pNext.x) + Math.abs(y - pNext.y) < minDist - 1) return false;
    }
    return true;
  };

  // Pick 3 well-spaced starting cells that are safe at t=0 and t=N
  const candidateStarts = [
    { x: Math.min(cols - 3, 18), y: 1, dir: { x: 1, y: 0 } },
    { x: Math.min(cols - 3, 34), y: 5, dir: { x: -1, y: 0 } },
    { x: Math.min(cols - 3, 47), y: 2, dir: { x: 0, y: 1 } },
  ];

  // Backward DP per ghost: distToHome[t][y * cols + x] = min steps to safely reach home at t=N (or Infinity if dead-end)
  const minDist = 4;
  const ghostPaths = [];

  for (let g = 0; g < candidateStarts.length; g++) {
    const home = candidateStarts[g];
    const size = ROWS * cols;
    const canFinish = Array.from({ length: N + 1 }, () => new Uint8Array(size));

    // At t = N, require returning to exact home cell for a 100% seamless loop
    if (isCellSafe(N, home.x, home.y, minDist)) {
      canFinish[N][home.y * cols + home.x] = 1;
    } else {
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < cols; x++) {
          if (isCellSafe(N, x, y, minDist)) canFinish[N][y * cols + x] = 1;
        }
      }
    }

    for (let t = N - 1; t >= 0; t--) {
      const curRow = canFinish[t];
      const nextRow = canFinish[t + 1];
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < cols; x++) {
          if (!isCellSafe(t, x, y, minDist)) continue;
          for (const d of dirs) {
            const nx = x + d.x;
            const ny = y + d.y;
            if (nx < 0 || nx >= cols || ny < 0 || ny >= ROWS) continue;
            if (nextRow[ny * cols + nx]) {
              curRow[y * cols + x] = 1;
              break;
            }
          }
        }
      }
    }

    // Verify start is reachable; otherwise pick nearest reachable start cell
    let startPos = { x: home.x, y: home.y };
    if (!canFinish[0][startPos.y * cols + startPos.x]) {
      let bestD = Infinity;
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < cols; x++) {
          if (canFinish[0][y * cols + x]) {
            const d = Math.abs(x - home.x) + Math.abs(y - home.y);
            if (d < bestD) {
              bestD = d;
              startPos = { x, y };
            }
          }
        }
      }
    }

    const path = [startPos];
    let prevDir = { ...home.dir };

    for (let t = 1; t <= N; t++) {
      const cur = path[t - 1];
      const pacNow = pacPath[t];
      const pacPrev = pacPath[t - 1];
      const stepsLeft = N - t;

      let best = null;
      let bestScore = -Infinity;

      for (const d of dirs) {
        const nx = cur.x + d.x;
        const ny = cur.y + d.y;
        if (nx < 0 || nx >= cols || ny < 0 || ny >= ROWS) continue;
        if (!canFinish[t][ny * cols + nx]) continue;
        if (nx === pacPrev.x && ny === pacPrev.y && cur.x === pacNow.x && cur.y === pacNow.y) continue;

        let score = 0;
        const dPac = Math.abs(nx - pacNow.x) + Math.abs(ny - pacNow.y);

        // Stay comfortably away from Pac-Man
        score += Math.min(dPac, 12) * 2.2;

        // Avoid overlapping already-planned ghosts
        for (let og = 0; og < g; og++) {
          const other = ghostPaths[og][t];
          const dGhost = Math.abs(nx - other.x) + Math.abs(ny - other.y);
          if (dGhost === 0) score -= 40;
          else if (dGhost === 1) score -= 18;
          else if (dGhost === 2) score -= 5;
        }

        // Smooth arcade cruising
        if (d.x === 0 && d.y === 0) score -= 5.5;
        else if (d.x === prevDir.x && d.y === prevDir.y) score += 5.0;
        else if (d.x === -prevDir.x && d.y === -prevDir.y) score -= 3.5;

        // Keep ghosts nicely distributed across columns and off borders when cruising
        const zoneCenterX = ((g + 0.5) / candidateStarts.length) * cols;
        score -= Math.abs(nx - zoneCenterX) * 0.1;
        if (ny >= 1 && ny <= 5) score += 0.9;

        // Guide back smoothly toward home near the end of the loop
        if (stepsLeft <= 50) {
          const dHome = Math.abs(nx - home.x) + Math.abs(ny - home.y);
          score -= dHome * (stepsLeft <= 20 ? 6 : 1.5);
        }

        score += Math.sin(t * 0.31 + g * 2.3 + nx * 0.4 + ny * 1.1) * 0.4;

        if (score > bestScore) {
          bestScore = score;
          best = { x: nx, y: ny, dx: d.x, dy: d.y };
        }
      }

      if (!best) {
        throw new Error(`Ghost ${g} unexpectedly had no valid step at t=${t}`);
      }
      path.push({ x: best.x, y: best.y });
      if (best.dx !== 0 || best.dy !== 0) prevDir = { x: best.dx, y: best.dy };
    }

    ghostPaths.push(path);
  }

  // Strict verification across every single frame
  let globalMinDist = Infinity;
  for (let t = 0; t <= N; t++) {
    for (let g = 0; g < ghostPaths.length; g++) {
      const d = manhattan(pacPath[t], ghostPaths[g][t]);
      if (d < globalMinDist) globalMinDist = d;
      if (d < 3) {
        throw new Error(`Collision safety violated at t=${t} for ghost ${g}: dist=${d}`);
      }
      if (t > 0 && manhattan(ghostPaths[g][t], ghostPaths[g][t - 1]) > 1) {
        throw new Error(`Ghost ${g} teleported at t=${t}`);
      }
    }
  }

  console.log(`Verified 0 collisions across ${N + 1} frames (min Pac-Man/Ghost distance = ${globalMinDist} cells)`);
  return ghostPaths;
}

function cellCenter(col, row, offsetX) {
  return {
    cx: +(offsetX + col * STEP + CELL / 2).toFixed(2),
    cy: +(OFFSET_Y + row * STEP + CELL / 2).toFixed(2),
  };
}

function compressTranslateKeyframes(points, totalSteps, offsetX) {
  const frames = [];
  for (let i = 0; i < points.length; i++) {
    const isEnd = i === 0 || i === points.length - 1;
    let keep = isEnd;
    if (!keep) {
      const dx1 = points[i].x - points[i - 1].x;
      const dy1 = points[i].y - points[i - 1].y;
      const dx2 = points[i + 1].x - points[i].x;
      const dy2 = points[i + 1].y - points[i].y;
      if (dx1 !== dx2 || dy1 !== dy2) keep = true;
    }
    if (keep) {
      const pct = +((i / totalSteps) * 100).toFixed(3);
      const { cx, cy } = cellCenter(points[i].x, points[i].y, offsetX);
      frames.push(`${pct}%{transform:translate(${cx}px,${cy}px)}`);
    }
  }
  return frames.join("");
}

function buildRotationKeyframes(points, totalSteps) {
  const angleOf = (dx, dy) => {
    if (dx > 0) return 0;
    if (dx < 0) return 180;
    if (dy > 0) return 90;
    if (dy < 0) return -90;
    return null;
  };
  const frames = [];
  let lastAngle = null;
  for (let i = 0; i < points.length - 1; i++) {
    const ang = angleOf(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    if (ang !== null && ang !== lastAngle) {
      const pct = +((i / totalSteps) * 100).toFixed(3);
      frames.push(`${pct}%{transform:rotate(${ang}deg)}`);
      lastAngle = ang;
    }
  }
  if (lastAngle !== null) {
    frames.push(`100%{transform:rotate(${lastAngle}deg)}`);
  }
  return frames.join("");
}

function buildPupilKeyframes(points, totalSteps) {
  const offsetOf = (dx, dy) => {
    if (dx > 0) return "0.9px,0px";
    if (dx < 0) return "-0.9px,0px";
    if (dy > 0) return "0px,0.9px";
    if (dy < 0) return "0px,-0.9px";
    return null;
  };
  const frames = [];
  let last = null;
  for (let i = 0; i < points.length - 1; i++) {
    const off = offsetOf(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    if (off !== null && off !== last) {
      const pct = +((i / totalSteps) * 100).toFixed(3);
      frames.push(`${pct}%{transform:translate(${off})}`);
      last = off;
    }
  }
  if (last !== null) {
    frames.push(`100%{transform:translate(${last})}`);
  }
  return frames.join("");
}

function renderSvg({ theme, cols, cells, monthLabels, pacPath, eatTime, ghostPaths, fontB64 }) {
  const isDark = theme === "dark";
  const palette = isDark
    ? {
        bg: "#09090b",
        border: "#27272a",
        month: "#94949e",
        c0: "#161b22",
        c1: "#1f3314",
        c2: "#365919",
        c3: "#65a30d",
        c4: "#b5ff6d",
        pacFill: "#facc15",
        pacStroke: "#09090b",
        pacStrokeW: "0.9",
        pacEye: "#09090b",
        ghosts: ["#38bdf8", "#f472b6", "#fb923c"],
        ghostStroke: "#09090b",
        ghostStrokeW: "0.7",
        eyeWhite: "#ffffff",
        pupil: "#09090b",
      }
    : {
        bg: "#fafafa",
        border: "#e4e4e7",
        month: "#52525b",
        c0: "#ebedf0",
        c1: "#d9f99d",
        c2: "#a3e635",
        c3: "#65a30d",
        c4: "#3f6212",
        pacFill: "#f59e0b",
        pacStroke: "#18181b",
        pacStrokeW: "1.25",
        pacEye: "#18181b",
        ghosts: ["#0284c7", "#db2777", "#ea580c"],
        ghostStroke: "#18181b",
        ghostStrokeW: "0.9",
        eyeWhite: "#ffffff",
        pupil: "#09090b",
      };

  const gridW = (cols - 1) * STEP + CELL;
  const offsetX = +((SVG_W - gridW) / 2).toFixed(2);
  const totalSteps = pacPath.length - 1;
  const durMs = totalSteps * 155;

  const cellKeyframes = [];
  const cellRects = [];
  let animIdx = 0;

  for (const c of cells) {
    const x = +(offsetX + c.col * STEP).toFixed(2);
    const y = +(OFFSET_Y + c.row * STEP).toFixed(2);
    const k = `${c.col},${c.row}`;
    if (c.level > 0 && eatTime.has(k)) {
      const t = eatTime.get(k);
      const pct = +((t / totalSteps) * 100).toFixed(3);
      const cls = `e${animIdx++}`;
      cellKeyframes.push(
        `@keyframes ${cls}{0%,${pct}%{fill:var(--c${c.level})}${Math.min(100, +(pct + 0.01).toFixed(3))}%,99.5%{fill:var(--c0)}100%{fill:var(--c${c.level})}}.${cls}{fill:var(--c${c.level});animation:${cls} ${durMs}ms linear infinite}`
      );
      cellRects.push(`<rect class="cell ${cls}" x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="2.5"/>`);
    } else {
      cellRects.push(`<rect class="cell" x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="2.5"/>`);
    }
  }

  const pacTranslateKf = compressTranslateKeyframes(pacPath, totalSteps, offsetX);
  const pacRotKf = buildRotationKeyframes(pacPath, totalSteps);

  const ghostCss = ghostPaths
    .map((gp, i) => {
      const posKf = compressTranslateKeyframes(gp, totalSteps, offsetX);
      const pupKf = buildPupilKeyframes(gp, totalSteps);
      return (
        `@keyframes gpos${i}{${posKf}}.gpos${i}{animation:gpos${i} ${durMs}ms linear infinite}` +
        `@keyframes gpup${i}{${pupKf}}.gpup${i}{animation:gpup${i} ${durMs}ms steps(1,end) infinite}`
      );
    })
    .join("\n");

  const monthText = monthLabels
    .map((m) => {
      const x = +(offsetX + m.col * STEP).toFixed(2);
      return `<text class="m" x="${x}" y="22">${m.label}</text>`;
    })
    .join("");

  const ghostElements = ghostPaths
    .map((_, i) => {
      const color = palette.ghosts[i];
      return `<g class="gpos${i}">
    <path d="M -6.2 6.2 L -6.2 -1 A 6.2 6.2 0 0 1 6.2 -1 L 6.2 6.2 L 4.1 4.1 L 2.1 6.2 L 0 4.1 L -2.1 6.2 L -4.1 4.1 Z" fill="${color}" stroke="${palette.ghostStroke}" stroke-width="${palette.ghostStrokeW}" stroke-linejoin="round"/>
    <ellipse cx="-2.2" cy="-1.2" rx="1.8" ry="2.2" fill="${palette.eyeWhite}"/>
    <ellipse cx="2.2" cy="-1.2" rx="1.8" ry="2.2" fill="${palette.eyeWhite}"/>
    <g class="gpup${i}">
      <circle cx="-2.2" cy="-1.2" r="1.0" fill="${palette.pupil}"/>
      <circle cx="2.2" cy="-1.2" r="1.0" fill="${palette.pupil}"/>
    </g>
  </g>`;
    })
    .join("\n  ");

  return `<svg width="${SVG_W}" height="${SVG_H}" viewBox="0 0 ${SVG_W} ${SVG_H}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Pac-Man contribution graph for ${USERNAME}">
  <style>
    @font-face{font-family:'Plus Jakarta Sans';font-style:normal;font-weight:500;src:url('data:font/woff2;base64,${fontB64}') format('woff2');}
    :root{--c0:${palette.c0};--c1:${palette.c1};--c2:${palette.c2};--c3:${palette.c3};--c4:${palette.c4}}
    .m{font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:10.5px;font-weight:500;fill:${palette.month}}
    .cell{fill:var(--c0);shape-rendering:geometricPrecision}
    ${cellKeyframes.join("")}
    @keyframes pacpos{${pacTranslateKf}}
    .pacpos{animation:pacpos ${durMs}ms linear infinite}
    @keyframes pacdir{${pacRotKf}}
    .pacdir{animation:pacdir ${durMs}ms steps(1,end) infinite}
    @keyframes chompOpen{0%,49.9%{opacity:1}50%,100%{opacity:0}}
    @keyframes chompClosed{0%,49.9%{opacity:0}50%,100%{opacity:1}}
    .pac-open{animation:chompOpen 260ms steps(1,end) infinite}
    .pac-closed{animation:chompClosed 260ms steps(1,end) infinite}
    ${ghostCss}
  </style>
  <rect x="0.5" y="0.5" width="${SVG_W - 1}" height="${SVG_H - 1}" rx="12" fill="${palette.bg}" stroke="${palette.border}"/>
  ${monthText}
  ${cellRects.join("")}
  ${ghostElements}
  <g class="pacpos">
    <g class="pacdir">
      <g class="pac-open">
        <path d="M 0 0 L 5.6 -4.5 A 7.2 7.2 0 1 0 5.6 4.5 Z" fill="${palette.pacFill}" stroke="${palette.pacStroke}" stroke-width="${palette.pacStrokeW}" stroke-linejoin="round"/>
        <circle cx="0.6" cy="-3.6" r="1.0" fill="${palette.pacEye}"/>
      </g>
      <g class="pac-closed">
        <path d="M 0 0 L 7.0 -1.2 A 7.2 7.2 0 1 0 7.0 1.2 Z" fill="${palette.pacFill}" stroke="${palette.pacStroke}" stroke-width="${palette.pacStrokeW}" stroke-linejoin="round"/>
        <circle cx="0.6" cy="-3.6" r="1.0" fill="${palette.pacEye}"/>
      </g>
    </g>
  </g>
</svg>
`;
}

async function main() {
  fs.mkdirSync(DIST_DIR, { recursive: true });
  const [{ cols, cells, monthLabels }, fontB64] = await Promise.all([
    fetchContributions(USERNAME),
    fetchJakartaFontBase64(),
  ]);

  const { pacPath, eatTime } = buildPacmanPath(cols, cells);
  const ghostPaths = buildGhostPaths(cols, pacPath);

  const darkSvg = renderSvg({
    theme: "dark",
    cols,
    cells,
    monthLabels,
    pacPath,
    eatTime,
    ghostPaths,
    fontB64,
  });
  const lightSvg = renderSvg({
    theme: "light",
    cols,
    cells,
    monthLabels,
    pacPath,
    eatTime,
    ghostPaths,
    fontB64,
  });

  fs.writeFileSync(path.join(DIST_DIR, "pacman-contribution-graph-dark.svg"), darkSvg, "utf8");
  fs.writeFileSync(path.join(DIST_DIR, "pacman-contribution-graph.svg"), lightSvg, "utf8");

  console.log(`Generated pacman-contribution-graph-dark.svg (${darkSvg.length} bytes)`);
  console.log(`Generated pacman-contribution-graph.svg (${lightSvg.length} bytes)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
