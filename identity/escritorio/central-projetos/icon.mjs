// Folder with descending arrow, designed by GPT-6.2 Astra for the BitBuddies grid.
export const projectIcon = [
  '................',
  '................',
  '..#####.........',
  '.##...##........',
  '.#.....#######..',
  '.#...........##.',
  '.##############.',
  '.##..........##.',
  '.##..##..##..##.',
  '.##...####...##.',
  '.##....##....##.',
  '.##..........##.',
  '.##############.',
  '..############..',
  '................',
  '................',
];

export function paintProjectIcon(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 16, 16);
  ctx.fillStyle = getComputedStyle(canvas).color;

  projectIcon.forEach((line, y) => {
    Array.from(line).forEach((pixel, x) => {
      if (pixel === '#') ctx.fillRect(x, y, 1, 1);
    });
  });
}
