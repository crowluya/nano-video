export function wrapCaption(text: string, width: number) {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let chars = Array.from(paragraph.trim());
    while (chars.length > width) {
      const space = chars.slice(0, width + 1).lastIndexOf(" ");
      const cut = space >= width / 3 ? space : width;
      lines.push(chars.slice(0, cut).join("").trim());
      chars = chars.slice(cut);
      if (chars[0] === " ") chars.shift();
    }
    if (chars.length) lines.push(chars.join(""));
  }
  return lines;
}
// Preview and encoder consume identical SVG paths, wrapping and safe bounds.
export function captionSvg(
  text: string,
  card: boolean,
  w: number,
  h: number,
  position: "center" | "lower" = "center",
) {
  const lines = wrapCaption(
    card ? text : text.replace(/\s+/g, " "),
    w < h ? 17 : 29,
  );
  const size = Math.min(
    Math.min(w, h) * (card ? 0.066 : 0.078),
    (h * 0.6) / Math.max(1, lines.length) / 1.3,
  );
  const step = size * 1.3;
  const height = lines.length * step + size * 0.46;
  const center = card
    ? h * 0.48
    : Math.min(h * (position === "lower" ? 0.68 : 0.5), h * 0.79 - height / 2);
  const y = center - height / 2;
  const widths = lines.map((line) =>
    Array.from(line).reduce(
      (n, c) => n + (/[MW@]|[^ -~]/.test(c) ? 1.05 : 0.74),
      0,
    ),
  );
  const px = Math.min(size, (w * 0.71) / Math.max(1, ...widths));
  const width = Math.min(w * 0.8, Math.max(...widths, 1) * px + size * 1.1);
  const x = card ? w * 0.5 : w * 0.48;
  const labels = lines
    .map((line, i) => {
      const clean = line
        .replace(/[\x00-\x1f]/g, "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
      return `<text x="${x}" y="${center + (i - (lines.length - 1) / 2) * step + px * 0.34}" font-size="${px}" font-family="sans-serif" font-weight="bold" text-anchor="middle" fill="${card && i === 0 ? "#fadc69" : "white"}">${clean}</text>`;
    })
    .join("");
  const bg = card
    ? '<rect width="100%" height="100%" fill="#12202e"/>'
    : lines.length
      ? `<rect x="${x - width / 2}" y="${y}" width="${width}" height="${height}" rx="${Math.min(size * 0.72, height / 2)}" fill="#101519" opacity=".89"/>`
      : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${bg}${labels}</svg>`;
}
