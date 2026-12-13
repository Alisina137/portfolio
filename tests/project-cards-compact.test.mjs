import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("home and catalog share exactly one lead card and compact supporting cards", () => {
  const card = read("components/project-card.tsx");
  const home = read("app/page.tsx");
  const catalog = read("components/projects-explorer.tsx");
  const locale = read("components/locale-catalog-explorer.tsx");
  assert.match(card, /const lead = \(context === "home" && index === 0\) \|\| featured/);
  assert.match(card, /project-card--lead" : "project-card--compact"/);
  assert.match(card, /lead \? 4 : 2/);
  assert.match(home, /<PortfolioLanding locale="en" \/>/);
  assert.match(read("components/portfolio-landing.tsx"), /<ProjectCard project=\{featured\}/);
  // Only the unfiltered, first featured page should emphasize the canonical first project.
  assert.match(catalog, /featured=\{index === 0 && !hasFilters && current\.page === 1\}/);
  assert.match(locale, /featured=\{i === 0 && !filtered && current\.page === 1\}/);
  assert.match(card, /<Link className="project-card-title-link" href=\{href\}/);
  assert.match(card, /project-card-source/);
});
test("compact layout has responsive density, accessible links and preserves full case pages", () => {
  const css = read("styles/project-cards-compact.css");
  const layout = read("app/layout.tsx");
  assert.match(layout, /import "@\/styles\/project-cards-compact\.css";/);
  assert.match(css, /grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.project-card--lead \{/);
  assert.match(css, /\.project-card--compact \{/);
  assert.match(css, /height: 132px/);
  assert.match(css, /-webkit-line-clamp: 2/);
  assert.match(css, /@media \(max-width: 1050px\)/);
  assert.match(css, /@media \(max-width: 699px\)/);
  assert.match(css, /grid-template-columns: minmax\(104px, 34%\) minmax\(0, 1fr\)/);
  assert.match(css, /html\[dir="rtl"\]/);
  assert.doesNotMatch(css, /\.project-art--large/);
});
