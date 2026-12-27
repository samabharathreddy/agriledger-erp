import { useEffect, useState } from "react";
import { Plus, Check, X } from "lucide-react";
import { MuseSelect } from "./muse-controls";
import {
  CROP_MASTERS,
  cropMasterOptions,
  cropMasterProblem,
  type CropMasterKind,
} from "./crop-logistics-model";
import { uid } from "./format";
import type { ScreenProps } from "./shell";
const ADD = "__add_crop_master__";
export function CropMasterSelect({
  api,
  notify,
  kind,
  crop = "",
  label,
  value,
  onChange,
  defaults = [],
  required = false,
}: {
  api: ScreenProps["api"];
  notify: ScreenProps["notify"];
  kind: CropMasterKind;
  crop?: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  defaults?: string[];
  required?: boolean;
}) {
  const firm = api.firmId || "main";
  const [adding, setAdding] = useState(false),
    [input, setInput] = useState(""),
    [pending, setPending] = useState<{ id: string; name: string } | null>(null),
    [error, setError] = useState("");
  const choices = cropMasterOptions(api.store, firm, kind, crop, value, defaults);
  useEffect(() => {
    if (!pending) return;
    const saved = (api.store[CROP_MASTERS] ?? []).find((r) => r.id === pending.id);
    if (saved) {
      onChange(pending.name);
      setAdding(false);
      notify(label + " saved in firm master.");
      setPending(null);
      setInput("");
      setError("");
    } else {
      setPending(null);
      setError("Master option was not saved. Please retry.");
    }
  }, [api.store, pending]);
  const add = () => {
    const name = input.trim();
    const existing = choices.find((c) => c.toLowerCase() === name.toLowerCase());
    if (existing) {
      onChange(existing);
      setAdding(false);
      return;
    }
    const row = { id: uid(), firmId: firm, kind, crop: kind === "variety" ? crop : "", name };
    const problem = cropMasterProblem(api.store, row);
    if (problem || name === ADD) {
      setError(problem || "Choose another name.");
      return;
    }
    setPending({ id: row.id, name });
    api.create(CROP_MASTERS, row);
  };
  return (
    <div className="ag-cr-master-field">
      <span>
        {label}
        {required && <em> *</em>}
      </span>
      <MuseSelect
        label={label}
        value={value}
        options={[
          { value: "", label: required ? "Select " + label : "Not recorded" },
          ...choices.map((v) => ({ value: v, label: v })),
          { value: ADD, label: "+ Add new " + label.toLowerCase(), icon: <Plus size={14} /> },
        ]}
        onChange={(v) => {
          if (v === ADD) {
            setAdding(true);
            setInput("");
            setError("");
          } else onChange(v);
        }}
        displayLabel={value || "Select " + label}
        compact
        width={230}
        className="ag-cr-master-select"
      />
      {adding && (
        <div className="ag-cr-master-add">
          <label>
            <span>New {label.toLowerCase()}</span>
            <input
              autoFocus
              aria-label={"New " + label}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                setError("");
              }}
              maxLength={120}
            />
          </label>
          <button
            type="button"
            disabled={!!pending || !input.trim()}
            onClick={add}
            aria-label={"Save " + label + " option"}
          >
            <Check size={15} />
          </button>
          <button
            type="button"
            disabled={!!pending}
            onClick={() => setAdding(false)}
            aria-label="Cancel master option"
          >
            <X size={15} />
          </button>
          {error && <small role="alert">{error}</small>}
        </div>
      )}
    </div>
  );
}
export const commonVarieties = (crop: string) =>
  crop.toLowerCase() === "paddy"
    ? ["BPT 5204", "MTU 1010", "MTU 1001", "RNR 15048", "KNM 118", "MTU 7029"]
    : crop.toLowerCase() === "maize"
      ? ["Hybrid maize", "Local maize"]
      : crop.toLowerCase() === "cotton"
        ? ["Hybrid cotton", "Local cotton"]
        : crop.toLowerCase() === "wheat"
          ? ["Sharbati", "Lokwan", "Durum"]
          : [];
