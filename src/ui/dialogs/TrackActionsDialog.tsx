import { useMemo } from "react";
import {
  Check,
  Download,
  Heart,
  ListMusic,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { editedLyricRows } from "../../music/lyricEdits";
import { enqueue } from "../../music/playback";
import { trackIndex, useMusic } from "../../music/store";
import { notify } from "../../notice";
import { Modal } from "../common";
import { useShownPlaylist } from "../hooks";
import { openLyricDialog, startLyricSync } from "../lyricActions";
import { closeAllDialogs, closeDialog, openDialog } from "../state";

export function TrackActionsDialog({ trackId }: { trackId: string }) {
  const track = useMusic((s) => trackIndex(s.tracks).get(trackId)),
    favorite = useMusic((s) => s.favorites.includes(trackId)),
    playlists = useMusic((s) => s.playlists),
    busy = useMusic((s) => !!s.importing || !s.ready);
  // Viewing a playlist offers to take the song out of it.
  const shownPlaylist = useShownPlaylist();
  const timed = useMemo(
    () => !!track && editedLyricRows(track).some(({ line }) => !!line.text),
    [track],
  );
  if (!track) return null;
  const revised = Object.keys(track.lyricRevision?.edits ?? {}).length;
  const music = useMusic.getState();
  return (
    <Modal title={track.title} onClose={closeDialog}>
      <div className="action-list">
        <button
          onClick={() => {
            music.toggleFavorite(trackId);
            closeDialog();
          }}
        >
          <Heart size={19} />
          {favorite ? "取消收藏" : "加入我喜欢"}
        </button>
        <button
          onClick={() => {
            enqueue(trackId);
            closeDialog();
          }}
        >
          <ListMusic size={19} />
          加入播放队列
        </button>
        {timed && <button onClick={() => openLyricDialog({ kind: "lyricOverview", trackId })}>
          <Pencil size={18} /> 逐句修订歌词
        </button>}
        <button
          disabled={busy}
          onClick={() => {
            closeAllDialogs();
            void startLyricSync(trackId);
          }}
        >
          <RefreshCw size={19} />
          <span>同步歌词{revised > 0 && <small className="lyric-track-revised">{revised} 处手动修订受到保护</small>}</span>
        </button>
        {timed && <button onClick={() => openLyricDialog({ kind: "lyricExport", trackId })}>
          <Download size={18} /> 导出歌词
        </button>}
        <p className="action-label">添加到歌单</p>
        {playlists.map((p) => (
          <button
            key={p.id}
            onClick={() => {
              music.addToPlaylist(p.id, trackId);
              notify(`已加入「${p.name}」`);
              closeDialog();
            }}
          >
            <Plus size={18} />
            <span>{p.name}</span>
            {p.tracks.includes(trackId) && <Check size={17} />}
          </button>
        ))}
        <button
          onClick={() =>
            openDialog({ kind: "playlistForm", addTrackId: trackId })
          }
        >
          <Plus size={18} />
          新建歌单并加入
        </button>
        {shownPlaylist?.tracks.includes(trackId) && (
          <button
            onClick={() => {
              music.removeFromPlaylist(shownPlaylist.id, trackId);
              closeDialog();
            }}
          >
            <X size={18} />
            从当前歌单移除
          </button>
        )}
        <button
          className="danger"
          disabled={busy}
          onClick={() => openDialog({ kind: "removeTrack", trackId })}
        >
          <Trash2 size={18} />
          从音乐库移除
        </button>
      </div>
    </Modal>
  );
}
