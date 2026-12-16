import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type React from "react";
import { Link } from "react-router-dom";
import { hotels } from "../../data/hotels";
import type { ActivitySignup, AdminHousehold, AdminRsvp, AdminTourReservation } from "../../lib/sheets";
import {
  adminClearRsvp,
  adminLogReminder,
  adminSaveRsvp,
  adminSaveSettings,
  adminSetInviteSent,
  adminSetLodging,
  adminSetMessageConfirmed,
  adminUpdateHousehold,
} from "../../lib/sheets";
import { peopleFromMembers } from "../../components/rsvp/model";
import type { Contribution, PaymentSettings } from "../../types";
import { AdminGifts } from "./AdminGifts";
import { AdminPanel, CreateHousehold } from "./AdminPanel";
import { AdminReplies } from "./AdminReplies";
import { AdminRooms } from "./AdminRooms";
import { AdminTours } from "./AdminTours";
import { downloadGuestSheet } from "./excel";
import {
  ACTIVITY_COLUMNS,
  activityCell,
  ageLabel,
  buildDesk,
  busLabel,
  childrenLabel,
  deskGuests,
  EXPORT_HEADERS,
  ageHeadcount,
  type Headcount,
  formatAgeHeads,
  formatHeads,
  giftLabel,
  guestExportRow,
  headsOf,
  matchesFacets,
  matchesQuery,
  memberHeadcount,
  guestNote,
  personDiet,
  personFood,
  sortName,
  planLabel,
  PROMISED_LABEL,
  REPLY_CHOICES,
  replyChoiceAllowed,
  replyChoiceOf,
  type ReplyChoice,
  statState,
  replyLabelOf,
  reminderWhen,
  rsvpPersonFor,
  TOUR_COLUMNS,
  tourCell,
  facetCount,
  NO_FACETS,
  type FacetId,
  type Facets,
} from "./model";

// The "Último recordatorio" column is hidden for now. The data, the export column and the code stay;
// set this to true to bring it back.
const SHOW_REMINDER_COLUMN = false;

const hotelOptions = [...hotels].sort((a, b) => a.name.localeCompare(b.name, "es"));

// A color per hotel, used for the pill in the table and the dot in the Hotel filter.
const HOTEL_COLORS: Record<string, { bg: string; ink: string }> = {
  bohemia: { bg: "#ccfbf1", ink: "#115e59" },
  gaelia: { bg: "#ede9fe", ink: "#5b21b6" },
  "blue-mango": { bg: "#dbeafe", ink: "#1e40af" },
  iwana: { bg: "#fef3c7", ink: "#92400e" },
  cayena: { bg: "#fce7f3", ink: "#9d174d" },
  none: { bg: "#f4f4f5", ink: "#71717a" },
};

const lodgingAliases: Record<string, string> = {
  blue_mango_hut: "blue-mango",
  blue_mango_suite: "blue-mango",
};

const longestHotelLabel = hotelOptions.reduce(
  (longest, hotel) => (hotel.name.length > longest.length ? hotel.name : longest),
  "Sin hotel",
);

function lodgingChoice(value: string) {
  if (hotelOptions.some((hotel) => hotel.id === value)) return value;
  return lodgingAliases[value] ?? "";
}

