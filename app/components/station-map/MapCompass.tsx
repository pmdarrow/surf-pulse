import { useRef, useState, type PointerEvent } from "react";
import type { Map } from "maplibre-gl";

interface Props {
  map: Map;
  bearing: number;
}

interface CompassDrag {
  pointerId: number;
  startX: number;
  startY: number;
  centerX: number;
  centerY: number;
  lastAngle: number | null;
  moved: boolean;
}

function pointerAngle(x: number, y: number, centerX: number, centerY: number) {
  // Wait until a grab at the center moves onto the dial to avoid an angle jump.
  if (Math.hypot(x - centerX, y - centerY) < 6) return null;
  return (Math.atan2(y - centerY, x - centerX) * 180) / Math.PI;
}

export function MapCompass({ map, bearing }: Props) {
  const dragRef = useRef<CompassDrag | null>(null);
  const suppressClickRef = useRef(false);
  const [dragging, setDragging] = useState(false);

  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.stopPropagation();
    map.stop();
    const rect = event.currentTarget.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    suppressClickRef.current = false;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      centerX,
      centerY,
      lastAngle: pointerAngle(event.clientX, event.clientY, centerX, centerY),
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) return;
      drag.moved = true;
      setDragging(true);
    }
    const angle = pointerAngle(event.clientX, event.clientY, drag.centerX, drag.centerY);
    if (angle !== null && drag.lastAngle !== null) {
      // Follow the shortest arc when the pointer crosses the -180/180 degree seam.
      const delta = ((angle - drag.lastAngle + 540) % 360) - 180;
      map.setBearing(map.getBearing() - delta);
    }
    drag.lastAngle = angle;
  };

  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    suppressClickRef.current = drag.moved;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const cancelDrag = () => {
    dragRef.current = null;
    setDragging(false);
  };

  return (
    <button
      type="button"
      aria-label="Reset map to north"
      title="Drag to rotate the map. Click to reset north."
      className={`station-compass-button relative grid size-9 touch-none place-items-center rounded-full border border-white/60 text-foreground shadow-md backdrop-blur-md outline-none select-none focus-visible:ring-2 focus-visible:ring-ring ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
      onPointerDown={startDrag}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={cancelDrag}
      onLostPointerCapture={cancelDrag}
      onDoubleClick={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        if (event.detail > 0 && suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        map.resetNorth();
      }}
    >
      <svg
        viewBox="0 0 64 64"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full"
      >
        <g data-compass-dial transform={`rotate(${-bearing} 32 32)`}>
          {Array.from({ length: 16 }, (_, index) =>
            index === 0 ? null : (
              <line
                key={index}
                x1="32"
                y1="7"
                x2="32"
                y2={index % 4 === 0 ? "12" : "11"}
                transform={`rotate(${index * 22.5} 32 32)`}
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                opacity={index % 4 === 0 ? 0.6 : 0.15}
              />
            )
          )}
          <path d="M32 4 28 13 36 13Z" fill="#ef4444" strokeLinejoin="round" />
        </g>
      </svg>
      <span aria-hidden="true" className="pointer-events-none text-[15px] leading-none font-medium">
        N
      </span>
    </button>
  );
}
