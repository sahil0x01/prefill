import { AbsoluteFill, Easing, OffthreadVideo, interpolate, staticFile } from "remotion";
import { typed } from "./fx";
import {
  APP_META,
  APP_ORDER,
  AppIconTile,
  HalftoneBackdrop,
  OriginalCliStage,
  OriginalFrame,
  PrefillBrand,
  clampTween,
  type AppId,
} from "./suite-ui";
import { C, MONO, SANS } from "./ui";

export type CliBeatSpec = {
  app: AppId;
  headline: string;
  command: string;
  caption: string;
  json: string[];
};

export const CLI_BEATS: Record<AppId, CliBeatSpec> = {
  notes: {
    app: "notes",
    headline: "Or run headlessly from the CLI.",
    command: 'prefill notes create "Launch checklist" --notebook Work --body - --json',
    caption: "XChaCha20-Poly1305 · local Vault",
    json: [
      "{",
      '  "ok": true,',
      '  "action": "create",',
      '  "page": {',
      '    "title": "Launch checklist",',
      '    "notebookPath": "Work",',
      '    "words": 38, "version": 1',
      "  }",
      "}",
    ],
  },
  journal: {
    app: "journal",
    headline: "Write today's page from an agent.",
    command: 'prefill journal write today --mood calm --body "Walked home through the park." --json',
    caption: "daily entry · encrypted on device",
    json: [
      "{",
      '  "ok": true,',
      '  "action": "write",',
      '  "entry": {',
      '    "day": "2026-12-27",',
      '    "mood": "calm",',
      '    "body": "Walked home through the park."',
      "  }",
      "}",
    ],
  },
  tasks: {
    app: "tasks",
    headline: "Schedule in one CLI command.",
    command: 'prefill tasks create "Draft launch tweet today 4pm 30m /work" --quick --json',
    caption: "natural-language parser · E2EE",
    json: [
      "{",
      '  "ok": true,',
      '  "action": "create",',
      '  "task": {',
      '    "title": "Draft launch tweet",',
      '    "due": "2026-12-27", "time": "16:00",',
      '    "estimate": 30, "listName": "Work"',
      "  }",
      "}",
    ],
  },
  drive: {
    app: "drive",
    headline: "Upload & share encrypted files.",
    command: "prefill drive upload ./Budget.csv --parent Work --json",
    caption: "4 MiB sealed chunks · zero-knowledge",
    json: [
      "{",
      '  "ok": true,',
      '  "action": "upload",',
      '  "item": {',
      '    "name": "Budget.csv",',
      '    "mime": "text/csv",',
      '    "size": 1024, "ext": true',
      "  }",
      "}",
    ],
  },
  docs: {
    app: "docs",
    headline: "Edit Markdown & export DOCX.",
    command: "prefill docs export 9f4c... ./launch-plan.docx --format docx --json",
    caption: "TipTap JSON ↔ Markdown → .docx",
    json: [
      "{",
      '  "ok": true,',
      '  "action": "export",',
      '  "format": "docx",',
      '  "outPath": "./launch-plan.docx",',
      '  "bytes": 18432',
      "}",
    ],
  },
  sheets: {
    app: "sheets",
    headline: "Evaluate live IronCalc formulas.",
    command: 'prefill sheets set 4b2a... F2 "=SUM(B2:E2)" --json',
    caption: "IronCalc WASM · live evaluation",
    json: [
      "{",
      '  "ok": true,',
      '  "action": "set",',
      '  "sheet": "Sheet1",',
      '  "cell": "F2",',
      '  "input": "=SUM(B2:E2)",',
      '  "value": "$7,500.00"',
      "}",
    ],
  },
  books: {
    app: "books",
    headline: "Read EPUBs & save highlights.",
    command: 'prefill books marks add 7a1e... --page 0 --kind Highlight --quote "Private by default." --json',
    caption: "EPUB/PDF parser · encrypted marks",
    json: [
      "{",
      '  "ok": true,',
      '  "action": "marks:add",',
      '  "mark": {',
      '    "page": 0, "kind": "Highlight",',
      '    "quote": "Private by default."',
      "  }",
      "}",
    ],
  },
};