export function AdminDesk({
  households,
  rsvps,
  contributions,
  reservations,
  signups,
  settings,
  readOnly = false,
  onPreview,
  onSettings,
  onReload,
  onSignOut,
}: {
  households: AdminHousehold[];
  rsvps: AdminRsvp[];
  contributions: Contribution[];
  reservations: AdminTourReservation[];
  signups: ActivitySignup[];
  settings: PaymentSettings;
  /** The planner: no emails, no gifts, no editing. She can still log reminders. */
  readOnly?: boolean;
  /** The planner's way into the guest site: starts the sample-invitation preview. */
  onPreview?: () => void;
  onSettings: (settings: PaymentSettings) => void;
  onReload: () => Promise<void>;
  onSignOut: () => void;
}) {
  const [query, setQuery] = useState("");
  const [facets, setFacets] = useState<Facets>(NO_FACETS);
  const [nameOrder, setNameOrder] = useState<"az" | "za">("az");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [sentOverride, setSentOverride] = useState<Record<string, boolean>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [lodgingOverride, setLodgingOverride] = useState<Record<string, string>>({});
  const [lodgingId, setLodgingId] = useState<string | null>(null);
  const [replyId, setReplyId] = useState<string | null>(null);
  const [replyOverride, setReplyOverride] = useState<Record<string, ReplyChoice>>({});
  const [replyError, setReplyError] = useState("");
  const [nameOverride, setNameOverride] = useState<Record<string, string>>({});
  const [namingId, setNamingId] = useState<string | null>(null);
  const [hideDeclined, setHideDeclined] = useState(false);
  const [tab, setTab] = useState<"guests" | "gifts" | "tours" | "transfers" | "replies" | "rooms">("guests");

  const desk = useMemo(
    () => buildDesk(households, rsvps, contributions, reservations, signups),
    [households, rsvps, contributions, reservations, signups],
  );
  const visible = desk
    .filter(
      (row) =>
        matchesFacets(row, facets, { inviteSent: inviteSent(row.household), lodging: lodgingValue(row.household) }) &&
        matchesQuery(row, query) &&
        // Hiding "No vienen" never fights an explicit Respuesta filter: if "No vienen" is chosen there, it shows.
        !(hideDeclined && row.reply === "declined" && !facets.reply.includes("declined")),
    )
    .sort((a, b) => {
      const result = sortName(a).localeCompare(sortName(b), "es");
      return nameOrder === "az" ? result : -result;
    });
  const selected = readOnly ? null : (desk.find((row) => row.household.id === selectedId) ?? null);
  const declinedCount = desk.filter((row) => row.reply === "declined").length;
  const peopleCount = visible.reduce((sum, row) => sum + deskGuests(row).length, 0);

  useEffect(() => {
    setSentOverride({});
    setLodgingOverride({});
    setNameOverride({});
    setReplyOverride({});
  }, [households]);

  function inviteSent(household: AdminHousehold) {
    if (household.id in sentOverride) return sentOverride[household.id];
    return Boolean(household.inviteSentAt);
  }

  async function toggleInvite(household: AdminHousehold) {
    const next = !inviteSent(household);
    setSendingId(household.id);
    setSentOverride((current) => ({ ...current, [household.id]: next }));
    try {
      await adminSetInviteSent(household.id, next);
      await onReload();
    } catch {
      setSentOverride((current) => {
        const copy = { ...current };
        delete copy[household.id];
        return copy;
      });
    } finally {
      setSendingId(null);
    }
  }

  function lodgingValue(household: AdminHousehold) {
    if (household.id in lodgingOverride) return lodgingOverride[household.id];
    return lodgingChoice(household.lodging);
  }

  async function chooseLodging(household: AdminHousehold, lodging: string) {
    setLodgingId(household.id);
    setLodgingOverride((current) => ({ ...current, [household.id]: lodging }));
    try {
      await adminSetLodging(household.id, lodging);
      await onReload();
    } catch {
      setLodgingOverride((current) => {
        const copy = { ...current };
        delete copy[household.id];
        return copy;
      });
    } finally {
      setLodgingId(null);
    }
  }

  // Changing the answer from the list. Nothing is ever deleted here, see replyChoiceAllowed.
  async function chooseReply(row: (typeof desk)[number], next: ReplyChoice) {
    const id = row.household.id;
    if (next === replyChoiceOf(row) || !replyChoiceAllowed(row)[next]) return;
    setReplyId(id);
    setReplyError("");
    setReplyOverride((current) => ({ ...current, [id]: next }));
    try {
      const rsvp = row.rsvp;
      if (next === "coming" && rsvp) {
        const people = rsvp.people.length ? rsvp.people : peopleFromMembers(row.household.members);
        if (people.length === 0) throw new Error("No hay nombres para registrar.");
        await adminSaveRsvp({
          householdId: id,
          status: "coming",
          people,
          children: rsvp.children,
          danceSong: rsvp.danceSong,
          message: rsvp.message,
        });
      } else if (next === "declined") {
        await adminSaveRsvp({
          householdId: id,
          status: "declined",
          people: rsvp?.people ?? [],
          children: rsvp?.children ?? [],
          danceSong: rsvp?.danceSong ?? "",
          message: rsvp?.message ?? "",
        });
        if (row.household.messageConfirmedAt) await adminSetMessageConfirmed(id, false);
      } else {
        if (rsvp) await adminClearRsvp(id);
        await adminSetMessageConfirmed(id, next === "promised");
      }
      await onReload();
    } catch (cause) {
      setReplyOverride((current) => {
        const copy = { ...current };
        delete copy[id];
        return copy;
      });
      setReplyError(cause instanceof Error ? cause.message : "No se pudo cambiar la respuesta.");
    } finally {
      setReplyId(null);
    }
  }

  function householdName(household: AdminHousehold) {
    if (household.id in nameOverride) return nameOverride[household.id];
    return household.displayName;
  }

  async function renameHousehold(household: AdminHousehold, displayName: string) {
    setNamingId(household.id);
    setNameOverride((current) => ({ ...current, [household.id]: displayName }));
    try {
      await adminUpdateHousehold({ ...household, displayName });
      await onReload();
    } catch (cause) {
      setNameOverride((current) => {
        const copy = { ...current };
        delete copy[household.id];
        return copy;
      });
      throw cause;
    } finally {
      setNamingId(null);
    }
  }

  function hotelName(lodging: string) {
    return hotelOptions.find((hotel) => hotel.id === lodging)?.name ?? "Sin hotel";
  }

  const [navCollapsed, setNavCollapsed] = useState(() => {
    try {
      return localStorage.getItem("fm-admin-nav") === "1";
    } catch {
      return false;
    }
  });
  function toggleNav() {
    setNavCollapsed((value) => {
      try {
        localStorage.setItem("fm-admin-nav", value ? "0" : "1");
      } catch {
        /* the choice just won't be remembered */
      }
      return !value;
    });
  }

  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [reminderError, setReminderError] = useState("");

  // `day` is a yyyy-mm-dd date from the picker; empty means now. Past days are saved at noon
  // local time so the date never shifts with the time zone.
  async function logReminder(id: string, day: string) {
    setReminderError("");
    setRemindingId(id);
    try {
      const at = day && day !== dayKey(new Date()) ? new Date(`${day}T12:00:00`).toISOString() : undefined;
      await adminLogReminder([id], at);
      await onReload();
    } catch {
      setReminderError("No se pudo guardar el recordatorio. Inténtalo de nuevo.");
    } finally {
      setRemindingId(null);
    }
  }

  function toggleFacet(id: FacetId, value: string) {
    setFacets((current) => ({
      ...current,
      [id]: current[id].includes(value) ? current[id].filter((item) => item !== value) : [...current[id], value],
    }));
  }

  function downloadExcel() {
    const rows = desk.flatMap((row) =>
      deskGuests(row).map((guest) =>
        guestExportRow({
          invitation: householdName(row.household),
          sent: inviteSent(row.household),
          hotel: hotelName(lodgingValue(row.household)),
          row,
          guest,
        }),
      ),
    );
    // The planner's file has no email or gift columns, same as her screen.
    const drop = new Set(readOnly ? [EXPORT_HEADERS.indexOf("Email"), EXPORT_HEADERS.indexOf("Regalos")] : []);
    const keep = (_cell: string, index: number) => !drop.has(index);
    downloadGuestSheet(EXPORT_HEADERS.filter(keep), rows.map((row) => row.filter(keep)));
  }

  return (
    <main
      className={`admin-desk${tab === "guests" && (selected || creating) ? " has-panel" : ""}${navCollapsed ? " nav-collapsed" : ""}`}
    >
      <aside className="admin-nav">
        <div className="admin-nav-head">
          <div className="admin-brand">
            <strong>Matri FM</strong>
            <span>Admin</span>
          </div>
          <button
            type="button"
            className="admin-nav-toggle"
            onClick={toggleNav}
            aria-expanded={!navCollapsed}
            aria-label={navCollapsed ? "Mostrar el menú" : "Ocultar el menú"}
            title={navCollapsed ? "Mostrar el menú" : "Ocultar el menú"}
          >
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <path
                d={navCollapsed ? "M8 4.5 13.5 10 8 15.5" : "M12 4.5 6.5 10l5.5 5.5"}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
        <button
          type="button"
          className={`admin-nav-item${tab === "guests" ? " is-current" : ""}`}
          aria-current={tab === "guests" ? "page" : undefined}
          title="Invitados"
          onClick={() => setTab("guests")}
        >
          <span className="admin-nav-mark" aria-hidden="true"><NavIcon name="guests" /></span>
          <span className="admin-nav-text">Invitados</span>
        </button>
        <button
          type="button"
          className={`admin-nav-item${tab === "replies" ? " is-current" : ""}`}
          aria-current={tab === "replies" ? "page" : undefined}
          title="Respuestas"
          onClick={() => setTab("replies")}
        >
          <span className="admin-nav-mark" aria-hidden="true"><NavIcon name="replies" /></span>
          <span className="admin-nav-text">Respuestas</span>
        </button>
        {readOnly ? null : (
          <button
            type="button"
            className={`admin-nav-item${tab === "gifts" ? " is-current" : ""}`}
            aria-current={tab === "gifts" ? "page" : undefined}
          title="Regalos"
            onClick={() => setTab("gifts")}
          >
            <span className="admin-nav-mark" aria-hidden="true"><NavIcon name="gifts" /></span>
            <span className="admin-nav-text">Regalos</span>
          </button>
        )}
        <button
          type="button"
          className={`admin-nav-item${tab === "tours" ? " is-current" : ""}`}
          aria-current={tab === "tours" ? "page" : undefined}
          title="Tours"
          onClick={() => setTab("tours")}
        >
          <span className="admin-nav-mark" aria-hidden="true"><NavIcon name="tours" /></span>
          <span className="admin-nav-text">Tours</span>
        </button>
        <button
          type="button"
          className={`admin-nav-item${tab === "rooms" ? " is-current" : ""}`}
          aria-current={tab === "rooms" ? "page" : undefined}
          title="Bohemia"
          onClick={() => setTab("rooms")}
        >
          <span className="admin-nav-mark" aria-hidden="true"><NavIcon name="rooms" /></span>
          <span className="admin-nav-text">Bohemia</span>
        </button>
        {readOnly ? null : (
          <button
            type="button"
            className={`admin-nav-item${tab === "transfers" ? " is-current" : ""}`}
            aria-current={tab === "transfers" ? "page" : undefined}
          title="Transferencias"
            onClick={() => setTab("transfers")}
          >
            <span className="admin-nav-mark" aria-hidden="true"><NavIcon name="transfers" /></span>
            <span className="admin-nav-text">Transferencias</span>
          </button>
        )}
        <div className="admin-nav-foot">
          <Link
            className="admin-btn admin-btn-ghost"
            to="/invite"
            onClick={onPreview}
            title={onPreview ? "Vista previa de la invitación" : "Ver invitación"}
          >
            <span className="admin-nav-mark" aria-hidden="true"><NavIcon name="invite" /></span>
            <span className="admin-nav-text">{onPreview ? "Vista previa de la invitación" : "Ver invitación"}</span>
          </Link>
          <button className="admin-btn admin-btn-ghost" type="button" onClick={onSignOut} title="Salir">
            <span className="admin-nav-mark" aria-hidden="true"><NavIcon name="exit" /></span>
            <span className="admin-nav-text">Salir</span>
          </button>
        </div>
      </aside>
      {tab === "transfers" && !readOnly ? (
        <section className="admin-main">
          <header className="admin-top">
            <div>
              <h1>Transferencias</h1>
              <p>Datos que ven los invitados al pagar.</p>
            </div>
          </header>
          <div className="admin-sheet">
            <div className="admin-settings">
              <SettingsForm settings={settings} onSettings={onSettings} />
            </div>
          </div>
        </section>
      ) : tab === "rooms" ? (
        <AdminRooms
          desk={desk}
          lodgingOf={(row) => lodgingValue(row.household)}
          nameOf={(row) => householdName(row.household)}
          settings={settings}
          readOnly={readOnly}
        />
      ) : tab === "replies" ? (
        <AdminReplies desk={desk} onReload={onReload} readOnly={readOnly} />
      ) : tab === "gifts" && !readOnly ? (
        <AdminGifts
          contributions={contributions}
          households={households}
          settings={settings}
          onOpenHousehold={(id) => {
            setCreating(false);
            setSelectedId(id);
            setTab("guests");
          }}
          onReload={onReload}
        />
      ) : tab === "tours" ? (
        <AdminTours
          readOnly={readOnly}
          reservations={reservations}
          households={households}
          onOpenHousehold={(id) => {
            setCreating(false);
            setSelectedId(id);
            setTab("guests");
          }}
          onReload={onReload}
        />
      ) : (
      <section className="admin-main">
        <header className="admin-top">
          <div>
            <h1>Invitados</h1>
            <p>
              {visible.length} invitaciones · {peopleCount} personas
            </p>
          </div>
          <div className="admin-top-actions">
            <button
              className={`admin-btn admin-btn-ghost admin-declined-toggle${hideDeclined ? " is-on" : ""}`}
              type="button"
              aria-pressed={hideDeclined}
              disabled={declinedCount === 0}
              title={hideDeclined ? "Mostrar las invitaciones que no vienen" : "Ocultar las invitaciones que no vienen"}
              onClick={() => setHideDeclined((value) => !value)}
            >
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
                {hideDeclined ? (
                  <>
                    <path d="M2.5 10S5.2 4.8 10 4.8 17.5 10 17.5 10 14.8 15.2 10 15.2 2.5 10 2.5 10Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                    <circle cx="10" cy="10" r="2.2" stroke="currentColor" strokeWidth="1.6" />
                  </>
                ) : (
                  <>
                    <path d="M3 3l14 14M8.2 5.2A8 8 0 0 1 10 4.8c4.8 0 7.5 5.2 7.5 5.2a12.6 12.6 0 0 1-2.4 3M5.6 6.6A12.7 12.7 0 0 0 2.5 10s2.7 5.2 7.5 5.2c1.3 0 2.4-.4 3.4-.9M8.6 8.6a2.2 2.2 0 0 0 2.8 2.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </>
                )}
              </svg>
              {hideDeclined ? `Mostrar No vienen (${declinedCount})` : "Ocultar No vienen"}
            </button>
            <button className="admin-btn admin-btn-ghost" type="button" onClick={downloadExcel}>
              Descargar Excel
            </button>
            <label className="admin-search">
              <span className="sr-only">Buscar</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={readOnly ? "Buscar nombre, teléfono o código" : "Buscar nombre, email o código"}
              />
            </label>
            {readOnly ? null : (
              <button
                className="admin-btn"
                type="button"
                onClick={() => {
                  setSelectedId(null);
                  setCreating(true);
                }}
              >
                Nueva invitación
              </button>
            )}
          </div>
        </header>
        {reminderError ? <p className="admin-error">{reminderError}</p> : null}

        <DeskWidgets
          desk={desk}
          shown={visible}
          matchRow={(row, f) =>
            matchesFacets(row, f, { inviteSent: inviteSent(row.household), lodging: lodgingValue(row.household) })
          }
          facets={facets}
          onToggle={toggleFacet}
          onSet={(patch) => setFacets((current) => ({ ...current, ...patch }))}
          onClear={() => setFacets(NO_FACETS)}
        />
        <div className="admin-desk-body">
          <div className="admin-sheet">
            <table>
              <thead>
                <tr>
                  <th aria-sort={nameOrder === "az" ? "ascending" : "descending"}>
                    <button
                      type="button"
                      className="admin-sort"
                      onClick={() => setNameOrder((value) => (value === "az" ? "za" : "az"))}
                    >
                      Persona
                      <span aria-hidden="true">{nameOrder === "az" ? "A–Z" : "Z–A"}</span>
                    </button>
                  </th>
                  {readOnly ? null : <th className="admin-icon-col">Email</th>}
                  <th className="admin-icon-col">WhatsApp</th>
                  <th>Invitación</th>
                  {SHOW_REMINDER_COLUMN ? <th>Último recordatorio</th> : null}
                  <th className="admin-hotel-col">Hotel</th>
                  <th className="is-reply">Respuesta</th>
                  <th className="is-reply">Plan</th>
                  <th className="is-reply">Bus</th>
                  <th className="is-reply">Comida</th>
                  <th className="is-reply">Dieta</th>
                  <th className="is-reply">Nota</th>
                  <th className="is-reply">Niños</th>
                  {readOnly ? null : <th className="is-pay">Regalos</th>}
                  {TOUR_COLUMNS.map((tour) => (
                    <th key={tour.id} className="is-pay">
                      {tour.label}
                    </th>
                  ))}
                  {ACTIVITY_COLUMNS.map((activity) => (
                    <th key={activity.id} className="is-activity">
                      {activity.label}
                    </th>
                  ))}
                </tr>
              </thead>
              {visible.map((row) => (
                <HouseholdRows
                  key={row.household.id}
                  row={row}
                  readOnly={readOnly}
                  reminderBusy={remindingId === row.household.id}
                  onLogReminder={(day) => void logReminder(row.household.id, day)}
                  selected={selectedId === row.household.id}
                  inviteSent={inviteSent(row.household)}
                  inviteBusy={sendingId === row.household.id}
                  onToggleInvite={() => void toggleInvite(row.household)}
                  lodging={lodgingValue(row.household)}
                  lodgingBusy={lodgingId === row.household.id}
                  onLodging={(lodging) => void chooseLodging(row.household, lodging)}
                  replyValue={replyOverride[row.household.id] ?? replyChoiceOf(row)}
                  replyBusy={replyId === row.household.id}
                  onReply={(choice) => void chooseReply(row, choice)}
                  name={householdName(row.household)}
                  nameBusy={namingId === row.household.id}
                  onRename={(displayName) => renameHousehold(row.household, displayName)}
                  onSelect={() => {
                    if (readOnly) return;
                    setCreating(false);
                    setSelectedId(row.household.id);
                  }}
                />
              ))}
            </table>
            {replyError ? <p className="admin-error" role="alert">{replyError}</p> : null}
            {visible.length === 0 ? <p className="admin-muted">Nada coincide con esta búsqueda.</p> : null}
          </div>
          {creating ? (
            <CreateHousehold
              onClose={() => setCreating(false)}
              onCreated={async (id) => {
                await onReload();
                setCreating(false);
                setSelectedId(id);
              }}
            />
          ) : selected ? (
            <AdminPanel
              row={selected}
              households={desk.map((item) => item.household)}
              onClose={() => setSelectedId(null)}
              onSaved={onReload}
              onOpen={(id) => setSelectedId(id)}
            />
          ) : null}
        </div>
      </section>
      )}
    </main>
  );
}

