import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { ArrowDown, ArrowUp, Pause, Play, RotateCcw, Scissors } from "lucide-react";
import { editedLyricRows, reconcileLyricSegments, sameLyricLine } from "../../music/lyricEdits";
import type { EnhancedLyricLine, LyricSegment } from "../../music/lyrics";
import { saveLyricLine } from "../../music/library";
import { auditionLyric, stopLyricAudition } from "../../music/playback";
import { useMusic } from "../../music/store";
import type { Track } from "../../music/types";
import { notify } from "../../notice";
import { IconButton, Modal } from "../common";
import { lyricTime } from "../format";
import { LyricText } from "../player/LyricText";
import { closeDialog } from "../state";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function useEditorViewport() {
  const [style, setStyle] = useState<CSSProperties>();
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const resize = () => {
      const bottom = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      setStyle(viewport.scale === 1 && bottom > 0 ? {
        "--lyric-keyboard-inset": `${bottom}px`,
        "--lyric-editor-height": `${viewport.height}px`,
      } as CSSProperties : undefined);
    };
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
    };
  }, []);
  return style;
}

function SegmentBoundaries({ segments, onChange }: { segments: LyricSegment[]; onChange: (segments: LyricSegment[]) => void }) {
  return <div className="lyric-boundaries" aria-label="分词边界">
    {segments.map((part, index) => <span key={index}>
      <span className="lyric-boundary-word">{Array.from(graphemes.segment(part.text)).map(({ segment, index: offset }) => <span key={offset}>
        {offset !== 0 && <button title="在这里拆分" aria-label={`在「${segment}」前拆分`} onClick={() => onChange([
          ...segments.slice(0, index), { text: part.text.slice(0, offset) }, { text: part.text.slice(offset) }, ...segments.slice(index + 1),
        ])}>·</button>}
        {segment}
      </span>)}</span>
      {index < segments.length - 1 && <button className="lyric-merge-boundary" title="合并相邻分词"
        aria-label={`合并「${part.text}」和「${segments[index + 1].text}」`} onClick={() => onChange([
          ...segments.slice(0, index), { text: part.text + segments[index + 1].text }, ...segments.slice(index + 2),
        ])}>|</button>}
    </span>)}
  </div>;
}

function Audition({ track, at, next }: { track: Track; at: number; next?: number }) {
  const [lead, setLead] = useState(2);
  const [starting, setStarting] = useState(false);
  const playing = useMusic((s) => s.current === track.id && s.playing);
  const position = useMusic((s) => s.current === track.id ? s.position : 0);
  const [engaged, setEngaged] = useState(false);
  const attempt = useRef(0);
  const active = engaged && playing;
  const start = Math.max(0, at - lead);
  const end = Math.max(at + 4.5, (next ?? at + 4.5) + 0.5);
  if (!playing && !starting && engaged) setEngaged(false);
  const toggle = async () => {
    if (active || starting) {
      attempt.current++;
      stopLyricAudition();
      setEngaged(false);
      setStarting(false);
      return;
    }
    const currentAttempt = ++attempt.current;
    notify("");
    setEngaged(true);
    setStarting(true);
    await auditionLyric(track.id, start, end);
    if (attempt.current === currentAttempt) {
      setStarting(false);
      if (!useMusic.getState().playing) setEngaged(false);
    }
  };
  return <div className="lyric-audition">
    <div className="lyric-audition-controls">
      <button className={`lyric-audition-play${active ? " playing" : ""}`} onClick={() => void toggle()}>
        {active || starting ? <Pause size={15} /> : <Play size={15} />}
        {starting ? "正在加载音频" : active ? `暂停试听 ${lyricTime(Math.round(position * 1000))}` : lead ? `从前 ${lead} 秒试听` : "从本句试听"}
      </button>
      <div className="lyric-lead" aria-label="试听起点">
        {[2, 4, 0].map((seconds) => <button key={seconds} aria-pressed={lead === seconds} onClick={() => setLead(seconds)}>
          {seconds ? `-${seconds}s` : "本句"}
        </button>)}
      </div>
    </div>
    <div className="lyric-audition-timeline" aria-hidden="true">
      <span style={{ left: `${(at - start) / (end - start) * 100}%` }}>句首</span>
      {active && <i style={{ left: `${Math.max(0, Math.min(1, (position - start) / (end - start))) * 100}%` }} />}
    </div>
  </div>;
}

