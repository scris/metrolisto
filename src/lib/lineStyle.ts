// City validation guarantees six-digit sRGB colours. Keep badge text readable
// even on the yellow, silver and pastel lines.
export function lineStyle(background: string) {
  const [r, g, b] = [1, 3, 5].map((offset) => {
    const channel = parseInt(background.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const brightness = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return { background, color: brightness > 0.179 ? '#070c16' : '#fff' };
}