function NavIcon({ name }: { name: "guests" | "replies" | "gifts" | "tours" | "transfers" | "rooms" | "invite" | "exit" }) {
  const paths: Record<typeof name, string> = {
    guests: "M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM20 20v-1.5a3.5 3.5 0 0 0-2.6-3.4M14.8 4.8a3.2 3.2 0 0 1 0 6.1",
    replies: "M4 5.5h16v10H9.5L5 19.5v-4H4ZM8.5 10.5l2.2 2.2 4.3-4.4",
    gifts: "M4 10h16v10H4ZM3 6.5h18V10H3ZM12 6.5V20M12 6.5C10.5 3.5 7 3.8 7.6 6.2M12 6.5c1.5-3 5-2.7 4.4-.3",
    tours: "M12 21s6.5-5.6 6.5-11a6.5 6.5 0 0 0-13 0C5.5 15.4 12 21 12 21ZM12 12.3a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8Z",
    transfers: "M4 8h14l-3.5-3.5M20 16H6l3.5 3.5",
    rooms: "M3.5 5.5v14M3.5 15.5h17v4M20.5 15.5v-3.5a2.5 2.5 0 0 0-2.5-2.5H11v6M7.2 12.6a1.7 1.7 0 1 0 0-.1",
    invite: "M9 5H5v14h14v-4M13 4h7v7M20 4l-9 9",
    exit: "M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10",
  };
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}

