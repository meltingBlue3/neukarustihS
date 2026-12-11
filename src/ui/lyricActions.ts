import { syncTrackLyrics } from "../music/library";
import { notify } from "../notice";
import { openDialog } from "./state";
import type { Dialog } from "./state";

type LyricDialog = Extract<Dialog, { kind: "lyricOverview" | "lyricEditor" | "lyricExport" }>;

export function openLyricDialog(dialog: LyricDialog) {
  notify("");
  openDialog(dialog);
}

export async function startLyricSync(trackId: string) {
  notify("");
  if ((await syncTrackLyrics(trackId)) === "needs-folder") openDialog({ kind: "syncLyrics", trackId });
}
