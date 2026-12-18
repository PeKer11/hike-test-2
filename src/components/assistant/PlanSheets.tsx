"use client";

import { MODEL_COPY, PACE_PRESETS, paceLabel, type AssistantLang } from "@/components/assistant/AssistantSettings";
import { Group, Line, Sheet, Switcher } from "@/components/ui/r58";
import { R58Icon } from "@/components/ui/r58-icons";
import type { AssistantDefaults } from "@/lib/assistant/defaults";

/** The round-58 plain sheets of the Plan page: Previous chats, Model, Advanced planning. */

const T = {
  en: {
    close: "Close",
    chats: "Previous chats",
    noChats: "No previous chats yet.",
    newChat: "New chat",
    deleteChat: "Delete chat",
    model: "Model",
    thinking: "Thinking",
    advanced: "Advanced planning",
    start: "Start",
    myLocation: "My location",
    pace: "Pace",
    minPerKm: "Minutes per km",
    time: "Time in minutes",
    radius: "Radius in km",
    finish: "Finish within (km)",
    maxWalk: "Max walking distance (km)",
    noLimit: "No limit",
    anyDistance: "Any",
    roundTrip: "Enter 0 to finish where you started.",
    fullPlanner: "Full planner",
    walkSettings: "Walk settings",
    done: "Done",
  },
  he: {
    close: "סגירה",
    chats: "שיחות קודמות",
    noChats: "אין עדיין שיחות קודמות.",
    newChat: "שיחה חדשה",
    deleteChat: "מחיקת שיחה",
    model: "מודל",
    thinking: "עומק חשיבה",
    advanced: "תכנון מתקדם",
    start: "נקודת התחלה",
    myLocation: "המיקום שלי",
    pace: "קצב הליכה",
    minPerKm: "דקות לק״מ",
    time: "זמן בדקות",
    radius: "רדיוס חיפוש בק״מ",
    finish: "מרחק הסיום מההתחלה בק״מ",
    maxWalk: "מרחק הליכה מרבי בק״מ",
    noLimit: "ללא הגבלה",
    anyDistance: "כל מרחק",
    roundTrip: "למסלול מעגלי הזינו 0 במרחק הסיום.",
    fullPlanner: "תכנון מלא",
    walkSettings: "הגדרות הליכה",
    done: "סיום",
  },
} as const;

export function ChatsSheet({ open, onClose, lang, chats, chatId, onOpenChat, onDeleteChat, onNewChat }: { open: boolean; onClose: () => void; lang: AssistantLang; chats: { id: string; title: string }[]; chatId: string | null; onOpenChat: (id: string) => void; onDeleteChat: (id: string) => void; onNewChat: () => void }) {
  const t = T[lang];
  return (
    <Sheet open={open} onClose={onClose} title={t.chats} closeLabel={t.close} dir={lang === "he" ? "rtl" : "ltr"} testId="chats-sheet">
      {chats.length === 0 ? <p className="bodyText">{t.noChats}</p> : (
        <Group icons={false}>
          {chats.map((c) => (
            <div key={c.id} className="r58-line">
              <button type="button" dir="auto" className={`r58-linebtn grow${c.id === chatId ? " on" : ""}`} onClick={() => { onOpenChat(c.id); onClose(); }}>{c.title}</button>
              <button type="button" aria-label={t.deleteChat} className="r58-plain" onClick={() => onDeleteChat(c.id)}><R58Icon name="trash" /></button>
            </div>
          ))}
        </Group>
      )}
      <button type="button" className="r58-primary" onClick={() => { onNewChat(); onClose(); }}>{t.newChat}</button>
    </Sheet>
  );
}

function OptionRows<T extends string>({ items, value, onPick }: { items: { id: T; label: string }[]; value: T; onPick: (id: T) => void }) {
  return (
    <Group icons={false}>
      {items.map((it) => (
        <Line key={it.id} label={it.label} onClick={() => onPick(it.id)} tail={value === it.id ? <R58Icon name="check" className="r58-accent" /> : <span className="r58-tick" />} />
      ))}
    </Group>
  );
}

/** Model and thinking depth (signed in). The allowance note is the app's own. */
export function ModelSheet({ open, onClose, lang, defaults, onChange }: { open: boolean; onClose: () => void; lang: AssistantLang; defaults: AssistantDefaults; onChange: (patch: Partial<AssistantDefaults>) => void }) {
  const t = T[lang];
  const m = MODEL_COPY[lang];
  const model = defaults.model ?? "regular";
  const depth = defaults.depth ?? "auto";
  return (
    <Sheet open={open} onClose={onClose} title={t.model} closeLabel={t.close} dir={lang === "he" ? "rtl" : "ltr"} testId="model-settings">
      <Group icons>
        <Line icon="spark" label={t.model} tail={<Switcher label={t.model} value={model} onChange={(id) => onChange({ model: id })} items={[{ id: "regular", label: m.models.regular }, { id: "advanced", label: m.models.advanced }]} />} />
      </Group>
      {model === "advanced" ? <p className="bodyText r58-quiet">{m.advancedNote}</p> : null}
      <h3 className="r58-title">{t.thinking}</h3>
      <OptionRows items={(["auto", "fast", "deep", "deepest"] as const).map((d) => ({ id: d, label: m.depths[d] }))} value={depth} onPick={(id) => onChange({ depth: id })} />
    </Sheet>
  );
}