function DeskWidgets({
  desk,
  shown,
  matchRow,
  facets,
  onToggle,
  onSet,
  onClear,
}: {
  desk: ReturnType<typeof buildDesk>;
  shown: ReturnType<typeof buildDesk>;
  /** Does an invitation pass these filters? Cards count only the invitations that pass them all. */
  matchRow: (row: ReturnType<typeof buildDesk>[number], facets: Facets) => boolean;
  facets: Facets;
  onToggle: (id: FacetId, value: string) => void;
  onSet: (patch: Partial<Facets>) => void;
  onClear: () => void;
}) {
  // Every card counts only the invitations that pass all the filters, so the cards always agree with
  // the list. Click an icon or count again to clear its filter and see the rest. Search is not applied:
  // the cards describe the invitations, not the search.
  const matching = desk.filter((row) => matchRow(row, facets));
  const forReply = matching;
  const forSide = matching;
  const forKind = matching;
  const comingAges = ageHeadcount(forReply, (row) => statState(row) === "coming");
  const promisedCount = memberHeadcount(forReply, (row) => row.promised);
  const promisedAges = ageHeadcount(forReply, (row) => row.promised);
  const replies = (
    [
      ["coming", "Vienen"],
      ["waiting", "Sin respuesta"],
      ["declined", "No vienen"],
    ] as const
  ).map(([id, label]) => ({
    id,
    label,
    count: memberHeadcount(forReply, (row) => statState(row) === id),
  }));
  // For each person-grouping: who is coming and who has not answered. People who declined drop
  // out, so the donut shrinks with every cancellation until it is the exact guest count.
  const rowOf = (
    rows: typeof desk,
    test: (row: (typeof desk)[number]) => boolean,
    id: string,
    label: string,
  ): DonutRow => ({
    id,
    label,
    coming: memberHeadcount(rows, (row) => test(row) && statState(row) === "coming"),
    waiting: memberHeadcount(rows, (row) => test(row) && statState(row) === "waiting"),
  });
  const sides: DonutRow[] = [
    rowOf(forSide, (row) => row.household.side === "fer", "fer", "Fer"),
    rowOf(forSide, (row) => row.household.side === "maru", "maru", "Maru"),
  ];
  const kinds: DonutRow[] = [
    rowOf(forKind, (row) => row.household.kind === "familia", "familia", "Familia"),
    rowOf(forKind, (row) => row.household.kind === "amigos", "amigos", "Amigos"),
  ];

  return (
    <section className="admin-widgets" aria-label="Resumen y filtros">
      <article className="admin-widget admin-reply-widget">
        <header>
          <span>Respuesta</span>
        </header>
        <div className="admin-reply-body">
          <Ring
            title="Respuesta"
            filtered={facets.reply.length > 0}
            parts={replies
              .map((part) => ({
                key: part.id,
                label: part.label,
                count: part.count,
                heads: headsOf(part.count),
                color: REPLY_COLORS[part.id],
                on: facets.reply.includes(part.id),
              }))
              .filter((part) => part.heads > 0)}
            onSelect={(id) => onToggle("reply", id)}
          />
          <>
            <button
              type="button"
              className={`admin-reply-main${facets.reply.includes("coming") ? " is-on" : ""}`}
              aria-pressed={facets.reply.includes("coming")}
              aria-label={`Vienen: ${formatHeads(replies[0].count)} (${formatAgeHeads(comingAges)}${headsOf(promisedCount) > 0 ? `; ${formatHeads(promisedCount)} confirmaron por mensaje` : ""}). Filtrar la lista`}
              onClick={() => onToggle("reply", "coming")}
            >
              <span className="admin-reply-big">
                <StatusIcon kind="check" />
                <Heads count={replies[0].count} />
              </span>
              <span className="admin-reply-ages">
                <span><b>{comingAges.adults}</b> {comingAges.adults === 1 ? "adulto" : "adultos"}</span>
                {comingAges.teens > 0 ? (
                  <span><b>{comingAges.teens}</b> {comingAges.teens === 1 ? "adolescente" : "adolescentes"}</span>
                ) : null}
                {comingAges.kids > 0 ? <span><b>{comingAges.kids}</b> {comingAges.kids === 1 ? "niño" : "niños"}</span> : null}
                {comingAges.babies > 0 ? <span><b>{comingAges.babies}</b> {comingAges.babies === 1 ? "bebé" : "bebés"}</span> : null}
                {headsOf(promisedCount) > 0 ? (
                  <span
                    className="admin-reply-promised"
                    title={`${formatHeads(promisedCount)} confirmaron por mensaje y ya cuentan como vienen (${formatAgeHeads(promisedAges)}). Falta su RSVP.`}
                  >
                    <StatusIcon kind="chat" /> <b>{formatHeads(promisedCount)}</b> por mensaje
                  </span>
                ) : null}
              </span>
            </button>
            <div className="admin-reply-others">
              {replies.slice(1).map((part) => (
                <button
                  key={part.id}
                  type="button"
                  className={`admin-reply-count is-${part.id}${facets.reply.includes(part.id) ? " is-on" : ""}`}
                  style={{ color: part.id === "waiting" ? "#8b8b94" : REPLY_COLORS[part.id] }}
                  aria-pressed={facets.reply.includes(part.id)}
                  title={part.label}
                  aria-label={`${part.label}: ${formatHeads(part.count)}. Filtrar la lista`}
                  onClick={() => onToggle("reply", part.id)}
                >
                  <StatusIcon kind={part.id === "waiting" ? "clock" : "x"} />
                  <Heads count={part.count} />
                </button>
              ))}
            </div>
          </>
        </div>
      </article>

      <DonutsWidget
        facets={facets}
        onSet={onSet}
        onToggle={onToggle}
        groups={[
          { title: "Lista", facet: "side", rows: sides },
          { title: "Tipo", facet: "kind", rows: kinds },
        ]}
      />

      <FiltersCard facets={facets} shown={shown} onToggle={onToggle} onClear={onClear} />
    </section>
  );
}

const REPLY_PILLS: Record<ReplyChoice, { bg: string; ink: string }> = {
  coming: { bg: "#dcfce7", ink: "#166534" },
  promised: { bg: "#e0f2fe", ink: "#0e7490" },
  waiting: { bg: "#f4f4f5", ink: "#71717a" },
  declined: { bg: "#ffe4e6", ink: "#be123c" },
};

const REPLY_COLORS: Record<string, string> = {
  coming: "#16a34a",
  promised: "#0891b2",
  waiting: "#d4d4d8",
  declined: "#e11d48",
};

/** People with a smaller "+babies" next to them. */
function Heads({ count }: { count: Headcount }) {
  return (
    <>
      <b>{count.people}</b>
      {count.babies > 0 ? <small className="admin-heads-baby">+{count.babies}</small> : null}
    </>
  );
}

type RingPart = { key: string; label: string; count: Headcount; heads: number; color: string; on: boolean };

// A ring chart. There is no legend: pointing at (or tabbing to) a slice shows its name and count in
// the middle, and clicking a slice calls onSelect.
function Ring({
  title,
  parts,
  filtered,
  onSelect,
}: {
  title: string;
  parts: RingPart[];
  filtered: boolean;
  onSelect: (key: string) => void;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const total = parts.reduce((sum, part) => sum + part.heads, 0);
  const people = parts.reduce((sum, part) => sum + part.count.people, 0);
  const babies = parts.reduce((sum, part) => sum + part.count.babies, 0);
  const focus = parts.find((part) => part.key === hover) ?? null;
  let from = 0;
  return (
    <div className={`admin-donut${hover ? " has-hover" : ""}`}>
      <svg viewBox="0 0 100 100" role="group" aria-label={`${title}: ${parts.map((part) => `${part.label} ${formatHeads(part.count)}`).join(", ")}`}>
        <circle className="admin-donut-track" cx="50" cy="50" r="40" pathLength="100" />
        {parts.map((part) => {
          const share = (part.heads / total) * 100;
          const gap = parts.length > 1 ? Math.min(0.8, share / 3) : 0;
          const start = from;
          from += share;
          const dim = (filtered && !part.on) || (hover !== null && hover !== part.key);
          return (
            <circle
              key={part.key}
              className={`admin-donut-slice${part.on ? " is-on" : ""}${dim ? " is-dim" : ""}`}
              cx="50"
              cy="50"
              r="40"
              pathLength="100"
              stroke={part.color}
              strokeDasharray={`${Math.max(share - gap, 0.1)} ${100 - Math.max(share - gap, 0.1)}`}
              strokeDashoffset={-(start + gap / 2)}
              transform="rotate(-90 50 50)"
              role="button"
              tabIndex={0}
              aria-pressed={part.on}
              aria-label={`${part.label}: ${formatHeads(part.count)}. Filtrar la lista`}
              onMouseEnter={() => setHover(part.key)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(part.key)}
              onBlur={() => setHover(null)}
              onClick={() => onSelect(part.key)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(part.key);
                }
              }}
            >
              <title>{`${part.label}: ${formatHeads(part.count)}`}</title>
            </circle>
          );
        })}
      </svg>
      <span className="admin-donut-total" aria-hidden="true">
        {focus ? <small className="admin-donut-name">{focus.label}</small> : null}
        <b>{focus ? focus.count.people : people}</b>
        {(focus ? focus.count.babies : babies) ? <small>+{focus ? focus.count.babies : babies}</small> : null}
      </span>
    </div>
  );
}

