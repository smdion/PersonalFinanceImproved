/**
 * A saved Relocation scenario the list couldn't read (params null) is named,
 * and choosing it loads nothing.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { RelocationScenariosControls } from "@/components/tools/relocation/scenarios-controls";

function renderWith(
  loadScenario = vi.fn(),
  selectedScenarioId: number | null = null,
) {
  render(
    <RelocationScenariosControls
      scenarios={[{ id: 4, name: "Coast move", params: null }]}
      selectedScenarioId={selectedScenarioId}
      setSelectedScenarioId={vi.fn()}
      loadScenario={loadScenario}
      isAdmin
      saveIsPending={false}
      canSave
      deleteIsPending={false}
      onSaveClick={vi.fn()}
      onSaveAsClick={vi.fn()}
      onDeleteClick={vi.fn()}
      showSaveDialog={false}
      setShowSaveDialog={vi.fn()}
      saveScenarioName=""
      setSaveScenarioName={vi.fn()}
      onSaveDialogSubmit={vi.fn()}
    />,
  );
  return loadScenario;
}

describe("RelocationScenariosControls", () => {
  it("names a saved scenario it can't read", () => {
    renderWith();
    expect(screen.getByRole("note").textContent).toContain(
      `The saved scenario "Coast move" can't be read`,
    );
  });

  it("loads nothing when that scenario is chosen", () => {
    const loadScenario = renderWith();
    fireEvent.change(screen.getByLabelText("Saved scenario"), {
      target: { value: "4" },
    });
    expect(loadScenario).not.toHaveBeenCalled();
  });

  it("can delete that scenario but not update it", () => {
    renderWith(vi.fn(), 4);
    expect(screen.getByRole("button", { name: "Update" })).toHaveProperty(
      "disabled",
      true,
    );
    expect(screen.getByRole("button", { name: "Delete" })).toHaveProperty(
      "disabled",
      false,
    );
  });
});
