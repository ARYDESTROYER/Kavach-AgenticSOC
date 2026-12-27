/**
 * The one renderer of a mark's serialisable geometry (paths, circles, rects, lines), shared
 * by `SourceMark` and `CategoryMark` (Round 21, SRC 7.4), so both draw a definition the same
 * way: every shape strokes or fills with `currentColor`, nothing else.
 */
import type { SourceMarkDefinition } from './assets/source-marks';

/** The drawing part of a mark definition. */
export type MarkGeometryDefinition = Pick<SourceMarkDefinition, 'paths' | 'circles' | 'rects' | 'lines'>;

export function MarkGeometry({ definition }: { definition: MarkGeometryDefinition }) {
  return (
    <>
      {definition.paths?.map((path, index) => (
        <path
          key={`p-${index}`}
          d={path.d}
          fill={path.fill ? 'currentColor' : 'none'}
          stroke={path.fill ? 'none' : 'currentColor'}
          strokeWidth={path.strokeWidth}
          opacity={path.opacity}
        />
      ))}
      {definition.circles?.map((circle, index) => (
        <circle
          key={`c-${index}`}
          cx={circle.cx}
          cy={circle.cy}
          r={circle.r}
          fill={circle.fill ? 'currentColor' : 'none'}
          stroke={circle.fill ? 'none' : 'currentColor'}
          opacity={circle.opacity}
        />
      ))}
      {definition.rects?.map((rect, index) => (
        <rect
          key={`r-${index}`}
          x={rect.x}
          y={rect.y}
          width={rect.width}
          height={rect.height}
          rx={rect.rx}
          fill={rect.fill ? 'currentColor' : 'none'}
          stroke={rect.fill ? 'none' : 'currentColor'}
          opacity={rect.opacity}
        />
      ))}
      {definition.lines?.map((line, index) => (
        <line key={`l-${index}`} x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} opacity={line.opacity} />
      ))}
    </>
  );
}