function NumberLine({ label, value, placeholder, onChange, step }: { label: string; value: number | undefined; placeholder: string; onChange: (n: number | undefined) => void; step?: number }) {
  return (
    <div className="r58-line">
      <label className="grow" htmlFor={`adv-${label}`}>{label}</label>
      <input
        id={`adv-${label}`}
        className="r58-field"
        type="number"
        inputMode="decimal"
        min={0}
        step={step}
        placeholder={placeholder}
        value={value ?? ""}
        onChange={(e) => {
          const raw = e.target.value;
          onChange(raw === "" || Number(raw) < 0 ? undefined : Number(raw));
        }}
      />
    </div>
  );
}

/** The design's Advanced planning sheet, wired to the chat's standing answers (the same values the gear menu and the limits box keep). */
export function AdvancedSheet({ open, onClose, lang, defaults, onChange, startLabel, onStart, onFullPlanner, onWalkSettings }: { open: boolean; onClose: () => void; lang: AssistantLang; defaults: AssistantDefaults; onChange: (patch: Partial<AssistantDefaults>) => void; startLabel: string; onStart: () => void; onFullPlanner?: () => void; onWalkSettings?: () => void }) {
  const t = T[lang];
  const pace = defaults.paceMinPerKm;
  const preset = PACE_PRESETS.find((p) => p.value === pace);
  const order = [15, 25, 20, 12, 10];
  return (
    <Sheet open={open} onClose={onClose} title={t.advanced} closeLabel={t.close} dir={lang === "he" ? "rtl" : "ltr"} testId="advanced-sheet">
      <Group icons>
        <Line icon="pin" label={t.start} value={startLabel} onClick={onStart} />
      </Group>
      <div className="r58-group" style={{ marginTop: 12 }}>
        <div className="r58-line">
          <label className="grow" htmlFor="adv-pace">{t.pace}</label>
          <select
            id="adv-pace"
            className="r58-select"
            value={preset ? String(preset.value) : pace ? "custom" : ""}
            onChange={(e) => onChange({ paceMinPerKm: e.target.value === "" || e.target.value === "custom" ? (e.target.value === "" ? undefined : pace) : Number(e.target.value) })}
          >
            <option value="">{lang === "he" ? "לא נקבע" : "Not set"}</option>
            {order.map((v) => {
              const p = PACE_PRESETS.find((x) => x.value === v)!;
              return <option key={v} value={String(v)}>{paceLabel(p, lang, false)}</option>;
            })}
            {pace && !preset ? <option value="custom">{lang === "he" ? "מותאם" : "Custom"}</option> : null}
          </select>
        </div>
        <NumberLine label={t.minPerKm} value={pace} placeholder="15" onChange={(n) => onChange({ paceMinPerKm: n && n > 0 ? n : undefined })} step={0.5} />
        <NumberLine label={t.time} value={defaults.timeMinutes} placeholder={t.noLimit} onChange={(n) => onChange({ timeMinutes: n && n > 0 ? n : undefined })} />
        <NumberLine label={t.radius} value={defaults.radiusKm} placeholder={t.noLimit} onChange={(n) => onChange({ radiusKm: n && n > 0 ? n : undefined })} step={0.5} />
        <NumberLine label={t.finish} value={defaults.endDistanceKm} placeholder={t.anyDistance} onChange={(n) => onChange({ endDistanceKm: n })} step={0.5} />
        <NumberLine label={t.maxWalk} value={defaults.maxWalkKm} placeholder={t.noLimit} onChange={(n) => onChange({ maxWalkKm: n && n > 0 ? n : undefined })} step={0.5} />
      </div>
      <p className="bodyText r58-quiet">{t.roundTrip}</p>
      <Group icons>
        {onWalkSettings ? <Line icon="walk" label={t.walkSettings} onClick={() => { onClose(); onWalkSettings(); }} /> : null}
        {onFullPlanner ? <Line icon="tune" label={t.fullPlanner} onClick={() => { onClose(); onFullPlanner(); }} /> : null}
      </Group>
      <button type="button" className="r58-primary" onClick={onClose}>{t.done}</button>
    </Sheet>
  );
}
