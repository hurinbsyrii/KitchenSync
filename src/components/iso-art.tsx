/**
 * Line-art isometric blocks for the homepage bento cards.
 *
 * Each box is [x, y, z, width, depth, height] on a unit grid. Boxes
 * are drawn back to front, so they should not intersect each other.
 */
export type IsoBox = [number, number, number, number, number, number];

type Point = [number, number];

const COS = Math.cos(Math.PI / 6);
const SIN = Math.sin(Math.PI / 6);

function project(x: number, y: number, z: number, unit: number): Point {
  return [(x - y) * COS * unit, ((x + y) * SIN - z) * unit];
}

type IsoBlocksProps = {
  boxes: IsoBox[];
  unit?: number;
  stroke?: string;
  strokeWidth?: number;
  /** Fill for the top, right (x) and left (y) faces. */
  fills?: [string, string, string];
  className?: string;
};

export default function IsoBlocks({
  boxes,
  unit = 40,
  stroke = "currentColor",
  strokeWidth = 1.5,
  fills = ["none", "none", "none"],
  className,
}: IsoBlocksProps) {
  const ordered = [...boxes].sort(
    (a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]),
  );

  const faces = ordered.flatMap(([x, y, z, w, d, h]) => {
    const p = (px: number, py: number, pz: number) => project(px, py, pz, unit);
    return [
      // top
      {
        points: [
          p(x, y, z + h),
          p(x + w, y, z + h),
          p(x + w, y + d, z + h),
          p(x, y + d, z + h),
        ],
        fill: fills[0],
      },
      // right face (x + w)
      {
        points: [
          p(x + w, y, z),
          p(x + w, y + d, z),
          p(x + w, y + d, z + h),
          p(x + w, y, z + h),
        ],
        fill: fills[1],
      },
      // left face (y + d)
      {
        points: [
          p(x, y + d, z),
          p(x + w, y + d, z),
          p(x + w, y + d, z + h),
          p(x, y + d, z + h),
        ],
        fill: fills[2],
      },
    ];
  });

  const all = faces.flatMap((face) => face.points);
  const pad = strokeWidth * 2;
  const minX = Math.min(...all.map(([px]) => px)) - pad;
  const minY = Math.min(...all.map(([, py]) => py)) - pad;
  const width = Math.max(...all.map(([px]) => px)) - minX + pad;
  const height = Math.max(...all.map(([, py]) => py)) - minY + pad;

  return (
    <svg
      className={className}
      viewBox={`${minX.toFixed(1)} ${minY.toFixed(1)} ${width.toFixed(1)} ${height.toFixed(1)}`}
      fill="none"
      aria-hidden="true"
    >
      {faces.map((face, i) => (
        <polygon
          key={i}
          points={face.points
            .map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`)
            .join(" ")}
          fill={face.fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}
