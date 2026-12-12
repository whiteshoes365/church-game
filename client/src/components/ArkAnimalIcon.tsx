import { ARK_MODELS, modelBounds, type ArkBox } from '../ark';

interface Props {
  species: string;
  size?: number;
  // 아직 못 모은 동물: 실루엣(그림자)만
  silhouette?: boolean;
  title?: string;
  // 다른 SVG 안에 넣을 때 위치
  x?: number;
  y?: number;
}

// 방주 동물 2D 그림: 3D 모양 데이터를 옆에서 본 모습으로 그린다 (앞이 오른쪽).
// 먼 쪽(왼쪽 x)부터 그려서 가까운 상자가 위에 오게 한다.
// 앞을 보는 얇은 눈 상자는 옆에서 보면 선이 되므로, 머리 옆면으로 옮겨 그린다.
// 눈은 머리보다 나중에(맨 위에) 그리고, 양쪽 눈 중 보이는 쪽(x>0) 하나만 그린다.
function sideRects(boxes: ArkBox[]) {
  const isEye = (b: ArkBox) => b[3] <= 0.25 && b[4] !== 0;
  const body = boxes.filter((b) => !isEye(b)).sort((a, b) => a[4] - b[4]);
  const eyes = boxes.filter((b) => isEye(b) && b[4] > 0);
  return [
    ...body.map(([color, , h, d, , y, z]) => ({ color, left: z - d / 2, top: y + h / 2, width: d, height: h })),
    ...eyes.map(([color, w, h, , , y, z]) => {
      const cz = z - w * 1.3;
      return { color, left: cz - w / 2, top: y + h / 2, width: w, height: h };
    }),
  ];
}

export function ArkAnimalIcon({ species, size = 48, silhouette = false, title, x, y }: Props) {
  const boxes = ARK_MODELS[species];
  if (!boxes) return null;
  const b = modelBounds(boxes);
  const pad = 0.6;
  const w = b.z1 - b.z0 + pad * 2;
  const h = b.y1 - b.y0 + pad * 2;
  const side = Math.max(w, h);
  const ox = b.z0 - pad - (side - w) / 2;
  const oy = b.y1 + pad + (side - h) / 2; // 위쪽 끝 (SVG 는 y 가 아래로 커진다)
  return (
    <svg
      x={x}
      y={y}
      width={size}
      height={size}
      viewBox={`0 0 ${side.toFixed(2)} ${side.toFixed(2)}`}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      shapeRendering="crispEdges"
      className={`ark-icon ${silhouette ? 'silhouette' : ''}`}
    >
      {sideRects(boxes).map((r, i) => (
        <rect
          key={i}
          x={(r.left - ox).toFixed(2)}
          y={(oy - r.top).toFixed(2)}
          width={r.width.toFixed(2)}
          height={r.height.toFixed(2)}
          fill={silhouette ? 'currentColor' : r.color}
        />
      ))}
    </svg>
  );
}

// 알 그림 (진행도 0~2 → 금이 늘어남)
export function ArkEggIcon({ progress, per = 3, size = 64 }: { progress: number; per?: number; size?: number }) {
  const cracks = Math.min(progress, per - 1);
  return (
    <svg width={size} height={size} viewBox="0 0 20 24" aria-hidden="true" shapeRendering="crispEdges" className="ark-egg">
      <rect x="6" y="1" width="8" height="2" fill="#fff4cc" />
      <rect x="4" y="3" width="12" height="3" fill="#fff4cc" />
      <rect x="3" y="6" width="14" height="12" fill="#fff4cc" />
      <rect x="4" y="18" width="12" height="3" fill="#fff4cc" />
      <rect x="6" y="21" width="8" height="2" fill="#f1e2a8" />
      <rect x="5" y="9" width="2" height="2" fill="#7fc8f0" />
      <rect x="12" y="13" width="3" height="2" fill="#7fc8f0" />
      <rect x="8" y="17" width="2" height="2" fill="#f5a3c0" />
      {cracks >= 1 && (
        <g fill="#c27a2c">
          <rect x="6" y="7" width="2" height="1" />
          <rect x="8" y="8" width="1" height="2" />
          <rect x="9" y="9" width="2" height="1" />
        </g>
      )}
      {cracks >= 2 && (
        <g fill="#c27a2c">
          <rect x="11" y="8" width="1" height="2" />
          <rect x="12" y="10" width="2" height="1" />
          <rect x="14" y="9" width="1" height="2" />
          <rect x="10" y="10" width="1" height="2" />
        </g>
      )}
    </svg>
  );
}
