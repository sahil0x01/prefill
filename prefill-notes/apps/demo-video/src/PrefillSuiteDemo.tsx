import { useEffect, useState } from "react";
import { AbsoluteFill, Sequence, continueRender, delayRender, useCurrentFrame } from "remotion";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import {
  BooksUiBeat,
  OriginalStyleIntro,
  OriginalStyleOutro,
  OriginalUiClip,
  ProductCliBeat,
} from "./suite-scenes";
import { SUITE_DURATION, SUITE_FPS, SUITE_H, SUITE_W, type AppId } from "./suite-ui";
import { C, SANS } from "./ui";

export { SUITE_DURATION, SUITE_FPS, SUITE_H, SUITE_W };

/**
 * Exact 2-minute (3600 frames @ 30fps) timeline:
 * Uses the untouched real product screen recordings from `prefill-original.mp4`
 * paired with a matching headless CLI beat for every single one of the 7 products.
 */
type Segment =
  | { kind: "intro"; duration: number }
  | { kind: "ui-clip"; app: AppId; startFrom: number; endAt: number }
  | { kind: "books-ui"; duration: number }
  | { kind: "cli"; app: AppId; duration: number }
  | { kind: "outro"; duration: number };

const SEGMENTS: Segment[] = [
  { kind: "intro", duration: 120 }, // 0:00–0:04 (4s)
  { kind: "ui-clip", app: "notes", startFrom: 90, endAt: 360 }, // 0:04–0:13 (9s real Notes footage)
  { kind: "cli", app: "notes", duration: 210 }, // 0:13–0:20 (7s Notes CLI)
  { kind: "ui-clip", app: "journal", startFrom: 360, endAt: 720 }, // 0:20–0:32 (12s real Journal footage)
  { kind: "cli", app: "journal", duration: 210 }, // 0:32–0:39 (7s Journal CLI)
  { kind: "ui-clip", app: "tasks", startFrom: 720, endAt: 1080 }, // 0:39–0:51 (12s real Tasks footage)
  { kind: "cli", app: "tasks", duration: 210 }, // 0:51–0:58 (7s Tasks CLI)
  { kind: "ui-clip", app: "drive", startFrom: 1080, endAt: 1260 }, // 0:58–1:04 (6s real Drive footage)
  { kind: "cli", app: "drive", duration: 210 }, // 1:04–1:11 (7s Drive CLI)
  { kind: "ui-clip", app: "docs", startFrom: 1260, endAt: 1440 }, // 1:11–1:17 (6s real Docs footage)
  { kind: "cli", app: "docs", duration: 210 }, // 1:17–1:24 (7s Docs CLI)
  { kind: "ui-clip", app: "sheets", startFrom: 1440, endAt: 1710 }, // 1:24–1:33 (9s real Sheets footage)
  { kind: "cli", app: "sheets", duration: 210 }, // 1:33–1:40 (7s Sheets CLI)
  { kind: "books-ui", duration: 240 }, // 1:40–1:48 (8s Books UI)
  { kind: "cli", app: "books", duration: 210 }, // 1:48–1:55 (7s Books CLI)
  { kind: "outro", duration: 150 }, // 1:55–2:00 (5s Outro)
];
// Total = 120+270+210+360+210+360+210+180+210+180+210+270+210+240+210+150 = 3600 frames (exact 2:00)

function Local({ from, duration, children }: { from: number; duration: number; children: (f: number) => React.ReactNode }) {
  const frame = useCurrentFrame();
  return (
    <Sequence from={from} durationInFrames={duration}>
      {children(frame - from)}
    </Sequence>
  );
}

export function PrefillSuiteDemo() {
  const [handle] = useState(() => delayRender("suite-fonts"));
  useEffect(() => {
    document.fonts.ready.then(() => continueRender(handle));
  }, [handle]);

  let cursor = 0;
  const placed = SEGMENTS.map((seg, i) => {
    const duration = seg.kind === "ui-clip" ? seg.endAt - seg.startFrom : seg.duration;
    const from = cursor;
    cursor += duration;
    return { key: `${i}-${seg.kind}`, seg, from, duration };
  });

  return (
    <AbsoluteFill style={{ backgroundColor: C.paper, color: C.ink, fontFamily: SANS, overflow: "hidden" }}>
      {placed.map(({ key, seg, from, duration }) => {
        if (seg.kind === "intro") {
          return (
            <Local key={key} from={from} duration={duration}>
              {(f) => <OriginalStyleIntro f={f} />}
            </Local>
          );
        }
        if (seg.kind === "ui-clip") {
          return (
            <Sequence key={key} from={from} durationInFrames={duration}>
              <OriginalUiClip startFrom={seg.startFrom} endAt={seg.endAt} />
            </Sequence>
          );
        }
        if (seg.kind === "books-ui") {
          return (
            <Local key={key} from={from} duration={duration}>
              {(f) => <BooksUiBeat f={f} />}
            </Local>
          );
        }
        if (seg.kind === "cli") {
          return (
            <Local key={key} from={from} duration={duration}>
              {(f) => <ProductCliBeat app={seg.app} f={f} />}
            </Local>
          );
        }
        return (
          <Local key={key} from={from} duration={duration}>
            {(f) => <OriginalStyleOutro f={f} />}
          </Local>
        );
      })}
    </AbsoluteFill>
  );
}
