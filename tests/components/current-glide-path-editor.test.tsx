/**
 * Current glide path editor — Save only enables for a mix it can store:
 * whole ages, each once, every row adding to 100%.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CurrentGlidePathEditor } from "@/components/investments/current-glide-path-editor";
import { holdMutation, mutationCalls, resetTrpcMock } from "./trpc-mock";

vi.mock("@/lib/trpc", async () => ({
  trpc: (await import("./trpc-mock")).trpc,
}));

const UPSERT = "settings.appSettings.upsert";

beforeEach(() => {
  resetTrpcMock();
  // The save never settles: these tests read what it was sent.
  holdMutation(UPSERT);
});

function renderEditor() {
  render(
    <CurrentGlidePathEditor
      classes={[
        { assetClassId: 1, name: "Stocks" },
        { assetClassId: 2, name: "Bonds" },
      ]}
      currentGlidePath={[{ age: 40, allocations: { 1: 0.6, 2: 0.4 } }]}
      age={40}
      todaysTarget={{ 1: 0.6, 2: 0.4 }}
      onClose={() => {}}
    />,
  );
  return screen.getByRole("button", { name: "Save" });
}

describe("CurrentGlidePathEditor", () => {
  it("saves a valid mix", () => {
    const save = renderEditor();
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(mutationCalls(UPSERT)).toContainEqual(
      expect.objectContaining({
        value: [{ age: 40, allocations: { "1": 0.6, "2": 0.4 } }],
      }),
    );
  });

  it("saves a typed percent from its digits: 39.3% as 0.393, not 0.39299999999999996", () => {
    const save = renderEditor();
    fireEvent.change(
      screen.getByRole("spinbutton", { name: "Stocks % at age 40" }),
      { target: { value: "60.7" } },
    );
    fireEvent.change(
      screen.getByRole("spinbutton", { name: "Bonds % at age 40" }),
      { target: { value: "39.3" } },
    );
    fireEvent.click(save);
    expect(mutationCalls(UPSERT).at(-1)).toEqual(
      expect.objectContaining({
        value: [{ age: 40, allocations: { "1": 0.607, "2": 0.393 } }],
      }),
    );
  });

  it("won't save a cleared age (it isn't age 0)", () => {
    const save = renderEditor();
    fireEvent.change(screen.getByRole("spinbutton", { name: "Age" }), {
      target: { value: "" },
    });
    expect(save).toBeDisabled();
  });

  it("won't save a mix that doesn't add to 100%", () => {
    const save = renderEditor();
    fireEvent.change(
      screen.getByRole("spinbutton", { name: "Bonds % at age 40" }),
      { target: { value: "30" } },
    );
    expect(save).toBeDisabled();
  });
});
