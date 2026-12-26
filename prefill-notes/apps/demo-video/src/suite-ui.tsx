import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Easing, interpolate } from "remotion";
import { ease, typed } from "./fx";
import { C, MONO, SANS } from "./ui";

export const SUITE_W = 1920;
export const SUITE_H = 1080;
export const SUITE_FPS = 30;
export const SUITE_DURATION = 3600; // Exact 2:00 (120.0s @ 30fps)

export type AppId = "notes" | "journal" | "tasks" | "drive" | "docs" | "sheets" | "books";

/** Exact brand colors from AppRail.tsx and the original prefill-16x9.mp4 video. */
export const APP_META: Record<AppId, { name: string; color: string; bg: string }> = {
  notes: { name: "Notes", color: "#E6BE58", bg: "#F4D368" },
  journal: { name: "Journal", color: "#E89570", bg: "#F5A882" },
  tasks: { name: "Tasks", color: "#69BE89", bg: "#7ED39F" },
  drive: { name: "Drive", color: "#72A8E8", bg: "#89BDF4" },
  docs: { name: "Docs", color: "#A48BEA", bg: "#B8A3F4" },
  sheets: { name: "Sheets", color: "#4DC5B1", bg: "#64D4C1" },
  books: { name: "Books", color: "#DE8C9F", bg: "#EB9FB1" },
};

