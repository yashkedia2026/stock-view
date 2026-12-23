import type { Segment } from "./market";

export type MarketHoliday = {
  date: string;
  name: string;
  morning?: "Open" | "Closed";
  evening?: "Open" | "Closed";
};
const NSE_2026: MarketHoliday[] = [
  ["2026-01-26", "Republic Day"],
  ["2026-03-03", "Holi"],
  ["2026-03-26", "Shri Ram Navami"],
  ["2026-03-31", "Shri Mahavir Jayanti"],
  ["2026-04-03", "Good Friday"],
  ["2026-04-14", "Dr. Baba Saheb Ambedkar Jayanti"],
  ["2026-05-01", "Maharashtra Day"],
  ["2026-05-28", "Bakri Id"],
  ["2026-06-26", "Muharram"],
  ["2026-09-14", "Ganesh Chaturthi"],
  ["2026-10-02", "Mahatma Gandhi Jayanti"],
  ["2026-10-20", "Dussehra"],
  ["2026-11-10", "Diwali-Balipratipada"],
  ["2026-11-24", "Prakash Gurpurb Sri Guru Nanak Dev"],
  ["2026-12-25", "Christmas"],
].map(([date, name]) => ({ date, name }));
const MCX_2026: MarketHoliday[] = [
  {
    date: "2026-01-01",
    name: "New Year Day",
    morning: "Open",
    evening: "Closed",
  },
  {
    date: "2026-01-26",
    name: "Republic Day",
    morning: "Closed",
    evening: "Closed",
  },
  { date: "2026-03-03", name: "Holi", morning: "Closed", evening: "Open" },
  {
    date: "2026-03-26",
    name: "Shri Ram Navmi",
    morning: "Closed",
    evening: "Open",
  },
  {
    date: "2026-03-31",
    name: "Shri Mahavir Jayanti",
    morning: "Closed",
    evening: "Open",
  },
  {
    date: "2026-04-03",
    name: "Good Friday",
    morning: "Closed",
    evening: "Closed",
  },
  {
    date: "2026-04-14",
    name: "Dr. Baba Saheb Ambedkar Jayanti",
    morning: "Closed",
    evening: "Open",
  },
  {
    date: "2026-05-01",
    name: "Maharashtra Day",
    morning: "Closed",
    evening: "Open",
  },
  { date: "2026-05-28", name: "Bakri Id", morning: "Closed", evening: "Open" },
  { date: "2026-06-26", name: "Moharram", morning: "Closed", evening: "Open" },
  {
    date: "2026-09-14",
    name: "Ganesh Chaturthi",
    morning: "Closed",
    evening: "Open",
  },
  {
    date: "2026-10-02",
    name: "Mahatma Gandhi Jayanti",
    morning: "Closed",
    evening: "Closed",
  },
  { date: "2026-10-20", name: "Dassera", morning: "Closed", evening: "Open" },
  {
    date: "2026-11-10",
    name: "Diwali-Balipratipada",
    morning: "Closed",
    evening: "Open",
  },
  {
    date: "2026-11-24",
    name: "Guru Nanak Jayanti",
    morning: "Closed",
    evening: "Open",
  },
  {
    date: "2026-12-25",
    name: "Christmas",
    morning: "Closed",
    evening: "Closed",
  },
];

export function calendarFor(segment: Segment) {
  if (segment === "MCXFO") return MCX_2026;
  if (segment === "NSECM" || segment === "NSEFO") return NSE_2026;
  return undefined;
}
export function exchangeName(segment: Segment) {
  return segment.startsWith("MCX")
    ? "MCX"
    : segment.startsWith("BSE")
      ? "BSE"
      : "NSE";
}
export function calendarCoverage(date: string) {
  return date >= "2026-01-01" && date <= "2026-12-31";
}
export function sessionDescription(segment: Segment) {
  return segment === "MCXFO"
    ? "MCX standard sessions are 09:00–17:00 and 17:00–23:30/23:55 IST. Evening close depends on commodity and US daylight saving. Agriculture products may close earlier."
    : "Regular cash and derivatives session is generally 09:15–15:30 IST. Some index derivatives have a 15:45 close, and expiry or special sessions can differ.";
}
