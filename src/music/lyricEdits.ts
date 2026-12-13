import { parseEnhancedLyrics, parseLrc } from "./lyrics";
import type { EnhancedLyricLine, EnhancedLyrics, LyricSegment } from "./lyrics";
import type { Track } from "./types";

export interface LyricRevision {
  edits: Record<string, { line: EnhancedLyricLine; updatedAt: number }>;
  exportedAt?: number;
}

export type LyricUpdate = Pick<Track, "lyrics" | "enhancedLyrics" | "directoryHandle" | "sourcePath">;
type LyricSource = Pick<Track, "lyrics" | "enhancedLyrics">;

function setLyricSource(track: Track, update: LyricUpdate): Track {
  const next = { ...track, ...update };
  // A replacement LRC can have a different timeline from the old enhancement.
  if (update.lyrics !== undefined && update.lyrics !== track.lyrics && !update.enhancedLyrics)
    next.enhancedLyrics = undefined;
  return next;
}

function baseRows(track: LyricSource): Map<string, EnhancedLyricLine> {
  const lines = track.enhancedLyrics?.lines ?? parseLrc(track.lyrics ?? "", "").map(({ time, text }) => ({
    timeMs: Math.round(time * 1000), text, translation: "", segments: text ? [{ text }] : [],
  }));
  const occurrences = new Map<number, number>();
  return new Map(lines.map((line) => {
    const occurrence = occurrences.get(line.timeMs) ?? 0;
    occurrences.set(line.timeMs, occurrence + 1);
    return [`${line.timeMs}:${occurrence}`, line];
  }));
}

function chronologicalKeys(keys: Iterable<string>) {
  return [...keys].sort((a, b) => {
    const [leftTime, leftIndex] = a.split(":").map(Number);
    const [rightTime, rightIndex] = b.split(":").map(Number);
    return leftTime - rightTime || leftIndex - rightIndex;
  });
}

export function editedLyricRows(track: LyricSource & Pick<Track, "lyricRevision">) {
  const base = baseRows(track);
  const { lyricRevision } = track;
  const edits = lyricRevision?.edits ?? {};
  const keys = lyricRevision ? chronologicalKeys(new Set([...base.keys(), ...Object.keys(edits)])) : [...base.keys()];
  return keys.map((key) => ({ key, original: base.get(key), line: edits[key]?.line ?? base.get(key)! }));
}

const buildDocument = (lines: EnhancedLyricLine[], source?: EnhancedLyrics): EnhancedLyrics => ({
  format: "neukarustihs-lyrics", version: 1, ...source, lines,
});

export function exportLyricText(track: Track) {
  const lyrics = buildDocument(editedLyricRows(track).map(({ line }) => line), track.enhancedLyrics);
  const limit = 2 * 1024 * 1024;
  let json = JSON.stringify(lyrics, null, 2) + "\n";
  if (new Blob([json]).size > limit) json = JSON.stringify(lyrics);
  if (new Blob([json]).size > limit)
    throw new Error("歌词增强文件超过 2 MB");
  parseEnhancedLyrics(json);
  return json;
}

export const sameLyricLine = (a?: EnhancedLyricLine, b?: EnhancedLyricLine) =>
  a === b || (a !== undefined && b !== undefined && a.timeMs === b.timeMs &&
    a.text === b.text && a.translation === b.translation && a.segments.length === b.segments.length &&
    a.segments.every((part, i) => part.text === b.segments[i].text && (part.reading || "") === (b.segments[i].reading || "")));

export function withLyricEdit(track: Track, key: string, expected: EnhancedLyricLine, line: EnhancedLyricLine) {
  const row = editedLyricRows(track).find((row) => row.key === key);
  if (!row || !sameLyricLine(row.line, expected)) throw new Error("这句歌词已更新，请重新打开后编辑");
  if (sameLyricLine(row.line, line)) return track;
  const edits = { ...track.lyricRevision?.edits };
  if (sameLyricLine(line, row.original)) delete edits[key];
  else edits[key] = {
    line: { ...line, timeMs: expected.timeMs },
    updatedAt: Math.max(Date.now(), (track.lyricRevision?.exportedAt ?? 0) + 1),
  };
  const updated = withEdits(track, edits);
  exportLyricText(updated);
  return updated;
}