/** Exact 24x24 pixel SVG icon paths from AppRail.tsx. */
export const APP_ICONS: Record<AppId, string> = {
  notes:
    "M7 2h2v1h-2zM11 2h2v1h-2zM15 2h2v1h-2zM7 3h2v1h-2zM11 3h2v1h-2zM15 3h2v1h-2zM6 4h12v1h-12zM5 5h1v1h-1zM18 5h1v1h-1zM4 6h1v1h-1zM19 6h1v1h-1zM4 7h1v1h-1zM19 7h1v1h-1zM4 8h1v1h-1zM8 8h9v1h-9zM19 8h1v1h-1zM4 9h1v1h-1zM19 9h1v1h-1zM4 10h1v1h-1zM19 10h1v1h-1zM4 11h1v1h-1zM8 11h7v1h-7zM19 11h1v1h-1zM4 12h1v1h-1zM19 12h1v1h-1zM4 13h1v1h-1zM19 13h1v1h-1zM4 14h1v1h-1zM8 14h9v1h-9zM19 14h1v1h-1zM4 15h1v1h-1zM19 15h1v1h-1zM4 16h1v1h-1zM19 16h1v1h-1zM4 17h1v1h-1zM19 17h1v1h-1zM4 18h1v1h-1zM19 18h1v1h-1zM5 19h1v1h-1zM18 19h1v1h-1zM6 20h12v1h-12z",
  journal:
    "M8 3h4v1h-4zM13 3h4v1h-4zM7 4h1v1h-1zM12 4h1v1h-1zM17 4h1v1h-1zM6 5h1v1h-1zM12 5h1v1h-1zM18 5h1v1h-1zM5 6h1v1h-1zM12 6h1v1h-1zM19 6h1v1h-1zM4 7h1v1h-1zM12 7h1v1h-1zM20 7h1v1h-1zM4 8h1v1h-1zM6 8h4v1h-4zM12 8h1v1h-1zM15 8h4v1h-4zM20 8h1v1h-1zM4 9h1v1h-1zM12 9h1v1h-1zM20 9h1v1h-1zM4 10h1v1h-1zM12 10h1v1h-1zM20 10h1v1h-1zM4 11h1v1h-1zM6 11h4v1h-4zM12 11h1v1h-1zM15 11h4v1h-4zM20 11h1v1h-1zM4 12h1v1h-1zM12 12h1v1h-1zM20 12h1v1h-1zM4 13h1v1h-1zM12 13h1v1h-1zM20 13h1v1h-1zM4 14h1v1h-1zM6 14h3v1h-3zM12 14h1v1h-1zM16 14h3v1h-3zM20 14h1v1h-1zM4 15h1v1h-1zM12 15h1v1h-1zM20 15h1v1h-1zM4 16h1v1h-1zM12 16h1v1h-1zM20 16h1v1h-1zM4 17h1v1h-1zM12 17h1v1h-1zM20 17h1v1h-1zM4 18h1v1h-1zM12 18h1v1h-1zM20 18h1v1h-1zM4 19h1v1h-1zM12 19h1v1h-1zM20 19h1v1h-1zM5 20h15v1h-15z",
  tasks:
    "M5 6h14v1h-14zM21 6h1v1h-1zM4 7h1v1h-1zM19 7h2v1h-2zM4 8h1v1h-1zM19 8h1v1h-1zM4 9h1v1h-1zM18 9h2v1h-2zM4 10h1v1h-1zM17 10h1v1h-1zM19 10h1v1h-1zM4 11h1v1h-1zM16 11h1v1h-1zM19 11h1v1h-1zM4 12h1v1h-1zM7 12h1v1h-1zM15 12h1v1h-1zM19 12h1v1h-1zM4 13h1v1h-1zM8 13h1v1h-1zM14 13h1v1h-1zM19 13h1v1h-1zM4 14h1v1h-1zM9 14h1v1h-1zM13 14h1v1h-1zM19 14h1v1h-1zM4 15h1v1h-1zM10 15h1v1h-1zM12 15h1v1h-1zM19 15h1v1h-1zM4 16h1v1h-1zM11 16h1v1h-1zM19 16h1v1h-1zM4 17h1v1h-1zM19 17h1v1h-1zM4 18h1v1h-1zM19 18h1v1h-1zM4 19h1v1h-1zM19 19h1v1h-1zM5 20h14v1h-14z",
  drive:
    "M3 5h6v1h-6zM2 6h1v1h-1zM9 6h1v1h-1zM2 7h1v1h-1zM10 7h11v1h-11zM2 8h1v1h-1zM21 8h1v1h-1zM2 9h1v1h-1zM21 9h1v1h-1zM2 10h1v1h-1zM21 10h1v1h-1zM2 11h1v1h-1zM21 11h1v1h-1zM2 12h1v1h-1zM21 12h1v1h-1zM2 13h1v1h-1zM21 13h1v1h-1zM2 14h1v1h-1zM21 14h1v1h-1zM2 15h1v1h-1zM21 15h1v1h-1zM2 16h1v1h-1zM21 16h1v1h-1zM2 17h1v1h-1zM21 17h1v1h-1zM2 18h1v1h-1zM21 18h1v1h-1zM2 19h1v1h-1zM21 19h1v1h-1zM3 20h18v1h-18z",
  docs:
    "M5 3h10v1h-10zM4 4h1v1h-1zM15 4h1v1h-1zM4 5h1v1h-1zM15 5h2v1h-2zM4 6h1v1h-1zM15 6h1v1h-1zM17 6h1v1h-1zM4 7h1v1h-1zM15 7h5v1h-5zM4 8h1v1h-1zM19 8h1v1h-1zM4 9h1v1h-1zM19 9h1v1h-1zM4 10h1v1h-1zM7 10h10v1h-10zM19 10h1v1h-1zM4 11h1v1h-1zM19 11h1v1h-1zM4 12h1v1h-1zM19 12h1v1h-1zM4 13h1v1h-1zM7 13h7v1h-7zM19 13h1v1h-1zM4 14h1v1h-1zM19 14h1v1h-1zM4 15h1v1h-1zM19 15h1v1h-1zM4 16h1v1h-1zM7 16h9v1h-9zM19 16h1v1h-1zM4 17h1v1h-1zM19 17h1v1h-1zM4 18h1v1h-1zM19 18h1v1h-1zM4 19h1v1h-1zM18 19h1v1h-1zM5 20h13v1h-13z",
  sheets:
    "M4 4h17v1h-17zM3 5h1v1h-1zM9 5h1v1h-1zM15 5h1v1h-1zM21 5h1v1h-1zM3 6h1v1h-1zM5 6h3v1h-3zM9 6h1v1h-1zM11 6h3v1h-3zM15 6h1v1h-1zM17 6h3v1h-3zM21 6h1v1h-1zM3 7h1v1h-1zM5 7h3v1h-3zM9 7h1v1h-1zM11 7h3v1h-3zM15 7h1v1h-1zM17 7h3v1h-3zM21 7h1v1h-1zM3 8h1v1h-1zM9 8h1v1h-1zM15 8h1v1h-1zM21 8h1v1h-1zM3 9h19v1h-19zM3 10h1v1h-1zM9 10h1v1h-1zM15 10h1v1h-1zM21 10h1v1h-1zM3 11h1v1h-1zM9 11h1v1h-1zM15 11h1v1h-1zM21 11h1v1h-1zM3 12h1v1h-1zM9 12h1v1h-1zM15 12h1v1h-1zM21 12h1v1h-1zM3 13h1v1h-1zM9 13h1v1h-1zM15 13h1v1h-1zM21 13h1v1h-1zM3 14h19v1h-19zM3 15h1v1h-1zM9 15h1v1h-1zM15 15h1v1h-1zM21 15h1v1h-1zM3 16h1v1h-1zM9 16h1v1h-1zM15 16h1v1h-1zM21 16h1v1h-1zM3 17h1v1h-1zM9 17h1v1h-1zM15 17h1v1h-1zM21 17h1v1h-1zM4 19h17v1h-17z",
  books: "M2 5h8v1H4v11h6v1H2zM14 5h8v13h-8v-1h6V6h-6zM10 6h4v1h-1v12h-2V7h-1zM6 9h3v1H6zM15 9h3v1h-3z",
};