/** Exact original intro styling: paper dot grid, [P.] prefill, bold left headline, 7 pixel tiles, tilted real app footage on right. */
export function OriginalStyleIntro({ f }: { f: number }) {
  const enter = clampTween(f, [0, 20], [0, 1]);
  const iconsIn = clampTween(f, [18, 42], [0, 1]);
  const out = clampTween(f, [106, 120], [1, 0], Easing.in(Easing.cubic));

  return (
    <AbsoluteFill style={{ opacity: out }}>
      <HalftoneBackdrop color={C.paper} dotColor="rgba(11,11,11,0.08)" />

      {/* Left column matching original prefill-16x9.mp4 intro */}
      <div
        style={{
          position: "absolute",
          left: 112,
          top: 196,
          width: 720,
          display: "flex",
          flexDirection: "column",
          gap: 44,
          opacity: enter,
          translate: `0px ${interpolate(enter, [0, 1], [18, 0])}px`,
        }}
      >
        <PrefillBrand size={66} />
        <div
          style={{
            fontFamily: SANS,
            fontSize: 94,
            fontWeight: 800,
            letterSpacing: "-0.045em",
            lineHeight: 1.03,
            color: C.ink,
          }}
        >
          Seven apps.
          <br />
          One private
          <br />
          desk.
        </div>
        <div
          style={{
            fontFamily: MONO,
            fontSize: 26,
            fontWeight: 600,
            color: C.muted,
          }}
        >
          Browser + headless CLI for AI agents.
        </div>
        <div style={{ display: "flex", gap: 16, opacity: iconsIn, marginTop: 8 }}>
          {APP_ORDER.map((id) => (
            <AppIconTile key={id} id={id} size={74} />
          ))}
        </div>
      </div>

      {/* Right half of original prefill-16x9.mp4 intro (already has its own tilted frame & shadow) */}
      <div
        style={{
          position: "absolute",
          left: 830,
          top: 0,
          right: 0,
          bottom: 0,
          overflow: "hidden",
          opacity: enter,
        }}
      >
        <OffthreadVideo
          src={staticFile("prefill-original.mp4")}
          startFrom={0}
          endAt={89}
          style={{
            width: 1920,
            height: 1080,
            position: "absolute",
            left: -830,
            top: 0,
            objectFit: "cover",
          }}
        />
      </div>
    </AbsoluteFill>
  );
}

/** Plays the exact untouched original screen recording clip for one product. */
export function OriginalUiClip({ startFrom, endAt }: { startFrom: number; endAt: number }) {
  return (
    <AbsoluteFill style={{ backgroundColor: C.paper }}>
      <OffthreadVideo
        src={staticFile("prefill-original.mp4")}
        startFrom={startFrom}
        endAt={endAt}
        style={{ width: "100%", height: "100%", objectFit: "cover" }}
      />
    </AbsoluteFill>
  );
}

/** Matching CLI beat styled identically to the original video's colored halftone frame. */
export function ProductCliBeat({ app, f }: { app: AppId; f: number }) {
  const spec = CLI_BEATS[app];
  const enter = clampTween(f, [0, 12], [0, 1]);
  return (
    <AbsoluteFill style={{ opacity: enter }}>
      <OriginalFrame app={app} headline={spec.headline} badge="HEADLESS CLI">
        <OriginalCliStage frame={f} command={spec.command} jsonLines={spec.json} caption={spec.caption} />
      </OriginalFrame>
    </AbsoluteFill>
  );
}

