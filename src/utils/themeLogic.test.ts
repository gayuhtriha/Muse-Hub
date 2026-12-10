import test from "node:test";
import assert from "node:assert/strict";
import {
  getThemeMetadata,
  normalizeThemeMode,
  resolveInitialThemeMode,
  toggleThemeMode,
} from "./themeLogic";

test("themeLogic resolves Light & Dark Liquid Glass modes deterministically with safe system fallback", () => {
  assert.equal(normalizeThemeMode("light"), "light");
  assert.equal(normalizeThemeMode("dark"), "dark");
  assert.equal(normalizeThemeMode("invalid", "light"), "light");
  assert.equal(normalizeThemeMode(undefined, "dark"), "dark");

  // Stored preference takes strict priority over system preference
  assert.equal(resolveInitialThemeMode("light", false), "light");
  assert.equal(resolveInitialThemeMode("dark", true), "dark");

  // System preference applies cleanly when no stored preference exists
  assert.equal(resolveInitialThemeMode(null, true), "light");
  assert.equal(resolveInitialThemeMode(null, false), "dark");

  // Toggle cycles cleanly between light and dark
  assert.equal(toggleThemeMode("dark"), "light");
  assert.equal(toggleThemeMode("light"), "dark");

  // Metadata provides distinct HTML classes and theme-color hex values
  const lightMeta = getThemeMetadata("light");
  const darkMeta = getThemeMetadata("dark");
  assert.deepEqual(lightMeta.htmlClasses, ["theme-light"]);
  assert.deepEqual(darkMeta.htmlClasses, ["dark", "theme-dark"]);
  assert.equal(lightMeta.themeColorHex, "#EDF1F7");
  assert.equal(darkMeta.themeColorHex, "#07090F");
});