export const APP_ORDER: AppId[] = ["notes", "journal", "tasks", "drive", "docs", "sheets", "books"];

export function clampTween(frame: number, input: [number, number], output: [number, number], easing = ease) {
  return interpolate(frame, input, output, {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing,
  });
}

/** Authentic Prefill [P.] pixel logo + wordmark matching prefill-16x9.mp4. */
export function PrefillBrand({ size = 44, showWord = true }: { size?: number; showWord?: boolean }) {
  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: Math.round(size * 0.32) }}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 8 8"
        shapeRendering="crispEdges"
        style={{ display: "block", flexShrink: 0 }}
      >
        <rect width="8" height="8" fill={C.ink} />
        <path fill={C.paper} d="M1 1h4v1H1zM1 2h1v5H1zM5 2h1v2H5zM2 4h3v1H2zM6 6h1v1H6z" />
      </svg>
      {showWord && (
        <span
          style={{
            fontFamily: SANS,
            fontSize: Math.round(size * 0.92),
            fontWeight: 800,
            letterSpacing: "-0.04em",
            color: C.ink,
            lineHeight: 1,
          }}
        >
          prefill
        </span>
      )}
    </div>
  );
}

/** Authentic square pixel app icon tile from prefill-16x9.mp4. */
export function AppIconTile({ id, size = 76, flat = false }: { id: AppId; size?: number; flat?: boolean }) {
  const meta = APP_META[id];
  const glyphSize = Math.round(size * 0.58);
  return (
    <div
      style={{
        width: size,
        height: size,
        backgroundColor: meta.color,
        border: `3px solid ${C.ink}`,
        boxShadow: flat ? "none" : `4px 4px 0 ${C.ink}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <svg width={glyphSize} height={glyphSize} viewBox="0 0 24 24" shapeRendering="crispEdges">
        <path d={APP_ICONS[id]} fill={C.ink} />
      </svg>
    </div>
  );
}

/** Authentic halftone dot-pattern backdrop from prefill-16x9.mp4. */
export function HalftoneBackdrop({ color = C.paper, dotColor = "rgba(11,11,11,0.13)" }: { color?: string; dotColor?: string }) {
  return (
    <AbsoluteFill
      style={{
        backgroundColor: color,
        backgroundImage: `radial-gradient(${dotColor} 1.6px, transparent 1.6px)`,
        backgroundSize: "14px 14px",
      }}
    />
  );
}

/** Exact header + bordered stage frame matching prefill-16x9.mp4. */
export function OriginalFrame({
  app,
  headline,
  badge,
  children,
  stageStyle,
}: {
  app: AppId;
  headline: string;
  badge?: string;
  children: ReactNode;
  stageStyle?: CSSProperties;
}) {
  const meta = APP_META[app];
  return (
    <AbsoluteFill>
      <HalftoneBackdrop color={meta.bg} />
      <AbsoluteFill
        style={{
          padding: "56px 138px 86px",
          display: "flex",
          flexDirection: "column",
          gap: 44,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
            <AppIconTile id={app} size={78} />
            <div style={{ display: "flex", alignItems: "baseline", gap: 26 }}>
              <span
                style={{
                  fontFamily: SANS,
                  fontSize: 54,
                  fontWeight: 800,
                  letterSpacing: "-0.035em",
                  color: C.ink,
                }}
              >
                {meta.name}
              </span>
              <span
                style={{
                  fontFamily: SANS,
                  fontSize: 50,
                  fontWeight: 400,
                  letterSpacing: "-0.025em",
                  color: C.ink,
                }}
              >
                {headline}
              </span>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            {badge && (
              <span
                style={{
                  fontFamily: MONO,
                  fontSize: 22,
                  fontWeight: 700,
                  padding: "8px 16px",
                  backgroundColor: C.ink,
                  color: C.paper,
                }}
              >
                {badge}
              </span>
            )}
            <PrefillBrand size={48} />
          </div>
        </div>

        <div
          style={{
            flex: 1,
            backgroundColor: C.paper,
            border: `3.5px solid ${C.ink}`,
            boxShadow: `16px 16px 0 ${C.ink}`,
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            ...stageStyle,
          }}
        >
          {children}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/** Terminal window styled to sit inside OriginalFrame with the exact same brutalist/monochrome DNA. */
export function OriginalCliStage({
  frame,
  command,
  jsonLines,
  caption,
}: {
  frame: number;
  command: string;
  jsonLines: string[];
  caption: string;
}) {
  const cmdStart = 10;
  const shownCmd = typed(command, frame, cmdStart, 48);
  const doneTypingFrame = cmdStart + Math.ceil((command.length / 48) * SUITE_FPS);
  const showCursor = frame < doneTypingFrame + 10 && Math.floor(frame / 9) % 2 === 0;
  const outputStart = doneTypingFrame + 8;

  return (
    <div
      style={{
        flex: 1,
        backgroundColor: "#141413",
        color: C.paper,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        style={{
          height: 54,
          backgroundColor: "#1E1D1B",
          borderBottom: "2px solid #2D2B27",
          padding: "0 28px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontFamily: MONO,
          fontSize: 21,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14, color: "#A9A59C" }}>
          <span style={{ color: C.paper, fontWeight: 700 }}>prefill-cli</span>
          <span>·</span>
          <span>headless agent session</span>
        </div>
        <span style={{ color: "#86EFAC" }}>{caption}</span>
      </div>

      <div
        style={{
          flex: 1,
          padding: "40px 48px",
          fontFamily: MONO,
          display: "flex",
          flexDirection: "column",
          gap: 28,
        }}
      >
        <div style={{ fontSize: 31, lineHeight: 1.45, color: "#FFFFFF", wordBreak: "break-word" }}>
          <span style={{ color: "#86EFAC", marginRight: 16, fontWeight: 700 }}>$</span>
          <span>{shownCmd}</span>
          {showCursor && (
            <span
              style={{
                display: "inline-block",
                width: 16,
                height: 33,
                backgroundColor: "#86EFAC",
                verticalAlign: "text-bottom",
                marginLeft: 4,
              }}
            />
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {jsonLines.map((line, i) => {
            const start = outputStart + i * 3;
            const op = clampTween(frame, [start, start + 8], [0, 1]);
            const y = interpolate(op, [0, 1], [10, 0]);
            const isOk = line.includes('"ok": true');
            const isKey = /^\s*"[^"]+":/.test(line);
            return (
              <div
                key={i}
                style={{
                  fontSize: 27,
                  lineHeight: 1.42,
                  whiteSpace: "pre",
                  opacity: op,
                  translate: `0px ${y}px`,
                  color: isOk ? "#86EFAC" : isKey ? "#F3F1EB" : "#A9A59C",
                }}
              >
                {line}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
