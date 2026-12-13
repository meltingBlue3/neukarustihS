import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Download, Pencil, RefreshCw } from "lucide-react";
import { editedLyricRows } from "../../music/lyricEdits";
import { playLyricAt } from "../../music/playback";
import { useMusic } from "../../music/store";
import type { Track } from "../../music/types";
import { IconButton, Modal } from "../common";
import { lyricTime } from "../format";
import { openLyricDialog, startLyricSync } from "../lyricActions";
import { closeDialog } from "../state";
import { LyricText } from "./LyricText";

export function LyricOverviewActions({ trackId }: { trackId: string }) {
  const importing = useMusic((s) => !!s.importing);
  return <div className="lyric-overview-actions">
    <IconButton label="导出歌词" onClick={() => openLyricDialog({ kind: "lyricExport", trackId })}><Download size={17} /></IconButton>
    <IconButton label="同步歌词" disabled={importing} onClick={() => void startLyricSync(trackId)}><RefreshCw size={16} /></IconButton>
  </div>;
}

function lineNearPlayback(rows: ReturnType<typeof editedLyricRows>, positionMs: number | null) {
  if (positionMs === null) return;
  const active = rows.findLast(({ line }) => line.timeMs <= positionMs);
  if (active?.line.text) return active.key;

  // An interlude can span several empty cues. Anchor to an editable line nearby.
  const previous = rows.findLast(({ line }) => line.text && line.timeMs <= positionMs);
  const next = rows.find(({ line }) => line.text && line.timeMs > positionMs);
  if (!next || (previous && positionMs - previous.line.timeMs <= next.line.timeMs - positionMs))
    return previous?.key;
  return next.key;
}

export function LyricOverview({ track }: { track: Track }) {
  const rows = useMemo(() => editedLyricRows(track), [track]);
  const [openedAtMs] = useState(() => {
    const { current, position } = useMusic.getState();
    return current === track.id ? position * 1000 : null;
  });
  const listRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const anchorKey = lineNearPlayback(rows, openedAtMs);
  useLayoutEffect(() => {
    const list = listRef.current;
    const row = anchorRef.current;
    if (!list || !row) return;
    const center = () => {
      const bounds = row.getBoundingClientRect();
      list.scrollTop += bounds.top + bounds.height / 2 -
        (list.getBoundingClientRect().top + list.clientHeight / 2);
    };
    if (list.clientHeight) {
      center();
      return;
    }
    // The library's overview opens inside a native dialog, which is still
    // hidden while its children first lay out.
    const frame = requestAnimationFrame(center);
    return () => cancelAnimationFrame(frame);
  }, [anchorKey]);
  const totals = new Map<string, number>();
  const seen = new Map<string, number>();
  for (const { line, original } of rows) {
    const text = (original ?? line).text;
    totals.set(text, (totals.get(text) ?? 0) + 1);
  }
  return <div className="lyric-overview" ref={listRef}>
    {rows.map(({ key, line, original }) => {
      const sourceText = (original ?? line).text;
      const occurrence = (seen.get(sourceText) ?? 0) + 1;
      seen.set(sourceText, occurrence);
      const total = totals.get(sourceText) ?? 0;
      if (!line.text) return <div className="lyric-overview-row interlude" key={key}>
        <time>{lyricTime(line.timeMs)}</time><span>♪ 间奏</span>
      </div>;
      const revised = !!track.lyricRevision?.edits[key];
      const anchored = key === anchorKey;
      return <div className={`lyric-overview-row${revised ? " revised" : ""}${anchored ? " anchored" : ""}`}
        ref={anchored ? anchorRef : undefined} key={key}>
        <button className="lyric-row-time" aria-label={`试听 ${lyricTime(line.timeMs, true)}`} onClick={() => void playLyricAt(track.id, line.timeMs / 1000)}>
          <time title={lyricTime(line.timeMs, true)}>{lyricTime(line.timeMs)}</time>
          {total > 1 && <small>{occurrence}/{total}</small>}
        </button>
        <button className="lyric-row-edit" aria-label={`修订 ${lyricTime(line.timeMs, true)} ${line.text}`}
          aria-current={anchored ? "location" : undefined}
          onClick={() => openLyricDialog({ kind: "lyricEditor", trackId: track.id, lineKey: key })}>
          <span><span className="lyric-row-original"><LyricText text={line.text} segments={line.segments} /></span>
            {line.translation && <small>{line.translation}</small>}</span>
          <Pencil size={15} />
        </button>
      </div>;
    })}
  </div>;
}

export function LyricOverviewDialog({ track }: { track: Track }) {
  const count = Object.keys(track.lyricRevision?.edits ?? {}).length;
  return <Modal title="逐句修订" onClose={closeDialog} className="lyric-overview-dialog">
    <div className="lyric-overview-heading"><div><strong>{track.title}</strong>{count > 0 && <small>已改 {count} 句</small>}</div>
      <LyricOverviewActions trackId={track.id} />
    </div>
    <LyricOverview track={track} />
  </Modal>;
}
