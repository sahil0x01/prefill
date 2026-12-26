import { useEffect, useState } from "react";
import { AbsoluteFill, continueRender, delayRender } from "remotion";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import { APP_ICONS, APP_META, APP_ORDER, HalftoneBackdrop, PrefillBrand } from "./suite-ui";
import { C, MONO, SANS } from "./ui";

const HOME_ICON =
  "M11 3h2v1h-2zM10 4h1v1h-1zM13 4h1v1h-1zM9 5h1v1h-1zM14 5h1v1h-1zM8 6h1v1h-1zM15 6h1v1h-1zM7 7h1v1h-1zM16 7h1v1h-1zM6 8h1v1h-1zM17 8h1v1h-1zM5 9h1v1h-1zM18 9h1v1h-1zM4 10h1v1h-1zM19 10h1v1h-1zM3 11h18v1h-18zM5 12h1v1h-1zM18 12h1v1h-1zM5 13h1v1h-1zM18 13h1v1h-1zM5 14h1v1h-1zM7 14h2v1h-2zM15 14h2v1h-2zM18 14h1v1h-1zM5 15h1v1h-1zM7 15h2v1h-2zM10 15h4v1h-4zM15 15h2v1h-2zM18 15h1v1h-1zM5 16h1v1h-1zM10 16h1v1h-1zM13 16h1v1h-1zM18 16h1v1h-1zM5 17h1v1h-1zM10 17h1v1h-1zM13 17h1v1h-1zM18 17h1v1h-1zM5 18h1v1h-1zM10 18h1v1h-1zM13 18h1v1h-1zM18 18h1v1h-1zM5 19h1v1h-1zM10 19h1v1h-1zM13 19h1v1h-1zM18 19h1v1h-1zM5 20h14v1h-14z";

/** 1200x630 Open Graph preview card matching the exact original og.png design, updated for all 7 apps. */
export function OgCard() {
  const [handle] = useState(() => delayRender("og-fonts"));
  useEffect(() => {
    document.fonts.ready.then(() => continueRender(handle));
  }, [handle]);

  return (
    <AbsoluteFill style={{ backgroundColor: C.paper, color: C.ink, fontFamily: SANS }}>
      <HalftoneBackdrop color={C.paper} dotColor="rgba(11,11,11,0.12)" />

      {/* Left AppRail matching original og.png with all 7 app icons */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          bottom: 0,
          width: 68,
          backgroundColor: C.side,
          borderRight: `1px solid ${C.hair}`,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          paddingTop: 12,
          gap: 18,
        }}
      >
        <div
          style={{
            width: 44,
            height: 44,
            backgroundColor: C.ink,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: `2px 2px 0 rgba(11,11,11,0.25)`,
          }}
        >
          <svg width={24} height={24} viewBox="0 0 24 24" shapeRendering="crispEdges">
            <path d={HOME_ICON} fill={C.paper} />
          </svg>
        </div>

        <div style={{ width: 28, height: 1, backgroundColor: C.hair }} />

        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 22 }}>
          {APP_ORDER.map((id) => (
            <svg key={id} width={26} height={26} viewBox="0 0 24 24" shapeRendering="crispEdges">
              <path d={APP_ICONS[id]} fill={APP_META[id].color} />
            </svg>
          ))}
        </div>
      </div>

      {/* Main content area */}
      <div
        style={{
          position: "absolute",
          left: 68,
          right: 0,
          top: 0,
          bottom: 0,
          padding: "56px 52px 44px 52px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <PrefillBrand size={32} />
          <span style={{ fontFamily: MONO, fontSize: 22, color: C.muted }}>prefill.here</span>
        </div>

        <div
          style={{
            fontFamily: SANS,
            fontSize: 94,
            fontWeight: 700,
            letterSpacing: "-0.045em",
            lineHeight: 1.04,
            color: C.ink,
            marginTop: -12,
          }}
        >
          Seven everyday apps.
          <br />
          One{" "}
          <span
            style={{
              backgroundColor: "rgba(105, 190, 137, 0.34)",
              padding: "0 12px",
              display: "inline-block",
            }}
          >
            private
          </span>{" "}
          desk.
        </div>

        <div
          style={{
            borderTop: `1px solid ${C.hair}`,
            paddingTop: 22,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontFamily: MONO,
            fontSize: 21,
          }}
        >
          <span style={{ color: C.ink }}>One account · One key · Seven encrypted apps</span>
          <span style={{ color: C.muted }}>Open source · Free to start</span>
        </div>
      </div>
    </AbsoluteFill>
  );
}
