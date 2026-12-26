import { useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bookmark,
  ChartCandlestick,
  Plus,
} from "lucide-react";
import AuthScreen from "./auth-screen";
import styles from "./landing.module.css";

const features = [
  {
    icon: Activity,
    title: "10-second updates",
    copy: "Spot price moves with green and red highlights during market hours.",
  },
  {
    icon: ChartCandlestick,
    title: "Interactive charts",
    copy: "Zoom into one-minute candles or step back to see years of price history.",
  },
  {
    icon: Bookmark,
    title: "Synced watchlists",
    copy: "Save your favourite symbols and pick up where you left off on any device.",
  },
];

const markets = [
  [
    "NSE · BSE",
    "Stocks and indices",
    "Search listed companies by name or symbol and follow their daily price moves.",
  ],
  [
    "NSE · BSE",
    "Futures and options",
    "Find stock and index contracts by expiry, strike and option type.",
  ],
  [
    "NSE · MCX",
    "Commodities",
    "Track commodity contracts, including gold, silver and crude oil.",
  ],
];

const questions = [
  [
    "How often do prices refresh?",
    "While the market is open and your tab is visible, StockView requests quotes every 10 seconds. The last quote time shows when the broker updated the price. The price can stay the same between updates.",
  ],
  [
    "Can I use the same watchlist on my phone?",
    "Yes. Sign in with the same email on your phone or computer to load your saved watchlist, selected symbol, chart interval and date range.",
  ],
  [
    "Can I place trades on StockView?",
    "StockView is for tracking prices and studying charts. Use your broker’s trading platform to place orders.",
  ],
];

// An abstract illustration with no instrument, prices or connection to the feed.
const levels = [
  354, 341, 349, 317, 297, 311, 321, 286, 249, 265, 226, 199, 219, 212, 247,
  264, 252, 276, 246, 205, 217, 190, 151, 132, 166, 181, 149, 108, 126, 100, 57,
];
function MarketArt() {
  return (
    <svg
      className={styles.art}
      viewBox="0 0 760 490"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <pattern
          id="plot-grid"
          width="64"
          height="60"
          patternUnits="userSpaceOnUse"
        >
          <path d="M64 0H0V60" stroke="#91aaff" strokeOpacity=".25" />
          <path
            d="M0 4V0H4"
            stroke="#9cb2ff"
            strokeOpacity=".6"
            strokeWidth="2"
          />
        </pattern>
        <radialGradient id="grid-edge">
          <stop offset=".42" stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id="grid-mask">
          <ellipse cx="400" cy="239" rx="408" ry="285" fill="url(#grid-edge)" />
        </mask>
        <linearGradient id="gain" x2="0" y2="1">
          <stop stopColor="#60ffdf" />
          <stop offset="1" stopColor="#13bba5" />
        </linearGradient>
        <linearGradient id="loss" x2="0" y2="1">
          <stop stopColor="#ff889a" />
          <stop offset="1" stopColor="#ed486e" />
        </linearGradient>
        <linearGradient id="curve">
          <stop stopColor="#6366ff" stopOpacity="0" />
          <stop offset=".33" stopColor="#7585ff" />
          <stop offset=".76" stopColor="#88acff" />
          <stop offset="1" stopColor="#657aff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="guide">
          <stop stopColor="#48f6d2" stopOpacity="0" />
          <stop offset=".67" stopColor="#48f6d2" />
          <stop offset="1" stopColor="#48f6d2" stopOpacity="0" />
        </linearGradient>
        <filter id="bloom" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        <path
          id="moving-average"
          d="M-4 388 C105 342 101 355 184 293 S290 249 345 272 S442 244 506 203 S567 227 644 152 Q704 94 743 99"
        />
      </defs>
      <path fill="url(#plot-grid)" mask="url(#grid-mask)" d="M0 0H760V490H0z" />
      <g opacity=".38">
        {levels.slice(1).map((y, i) => {
          const height = 10 + Math.abs(y - levels[i]) * 1.4 + ((i * 23) % 28);
          return (
            <rect
              key={i}
              x={50 + i * 20}
              y={416 - height}
              width="11"
              height={height}
              rx="1.5"
              fill={y < levels[i] ? "url(#gain)" : "url(#loss)"}
              opacity={0.35 + (i % 5) * 0.1}
            />
          );
        })}
      </g>
      <use
        href="#moving-average"
        stroke="#406cff"
        strokeWidth="7"
        filter="url(#bloom)"
        opacity=".76"
      />
      <use href="#moving-average" stroke="url(#curve)" strokeWidth="2.8" />
      <path
        d="M350 57H755"
        stroke="url(#guide)"
        strokeDasharray="5 6"
        strokeWidth="1.3"
      />
      {levels.slice(1).map((end, i) => {
        const start = levels[i] + ((i % 3) - 1) * 5;
        const up = end < start;
        const x = 55.5 + i * 20;
        const top = Math.min(start, end);
        const bottom = Math.max(start, end);
        return (
          <g key={i}>
            <path
              d={`M${x} ${top - 8 - ((i * 13) % 21)}V${bottom + 8 + ((i * 7) % 19)}`}
              stroke={up ? "#35e4c6" : "#ff6886"}
              strokeWidth="1.6"
            />
            <rect
              x={x - 6}
              y={top}
              width="12"
              height={Math.max(5, bottom - top)}
              rx="1.3"
              fill={up ? "url(#gain)" : "url(#loss)"}
            />
          </g>
        );
      })}
      <circle
        cx="635.5"
        cy="57"
        r="23"
        fill="#24f6c9"
        filter="url(#bloom)"
        opacity=".24"
      />
      <circle cx="635.5" cy="57" r="14" stroke="#42ffd4" strokeOpacity=".42" />
      <circle cx="635.5" cy="57" r="5.5" fill="#acfff0" />
    </svg>
  );
}

