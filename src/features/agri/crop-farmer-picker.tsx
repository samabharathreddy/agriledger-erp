import { useEffect, useMemo, useRef, useState, useId } from "react";
import { Check, ChevronDown, MapPin, Phone, Search, UserRound, X } from "lucide-react";
import { money, num, text , displayPartyName } from "./format";
import type { Row } from "./types";

import { cropFarmerMatches } from "./crop-farmer-search";

export function CropFarmerPicker({
  farmers,
  value,
  onChange,
  disabled,
}: {
  farmers: Row[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const listId = useId();
  const current = farmers.find((f) => f.id === value);
  const filtered = useMemo(
    () => farmers.filter((f) => cropFarmerMatches(f, query)),
    [farmers, query],
  );
  const displayed = filtered.slice(0, 80);
  const activeIndex = Math.min(active, Math.max(0, displayed.length - 1));
  const close = (focus = false) => {
    setOpen(false);
    if (focus) trigger.current?.focus();
  };
  const choose = (farmer: Row) => {
    onChange(farmer.id);
    close(true);
  };
  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const list = document.getElementById(listId);
    const option = document.getElementById(listId + "-" + activeIndex);
    if (!list || !option) return;
    const bounds = list.getBoundingClientRect(),
      row = option.getBoundingClientRect();
    if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
    else if (row.top < bounds.top) list.scrollTop += row.top - bounds.top;
  }, [open, activeIndex, listId]);
  return (
    <div
      className="ag-cr-farmer"
      ref={root}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false);
      }}
    >
      <span className="ag-cr-farmer-label">
        Farmer <em>*</em>
      </span>
      <button
        type="button"
        ref={trigger}
        className="ag-cr-farmer-trigger"
        disabled={disabled}
        aria-label="Crop purchase farmer"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          if (open) close();
          else {
            setQuery("");
            setActive(0);
            setOpen(true);
          }
        }}
      >
        <span className="ag-cr-avatar">
          <UserRound size={17} />
        </span>
        <span className="ag-cr-farmer-name">
          <b>{current ? text(current.name) : "Find a farmer"}</b>
          <small>
            {current
              ? [text(current.village), text(current.phone)].filter(Boolean).join(" · ") ||
                "Selected farmer"
              : "Search name, village or mobile"}
          </small>
        </span>
        <ChevronDown size={17} className={open ? "is-open" : ""} />
      </button>
      {open && !disabled && (
        <div className="ag-cr-farmer-pop">
          <div className="ag-cr-farmer-search">
            <Search size={18} />
            <input
              ref={search}
              role="combobox"
              aria-label="Search farmers"
              aria-autocomplete="list"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={displayed.length ? listId + "-" + activeIndex : undefined}
              value={query}
              placeholder="Name, village or phone"
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  close(true);
                }
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive(
                    Math.max(
                      0,
                      Math.min(
                        displayed.length - 1,
                        activeIndex + (e.key === "ArrowDown" ? 1 : -1),
                      ),
                    ),
                  );
                }
                if (e.key === "Enter" && displayed[activeIndex]) {
                  e.preventDefault();
                  choose(displayed[activeIndex]);
                }
              }}
            />
            {query && (
              <button
                type="button"
                aria-label="Clear farmer search"
                onClick={() => {
                  setQuery("");
                  setActive(0);
                  search.current?.focus();
                }}
              >
                <X size={16} />
              </button>
            )}
          </div>
          <div className="ag-cr-farmer-caption">
            <span>
              {filtered.length} farmers{" "}
              {filtered.length > 80 ? "· showing first 80" : "· select an account"}
            </span>
            {current && (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  close(true);
                }}
              >
                Clear selection
              </button>
            )}
          </div>
          <div
            className="ag-cr-farmer-results"
            id={listId}
            role="listbox"
            aria-label="Matching farmers"
          >
            {displayed.map((f, index) => (
              <div
                key={f.id}
                id={listId + "-" + index}
                role="option"
                aria-selected={f.id === value}
                className={
                  "ag-cr-farmer-option" +
                  (index === activeIndex ? " active" : "") +
                  (f.id === value ? " selected" : "")
                }
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(f)}
              >
                <span className="ag-cr-avatar">
                  {text(f.name).trim().slice(0, 2).toUpperCase() || "F"}
                </span>
                <span className="ag-cr-farmer-name">
                  <b>{displayPartyName(f.name)}</b>
                  <small>
                    <MapPin size={12} /> {text(f.village) || "Village not recorded"}{" "}
                    {text(f.phone) && (
                      <>
                        <Phone size={11} /> {text(f.phone)}
                      </>
                    )}
                  </small>
                </span>
                <span className="ag-cr-farmer-due" data-due={num(f.balance) > 0}>
                  {num(f.balance) > 0
                    ? money(num(f.balance)) + " due"
                    : num(f.balance) < 0
                      ? money(-num(f.balance)) + " advance"
                      : "Clear"}
                </span>
                {f.id === value && <Check size={16} />}
              </div>
            ))}
            {!displayed.length && (
              <p className="ag-cr-farmer-empty">
                No matching farmers. Try a different name, village or mobile number.
              </p>
            )}
          </div>
          <div className="ag-cr-farmer-hint">↑ ↓ Navigate · Enter to select · Esc to close</div>
        </div>
      )}
    </div>
  );
}
