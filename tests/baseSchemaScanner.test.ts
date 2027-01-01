import { parse as parseYaml } from "yaml";
import { describe, expect, it } from "vitest";
import { parseBaseContent, summarizeBaseFilters } from "../src/core/baseSchemaParser";

describe("baseSchemaScanner", () => {
  it("parses Obsidian .base YAML including filters, properties, formulas, and views", () => {
    const sampleBase = `
filters:
  and:
    - file.hasTag("book")
    - or:
        - status == "reading"
        - status == "queued"
    - not:
        - archived == true
formulas:
  reading_progress: 'pages_read / total_pages'
properties:
  author:
    displayName: Author
  rating:
    displayName: Rating
  file.name:
    displayName: Title
views:
  - type: table
    name: Active Reading
    order:
      - file.name
      - author
      - note.status
      - rating
      - formula.reading_progress
  - type: cards
    name: Cover Gallery
`;

    const summary = parseBaseContent("Databases/Books.base", sampleBase, (raw) =>
      parseYaml(raw)
    );

    expect(summary).not.toBeNull();
    expect(summary?.name).toBe("Books");
    expect(summary?.path).toBe("Databases/Books.base");
    expect(summary?.filterSummary).toBe(
      'file.hasTag("book") AND (status == "reading" OR status == "queued") AND NOT (archived == true)'
    );
    expect(summary?.formulas).toEqual(["reading_progress"]);
    expect(summary?.views).toEqual(["table (Active Reading)", "cards (Cover Gallery)"]);

    const propNames = summary?.properties.map((p) => p.name);
    expect(propNames).toContain("author");
    expect(propNames).toContain("rating");
    expect(propNames).toContain("status");
    expect(propNames).toContain("archived");
    expect(propNames).not.toContain("file.name");
    expect(propNames).not.toContain("formula.reading_progress");
  });

  it("summarizes simple string filters", () => {
    expect(summarizeBaseFilters('type == "task"')).toBe('type == "task"');
    expect(summarizeBaseFilters(null)).toBeNull();
  });

  it("returns null gracefully on invalid YAML", () => {
    const summary = parseBaseContent("Broken.base", "::: [invalid yaml", (raw) =>
      parseYaml(raw)
    );
    expect(summary).toBeNull();
  });
});
