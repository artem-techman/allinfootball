import { describe, expect, it } from "vitest";
import { competitionRef } from "@/lib/utils/names";

describe("competitionRef", () => {
  it("adds 'the' where English uses it and leaves foreign league names bare", () => {
    expect(competitionRef("Premier League")).toBe("the Premier League");
    expect(competitionRef("UEFA Champions League")).toBe("the UEFA Champions League");
    expect(competitionRef("FIFA World Cup")).toBe("the FIFA World Cup");
    expect(competitionRef("La Liga")).toBe("La Liga");
    expect(competitionRef("Serie A")).toBe("Serie A");
    expect(competitionRef("Bundesliga")).toBe("Bundesliga");
    expect(competitionRef("Ligue 1")).toBe("Ligue 1");
    expect(competitionRef("MLS")).toBe("MLS");
    expect(competitionRef("Major League Soccer")).toBe("Major League Soccer");
  });
});