const DONUT_COLORS: Record<string, string> = {
  maru: "#e86a5b",
  fer: "#457143",
  familia: "#71717a",
  amigos: "#ca8a04",
  none: "#d4d4d8",
};

type DonutRow = { id: string; label: string; coming: Headcount; waiting: Headcount };

type DonutGroup = {
  title: string;
  facet: "side" | "kind";
  rows: DonutRow[];
};

function mixHex(color: string, into: string, amount: number) {
  const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16);
  return `#${[1, 3, 5].map((at) => Math.round(channel(color, at) * (1 - amount) + channel(into, at) * amount).toString(16).padStart(2, "0")).join("")}`;
}

const DONUT_ICON: Record<string, "groom" | "bride" | "family" | "friends"> = {
  fer: "groom",
  maru: "bride",
  familia: "family",
  amigos: "friends",
};

function PersonIcon({ kind }: { kind: "groom" | "bride" | "family" | "friends" }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" {...common}>
      {kind === "groom" ? (
        <>
          <circle cx="12" cy="6.5" r="3" />
          <path d="M5.5 21v-3.5A4.5 4.5 0 0 1 10 13h4a4.5 4.5 0 0 1 4.5 4.5V21" />
          <path d="M12 15.4 9.6 14v2.8ZM12 15.4l2.4-1.4v2.8Z" />
        </>
      ) : kind === "bride" ? (
        <>
          <circle cx="12" cy="8" r="2.4" />
          <path d="M6.8 13C5.6 7.6 8 3 12 3s6.4 4.6 5.2 10" />
          <path d="M10 11.2 6.4 21h11.2L14 11.2" />
        </>
      ) : kind === "family" ? (
        <>
          <circle cx="8" cy="6" r="2.4" />
          <circle cx="16.5" cy="6" r="2.4" />
          <circle cx="12.2" cy="13.4" r="1.9" />
          <path d="M3.6 20v-3a3.6 3.6 0 0 1 3.6-3.6h1.6M20.4 20v-3a3.6 3.6 0 0 0-3.6-3.6h-1.6M9.6 21v-2.6a2.6 2.6 0 0 1 5.2 0V21" />
        </>
      ) : (
        <>
          <circle cx="8.2" cy="7" r="2.8" />
          <circle cx="15.8" cy="7" r="2.8" />
          <path d="M3 20v-2.5A4 4 0 0 1 7 13.5h2.4M21 20v-2.5a4 4 0 0 0-4-4h-2.4M9.4 13.5 12 16l2.6-2.5" />
        </>
      )}
    </svg>
  );
}

function StatusIcon({ kind }: { kind: "check" | "clock" | "x" | "info" | "chat" }) {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {kind === "check" ? (
        <path d="M3 8.5 6.5 12 13 4.5" />
      ) : kind === "x" ? (
        <path d="M4 4l8 8M12 4l-8 8" />
      ) : kind === "chat" ? (
        <>
          <path d="M2.5 3.5h11v7h-6L4.5 13v-2.5h-2z" />
          <path d="M5.8 7l1.6 1.6L10.4 5.6" />
        </>
      ) : kind === "info" ? (
        <>
          <circle cx="8" cy="8" r="6.2" />
          <path d="M8 7.2V11M8 4.9v.1" />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r="5.8" />
          <path d="M8 4.8V8l2.2 1.4" />
        </>
      )}
    </svg>
  );
}

// One donut. Each person-grouping (Fer / Maru, or Familia / Amigos) has two slices: those who are
// coming, in full color, and those who have not answered, greyed out. The total in the middle is
// everyone who is coming or still undecided, so it falls as people cancel. There is no legend:
// pointing at (or tabbing to) a slice shows its name and count in the middle, and clicking it
// filters the list by that grouping and reply, like the bar in the Respuesta card.
function Donut({
  group,
  facets,
  onSet,
  onToggle,
}: {
  group: DonutGroup;
  facets: Facets;
  onSet: (patch: Partial<Facets>) => void;
  onToggle: (id: FacetId, value: string) => void;
}) {
  // Drawn clockwise from 12 o'clock, so the second grouping takes the right half and the first one
  // the left half, matching the icon columns on either side. The "vienen" slices meet at the top.
  const [left, right] = group.rows;
  const sideOn = facets[group.facet];
  const replyOn = facets.reply;
  const filtered = sideOn.length > 0 || replyOn.length > 0;
  // A slice or count is lit when it matches what is filtered: its grouping (or no grouping chosen)
  // and its reply (or no reply chosen). So choosing only "vienen" lights Fer + vienen and Maru + vienen.
  const isOn = (rowId: string, reply: "coming" | "waiting") =>
    filtered && (sideOn.length === 0 || sideOn.includes(rowId)) && (replyOn.length === 0 || replyOn.includes(reply));
  const colorOf = (rowId: string, reply: "coming" | "waiting") => {
    const base = DONUT_COLORS[rowId] ?? "#a1a1aa";
    return reply === "waiting" ? mixHex(base, "#ffffff", 0.45) : base;
  };
  const parts: (RingPart & { rowId: string; reply: "coming" | "waiting" })[] = (
    [
      [right, "coming"],
      [right, "waiting"],
      [left, "waiting"],
      [left, "coming"],
    ] as const
  )
    .map(([row, reply]) => ({
      key: `${row.id}:${reply}`,
      rowId: row.id,
      reply,
      label: `${row.label} · ${reply === "coming" ? "vienen" : "sin respuesta"}`,
      count: row[reply],
      heads: headsOf(row[reply]),
      color: colorOf(row.id, reply),
      on: isOn(row.id, reply),
    }))
    .filter((part) => part.heads > 0);
  // Clicking a count picks that grouping and that reply together; clicking it again clears both.
  const pick = (rowId: string, reply: "coming" | "waiting") => {
    const alone = sideOn.length === 1 && sideOn[0] === rowId && replyOn.length === 1 && replyOn[0] === reply;
    onSet(alone ? { [group.facet]: [], reply: [] } : { [group.facet]: [rowId], reply: [reply] });
  };
  const select = (key: string) => {
    const part = parts.find((item) => item.key === key);
    if (part) pick(part.rowId, part.reply);
  };
  const sideKey = (row: DonutRow) => {
    const color = DONUT_COLORS[row.id];
    const iconOn = sideOn.includes(row.id);
    const count = (reply: "coming" | "waiting") => {
      const on = isOn(row.id, reply);
      const label = reply === "coming" ? "vienen" : "sin respuesta";
      return (
        <button
          type="button"
          className={`admin-donut-btn admin-donut-count${reply === "waiting" ? " is-wait" : ""}${on ? " is-on" : ""}${filtered && !on ? " is-dim" : ""}`}
          style={{ color: reply === "waiting" ? mixHex(color, "#ffffff", 0.45) : color }}
          aria-pressed={on}
          title={`${row.label} · ${label}`}
          aria-label={`${row.label}, ${label}: ${formatHeads(row[reply])}. Filtrar la lista`}
          onClick={() => pick(row.id, reply)}
        >
          <StatusIcon kind={reply === "coming" ? "check" : "clock"} />
          <Heads count={row[reply]} />
        </button>
      );
    };
    return (
      <div key={row.id} className="admin-donut-key" role="group" aria-label={row.label} style={{ color }}>
        <button
          type="button"
          className={`admin-donut-btn${iconOn ? " is-on" : ""}${sideOn.length > 0 && !iconOn ? " is-dim" : ""}`}
          aria-pressed={iconOn}
          title={row.label}
          aria-label={`${row.label}: ${formatHeads(row.coming)} vienen, ${formatHeads(row.waiting)} sin respuesta. Filtrar la lista`}
          onClick={() => onToggle(group.facet, row.id)}
        >
          <PersonIcon kind={DONUT_ICON[row.id]} />
        </button>
        {count("coming")}
        {count("waiting")}
      </div>
    );
  };
  return (
    <section className="admin-donut-group" aria-label={group.title}>
      {sideKey(left)}
      <Ring title={group.title} parts={parts} filtered={filtered} onSelect={select} />
      {sideKey(right)}
    </section>
  );
}

