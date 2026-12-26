import { Composition, Still } from "remotion";
import { DURATION, FPS, NotesDemo } from "./NotesDemo";
import { OgCard } from "./OgCard";
import { PrefillSuiteDemo, SUITE_DURATION, SUITE_FPS, SUITE_H, SUITE_W } from "./PrefillSuiteDemo";
import { H, W } from "./scenes";

export function RemotionRoot() {
  return (
    <>
      <Composition
        id="PrefillSuiteDemo"
        component={PrefillSuiteDemo}
        durationInFrames={SUITE_DURATION}
        fps={SUITE_FPS}
        width={SUITE_W}
        height={SUITE_H}
      />
      <Still id="OgCard" component={OgCard} width={1200} height={630} />
      <Composition id="NotesDemo" component={NotesDemo} durationInFrames={DURATION} fps={FPS} width={W} height={H} />
    </>
  );
}
