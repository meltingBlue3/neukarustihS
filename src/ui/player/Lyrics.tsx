import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Music2, Pencil, Plus, RefreshCw } from "lucide-react";
import { editedLyricRows } from "../../music/lyricEdits";
import { seek } from "../../music/playback";
import { useMusic } from "../../music/store";
import type { Track } from "../../music/types";
import { openLyricDialog, startLyricSync } from "../lyricActions";
import { LyricOverview } from "./LyricOverview";
import { LyricText } from "./LyricText";

const pressHintKey = "neukarustihs:lyric-press-used";

// Lyrics that follow playback; tapping a line seeks to it.
export function Lyrics({
  track,
  onImport,
  editing = false,
}: {
  track?: Track;
  onImport: () => void;
  editing?: boolean;
}) {
  const showTranslation = useMusic((s) => s.showTranslation);
  const showFurigana = useMusic((s) => s.showFurigana);
  const importing = useMusic((s) => !!s.importing);
  const rows = useMemo(() => track ? editedLyricRows(track) : [], [track]);
  const active = useMusic((s) =>
    editing ? -1 : rows.findLastIndex(({ line }) => line.timeMs / 1000 <= s.position),
  );
  const activeRef = useRef<HTMLButtonElement>(null);
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const suppressClick = useRef(0);
  const [showPressHint, setShowPressHint] = useState(() => {
    try { return !localStorage.getItem(pressHintKey); }
    catch { return true; }
  });
  const cancelPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => cancelPress, [track?.id, editing]);
  useEffect(() => {
    if (editing) return;
    activeRef.current?.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "center",
    });
  }, [active, track?.id, rows, showTranslation, showFurigana, editing]);
  if (track && editing) return <LyricOverview key={track.id} track={track} />;
  if (!track || (!track.lyrics && !rows.length))
    return (
      <div className="lyrics-empty">
        <Music2 size={36} />
        <h3>让文字也跟着播放</h3>
        <p>
          导入 LRC 或歌词增强文件，
          <br />
          跟随每一句，留在这一刻。
        </p>
        <button className="secondary" disabled={!track || importing} onClick={onImport}>
          <Plus size={16} />
          导入歌词
        </button>
      </div>
    );
  return (
    <div className="lyrics-view">
      <div className="lyrics-scroll">
        {rows.length ? (
          rows.map(({ key, line }, i) => {
            const openEditor = () => openLyricDialog({ kind: "lyricEditor", trackId: track.id, lineKey: key });
            return <div className={`lyric-entry${track.lyricRevision?.edits[key] ? " revised" : ""}`} key={key}>
            <button
              ref={i === active ? activeRef : undefined}
              className={i === active ? "lyric active" : "lyric"}
              onClick={() => { if (performance.now() >= suppressClick.current) seek(line.timeMs / 1000); }}
              onPointerDown={(event) => {
                if (!line.text || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
                cancelPress();
                press.current = { x: event.clientX, y: event.clientY, timer: setTimeout(() => {
                  suppressClick.current = performance.now() + 700;
                  cancelPress();
                  setShowPressHint(false);
                  try { localStorage.setItem(pressHintKey, "1"); } catch { /* Storage can be disabled. */ }
                  openEditor();
                }, 420) };
              }}
              onPointerMove={(event) => {
                if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 9) cancelPress();
              }}
              onPointerUp={cancelPress}
              onPointerCancel={cancelPress}
              onContextMenu={(event) => { if (line.text) event.preventDefault(); }}
            >
              <span
                className={`lyric-original${showFurigana && line.segments?.some((s) => s.reading) ? " with-ruby" : ""}`}
              >
                <LyricText text={line.text} segments={line.segments} showFurigana={showFurigana} />
              </span>
              {showTranslation && line.translation && (
                <span className="lyric-translation">{line.translation}</span>
              )}
            </button>
            {line.text && <button type="button" className="lyric-quick-edit" aria-label={`修订 ${line.text}`} onClick={openEditor}><Pencil size={15} /></button>}
            </div>;
          })
        ) : (
          // Untimed text, e.g. a TXT file or embedded unsynced lyrics.
          <p className="plain-lyrics">{track.lyrics}</p>
        )}
        <div className="lyric-actions">
          <button className="text-button" disabled={importing} onClick={onImport}>更换歌词</button>
          {rows.length > 0 && <button className="text-button" onClick={() => openLyricDialog({ kind: "lyricExport", trackId: track.id })}><Download size={14} /> 导出</button>}
          <button className="text-button" disabled={importing} onClick={() => void startLyricSync(track.id)}><RefreshCw size={14} /> 同步</button>
        </div>
        {showPressHint && rows.some(({line}) => !!line.text) && <p className="lyric-press-hint">长按任意句可直接修订</p>}
      </div>
    </div>
  );
}

// Furigana and translation toggles, shown only when the lyrics have them.
export function LyricsOptions({ track }: { track?: Track }) {
  const showTranslation = useMusic((s) => s.showTranslation);
  const showFurigana = useMusic((s) => s.showFurigana);
  const rows = useMemo(() => track?.enhancedLyrics || track?.lyricRevision ? editedLyricRows(track) : [], [track]);
  const hasTranslation = rows.some(({line}) => !!line.translation);
  const hasFurigana = rows.some(({line}) =>
    line.segments.some((segment) => !!segment.reading),
  );
  if (!hasTranslation && !hasFurigana) return null;
  return (
    <div className="lyrics-options" aria-label="歌词显示">
      {hasFurigana && (
        <button
          type="button"
          aria-label="振り仮名"
          title="振り仮名"
          aria-pressed={showFurigana}
          onClick={() => useMusic.setState({ showFurigana: !showFurigana })}
        >
          注音
        </button>
      )}
      {hasTranslation && (
        <button
          type="button"
          aria-label="中文翻译"
          title="中文翻译"
          aria-pressed={showTranslation}
          onClick={() =>
            useMusic.setState({ showTranslation: !showTranslation })
          }
        >
          译文
        </button>
      )}
    </div>
  );
}
