import { useState } from "react";
import { notify } from "../../notice";
import { Modal } from "../common";
import { closeDialog } from "../state";

export function ConfirmDialog({
  title,
  message,
  confirmLabel = "确认移除",
  errorMessage = "移除失败，请重试",
  onConfirm,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  errorMessage?: string;
  onConfirm: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={() => !busy && closeDialog()}>
      <p className="confirm-text">{message}</p>
      <div className="form-footer">
        <button className="secondary" disabled={busy} onClick={closeDialog}>
          取消
        </button>
        <button
          className="primary danger-bg"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
            } catch {
              notify(errorMessage);
            } finally {
              setBusy(false);
            }
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
