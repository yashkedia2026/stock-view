import {
  aggregate,
  day,
  intervals,
  nowIST,
  periodStart,
  startDay,
  type Bar,
  type Instrument,
  type Interval,
  type Kind,
  type Quote,
  type Segment,
  type Workspace,
} from "./market";

const samples: [string, string, number, number, Segment?, Kind?, number?][] = [
  ["RELIANCE", "Reliance Industries", 1468.35, 1.84],
  ["TCS", "Tata Consultancy Services", 3472.8, -0.62],
  ["HDFCBANK", "HDFC Bank", 978.6, 0.94],
  ["INFY", "Infosys", 1582.15, 1.27],
  ["ICICIBANK", "ICICI Bank", 1394.75, -1.08],
  ["SBIN", "State Bank of India", 925.2, 0.57],
  ["BHARTIARTL", "Bharti Airtel", 1987.4, 2.36],
  ["NIFTY", "Nifty 50", 25745.6, 0.72, "NSEFO", "FUT"],
  ["GOLD", "Gold", 125680, 0.43, "MCXFO", "FUT"],
  ["CRUDEOIL", "Crude Oil", 7340, -1.19, "MCXFO", "FUT"],
  ["NIFTY", "Nifty 50", 151.2, 4.08, "NSEFO", "CE", 25700],
  ["TATAMOTORS", "Tata Motors", 702.45, -0.54],
  ["LT", "Larsen & Toubro", 3581.9, 0.67],
  ["RELIANCE", "Reliance Industries", 1473.4, 1.69, "NSEFO", "FUT"],
  ["BANKNIFTY", "Bank Nifty", 56304.3, 0.52, "NSEFO", "FUT"],
  ["SILVER", "Silver", 161481, 0.26, "MCXFO", "FUT"],
  ["NIFTY", "Nifty 50", 123.95, -5.58, "NSEFO", "PE", 25700],
  ["GOLD", "Gold", 1780, 3.4, "MCXFO", "CE", 125000],
  ["GOLD", "Gold", 1080, -2.1, "MCXFO", "PE", 125000],
  ["NIFTY", "Nifty 50", 25602.7, 0.8, "NSECM", "INDEX"],
  ["BANKNIFTY", "Bank Nifty", 56224.25, 0.48, "NSECM", "INDEX"],
];

export const demoInstruments: Instrument[] = samples.map(
  ([symbol, name, , , segment = "NSECM", kind = "EQ", strike], i) => ({
    key: "sample-" + i,
    symbol,
    name,
    segment,
    kind,
    strike,
    expiry: segment !== "NSECM" ? "2026-12-29" : undefined,
  }),
);
export const demoWorkspace: Workspace = {
  list: demoInstruments.slice(0, 11),
  active: demoInstruments[0],
  interval: "1D",
  range: "6M",
};
export function sampleData(
  item: Instrument,
  interval: Interval,
): { quote: Quote; bars: Bar[] } {
  const index = demoInstruments.findIndex((x) => x.key === item.key);
  const [, , price, change] = samples[index];
  const previous = price / (1 + change / 100);
  let seed = 83 + index * 427;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const step = intervals[interval];
  const intraday = typeof step === "number";
  let end = startDay(nowIST());
  while ([0, 6].includes(new Date(end * 1000).getUTCDay())) end -= day;
  const length = intraday ? 375 : 2450;
  const bars: Bar[] = [];
  let close = price;
  let time = intraday ? end + 15 * 3600 + 29 * 60 : end;
  for (let n = 0; n < length; n++) {
    const unit = price * (intraday ? 0.0009 : 0.0125);
    const trend =
      0.11 + Math.sin(n / 9 + index) * 0.27 + Math.sin(n / 26 + 1.6) * 0.18;
    const open =
      n === 0 && !intraday
        ? previous
        : Math.max(price * 0.25, close - unit * (random() * 2 - 1 + trend));
    bars.push({
      time,
      open,
      close,
      high: Math.max(open, close) + random() * unit * 0.85,
      low: Math.min(open, close) - random() * unit * 0.75,
      volume: Math.floor(
        (0.4 + random() ** 3 * 1.9) * (intraday ? 22000 : 7800000),
      ),
    });
    close = open;
    if (intraday) time -= 60;
    else {
      do {
        time -= day;
      } while ([0, 6].includes(new Date(time * 1000).getUTCDay()));
    }
  }
  bars.reverse();
  const session = intraday
    ? aggregate(bars, startDay)[0]
    : sampleData(item, "1m").quote;
  const { open, high, low, volume } = session;
  if (!intraday)
    Object.assign(bars[bars.length - 1], { open, high, low, volume });
  const periodBars = intraday
    ? aggregate(
        bars,
        (t) => Math.floor((t - end - 33300) / step) * step + end + 33300,
      )
    : aggregate(bars, (t) => periodStart(t, interval));
  const quote: Quote = {
    price,
    change,
    previous,
    open,
    high,
    low,
    volume,
    updated: end + 55800,
  };
  return { bars: periodBars, quote };
}
export const sampleQuotes = Object.fromEntries(
  demoInstruments.map((item) => [item.key, sampleData(item, "1m").quote]),
);
