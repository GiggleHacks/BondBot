// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
}));

import { ChatPalettePicker } from "./appearance-pickers";

let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function swatch(name: string) {
  const found = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === name,
  );
  if (!found) throw new Error(`no swatch named ${name}`);
  return found;
}

it("previews a hovered swatch and then reports that the preview has ended", () => {
  const onChange = vi.fn();
  const onPreview = vi.fn();
  act(() =>
    root.render(<ChatPalettePicker value="steel" onChange={onChange} onPreview={onPreview} />),
  );

  act(() => swatch("Cobalt").dispatchEvent(new Event("pointerover", { bubbles: true })));
  act(() => swatch("Cobalt").dispatchEvent(new Event("pointerout", { bubbles: true })));

  expect(onPreview.mock.calls).toEqual([["cobalt"], [null]]);
  expect(onChange).not.toHaveBeenCalled();
});

it("saves the swatch that is clicked", () => {
  const onChange = vi.fn();
  act(() =>
    root.render(<ChatPalettePicker value="steel" onChange={onChange} onPreview={() => {}} />),
  );

  act(() => swatch("Glacier").click());

  expect(onChange).toHaveBeenCalledWith("glacier");
});
