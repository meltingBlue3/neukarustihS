import { useEffect } from "react";
import { LoaderCircle, X } from "lucide-react";
import { useMusic } from "../../music/store";
import { dismissAllLyricReviews, useLyricReview } from "../../music/library";
import { notify, useNotice } from "../../notice";
import { IconButton } from "../common";

export function Toast() {
  const message = useNotice((s) => s.message);
  const noticeId = useNotice((s) => s.id);
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(() => notify(""), 6500);
    return () => clearTimeout(id);
  }, [message, noticeId]);
  if (!message) return null;
  return (
    <div className="toast" role="status">
      <span>{message}</span>
      <IconButton label="关闭提示" onClick={() => notify("")}>
        <X size={17} />
      </IconButton>
    </div>
  );
}

export function ImportStatus() {
  const importing = useMusic((s) => s.importing);
  const pending = useLyricReview((s) => s.pending);
  const active = useLyricReview((s) => s.active);
  const [first] = Object.keys(pending);
  if (!importing && (!first || active)) return null;
  return (
    <div className="import-status" role="status">
      {importing ? <><LoaderCircle size={16} className="spin" />{importing}</> :
        <><span>{Object.keys(pending).length} 首有歌词差异</span>
          <button className="text-button" onClick={() => useLyricReview.setState({ active: first })}>查看差异</button>
          <IconButton label="忽略差异" onClick={dismissAllLyricReviews}><X size={15} /></IconButton></>}
    </div>
  );
}