function DonutsWidget({
  groups,
  facets,
  onSet,
  onToggle,
}: {
  groups: DonutGroup[];
  facets: Facets;
  onSet: (patch: Partial<Facets>) => void;
  onToggle: (id: FacetId, value: string) => void;
}) {
  return (
    <article className="admin-widget admin-donuts">
      <header>
        <span>Cuenta actual</span>
      </header>
      {groups.map((group) => (
        <Donut key={group.title} group={group} facets={facets} onSet={onSet} onToggle={onToggle} />
      ))}
    </article>
  );
}

type FilterOption = { value: string; label: string; dot?: string };
type FilterGroup = { id: FacetId; label: string; options: FilterOption[] };

const FILTER_GROUPS: FilterGroup[] = [
  { id: "invite", label: "Invitación", options: [{ value: "sent", label: "Enviada" }, { value: "unsent", label: "Sin enviar" }] },
  {
    id: "reply",
    label: "Respuesta",
    options: [
      { value: "coming", label: "Vienen" },
      { value: "promised", label: PROMISED_LABEL },
      { value: "waiting", label: "Sin respuesta" },
      { value: "declined", label: "No vienen" },
    ],
  },
  {
    id: "side",
    label: "Lista",
    options: [
      { value: "maru", label: "Maru", dot: DONUT_COLORS.maru },
      { value: "fer", label: "Fer", dot: DONUT_COLORS.fer },
      { value: "none", label: "Sin lista", dot: DONUT_COLORS.none },
    ],
  },
  {
    id: "kind",
    label: "Tipo",
    options: [
      { value: "familia", label: "Familia", dot: DONUT_COLORS.familia },
      { value: "amigos", label: "Amigos", dot: DONUT_COLORS.amigos },
      { value: "none", label: "Sin tipo", dot: DONUT_COLORS.none },
    ],
  },
  { id: "kids", label: "Niños", options: [{ value: "yes", label: "Con niños" }, { value: "no", label: "Sin niños" }] },
  {
    id: "hotel",
    label: "Hotel",
    options: [
      ...hotelOptions.map((hotel) => ({ value: hotel.id, label: hotel.name, dot: HOTEL_COLORS[hotel.id]?.ink })),
      { value: "none", label: "Sin hotel", dot: HOTEL_COLORS.none.ink },
    ],
  },
];

