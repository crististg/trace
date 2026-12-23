import { defaultLanguage, languageOptions, translate } from "./translations";

describe("translate", () => {
  it("returns the English copy for a known key", () => {
    expect(translate("en", "nav.projects")).toBe("Projects");
  });

  it("returns the matching language copy", () => {
    expect(translate("ro", "nav.projects")).toBe("Proiecte");
    expect(translate("de", "nav.projects")).toBe("Projekte");
    expect(translate("fr", "nav.projects")).toBe("Projets");
  });

  it("fills numbered placeholders in order", () => {
    expect(translate("en", "auth.unavailable", "GitHub")).toBe("Not configured: GitHub.");
  });

  it("returns the key when the path is missing", () => {
    expect(translate("en", "nav.missing")).toBe("nav.missing");
  });

  it("returns the key when the path points at a group instead of a string", () => {
    expect(translate("en", "nav")).toBe("nav");
  });
});

describe("languageOptions", () => {
  it("lists every supported language and defaults to English", () => {
    expect(defaultLanguage).toBe("en");
    expect(languageOptions.map((option) => option.value)).toEqual(["en", "ro", "de", "fr"]);
  });
});
