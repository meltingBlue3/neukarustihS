import { useMemo, useState } from "react";
import { Check, Copy, Download, FileJson } from "lucide-react";
import { clearLyricReview, confirmLyricReview, markLyricsExported, useLyricReview } from "../../music/library";
import { editedLyricRows, exportLyricText, planLyricUpdate } from "../../music/lyricEdits";
import type { EnhancedLyricLine } from "../../music/lyrics";
import type { Track } from "../../music/types";
import { trackIndex, useMusic } from "../../music/store";
import { notify } from "../../notice";
import { Modal } from "../common";
import { lyricTime } from "../format";
import { LyricText } from "../player/LyricText";
import { closeDialog } from "../state";

export function LyricExportDialog({ track }: { track: Track }) {
  const [error, setError] = useState("");
  const { rows, json, invalid } = useMemo(() => {
    const rows = editedLyricRows(track);
    try {
      return { rows, json: exportLyricText(track), invalid: undefined };
    } catch (err) {
      return {
        rows,
        json: undefined,
        invalid: err instanceof Error ? err.message : "歌词格式校验失败",
      };
    }
  }, [track]);
  const count = Object.keys(track.lyricRevision?.edits ?? {}).length;
  const filename = track.name.replace(/\.[^.]+$/, "") + ".lyrics.json";
  const selected = rows.find(({ key }) => track.lyricRevision?.edits[key]) ?? rows[0];
  const copy = async () => {
    if (!json) return;
    try {
      await navigator.clipboard.writeText(json);
      setError("");
      notify("已复制歌词 JSON");
      void markLyricsExported(track.id, json).catch(() =>
        notify("已复制歌词 JSON，未能保存导出状态"),
      );
    } catch { setError("无法访问剪贴板，请下载文件"); }
  };
  const download = () => {
    if (!json) return;
    const url = URL.createObjectURL(new Blob([json], { type: "application/json;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    void markLyricsExported(track.id, json).catch(() => notify("下载已开始，未能保存导出状态"));
    closeDialog();
    notify("已开始下载歌词增强文件");
  };
  return <Modal title="导出歌词增强文件" onClose={closeDialog} className="lyric-file-dialog">
    <div className="lyric-export-file">
      <FileJson size={24} />
      <div><strong>{filename}</strong><small>v1 · UTF-8{count ? ` · 含 ${count} 处本地修订` : ""}</small></div>
    </div>
    {json && <p className="lyric-file-note"><Check size={16} /> 已校验 {rows.length} 句的时间轴和分段</p>}
    {selected && <pre className="lyric-export-preview">{JSON.stringify(selected.line, null, 2)}</pre>}
    {(invalid || error) && <p className="lyric-editor-error" role="alert">{invalid || error}</p>}
    <div className="lyric-file-footer">
      <button className="secondary" disabled={!json} onClick={() => void copy()}><Copy size={16} /> 复制 JSON</button>
      <button className="primary" disabled={!json} onClick={download}><Download size={17} /> 下载 .lyrics.json</button>
    </div>
  </Modal>;
}

type Review = ReturnType<typeof useLyricReview.getState>["pending"][string];

function ConflictPreview({ line }: { line?: EnhancedLyricLine }) {
  if (!line) return <small>此时间点没有歌词</small>;
  return <>
    <span className="lyric-conflict-text"><LyricText text={line.text} segments={line.segments} /></span>
    {line.translation && <small>{line.translation}</small>}
  </>;
}

function ConflictDialog({ track, review }: { track: Track; review: Review }) {
  const [takeFile, setTakeFile] = useState<Set<string>>(new Set());
  const [includeOther, setIncludeOther] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { conflicts, otherChanges } = useMemo(
    () => planLyricUpdate(track, review.update),
    [track, review.update],
  );
  const close = () => {
    if (busy) return;
    if (review.batch) useLyricReview.setState({ active: null });
    else clearLyricReview(track.id);
  };
  const select = (key: string, useFile: boolean) => {
    setTakeFile((previous) => {
      const next = new Set(previous);
      if (useFile) next.add(key);
      else next.delete(key);
      return next;
    });
  };
  const confirm = async () => {
    setBusy(true);
    setError("");
    try { await confirmLyricReview(track.id, review, takeFile, includeOther); }
    catch (err) { setError(err instanceof Error ? err.message : "歌词同步失败，请重试"); }
    finally { setBusy(false); }
  };
  return <Modal title="发现不同版本的歌词" onClose={close} className="lyric-file-dialog">
    <p className="lyric-conflict-song">{track.title}</p>
    <p className="lyric-file-note">默认保留手动修订。可逐句选择采用文件版本。</p>
    {conflicts.length > 1 && <div className="lyric-conflict-bulk">
      <button className="text-button" onClick={() => setTakeFile(new Set())}>全部保留</button>
      <button className="text-button" onClick={() => setTakeFile(new Set(conflicts.map(({ key }) => key)))}>全部采用文件</button>
    </div>}
    {conflicts.map(({ key, local, file }) => <fieldset className="lyric-conflict" key={key}>
      <legend>{lyricTime(local.timeMs, true)}</legend>
      <div>
        <label><input name={`lyric-conflict-${key}`} type="radio" checked={!takeFile.has(key)} onChange={() => select(key, false)} />
          <span><strong>保留手动修订</strong><ConflictPreview line={local} /></span>
        </label>
        <label><input name={`lyric-conflict-${key}`} type="radio" checked={takeFile.has(key)} onChange={() => select(key, true)} />
          <span><strong>采用文件版本</strong><ConflictPreview line={file} /></span>
        </label>
      </div>
    </fieldset>)}
    {!review.batch && otherChanges > 0 && <label className="lyric-merge-other">
      <input type="checkbox" checked={includeOther} onChange={(e) => setIncludeOther(e.target.checked)} />
      合并文件中另外 {otherChanges} 句更新
    </label>}
    {error && <p className="lyric-editor-error" role="alert">{error}</p>}
    <div className="lyric-file-footer">
      <button className="secondary" disabled={busy} onClick={close}>{review.batch ? "稍后处理" : "暂不同步"}</button>
      <button className="primary" disabled={busy} onClick={() => void confirm()}>
        {busy ? "正在同步…" : `确认同步${conflicts.length ? `（保留 ${conflicts.length - takeFile.size} 处）` : ""}`}
      </button>
    </div>
  </Modal>;
}

export function LyricSyncReview() {
  const id = useLyricReview((s) => s.active);
  const review = useLyricReview((s) => id ? s.pending[id] : undefined);
  const track = useMusic((s) => id ? trackIndex(s.tracks).get(id) : undefined);
  return review && track ? <ConflictDialog key={track.id} track={track} review={review} /> : null;
}
