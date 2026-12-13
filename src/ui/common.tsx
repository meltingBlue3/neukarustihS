// Small building blocks shared across the interface.
import { useEffect, useRef } from "react";
import type { CSSProperties, ReactNode } from "react";
import { X } from "lucide-react";
import { coverUrl } from "../music/covers";
import { useNotice } from "../notice";
import type { Track } from "../music/types";

const defaultArt = `${import.meta.env.BASE_URL}night-cover.webp`;

export function IconButton({
  label,
  children,
  onClick,
  active,
  className = "",
  disabled = false,
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`icon-button ${active ? "active" : ""} ${className}`}
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

export function Cover({
  track,
  className = "",
}: {
  track?: Track;
  className?: string;
}) {
  return (
    <img
      className={`cover ${className}`}
      src={track?.cover ? coverUrl(track.cover) : defaultArt}
      alt={track ? `${track.title} 封面` : "原创夜色插画：戴着耳机的城市夜行人"}
    />
  );
}

// A modal <dialog>. The page toast sits beneath the top layer, so messages
// raised while a dialog is open show inside it.
export function Modal({
  title,
  onClose,
  children,
  className = "",
  style,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const backdropPress = useRef(false);
  const notice = useNotice((s) => s.message);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`modal ${className}`}
      style={style}
      aria-label={title}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onPointerDown={(event) => { backdropPress.current = event.target === ref.current; }}
      onPointerCancel={() => { backdropPress.current = false; }}
      onClick={(e) => {
        // Releasing a long press that opened this dialog can dispatch a click
        // onto its backdrop. Only dismiss presses that started there.
        if (backdropPress.current && e.target === ref.current) onClose();
        backdropPress.current = false;
      }}
    >
      <section>
        <header>
          <h2>{title}</h2>
          <IconButton label="关闭" onClick={onClose}>
            <X />
          </IconButton>
        </header>
        {children}
        {notice && (
          <p className="modal-notice" aria-live="polite">
            {notice}
          </p>
        )}
      </section>
    </dialog>
  );
}
