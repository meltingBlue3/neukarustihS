// Pure logic, run in Node without a browser.
import { test, expect } from "@playwright/test";
import {
  ensureReadPermission,
  isSameFile,
  isSameLocation,
} from "../src/music/files";
import { parseEnhancedLyrics, parseLrc } from "../src/music/lyrics";
import { applyLyricUpdate, editedLyricRows, planLyricUpdate, reconcileLyricSegments, withLyricEdit } from "../src/music/lyricEdits";
import { chooseSkip, nextTrack } from "../src/music/queue";
import {
  findSidecarTrack,
  findSongSiblings,
  lyricFileKind,
} from "../src/music/sidecars";
import type { MusicHandle, Track } from "../src/music/types";

function enhancedLine(text: string, translation: string) {
  return JSON.stringify({
    format: "neukarustihs-lyrics",
    version: 1,
    lines: [{ timeMs: 0, text, translation, segments: [{ text }] }],
  });
}

const track = (
  id: string,
  name: string,
  sourcePath?: string,
  file: Partial<Track> = {},
): Track => ({
  id,
  name,
  sourcePath,
  title: name,
  artist: "",
  album: "",
  size: 0,
  modified: 0,
  duration: 0,
  added: 0,
  ...file,
});

test("enhanced lyrics validate timelines and exact ruby text before saving", () => {
  const valid = enhancedLine("夜", "夜晚");
  expect(parseEnhancedLyrics(`\uFEFF${valid}`).lines[0].translation).toBe(
    "夜晚",
  );
  for (const invalid of [
    "{",
    valid.replace('"version":1', '"version":2'),
    valid.replace('"timeMs":0', '"timeMs":-1'),
    valid.replace('"segments":[{"text":"夜"}]', '"segments":[{"text":"朝"}]'),
    valid.replace('"translation":"夜晚"', '"translation":{}'),
  ]) {
    expect(() => parseEnhancedLyrics(invalid)).toThrow();
  }
});

test("lyric revisions protect individual occurrences through synchronization", () => {
  const initial = track("song", "Song.flac", undefined, { lyrics: "[00:01][00:02]また明日\n[00:03]夜" });
  const rows = editedLyricRows(initial);
  const second = rows[1];
  const edited = withLyricEdit(initial, second.key, second.line, {
    ...second.line, segments: [{ text: "また" }, { text: "明日", reading: "あす" }],
  });
  const update = { lyrics: "[00:01][00:02]また明日\n[00:03]朝" };
  expect(planLyricUpdate(edited, update).conflicts.map(({key}) => key)).toEqual([second.key]);
  expect(planLyricUpdate(edited, update).otherChanges).toBe(1);
  const merged = applyLyricUpdate(edited, update);
  expect(editedLyricRows(merged).map(({line}) => line.segments)).toEqual([
    [{ text: "また明日" }], [{ text: "また" }, { text: "明日", reading: "あす" }], [{ text: "朝" }],
  ]);
  expect(editedLyricRows(applyLyricUpdate(edited, update, new Set([second.key]), false)).map(({line}) => line.text)).toEqual([
    "また明日", "また明日", "夜",
  ]);
  expect(applyLyricUpdate(merged, update, new Set([second.key])).lyricRevision).toBeUndefined();
  expect(editedLyricRows(applyLyricUpdate(edited, { lyrics: "[00:01]また明日" })).map(({line}) => line.timeMs)).toEqual([1000, 2000]);
  const single = track("one", "One.flac", undefined, { lyrics: "[00:01]Only" });
  const singleRow = editedLyricRows(single)[0];
  const editedSingle = withLyricEdit(single, singleRow.key, singleRow.line, {
    ...singleRow.line, text: "Edited", segments: [{ text: "Edited" }],
  });
  const cleared = applyLyricUpdate(
    editedSingle,
    { lyrics: "[00:05]Elsewhere", sourcePath: "Album/One.flac" },
    new Set([singleRow.key]),
    false,
  );
  expect(cleared.enhancedLyrics).toBeUndefined();
  expect(cleared.lyrics).toBeUndefined();
  expect(cleared.sourcePath).toBe("Album/One.flac");
  expect(reconcileLyricSegments([
    { text: "明日", reading: "あす" }, { text: "の" }, { text: "夜", reading: "よる" },
  ], "明日の朝")).toEqual([{ text: "明日", reading: "あす" }, { text: "の" }, { text: "朝" }]);
});

test("read permission is granted, refused, or given up after an unanswered prompt", async () => {
  const handle = (
    query: PermissionState,
    request: () => Promise<PermissionState>,
  ) => ({ queryPermission: async () => query, requestPermission: request });
  let prompted = false;
  const granted = handle("granted", async () => {
    prompted = true;
    return "granted";
  });
  expect(await ensureReadPermission(granted)).toBe(true);
  expect(prompted).toBe(false);
  expect(
    await ensureReadPermission(handle("prompt", async () => "granted")),
  ).toBe(true);
  expect(
    await ensureReadPermission(handle("prompt", async () => "denied")),
  ).toBe(false);
  const unanswered = handle("prompt", () => new Promise(() => {}));
  expect(await ensureReadPermission(unanswered, 20)).toBe(false);
  let rejectLate!: (reason?: unknown) => void;
  const lateFailure = handle("prompt", () => new Promise((_, reject) => { rejectLate = reject; }));
  expect(await ensureReadPermission(lateFailure, 20)).toBe(false);
  rejectLate(new Error("late browser rejection"));
  await new Promise((resolve) => setTimeout(resolve, 10));
});