function withEdits(track: Track, edits: LyricRevision["edits"]): Track {
  return { ...track, lyricRevision: Object.keys(edits).length ? { ...track.lyricRevision, edits } : undefined };
}

export function planLyricUpdate(track: Track, update: LyricUpdate) {
  const incoming = setLyricSource(track, update);
  const rows = baseRows(incoming);
  const base = baseRows(track);
  const edits = Object.entries(track.lyricRevision?.edits ?? {});
  const conflicts = edits.flatMap(([key, { line }]) => sameLyricLine(line, rows.get(key)) ? [] : [{ key, local: line, file: rows.get(key) }]);
  const changed = new Set([...base.keys(), ...rows.keys()]);
  for (const [key] of edits) changed.delete(key);
  const otherChanges = [...changed].filter((key) => !sameLyricLine(base.get(key), rows.get(key))).length;
  return { conflicts, otherChanges, incoming, base, rows };
}

const folderFields = (update: LyricUpdate) => ({
  ...(update.directoryHandle ? { directoryHandle: update.directoryHandle } : {}),
  ...(update.sourcePath ? { sourcePath: update.sourcePath } : {}),
});

export function applyLyricUpdate(track: Track, update: LyricUpdate, takeFile: ReadonlySet<string> = new Set(), includeOther = true) {
  if (!track.lyricRevision) return setLyricSource(track, update);
  const { incoming, base, rows } = planLyricUpdate(track, update);
  const edits = { ...track.lyricRevision?.edits };
  for (const [key, { line }] of Object.entries(edits)) {
    if (takeFile.has(key) || (includeOther && sameLyricLine(line, rows.get(key)))) delete edits[key];
  }
  if (includeOther) return withEdits(incoming, edits);
  const meta = folderFields(update);
  if (!takeFile.size) return Object.keys(meta).length ? { ...track, ...meta } : track;
  for (const key of takeFile) {
    const line = rows.get(key);
    if (line) base.set(key, line);
    else base.delete(key);
  }
  const baseLines: EnhancedLyricLine[] = [];
  const nextEdits: LyricRevision["edits"] = {};
  const counts = new Map<number, number>();
  const nextKey = (timeMs: number) => {
    const ordinal = counts.get(timeMs) ?? 0;
    counts.set(timeMs, ordinal + 1);
    return `${timeMs}:${ordinal}`;
  };
  for (const key of chronologicalKeys(base.keys())) {
    const line = base.get(key)!;
    baseLines.push(line);
    const revisedKey = nextKey(line.timeMs);
    if (edits[key]) nextEdits[revisedKey] = edits[key];
  }
  for (const key of chronologicalKeys(Object.keys(edits))) {
    if (!base.has(key)) nextEdits[nextKey(edits[key].line.timeMs)] = edits[key];
  }
  return withEdits({
    ...track,
    ...meta,
    enhancedLyrics: baseLines.length ? buildDocument(baseLines, track.enhancedLyrics) : undefined,
    ...(baseLines.length ? {} : { lyrics: undefined }),
  }, nextEdits);
}

// Keep readings on complete segments outside the changed span. Overlapping
// segments need a new reading, even if some of their characters survived.
export function reconcileLyricSegments(segments: LyricSegment[], text: string): LyricSegment[] {
  const before = segments.map((part) => part.text).join("");
  if (before === text) return segments;
  const prefix: LyricSegment[] = [], suffix: LyricSegment[] = [];
  let start = 0, end = text.length, right = segments.length;
  for (const part of segments) {
    if (!text.startsWith(part.text, start)) break;
    prefix.push(part);
    start += part.text.length;
  }
  while (right > prefix.length) {
    const part = segments[right - 1];
    if (end - part.text.length < start || !text.endsWith(part.text, end)) break;
    suffix.unshift(part);
    end -= part.text.length;
    right--;
  }
  return [...prefix, ...(end > start ? [{ text: text.slice(start, end) }] : []), ...suffix];
}