// The answer in the guest list: a small pill with just the icon and the arrow that opens a menu in
// the same style as the filters. Options that would lose something are shown greyed out, with why.
function ReplyMenu({
  row,
  value,
  busy,
  label,
  onChange,
}: {
  row: ReturnType<typeof buildDesk>[number];
  value: ReplyChoice;
  busy: boolean;
  label: string;
  onChange: (choice: ReplyChoice) => void;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState({ top: 0, left: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const allowed = replyChoiceAllowed(row);
  const current = REPLY_CHOICES.find((choice) => choice.id === value);

  useEffect(() => {
    if (!open) return;
    function close(event: Event) {
      const target = event.target as Node;
      if (pop.current?.contains(target) || trigger.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) {
      const width = 230;
      const height = 14 + REPLY_CHOICES.length * 44;
      setPlace({
        top: rect.bottom + 6 + height > window.innerHeight ? Math.max(8, rect.top - height - 6) : rect.bottom + 6,
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      });
    }
    setOpen(true);
  }

  function why(id: ReplyChoice) {
    if (allowed[id] || id === value) return "";
    return id === "coming" ? "Cuando llenen el RSVP" : "Se borra desde el panel";
  }

  const kind = (id: ReplyChoice) => (id === "coming" ? "check" : id === "promised" ? "chat" : id === "waiting" ? "clock" : "x");
  return (
    <span
      className="admin-reply-menu"
      style={{ "--pill-bg": REPLY_PILLS[value].bg, "--pill-ink": REPLY_PILLS[value].ink } as React.CSSProperties}
    >
      <button
        ref={trigger}
        type="button"
        className="admin-reply-pill"
        aria-label={`${label}: ${current?.label ?? ""}`}
        title={current?.label}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={busy}
        onClick={toggle}
      >
        <StatusIcon kind={kind(value)} />
        <svg viewBox="0 0 12 12" width="10" height="10" fill="none" aria-hidden="true">
          <path d="m2.5 4.5 3.5 3.5 3.5-3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <div ref={pop} className="admin-filter-pop admin-reply-pop" role="listbox" aria-label={label} style={{ top: place.top, left: place.left }}>
          {REPLY_CHOICES.map((choice) => {
            const hint = why(choice.id);
            const off = choice.id !== value && !allowed[choice.id];
            return (
              <button
                key={choice.id}
                type="button"
                role="option"
                aria-selected={choice.id === value}
                aria-disabled={off}
                disabled={off}
                className={choice.id === value ? "is-on" : ""}
                style={{ "--opt-ink": REPLY_PILLS[choice.id].ink, "--opt-bg": REPLY_PILLS[choice.id].bg } as React.CSSProperties}
                onClick={() => {
                  setOpen(false);
                  if (choice.id !== value) onChange(choice.id);
                }}
              >
                <i className="admin-reply-opt-icon" aria-hidden="true">
                  <StatusIcon kind={kind(choice.id)} />
                </i>
                <span className="admin-reply-opt-text">
                  <span className="admin-pop-label">{choice.label}</span>
                  {hint ? <small>{hint}</small> : null}
                </span>
                {choice.id === value ? (
                  <svg className="admin-reply-opt-check" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 8.5 6.5 12 13 4.5" />
                  </svg>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </span>
  );
}

// One filter: a button that opens a checklist. Several ticks mean "any of these".
function FilterMenu({
  group,
  selected,
  onToggle,
}: {
  group: FilterGroup;
  selected: string[];
  onToggle: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState({ top: 0, left: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function close(event: Event) {
      const target = event.target as Node;
      if (pop.current?.contains(target) || trigger.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) {
      const width = 250;
      const height = 14 + group.options.length * 34;
      setPlace({
        top: rect.bottom + 6 + height > window.innerHeight ? Math.max(8, rect.top - height - 6) : rect.bottom + 6,
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      });
    }
    setOpen(true);
  }

  const picked = group.options.filter((option) => selected.includes(option.value)).map((option) => option.label);
  const text = picked.length === 0 ? group.label : picked.length === 1 ? `${group.label}: ${picked[0]}` : `${group.label} · ${picked.length}`;
  return (
    <div className="admin-filter-item">
      <button
        ref={trigger}
        type="button"
        className={`admin-chip admin-chip-menu${picked.length ? " is-on" : ""}`}
        aria-label={`Filtro ${group.label}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggle}
      >
        <span>{text}</span>
        <svg viewBox="0 0 12 12" width="10" height="10" fill="none" aria-hidden="true">
          <path d="m2.5 4.5 3.5 3.5 3.5-3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <div ref={pop} className="admin-filter-pop" role="listbox" aria-label={group.label} aria-multiselectable="true" style={{ top: place.top, left: place.left }}>
          {group.options.map((option) => {
            const on = selected.includes(option.value);
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={on}
                className={on ? "is-on" : ""}
                onClick={() => onToggle(option.value)}
              >
                <span className="admin-pop-check" aria-hidden="true" />
                {option.dot ? <i className="admin-opt-dot" style={{ background: option.dot }} aria-hidden="true" /> : null}
                {option.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

// The filters card: four dropdowns in one row, and the chosen answers shown below as tags you can remove.
function FiltersCard({
  facets,
  shown,
  onToggle,
  onClear,
}: {
  facets: Facets;
  /** What the list shows right now (filters and search together). */
  shown: ReturnType<typeof buildDesk>;
  onToggle: (id: FacetId, value: string) => void;
  onClear: () => void;
}) {
  const active = facetCount(facets);
  const tags = FILTER_GROUPS.flatMap((group) =>
    group.options.filter((option) => facets[group.id].includes(option.value)).map((option) => ({ group, option })),
  );
  return (
    <article className="admin-widget admin-filter-card" aria-label="Filtros de la lista">
      <header>
        <span>Filtros</span>
        {active ? (
          <span className="admin-filter-result" role="status" aria-live="polite">
            <Heads count={memberHeadcount(shown)} />
            <span>personas</span>
            <i aria-hidden="true">·</i>
            <b>{shown.length}</b>
            <span>{shown.length === 1 ? "invitación" : "invitaciones"}</span>
          </span>
        ) : null}
        {active ? (
          <button type="button" className="admin-filter-clear" onClick={onClear}>
            Limpiar ({active})
          </button>
        ) : null}
      </header>
      <div className="admin-filter-rows">
        {FILTER_GROUPS.map((group) => (
          <FilterMenu key={group.id} group={group} selected={facets[group.id]} onToggle={(value) => onToggle(group.id, value)} />
        ))}
      </div>
      <div className="admin-filter-tags">
        {tags.length === 0 ? (
          <span className="admin-filter-hint">Elige uno o varios en cada filtro para acotar la lista.</span>
        ) : (
          tags.map(({ group, option }) => (
            <button
              key={`${group.id}-${option.value}`}
              type="button"
              className="admin-filter-tag"
              aria-label={`Quitar ${group.label}: ${option.label}`}
              onClick={() => onToggle(group.id, option.value)}
            >
              {option.dot ? <i className="admin-opt-dot" style={{ background: option.dot }} aria-hidden="true" /> : null}
              {option.label}
              <svg viewBox="0 0 12 12" width="9" height="9" fill="none" aria-hidden="true">
                <path d="m3 3 6 6M9 3 3 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          ))
        )}
      </div>
    </article>
  );
}

function HouseholdRows({
  row,
  readOnly,
  reminderBusy,
  onLogReminder,
  selected,
  inviteSent,
  inviteBusy,
  onToggleInvite,
  lodging,
  lodgingBusy,
  onLodging,
  replyValue,
  replyBusy,
  onReply,
  name,
  nameBusy,
  onRename,
  onSelect,
}: {
  row: ReturnType<typeof buildDesk>[number];
  readOnly: boolean;
  reminderBusy: boolean;
  onLogReminder: (day: string) => void;
  selected: boolean;
  inviteSent: boolean;
  inviteBusy: boolean;
  onToggleInvite: () => void;
  lodging: string;
  lodgingBusy: boolean;
  onLodging: (lodging: string) => void;
  replyValue: ReplyChoice;
  replyBusy: boolean;
  onReply: (choice: ReplyChoice) => void;
  name: string;
  nameBusy: boolean;
  onRename: (displayName: string) => Promise<void>;
  onSelect: () => void;
}) {
  const { household } = row;
  const guests = deskGuests(row);
  const span = guests.length;
  const columns = 14 - (readOnly ? 2 : 0) - (SHOW_REMINDER_COLUMN ? 0 : 1) + TOUR_COLUMNS.length + ACTIVITY_COLUMNS.length;
  const coming = Boolean(row.rsvp?.attending);
  const plan = coming ? planLabel(row.rsvp?.people ?? []) : "—";
  const bus = coming ? busLabel(row.rsvp?.people ?? []) : "—";
  const children = coming ? childrenLabel(row.rsvp?.children ?? []) : "—";
  const gifts = giftLabel(row.contributions);

  return (
    <>
      <tbody className={`admin-household${selected ? " is-selected" : ""}${household.side ? ` is-${household.side}` : ""}`}>
        {guests.map((guest, index) => {
          const person = rsvpPersonFor(row, guest.fullName);
          return (
            <tr key={guest.id}>
              <td>
                {index === 0 ? (
                  <span className="admin-sticker-row">
                    {readOnly ? (
                      <span className="admin-sticker">{name}</span>
                    ) : (
                      <NameSticker name={name} busy={nameBusy} onRename={onRename} />
                    )}
                    <GuestTags side={household.side} kind={household.kind} promised={row.promised} />
                  </span>
                ) : null}
                <button type="button" onClick={onSelect}>
                  <span className="admin-guest-name">
                    <b>{guest.fullName}</b>
                    {guest.ageGroup && guest.ageGroup !== "adult" ? (
                      <i className={`admin-age is-${guest.ageGroup}`}>{ageLabel(guest.ageGroup)}</i>
                    ) : null}
                  </span>
                </button>
              </td>
              {readOnly ? null : (
                <td className="admin-icon-cell">{guest.email ? <CopyEmail email={guest.email} /> : null}</td>
              )}
              <td className="admin-icon-cell">
                {guest.phone ? (
                  <span className="admin-tip-wrap">
                    <a
                      className="admin-icon-btn is-wa"
                      href={`https://wa.me/${guest.phone}`}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`WhatsApp de ${guest.fullName}: +${guest.phone}`}
                    >
                      <WhatsAppIcon />
                    </a>
                    <span className="admin-info-tip" role="tooltip">+{guest.phone}</span>
                  </span>
                ) : null}
              </td>
              {index === 0 ? (
                <>
                  <td className="admin-span" rowSpan={span}>
                    <button
                      type="button"
                      className={`admin-sent${inviteSent ? " is-on" : ""}`}
                      aria-pressed={inviteSent}
                      aria-label={inviteSent ? "Invitación enviada" : "Invitación sin enviar"}
                      title={inviteSent ? "Invitación enviada" : "Invitación sin enviar"}
                      disabled={inviteBusy || readOnly}
                      onClick={onToggleInvite}
                    >
                      <span />
                    </button>
                  </td>
                  {SHOW_REMINDER_COLUMN ? (
                  <td className="admin-span admin-reminder" rowSpan={span}>
                    {row.reply === "declined" ? (
                      // They already said they are not coming: nobody needs to chase them.
                      <span className="admin-reminder-na" role="img" aria-label="No aplica: respondieron que no vienen" title="No aplica: respondieron que no vienen" />
                    ) : (
                      <ReminderCell
                        at={household.lastReminderAt}
                        by={household.lastReminderBy}
                        busy={reminderBusy}
                        onLog={onLogReminder}
                      />
                    )}
                  </td>
                  ) : null}
                  <td className="admin-span admin-hotel-col" rowSpan={span}>
                    <span
                      className="admin-hotel-fit"
                      style={
                        {
                          "--pill-bg": (HOTEL_COLORS[lodging] ?? HOTEL_COLORS.none).bg,
                          "--pill-ink": (HOTEL_COLORS[lodging] ?? HOTEL_COLORS.none).ink,
                        } as React.CSSProperties
                      }
                    >
                      <span aria-hidden="true">{longestHotelLabel}</span>
                      <select
                        className="admin-hotel"
                        aria-label={`Hotel de ${household.displayName}`}
                        value={lodging}
                        disabled={lodgingBusy || readOnly}
                        onChange={(event) => onLodging(event.target.value)}
                      >
                        <option value="">Sin hotel</option>
                        {hotelOptions.map((hotel) => (
                          <option key={hotel.id} value={hotel.id}>
                            {hotel.name}
                          </option>
                        ))}
                      </select>
                      <svg className="admin-hotel-caret" viewBox="0 0 12 12" width="10" height="10" fill="none" aria-hidden="true">
                        <path d="M2.5 4.5 6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                  </td>
                </>
              ) : null}
              {index === 0 ? (
                <>
                  <td className="admin-span is-reply admin-reply-cell" rowSpan={span}>
                    {readOnly ? (
                      <span
                        className={`admin-reply-icon is-${row.promised ? "promised" : row.reply}`}
                        style={{ color: row.promised ? REPLY_COLORS.promised : row.reply === "waiting" ? "#8b8b94" : REPLY_COLORS[row.reply] }}
                        role="img"
                        aria-label={replyLabelOf(row)}
                        title={replyLabelOf(row)}
                      >
                        <StatusIcon kind={row.reply === "coming" ? "check" : row.promised ? "chat" : row.reply === "waiting" ? "clock" : "x"} />
                      </span>
                    ) : (
                      <ReplyMenu
                        row={row}
                        value={replyValue}
                        busy={replyBusy}
                        label={`Respuesta de ${household.displayName}`}
                        onChange={onReply}
                      />
                    )}
                  </td>
                  <td className="admin-span is-reply" rowSpan={span}>
                    {plan}
                  </td>
                  <td className="admin-span is-reply" rowSpan={span}>
                    {bus}
                  </td>
                </>
              ) : null}
              <td className="is-reply">{personFood(person)}</td>
              <td className="is-reply" title={personDiet(person)}>
                {personDiet(person)}
              </td>
              <td className="is-reply admin-ellipsis" title={guestNote(row, guest.fullName)}>
                {guestNote(row, guest.fullName)}
              </td>
              {index === 0 ? (
                <>
                  <td className="admin-span is-reply admin-ellipsis" rowSpan={span} title={children}>
                    {children}
                  </td>
                  {readOnly ? null : (
                    <td className="admin-span is-pay admin-ellipsis" rowSpan={span} title={gifts}>
                      {gifts}
                    </td>
                  )}
                  {TOUR_COLUMNS.map((tour) => {
                    const label = tourCell(row.tours, tour.id);
                    return (
                      <td key={tour.id} className="admin-span is-pay" rowSpan={span} title={label}>
                        {label}
                      </td>
                    );
                  })}
                  {ACTIVITY_COLUMNS.map((activity) => (
                    <td key={activity.id} className="admin-span is-activity" rowSpan={span}>
                      {activityCell(row.activities, activity.id)}
                    </td>
                  ))}
                </>
              ) : null}
            </tr>
          );
        })}
      </tbody>
      <tbody className="admin-household-gap" aria-hidden="true">
        <tr>
          <td colSpan={columns} />
        </tr>
      </tbody>
    </>
  );
}

/** yyyy-mm-dd in local time, the format a date input uses. */
function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function CalendarCheckIcon() {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
      <rect x="3" y="4.5" width="14" height="12.5" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3 8.5h14M7 2.75v3M13 2.75v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="m7.6 12.7 1.7 1.7 3.2-3.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// "hace 3 días · Fer" with a calendar button. The button opens a small pop-up with the date set
// to today; Registrar saves it. Nothing here can remove a reminder.
function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 20.5 5 16A8.5 8.5 0 1 1 8.2 19Z" />
      <path d="M9.2 8.6c.2 2.6 3 5.3 5.7 5.7l1.2-1.3-2-1-.9.6c-.9-.4-1.6-1.1-2-2l.6-.9-1-2Z" />
    </svg>
  );
}

function MailIcon({ done }: { done: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {done ? (
        <path d="M5 12.5 10 17.5 19 7" />
      ) : (
        <>
          <rect x="3" y="5.5" width="18" height="13" rx="2" />
          <path d="m4 7.5 8 6 8-6" />
        </>
      )}
    </svg>
  );
}

// An email icon: hover shows the address, a click copies it.
function CopyEmail({ email }: { email: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(email);
    } catch {
      const field = document.createElement("textarea");
      field.value = email;
      document.body.appendChild(field);
      field.select();
      document.execCommand("copy");
      field.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }
  return (
    <span className="admin-tip-wrap">
      <button type="button" className={`admin-icon-btn${copied ? " is-done" : ""}`} aria-label={`Copiar el email ${email}`} onClick={copy}>
        <MailIcon done={copied} />
      </button>
      <span className="admin-info-tip" role="tooltip">
        {copied ? "Copiado" : email}
      </span>
    </span>
  );
}

function ReminderCell({
  at,
  by,
  busy,
  onLog,
}: {
  at: string;
  by: string;
  busy: boolean;
  onLog: (day: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState("");
  const [place, setPlace] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const today = dayKey(new Date());

  useEffect(() => {
    if (!open) return;
    function close(event: Event) {
      const target = event.target as Node;
      if (pop.current?.contains(target) || trigger.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) {
      const width = 232;
      const below = rect.bottom + 8;
      setPlace({
        top: below + 150 > window.innerHeight ? Math.max(8, rect.top - 150 - 8) : below,
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      });
    }
    setDay(today);
    setOpen(true);
  }

  return (
    <div className="admin-reminder-line">
      <span className="admin-reminder-text">
        <span className={`admin-reminder-when${at ? "" : " is-empty"}`}>{reminderWhen(at)}</span>
        {at && by ? <span className="admin-reminder-by">{by}</span> : null}
      </span>
      <button
        ref={trigger}
        type="button"
        className={`admin-reminder-icon${open ? " is-open" : ""}`}
        aria-label="Registrar recordatorio"
        aria-expanded={open}
        title="Registrar recordatorio"
        disabled={busy}
        onClick={toggle}
      >
        <CalendarCheckIcon />
      </button>
      {open ? (
        <div ref={pop} className="admin-reminder-pop" role="dialog" aria-label="Registrar recordatorio" style={{ top: place.top, left: place.left }}>
          <label>
            <span>Fecha del recordatorio</span>
            <input type="date" value={day} max={today} autoFocus onChange={(event) => setDay(event.target.value)} />
          </label>
          <button
            type="button"
            className="admin-btn"
            disabled={!day}
            onClick={() => {
              setOpen(false);
              onLog(day);
            }}
          >
            Registrar
          </button>
        </div>
      ) : null}
    </div>
  );
}

function NameSticker({
  name,
  busy,
  onRename,
}: {
  name: string;
  busy: boolean;
  onRename: (displayName: string) => Promise<void>;
}) {
  const [value, setValue] = useState(name);
  const revert = useRef(false);

  useEffect(() => setValue(name), [name]);

  function commit() {
    const next = value.trim();
    if (!next || next === name.trim()) {
      setValue(name);
      return;
    }
    void onRename(next).catch(() => setValue(name));
  }

  return (
    <input
      className="admin-sticker"
      aria-label="Nombre en la invitación"
      value={value}
      disabled={busy}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        if (revert.current) {
          revert.current = false;
          setValue(name);
          return;
        }
        commit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          revert.current = true;
          setValue(name);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function GuestTags({
  side,
  kind,
  promised = false,
}: {
  side: "maru" | "fer" | null;
  kind: "familia" | "amigos" | null;
  promised?: boolean;
}) {
  if (!side && !kind && !promised) return null;
  return (
    <span className="admin-tags">
      {promised ? (
        <i className="is-promised" role="img" aria-label={PROMISED_LABEL} title={`${PROMISED_LABEL}. Falta el RSVP.`}>
          <StatusIcon kind="chat" />
        </i>
      ) : null}
      {side ? <i className={`is-${side}`}>{side === "maru" ? "Maru" : "Fer"}</i> : null}
      {kind ? <i className={`is-${kind}`}>{kind === "familia" ? "Familia" : "Amigos"}</i> : null}
    </span>
  );
}

function SettingsForm({
  settings,
  onSettings,
}: {
  settings: PaymentSettings;
  onSettings: (settings: PaymentSettings) => void;
}) {
  const [draft, setDraft] = useState(settings);
  const [saved, setSaved] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    await adminSaveSettings(draft);
    onSettings(draft);
    setSaved(true);
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)}>
      {(
        [
          ["clpName", "CLP nombre"],
          ["clpRut", "CLP RUT"],
          ["clpBank", "CLP banco"],
          ["clpAccountType", "CLP tipo"],
          ["clpAccountNumber", "CLP cuenta"],
          ["clpEmail", "CLP email"],
          ["interacName", "Interac nombre"],
          ["interacEmail", "Interac email"],
          ["zelleName", "Zelle nombre"],
          ["zelleContact", "Zelle contacto"],
          ["wiseEmail", "Wise email"],
        ] as const
      ).map(([key, label]) => (
        <label className="admin-field" key={key}>
          <span>{label}</span>
          <input value={draft[key]} onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))} />
        </label>
      ))}
      <label className="admin-check">
        <input
          type="checkbox"
          checked={draft.interacAutodeposit}
          onChange={(event) => setDraft((current) => ({ ...current, interacAutodeposit: event.target.checked }))}
        />
        <span>Interac autodeposit</span>
      </label>
      <label className="admin-field">
        <span>USD → CLP</span>
        <input
          type="number"
          value={draft.usdToClp}
          onChange={(event) => setDraft((current) => ({ ...current, usdToClp: Number(event.target.value) }))}
        />
      </label>
      <label className="admin-field">
        <span>USD → CAD</span>
        <input
          type="number"
          step="0.01"
          value={draft.usdToCad}
          onChange={(event) => setDraft((current) => ({ ...current, usdToCad: Number(event.target.value) }))}
        />
      </label>
      <button className="admin-btn" type="submit">
        Guardar datos
      </button>
      {saved ? <p className="admin-notice">Guardado</p> : null}
    </form>
  );
}
