import { useState } from "react";
import {
  Eye,
  EyeOff,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  Layers,
} from "lucide-react";
import { Modal } from "./ui";
import {
  catalogue,
  kinds,
  study,
  studyName,
  presets,
  type IndicatorSettings,
  type Study,
  type Kind,
} from "../lib/indicators";
import { Editor } from "./study-editor";
import type { Bar } from "../lib/market";

const palette = [
  "#5684ef",
  "#ed9a32",
  "#1db692",
  "#ed657c",
  "#a778e9",
  "#19a1ba",
];
export function nextStudy(kind: Kind, studies: Study[]) {
  const existing = studies.filter((s) => s.kind === kind);
  const count = existing.length;
  const next = study(kind, crypto.randomUUID());
  if (count) next.color = palette[(count + 1) % palette.length];
  if (kind === "EMA" || kind === "SMA") {
    const lengths = kind === "EMA" ? [9, 21, 50, 200] : [20, 50, 200];
    next.length =
      lengths.find((n) => !existing.some((s) => s.length === n)) ?? next.length;
  }
  return next;
}
export function Indicators({
  instrument,
  settings,
  change,
  close,
  editId,
  preview,
  index,
  canUseFutures,
  initialView,
  bars,
}: {
  instrument: string;
  settings: IndicatorSettings;
  change: (value: IndicatorSettings) => void;
  close: () => void;
  editId?: string;
  preview: (s?: Study) => void;
  index: boolean;
  canUseFutures: boolean;
  initialView: string;
  bars: Bar[];
}) {
  const { studies, favourites, templates } = settings;
  const [view, setView] = useState(initialView);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [edit, setEdit] = useState(editId);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const editing = studies.find((s) => s.id === edit);
  const update = (items: Study[]) => change({ ...settings, studies: items });
  const replace = (item: Study) =>
    update(studies.map((s) => (s.id === item.id ? item : s)));
  function add(kind: Kind) {
    const next = nextStudy(kind, studies);
    update([...studies, next]);
    setMessage(studyName(next) + " added");
  }
  const available = kinds.filter(
    (k) =>
      (view !== "Favourites" || favourites.includes(k)) &&
      (category === "All" || catalogue[k][1] === category) &&
      (k + " " + catalogue[k].join(" "))
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const back = () => (editId ? close() : setEdit(undefined));
  return (
    <Modal title="Indicators" close={close}>
      {editing ? (
        <Editor
          item={
            editing.instrument && editing.instrument !== instrument
              ? {
                  ...editing,
                  instrument: undefined,
                  start: undefined,
                  end: undefined,
                }
              : editing
          }
          {...{ preview, index, canUseFutures }}
          bars={bars}
          back={back}
          save={(next) => {
            replace(
              next.kind === "Fib"
                ? {
                    ...next,
                    instrument: next.start != null ? instrument : undefined,
                  }
                : next,
            );
            back();
          }}
        />
      ) : (
        <div
          className="study-browser"
          data-compact={
            view === "On chart" ||
            (view === "Favourites" && favourites.length === 0)
          }
        >
          <div className="study-tabs">
            {["Library", "On chart", "Favourites", "Templates"].map((tab) => (
              <button
                key={tab}
                aria-pressed={tab === view}
                onClick={() => {
                  setView(tab);
                  setCategory("All");
                  setQuery("");
                  setMessage("");
                }}
              >
                {tab}
                {tab === "On chart" && <b>{studies.length}</b>}
              </button>
            ))}
          </div>
          {view === "Templates" ? (
            <>
              <form
                className="study-save"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!name.trim()) return;
                  if (
                    [...templates, ...presets].some(
                      (t) => t.name.toLowerCase() === name.trim().toLowerCase(),
                    )
                  )
                    return setMessage("Choose a different template name.");
                  change({
                    ...settings,
                    templates: [{ name: name.trim(), studies }, ...templates],
                  });
                  setMessage("Template saved");
                  setName("");
                }}
              >
                <input
                  aria-label="Template name"
                  maxLength={50}
                  placeholder="Name this indicator setup"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <button
                  className="primary"
                  disabled={!studies.length || !name.trim()}
                >
                  Save
                </button>
              </form>
              <small>
                Applying a template replaces the indicators on this chart.
              </small>
              <div className="study-list">
                {[...templates, ...presets].map((t, i) => (
                  <div key={t.name} className="study-row">
                    <Layers />
                    <div>
                      <b>{t.name}</b>
                      <small>{t.studies.map(studyName).join(" · ")}</small>
                    </div>
                    <button
                      className="study-apply"
                      onClick={() => {
                        update(t.studies);
                        close();
                      }}
                    >
                      Apply
                    </button>
                    {i < templates.length && (
                      <button
                        className="icon"
                        aria-label={"Delete " + t.name}
                        onClick={() => {
                          change({
                            ...settings,
                            templates: templates.filter((item) => item !== t),
                          });
                          setMessage("Template deleted");
                        }}
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </>
          ) : view === "On chart" ? (
            <div className="study-list">
              {!studies.length && (
                <p>Add an indicator from the library to get started.</p>
              )}
              {studies.map((s) => (
                <div className="study-row" key={s.id}>
                  <i style={{ background: s.color }} />
                  <div>
                    <b>{studyName(s)}</b>
                    <small>{catalogue[s.kind][0]}</small>
                  </div>
                  <button
                    className="icon"
                    aria-label={(s.hidden ? "Show " : "Hide ") + studyName(s)}
                    onClick={() => replace({ ...s, hidden: !s.hidden })}
                  >
                    {s.hidden ? <EyeOff /> : <Eye />}
                  </button>
                  <button
                    className="icon"
                    aria-label={"Edit " + studyName(s)}
                    onClick={() => setEdit(s.id)}
                  >
                    <SlidersHorizontal />
                  </button>
                  <button
                    className="icon"
                    aria-label={"Remove " + studyName(s)}
                    onClick={() =>
                      update(studies.filter((item) => item.id !== s.id))
                    }
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <>
              <label className="study-search">
                <Search />
                <input
                  autoFocus
                  aria-label="Search indicators"
                  placeholder="Search by name or abbreviation"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <div className="filters study-types">
                {[
                  "All",
                  "Trend",
                  "Momentum",
                  "Volatility",
                  "Volume",
                  "Levels",
                ].map((group) => (
                  <button
                    key={group}
                    className={category === group ? "selected" : ""}
                    onClick={() => setCategory(group)}
                  >
                    {group}
                  </button>
                ))}
              </div>
              <div className="study-list">
                {!available.length && (
                  <p>
                    {view === "Favourites" && !favourites.length
                      ? "Star indicators in the library to find them here."
                      : "No indicators match this search."}
                  </p>
                )}
                {available.map((k) => {
                  const favourite = favourites.includes(k);
                  const count = studies.filter((s) => s.kind === k).length;
                  return (
                    <div className="study-row" key={k}>
                      <button
                        className="icon"
                        aria-label={"Favourite " + k}
                        aria-pressed={favourite}
                        onClick={() =>
                          change({
                            ...settings,
                            favourites: favourite
                              ? favourites.filter((f) => f !== k)
                              : [...favourites, k],
                          })
                        }
                      >
                        <Star fill={favourite ? "currentColor" : "none"} />
                      </button>
                      <button
                        className="study-add"
                        aria-label={"Add " + k}
                        onClick={() => add(k)}
                      >
                        <strong style={{ borderLeftColor: catalogue[k][2] }}>
                          {k}
                        </strong>
                        <span>{catalogue[k][0]}</span>
                        {count > 0 && <b>×{count}</b>}
                        <Plus />
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
          <div className="study-footer">
            <small role="status">
              {message ||
                studies.filter((s) => !s.hidden).length + " visible on chart"}
            </small>
            <button className="primary" onClick={close}>
              Done
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
