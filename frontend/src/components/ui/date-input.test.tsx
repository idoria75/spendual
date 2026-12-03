import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import "../../i18n";
import { DateInput } from "./date-input";

let last = "";
function Harness({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  last = value;
  return (
    <DateInput
      aria-label="Data"
      value={value}
      onValueChange={(v) => {
        last = v;
        setValue(v);
      }}
    />
  );
}

const picker = (c: HTMLElement) => c.querySelector('input[type="date"]') as HTMLInputElement;

describe("DateInput", () => {
  it("shows the date picked in the calendar", () => {
    const { container } = render(<Harness initial="2026-12-03" />);
    fireEvent.change(picker(container), { target: { value: "2026-11-03" } });
    expect(screen.getByLabelText("Data")).toHaveValue("03/11/2026");
    expect(last).toBe("2026-11-03");
  });

  it("starts a new date when typing into a full date", async () => {
    render(<Harness initial="2026-12-03" />);
    const u = userEvent.setup();
    await u.type(screen.getByLabelText("Data"), "02112026");
    expect(screen.getByLabelText("Data")).toHaveValue("02/11/2026");
    expect(last).toBe("2026-11-02");
  });

  it("keeps editing a date that is not full", async () => {
    render(<Harness initial="" />);
    const u = userEvent.setup();
    await u.type(screen.getByLabelText("Data"), "0211");
    expect(last).toBe("02/11");
    await u.type(screen.getByLabelText("Data"), "2026");
    expect(last).toBe("2026-11-02");
  });
});
