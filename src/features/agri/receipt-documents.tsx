import { useState } from "react";
import { Download, Paperclip, X } from "lucide-react";
import { receiptAttachments, type ReceiptAttachment } from "./payment-receipt";
import "./receipt-documents.css";
const DB = "agriledger-receipt-documents",
  TABLE = "documents";
async function documentsDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(TABLE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function putFile(id: string, file: File) {
  const db = await documentsDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TABLE, "readwrite");
      tx.objectStore(TABLE).put(file, id);
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
async function downloadFile(file: ReceiptAttachment) {
  const db = await documentsDB();
  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      const req = db.transaction(TABLE).objectStore(TABLE).get(file.id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    if (!(blob instanceof Blob)) throw Error("Document not available on this device.");
    const url = URL.createObjectURL(new Blob([blob], { type: "application/octet-stream" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } finally {
    db.close();
  }
}
export function ReceiptDocuments({
  value,
  onChange,
  onBusy,
  readOnly = false,
  title = "Payment documents",
}: {
  value: unknown;
  onChange?: (files: ReceiptAttachment[]) => void;
  onBusy?: (busy: boolean) => void;
  readOnly?: boolean;
  title?: string;
}) {
  const files = receiptAttachments(value),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <div className="ag-receipt-docs">
      <div className="ag-receipt-docs-head">
        <b>
          <Paperclip size={15} /> {title}
        </b>
        {!readOnly && (
          <label className="ag-btn ag-btn-outline">
            Attach file
            <input
              type="file"
              multiple
              disabled={busy}
              aria-label={`Attach ${title.toLowerCase()}`}
              onChange={async (e) => {
                const picked = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (!picked.length) return;
                setError("");
                if (
                  files.length + picked.length > 5 ||
                  picked.some((f) => !f.size || f.size > 10 * 1024 * 1024)
                ) {
                  setError("Up to 5 nonempty documents, 10 MB each.");
                  return;
                }
                setBusy(true);
                onBusy?.(true);
                try {
                  const next = [...files];
                  for (const f of picked) {
                    const id = crypto.randomUUID();
                    await putFile(id, f);
                    next.push({ id, name: f.name, size: f.size, type: f.type });
                  }
                  onChange?.(next);
                } catch {
                  setError("Document could not be stored. Try again or free browser storage.");
                } finally {
                  setBusy(false);
                  onBusy?.(false);
                }
              }}
            />
          </label>
        )}
      </div>
      {files.map((f) => (
        <div className="ag-receipt-document" key={f.id}>
          <span title={f.name}>
            {f.name} <small>({Math.ceil(f.size / 1024)} KB)</small>
          </span>
          <button
            type="button"
            title="Download document"
            onClick={() =>
              void downloadFile(f).catch(() =>
                setError("Document is not available on this device."),
              )
            }
          >
            <Download size={15} />
          </button>
          {!readOnly && (
            <button
              type="button"
              disabled={busy}
              title="Remove attachment"
              onClick={() => onChange?.(files.filter((a) => a.id !== f.id))}
            >
              <X size={15} />
            </button>
          )}
        </div>
      ))}
      {!readOnly && (
        <small>
          {busy
            ? "Saving document…"
            : "PDF, photos or other files • 10 MB each • stored on this browser/device"}
        </small>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
