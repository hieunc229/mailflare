"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { confirmDestructive } from "@mailflare/plugin-sdk/host/design-system";
import { useRouter, useSearchParams } from "next/navigation";
import type { DragEvent, PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import { AppToaster } from "@mailflare/plugin-sdk/host/components/app-toaster";
import { AlignLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Clock3, MapPin, Palette, Bell, Plus, Trash2, UsersRound, X } from "@mailflare/plugin-sdk/host/components/icons";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Button, Checkbox, Input, Radio, Select, Textarea } from "@mailflare/plugin-sdk/host/design-system";
import { RouteLoadingBarPortal } from "@mailflare/plugin-sdk/host/components/route-loading-bar-portal";
import { authFetch } from "@mailflare/plugin-sdk/host/lib/auth/client";
import { formatUserDate, getUserTimeZone, parseUserDateTimeLocal } from "@mailflare/plugin-sdk/host/lib/time/utils";
import { normalizeCalendarColor } from "@mailflare/plugin-sdk/host/lib/calendar/colors";
import { REMINDER_MINUTE_OPTIONS } from "@mailflare/plugin-sdk/host/lib/calendar/reminder-utils";
import { DEFAULT_REPEAT_DAYS, parseCalendarRepeatDays } from "@mailflare/plugin-sdk/host/lib/calendar/recurrence";
import { sameZonedDay } from "@mailflare/plugin-sdk/host/lib/calendar/repeat-fields";
import { DEFAULT_FOLDER_COLOR, FOLDER_COLOR_OPTIONS } from "@mailflare/plugin-sdk/host/lib/folders/colors";
import type { TranslationKey } from "@mailflare/plugin-sdk/host/lib/i18n/types";
import type { CalendarRepeat } from "@mailflare/plugin-sdk/host/lib/calendar/types";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { folderColorKeys } from "@mailflare/plugin-sdk/host/lib/folders/color-keys";
import { useSelectedMailbox } from "@mailflare/plugin-sdk/host/components/mailbox-provider";
import { useVisibleApps } from "@mailflare/plugin-sdk/host/plugins/use-visible-apps";
import { useSidebar } from "@mailflare/plugin-sdk/host/components/sidebar-state";
import { UpcomingSidebar } from "../upcoming-sidebar";
import { DayEvents } from "./day-events";
import { MonthGrid } from "./month-grid";
import { CalendarSubscribeDialog } from "./subscribe-dialog";
import { InviteResponseDialog } from "./invite-response-dialog";
import { newVideoRequestId, useVideoCallsReady, VideoCallToggle } from "./video-call";
import type { CalendarEvent, CalendarView, EventDragPreview, EventResizeEdge, EventResizeSession } from "./types";
import {
  addDays, addMonths, calendarAnchorDay, CALENDAR_END_HOUR, CALENDAR_HOUR_HEIGHT, CALENDAR_START_HOUR,
  currentTimePosition, isPendingInvite, dateKey, defaultCalendarStart, dropStartForPosition, EVENT_COLOR_CLASSES, eventEndAfterMinutes, eventPosition, expandCalendarEvents,
  formatEventRange, formatHour, formatLocalDateTime, toCalendarOverrides,
  monthGridDates, PAST_EVENT_COLOR_CLASSES, rescheduleCalendarOccurrence, resizeEventTimes, startOfDay, startOfMonth, startOfWeek, WEEKDAY_OPTIONS,
  type CalendarOccurrenceOverride, type CalendarOccurrenceResponse, type CalendarOverridesInput,
} from "./utils";
import clsx from "clsx";
import { DialogFrame } from "@mailflare/plugin-sdk/host/components/dialog-frame";

const eventBoxClass = "h-10 rounded-lg border border-transparent bg-surface-muted px-3 text-sm shadow-none hover:bg-surface-strong focus:border-blue-600 focus:bg-surface";
const eventFieldClass = "h-9 border-transparent bg-transparent px-2 shadow-none hover:bg-white/60 focus:border-blue-600 focus:bg-white focus:shadow-sm";
// The header slot is a node in the layout; it never changes once mounted, so there is nothing to subscribe to.
const subscribeToHeaderSlot = () => () => {};
const getHeaderSlot = () => document.getElementById("calendar-header-slot");
const getServerHeaderSlot = () => null;