export function LyricEditor({ track, lineKey }: { track: Track; lineKey: string }) {
  const [key, setKey] = useState(lineKey);
  const rows = useMemo(() => editedLyricRows(track), [track]);
  const index = rows.findIndex((row) => row.key === key);
  const row = rows[index];
  const previous = rows.slice(0, index).findLast((row) => !!row.line.text);
  const next = rows.slice(index + 1).find((row) => !!row.line.text);
  const nextCueTime = rows[index + 1] ? rows[index + 1].line.timeMs / 1000 : undefined;
  useEffect(() => stopLyricAudition, []);
  if (!row) return null;
  return <LineForm key={key} track={track} row={row} rows={rows} previous={previous?.key} next={next?.key} nextCueTime={nextCueTime}
    onMove={(target) => { stopLyricAudition(); setKey(target); }} />;
}

type Row = ReturnType<typeof editedLyricRows>[number];

function LineForm({ track, row, rows, previous, next, nextCueTime, onMove }: {
  track: Track;
  row: Row;
  rows: Row[];
  previous?: string;
  next?: string;
  nextCueTime?: number;
  onMove: (key: string) => void;
}) {
  const [initial] = useState(row.line);
  const [draft, setDraft] = useState(initial);
  const [selected, setSelected] = useState<number | null>(null);
  const [splitting, setSplitting] = useState(false);
  const [reviewReading, setReviewReading] = useState(false);
  const [discard, setDiscard] = useState<(() => void) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const viewport = useEditorViewport();
  const dirty = !sameLyricLine(initial, draft);
  const original = row.original;
  const repeated = rows.filter((entry) => (entry.original ?? entry.line).text === (original ?? initial).text);
  const occurrence = repeated.findIndex((entry) => entry.key === row.key) + 1;
  const part = selected !== null ? draft.segments[selected] : undefined;
  const originalPart = part && selected !== null && original?.segments[selected]?.text === part.text ? original.segments[selected] : undefined;
  const hasOriginalDifference = !!original && !sameLyricLine(original, draft);
  const close = () => {
    if (!busy) tryLeave(closeDialog);
  };
  function tryLeave(action: () => void) {
    if (dirty) setDiscard(() => action);
    else action();
  }
  const changeSegments = (segments: LyricSegment[]) => {
    setDraft((old) => ({ ...old, segments }));
    setSelected(null);
    setReviewReading(true);
  };
  const originalText = (text: string) => {
    setDraft((old) => ({ ...old, text, segments: reconcileLyricSegments(old.segments, text) }));
    setSelected(null);
    setReviewReading(true);
  };
  const reading = (value: string) => {
    if (selected === null) return;
    setDraft((old) => ({ ...old, segments: old.segments.map((item, index) =>
      index === selected ? { text: item.text, ...(value ? { reading: value } : {}) } : item) }));
  };
  async function save(line: EnhancedLyricLine) {
    setBusy(true);
    setError("");
    try {
      await saveLyricLine(track.id, row.key, initial, line);
      notify("本句已保存到本机");
      closeDialog();
    } catch (err) {
      setError(err instanceof Error ? err.message : "歌词保存失败，请重试");
    } finally {
      setBusy(false);
    }
  }
  return <Modal title="逐句修订" onClose={close} className="lyric-editor" style={viewport}>
    <div className="lyric-editor-pinned">
      <div className="lyric-editor-badges">
        <time>{lyricTime(initial.timeMs, true)}</time>
        {repeated.length > 1 && <span>同句第 {occurrence}/{repeated.length} 处 · 独立修订</span>}
      </div>
      <div className="lyric-editor-preview">
        <div className="lyric-preview-original"><LyricText text={draft.text} segments={draft.segments} /></div>
        <Audition track={track} at={initial.timeMs / 1000} next={nextCueTime} />
      </div>
    </div>
    <div className="lyric-editor-fields">
      <div className="lyric-field-heading">
        <strong>日语注音</strong>
        <button className="text-button" onClick={() => setSplitting(!splitting)}><Scissors size={14} />{splitting ? "完成分词" : "调整分词"}</button>
      </div>
      {splitting ? <SegmentBoundaries segments={draft.segments} onChange={changeSegments} /> :
        <div className="lyric-segments">
          {draft.segments.map((item, index) => <button key={index} aria-label={`编辑「${item.text}」注音`}
            className={`lyric-segment${original?.segments[index]?.text === item.text && (original.segments[index].reading ?? "") !== (item.reading ?? "") ? " modified" : ""}`}
            aria-pressed={selected === index} onClick={() => setSelected(selected === index ? null : index)}>
            <small>{item.reading}</small><strong>{item.text}</strong>
          </button>)}
        </div>}
      {part && !splitting && <div className="lyric-reading-field">
        <label className="form-label">「{part.text}」的注音
          <input value={part.reading ?? ""} autoComplete="off" placeholder="输入假名" onChange={(e) => reading(e.target.value)} />
        </label>
        {originalPart && (part.reading ?? "") !== (originalPart.reading ?? "") && <div className="lyric-field-original">
          <small>原稿 {originalPart.reading || "无注音"}</small>
          <button className="text-button" onClick={() => reading(originalPart.reading ?? "")}>还原注音</button>
        </div>}
      </div>}
      <label className="form-label lyric-editor-field">中文译文
        <textarea rows={2} value={draft.translation} onChange={(e) => setDraft({ ...draft, translation: e.target.value })} />
      </label>
      {original && draft.translation !== original.translation && <div className="lyric-field-original">
        <small>原稿 {original.translation || "无译文"}</small>
        <button className="text-button" onClick={() => setDraft({ ...draft, translation: original.translation })}>还原译文</button>
      </div>}
      <details className="lyric-text-field">
        <summary>原文（错字修正）</summary>
        <textarea aria-label="原文" rows={2} value={draft.text} onChange={(e) => originalText(e.target.value)} />
        {reviewReading && <small>请核对改动处的分词和注音</small>}
        {original && draft.text !== original.text && <div className="lyric-field-original">
          <small>原稿 {original.text}</small>
          <button className="text-button" onClick={() => {
            setDraft({ ...draft, text: original.text, segments: original.segments });
            setSelected(null);
            setReviewReading(false);
          }}>还原原文</button>
        </div>}
      </details>
      {hasOriginalDifference && <button className="text-button lyric-restore-line" onClick={() => {
        setDraft(original);
        setSelected(null);
        setReviewReading(false);
      }}><RotateCcw size={14} /> 恢复整句原稿</button>}
    </div>
    <div className="lyric-editor-bottom">
      {dirty && discard && <div className="lyric-discard" role="alert">
        <span>本句有未保存的改动</span>
        <button className="text-button" onClick={() => setDiscard(null)}>继续编辑</button>
        <button className="text-button" onClick={discard}>放弃改动</button>
      </div>}
      {error && <p className="lyric-editor-error" role="alert">{error}</p>}
      <div className="lyric-editor-footer">
        <div className="lyric-nav-buttons">
          <IconButton label="上一句" disabled={!previous || busy} onClick={() => previous && tryLeave(() => onMove(previous))}><ArrowUp size={17} /></IconButton>
          <IconButton label="下一句" disabled={!next || busy} onClick={() => next && tryLeave(() => onMove(next))}><ArrowDown size={17} /></IconButton>
        </div>
        <button className="secondary" disabled={busy} onClick={close}>取消</button>
        <button className="primary" disabled={busy || !dirty || !draft.text.trim()} onClick={() => void save(draft)}>
          {busy ? "正在保存…" : "保存本句"}
        </button>
      </div>
    </div>
  </Modal>;
}