test("LRC offsets, multiple timestamps, and queue boundaries", () => {
  expect(parseLrc("[offset:-500]\n[00:01.20][00:02.30]hello")).toEqual([
    { time: 0.7, text: "hello" },
    { time: 1.7999999999999998, text: "hello" },
  ]);
  expect(parseLrc("[ar:Someone]\nnot timed")).toEqual([]);
  expect(parseLrc("[00:01.00]Hey [Chorus]")).toEqual([
    { time: 1, text: "Hey [Chorus]" },
  ]);
  expect(nextTrack(["a", "b"], "b", 1)).toBe("a");
  expect(nextTrack(["a", "b"], "a", -1)).toBe("b");
  expect(nextTrack([], null, 1)).toBeNull();
});

test("lyric sidecars match exactly one song by folder or name, ignoring case", () => {
  const sidecar = (name: string, relativePath?: string) => ({
    file: new File([""], name),
    relativePath,
  });
  const tracks = [
    track("a", "Song.MP3", "Lib/A/Song.MP3"),
    track("b", "song.flac", "Lib/B/song.flac"),
    track("c", "Other.mp3"),
  ];
  const none = new Set<string>();
  const find = (name: string, path?: string, together = none) =>
    findSidecarTrack(sidecar(name, path), tracks, together)?.id;
  // Folder imports stay within the sidecar's own directory.
  expect(find("song.lrc", "Lib/A/song.lrc")).toBe("a");
  expect(find("SONG.lyrics.json", "lib/b/SONG.lyrics.json")).toBe("b");
  expect(find("song.lrc", "Lib/C/song.lrc")).toBeUndefined();
  // Lone files match by name, but never guess between same-named songs.
  expect(find("song.lrc")).toBeUndefined();
  expect(find("song.lrc", undefined, new Set(["b"]))).toBe("b");
  expect(find("other.LRC")).toBe("c");
  expect(lyricFileKind("Song.MP3", "song.Lyrics.JSON")).toBe("enhanced");
  expect(lyricFileKind("Song.MP3", "SONG.lrc")).toBe("lrc");
  expect(lyricFileKind("Song.MP3", "Song.lrc.bak")).toBeNull();
});

test("shuffle plays every queued track once, then steps back through history", () => {
  const state = {
    queue: ["a", "b", "c"],
    current: "a",
    history: [] as string[],
    playbackMode: "shuffle" as const,
  };
  const first = () => 0;
  expect(chooseSkip(state, 1, first)).toEqual({ target: "b", history: [] });
  // "b" already played: only "c" is left.
  expect(chooseSkip({ ...state, history: ["b"] }, 1, first).target).toBe("c");
  // Everything played: start a new round, still never the current track.
  expect(
    chooseSkip({ ...state, current: "c", history: ["a", "b"] }, 1, first),
  ).toEqual({ target: "a", history: [] });
  expect(chooseSkip({ ...state, history: ["c", "b"] }, -1)).toEqual({
    target: "b",
    history: ["c"],
    fromHistory: true,
  });
  // Other modes wrap around the queue in both directions.
  const list = { ...state, playbackMode: "all" as const };
  expect(chooseSkip({ ...list, current: "c" }, 1).target).toBe("a");
  expect(chooseSkip(list, -1).target).toBe("c");
});

test("a library entry recognizes its file, also after the file changed in place", async () => {
  const file = (content: string, name = "Song.mp3", modified = 1) =>
    new File([content], name, { lastModified: modified });
  const song = track("a", "Song.mp3", "Music/A/Song.mp3", {
    size: 4,
    modified: 1,
  });
  expect(isSameFile(song, file("tune"))).toBe(true);
  // Edited tags change the size and modification time.
  expect(isSameFile(song, file("edited tune", "Song.mp3", 2))).toBe(false);
  const edited = { file: file("edited", "Song.mp3", 2) };
  expect(
    await isSameLocation(song, { ...edited, relativePath: "Music/A/Song.mp3" }),
  ).toBe(true);
  expect(
    await isSameLocation(song, { ...edited, relativePath: "Music/B/Song.mp3" }),
  ).toBe(false);
  expect(await isSameLocation(song, edited)).toBe(false);
  // File handles know their entry regardless of the imported folder's root.
  const handle = (entry: string) =>
    ({
      entry,
      isSameEntry: async (other: { entry: string }) => other.entry === entry,
    }) as unknown as MusicHandle;
  const picked = { ...song, handle: handle("/disk/Music/A/Song.mp3") };
  expect(
    await isSameLocation(picked, {
      ...edited,
      handle: handle("/disk/Music/A/Song.mp3"),
      relativePath: "A/Song.mp3",
    }),
  ).toBe(true);
  // Lyric sync from a chosen folder finds the changed song and its siblings.
  const { siblings } = await findSongSiblings(song, [
    { ...edited, relativePath: "Music/A/Song.mp3" },
    { file: file("[00:00.00]A", "Song.lrc"), relativePath: "Music/A/Song.lrc" },
    { file: file("[00:00.00]B", "Song.lrc"), relativePath: "Music/B/Song.lrc" },
  ]);
  expect(await siblings[0].text()).toBe("[00:00.00]A");
  expect(siblings).toHaveLength(1);
});