export default function CalendarPage() {
  const { t } = useLanguage();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [eventsVersion, setEventsVersion] = useState(0);
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const [visibleDate, setVisibleDate] = useState(() => new Date());
  // Only a choice made in the view switcher is remembered; jumping into a day from the month grid is not.
  const [view, setView] = useState<CalendarView>(() => {
    try {
      const saved = window.localStorage.getItem("mailflare.calendar.view");
      if (saved === "month" || saved === "week" || saved === "day") return saved;
    } catch { /* storage can be blocked; the default view is fine */ }
    return "week";
  });
  const [pendingInvite, setPendingInvite] = useState<CalendarEvent | null>(null);
  function chooseView(next: CalendarView) {
    setView(next);
    try { window.localStorage.setItem("mailflare.calendar.view", next); } catch { /* not remembered */ }
  }
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  const [pickerMonth, setPickerMonth] = useState(() => new Date());
  const monthPickerRef = useRef<HTMLDivElement | null>(null);
  const monthPickerPopupRef = useRef<HTMLDivElement | null>(null);
  const [monthPickerPos, setMonthPickerPos] = useState<{ top: number; left: number } | null>(null);
  const openedEventFromUrl = useRef<string | null>(null);
  const headerTarget = useSyncExternalStore(subscribeToHeaderSlot, getHeaderSlot, getServerHeaderSlot);
  const [draggedEvent, setDraggedEvent] = useState<CalendarEvent | null>(null);
  const [resizingEvent, setResizingEvent] = useState<CalendarEvent | null>(null);
  const [dragPreview, setDragPreview] = useState<EventDragPreview | null>(null);
  const dragOffsetPixels = useRef(0);
  const resizeSession = useRef<EventResizeSession | null>(null);
  const [title, setTitle] = useState("");
  const [color, setColor] = useState<string>(DEFAULT_FOLDER_COLOR);
  const [repeat, setRepeat] = useState<CalendarRepeat>("none");
  const [repeatDays, setRepeatDays] = useState<number[]>(DEFAULT_REPEAT_DAYS);
  const [repeatInterval, setRepeatInterval] = useState(1);
  const [repeatWeekday, setRepeatWeekday] = useState<number | null>(null);
  const [repeatWeek, setRepeatWeek] = useState<number | null>(null);
  const [monthlyMode, setMonthlyMode] = useState<"day" | "weekday">("day");
  const [customRepeatOpen, setCustomRepeatOpen] = useState(false);
  const [endsMode, setEndsMode] = useState<"never" | "on" | "after">("never");
  const [endsOn, setEndsOn] = useState("");
  const [endsAfter, setEndsAfter] = useState(12);
  // Only a change made in the editor is sent; otherwise the stored end stays exactly as it was.
  const [endsTouched, setEndsTouched] = useState(false);
  const [customDraft, setCustomDraft] = useState<{ unit: "daily" | "weekly" | "monthly" | "yearly"; interval: number; mode: "day" | "weekday"; week: number; weekday: number; ends: "never" | "on" | "after"; endsOn: string; endsAfter: number }>({ unit: "weekly", interval: 1, mode: "day", week: 1, weekday: 1, ends: "never", endsOn: "", endsAfter: 12 });
  const [reminderMinutes, setReminderMinutes] = useState<number | null>(null);
  const videoReady = useVideoCallsReady();
  const [videoCall, setVideoCall] = useState(false);
  // One id per attempt to save a new event, kept across retries so a repeated save gives one event and one room.
  const videoRequestId = useRef<string | null>(null);
  const [occurrenceResponses, setOccurrenceResponses] = useState<Record<string, CalendarOccurrenceResponse[]>>({});
  const overridesRef = useRef<Map<string, CalendarOccurrenceOverride[]> | undefined>(undefined);
  const overridesFor = useCallback((event: CalendarEvent) => {
    const seriesId = event.id.includes("@") ? event.id.slice(0, event.id.lastIndexOf("@")) : event.id;
    return overridesRef.current?.get(seriesId) ?? overridesRef.current?.get(event.id);
  }, []);
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [durationOptionsOpen, setDurationOptionsOpen] = useState(false);
  const [allDay, setAllDay] = useState(false);
  const [adding, setAdding] = useState(false);
  const [closingEventEditor, setClosingEventEditor] = useState(false);
  const [guests, setGuests] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const guestReplies = (() => {
    try {
      const responses = JSON.parse(editing?.attendeeResponses || "{}") as Record<string, string>;
      return Object.entries(responses).map(([email, status]) => `${email} ${t(`calendar.guestResponse.${status}` as Parameters<typeof t>[0])}`).join(", ");
    } catch { return ""; }
  })();
  const occurrenceReplies = (() => {
    if (!editing) return "";
    const separator = editing.id.lastIndexOf("@");
    const seriesId = separator > 0 ? editing.id.slice(0, separator) : editing.id;
    const list = [...(occurrenceResponses[seriesId] ?? []), ...(separator < 0 ? [] : occurrenceResponses[editing.id] ?? [])];
    const occurrenceMs = separator > 0 ? Number(editing.id.slice(separator + 1)) : null;
    const relevant = occurrenceMs != null && Number.isSafeInteger(occurrenceMs) ? list.filter((item) => item.occurrenceMs === occurrenceMs) : list;
    if (!relevant.length) return "";
    return relevant.map((item) => {
      const day = formatUserDate(new Date(item.occurrenceMs), { month: "short", day: "numeric" });
      return `${day}: ${item.guest} ${t(`calendar.guestResponse.${item.status}` as Parameters<typeof t>[0])}`;
    }).join(", ");
  })();
  const [pendingAction, setPendingAction] = useState<"save" | string | null>(null);
  const router = useRouter();
  const eventFromUrl = useSearchParams().get("event");
  const { selectedMailbox } = useSelectedMailbox();
  // Invitations go out by mail, so with the Email app off the guest field is not offered (guests already on an event stay).
  const visibleApps = useVisibleApps();
  const canInvite = visibleApps === null || visibleApps.some((app) => app.id === "app-email");
  const { minimal: sidebarMinimal, mobile } = useSidebar();
  const minimal = sidebarMinimal || mobile;

  const now = new Date(currentTime);
  const todayTime = startOfDay(now).getTime();
  const today = useMemo(() => new Date(todayTime), [todayTime]);
  const weekStart = useMemo(() => startOfWeek(visibleDate), [visibleDate]);
  const days = useMemo(
    () => view === "day" ? [startOfDay(visibleDate)] : Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)),
    [view, visibleDate, weekStart],
  );
  const pickerDates = useMemo(() => monthGridDates(pickerMonth), [pickerMonth]);
  const previewEvent = useMemo(() => dragPreview && (draggedEvent || resizingEvent)
    ? {
      ...(draggedEvent || resizingEvent)!,
      startsAt: dragPreview.startsAt.toISOString(),
      endsAt: dragPreview.endsAt.toISOString(),
    }
    : null, [dragPreview, draggedEvent, resizingEvent]);
  const previewPosition = useMemo(() => dragPreview && previewEvent
    ? eventPosition(previewEvent, dragPreview.day)
    : null, [dragPreview, previewEvent]);

  useEffect(() => {
    const interval = window.setInterval(() => setCurrentTime(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!monthPickerOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!monthPickerRef.current?.contains(target) && !monthPickerPopupRef.current?.contains(target)) setMonthPickerOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMonthPickerOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [monthPickerOpen]);

  // Every refetch shows the loading bar until it settles.
  const [loadingFor, setLoadingFor] = useState({ today, visibleDate, view, eventsVersion, t });
  if (loadingFor.today !== today || loadingFor.visibleDate !== visibleDate || loadingFor.view !== view || loadingFor.eventsVersion !== eventsVersion || loadingFor.t !== t) {
    setLoadingFor({ today, visibleDate, view, eventsVersion, t });
    setLoading(true);
  }

  useEffect(() => {
    let active = true;
    const monthDates = view === "month" ? monthGridDates(visibleDate) : null;
    const start = new Date(Math.min(today.getTime(), weekStart.getTime(), startOfDay(visibleDate).getTime(), monthDates?.[0].getTime() ?? Infinity));
    const end = new Date(Math.max(addDays(today, 90).getTime(), addDays(weekStart, 7).getTime(), addDays(visibleDate, 1).getTime(), monthDates ? addDays(monthDates[41], 1).getTime() : 0));
    void authFetch(`/api/calendar/events?start=${start.toISOString()}&end=${end.toISOString()}`)
      .then((response) => {
        if (!response.ok) throw new Error(t("calendar.loadFailed"));
        return response.json() as Promise<{ events?: Parameters<typeof expandCalendarEvents>[0]; overrides?: CalendarOverridesInput; occurrenceResponses?: Record<string, CalendarOccurrenceResponse[]> }>;
      })
      .then((data) => {
        if (!active) return;
        const overrides = toCalendarOverrides(data.overrides);
        overridesRef.current = overrides;
        setOccurrenceResponses(data.occurrenceResponses ?? {});
        setEvents(expandCalendarEvents(data.events ?? [], start, end, overrides));
      })
      .catch(() => { if (active) toast.error(t("calendar.loadFailed")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [today, visibleDate, weekStart, view, eventsVersion, t]);

  useEffect(() => {
    if (!eventFromUrl) { openedEventFromUrl.current = null; return; }
    if (openedEventFromUrl.current === eventFromUrl) return;
    const event = events.find((item) => item.id === eventFromUrl);
    if (!event) return;
    openedEventFromUrl.current = eventFromUrl;
    editEvent(event);
    // Drop the param so picking the same event again re-opens it.
    router.replace("/calendar");
  }, [events, eventFromUrl]);

  function openNewEvent(day = visibleDate, startAt?: Date) {
    const start = startAt ? new Date(startAt) : defaultCalendarStart(day);
    setEditing(null);
    setTitle("");
    setColor(DEFAULT_FOLDER_COLOR);
    setRepeat("none");
    setRepeatDays(DEFAULT_REPEAT_DAYS);
    setRepeatInterval(1);
    setRepeatWeekday(null);
    setRepeatWeek(null);
    setMonthlyMode("day");
    setEndsMode("never");
    setEndsOn("");
    setEndsAfter(12);
    setEndsTouched(false);
    setReminderMinutes(null);
    setVideoCall(false);
    videoRequestId.current = null;
    setGuests("");
    setLocation("");
    setDescription("");
    setStartsAt(formatLocalDateTime(start));
    setEndsAt(formatLocalDateTime(new Date(start.getTime() + 60 * 60_000)));
    setAllDay(false);
    setDurationOptionsOpen(false);
    setClosingEventEditor(false);
    setAdding(true);
  }

  const dayKey = (value: string) => value.slice(0, 10);
  const shiftDay = (key: string, days: number) => new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)) + days)).toISOString().slice(0, 10);
  const daysBetween = (from: string, to: string) => Math.round((Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10))) - Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)))) / 86_400_000);
  /** The last day of an all-day event: its end is stored as midnight after it. */
  const allDayLastDay = endsAt ? shiftDay(dayKey(endsAt), -1) : "";
  function chooseAllDay(on: boolean) {
    setAllDay(on);
    const first = dayKey(startsAt);
    if (on) {
      const endKey = dayKey(endsAt);
      const last = endsAt.slice(11, 16) === "00:00" && endKey > first ? shiftDay(endKey, -1) : endKey < first ? first : endKey;
      setStartsAt(`${first}T00:00`);
      setEndsAt(`${shiftDay(last, 1)}T00:00`);
    } else {
      setStartsAt(`${first}T09:00`);
      setEndsAt(`${first}T10:00`);
    }
  }
  function chooseStartDate(value: string) {
    if (!value) return;
    if (allDay) {
      const last = allDayLastDay < value ? value : allDayLastDay;
      setStartsAt(`${value}T00:00`);
      setEndsAt(`${shiftDay(last, 1)}T00:00`);
      return;
    }
    // The end keeps its distance in days from the start, so moving the date moves the whole event.
    const offset = daysBetween(dayKey(startsAt), dayKey(endsAt));
    setStartsAt(`${value}T${startsAt.slice(11, 16)}`);
    setEndsAt(`${shiftDay(value, offset)}T${endsAt.slice(11, 16)}`);
  }
  const hasCustomShape = (repeat === "daily" || repeat === "weekly" || repeat === "monthly" || repeat === "yearly") && (repeatInterval > 1 || (repeat === "monthly" && monthlyMode === "weekday") || endsMode !== "never");
  const repeatSelectValue = hasCustomShape ? "__custom" : repeat;
  function chooseRepeat(value: string) {
    if (value === "__custom") {
      const anchor = parseUserDateTimeLocal(startsAt);
      const unit = repeat === "daily" || repeat === "weekly" || repeat === "monthly" || repeat === "yearly" ? repeat : "weekly";
      setCustomDraft({ unit, interval: unit === repeat ? repeatInterval : 1, mode: monthlyMode, week: repeatWeek ?? 1, weekday: repeatWeekday ?? (anchor ? anchor.getDay() : 1), ends: endsMode, endsOn: endsOn || (anchor ? formatLocalDateTime(addDays(anchor, 365)).slice(0, 10) : ""), endsAfter });
      setCustomRepeatOpen(true);
      return;
    }
    setRepeat(value as CalendarRepeat);
    if (value !== "custom") { setRepeatInterval(1); setMonthlyMode("day"); setEndsMode("never"); setEndsTouched(true); }
  }
  function applyCustomRepeat() {
    setRepeat(customDraft.unit);
    setRepeatInterval(Math.min(999, Math.max(1, customDraft.interval)));
    const nth = customDraft.unit === "monthly" && customDraft.mode === "weekday";
    setMonthlyMode(nth ? "weekday" : "day");
    if (nth) { setRepeatWeek(customDraft.week); setRepeatWeekday(customDraft.weekday); }
    setEndsMode(customDraft.ends);
    setEndsOn(customDraft.endsOn);
    setEndsAfter(Math.min(999, Math.max(1, customDraft.endsAfter)));
    setEndsTouched(true);
    setCustomRepeatOpen(false);
  }
  /** When the repeat stops (exclusive): undefined leaves a phone-made rule alone, null means it never stops, a bad choice is "invalid". */
  function repeatEnd(start: Date, end: Date, interval: number, week: number | null, weekday: number | null, anchorDay: number | null): Date | null | undefined | "invalid" {
    if (repeat === "custom") return undefined;
    if (repeat === "none") return null;
    if (!endsTouched) return undefined;
    if (endsMode === "never") return null;
    if (endsMode === "on") {
      const [year, month, day] = endsOn.split("-").map(Number);
      if (!year || !month || !day) return "invalid";
      const next = parseUserDateTimeLocal(`${new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10)}T00:00`);
      return next && next > start ? next : "invalid";
    }
    const count = Math.min(999, Math.max(1, endsAfter));
    const series = { ...(editing ?? {}), id: "ends-after", startsAt: start.toISOString(), endsAt: end.toISOString(), repeat, repeatDays: JSON.stringify(repeatDays), repeatInterval: interval, repeatWeekday: week == null ? null : weekday, repeatWeek: week, repeatAnchorDay: anchorDay, repeatUntil: null, rrule: null, excludedOccurrences: "[]", responseStatus: null } as unknown as CalendarEvent;
    const limit = new Date(start.getTime() + 400 * 366 * 86_400_000);
    const starts = expandCalendarEvents([series], start, limit).map((occurrence) => new Date(occurrence.startsAt));
    return starts.length >= count ? new Date(starts[count - 1].getTime() + 1) : null;
  }

  async function addEvent() {
    setPendingAction("save");
    try {
      const editedStart = editing && startsAt === formatLocalDateTime(new Date(editing.startsAt)) ? new Date(editing.startsAt) : parseUserDateTimeLocal(startsAt);
      const editedEnd = editing && endsAt === formatLocalDateTime(new Date(editing.endsAt)) ? new Date(editing.endsAt) : parseUserDateTimeLocal(endsAt);
      if (!editedStart || !editedEnd || editedEnd <= editedStart) { toast.error(t("calendar.invalidTimes")); return; }
      const movingToPast = Boolean(editing && editing.repeat !== "none" && editedStart.getTime() < Date.now() && editedStart.getTime() !== new Date(editing.startsAt).getTime());
      // A custom repeat that stays custom is edited as a whole series (it cannot be split), so the edit moves the series by the same amount.
      const keepsCustom = editing?.repeat === "custom" && repeat === "custom";
      const effectiveFrom = editing && editing.repeat !== "none" && !movingToPast && !keepsCustom ? new Date() : null;
      let savedStart = editedStart;
      let savedEnd = editedEnd;
      if (editing && keepsCustom && !movingToPast) {
        if (!sameZonedDay(editedStart, new Date(editing.startsAt), getUserTimeZone())) { toast.error(t("calendar.repeat.customDayLocked")); return; }
        const shift = editedStart.getTime() - new Date(editing.startsAt).getTime();
        const seriesStart = new Date(editing.seriesStartsAt ?? editing.startsAt).getTime();
        savedStart = new Date(seriesStart + shift);
        savedEnd = new Date(seriesStart + shift + editedEnd.getTime() - editedStart.getTime());
      }
      if (editing && effectiveFrom) {
        const next = rescheduleCalendarOccurrence(editing, editedStart, editedEnd, effectiveFrom, overridesFor(editing));
        if (!next) { toast.error(t("calendar.noFuture")); return; }
        savedStart = next.startsAt;
        savedEnd = next.endsAt;
      }
      const interval = Number.isInteger(repeatInterval) ? Math.min(999, Math.max(1, repeatInterval)) : 1;
      // Mirrors the server: nth-weekday fields are monthly-only and both-or-null.
      const weekday = repeat === "monthly" && monthlyMode === "weekday" ? repeatWeekday : null;
      const week = repeat === "monthly" && monthlyMode === "weekday" ? repeatWeek : null;
      if (repeat === "monthly" && monthlyMode === "weekday" && (weekday == null || week == null)) { toast.error(t("calendar.saveFailed")); return; }
      const repeatAnchorDay = editing?.repeat === "monthly" && startsAt.slice(0, 10) === formatLocalDateTime(new Date(editing.startsAt)).slice(0, 10)
        ? editing.repeatAnchorDay ?? calendarAnchorDay(editing, new Date(editing.seriesStartsAt ?? editing.startsAt))
        : calendarAnchorDay(editing, editedStart);
      const repeatUntil = repeatEnd(savedStart, savedEnd, interval, week, weekday, repeatAnchorDay);
      if (repeatUntil === "invalid") { toast.error(t("calendar.customRepeat.endInvalid")); return; }
      const response = await authFetch(editing ? `/api/calendar/events/${editing.id}` : "/api/calendar/events", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title, startsAt: savedStart.toISOString(), endsAt: savedEnd.toISOString(), color, allDay, repeat, repeatDays, repeatAnchorDay, repeatUntil: repeatUntil === undefined ? undefined : repeatUntil?.toISOString() ?? null, repeatInterval: interval, repeatWeekday: weekday, repeatWeek: week, reminderMinutes, effectiveFrom: effectiveFrom?.toISOString(), moveOccurrenceToPast: movingToPast, attendees: guests.split(","),
          timeZone: getUserTimeZone(),
          description,
          location,
          mailboxId: selectedMailbox?.id,
          from: selectedMailbox?.senderAddresses?.[0] ??
            (selectedMailbox ? `${selectedMailbox.localPart}@${selectedMailbox.hostname}` : ""),
          ...(!editing && videoReady && videoCall ? { videoCall: true, requestId: (videoRequestId.current ??= newVideoRequestId()) } : {}),
        }),
      });
      if (response.ok) {
        videoRequestId.current = null;
        const result = (await response.json().catch(() => ({}))) as { event?: { id: string }; inviteErrors?: string[]; meeting?: { status: string; invitationsHeld?: boolean } };
        if (result.inviteErrors?.length) toast.error(t("calendar.inviteFailed"));
        if (result.meeting?.status === "failed" && result.event) {
          const eventId = result.event.id;
          const from = selectedMailbox?.senderAddresses?.[0] ?? (selectedMailbox ? `${selectedMailbox.localPart}@${selectedMailbox.hostname}` : "");
          toast((toastItem) => (
            <span className="flex items-center gap-3 text-sm">
              {t("calendar.videoFailed")}
              <Button size="sm" onClick={async () => {
                toast.dismiss(toastItem.id);
                const retry = await authFetch(`/api/calendar/events/${eventId}/video`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from, mailboxId: selectedMailbox?.id }) }).catch(() => null);
                if (retry?.ok) setEventsVersion((version) => version + 1);
                else toast.error(t("calendar.videoFailed"));
              }}>{t("calendar.videoRetry")}</Button>
            </span>
          ), { duration: 15000 });
        }
        setEventsVersion((version) => version + 1);
        setClosingEventEditor(true);
      } else {
        const result = (await response.json()) as { error?: string };
        toast.error(result.error ?? t("calendar.saveFailed"));
      }
    } catch {
      toast.error(t("calendar.saveFailed"));
    } finally {
      setPendingAction(null);
    }
  }

  async function deleteEvent(id: string) {
    const recurring = editing && editing.repeat !== "none";
    if (!await confirmDestructive(recurring ? t("calendar.deleteFuture") : t("calendar.deleteEvent"))) return;
    setPendingAction(id);
    try {
      const effectiveFrom = recurring ? new Date().toISOString() : undefined;
      const from = selectedMailbox?.senderAddresses?.[0] ??
        (selectedMailbox ? `${selectedMailbox.localPart}@${selectedMailbox.hostname}` : "");
      const response = await authFetch(`/api/calendar/events/${id}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ effectiveFrom, from }) });
      if (response.ok) {
        setEventsVersion((version) => version + 1);
        setClosingEventEditor(true);
      } else {
        const result = (await response.json()) as { error?: string };
        toast.error(result.error ?? t("calendar.deleteFailed"));
      }
    } catch {
      toast.error(t("calendar.deleteFailed"));
    } finally {
      setPendingAction(null);
    }
  }

  function editEvent(event: CalendarEvent) {
    if (isPendingInvite(event)) { setPendingInvite(event); return; }
    setEditing(event);
    setTitle(event.title);
    setColor(normalizeCalendarColor(event.color));
    setRepeat(event.repeat);
    setReminderMinutes(event.reminderMinutes ?? null);
    setRepeatDays(event.repeat === "weekdays" ? parseCalendarRepeatDays(event.repeatDays) : DEFAULT_REPEAT_DAYS);
    setRepeatInterval(Number.isInteger(event.repeatInterval) && (event.repeatInterval as number) >= 1 && (event.repeatInterval as number) <= 999 ? event.repeatInterval as number : 1);
    const hasNth = event.repeat === "monthly" && event.repeatWeekday != null && event.repeatWeek != null;
    setMonthlyMode(hasNth ? "weekday" : "day");
    if (event.repeatUntil && event.repeat !== "custom") {
      setEndsMode("on");
      setEndsOn(formatLocalDateTime(new Date(new Date(event.repeatUntil).getTime() - 1)).slice(0, 10));
    } else {
      setEndsMode("never");
      setEndsOn("");
    }
    setEndsAfter(12);
    setEndsTouched(false);
    setRepeatWeekday(hasNth ? event.repeatWeekday ?? null : null);
    setRepeatWeek(hasNth ? event.repeatWeek ?? null : null);
    setLocation(event.location ?? "");
    setDescription(event.description ?? "");
    setStartsAt(formatLocalDateTime(new Date(event.startsAt)));
    setEndsAt(formatLocalDateTime(new Date(event.endsAt)));
    setAllDay(event.allDay === true);
    setDurationOptionsOpen(false);
    setGuests(JSON.parse(event.attendees || "[]").join(", "));
    setClosingEventEditor(false);
    setAdding(true);
  }

  async function saveEventTimes(event: CalendarEvent, startsAt: Date, endsAt: Date) {
    if (startsAt.getTime() === new Date(event.startsAt).getTime() && endsAt.getTime() === new Date(event.endsAt).getTime()) {
      setDraggedEvent(null);
      setResizingEvent(null);
      setDragPreview(null);
      return;
    }
    setPendingAction(event.id);
    // Non-recurring events move in place right away; the refetch below confirms.
    const previousEvents = event.repeat === "none" ? events : null;
    if (previousEvents) {
      setEvents((current) => current.map((item) => item.id === event.id ? { ...item, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() } : item));
    }
    let saved = false;
    try {
      const movingToPast = event.repeat !== "none" && startsAt.getTime() < Date.now();
      const effectiveFrom = event.repeat !== "none" && event.repeat !== "custom" && !movingToPast ? new Date() : null;
      let savedStart = startsAt;
      let savedEnd = endsAt;
      if (event.repeat === "custom" && !movingToPast) {
        // A custom repeat cannot be split, so dragging one occurrence moves the whole series by the same amount, within its day.
        if (!sameZonedDay(startsAt, new Date(event.startsAt), getUserTimeZone())) { toast.error(t("calendar.repeat.customDayLocked")); return; }
        const shift = startsAt.getTime() - new Date(event.startsAt).getTime();
        const seriesStart = new Date(event.seriesStartsAt ?? event.startsAt).getTime();
        savedStart = new Date(seriesStart + shift);
        savedEnd = new Date(seriesStart + shift + endsAt.getTime() - startsAt.getTime());
      }
      if (effectiveFrom) {
        const next = rescheduleCalendarOccurrence(event, startsAt, endsAt, effectiveFrom, overridesFor(event));
        if (!next) { toast.error(t("calendar.noFuture")); return; }
        savedStart = next.startsAt;
        savedEnd = next.endsAt;
      }
      const response = await authFetch(`/api/calendar/events/${event.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: event.title,
          description: event.description,
          location: event.location,
          attendees: JSON.parse(event.attendees || "[]"),
          color: event.color,
          repeat: event.repeat,
          repeatDays: parseCalendarRepeatDays(event.repeatDays),
          repeatInterval: event.repeatInterval ?? 1,
          repeatWeekday: event.repeatWeekday ?? null,
          repeatWeek: event.repeatWeek ?? null,
          timeZone: getUserTimeZone(),
          repeatAnchorDay: event.repeat === "monthly" && dateKey(startsAt) === dateKey(new Date(event.startsAt))
            ? event.repeatAnchorDay ?? calendarAnchorDay(event, new Date(event.seriesStartsAt ?? event.startsAt))
            : calendarAnchorDay(event, startsAt),
          effectiveFrom: effectiveFrom?.toISOString(),
          moveOccurrenceToPast: movingToPast,
          startsAt: savedStart.toISOString(),
          endsAt: savedEnd.toISOString(),
          from: selectedMailbox?.senderAddresses?.[0] ??
            (selectedMailbox ? `${selectedMailbox.localPart}@${selectedMailbox.hostname}` : ""),
        }),
      });
      if (!response.ok) {
        toast.error(t("calendar.updateTimeFailed"));
        return;
      }
      saved = true;
      setEventsVersion((version) => version + 1);
    } catch {
      toast.error(t("calendar.updateTimeFailed"));
    } finally {
      if (previousEvents && !saved) setEvents(previousEvents);
      setDraggedEvent(null);
      setResizingEvent(null);
      setDragPreview(null);
      setPendingAction(null);
    }
  }

  function moveEvent(event: CalendarEvent, day: Date, pixelsFromTop: number) {
    const startsAt = dropStartForPosition(day, pixelsFromTop);
    const endsAt = new Date(startsAt.getTime() + new Date(event.endsAt).getTime() - new Date(event.startsAt).getTime());
    void saveEventTimes(event, startsAt, endsAt);
  }

  function startResize(pointerEvent: ReactPointerEvent<HTMLButtonElement>, event: CalendarEvent, day: Date, edge: EventResizeEdge) {
    if (pendingAction !== null) return;
    const column = pointerEvent.currentTarget.parentElement;
    if (!column) return;
    pointerEvent.preventDefault();
    pointerEvent.stopPropagation();
    pointerEvent.currentTarget.setPointerCapture(pointerEvent.pointerId);
    resizeSession.current = { event, day, edge, columnTop: column.getBoundingClientRect().top, pointerY: pointerEvent.clientY, moved: false };
    setResizingEvent(event);
    setDragPreview({ eventId: event.id, day, startsAt: new Date(event.startsAt), endsAt: new Date(event.endsAt) });
  }

  function updateResize(pointerEvent: ReactPointerEvent<HTMLButtonElement>) {
    const session = resizeSession.current;
    if (!session) return;
    if (Math.abs(pointerEvent.clientY - session.pointerY) < 3) return;
    session.moved = true;
    const times = resizeEventTimes(session.event, session.day, session.edge, pointerEvent.clientY - session.columnTop);
    // Times snap to 15 minutes, so most pointer moves change nothing.
    setDragPreview((current) => current && current.startsAt.getTime() === times.startsAt.getTime() && current.endsAt.getTime() === times.endsAt.getTime()
      ? current
      : { eventId: session.event.id, day: session.day, startsAt: times.startsAt, endsAt: times.endsAt });
  }

  function finishResize(pointerEvent: ReactPointerEvent<HTMLButtonElement>) {
    const session = resizeSession.current;
    if (!session) return;
    pointerEvent.preventDefault();
    pointerEvent.stopPropagation();
    resizeSession.current = null;
    if (!session.moved) {
      setResizingEvent(null);
      setDragPreview(null);
      return;
    }
    const times = resizeEventTimes(session.event, session.day, session.edge, pointerEvent.clientY - session.columnTop);
    void saveEventTimes(session.event, times.startsAt, times.endsAt);
  }

  function cancelResize() {
    resizeSession.current = null;
    setResizingEvent(null);
    setDragPreview(null);
  }

  const handlers = useRef({ editEvent, startResize, updateResize, finishResize, cancelResize });
  handlers.current = { editEvent, startResize, updateResize, finishResize, cancelResize };
  const onEditEvent = useCallback((event: CalendarEvent) => handlers.current.editEvent(event), []);
  const onResizeStart = useCallback((pointerEvent: ReactPointerEvent<HTMLButtonElement>, event: CalendarEvent, day: Date, edge: EventResizeEdge) => handlers.current.startResize(pointerEvent, event, day, edge), []);
  const onResizeMove = useCallback((pointerEvent: ReactPointerEvent<HTMLButtonElement>) => handlers.current.updateResize(pointerEvent), []);
  const onResizeEnd = useCallback((pointerEvent: ReactPointerEvent<HTMLButtonElement>) => handlers.current.finishResize(pointerEvent), []);
  const onResizeCancel = useCallback(() => handlers.current.cancelResize(), []);
  const onEventDragStart = useCallback((dragEvent: DragEvent<HTMLButtonElement>, event: CalendarEvent) => {
    dragOffsetPixels.current = dragEvent.clientY - dragEvent.currentTarget.getBoundingClientRect().top;
    dragEvent.dataTransfer.setData("text/plain", event.id);
    dragEvent.dataTransfer.effectAllowed = "move";
    setDraggedEvent(event);
  }, []);
  const onEventDragEnd = useCallback(() => { setDraggedEvent(null); setDragPreview(null); }, []);
  const busy = pendingAction !== null;
  const activeEventId = draggedEvent?.id ?? resizingEvent?.id ?? null;

  return (
    <div className={clsx("flex h-full min-h-0 flex-col bg-[#f6f8fc] pl-3 max-md:pl-0 lg:flex-row transition-[gap] duration-200 ease-in-out motion-reduce:transition-none", minimal ? "gap-0" : "gap-3")}>
      <AppToaster />
      <h1 className="sr-only">{t("account.calendar")}</h1>
      {loading && <RouteLoadingBarPortal />}
      {headerTarget && createPortal(
        <div className="flex min-w-0 flex-1 items-center justify-between gap-3 ">
          <div className="flex shrink-0 items-center gap-2">
          <div ref={monthPickerRef} className="relative shrink-0">
            <button type="button" onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              setMonthPickerPos({ top: rect.bottom + 12, left: Math.max(12, Math.min(rect.left, window.innerWidth - 460)) });
              setPickerMonth(startOfMonth(visibleDate));
              setMonthPickerOpen((open) => !open);
            }} className="flex items-center gap-2 whitespace-nowrap text-sm font-medium text-neutral-700" aria-haspopup="dialog" aria-expanded={monthPickerOpen}>
              {formatUserDate(visibleDate, { month: "long", year: "numeric" })}
              <ChevronDown className="h-5 w-5 text-neutral-500" />
            </button>
            {monthPickerOpen && monthPickerPos && createPortal(
              <div ref={monthPickerPopupRef} role="dialog" aria-label={t("calendar.chooseDate")} style={monthPickerPos} className="fixed z-50 w-[448px] max-w-[calc(100vw-24px)] rounded-2xl bg-[#f7f9fc] p-5 shadow-xl ring-1 ring-neutral-200/70">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <h2 className="text-xl font-semibold text-neutral-900">
                    {formatUserDate(pickerMonth, { month: "long", year: "numeric" })}
                  </h2>
                  <div className="flex items-center gap-2">
                    <button type="button" aria-label={t("calendar.previousMonth")} onClick={() => setPickerMonth(addMonths(pickerMonth, -1))} className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-200/70">
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button type="button" aria-label={t("calendar.nextMonth")} onClick={() => setPickerMonth(addMonths(pickerMonth, 1))} className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-200/70">
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-7">
                  {([0, 1, 2, 3, 4, 5, 6] as const).map((weekday) => (
                    <span key={weekday} aria-label={t(`weekday.${weekday}`)} className="flex h-10 items-center justify-center text-sm font-medium text-neutral-500">{t(`weekday.${weekday}`).charAt(0).toUpperCase()}</span>
                  ))}
                  {pickerDates.map((day) => {
                    const selected = dateKey(day) === dateKey(visibleDate);
                    const isToday = dateKey(day) === dateKey(today);
                    const outsideMonth = dateKey(day).slice(0, 7) !== dateKey(pickerMonth).slice(0, 7);
                    return (
                      <button key={dateKey(day)} type="button" aria-label={formatUserDate(day, { weekday: "long", month: "long", day: "numeric", year: "numeric" })} aria-pressed={selected}
                        onClick={() => { setVisibleDate(day); setMonthPickerOpen(false); }}
                        className={clsx("mx-auto my-0.5 flex h-11 w-11 items-center justify-center rounded-full text-base font-medium hover:bg-neutral-200/80",
                          selected ? "bg-blue-600 text-white hover:bg-blue-600" : isToday ? "bg-neutral-200 text-neutral-900" : outsideMonth ? "text-neutral-500" : "text-neutral-900")}>
                        {formatUserDate(day, { day: "numeric" })}
                      </button>
                    );
                  })}
                </div>
              </div>,
              document.body,
            )}
          </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button type="button" aria-label={t(`calendar.previousView.${view}`)} onClick={() => setVisibleDate(view === "month" ? addMonths(visibleDate, -1) : addDays(visibleDate, view === "week" ? -7 : -1))} className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-neutral-600 hover:bg-neutral-50"><ChevronLeft className="h-5 w-5" /></button>
            <button type="button" aria-label={t(`calendar.nextView.${view}`)} onClick={() => setVisibleDate(view === "month" ? addMonths(visibleDate, 1) : addDays(visibleDate, view === "week" ? 7 : 1))} className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-neutral-600 hover:bg-neutral-50"><ChevronRight className="h-5 w-5" /></button>
            <button type="button" onClick={() => setVisibleDate(new Date())} className="h-10 rounded-full max-md:hidden bg-white px-4 text-sm font-medium text-neutral-700 hover:bg-neutral-50">{t("calendar.today")}</button>
            <div className="ml-1 flex items-center max-md:ml-0">
              <Button disabled={pendingAction !== null} onClick={() => openNewEvent()} className={clsx("h-10 rounded-l-full rounded-r-none bg-blue-600 pl-4 pr-3 text-white hover:bg-blue-500")}><Plus className="h-5 w-5" />{t("calendar.newEvent")}</Button>
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button type="button" aria-label={t("calendar.options")} className="flex h-10 w-9 items-center justify-center rounded-l-none rounded-r-full border-l border-white/40 bg-blue-600 text-white hover:bg-blue-500"><ChevronDown className="h-5 w-5" /></button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content align="end" sideOffset={4} className="z-[130] min-w-48 rounded-xl border border-neutral-200 bg-white p-1 text-sm shadow-xl">
                    <DropdownMenu.Item onSelect={() => setVisibleDate(new Date())} className="cursor-pointer rounded-lg px-3 py-2 text-neutral-700 outline-none data-[highlighted]:bg-neutral-100 md:hidden">{t("calendar.today")}</DropdownMenu.Item>
                    <DropdownMenu.Item onSelect={() => setSubscribeOpen(true)} className="cursor-pointer rounded-lg px-3 py-2 text-neutral-700 outline-none data-[highlighted]:bg-neutral-100">{t("calendar.subscribe")}</DropdownMenu.Item>
                    <DropdownMenu.Separator className="my-1 h-px bg-neutral-100" />
                    <DropdownMenu.Label className="px-3 pb-1 pt-2 text-xs font-medium text-neutral-500">{t("calendar.view")}</DropdownMenu.Label>
                    {(["month", "week", "day"] as const).map((option) => <DropdownMenu.Item key={option} onSelect={() => chooseView(option)} className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-neutral-700 outline-none data-[highlighted]:bg-neutral-100"><span className="flex h-4 w-4 shrink-0 items-center justify-center">{view === option && <Check className="h-4 w-4 text-blue-600" />}</span>{t(`calendar.${option}`)}</DropdownMenu.Item>)}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            </div>
          </div>
        </div>,
        headerTarget,
      )}
      <UpcomingSidebar events={events} onSelect={editEvent} />

      <section aria-busy={loading} className="min-h-0 min-w-0 flex-1 rounded-t-3xl bg-white flex flex-col overflow-hidden">
        <div className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain">
          {view === "month" ? (
            <MonthGrid month={visibleDate} today={today} events={events} currentTime={currentTime}
              onSelectDay={(day) => openNewEvent(day)} onOpenDay={(day) => { setVisibleDate(day); setView("day"); }} onEdit={onEditEvent} />
          ) : (
          <div className={clsx("w-full", view === "week" ? "min-w-190" : "min-w-90")}>
            <div className="sticky top-0 z-30 grid h-14 border-b border-neutral-200 bg-white" style={{ gridTemplateColumns: `64px repeat(${days.length}, minmax(0, 1fr))` }}>
              <div />
              {days.map((day) => (
                <div key={dateKey(day)} className={`border-l border-neutral-100 px-3 py-2 text-xs ${dateKey(day) === dateKey(today) ? "text-blue-700" : "text-neutral-700"}`}>
                  {formatUserDate(day, { weekday: "short" })}
                  <span className="text-2xl block font-medium">
                    {formatUserDate(day, { day: "numeric" })}
                  </span>
                </div>
              ))}
            </div>
          <div className="grid" style={{ gridTemplateColumns: `64px repeat(${days.length}, minmax(0, 1fr))`, height: (CALENDAR_END_HOUR - CALENDAR_START_HOUR) * CALENDAR_HOUR_HEIGHT }}>
            <div className="relative">
              {Array.from({ length: CALENDAR_END_HOUR - CALENDAR_START_HOUR }, (_, index) => (
                <span key={index} className={`absolute right-3 text-xs text-neutral-700 ${index === 0 ? "" : "-translate-y-1/2"}`} style={{ top: index * CALENDAR_HOUR_HEIGHT }}>{index % 2 == 0 ? null : formatHour(CALENDAR_START_HOUR + index)}</span>
              ))}
            </div>
            {days.map((day) => (
              <div key={dateKey(day)} className={"relative border-l border-neutral-100"}
                onDragOver={(event) => {
                  if (!draggedEvent) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  const start = dropStartForPosition(day, event.clientY - event.currentTarget.getBoundingClientRect().top - dragOffsetPixels.current);
                  const end = new Date(start.getTime() + new Date(draggedEvent.endsAt).getTime() - new Date(draggedEvent.startsAt).getTime());
                  setDragPreview((current) => current?.eventId === draggedEvent.id && dateKey(current.day) === dateKey(day) && current.startsAt.getTime() === start.getTime()
                    ? current : { eventId: draggedEvent.id, day, startsAt: start, endsAt: end });
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (draggedEvent) void moveEvent(draggedEvent, day, event.clientY - event.currentTarget.getBoundingClientRect().top - dragOffsetPixels.current);
                }}
                style={{ backgroundImage: "linear-gradient(to bottom, transparent calc(100% - 1px), var(--color-neutral-100) calc(100% - 1px))", backgroundSize: `100% ${CALENDAR_HOUR_HEIGHT}px` }}>
                <button type="button" aria-label={t("calendar.addEventOn", { date: formatUserDate(day, { dateStyle: "short" }) })} onClick={(event) => openNewEvent(day, dropStartForPosition(day, event.nativeEvent.offsetY))} className="absolute inset-0 z-0 cursor-crosshair" />
                <DayEvents day={day} events={events} currentTime={currentTime} busy={busy} activeEventId={activeEventId}
                  onEdit={onEditEvent} onDragStart={onEventDragStart} onDragEnd={onEventDragEnd}
                  onResizeStart={onResizeStart} onResizeMove={onResizeMove} onResizeEnd={onResizeEnd} onResizeCancel={onResizeCancel} />
                {dragPreview && previewEvent && previewPosition && dateKey(dragPreview.day) === dateKey(day) && (
                  <div className={`pointer-events-none absolute left-1 right-1 z-20 rounded-lg border-2 border-dashed border-white ${new Date(previewEvent.endsAt).getTime() <= currentTime ? PAST_EVENT_COLOR_CLASSES[normalizeCalendarColor(previewEvent.color)] : EVENT_COLOR_CLASSES[normalizeCalendarColor(previewEvent.color)]}`}
                    style={{ top: previewPosition.top, height: previewPosition.height }}>
                    <span className="absolute left-1 top-0 z-10 whitespace-nowrap rounded bg-neutral-900 px-1.5 py-0.5 text-[10px] font-medium text-white">
                      {formatEventRange(previewEvent)}
                    </span>
                    {previewPosition.height >= 50 && <span className="block truncate px-2 pt-6 text-[12px] font-semibold">{previewEvent.title}</span>}
                  </div>
                )}
                {dateKey(day) === dateKey(now) && (
                  <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 z-30" style={{ top: currentTimePosition(now) }}>
                    <div className="h-1 w-full bg-blue-600" />
                    <div className="absolute -left-2.5 -top-2 h-5 w-5 rounded-full bg-blue-600" />
                  </div>
                )}
              </div>
            ))}
          </div>
          </div>
          )}
        </div>
      </section>

      <CalendarSubscribeDialog open={subscribeOpen} onOpenChange={setSubscribeOpen} />
      <InviteResponseDialog event={pendingInvite} onClose={() => setPendingInvite(null)} onAnswered={() => setEventsVersion((version) => version + 1)} />

      {adding && createPortal(
        <div className={clsx("dialog-overlay fixed inset-0 z-[120] flex items-center justify-center bg-black/35 p-4 dark:bg-black/55", closingEventEditor && "pointer-events-none")} data-state={closingEventEditor ? "closed" : "open"}>
          <DialogFrame label={editing ? t("calendar.editEvent") : t("calendar.createEvent")} onClose={() => { if (pendingAction !== "save") setClosingEventEditor(true); }} className="dialog-content max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6" data-state={closingEventEditor ? "closed" : "open"}
            onAnimationEnd={(event) => {
              if (!closingEventEditor || event.target !== event.currentTarget) return;
              setAdding(false);
              setEditing(null);
              setClosingEventEditor(false);
            }}>
            <div className="flex items-start gap-3">
              <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder={t("calendar.addTitle")} aria-label={t("calendar.eventName")}
                className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-2xl font-medium text-neutral-900 outline-none placeholder:text-neutral-500 hover:bg-white/60 focus:border-blue-600 focus:bg-white" />
              <button type="button" aria-label={t("calendar.closeEditor")} disabled={pendingAction === "save"} onClick={() => setClosingEventEditor(true)} className="shrink-0 rounded-full p-1 text-neutral-600 hover:bg-neutral-200 disabled:opacity-50"><X className="h-5 w-5" /></button>
            </div>
            <div className="mt-4 space-y-2">
              <div className="grid grid-cols-[24px_minmax(0,1fr)] items-start gap-3">
                <Clock3 aria-hidden="true" className="mt-2 h-5 w-5 text-neutral-600" />
                <div className="min-w-0" onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setDurationOptionsOpen(false);
                }}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input type="date" value={dayKey(startsAt)} onChange={(event) => chooseStartDate(event.target.value)} aria-label={t("calendar.fromLabel")} className={clsx(eventBoxClass, "min-w-44 flex-1")} />
                    {allDay ? (
                      <>
                        <span aria-hidden="true" className="text-neutral-500">–</span>
                        <Input type="date" min={dayKey(startsAt)} value={allDayLastDay} onChange={(event) => { if (event.target.value && event.target.value >= dayKey(startsAt)) setEndsAt(`${shiftDay(event.target.value, 1)}T00:00`); }} aria-label={t("calendar.toLabel")} className={clsx(eventBoxClass, "min-w-44 flex-1")} />
                      </>
                    ) : (
                      <>
                        <Input type="time" value={startsAt.slice(11, 16)} onFocus={() => setDurationOptionsOpen(true)} onChange={(event) => { if (event.target.value) setStartsAt(`${dayKey(startsAt)}T${event.target.value}`); }} aria-label={t("calendar.fromLabel")} className={clsx(eventBoxClass, "min-w-28 flex-1")} />
                        <span aria-hidden="true" className="text-neutral-500">–</span>
                        <Input type="time" value={endsAt.slice(11, 16)} onFocus={() => setDurationOptionsOpen(true)} onChange={(event) => { if (event.target.value) setEndsAt(`${dayKey(endsAt)}T${event.target.value}`); }} aria-label={t("calendar.toLabel")} className={clsx(eventBoxClass, "min-w-28 flex-1")} />
                      </>
                    )}
                  </div>
                  <label className="flex w-fit items-center gap-3 px-2 pt-2 text-sm text-neutral-700">
                    <Checkbox checked={allDay} onChange={(event) => chooseAllDay(event.target.checked)} />
                    {t("calendar.allDay")}
                  </label>
                  {durationOptionsOpen && !allDay && <div className="flex flex-wrap gap-1 pt-1" aria-label={t("calendar.setDuration")}>
                    {([15, 30, 60, 1440] as const).map((minutes) => ({ minutes, label: t(`calendar.dur.${minutes}`) })).map((preset) => (
                      <Button key={preset.minutes} type="button" variant="ghost" disabled={!parseUserDateTimeLocal(startsAt)} onClick={() => { setEndsAt(eventEndAfterMinutes(startsAt, preset.minutes)); setDurationOptionsOpen(false); }} className="h-7 rounded-full px-2 text-xs text-neutral-600 hover:bg-neutral-100">
                        {preset.label}
                      </Button>
                    ))}
                  </div>}
                  <div className="w-fit min-w-64 max-w-full pt-2">
                    <Select value={repeatSelectValue} valuePrefix={repeatSelectValue === "none" ? undefined : `${t("calendar.repeat")} `} onChange={(event) => chooseRepeat(event.target.value)} aria-label={t("calendar.repeat")} containerClassName="contents"
                      className={eventBoxClass}>
                      <option value="none">{t("calendar.repeat.none")}</option>
                      <option value="daily">{t("calendar.repeat.daily")}</option>
                      <option value="weekly">{t("calendar.repeat.weekly")}</option>
                      <option value="monthly">{t("calendar.repeat.monthly")}</option>
                      <option value="yearly">{t("calendar.repeat.yearly")}</option>
                      <option value="weekdays">{t("calendar.repeat.weekdays")}</option>
                      {editing?.repeat === "custom" && <option value="custom">{t("calendar.repeat.custom")}</option>}
                      <option value="__custom">{t("calendar.repeat.customEdit")}</option>
                    </Select>
                  {repeat === "weekdays" && (
                    <div role="group" aria-label={t("calendar.repeatOnWeekdays")} className="flex flex-wrap gap-1.5 pt-2">
                      {WEEKDAY_OPTIONS.map((day) => (
                        <button key={day.value} type="button" aria-label={t("calendar.repeatOn", { day: t(`weekday.${day.value}` as TranslationKey) })} aria-pressed={repeatDays.includes(day.value)}
                          onClick={() => setRepeatDays((selected) => selected.includes(day.value) ? selected.filter((value) => value !== day.value) : [...selected, day.value].sort((a, b) => a - b))}
                          className={clsx("rounded-full px-2.5 py-1 text-xs font-medium", repeatDays.includes(day.value) ? "bg-blue-600 text-white" : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200")}>
                          {t(`calendar.weekdayShort.${day.value}` as TranslationKey)}
                        </button>
                      ))}
                    </div>
                  )}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-[24px_minmax(0,1fr)] items-start gap-3">
                <Bell aria-hidden="true" className="mt-2 h-5 w-5 text-neutral-600" />
                <div className="relative min-w-0">
                  <Select value={reminderMinutes ?? ""} containerClassName="contents" onChange={(event) => setReminderMinutes(event.target.value === "" ? null : Number(event.target.value))} aria-label={t("calendar.reminder")}
                    className={`${eventFieldClass} border text-sm`}>
                    <option value="">{t("calendar.reminder.none")}</option>
                    {REMINDER_MINUTE_OPTIONS.map((minutes) => (
                      <option key={minutes} value={minutes}>{t(`calendar.reminder.m${minutes}` as TranslationKey)}</option>
                    ))}
                  </Select>
                </div>
              </div>
              {!editing && videoReady && (
                <div className="grid grid-cols-[24px_minmax(0,1fr)] items-center gap-3">
                  <span aria-hidden="true" />
                  <VideoCallToggle checked={videoCall} onChange={setVideoCall} />
                </div>
              )}
              {canInvite && <div className="grid grid-cols-[24px_minmax(0,1fr)] items-center gap-3">
                <UsersRound aria-hidden="true" className="h-5 w-5 text-neutral-600" />
                <Input value={guests} onChange={(event) => setGuests(event.target.value)} placeholder={t("calendar.addGuests")} aria-label={t("calendar.guestsLabel")} className={eventFieldClass} />
                {guestReplies && <p className="mt-1 px-2 text-xs text-neutral-600">{t("calendar.guestResponses", { list: guestReplies })}</p>}
                {occurrenceReplies && <p className="mt-1 px-2 text-xs text-neutral-600">{t("calendar.occurrenceResponses", { list: occurrenceReplies })}</p>}
              </div>}
              <div className="grid grid-cols-[24px_minmax(0,1fr)] items-center gap-3">
                <MapPin aria-hidden="true" className="h-5 w-5 text-neutral-600" />
                <Input value={location} onChange={(event) => setLocation(event.target.value)} placeholder={t("calendar.addLocation")} aria-label={t("calendar.location")} className={eventFieldClass} />
              </div>
              <div className="grid grid-cols-[24px_minmax(0,1fr)] items-start gap-3">
                <AlignLeft aria-hidden="true" className="mt-2 h-5 w-5 text-neutral-600" />
                <Textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder={t("calendar.addDescription")} aria-label={t("calendar.description")} rows={Math.max(1, description.split("\n").length)} className={clsx("min-h-9 border-transparent bg-transparent px-2 py-2 shadow-none hover:bg-white/60 focus:min-h-24 focus:resize-y focus:border-blue-600 focus:bg-white focus-visible:ring-0", description ? "min-h-24 resize-y" : "resize-none")} />
              </div>
              <div className="grid grid-cols-[24px_minmax(0,1fr)] items-center gap-3">
                <Palette aria-hidden="true" className="h-5 w-5 text-neutral-600" />
                <div role="radiogroup" aria-label={t("calendar.eventColor")} className="flex flex-wrap items-center gap-1.5 px-2">
                  {FOLDER_COLOR_OPTIONS.map((option) => (
                    <button key={option.value} type="button" role="radio" aria-label={t(folderColorKeys[option.value])} title={t(folderColorKeys[option.value])} aria-checked={color === option.value} onClick={() => setColor(option.value)}
                      className={`h-7 w-7 rounded-full border-2 transition-transform hover:scale-110 ${color === option.value ? "border-neutral-900 ring-2 ring-neutral-300 ring-offset-2" : "border-transparent"}`}
                      style={{ backgroundColor: option.value }} />
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-[24px_minmax(0,1fr)] gap-3 pt-6">
                <div />
                <div className="flex justify-between gap-2">
                  <div>{editing && <Button variant="ghost" disabled={pendingAction !== null} onClick={() => void deleteEvent(editing.id)} className="px-2 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" />{t("common.delete")}</Button>}</div>
                  <Button onClick={() => void addEvent()} disabled={!title.trim() || !parseUserDateTimeLocal(startsAt) || !parseUserDateTimeLocal(endsAt) || parseUserDateTimeLocal(endsAt)! <= parseUserDateTimeLocal(startsAt)! || (repeat === "weekdays" && repeatDays.length === 0) || (repeat === "monthly" && monthlyMode === "weekday" && (repeatWeekday == null || repeatWeek == null)) || pendingAction === "save"} className="rounded-full bg-blue-600 px-6 text-white hover:bg-blue-700">
                    {pendingAction === "save" ? t("common.saving") : t("settings.autoReply.save")}
                  </Button>
                </div>
              </div>
            </div>
          </DialogFrame>
        </div>,
        document.body,
      )}

      {adding && customRepeatOpen && createPortal(
        <div className="dialog-overlay fixed inset-0 z-[130] flex items-center justify-center bg-black/35 p-4 dark:bg-black/55">
          <DialogFrame label={t("calendar.customRepeat.title")} onClose={() => setCustomRepeatOpen(false)} className="dialog-content w-full max-w-sm rounded-3xl bg-white p-6 shadow-xl">
            <h2 className="text-xl font-medium text-neutral-900">{t("calendar.customRepeat.title")}</h2>
            <div className="mt-5 space-y-4">
              <div className="flex items-center gap-2 text-sm text-neutral-700">
                <span>{t("calendar.repeatInterval")}</span>
                <Input type="number" min={1} max={999} value={customDraft.interval} onChange={(event) => {
                  const next = Number(event.target.value);
                  setCustomDraft((draft) => ({ ...draft, interval: Number.isInteger(next) ? Math.min(999, Math.max(1, next)) : 1 }));
                }} aria-label={t("calendar.repeatInterval")} className="h-9 w-20 px-2 text-sm" />
                <Select value={customDraft.unit} onChange={(event) => setCustomDraft((draft) => ({ ...draft, unit: event.target.value as typeof draft.unit }))} aria-label={t("calendar.customRepeat.unit")} containerClassName="contents"
                  className="h-9 rounded-md border border-neutral-200 bg-white px-2 text-sm">
                  {(["daily", "weekly", "monthly", "yearly"] as const).map((unit) => <option key={unit} value={unit}>{t(`calendar.intervalUnit.${unit}` as TranslationKey)}</option>)}
                </Select>
              </div>
              {customDraft.unit === "monthly" && (
                <div className="flex flex-wrap items-center gap-2 text-sm text-neutral-700">
                  <Select value={customDraft.mode} onChange={(event) => setCustomDraft((draft) => ({ ...draft, mode: event.target.value as "day" | "weekday" }))} aria-label={t("calendar.repeat")} containerClassName="contents"
                    className="h-9 rounded-md border border-neutral-200 bg-white px-2 text-sm">
                    <option value="day">{t("calendar.monthlyMode.day")}</option>
                    <option value="weekday">{t("calendar.monthlyMode.weekday")}</option>
                  </Select>
                  {customDraft.mode === "weekday" && (
                    <>
                      <Select value={customDraft.week} onChange={(event) => setCustomDraft((draft) => ({ ...draft, week: Number(event.target.value) }))} aria-label={t("calendar.repeatWeek")} containerClassName="contents"
                        className="h-9 rounded-md border border-neutral-200 bg-white px-2 text-sm">
                        {[1, 2, 3, 4, 5].map((week) => <option key={week} value={week}>{t(`calendar.repeatWeek.${week}` as TranslationKey)}</option>)}
                        <option value={-1}>{t("calendar.repeatWeek.last")}</option>
                      </Select>
                      <Select value={customDraft.weekday} onChange={(event) => setCustomDraft((draft) => ({ ...draft, weekday: Number(event.target.value) }))} aria-label={t("calendar.repeatWeekday")} containerClassName="contents"
                        className="h-9 rounded-md border border-neutral-200 bg-white px-2 text-sm">
                        {WEEKDAY_OPTIONS.map((day) => <option key={day.value} value={day.value}>{t(`weekday.${day.value}` as TranslationKey)}</option>)}
                      </Select>
                    </>
                  )}
                </div>
              )}
              <fieldset className="space-y-2 text-sm text-neutral-700">
                <legend className="mb-2">{t("calendar.customRepeat.ends")}</legend>
                <label className="flex items-center gap-3">
                  <Radio name="repeat-ends" checked={customDraft.ends === "never"} onChange={() => setCustomDraft((draft) => ({ ...draft, ends: "never" }))} />
                  {t("calendar.customRepeat.never")}
                </label>
                <label className="flex items-center gap-3">
                  <Radio name="repeat-ends" checked={customDraft.ends === "on"} onChange={() => setCustomDraft((draft) => ({ ...draft, ends: "on" }))} />
                  <span className="w-12">{t("calendar.customRepeat.on")}</span>
                  <Input type="date" value={customDraft.endsOn} disabled={customDraft.ends !== "on"} onChange={(event) => setCustomDraft((draft) => ({ ...draft, endsOn: event.target.value }))} aria-label={t("calendar.customRepeat.on")} className="h-9 w-40 px-2 text-sm" />
                </label>
                <label className="flex items-center gap-3">
                  <Radio name="repeat-ends" checked={customDraft.ends === "after"} onChange={() => setCustomDraft((draft) => ({ ...draft, ends: "after" }))} />
                  <span className="w-12">{t("calendar.customRepeat.after")}</span>
                  <Input type="number" min={1} max={999} value={customDraft.endsAfter} disabled={customDraft.ends !== "after"} onChange={(event) => {
                    const next = Number(event.target.value);
                    setCustomDraft((draft) => ({ ...draft, endsAfter: Number.isInteger(next) ? Math.min(999, Math.max(1, next)) : 1 }));
                  }} aria-label={t("calendar.customRepeat.after")} className="h-9 w-20 px-2 text-sm" />
                  <span>{t("calendar.customRepeat.occurrences")}</span>
                </label>
              </fieldset>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setCustomRepeatOpen(false)}>{t("common.cancel")}</Button>
              <Button type="button" onClick={applyCustomRepeat}>{t("common.done")}</Button>
            </div>
          </DialogFrame>
        </div>,
        document.body,
      )}

    </div>
  );
}