function Waves() {
  return (
    <svg
      aria-hidden="true"
      className={styles.waves}
      viewBox="0 0 1500 320"
      preserveAspectRatio="none"
      fill="none"
    >
      <defs>
        <linearGradient id="wave-ink">
          <stop stopColor="#3447c9" />
          <stop offset=".28" stopColor="#5169ff" />
          <stop offset=".58" stopColor="#6280ff" />
          <stop offset=".8" stopColor="#5e6bff" />
          <stop offset="1" stopColor="#8582ff" />
        </linearGradient>
      </defs>
      {Array.from({ length: 38 }, (_, i) => (
        <path
          key={i}
          d={`M-10 ${182 + i * 2} C290 ${318 - i * 3} 525 ${88 + i * 6} 825 ${185 + i * 1.7} S1240 ${365 - i * 7} 1530 ${6 + i * 4}`}
          stroke="url(#wave-ink)"
          strokeWidth=".85"
          opacity={0.58 - i * 0.012}
        />
      ))}
    </svg>
  );
}

function Wordmark() {
  return (
    <a href="#home" className={styles.wordmark}>
      <img src="/icon.svg" width="36" height="36" alt="" />
      StockView
    </a>
  );
}

export default function Landing() {
  const [mode, setMode] = useState<"Sign in" | "Create account" | null>(null);
  const signup = () => setMode("Create account");
  return (
    <div id="home" className={styles.landing}>
      <header>
        <div className={styles.wrap}>
          <Wordmark />
          <nav aria-label="Main navigation">
            <a href="#features">Features</a>
            <a href="#markets">Markets</a>
            <a href="#faq">FAQ</a>
          </nav>
          <div className={styles.actions}>
            <button onClick={() => setMode("Sign in")}>Sign in</button>
            <button className={styles.primary} onClick={signup}>
              Get started
            </button>
          </div>
        </div>
      </header>
      <main>
        <section className={styles.hero}>
          <Waves />
          <div className={styles.wrap}>
            <div className={styles.copy}>
              <h1>
                Indian markets.
                <br />
                <span>One clear view.</span>
              </h1>
              <p>
                Track stocks, futures and options across NSE, BSE and MCX with
                interactive charts and a personal watchlist.
              </p>
              <div className={styles.ctas}>
                <button className={styles.primary} onClick={signup}>
                  Create account <ArrowRight />
                </button>
                <a href="#features">
                  Explore features <ArrowDown />
                </a>
              </div>
            </div>
            <MarketArt />
          </div>
        </section>
        <section
          id="features"
          aria-label="Features"
          className={styles.features}
        >
          <div className={styles.wrap}>
            {features.map(({ icon: Icon, title, copy }) => (
              <article key={title}>
                <div>
                  <Icon aria-hidden="true" />
                </div>
                <h2>{title}</h2>
                <p>{copy}</p>
              </article>
            ))}
          </div>
        </section>
        <section id="markets" className={styles.section}>
          <div className={styles.wrap}>
            <h2>Markets you can follow</h2>
            <div className={styles.list}>
              {markets.map(([exchange, name, description]) => (
                <article key={name}>
                  <span>{exchange}</span>
                  <h3>{name}</h3>
                  <p>{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
        <section id="faq" className={styles.section}>
          <div className={styles.wrap}>
            <h2>Frequently asked questions</h2>
            <div className={styles.questions}>
              {questions.map(([question, answer]) => (
                <details key={question}>
                  <summary>
                    {question}
                    <Plus aria-hidden="true" />
                  </summary>
                  <p>{answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>
      <footer>
        <div className={styles.wrap}>
          <Wordmark />
          <a href="#home">
            Back to top <ArrowUp />
          </a>
        </div>
      </footer>
      {mode && <AuthScreen initialMode={mode} close={() => setMode(null)} />}
    </div>
  );
}