/** Books Web UI beat (Books wasn't in the original 6-app video) styled identically to the original Prefill Books reader. */
export function BooksUiBeat({ f }: { f: number }) {
  const hl = clampTween(f, [44, 104], [0, 1]);
  const noteText = typed("Key idea: keep encryption on the device for both browser and CLI.", f, 118, 36);
  const noteOp = clampTween(f, [108, 128], [0, 1]);
  const accent = APP_META.books.color;

  return (
    <OriginalFrame app="books" headline="Read EPUBs & highlight privately.">
      <div style={{ display: "flex", flex: 1, backgroundColor: C.paper, color: C.ink }}>
        {/* Left reader page */}
        <div
          style={{
            flex: 1.5,
            padding: "48px 64px",
            borderRight: `2px solid ${C.hair}`,
            display: "flex",
            flexDirection: "column",
            gap: 28,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: 20, color: C.muted }}>
            <span>Agent Handbook · Ch. 1</span>
            <span>Page 1 of 12 · EPUB</span>
          </div>
          <div style={{ fontFamily: SANS, fontSize: 44, fontWeight: 700, letterSpacing: "-0.025em" }}>
            1. Private by default
          </div>
          <div style={{ fontFamily: SANS, fontSize: 30, lineHeight: 1.7, color: C.ink }}>
            Every book lives in your encrypted Drive, while reading progress and margin notes stay in their own encrypted
            records.{" "}
            <span
              style={{
                backgroundImage: "linear-gradient(#FFE066, #FFE066)",
                backgroundRepeat: "no-repeat",
                backgroundSize: `${Math.round(hl * 100)}% 100%`,
                padding: "2px 6px",
              }}
            >
              The server never sees what you read or highlight.
            </span>
          </div>
        </div>

        {/* Right notebook / annotations rail */}
        <div
          style={{
            flex: 1,
            backgroundColor: C.side,
            padding: "40px 36px",
            display: "flex",
            flexDirection: "column",
            gap: 20,
          }}
        >
          <div style={{ fontFamily: MONO, fontSize: 20, fontWeight: 700, color: C.muted }}>NOTEBOOK · 1 MARK</div>
          <div
            style={{
              backgroundColor: C.white,
              border: `2px solid ${C.ink}`,
              boxShadow: `6px 6px 0 ${accent}`,
              padding: "24px 26px",
              display: "flex",
              flexDirection: "column",
              gap: 14,
              opacity: noteOp,
            }}
          >
            <div style={{ fontFamily: MONO, fontSize: 18, fontWeight: 700, color: C.muted }}>HIGHLIGHT · PAGE 1</div>
            <div style={{ fontSize: 24, borderLeft: "4px solid #FFE066", paddingLeft: 14, fontStyle: "italic" }}>
              "The server never sees what you read or highlight."
            </div>
            <div style={{ fontSize: 23, lineHeight: 1.45, color: C.ink }}>{noteText}</div>
          </div>
        </div>
      </div>
    </OriginalFrame>
  );
}

/** Exact original outro styling: paper dot grid, all 7 colored pixel tiles, giant [P.] prefill, End-to-end encrypted, prefill.here button. */
export function OriginalStyleOutro({ f }: { f: number }) {
  const enter = clampTween(f, [0, 22], [0, 1]);
  const cliIn = clampTween(f, [26, 48], [0, 1]);

  return (
    <AbsoluteFill>
      <HalftoneBackdrop color={C.paper} dotColor="rgba(11,11,11,0.08)" />
      <AbsoluteFill
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 38,
          opacity: enter,
          translate: `0px ${interpolate(enter, [0, 1], [16, 0])}px`,
        }}
      >
        <div style={{ display: "flex", gap: 22 }}>
          {APP_ORDER.map((id) => (
            <AppIconTile key={id} id={id} size={92} />
          ))}
        </div>

        <PrefillBrand size={128} />

        <div style={{ fontFamily: SANS, fontSize: 54, fontWeight: 500, letterSpacing: "-0.025em", color: C.ink }}>
          End-to-end encrypted. Browser &amp; CLI.
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 24, marginTop: 6, opacity: cliIn }}>
          <div
            style={{
              fontFamily: MONO,
              fontSize: 36,
              fontWeight: 600,
              backgroundColor: C.ink,
              color: C.paper,
              padding: "18px 42px",
            }}
          >
            prefill.here
          </div>
          <div
            style={{
              fontFamily: MONO,
              fontSize: 28,
              fontWeight: 600,
              backgroundColor: C.white,
              color: C.ink,
              border: `3px solid ${C.ink}`,
              boxShadow: `6px 6px 0 ${C.ink}`,
              padding: "18px 32px",
            }}
          >
            $ npx skills add sahil0x01/prefill
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
