import { Info } from "lucide-react";
import { Popover } from "radix-ui";
import type { DisplaySettings, CountUnit, NumberStyle } from "../lib/display";

export type DisplayProps = {
  display: DisplaySettings;
  setDisplay: (next: DisplaySettings) => void;
};

export function DisplayControls({
  display,
  setDisplay,
  fixedUnit,
}: DisplayProps & { fixedUnit?: CountUnit }) {
  return (
    <>
      <label>
        Units
        <select
          aria-label="Units"
          disabled={!!fixedUnit}
          value={fixedUnit ?? display.unit}
          onChange={(e) =>
            setDisplay({ ...display, unit: e.target.value as CountUnit })
          }
        >
          <option value="Qty">Qty</option>
          <option value="Lots">Lots</option>
        </select>
      </label>
      <label>
        Format
        <select
          aria-label="Number format"
          value={display.format}
          onChange={(e) =>
            setDisplay({ ...display, format: e.target.value as NumberStyle })
          }
        >
          <option>Indian</option>
          <option>International</option>
          <option>Absolute</option>
        </select>
      </label>
    </>
  );
}

export function UnitsHelp({
  inLots,
  lotSize,
}: {
  inLots: boolean;
  lotSize?: number;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        className="oi-help"
        aria-label="Explain OI units and ratios"
      >
        <Info aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="menu oi-guide"
          sideOffset={8}
          collisionPadding={14}
          aria-label="OI units and ratios"
        >
          <b>Reading open interest</b>
          <p>
            OI counts outstanding positions. Volume measures how much traded
            during a period.
          </p>
          <p>
            {inLots
              ? "Commodity contracts use trading lots. Physical quantities and price quotation units vary by commodity."
              : lotSize
                ? "One lot represents " +
                  lotSize.toLocaleString("en-IN") +
                  " units for this expiry. Divide quantity by the lot size to get lots."
                : "A consistent lot size is unavailable for this expiry. OI is shown in quantity."}
          </p>
          <p>
            <b>OI change</b> compares with the selected starting minute.
            Percentage change divides that difference by starting OI. A dash
            means missing data or an undefined result.
          </p>
          <p>
            <b>PCR</b> divides put OI by call OI for the displayed strikes. The
            line shows each strike’s own ratio.
          </p>
          <p>
            <b>Indian</b> uses K, L and Cr for thousand, lakh and crore.{" "}
            <b>International</b> uses K, M and B for thousand, million and
            billion. <b>Absolute</b> shows the full count.
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
