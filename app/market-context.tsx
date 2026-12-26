"use client";

import { useEffect, useState } from "react";
import type { Segment } from "../lib/market";
import {
  calendarFor,
  calendarCoverage,
  exchangeName,
  sessionDescription,
} from "../lib/market-context";

export type EventItem = {
  id: string;
  title: string;
  date: string;
  source: string;
  url: string;
};
const STORE = "stockview.market-context.events.v1";
const istDate = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

export default function MarketContext({
  segment,
  onEvents,
  user,
}: {
  segment: Segment;
  user: string;
  onEvents: (events: EventItem[]) => void;
}) {
  const store = STORE + "." + user;
  const [today, setToday] = useState("");
  const [events, setEvents] = useState<EventItem[]>([]);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [source, setSource] = useState("");
  const [url, setUrl] = useState("");
  useEffect(() => {
    setToday(istDate());
    try {
      setEvents(JSON.parse(localStorage.getItem(store) ?? "[]"));
    } catch {
      setEvents([]);
    }
  }, [store]);
  useEffect(() => onEvents(events), [events, onEvents]);
  const save = (next: EventItem[]) => {
    setEvents(next);
    localStorage.setItem(store, JSON.stringify(next));
  };
  const holidays = calendarFor(segment);
  const todayHoliday = holidays?.find((h) => h.date === today);
  const weekday = today ? new Date(today + "T12:00:00+05:30").getDay() : -1;
  const regularHours =
    segment === "MCXFO" ? "09:00 IST morning open" : "09:15 IST regular open";
  const status = !today
    ? "Checking session…"
    : !holidays
      ? "Exchange calendar unavailable"
      : !calendarCoverage(today)
        ? "Holiday coverage ends 31 Dec 2026"
        : todayHoliday
          ? `${todayHoliday.name} · ${segment === "MCXFO" ? `Morning ${todayHoliday.morning}, evening ${todayHoliday.evening}` : "Closed"}`
          : weekday === 0 || weekday === 6
            ? "Weekend · closed"
            : "Regular session day · verify live status";
  const upcoming = holidays?.filter((h) => h.date >= today).slice(0, 5) ?? [];
  return (
    <section className="market-context" aria-label="Market context">
      <header>
        <strong>{exchangeName(segment)} market context</strong>
        <span>{status}</span>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Hide details" : "Calendar and events"}
        </button>
      </header>
      {open && (
        <div className="market-context-body">
          <p>
            {holidays
              ? sessionDescription(segment)
              : "No verified holiday calendar is configured for this segment. Check the exchange notice before relying on a session date."}
          </p>
          {holidays && (
            <p>
              {"Holiday list coverage is 1 Jan–31 Dec 2026. The date list is an exchange calendar reference, not confirmation of live session status. " +
                regularHours +
                "."}
            </p>
          )}
          {upcoming.length ? (
            <ul>
              {upcoming.map((h) => (
                <li key={h.date}>
                  <time dateTime={h.date}>{h.date}</time> · {h.name}
                  {segment === "MCXFO"
                    ? ` · morning ${h.morning}, evening ${h.evening}`
                    : " · closed"}
                </li>
              ))}
            </ul>
          ) : (
            holidays && <p>No upcoming holidays in this calendar.</p>
          )}
          <p>
            Source ·{" "}
            {segment === "MCXFO" ? (
              <a
                href="https://www.mcxindia.com/market-operations/trading-surveillance/trading-holidays"
                target="_blank"
                rel="noreferrer"
              >
                MCX trading holidays and sessions
              </a>
            ) : segment === "NSEFO" ? (
              <a
                href="https://archives.nseindia.com/content/circulars/FAOP71777.pdf"
                target="_blank"
                rel="noreferrer"
              >
                NSE derivatives 2026 calendar
              </a>
            ) : holidays ? (
              <a
                href="https://archives.nseindia.com/content/circulars/CMTR71775.pdf"
                target="_blank"
                rel="noreferrer"
              >
                NSE Capital Market 2026 calendar
              </a>
            ) : (
              <a
                href="https://www.bseindia.com/markets/MarketInfo/DispNewNoticesCirculars.aspx"
                target="_blank"
                rel="noreferrer"
              >
                Exchange notices
              </a>
            )}
            .
          </p>
          <details>
            <summary>My events and news links</summary>
            <p>
              Entries are saved in this browser. Add the publication time and
              source so the event can be checked. No news feed is connected.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (
                  !title.trim() ||
                  !date ||
                  !source.trim() ||
                  !/^https?:\/\//.test(url)
                )
                  return;
                save([
                  ...events,
                  {
                    id: crypto.randomUUID(),
                    title: title.trim(),
                    date,
                    source: source.trim(),
                    url,
                  },
                ]);
                setTitle("");
                setDate("");
                setSource("");
                setUrl("");
              }}
            >
              <label>
                Event title
                <input
                  aria-label="Event title"
                  placeholder="Event or news title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </label>
              <label>
                Published (local time)
                <input
                  aria-label="Published time in browser local time"
                  type="datetime-local"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                />
              </label>
              <label>
                Source
                <input
                  aria-label="Event source name"
                  placeholder="Source name"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  required
                />
              </label>
              <label>
                Link
                <input
                  aria-label="Event source URL"
                  type="url"
                  placeholder="https:// source link"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  required
                />
              </label>
              <button type="submit">Add event</button>
            </form>
            <ul>
              {events.map((event) => (
                <li key={event.id}>
                  <time>{event.date} local</time> ·{" "}
                  <a
                    href={
                      /^https?:\/\//.test(event.url) ? event.url : undefined
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    {event.title}
                  </a>{" "}
                  · {event.source}
                  <button
                    type="button"
                    onClick={() =>
                      save(events.filter((e) => e.id !== event.id))
                    }
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </section>
  );
}
