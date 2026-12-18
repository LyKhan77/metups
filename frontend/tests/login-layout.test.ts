import { srcFile } from "./helpers";

const css = srcFile("app/login/login.module.css");
const rule = (selector: string) => new RegExp(`(?:^|\\n)\\${selector}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";

// Kolom masuk adalah flex column (align-items: stretch): tanpa align-self, pil bahasa melebar penuh dan pilihannya menempel kiri.
test("the language pill is centred in the sign-in column instead of stretching across it", () => {
  expect(rule(".locale")).toMatch(/align-self:\s*center/);
});

test("the footer text under the form is centred with the pill", () => {
  expect(rule(".note")).toMatch(/text-align:\s*center/);
});
